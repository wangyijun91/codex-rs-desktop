import type { DesktopApi } from "../../shared/desktop-api";
import type { CodexConnectionStatus, RuntimeEvent } from "../../shared/protocol";

type EventListener = (event: RuntimeEvent) => void;
type StatusListener = (status: CodexConnectionStatus) => void;

const now = Date.now() / 1000;
const mockThreads = [
  {
    id: "welcome-thread",
    preview: "Explore this project and explain how it is structured",
    name: "Explore the project",
    cwd: "/Users/demo/projects/codex",
    createdAt: now - 8_400,
    updatedAt: now - 180,
    turns: [],
  },
  {
    id: "desktop-thread",
    preview: "Build a polished desktop client for Codex",
    name: "Build the desktop client",
    cwd: "/Users/demo/projects/desktop",
    createdAt: now - 86_400,
    updatedAt: now - 3_600,
    turns: [],
  },
];

function createBrowserMock(): DesktopApi {
  const events = new Set<EventListener>();
  const statuses = new Set<StatusListener>();

  return {
    platform: "darwin",
    runtime: {
      async connect() {
        const status: CodexConnectionStatus = {
          state: "connected",
          version: "browser-preview",
          codexHome: "~/.codex",
        };
        queueMicrotask(() => statuses.forEach((listener) => listener(status)));
        return status;
      },
      async disconnect() {},
      async request<T>(command: string, payload?: unknown): Promise<T> {
        if (command === "threads.list") return { data: mockThreads } as T;
        if (command === "models.list") {
          return {
            data: [
              {
                id: "gpt-5.2-codex",
                model: "gpt-5.2-codex",
                displayName: "GPT-5.2-Codex",
                description: "Optimized for agentic coding",
                isDefault: true,
                defaultReasoningEffort: "high",
                supportedReasoningEfforts: [
                  { reasoningEffort: "medium", description: "Balanced" },
                  { reasoningEffort: "high", description: "Deeper reasoning" },
                  { reasoningEffort: "xhigh", description: "Maximum reasoning" },
                ],
              },
            ],
          } as T;
        }
        if (command === "account.read") {
          return { account: { email: "developer@example.com", planType: "Pro" } } as T;
        }
        if (command === "skills.list") {
          return {
            data: [
              { name: "frontend-design", description: "Build polished production interfaces", enabled: true },
              { name: "docs", description: "Read and maintain project documentation", enabled: true },
            ],
          } as T;
        }
        if (command === "plugins.list") {
          return {
            data: [
              {
                name: "codex",
                displayName: "Codex",
                description: "Built-in Codex tools",
                enabled: true,
                installed: true,
                category: "Installed",
              },
              {
                name: "remotion",
                displayName: "Remotion",
                description: "Create motion graphics from code",
                installed: false,
                category: "openai-api-curated",
              },
              {
                name: "hyperframe",
                displayName: "HyperFrame",
                description: "Write HTML, render video",
                installed: false,
                category: "openai-api-curated",
              },
              {
                name: "figma",
                displayName: "Figma",
                description: "Design-to-code workflows",
                installed: false,
                category: "openai-api-curated",
              },
              {
                name: "mixpanel",
                displayName: "Mixpanel Analytics",
                description: "Analyze Mixpanel data with Python",
                installed: false,
                category: "openai-api-curated",
              },
            ],
          } as T;
        }
        if (command === "thread.resume") {
          const id = (payload as { threadId?: string } | undefined)?.threadId;
          const thread = mockThreads.find((candidate) => candidate.id === id) ?? mockThreads[0];
          return {
            thread: {
              ...thread,
              turns: [
                {
                  id: "turn-1",
                  status: "completed",
                  items: [
                    { type: "userMessage", id: "user-1", content: [{ type: "text", text: thread.preview }] },
                    {
                      type: "reasoning",
                      id: "reasoning-1",
                      summary: ["I’ll inspect the repository structure and trace the main execution path."],
                      content: [],
                    },
                    {
                      type: "commandExecution",
                      id: "command-1",
                      command: "rg --files | head",
                      cwd: thread.cwd,
                      status: "completed",
                      aggregatedOutput: "package.json\nsrc/main/index.ts\nsrc/renderer/App.tsx",
                      exitCode: 0,
                    },
                    {
                      type: "agentMessage",
                      id: "agent-1",
                      text: "The application uses an Electron host, a narrow preload bridge, and a React renderer. Its bundled Rust runtime links codex-core directly and streams native core events to the interface.",
                    },
                  ],
                },
              ],
            },
          } as T;
        }
        if (command === "thread.start") {
          return {
            thread: {
              id: crypto.randomUUID(),
              preview: "",
              name: null,
              cwd: (payload as { cwd: string }).cwd,
              createdAt: Date.now() / 1000,
              updatedAt: Date.now() / 1000,
              turns: [],
            },
          } as T;
        }
        if (command === "thread.rename") {
          const value = payload as { threadId: string; name: string };
          const thread = mockThreads.find((candidate) => candidate.id === value.threadId);
          if (thread) thread.name = value.name.trim();
          return { threadId: value.threadId, name: thread?.name ?? value.name.trim() } as T;
        }
        if (command === "thread.archive" || command === "thread.delete") {
          const value = payload as { threadId: string };
          const index = mockThreads.findIndex((candidate) => candidate.id === value.threadId);
          if (index >= 0) mockThreads.splice(index, 1);
          return command === "thread.archive"
            ? { threadId: value.threadId, archivedThreadIds: [value.threadId] } as T
            : { threadId: value.threadId, deletedThreadIds: [value.threadId] } as T;
        }
        if (command === "turn.start") {
          const value = payload as { threadId: string; text: string };
          const turnId = crypto.randomUUID();
          queueMicrotask(() => {
            const event: RuntimeEvent = {
              threadId: value.threadId,
              event: { id: turnId, msg: { type: "task_started", turn_id: turnId } },
            };
            events.forEach((listener) => listener(event));
          });
          return { turnId } as T;
        }
        return {} as T;
      },
      onEvent(listener) {
        events.add(listener);
        return () => events.delete(listener);
      },
      onStatus(listener) {
        statuses.add(listener);
        return () => statuses.delete(listener);
      },
    },
    shell: {
      async openExternal(url) {
        window.open(url, "_blank", "noopener,noreferrer");
      },
      async openPath() {
        return "";
      },
      async showItemInFolder() {},
      async selectDirectory() {
        return "/Users/demo/projects/desktop";
      },
      async selectImages() {
        return [];
      },
    },
    window: {
      async minimize() {},
      async maximize() {},
      async close() {},
    },
  };
}

export const desktop = window.codex ?? createBrowserMock();
