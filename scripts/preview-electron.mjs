import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const electronPackage = dirname(require.resolve("electron/package.json"));
const electron = join(electronPackage, "dist", process.platform === "win32" ? "electron.exe" : process.platform === "darwin" ? "Electron.app/Contents/MacOS/Electron" : "electron");

const child = spawn(electron, [projectRoot, ...process.argv.slice(2)], {
  cwd: projectRoot,
  stdio: "inherit",
  windowsHide: false
});

child.once("error", (error) => {
  console.error(`Electron konnte nicht gestartet werden: ${error.message}`);
  process.exitCode = 1;
});

child.once("exit", (code, signal) => {
  if (signal) {
    console.error(`Electron wurde durch Signal ${signal} beendet.`);
    process.exitCode = 1;
  } else {
    process.exitCode = code ?? 1;
  }
});
