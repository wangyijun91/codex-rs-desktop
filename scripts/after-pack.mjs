import { access, rename, rm } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";

export default async function afterPack(context) {
  const { appOutDir, electronPlatformName, packager } = context;
  const isMac = electronPlatformName === "darwin" || electronPlatformName === "mas";
  const resources = isMac
    ? join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources")
    : join(appOutDir, "resources");
  const runtimeName = electronPlatformName === "win32"
    ? "codex-desktop-runtime.exe"
    : "codex-desktop-runtime";

  await rm(join(resources, "default_app.asar"), { force: true });

  if (!isMac) {
    const electronLicense = join(appOutDir, "LICENSE");
    const normalizedElectronLicense = join(appOutDir, "LICENSE.electron.txt");
    try {
      await access(electronLicense, constants.R_OK);
      await rm(normalizedElectronLicense, { force: true });
      await rename(electronLicense, normalizedElectronLicense);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }

  const required = [
    join(resources, "app.asar"),
    join(resources, "runtime", runtimeName),
    join(resources, "licenses", "CODEX-LICENSE"),
    join(resources, "licenses", "CODEX-NOTICE"),
  ];
  await Promise.all(required.map((path) => access(path, constants.R_OK)));
  if (electronPlatformName !== "win32") {
    await access(join(resources, "runtime", runtimeName), constants.X_OK);
  }
}
