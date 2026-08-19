/// <reference types="vite/client" />

import type { DesktopApi } from "./shared/desktop-api";

declare global {
  interface Window {
    codex: DesktopApi;
  }
}

export {};
