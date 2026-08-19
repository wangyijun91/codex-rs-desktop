export const DEFAULT_MAX_JSONL_LINE_BYTES = 8 * 1024 * 1024;
export const DEFAULT_STDERR_LIMIT_BYTES = 64 * 1024;

export class JsonlDecoder {
  readonly #maxLineBytes: number;
  #buffer = "";

  constructor(maxLineBytes = DEFAULT_MAX_JSONL_LINE_BYTES) {
    this.#maxLineBytes = maxLineBytes;
  }

  push(chunk: string): string[] {
    this.#buffer += chunk;
    const lines: string[] = [];
    let newlineIndex = this.#buffer.indexOf("\n");

    while (newlineIndex !== -1) {
      let line = this.#buffer.slice(0, newlineIndex);
      this.#buffer = this.#buffer.slice(newlineIndex + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      this.#assertWithinLimit(line);
      if (line.trim()) lines.push(line);
      newlineIndex = this.#buffer.indexOf("\n");
    }

    this.#assertWithinLimit(this.#buffer);
    return lines;
  }

  finish(): string[] {
    if (!this.#buffer.trim()) {
      this.#buffer = "";
      return [];
    }
    const line = this.#buffer.endsWith("\r") ? this.#buffer.slice(0, -1) : this.#buffer;
    this.#buffer = "";
    this.#assertWithinLimit(line);
    return [line];
  }

  reset(): void {
    this.#buffer = "";
  }

  #assertWithinLimit(value: string): void {
    if (Buffer.byteLength(value, "utf8") > this.#maxLineBytes) {
      throw new Error(`Runtime JSONL line exceeds ${this.#maxLineBytes} bytes`);
    }
  }
}

export class BoundedTextLog {
  readonly #limitBytes: number;
  #value = "";

  constructor(limitBytes = DEFAULT_STDERR_LIMIT_BYTES) {
    this.#limitBytes = limitBytes;
  }

  append(chunk: string): void {
    this.#value += chunk;
    const byteLength = Buffer.byteLength(this.#value, "utf8");
    if (byteLength <= this.#limitBytes) return;

    const buffer = Buffer.from(this.#value, "utf8");
    this.#value = buffer.subarray(buffer.length - this.#limitBytes).toString("utf8");
    if (this.#value.charCodeAt(0) === 0xfffd) this.#value = this.#value.slice(1);
  }

  tail(maxBytes = this.#limitBytes): string {
    const buffer = Buffer.from(this.#value, "utf8");
    if (buffer.length <= maxBytes) return this.#value.trim();
    let value = buffer.subarray(buffer.length - maxBytes).toString("utf8");
    if (value.charCodeAt(0) === 0xfffd) value = value.slice(1);
    return value.trim();
  }

  clear(): void {
    this.#value = "";
  }
}
