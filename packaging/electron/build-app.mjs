// Build the native Supa AI desktop app (Windows) using the locally-installed Electron.
// Produces: dist/app/SupaAI-win32-x64/SupaAI.exe — double-click to open the app window.
// Usage: node packaging/electron/build-app.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const ELECTRON_DIST = path.join(ROOT, "node_modules", "electron", "dist");
const OUT = path.join(ROOT, "dist", "app", "SupaAI-win32-x64");

if (!fs.existsSync(path.join(ELECTRON_DIST, "electron.exe"))) {
  console.error("Electron binary not found. Run: cd node_modules/electron && node install.js");
  process.exit(1);
}

console.log("==> Cleaning output dir...");
fs.rmSync(path.join(ROOT, "dist", "app"), { recursive: true, force: true });

console.log("==> Copying Electron runtime (358 MB)...");
fs.cpSync(ELECTRON_DIST, OUT, { recursive: true });

console.log("==> Renaming electron.exe -> SupaAI.exe...");
fs.renameSync(path.join(OUT, "electron.exe"), path.join(OUT, "SupaAI.exe"));

console.log("==> Adding app files (resources/app)...");
const appDir = path.join(OUT, "resources", "app");
fs.mkdirSync(appDir, { recursive: true });

// package.json for the packaged app — points Electron at our main process
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
fs.writeFileSync(
  path.join(appDir, "package.json"),
  JSON.stringify({ name: "supa-ai", version: pkg.version, main: "packaging/electron/main.cjs" }, null, 2)
);

// Copy what the main process needs: the server bundle + public assets + main.cjs
fs.mkdirSync(path.join(appDir, "dist"), { recursive: true });
fs.cpSync(path.join(ROOT, "dist", "server.cjs"), path.join(appDir, "dist", "server.cjs"));
fs.cpSync(path.join(ROOT, "dist", "public"), path.join(appDir, "dist", "public"), { recursive: true });
fs.mkdirSync(path.join(appDir, "packaging", "electron"), { recursive: true });
fs.cpSync(path.join(ROOT, "packaging", "electron", "main.cjs"), path.join(appDir, "packaging", "electron", "main.cjs"));
if (fs.existsSync(path.join(ROOT, "packaging", "electron", "icon.png"))) {
  fs.cpSync(path.join(ROOT, "packaging", "electron", "icon.png"), path.join(appDir, "packaging", "electron", "icon.png"));
}

// Also bundle the CLI bundle so the app dir is self-sufficient
fs.cpSync(path.join(ROOT, "dist", "cli.cjs"), path.join(appDir, "dist", "cli.cjs"));

// src/config.ts etc. are bundled into server.cjs — but session.ts/config.ts read data at runtime from cwd.
// The main.cjs sets cwd to APP_ROOT = resources/app, so ~/.config is used for config (fine),
// and data/ + agent_workspace/ will be created under resources/app — acceptable for the app.

const sizeMB = fs.statSync(path.join(OUT, "SupaAI.exe")).size / 1024 / 1024;
console.log(`\n==> Done! Native app at:`);
console.log(`    ${OUT}\SupaAI.exe  (${sizeMB.toFixed(0)} MB exe + runtime)`);
console.log(`\nDouble-click SupaAI.exe — native window opens with the sidebar UI. No browser.`);
