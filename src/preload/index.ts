import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi } from "../shared/desktop-api";
import type { CodexConnectionStatus, RuntimeEvent } from "../shared/protocol";

const api: DesktopApi = {
  platform: process.platform,
  runtime: {
    connect: () => ipcRenderer.invoke("runtime:connect"),
    disconnect: () => ipcRenderer.invoke("runtime:disconnect"),
    request: (command, payload) => ipcRenderer.invoke("runtime:request", command, payload),
    onEvent(listener) {
      const handler = (_event: Electron.IpcRendererEvent, value: RuntimeEvent) => listener(value);
      ipcRenderer.on("runtime:event", handler);
      return () => ipcRenderer.removeListener("runtime:event", handler);
    },
    onStatus(listener) {
      const handler = (_event: Electron.IpcRendererEvent, value: CodexConnectionStatus) => listener(value);
      ipcRenderer.on("runtime:status", handler);
      return () => ipcRenderer.removeListener("runtime:status", handler);
    },
  },
  shell: {
    openExternal: (url) => ipcRenderer.invoke("shell:openExternal", url),
    openPath: (path) => ipcRenderer.invoke("shell:openPath", path),
    showItemInFolder: (path) => ipcRenderer.invoke("shell:showItemInFolder", path),
    selectDirectory: () => ipcRenderer.invoke("shell:selectDirectory"),
    selectImages: () => ipcRenderer.invoke("shell:selectImages"),
  },
  window: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    maximize: () => ipcRenderer.invoke("window:maximize"),
    close: () => ipcRenderer.invoke("window:close"),
  },
};

contextBridge.exposeInMainWorld("codex", api);
