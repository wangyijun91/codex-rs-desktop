import { create } from "zustand";
import type {
  CodexConnectionStatus,
  ModelInfo,
  PluginInfo,
  RuntimeEvent,
  SkillInfo,
  ThreadSummary,
  UserInput,
} from "../../shared/protocol";
import { normalizeImagePaths } from "../../shared/image-attachments";
import { desktop } from "../lib/desktop";
import { hydrateInitialMessages, reduceCoreEvent, type CoreApproval } from "./core-events";

export type View =
  | { type: "new" }
  | { type: "thread"; threadId: string }
  | { type: "pullRequests" }
  | { type: "scheduled" }
  | { type: "plugins" }
  | { type: "skills" }
  | { type: "settings" };

export interface AccountInfo {
  name?: string | null;
  email?: string | null;
  planType?: string | null;
  authMode?: string | null;
}

interface ListResult<T> {
  data?: T[];
}

interface ThreadResult {
  thread: ThreadSummary;
}

interface AccountResult {
  account?: AccountInfo | null;
}

interface RenameThreadResult {
  name?: string;
}

interface ThreadLifecycleResult {
  archivedThreadIds?: string[];
  deletedThreadIds?: string[];
}

export type ApprovalChoice = "approved" | "approved_for_session" | "denied" | "abort";

interface AppState {
  connection: CodexConnectionStatus;
  initialized: boolean;
  initializationError: string | null;
  notice: string | null;
  view: View;
  history: View[];
  historyIndex: number;
  sidebarCollapsed: boolean;
  threads: ThreadSummary[];
  activeThread: ThreadSummary | null;
  cwd: string | null;
  models: ModelInfo[];
  selectedModel: string | null;
  reasoningEffort: string;
  approvalPolicy: string;
  account: AccountInfo | null;
  skills: SkillInfo[];
  plugins: PluginInfo[];
  isSending: boolean;
  approval: CoreApproval | null;
  initialize(): Promise<void>;
  refreshCatalogs(): Promise<void>;
  navigate(view: View): void;
  goBack(): void;
  goForward(): void;
  toggleSidebar(): void;
  newChat(): void;
  openThread(threadId: string): Promise<void>;
  renameThread(threadId: string, name: string): Promise<void>;
  archiveThread(threadId: string): Promise<void>;
  deleteThread(threadId: string): Promise<void>;
  chooseWorkspace(): Promise<void>;
  setModel(model: string): void;
  setReasoningEffort(effort: string): void;
  setApprovalPolicy(policy: string): void;
  sendMessage(text: string, localImagePaths?: string[]): Promise<void>;
  interruptTurn(): Promise<void>;
  resolveApproval(choice: ApprovalChoice): Promise<void>;
  dismissNotice(): void;
}

const initialView: View = { type: "new" };
let initialization: Promise<void> | null = null;
let unsubscribeEvent: (() => void) | null = null;
let unsubscribeStatus: (() => void) | null = null;

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function normalizeThread(thread: ThreadSummary, fallback?: ThreadSummary): ThreadSummary {
  const merged: ThreadSummary = {
    ...fallback,
    ...thread,
    preview: thread.preview ?? fallback?.preview ?? "",
    name: thread.name ?? fallback?.name ?? null,
    cwd: thread.cwd || fallback?.cwd || "",
    createdAt: thread.createdAt ?? fallback?.createdAt ?? Date.now() / 1000,
    updatedAt: thread.updatedAt ?? fallback?.updatedAt ?? Date.now() / 1000,
    turns: thread.turns ?? fallback?.turns ?? [],
  };
  return merged.initialMessages?.length ? hydrateInitialMessages(merged) : merged;
}

function replaceThread(threads: ThreadSummary[], thread: ThreadSummary) {
  const index = threads.findIndex((candidate) => candidate.id === thread.id);
  if (index < 0) return [thread, ...threads];
  const next = [...threads];
  next[index] = thread;
  return next;
}

function sameView(left: View, right: View) {
  return left.type === right.type
    && (left.type !== "thread" || (right.type === "thread" && left.threadId === right.threadId));
}

function removeThreadsFromState(state: AppState, removedThreadIds: ReadonlySet<string>): Partial<AppState> {
  const keepView = (view: View) => view.type !== "thread" || !removedThreadIds.has(view.threadId);
  const currentWasRemoved = !keepView(state.view);
  const past = state.history.slice(0, state.historyIndex + 1).filter(keepView);
  const future = state.history.slice(state.historyIndex + 1).filter(keepView);
  if (currentWasRemoved) {
    const nextView: View = { type: "new" };
    if (!past.length || !sameView(past[past.length - 1], nextView)) past.push(nextView);
    return {
      threads: state.threads.filter((thread) => !removedThreadIds.has(thread.id)),
      activeThread: null,
      view: nextView,
      history: past,
      historyIndex: past.length - 1,
      isSending: false,
      approval: state.approval && removedThreadIds.has(state.approval.threadId) ? null : state.approval,
    };
  }
  return {
    threads: state.threads.filter((thread) => !removedThreadIds.has(thread.id)),
    history: [...past, ...future],
    historyIndex: Math.max(0, past.length - 1),
  };
}

function approvalDecision(choice: ApprovalChoice): unknown {
  if (choice === "denied") return { denied: { rejection: "Declined by user" } };
  return choice;
}

function handleRuntimeEvent(runtimeEvent: RuntimeEvent) {
  useAppStore.setState((state) => {
    const source = state.threads.find((thread) => thread.id === runtimeEvent.threadId)
      ?? (state.activeThread?.id === runtimeEvent.threadId ? state.activeThread : null);
    if (!source) return state;
    const reduction = reduceCoreEvent(source, runtimeEvent.event);
    const active = state.activeThread?.id === reduction.thread.id;
    return {
      threads: replaceThread(state.threads, reduction.thread),
      activeThread: active ? reduction.thread : state.activeThread,
      isSending: active && reduction.isSending !== undefined
        ? reduction.isSending
        : state.isSending,
      approval: reduction.approval ?? state.approval,
    };
  });
}

async function requestCatalogs() {
  const [skillsResult, pluginsResult] = await Promise.allSettled([
    desktop.runtime.request<ListResult<SkillInfo>>("skills.list"),
    desktop.runtime.request<ListResult<PluginInfo>>("plugins.list"),
  ]);
  useAppStore.setState({
    skills: skillsResult.status === "fulfilled" ? skillsResult.value.data ?? [] : [],
    plugins: pluginsResult.status === "fulfilled" ? pluginsResult.value.data ?? [] : [],
  });
}

export const useAppStore = create<AppState>((set, get) => ({
  connection: { state: "disconnected" },
  initialized: false,
  initializationError: null,
  notice: null,
  view: initialView,
  history: [initialView],
  historyIndex: 0,
  sidebarCollapsed: false,
  threads: [],
  activeThread: null,
  cwd: null,
  models: [],
  selectedModel: null,
  reasoningEffort: "high",
  approvalPolicy: "on-request",
  account: null,
  skills: [],
  plugins: [],
  isSending: false,
  approval: null,

  async initialize() {
    if (initialization) return initialization;
    initialization = (async () => {
      set({ initializationError: null });
      unsubscribeStatus ??= desktop.runtime.onStatus((connection) => set({ connection }));
      unsubscribeEvent ??= desktop.runtime.onEvent(handleRuntimeEvent);
      try {
        const connection = await desktop.runtime.connect();
        set({ connection });
        const [threadResult, modelResult, accountResult] = await Promise.all([
          desktop.runtime.request<ListResult<ThreadSummary>>("threads.list"),
          desktop.runtime.request<ListResult<ModelInfo>>("models.list"),
          desktop.runtime.request<AccountResult>("account.read"),
        ]);
        const threads = (threadResult.data ?? []).map((thread) => normalizeThread(thread));
        const models = modelResult.data ?? [];
        const selected = models.find((model) => model.isDefault) ?? models[0];
        set((state) => ({
          initialized: true,
          threads,
          models,
          account: accountResult.account ?? null,
          selectedModel: state.selectedModel ?? selected?.model ?? selected?.id ?? null,
          reasoningEffort: selected?.defaultReasoningEffort ?? state.reasoningEffort,
        }));
        await requestCatalogs();
      } catch (error) {
        const message = errorMessage(error);
        set({ initialized: true, initializationError: message, notice: message });
        throw error;
      }
    })();
    try {
      await initialization;
    } finally {
      if (!get().initialized) initialization = null;
    }
  },

  async refreshCatalogs() {
    try {
      await requestCatalogs();
    } catch (error) {
      set({ notice: errorMessage(error) });
    }
  },

  navigate(nextView) {
    set((state) => {
      if (sameView(state.view, nextView)) return state;
      const history = [...state.history.slice(0, state.historyIndex + 1), nextView];
      return {
        view: nextView,
        history,
        historyIndex: history.length - 1,
        activeThread: nextView.type === "thread"
          ? state.threads.find((thread) => thread.id === nextView.threadId) ?? null
          : null,
      };
    });
  },

  goBack() {
    set((state) => {
      if (state.historyIndex <= 0) return state;
      const historyIndex = state.historyIndex - 1;
      const view = state.history[historyIndex];
      return {
        historyIndex,
        view,
        activeThread: view.type === "thread"
          ? state.threads.find((thread) => thread.id === view.threadId) ?? null
          : null,
      };
    });
  },

  goForward() {
    set((state) => {
      if (state.historyIndex >= state.history.length - 1) return state;
      const historyIndex = state.historyIndex + 1;
      const view = state.history[historyIndex];
      return {
        historyIndex,
        view,
        activeThread: view.type === "thread"
          ? state.threads.find((thread) => thread.id === view.threadId) ?? null
          : null,
      };
    });
  },

  toggleSidebar() {
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
  },

  newChat() {
    get().navigate({ type: "new" });
  },

  async openThread(threadId) {
    const summary = get().threads.find((thread) => thread.id === threadId);
    get().navigate({ type: "thread", threadId });
    if (summary?.turns?.length) return;
    try {
      const result = await desktop.runtime.request<ThreadResult>("thread.resume", {
        threadId,
        cwd: summary?.cwd || undefined,
      });
      const thread = normalizeThread(result.thread, summary);
      set((state) => ({
        threads: replaceThread(state.threads, thread),
        activeThread: state.view.type === "thread" && state.view.threadId === thread.id
          ? thread
          : state.activeThread,
        cwd: thread.cwd || state.cwd,
      }));
    } catch (error) {
      set({ notice: errorMessage(error) });
    }
  },

  async renameThread(threadId, rawName) {
    const name = rawName.trim();
    if (!name) throw new Error("Conversation name cannot be empty.");
    try {
      const result = await desktop.runtime.request<RenameThreadResult>("thread.rename", {
        threadId,
        name,
      });
      const updatedName = result.name ?? name;
      set((state) => ({
        threads: state.threads.map((thread) => thread.id === threadId
          ? { ...thread, name: updatedName }
          : thread),
        activeThread: state.activeThread?.id === threadId
          ? { ...state.activeThread, name: updatedName }
          : state.activeThread,
      }));
    } catch (error) {
      set({ notice: errorMessage(error) });
      throw error;
    }
  },

  async archiveThread(threadId) {
    try {
      const result = await desktop.runtime.request<ThreadLifecycleResult>("thread.archive", { threadId });
      const removedIds = new Set(result.archivedThreadIds ?? [threadId]);
      set((state) => removeThreadsFromState(state, removedIds));
    } catch (error) {
      set({ notice: errorMessage(error) });
      throw error;
    }
  },

  async deleteThread(threadId) {
    try {
      const result = await desktop.runtime.request<ThreadLifecycleResult>("thread.delete", { threadId });
      const removedIds = new Set(result.deletedThreadIds ?? [threadId]);
      set((state) => removeThreadsFromState(state, removedIds));
    } catch (error) {
      set({ notice: errorMessage(error) });
      throw error;
    }
  },

  async chooseWorkspace() {
    const cwd = await desktop.shell.selectDirectory();
    if (cwd) set({ cwd });
  },

  setModel(selectedModel) {
    const model = get().models.find((entry) => entry.model === selectedModel || entry.id === selectedModel);
    set({
      selectedModel,
      reasoningEffort: model?.defaultReasoningEffort ?? get().reasoningEffort,
    });
  },

  setReasoningEffort(reasoningEffort) {
    set({ reasoningEffort });
  },

  setApprovalPolicy(approvalPolicy) {
    set({ approvalPolicy });
  },

  async sendMessage(rawText, rawLocalImagePaths = []) {
    const text = rawText.trim();
    const localImagePaths = normalizeImagePaths(rawLocalImagePaths);
    if ((!text && localImagePaths.length === 0) || get().isSending) return;
    const preview = text || `${localImagePaths.length} image${localImagePaths.length === 1 ? "" : "s"}`;
    let state = get();
    let thread = state.activeThread;
    let cwd = thread?.cwd || state.cwd;
    if (!cwd) {
      cwd = await desktop.shell.selectDirectory();
      if (!cwd) throw new Error("Choose a project folder to start a conversation.");
      set({ cwd });
    }
    try {
      if (!thread) {
        const result = await desktop.runtime.request<ThreadResult>("thread.start", {
          cwd,
          model: state.selectedModel,
          reasoningEffort: state.reasoningEffort,
          approvalPolicy: state.approvalPolicy,
        });
        thread = normalizeThread({ ...result.thread, preview }, undefined);
        set((current) => ({
          threads: replaceThread(current.threads, thread!),
          activeThread: thread,
          cwd: thread!.cwd,
        }));
        get().navigate({ type: "thread", threadId: thread.id });
      }
      set({ isSending: true });
      const result = await desktop.runtime.request<{ turnId: string }>("turn.start", {
        threadId: thread.id,
        text,
        localImagePaths,
      });
      set((current) => {
        const source = current.threads.find((candidate) => candidate.id === thread!.id) ?? thread!;
        const turns = [...(source.turns ?? [])];
        const turnIndex = turns.findIndex((turn) => turn.id === result.turnId);
        const content: UserInput[] = [
          ...localImagePaths.map((path) => ({ type: "localImage" as const, path })),
          ...(text ? [{ type: "text" as const, text }] : []),
        ];
        const userItem = {
          type: "userMessage" as const,
          id: `${result.turnId}:user`,
          content,
        };
        if (turnIndex >= 0) {
          if (!turns[turnIndex].items.some((item) => item.type === "userMessage")) {
            turns[turnIndex] = { ...turns[turnIndex], items: [userItem, ...turns[turnIndex].items] };
          }
        } else {
          turns.push({ id: result.turnId, status: "inProgress", items: [userItem] });
        }
        const updated = {
          ...source,
          preview: source.preview || preview,
          turns,
          updatedAt: Date.now() / 1000,
        };
        return {
          activeThread: current.activeThread?.id === updated.id ? updated : current.activeThread,
          threads: replaceThread(current.threads, updated),
        };
      });
    } catch (error) {
      set({ isSending: false });
      throw error;
    }
  },

  async interruptTurn() {
    const threadId = get().activeThread?.id;
    if (!threadId) return;
    try {
      await desktop.runtime.request("turn.interrupt", { threadId });
    } catch (error) {
      set({ notice: errorMessage(error) });
    } finally {
      set({ isSending: false });
    }
  },

  async resolveApproval(choice) {
    const approval = get().approval;
    if (!approval) return;
    set({ approval: null });
    try {
      await desktop.runtime.request("approval.resolve", {
        threadId: approval.threadId,
        approvalId: approval.id,
        turnId: approval.turnId,
        kind: approval.kind,
        decision: approvalDecision(choice),
      });
    } catch (error) {
      set({ approval, notice: errorMessage(error) });
    }
  },

  dismissNotice() {
    set({ notice: null });
  },
}));
