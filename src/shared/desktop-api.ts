import type {
  CodexConnectionStatus,
  RuntimeEvent,
} from "./protocol";

export interface DesktopApi {
  platform: NodeJS.Platform;
  runtime: {
    connect(): Promise<CodexConnectionStatus>;
    disconnect(): Promise<void>;
    request<T = unknown>(command: string, payload?: unknown): Promise<T>;
    onEvent(listener: (event: RuntimeEvent) => void): () => void;
    onStatus(listener: (status: CodexConnectionStatus) => void): () => void;
  };
  shell: {
    openExternal(url: string): Promise<void>;
    openPath(path: string): Promise<string>;
    showItemInFolder(path: string): Promise<void>;
    selectDirectory(): Promise<string | null>;
    selectImages(): Promise<string[]>;
  };
  window: {
    minimize(): Promise<void>;
    maximize(): Promise<void>;
    close(): Promise<void>;
  };
}
