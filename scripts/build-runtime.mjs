import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rustWorkspace = join(root, "vendor", "codex-rs");
const manifest = join(rustWorkspace, "Cargo.toml");
const release = !process.argv.includes("--debug");
const cargoArgs = [
  "build",
  "--locked",
  "--manifest-path",
  manifest,
  "-p",
  "codex-desktop-runtime",
];
if (release) cargoArgs.push("--release");

const result = spawnSync(process.env.CARGO || "cargo", cargoArgs, {
  cwd: rustWorkspace,
  env: process.env,
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

const extension = process.platform === "win32" ? ".exe" : "";
const cargoTargetDirectory = process.env.CARGO_TARGET_DIR
  ? resolve(rustWorkspace, process.env.CARGO_TARGET_DIR)
  : join(rustWorkspace, "target");
const source = join(
  cargoTargetDirectory,
  release ? "release" : "debug",
  `codex-desktop-runtime${extension}`,
);
const outputDirectory = join(root, "runtime", "bin");
const destination = join(outputDirectory, `codex-desktop-runtime${extension}`);
rmSync(outputDirectory, { recursive: true, force: true });
mkdirSync(outputDirectory, { recursive: true });
copyFileSync(source, destination);
if (process.platform !== "win32") chmodSync(destination, 0o755);

console.log(`Desktop runtime copied to ${destination}`);
