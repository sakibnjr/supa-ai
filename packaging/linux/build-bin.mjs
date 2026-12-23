// Build a standalone Linux binary for Supa AI using Node SEA (Single Executable Application)
// Produces a single ELF binary — no Node.js install needed on the target machine.
// Usage (on Linux): node packaging/linux/build-bin.mjs
// Output: dist/linux/supa-ai (TUI CLI) + dist/linux/supa-ai-web (web UI)
//
// Cross-compiling from Windows is not supported by Node SEA — build on the target Linux host.
// On Fedora: sudo dnf install nodejs && node packaging/linux/build-bin.mjs

import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const OUT_DIR = path.join(ROOT, "dist", "linux");

if (process.platform !== "linux") {
  console.error("ERROR: Node SEA Linux binaries must be built on Linux. Run this on your Fedora machine:");
  console.error("  sudo dnf install nodejs npm");
  console.error("  node packaging/linux/build-bin.mjs");
  process.exit(1);
}

console.log("==> Building bundles...");
execSync("npm run build", { cwd: ROOT, stdio: "inherit" });
execSync("npm run build:cli:cjs", { cwd: ROOT, stdio: "inherit" });

fs.mkdirSync(OUT_DIR, { recursive: true });

// Copy web UI static assets
const publicSrc = path.join(ROOT, "dist", "public");
if (fs.existsSync(publicSrc)) {
  fs.rmSync(path.join(OUT_DIR, "public"), { recursive: true, force: true });
  fs.cpSync(publicSrc, path.join(OUT_DIR, "public"), { recursive: true });
}

function buildSEA(entryFile, outName) {
  const seaConfigPath = path.join(OUT_DIR, `sea-config-${outName}.json`);
  const blobPath = path.join(OUT_DIR, `sea-${outName}.blob`);

  fs.writeFileSync(seaConfigPath, JSON.stringify({
    main: entryFile,
    output: blobPath,
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
  }, null, 2));

  console.log(`==> Generating SEA blob for ${outName}...`);
  execSync(`node --experimental-sea-config "${seaConfigPath}"`, { cwd: ROOT, stdio: "inherit" });

  const target = path.join(OUT_DIR, outName);
  fs.copyFileSync(process.execPath, target);
  fs.chmodSync(target, 0o755);

  console.log(`==> Injecting blob into ${outName}...`);
  execSync(
    `npx --yes postject "${target}" NODE_SEA_BLOB "${blobPath}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`,
    { cwd: ROOT, stdio: "inherit" }
  );

  const sizeMB = (fs.statSync(target).size / 1024 / 1024).toFixed(1);
  console.log(`==> Built ${target} (${sizeMB} MB)`);
}

// TUI CLI binary
buildSEA(path.join(ROOT, "dist", "cli.cjs"), "supa-ai");

// Web UI binary (optional — defaults to local Ollama)
const webEntry = path.join(OUT_DIR, "web-entry.cjs");
fs.writeFileSync(webEntry,
  `process.env.PORT = process.env.PORT || "3003";\n` +
  `if (!process.env.ENDPOINT_URL) process.env.ENDPOINT_URL = "http://localhost:11434";\n` +
  `require("../server.cjs");\n`
);
const webBundle = path.join(OUT_DIR, "web-bundle.cjs");
execSync(`npx esbuild "${webEntry}" --bundle --platform=node --format=cjs --outfile="${webBundle}" --packages=external`, { cwd: ROOT, stdio: "inherit" });
buildSEA(webBundle, "supa-ai-web");

console.log("\n==> Done! Linux binaries in dist/linux/:");
for (const f of fs.readdirSync(OUT_DIR)) {
  if (!f.includes(".") || f.endsWith(".cjs")) continue;
  if (fs.statSync(path.join(OUT_DIR, f)).isFile() && !f.endsWith(".json") && !f.endsWith(".blob")) {
    console.log(`    ${f} (${(fs.statSync(path.join(OUT_DIR, f)).size / 1024 / 1024).toFixed(1)} MB)`);
  }
}
console.log("\nUsage:  dist/linux/supa-ai          (standalone TUI — no Node.js needed)");
console.log("        dist/linux/supa-ai-web      (web UI on :3003)");
