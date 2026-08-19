import { describe, expect, it } from "vitest";
import { resolveRuntimeBinary } from "./runtime-path";

describe("resolveRuntimeBinary", () => {
  it("always selects the bundled runtime for a packaged application", () => {
    expect(resolveRuntimeBinary({
      isPackaged: true,
      resourcesPath: "/Applications/Codex Desktop.app/Contents/Resources",
      appPath: "/ignored",
      platform: "darwin",
      override: "/tmp/external-runtime",
    })).toBe("/Applications/Codex Desktop.app/Contents/Resources/runtime/codex-desktop-runtime");
  });

  it("allows a runtime override during development", () => {
    expect(resolveRuntimeBinary({
      isPackaged: false,
      resourcesPath: "/ignored",
      appPath: "/workspace/codex-desktop",
      platform: "linux",
      override: "/tmp/custom-runtime",
    })).toBe("/tmp/custom-runtime");
  });

  it("uses the Windows executable name", () => {
    expect(resolveRuntimeBinary({
      isPackaged: true,
      resourcesPath: "C:\\Codex\\resources",
      appPath: "C:\\ignored",
      platform: "win32",
    })).toMatch(/runtime[\\/]codex-desktop-runtime\.exe$/);
  });
});
