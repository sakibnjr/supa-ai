import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const DIST_PUBLIC = path.join(DIST, "public");

async function build(): Promise<void> {
  const startedAt = Date.now();

  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST_PUBLIC, { recursive: true });

  // 1. Bundle TypeScript backend -> dist/server.mjs
  await esbuild.build({
    entryPoints: [path.join(ROOT, "src", "server.ts")],
    outfile: path.join(DIST, "server.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    minify: true,
    sourcemap: true,
    packages: "external",
  });

  // 2. Bundle & minify frontend JS + CSS -> dist/public/
  await esbuild.build({
    entryPoints: [
      path.join(ROOT, "public", "app.js"),
      path.join(ROOT, "public", "styles.css"),
    ],
    outdir: DIST_PUBLIC,
    bundle: true,
    platform: "browser",
    target: "es2022",
    minify: true,
    sourcemap: true,
  });

  // 3. Copy index.html -> dist/public/index.html
  fs.copyFileSync(
    path.join(ROOT, "public", "index.html"),
    path.join(DIST_PUBLIC, "index.html")
  );

  const report = ["server.mjs", "public/app.js", "public/styles.css", "public/index.html"].map(
    (rel) => {
      const sizeKb = (fs.statSync(path.join(DIST, rel)).size / 1024).toFixed(1);
      return `  dist/${rel.padEnd(20)} ${sizeKb} KB`;
    }
  );

  console.log(`Built Supa AI with esbuild in ${Date.now() - startedAt}ms:\n${report.join("\n")}`);
}

build().catch((err) => {
  console.error("Build failed:", err);
  process.exit(1);
});
