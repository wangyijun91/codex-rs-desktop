import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import process from "node:process";
import { app } from "electron";
import type { CodexConnectionStatus, RuntimeEvent } from "../shared/protocol";
import { resolveRuntimeBinary } from "./runtime-path";

interface RuntimeResponse {
  kind: "response";
  id: number;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
}

interface RuntimeEventMessage {
  kind: "event";
  threadId?: string;
  thread_id?: string;
  event: RuntimeEvent["event"];
}

type RuntimeMessage = RuntimeResponse | RuntimeEventMessage;

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

export class RuntimeClient extends EventEmitter {
  #child: ChildProcessWithoutNullStreams | null = null;
  #connectPromise: Promise<CodexConnectionStatus> | null = null;
  #nextId = 1;
  #pending = new Map<number, PendingRequest>();
  #status: CodexConnectionStatus = { state: "disconnected" };

  get status() {
    return this.#status;
  }

  async connect(): Promise<CodexConnectionStatus> {
    if (this.#child && this.#status.state === "connected") return this.#status;
    if (this.#connectPromise) return this.#connectPromise;
    const attempt = this.#startConnection();
    this.#connectPromise = attempt;
    try {
      return await attempt;
    } finally {
      if (this.#connectPromise === attempt) this.#connectPromise = null;
    }
  }

  async #startConnection(): Promise<CodexConnectionStatus> {
    this.#setStatus({ state: "connecting" });
    const binary = resolveRuntimeBinary({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(),
      platform: process.platform,
      override: process.env.CODEX_DESKTOP_RUNTIME_PATH,
    });
    if (!existsSync(binary)) {
      const status: CodexConnectionStatus = {
        state: "error",
        message: `Codex Desktop runtime was not found at ${binary}. Run pnpm runtime:build.`,
      };
      this.#setStatus(status);
      throw new Error(status.message);
    }

    const child = spawn(binary, [], {
      cwd: app.getPath("home"),
      env: { ...process.env, CODEX_DESKTOP_HOST: "electron" },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.#child = child;
    const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
    stdout.on("line", (line) => this.#handleLine(line));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      if (chunk.trim()) console.error(`[codex-runtime] ${chunk.trimEnd()}`);
    });
    child.on("error", (error) => this.#handleExit(child, error));
    child.on("exit", (code, signal) => {
      this.#handleExit(child, new Error(`Codex runtime exited (${code ?? signal ?? "unknown"})`));
    });

    try {
      const initialized = await this.#sendRequest<{ version?: string; codexHome?: string }>(
        "runtime.initialize",
        {},
      );
      const status: CodexConnectionStatus = { state: "connected", ...initialized };
      this.#setStatus(status);
      return status;
    } catch (error) {
      this.#handleExit(child, error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    const child = this.#child;
    this.#child = null;
    this.#connectPromise = null;
    if (child && !child.killed) child.kill();
    this.#rejectPending(new Error("Codex runtime disconnected"));
    this.#setStatus({ state: "disconnected" });
  }

  async request<T>(command: string, payload: unknown = {}): Promise<T> {
    if (!this.#child || this.#status.state !== "connected") {
      await this.connect();
    }
    return this.#sendRequest<T>(command, payload);
  }

  #sendRequest<T>(command: string, payload: unknown): Promise<T> {
    const child = this.#child;
    if (!child?.stdin.writable) throw new Error("Codex runtime is unavailable");
    const id = this.#nextId++;
    const promise = new Promise<T>((resolve, reject) => {
      this.#pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
    });
    child.stdin.write(`${JSON.stringify({ id, command, payload })}\n`);
    return promise;
  }

  #handleLine(line: string) {
    let message: RuntimeMessage;
    try {
      message = JSON.parse(line) as RuntimeMessage;
    } catch (error) {
      console.error("Codex runtime emitted invalid JSON", error, line);
      return;
    }
    if (message.kind === "event") {
      const threadId = message.threadId ?? message.thread_id;
      if (threadId) this.emit("event", { threadId, event: message.event } satisfies RuntimeEvent);
      return;
    }
    const pending = this.#pending.get(message.id);
    if (!pending) return;
    this.#pending.delete(message.id);
    if (message.ok) pending.resolve(message.result);
    else pending.reject(new Error(message.error?.message ?? "Codex runtime request failed"));
  }

  #handleExit(child: ChildProcessWithoutNullStreams, error: Error) {
    if (this.#child !== child) return;
    this.#child = null;
    this.#rejectPending(error);
    this.#setStatus({ state: "error", message: error.message });
  }

  #rejectPending(error: Error) {
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
  }

  #setStatus(status: CodexConnectionStatus) {
    this.#status = status;
    this.emit("status", status);
  }
}
