import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizeImagePaths,
  SUPPORTED_IMAGE_EXTENSIONS,
} from "../shared/image-attachments";
import { RuntimeClient } from "./runtime-client";

const runtime = new RuntimeClient();
const windows = new Set<BrowserWindow>();
const mainDirectory = dirname(fileURLToPath(import.meta.url));

function broadcast(channel: string, value: unknown) {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send(channel, value);
  }
}

runtime.on("event", (event) => broadcast("runtime:event", event));
runtime.on("status", (status) => broadcast("runtime:status", status));

function createWindow() {
  const isMac = process.platform === "darwin";
  const window = new BrowserWindow({
    width: 1090,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: "#181818",
    show: false,
    title: "Codex",
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    trafficLightPosition: isMac ? { x: 17, y: 18 } : undefined,
    webPreferences: {
      preload: join(mainDirectory, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  windows.add(window);
  window.on("closed", () => windows.delete(window));
  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    const current = window.webContents.getURL();
    if (url !== current) event.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void window.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void window.loadFile(join(mainDirectory, "../../dist/index.html"));
  }
}

function installIpc() {
  ipcMain.handle("runtime:connect", () => runtime.connect());
  ipcMain.handle("runtime:disconnect", () => runtime.disconnect());
  ipcMain.handle("runtime:request", (_event, command: string, payload?: unknown) => {
    if (!/^[a-z]+(?:\.[a-z]+)*$/.test(command)) throw new Error("Invalid runtime command");
    return runtime.request(command, payload);
  });
  ipcMain.handle("shell:openExternal", (_event, url: string) => {
    if (!/^(https?:|mailto:)/.test(url)) throw new Error("Unsupported external URL");
    return shell.openExternal(url);
  });
  ipcMain.handle("shell:openPath", (_event, path: string) => shell.openPath(path));
  ipcMain.handle("shell:showItemInFolder", (_event, path: string) => shell.showItemInFolder(path));
  ipcMain.handle("shell:selectDirectory", async () => {
    const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  ipcMain.handle("shell:selectImages", async (event) => {
    const options: Electron.OpenDialogOptions = {
      title: "Attach images",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Images", extensions: [...SUPPORTED_IMAGE_EXTENSIONS] }],
    };
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? [] : normalizeImagePaths(result.filePaths);
  });
  ipcMain.handle("window:minimize", (event) => BrowserWindow.fromWebContents(event.sender)?.minimize());
  ipcMain.handle("window:maximize", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });
  ipcMain.handle("window:close", (event) => BrowserWindow.fromWebContents(event.sender)?.close());
}

function installMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [{ role: "appMenu" as const }, { role: "fileMenu" as const }]
      : [{ role: "fileMenu" as const }]),
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  if (process.platform === "win32") app.setAppUserModelId("dev.codex.desktop");
  installIpc();
  installMenu();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  void runtime.disconnect();
});
