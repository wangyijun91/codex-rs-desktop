import { accessSync, constants, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const runtimeName = process.platform === "win32"
  ? "codex-desktop-runtime.exe"
  : "codex-desktop-runtime";
const electronDist = packageJson.build?.electronDist;
if (typeof electronDist !== "string" || !electronDist.trim()) {
  throw new Error("build.electronDist must point to the installed Electron distribution");
}
const electronEntry = process.platform === "darwin"
  ? join(electronDist, "Electron.app")
  : join(electronDist, process.platform === "win32" ? "electron.exe" : "electron");

const inputs = [
  packageJson.main,
  "dist-electron/preload/index.cjs",
  "dist/index.html",
  join("runtime", "bin", runtimeName),
  "vendor/CODEX-LICENSE",
  "vendor/CODEX-NOTICE",
  electronEntry,
];

for (const input of inputs) {
  accessSync(join(root, input), constants.R_OK);
}

if (process.platform !== "win32") {
  accessSync(join(root, "runtime", "bin", runtimeName), constants.X_OK);
}

const mainBundle = readFileSync(join(root, packageJson.main), "utf8");
if (mainBundle.includes("data:text/html")) {
  throw new Error("Electron main bundle contains an inlined renderer HTML data URL");
}

const rendererHtml = readFileSync(join(root, "dist", "index.html"), "utf8");
if (/\b(?:src|href)=["']\//.test(rendererHtml)) {
  throw new Error("Renderer HTML contains root-relative assets that cannot load over file://");
}

console.log(`Package inputs verified for ${process.platform}-${process.arch}`);
