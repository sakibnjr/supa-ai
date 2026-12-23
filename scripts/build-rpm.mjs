// Zero-dependency RPM builder — writes a valid binary RPM (lead + signature header + main header + gzip'd cpio newc payload)
// Usage: node scripts/build-rpm.mjs
// Output: dist/rpm/supa-ai-2.0.0-3.fc42.x86_64.rpm
// Works on any OS (pure Node). Install on Fedora with: sudo dnf install ./supa-ai-*.rpm

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const NAME = "supa-ai";
const VERSION = "2.0.0";
const RELEASE = "3.fc42";
const ARCH = "x86_64";
const RPMFILE = path.join(ROOT, "dist", "rpm", `${NAME}-${VERSION}-${RELEASE}.${ARCH}.rpm`);

// ---------- RPM tag constants ----------
const T = {
  NAME: 1000, VERSION: 1001, RELEASE: 1002, EPOCH: 1003,
  SUMMARY: 1004, DESCRIPTION: 1005, BUILDTIME: 1006, BUILDHOST: 1007,
  SIZE: 1008, VENDOR: 1011, LICENSE: 1014, PACKAGER: 1015, GROUP: 1016,
  URL: 1020, OS: 1021, ARCH: 1022,
  FILEMODES: 1030, FILESIZES: 1028, FILEMTIMES: 1034, FILEDIGESTS: 1035,
  FILEFLAGS: 1037, FILEUSERNAME: 1039, FILEGROUPNAME: 1040,
  SOURCERPM: 1044, PROVIDES: 1047, REQUIRENAME: 1049,
  DIRINDEXES: 1116, BASENAMES: 1117, DIRNAMES: 1118,
  RPMVERSION: 1064, PAYLOADFORMAT: 1124, PAYLOADCOMPRESSOR: 1125, PAYLOADFLAGS: 1126,
  FILEDIGESTALGO: 5011, HEADERIMMUTABLE: 63, SIGSIZE: 1008,
};
const TYPE = { INT32: 4, STRING: 6, BIN: 7, STRING_ARRAY: 8, I18NSTRING: 9 };

// ---------- Header builder ----------
function packEntry(tag, type, offset, count) {
  const b = Buffer.alloc(16);
  b.writeInt32BE(tag, 0); b.writeInt32BE(type, 4); b.writeInt32BE(offset, 8); b.writeInt32BE(count, 12);
  return b;
}

function encodeValue(type, value) {
  if (type === TYPE.INT32) { const b = Buffer.alloc(4); b.writeInt32BE(value, 0); return b; }
  if (type === TYPE.STRING) return Buffer.concat([Buffer.from(value, "utf8"), Buffer.from([0])]);
  if (type === TYPE.I18NSTRING) return Buffer.concat([Buffer.from(value, "utf8"), Buffer.from([0])]);
  if (type === TYPE.STRING_ARRAY) return Buffer.concat(value.map((s) => Buffer.concat([Buffer.from(s, "utf8"), Buffer.from([0])])));
  if (type === TYPE.BIN) return Buffer.from(value);
  throw new Error("bad type " + type);
}

function buildHeader(entries, { immutable = false } = {}) {
  // entries: [{tag, type, value}] — will be sorted by tag; immutable adds region trailer
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  let data = Buffer.alloc(0);
  const index = [];
  for (const e of sorted) {
    const enc = encodeValue(e.type, e.value);
    index.push({ tag: e.tag, type: e.type, offset: data.length, count: e.type === TYPE.INT32 ? 1 : e.type === TYPE.BIN ? enc.length : e.value.length ?? 1, data: enc });
    data = Buffer.concat([data, enc]);
  }
  let allIndex = index.map((e) => packEntry(e.tag, e.type, e.offset, e.count));
  let allData = data;
  if (immutable) {
    // Region covers all real entries: size = 16*N + data.length
    const regionSize = 16 * sorted.length + data.length;
    const trailer = packEntry(T.HEADERIMMUTABLE, TYPE.BIN, -regionSize, 16);
    // insert trailer entry in tag order (63 sorts naturally)
    allIndex = [...index.map((e) => packEntry(e.tag, e.type, e.offset, e.count)), trailer]
      .sort((a, b) => a.readInt32BE(0) - b.readInt32BE(0));
    allData = Buffer.concat([data, trailer]); // trailer data = the 16-byte entry itself
  }
  const nindex = allIndex.length;
  const header = Buffer.alloc(16);
  header[0] = 0x8e; header[1] = 0xad; header[2] = 0xe8; header[3] = 0x01;
  header.writeInt32BE(0, 4); // reserved
  header.writeInt32BE(nindex, 8);
  header.writeInt32BE(allData.length, 12);
  return Buffer.concat([header, ...allIndex, allData]);
}

// ---------- cpio newc ----------
function cpioNewc(files) {
  // files: [{path (no leading /), mode, data:Buffer|null (null=dir)}]
  const chunks = [];
  let ino = 1;
  const push = (buf) => chunks.push(buf);
  const pad4 = (n) => (n % 4 === 0 ? 0 : 4 - (n % 4));

  for (const f of files) {
    const name = f.path;
    const nameBuf = Buffer.from(name + "\0", "utf8");
    const filesize = f.data ? f.data.length : 0;
    const hdr = Buffer.alloc(110);
    hdr.write("070701", 0, "ascii");
    const fields = [ino++, f.mode, 0, 0, 1, Math.floor(Date.now() / 1000), filesize, 0, 0, 0, 0, nameBuf.length, 0];
    fields.forEach((v, i) => hdr.write(v.toString(16).padStart(8, "0"), 6 + i * 8, "ascii"));
    push(hdr); push(nameBuf);
    const pad = pad4(110 + nameBuf.length);
    if (pad) push(Buffer.alloc(pad));
    if (f.data) { push(f.data); const p2 = pad4(f.data.length); if (p2) push(Buffer.alloc(p2)); }
  }
  // trailer
  const tname = Buffer.from("TRAILER!!!\0", "utf8");
  const thdr = Buffer.alloc(110);
  thdr.write("070701", 0, "ascii");
  const tfields = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, tname.length, 0];
  tfields.forEach((v, i) => thdr.write(v.toString(16).padStart(8, "0"), 6 + i * 8, "ascii"));
  push(thdr); push(tname);
  const pad = pad4(110 + tname.length); if (pad) push(Buffer.alloc(pad));
  return Buffer.concat(chunks);
}

// ---------- Stage file tree ----------
function stage() {
  console.log("==> Building bundles...");
  execSync("npm run build", { cwd: ROOT, stdio: "inherit", shell: true });
  execSync("npm run build:cli:cjs", { cwd: ROOT, stdio: "inherit", shell: true });
  if (!fs.existsSync(path.join(ROOT, "dist", "app", "supa-ai-linux-x64", "supa-ai"))) {
    console.log("==> Building Linux Electron app...");
    execSync("node packaging/electron/build-app-linux.mjs", { cwd: ROOT, stdio: "inherit", shell: true });
  }

  const S = "/"; // rpm paths use /
  const files = [];
  const addFile = (rpmPath, srcOrContent, mode = 0o100755) => {
    const data = Buffer.isBuffer(srcOrContent) ? srcOrContent : fs.readFileSync(srcOrContent);
    files.push({ path: rpmPath.replace(/^\//, ""), mode, data });
  };
  const addDir = (rpmPath) => files.push({ path: rpmPath.replace(/^\//, ""), mode: 0o40755, data: null });
  const addText = (rpmPath, text, mode = 0o100755) => addFile(rpmPath, Buffer.from(text, "utf8"), mode);

  // Directory entries (parents first)
  const dirs = new Set();
  const ensureDirs = (p) => {
    const parts = p.replace(/^\//, "").split("/").filter(Boolean);
    for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  };

  const APP = "/usr/lib/supa-ai/app";
  const electronSrc = path.join(ROOT, "dist", "app", "supa-ai-linux-x64");

  if (!LITE) {
    // collect electron app files (pruned: en-US locale only, no .map, no LICENSES)
    const walk = (dir, rel) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (rel === "locales" && e.name !== "en-US.pak") continue;
          walk(full, r);
        } else {
          if (e.name.endsWith(".map")) continue;
          if (e.name.startsWith("LICENSE")) continue;
          ensureDirs(`${APP}/${rel}`);
          addFile(`${APP}/${r}`, full, fs.statSync(full).mode & 0o777 | 0o100000);
        }
      }
    };
    ensureDirs(APP);
    walk(electronSrc, "");
  }

  // /usr/bin wrappers
  ensureDirs("/usr/bin");
  if (LITE) {
    // LITE: TUI is the primary command; web optional. No GUI launcher.
    addText("/usr/bin/supa-ai", `#!/usr/bin/env bash\nexec node /usr/share/supa-ai/dist/cli.cjs "$@"\n`);
  } else {
    addText("/usr/bin/supa-ai", `#!/usr/bin/env bash\nexec /usr/lib/supa-ai/app/supa-ai "$@"\n`);
  }
  addText("/usr/bin/supa-ai-tui", `#!/usr/bin/env bash\nexec node /usr/share/supa-ai/dist/cli.cjs "$@"\n`);
  addText("/usr/bin/supa-ai-web", `#!/usr/bin/env bash\nexport PORT="\${PORT:-3003}"\nexport ENDPOINT_URL="\${ENDPOINT_URL:-http://localhost:11434}"\nexec node /usr/share/supa-ai/dist/server.cjs\n`);

  // /usr/share/supa-ai app files
  ensureDirs("/usr/share/supa-ai/dist");
  addFile("/usr/share/supa-ai/dist/server.cjs", path.join(ROOT, "dist", "server.cjs"), 0o100644);
  addFile("/usr/share/supa-ai/dist/cli.cjs", path.join(ROOT, "dist", "cli.cjs"), 0o100644);
  const pubSrc = path.join(ROOT, "dist", "public");
  for (const f of fs.readdirSync(pubSrc)) {
    if (f.endsWith(".map")) continue;
    ensureDirs("/usr/share/supa-ai/dist/public");
    addFile(`/usr/share/supa-ai/dist/public/${f}`, path.join(pubSrc, f), 0o100644);
  }
  ensureDirs("/usr/share/supa-ai/src");
  for (const f of fs.readdirSync(path.join(ROOT, "src"))) {
    ensureDirs(`/usr/share/supa-ai/src`);
    addFile(`/usr/share/supa-ai/src/${f}`, path.join(ROOT, "src", f), 0o100644);
  }
  addFile("/usr/share/supa-ai/package.json", path.join(ROOT, "package.json"), 0o100644);
  if (fs.existsSync(path.join(ROOT, "README.md"))) addFile("/usr/share/supa-ai/README.md", path.join(ROOT, "README.md"), 0o100644);
  if (fs.existsSync(path.join(ROOT, "LICENSE"))) addFile("/usr/share/supa-ai/LICENSE", path.join(ROOT, "LICENSE"), 0o100644);

  // desktop entry + icon (GUI only)
  if (!LITE) {
    ensureDirs("/usr/share/applications");
    addText("/usr/share/applications/supa-ai.desktop", `[Desktop Entry]
Name=Supa AI
Comment=Autonomous AI coding agent (native app)
Exec=/usr/bin/supa-ai
Icon=supa-ai
Type=Application
Categories=Development;Utility;
Terminal=false
StartupNotify=true
`, 0o100644);
    ensureDirs("/usr/share/icons/hicolor/256x256/apps");
    const iconSrc = path.join(ROOT, "packaging", "electron", "icon.png");
    if (fs.existsSync(iconSrc)) addFile("/usr/share/icons/hicolor/256x256/apps/supa-ai.png", iconSrc, 0o100644);
  }

  // systemd unit
  ensureDirs("/usr/lib/systemd/system");
  addText("/usr/lib/systemd/system/supa-ai-web.service", `[Unit]
Description=Supa AI Web UI (port 3003)
After=network.target ollama.service
Wants=ollama.service

[Service]
Type=simple
WorkingDirectory=/usr/share/supa-ai
Environment="PORT=3003"
Environment="ENDPOINT_URL=http://localhost:11434"
ExecStart=/usr/bin/supa-ai-web
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
`, 0o100644);

  // default config
  ensureDirs("/etc/supa-ai");
  addText("/etc/supa-ai/config.json", JSON.stringify({
    endpoint: "http://localhost:11434",
    model: "huihui_ai/qwen3.6-abliterated:35b",
    permissionMode: "auto",
    enableThinking: false,
    enableTools: true,
    workingDirectory: "~",
    contextWindow: 8192,
    compactThreshold: 12,
    projects: [],
    userName: "Md Najmus Sakib Nahid",
  }, null, 2) + "\n", 0o100644);

  // add directory entries
  for (const d of [...dirs].sort()) addDir("/" + d);

  // sort: dirs before files not required by cpio; keep stable
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

// ---------- Build RPM ----------
const LITE = process.argv.includes("--lite"); // no Electron GUI — TUI + web only (tiny)

function build() {
  const files = stage();
  console.log(`==> Staged ${files.length} entries (${LITE ? "LITE — no GUI" : "full GUI"})`);

  const cpio = cpioNewc(files);
  // xz compresses ~2x better than gzip — RPM supports payloadcompressor=xz natively
  let payload, compressor, pflags;
  try {
    execSync(`xz -6 -T0 -c -`, { input: cpio, stdio: ["pipe", "pipe", "inherit"] });
  } catch { /* fallthrough */ }
  const xzBin = "xz";
  payload = execSync(`${xzBin} -9 -T0 -c`, { input: cpio, maxBuffer: 1024 * 1024 * 1024 });
  compressor = "xz"; pflags = "6";
  console.log(`==> Payload: cpio ${(cpio.length / 1048576).toFixed(0)}MB -> xz ${(payload.length / 1048576).toFixed(1)}MB`);

  // file metadata arrays
  const basenames = [], dirnames = [], dirindexes = [], filemodes = [], filesizes = [], filemtimes = [], filedigests = [];
  const dirMap = new Map();
  const now = Math.floor(Date.now() / 1000);
  let totalSize = 0;
  for (const f of files) {
    const parts = f.path.split("/");
    const base = parts.pop();
    const dir = parts.join("/") + "/";
    if (!dirMap.has(dir)) dirMap.set(dir, dirnames.length), dirnames.push(dir);
    basenames.push(base);
    dirindexes.push(dirMap.get(dir));
    filemodes.push(f.mode & 0xffff);
    const sz = f.data ? f.data.length : 0;
    filesizes.push(sz);
    totalSize += sz;
    filemtimes.push(now);
    filedigests.push(f.data ? crypto.createHash("md5").update(f.data).digest("hex") : "");
  }

  const mainEntries = [
    { tag: T.NAME, type: TYPE.STRING, value: NAME },
    { tag: T.VERSION, type: TYPE.STRING, value: VERSION },
    { tag: T.RELEASE, type: TYPE.STRING, value: RELEASE },
    { tag: T.SUMMARY, type: TYPE.I18NSTRING, value: "Supa AI - Native desktop app + TUI coding agent" },
    { tag: T.DESCRIPTION, type: TYPE.I18NSTRING, value: "Supa AI is a native desktop app (Electron) and standalone TUI coding agent. Same UI and functionality as Windows: sidebar projects/sessions, composer, live tool trace, inline permission cards, 37 agent tools operating on your project folder (shell, file edit, patches, git, glob/grep, tests, web, images). Publisher: Md Najmus Sakib Nahid." },
    { tag: T.BUILDTIME, type: TYPE.INT32, value: now },
    { tag: T.BUILDHOST, type: TYPE.STRING, value: "supa-ai-builder" },
    { tag: T.SIZE, type: TYPE.INT32, value: totalSize },
    { tag: T.VENDOR, type: TYPE.STRING, value: "Md Najmus Sakib Nahid" },
    { tag: T.LICENSE, type: TYPE.STRING, value: "MIT" },
    { tag: T.PACKAGER, type: TYPE.STRING, value: "Md Najmus Sakib Nahid" },
    { tag: T.GROUP, type: TYPE.I18NSTRING, value: "Development/Tools" },
    { tag: T.URL, type: TYPE.STRING, value: "https://github.com/sakibnjr/supa-ai" },
    { tag: T.OS, type: TYPE.STRING, value: "linux" },
    { tag: T.ARCH, type: TYPE.STRING, value: ARCH },
    { tag: T.SOURCERPM, type: TYPE.STRING, value: `${NAME}-${VERSION}-${RELEASE}.src.rpm` },
    { tag: T.PROVIDES, type: TYPE.STRING_ARRAY, value: [`${NAME} = ${VERSION}-${RELEASE}`, `${NAME}(x86-64) = ${VERSION}-${RELEASE}`] },
    { tag: T.REQUIRENAME, type: TYPE.STRING_ARRAY, value: ["ollama", "libgtk-3.so.0()(64bit)", "libnss3.so()(64bit)", "libasound.so.2()(64bit)", "libgbm.so.1()(64bit)"] },
    { tag: T.RPMVERSION, type: TYPE.STRING, value: "4.19.1" },
    { tag: T.PAYLOADFORMAT, type: TYPE.STRING, value: "cpio" },
    { tag: T.PAYLOADCOMPRESSOR, type: TYPE.STRING, value: compressor },
    { tag: T.PAYLOADFLAGS, type: TYPE.STRING, value: pflags },
    { tag: T.FILEDIGESTALGO, type: TYPE.INT32, value: 1 },
    { tag: T.BASENAMES, type: TYPE.STRING_ARRAY, value: basenames },
    { tag: T.DIRNAMES, type: TYPE.STRING_ARRAY, value: dirnames },
    { tag: T.DIRINDEXES, type: TYPE.INT32, value: dirindexes },
    { tag: T.FILEMODES, type: TYPE.INT32, value: filemodes },
    { tag: T.FILESIZES, type: TYPE.INT32, value: filesizes },
    { tag: T.FILEMTIMES, type: TYPE.INT32, value: filemtimes },
    { tag: T.FILEDIGESTS, type: TYPE.STRING_ARRAY, value: filedigests },
    { tag: T.FILEFLAGS, type: TYPE.INT32, value: files.map(() => 0) },
    { tag: T.FILEUSERNAME, type: TYPE.STRING_ARRAY, value: files.map(() => "root") },
    { tag: T.FILEGROUPNAME, type: TYPE.STRING_ARRAY, value: files.map(() => "root") },
  ];
  // INT32 arrays: encodeValue handles INT32 as single int — need array support
  // patch: encode arrays of int32 manually
  const mainHeader = buildHeaderFixed(mainEntries, true);

  // signature header: just SIZE of (mainHeader + payload)
  const sigSize = mainHeader.length + payload.length;
  const sigEntries = [{ tag: T.SIGSIZE, type: TYPE.INT32, value: sigSize }];
  const sigHeaderRaw = buildHeaderFixed(sigEntries, false);
  // pad signature header to 8-byte boundary
  const pad = (8 - (sigHeaderRaw.length % 8)) % 8;
  const sigHeader = Buffer.concat([sigHeaderRaw, Buffer.alloc(pad)]);

  // lead
  const lead = Buffer.alloc(96);
  lead[0] = 0xed; lead[1] = 0xab; lead[2] = 0xee; lead[3] = 0xdb;
  lead[4] = 3; lead[5] = 0;
  lead.writeInt16BE(0, 6); // binary
  lead.writeInt16BE(1, 8); // arch i386 (unused)
  lead.write(`${NAME}-${VERSION}-${RELEASE}`, 10, "ascii");
  lead.writeInt16BE(1, 76); // os linux
  lead.writeInt16BE(5, 78); // sig type HEADERSIG

  fs.mkdirSync(path.dirname(RPMFILE), { recursive: true });
  const outFile = LITE
    ? path.join(ROOT, "dist", "rpm", `${NAME}-lite-${VERSION}-${RELEASE}.${ARCH}.rpm`)
    : RPMFILE;
  const rpm = Buffer.concat([lead, sigHeader, mainHeader, payload]);
  fs.writeFileSync(outFile, rpm);
  console.log(`\n==> Wrote ${outFile}`);
  console.log(`    size: ${(rpm.length / 1024 / 1024).toFixed(1)} MB, ${files.length} files`);
  console.log(`\nInstall on Fedora:  sudo dnf install ${path.basename(outFile)}`);
}

// buildHeader with int32-array support
function buildHeaderFixed(entries, immutable) {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  let data = Buffer.alloc(0);
  const index = [];
  for (const e of sorted) {
    let enc, count;
    if (e.type === TYPE.INT32 && Array.isArray(e.value)) {
      enc = Buffer.alloc(e.value.length * 4);
      e.value.forEach((v, i) => enc.writeInt32BE(v, i * 4));
      count = e.value.length;
    } else {
      enc = encodeValue(e.type, e.value);
      count = e.type === TYPE.INT32 ? 1 : Array.isArray(e.value) ? e.value.length : e.type === TYPE.BIN ? enc.length : 1;
    }
    index.push({ tag: e.tag, type: e.type, offset: data.length, count, });
    data = Buffer.concat([data, enc]);
  }
  let allIndex = index.map((e) => packEntry(e.tag, e.type, e.offset, e.count));
  let allData = data;
  if (immutable) {
    const regionSize = 16 * sorted.length + data.length;
    const trailer = packEntry(T.HEADERIMMUTABLE, TYPE.BIN, -regionSize, 16);
    allIndex = [...allIndex, trailer].sort((a, b) => a.readInt32BE(0) - b.readInt32BE(0));
    allData = Buffer.concat([data, trailer]);
  }
  const header = Buffer.alloc(16);
  header[0] = 0x8e; header[1] = 0xad; header[2] = 0xe8; header[3] = 0x01;
  header.writeInt32BE(allIndex.length, 8);
  header.writeInt32BE(allData.length, 12);
  return Buffer.concat([header, ...allIndex, allData]);
}

build();
