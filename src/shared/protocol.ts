export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface CoreEvent {
  id: string;
  msg: { type: string; [key: string]: unknown };
}

export interface RuntimeEvent {
  threadId: string;
  event: CoreEvent;
}

export type CodexConnectionStatus =
  | { state: "disconnected" }
  | { state: "connecting" }
  | { state: "connected"; version?: string; codexHome?: string }
  | { state: "error"; message: string };

export interface ThreadSummary {
  id: string;
  preview: string;
  name: string | null;
  cwd: string;
  createdAt: number | string | null;
  updatedAt: number | string | null;
  status?: { type?: string } | string;
  turns?: Turn[];
  initialMessages?: Array<{ type: string; [key: string]: unknown }> | null;
}

export interface Turn {
  id: string;
  status: string;
  items: ThreadItem[];
  error?: { message?: string } | null;
}

export type UserInput =
  | { type: "text"; text: string; text_elements?: unknown[] }
  | { type: "image"; url: string }
  | { type: "localImage"; path: string };

export type ThreadItem =
  | { type: "userMessage"; id: string; content: UserInput[] }
  | { type: "agentMessage"; id: string; text: string; phase?: string | null }
  | { type: "reasoning"; id: string; summary: string[]; content: string[] }
  | { type: "plan"; id: string; text: string }
  | {
      type: "commandExecution";
      id: string;
      command: string;
      cwd: string;
      status: string;
      aggregatedOutput?: string | null;
      exitCode?: number | null;
      durationMs?: number | null;
    }
  | {
      type: "fileChange";
      id: string;
      status: string;
      changes: Array<{ path: string; kind: unknown; diff?: string }>;
    }
  | {
      type: "mcpToolCall";
      id: string;
      server: string;
      tool: string;
      status: string;
      arguments: JsonValue;
      result?: unknown;
      error?: unknown;
    }
  | { type: "webSearch"; id?: string; query?: string }
  | { type: "imageView"; id: string; path: string };

export interface ModelInfo {
  id: string;
  model: string;
  displayName: string;
  description?: string;
  isDefault?: boolean;
  defaultReasoningEffort?: string;
  supportedReasoningEfforts?: Array<{ reasoningEffort: string; description: string }>;
}

export interface SkillInfo {
  name: string;
  description?: string;
  path?: string;
  enabled?: boolean;
  scope?: string;
}

export interface PluginInfo {
  name: string;
  displayName?: string;
  description?: string;
  enabled?: boolean;
  installed?: boolean;
  icon?: string | null;
  category?: string | null;
  marketplacePath?: string;
}
