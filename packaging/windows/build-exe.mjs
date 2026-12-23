// Build a single-file Windows .exe for Supa AI using Node SEA (Single Executable Application)
// Usage: node packaging/windows/build-exe.mjs
// Output: dist/windows/supa-ai.exe (CLI) + dist/windows/supa-ai-web.exe (web UI)
// Requires: Node 22+, postject (auto-installed via npx)

import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const OUT_DIR = path.join(ROOT, "dist", "windows");

console.log("==> Building bundles...");
execSync("npm run build", { cwd: ROOT, stdio: "inherit" });
execSync("npm run build:cli", { cwd: ROOT, stdio: "inherit" });
execSync("npm run build:cli:cjs", { cwd: ROOT, stdio: "inherit" });

fs.mkdirSync(OUT_DIR, { recursive: true });

// Copy web UI static assets next to the EXEs so the server can serve them
// (SEA bundles only JS; index.html/styles.css/app.js are read from disk at runtime)
const publicSrc = path.join(ROOT, "dist", "public");
const publicDst = path.join(OUT_DIR, "public");
if (fs.existsSync(publicSrc)) {
  fs.rmSync(publicDst, { recursive: true, force: true });
  fs.mkdirSync(publicDst, { recursive: true });
  for (const f of fs.readdirSync(publicSrc)) {
    if (f.endsWith(".map")) continue; // don't ship sourcemaps
    fs.copyFileSync(path.join(publicSrc, f), path.join(publicDst, f));
  }
  console.log("==> Copied dist/public -> dist/windows/public (no .map)");
}

function buildSEA(entryFile, outExe) {
  const seaConfigPath = path.join(OUT_DIR, `sea-config-${path.basename(outExe, ".exe")}.json`);
  const blobPath = path.join(OUT_DIR, `sea-${path.basename(outExe, ".exe")}.blob`);

  const seaConfig = {
    main: entryFile,
    output: blobPath,
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
  };
  fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));

  console.log(`==> Generating SEA blob for ${outExe}...`);
  execSync(`node --experimental-sea-config "${seaConfigPath}"`, { cwd: ROOT, stdio: "inherit" });

  // Copy the node.exe binary
  const nodeExe = process.execPath;
  const targetExe = path.join(OUT_DIR, outExe);
  fs.copyFileSync(nodeExe, targetExe);

  console.log(`==> Injecting blob into ${outExe}...`);
  execSync(
    `npx --yes postject "${targetExe}" NODE_SEA_BLOB "${blobPath}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`,
    { cwd: ROOT, stdio: "inherit" }
  );

  const sizeMB = (fs.statSync(targetExe).size / 1024 / 1024).toFixed(1);
  console.log(`==> Built ${targetExe} (${sizeMB} MB)`);
}

// CLI exe — use CJS bundle for SEA compatibility
buildSEA(path.join(ROOT, "dist", "cli.cjs"), "supa-ai.exe");

// Web UI exe — point SEA directly at the CJS server bundle with local defaults
const webEntry = path.join(OUT_DIR, "web-entry.cjs");
fs.writeFileSync(
  webEntry,
  `// Default to LOCAL Ollama for the Windows desktop app (override with env vars)\n` +
  `process.env.PORT = process.env.PORT || "3003";\n` +
  `if (!process.env.ENDPOINT_URL) process.env.ENDPOINT_URL = "http://localhost:11434";\n` +
  `require("../server.cjs");\n`
);
// Bundle the web entry + server into one CJS file for SEA
const webBundle = path.join(OUT_DIR, "web-bundle.cjs");
execSync(
  `npx esbuild "${webEntry}" --bundle --platform=node --format=cjs --outfile="${webBundle}" --packages=external`,
  { cwd: ROOT, stdio: "inherit" }
);
buildSEA(webBundle, "supa-ai-web.exe");

console.log("\n==> Done! Windows executables in dist/windows/:");
for (const f of fs.readdirSync(OUT_DIR)) {
  if (f.endsWith(".exe")) {
    const sizeMB = (fs.statSync(path.join(OUT_DIR, f)).size / 1024 / 1024).toFixed(1);
    console.log(`    ${f} (${sizeMB} MB)`);
  }
}

// Clean SEA temp artifacts (blobs, configs, entry bundles) — not needed after injection
for (const f of fs.readdirSync(OUT_DIR)) {
  if (f.endsWith(".blob") || f.endsWith(".json") || f.endsWith("-entry.cjs") || f.endsWith("-bundle.cjs") || f === "web-launcher.cjs") {
    fs.rmSync(path.join(OUT_DIR, f), { force: true });
  }
}
console.log("    (temp SEA artifacts cleaned)");
console.log("\nUsage:  supa-ai.exe          (coding CLI)");
console.log("        supa-ai-web.exe      (web UI on http://localhost:3003)");
