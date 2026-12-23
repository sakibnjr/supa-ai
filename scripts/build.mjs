import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const DIST_PUBLIC = path.join(DIST, "public");

async function build() {
  const startedAt = Date.now();

  // Only clean what we rebuild — preserve dist/windows/, dist/app/, dist/rpm/ and other artifacts
  fs.rmSync(DIST_PUBLIC, { recursive: true, force: true });
  fs.mkdirSync(DIST_PUBLIC, { recursive: true });
  for (const f of ["server.mjs", "server.cjs", "server.mjs.map", "cli.mjs", "cli.cjs"]) {
    fs.rmSync(path.join(DIST, f), { force: true });
  }

  await esbuild.build({
    entryPoints: [path.join(ROOT, "src", "server.ts")],
    outfile: path.join(DIST, "server.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    minify: true,
    sourcemap: false,
    packages: "external",
  });

  // CJS build for Windows SEA single-executable
  await esbuild.build({
    entryPoints: [path.join(ROOT, "src", "server.ts")],
    outfile: path.join(DIST, "server.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    minify: true,
    packages: "external",
  });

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
    sourcemap: false,
  });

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
