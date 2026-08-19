import type { CoreEvent, ThreadItem, ThreadSummary, Turn, UserInput } from "../../shared/protocol";

export interface CoreApproval {
  id: string;
  threadId: string;
  turnId?: string;
  kind: "command" | "patch" | "permissions" | "userInput";
  title: string;
  command?: string;
  reason?: string;
  params: Record<string, unknown>;
}

export interface EventReduction {
  thread: ThreadSummary;
  isSending?: boolean;
  approval?: CoreApproval;
}

const text = (value: unknown, fallback = "") => typeof value === "string" ? value : fallback;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? value as Record<string, unknown> : {};
const normalizeStatus = (value: unknown) => text(value).replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

function ensureTurn(thread: ThreadSummary, turnId: string, status = "inProgress") {
  const turns = [...(thread.turns ?? [])];
  let index = turns.findIndex((turn) => turn.id === turnId);
  if (index < 0) {
    turns.push({ id: turnId, status, items: [] });
    index = turns.length - 1;
  }
  return { turns, index };
}

function updateTurn(thread: ThreadSummary, turnId: string, update: (turn: Turn) => Turn) {
  const { turns, index } = ensureTurn(thread, turnId);
  turns[index] = update(turns[index]);
  return { ...thread, turns, updatedAt: Date.now() / 1000 };
}

function updateItem(
  thread: ThreadSummary,
  turnId: string,
  itemId: string,
  update: (item?: ThreadItem) => ThreadItem,
) {
  return updateTurn(thread, turnId, (turn) => {
    const items = [...turn.items];
    const index = items.findIndex((item) => item.id === itemId);
    const next = update(index >= 0 ? items[index] : undefined);
    if (index >= 0) items[index] = next;
    else items.push(next);
    return { ...turn, items };
  });
}

function currentTurnId(thread: ThreadSummary, fallback: string) {
  const turns = thread.turns ?? [];
  return [...turns].reverse().find((turn) => turn.status === "inProgress")?.id
    ?? turns.at(-1)?.id
    ?? fallback;
}

function normalizeUserInput(value: unknown): UserInput | null {
  const input = record(value);
  const type = text(input.type).toLowerCase();
  if (type === "text") return { type: "text", text: text(input.text) };
  if (type === "image") return { type: "image", url: text(input.image_url ?? input.url) };
  if (type === "localimage" || type === "local_image") return { type: "localImage", path: text(input.path) };
  return null;
}

function normalizeTurnItem(value: unknown): ThreadItem | null {
  const item = record(value);
  const rawType = text(item.type);
  const type = rawType.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()).toLowerCase();
  const id = text(item.id, crypto.randomUUID());
  if (type === "usermessage") {
    const content = Array.isArray(item.content)
      ? item.content.map(normalizeUserInput).filter((entry): entry is UserInput => entry !== null)
      : [{ type: "text", text: text(item.message) } satisfies UserInput];
    return { type: "userMessage", id, content };
  }
  if (type === "agentmessage") {
    const content = Array.isArray(item.content)
      ? item.content.map((part) => text(record(part).text)).join("")
      : text(item.text ?? item.message);
    return { type: "agentMessage", id, text: content };
  }
  if (type === "reasoning") {
    return {
      type: "reasoning",
      id,
      summary: Array.isArray(item.summary_text) ? item.summary_text.map(String) : [],
      content: Array.isArray(item.raw_content) ? item.raw_content.map(String) : [],
    };
  }
  if (type === "plan") return { type: "plan", id, text: text(item.text) };
  if (type === "commandexecution") {
    return {
      type: "commandExecution",
      id,
      command: Array.isArray(item.command) ? item.command.map(String).join(" ") : text(item.command),
      cwd: text(item.cwd),
      status: normalizeStatus(item.status) || "inProgress",
      aggregatedOutput: text(item.aggregated_output) || null,
      exitCode: typeof item.exit_code === "number" ? item.exit_code : null,
    };
  }
  if (type === "filechange") {
    const changes = Array.isArray(item.changes)
      ? item.changes.map((change) => {
          const value = record(change);
          return { path: text(value.path), kind: value.kind, diff: text(value.diff) || undefined };
        })
      : Object.entries(record(item.changes)).map(([path, kind]) => ({ path, kind }));
    return { type: "fileChange", id, status: normalizeStatus(item.status), changes };
  }
  if (type === "mcptoolcall") {
    const invocation = record(item.invocation);
    return {
      type: "mcpToolCall",
      id,
      server: text(item.server ?? invocation.server),
      tool: text(item.tool ?? invocation.tool),
      status: normalizeStatus(item.status),
      arguments: (item.arguments ?? invocation.arguments ?? null) as never,
      result: item.result,
      error: item.error,
    };
  }
  if (type === "websearch") return { type: "webSearch", id, query: text(item.query) };
  if (type === "imageview") return { type: "imageView", id, path: text(item.path) };
  return null;
}

function decodeChunk(value: unknown) {
  if (typeof value !== "string") return "";
  try {
    const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return value;
  }
}

export function reduceCoreEvent(
  source: ThreadSummary,
  event: CoreEvent,
  includeLegacy = false,
): EventReduction {
  const msg = event.msg;
  const type = msg.type;
  let thread = source;

  if (type === "task_started" || type === "turn_started") {
    const turnId = text(msg.turn_id, event.id);
    const ensured = ensureTurn(thread, turnId);
    ensured.turns[ensured.index] = { ...ensured.turns[ensured.index], status: "inProgress" };
    return { thread: { ...thread, turns: ensured.turns }, isSending: true };
  }
  if (type === "task_complete" || type === "turn_complete") {
    const turnId = text(msg.turn_id, currentTurnId(thread, event.id));
    thread = updateTurn(thread, turnId, (turn) => ({
      ...turn,
      status: msg.error ? "failed" : "completed",
      error: msg.error ? { message: text(record(msg.error).message) } : null,
    }));
    return { thread, isSending: false };
  }
  if (type === "turn_aborted") {
    const turnId = currentTurnId(thread, event.id);
    return {
      thread: updateTurn(thread, turnId, (turn) => ({ ...turn, status: "interrupted" })),
      isSending: false,
    };
  }
  if (type === "item_started" || type === "item_completed") {
    const item = normalizeTurnItem(msg.item);
    const turnId = text(msg.turn_id, currentTurnId(thread, event.id));
    if (item) thread = updateItem(thread, turnId, item.id ?? event.id, () => item);
    return { thread };
  }
  if (type === "agent_message_content_delta") {
    const turnId = text(msg.turn_id, currentTurnId(thread, event.id));
    const itemId = text(msg.item_id, `${event.id}:agent`);
    thread = updateItem(thread, turnId, itemId, (existing) => ({
      type: "agentMessage",
      id: itemId,
      text: `${existing?.type === "agentMessage" ? existing.text : ""}${text(msg.delta)}`,
    }));
    return { thread };
  }
  if (type === "plan_delta") {
    const turnId = text(msg.turn_id, currentTurnId(thread, event.id));
    const itemId = text(msg.item_id, `${event.id}:plan`);
    thread = updateItem(thread, turnId, itemId, (existing) => ({
      type: "plan",
      id: itemId,
      text: `${existing?.type === "plan" ? existing.text : ""}${text(msg.delta)}`,
    }));
    return { thread };
  }
  if (type === "reasoning_content_delta" || type === "reasoning_raw_content_delta") {
    const turnId = text(msg.turn_id, currentTurnId(thread, event.id));
    const itemId = text(msg.item_id, `${event.id}:reasoning`);
    thread = updateItem(thread, turnId, itemId, (existing) => {
      const summary = existing?.type === "reasoning" ? [...existing.summary] : [];
      const content = existing?.type === "reasoning" ? [...existing.content] : [];
      const target = type === "reasoning_content_delta" ? summary : content;
      const index = Number(type === "reasoning_content_delta" ? msg.summary_index : msg.content_index) || 0;
      target[index] = `${target[index] ?? ""}${text(msg.delta)}`;
      return { type: "reasoning", id: itemId, summary, content };
    });
    return { thread };
  }
  if (type === "exec_command_output_delta") {
    const itemId = text(msg.call_id, event.id);
    const turnId = currentTurnId(thread, event.id);
    thread = updateItem(thread, turnId, itemId, (existing) => ({
      ...(existing ?? { type: "commandExecution", id: itemId, command: "", cwd: "", status: "inProgress" }),
      aggregatedOutput: `${existing?.type === "commandExecution" ? existing.aggregatedOutput ?? "" : ""}${decodeChunk(msg.chunk)}`,
    } as ThreadItem));
    return { thread };
  }
  if (type === "exec_approval_request") {
    return {
      thread,
      approval: {
        id: text(msg.approval_id ?? msg.call_id, event.id),
        threadId: source.id,
        turnId: text(msg.turn_id) || undefined,
        kind: "command",
        title: "Run this command?",
        command: Array.isArray(msg.command) ? msg.command.map(String).join(" ") : text(msg.command),
        reason: text(msg.reason) || undefined,
        params: msg,
      },
    };
  }
  if (type === "apply_patch_approval_request") {
    return {
      thread,
      approval: {
        id: text(msg.call_id, event.id),
        threadId: source.id,
        turnId: text(msg.turn_id) || undefined,
        kind: "patch",
        title: "Apply these changes?",
        reason: text(msg.reason) || undefined,
        params: msg,
      },
    };
  }

  if (!includeLegacy) return { thread };
  const turnId = currentTurnId(thread, event.id);
  if (type === "user_message") {
    const id = `${event.id}:user`;
    thread = updateItem(thread, turnId, id, () => ({
      type: "userMessage",
      id,
      content: [{ type: "text", text: text(msg.message) }],
    }));
  } else if (type === "agent_message") {
    const id = `${event.id}:agent`;
    thread = updateItem(thread, turnId, id, () => ({ type: "agentMessage", id, text: text(msg.message) }));
  } else if (type === "agent_reasoning") {
    const id = `${event.id}:reasoning`;
    thread = updateItem(thread, turnId, id, (existing) => ({
      type: "reasoning",
      id,
      summary: [...(existing?.type === "reasoning" ? existing.summary : []), text(msg.text)],
      content: existing?.type === "reasoning" ? existing.content : [],
    }));
  } else if (type === "exec_command_begin") {
    const id = text(msg.call_id, event.id);
    thread = updateItem(thread, text(msg.turn_id, turnId), id, () => ({
      type: "commandExecution",
      id,
      command: Array.isArray(msg.command) ? msg.command.map(String).join(" ") : text(msg.command),
      cwd: text(msg.cwd),
      status: "inProgress",
      aggregatedOutput: null,
      exitCode: null,
    }));
  } else if (type === "exec_command_end") {
    const id = text(msg.call_id, event.id);
    thread = updateItem(thread, text(msg.turn_id, turnId), id, () => ({
      type: "commandExecution",
      id,
      command: Array.isArray(msg.command) ? msg.command.map(String).join(" ") : text(msg.command),
      cwd: text(msg.cwd),
      status: normalizeStatus(msg.status) || "completed",
      aggregatedOutput: text(msg.aggregated_output),
      exitCode: typeof msg.exit_code === "number" ? msg.exit_code : null,
    }));
  }
  return { thread };
}

export function hydrateInitialMessages(thread: ThreadSummary) {
  let hydrated: ThreadSummary = { ...thread, turns: [] };
  for (const [index, msg] of (thread.initialMessages ?? []).entries()) {
    hydrated = reduceCoreEvent(
      hydrated,
      { id: `history-${index}`, msg },
      /*includeLegacy*/ true,
    ).thread;
  }
  return hydrated;
}
