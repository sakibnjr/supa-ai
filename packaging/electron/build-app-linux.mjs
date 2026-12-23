// Build the native Supa AI desktop app for LINUX (Electron) — same UI + functionality as Windows.
// Produces: dist/app/supa-ai-linux-x64/supa-ai  (double-click / launch from app menu)
//
// Usage:
//   On Linux:            node packaging/electron/build-app-linux.mjs
//   Cross from Windows:  node packaging/electron/build-app-linux.mjs --electron-zip /path/to/electron-vX-linux-x64.zip
//                         (script auto-downloads from npmmirror if electron binary not found)

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const OUT = path.join(ROOT, "dist", "app", "supa-ai-linux-x64");

const ELECTRON_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", "electron", "package.json"), "utf8")).version;

function findElectronDir() {
  // 1. explicit zip arg
  const zipIdx = process.argv.indexOf("--electron-zip");
  if (zipIdx !== -1 && process.argv[zipIdx + 1]) {
    const dir = path.join(os.tmpdir(), "electron-linux-extract");
    if (!fs.existsSync(path.join(dir, "electron"))) {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      execFileSync("unzip", ["-q", "-o", process.argv[zipIdx + 1], "-d", dir]);
    }
    return dir;
  }
  // 2. already-downloaded linux binary in node_modules (if install ran on linux)
  const localDist = path.join(ROOT, "node_modules", "electron", "dist");
  if (fs.existsSync(path.join(localDist, "electron"))) return localDist;
  // 3. auto-download from npmmirror
  const zipPath = path.join(os.tmpdir(), `electron-v${ELECTRON_VERSION}-linux-x64.zip`);
  const extractDir = path.join(os.tmpdir(), "electron-linux-extract");
  if (!fs.existsSync(path.join(extractDir, "electron"))) {
    if (!fs.existsSync(zipPath)) {
      console.log(`==> Downloading Electron v${ELECTRON_VERSION} linux-x64 (${"~120MB"}) from npmmirror...`);
      execFileSync("curl", ["-sL", "-o", zipPath, `https://npmmirror.com/mirrors/electron/${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-linux-x64.zip`], { stdio: "inherit" });
    }
    console.log("==> Extracting...");
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync("unzip", ["-q", "-o", zipPath, "-d", extractDir]);
  }
  return extractDir;
}

const electronDir = findElectronDir();

console.log("==> Building bundles...");
execSync("npm run build", { cwd: ROOT, stdio: "inherit", shell: true });
execSync("npm run build:cli:cjs", { cwd: ROOT, stdio: "inherit", shell: true });

console.log("==> Cleaning output...");
fs.rmSync(path.join(ROOT, "dist", "app", "supa-ai-linux-x64"), { recursive: true, force: true });

console.log("==> Copying Electron runtime (Linux)...");
fs.cpSync(electronDir, OUT, { recursive: true });

console.log("==> Renaming electron -> supa-ai...");
fs.renameSync(path.join(OUT, "electron"), path.join(OUT, "supa-ai"));
fs.chmodSync(path.join(OUT, "supa-ai"), 0o755);
// chrome-sandbox needs setuid root on Linux
try { fs.chmodSync(path.join(OUT, "chrome-sandbox"), 0o4755); } catch { /* ok */ }

console.log("==> Adding app files (resources/app)...");
const appDir = path.join(OUT, "resources", "app");
fs.mkdirSync(path.join(appDir, "dist"), { recursive: true });
fs.cpSync(path.join(ROOT, "dist", "server.cjs"), path.join(appDir, "dist", "server.cjs"));
fs.cpSync(path.join(ROOT, "dist", "public"), path.join(appDir, "dist", "public"), { recursive: true });
fs.cpSync(path.join(ROOT, "dist", "cli.cjs"), path.join(appDir, "dist", "cli.cjs"));
fs.mkdirSync(path.join(appDir, "packaging", "electron"), { recursive: true });
fs.cpSync(path.join(ROOT, "packaging", "electron", "main.cjs"), path.join(appDir, "packaging", "electron", "main.cjs"));
fs.cpSync(path.join(ROOT, "packaging", "electron", "preload.cjs"), path.join(appDir, "packaging", "electron", "preload.cjs"));
if (fs.existsSync(path.join(ROOT, "packaging", "electron", "icon.png"))) {
  fs.cpSync(path.join(ROOT, "packaging", "electron", "icon.png"), path.join(appDir, "packaging", "electron", "icon.png"));
}
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
fs.writeFileSync(
  path.join(appDir, "package.json"),
  JSON.stringify({ name: "supa-ai", version: pkg.version, main: "packaging/electron/main.cjs" }, null, 2)
);

// Desktop entry template (RPM/install script rewrites Exec/Icon to final paths)
fs.writeFileSync(path.join(OUT, "supa-ai.desktop"), `[Desktop Entry]
Name=Supa AI
Comment=Autonomous AI coding agent (native app)
Exec=supa-ai
Icon=supa-ai
Type=Application
Categories=Development;Utility;
Terminal=false
StartupNotify=true
`);

console.log(`\n==> Done! Linux native app at:`);
console.log(`    ${OUT}/supa-ai`);
console.log(`\nSame UI + functionality as Windows (same server.cjs, same dist/public, same main.cjs).`);
console.log(`Run:  ${OUT}/supa-ai   (or install the RPM which puts it on PATH + app menu)`);
