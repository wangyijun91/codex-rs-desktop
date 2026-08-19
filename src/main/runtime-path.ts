import { join } from "node:path";

interface RuntimeBinaryOptions {
  isPackaged: boolean;
  resourcesPath: string;
  appPath: string;
  platform: NodeJS.Platform;
  override?: string;
}

export function resolveRuntimeBinary({
  isPackaged,
  resourcesPath,
  appPath,
  platform,
  override,
}: RuntimeBinaryOptions) {
  if (!isPackaged && override?.trim()) return override;
  const extension = platform === "win32" ? ".exe" : "";
  const name = `codex-desktop-runtime${extension}`;
  return isPackaged
    ? join(resourcesPath, "runtime", name)
    : join(appPath, "runtime", "bin", name);
}
