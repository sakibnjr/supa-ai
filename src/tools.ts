import fs from "node:fs";
import path from "node:path";
import dns from "node:dns/promises";
import tls from "node:tls";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { saveMemory, recallMemory, deleteMemory } from "./memory.ts";
import { listTasks, addTask, toggleTask, deleteTask } from "./tasks.ts";
import { listPlans, createPlan, advancePlan, completePlan, deletePlan } from "./plans.ts";
import { loadConfig } from "./config.ts";
import type { Plan, ToolDefinition, ToolExecutionResult } from "./types.ts";

const execFileAsync = promisify(execFile);

export const WORKSPACE_DIR = path.resolve(process.cwd(), "agent_workspace");
export const IMAGES_DIR = path.join(WORKSPACE_DIR, "images");

let activeImageEndpoint = (
  process.env.IMAGE_ENDPOINT_URL || loadConfig().imageEndpoint || ""
).replace(/\/+$/, "");

let configuredComputeUnits = Number(process.env.COLAB_COMPUTE_UNITS || 0);

export function setImageEndpoint(url: string): void {
  activeImageEndpoint = (url || "").trim().replace(/\/+$/, "");
}

export function getImageEndpoint(): string {
  return activeImageEndpoint;
}

export function setComputeUnits(units: number): void {
  if (!Number.isNaN(units) && units >= 0) configuredComputeUnits = units;
}

export function getComputeUnits(): number {
  return configuredComputeUnits;
}

function estimateCuBurnPerHour(gpuName: string): number {
  const g = gpuName.toLowerCase();
  if (g.includes("h100")) return 18.0;
  if (g.includes("a100")) return 11.77;
  if (g.includes("l4")) return 4.82;
  if (g.includes("t4")) return 1.17;
  return 0.08;
}

export async function fetchColabStats(): Promise<Record<string, unknown>> {
  if (!activeImageEndpoint) {
    return {
      online: false,
      compute_units_balance: configuredComputeUnits,
      note: "Image/Stats tunnel URL not configured",
    };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${activeImageEndpoint}/stats`, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const stats = (await res.json()) as Record<string, unknown>;
    const gpuName = String(stats.gpu_name || "Unknown GPU");
    const uptimeMin = Number(stats.uptime_min || 0);
    const burnRate = estimateCuBurnPerHour(gpuName);
    const burned = Number(((uptimeMin / 60) * burnRate).toFixed(2));
    const remaining =
      configuredComputeUnits > 0
        ? Number(Math.max(0, configuredComputeUnits - burned).toFixed(2))
        : 0;
    return {
      ...stats,
      tier: configuredComputeUnits > 0 ? "Paid / Pro" : "Free Tier (0 CU)",
      compute_units_configured: configuredComputeUnits,
      estimated_cu_burned_this_session: configuredComputeUnits > 0 ? burned : 0,
      estimated_cu_remaining: remaining,
      burn_rate_cu_per_hr: burnRate,
    };
  } catch (err) {
    return {
      online: false,
      compute_units_configured: configuredComputeUnits,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function ensureWorkspace(): void {
  if (!fs.existsSync(WORKSPACE_DIR)) {
    fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  }
}

export function resolveSafeWorkspacePath(relativePath: string): string {
  ensureWorkspace();
  const cleaned = String(relativePath || "").replace(/^[/\\]+/, "");
  const resolved = path.resolve(WORKSPACE_DIR, cleaned);
  if (resolved !== WORKSPACE_DIR && !resolved.startsWith(WORKSPACE_DIR + path.sep)) {
    throw new Error("Access denied: path must stay inside agent_workspace/");
  }
  return resolved;
}

export function listWorkspaceFiles(): Array<{ name: string; size: number; updatedAt: string }> {
  ensureWorkspace();
  const results: Array<{ name: string; size: number; updatedAt: string }> = [];

  function walk(dir: string, prefix = ""): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else {
        const stat = fs.statSync(full);
        results.push({
          name: rel,
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        });
      }
    }
  }

  walk(WORKSPACE_DIR);
  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "::1" ||
    h === "0.0.0.0" ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) {
    return true;
  }
  return false;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function runWebSearch(query: string): Promise<string> {
  const q = query.trim();
  if (!q) throw new Error("Search query is required");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SupaAI/2.0",
        Accept: "text/html",
      },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Search HTTP ${res.status}`);
    const html = await res.text();

    const links: Array<{ title: string; url: string; snippet: string }> = [];
    const linkRegex = /<a[^>]+class=['"]result-link['"][^>]+href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRegex = /<td[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi;

    const rawLinks: Array<{ url: string; title: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = linkRegex.exec(html)) !== null && rawLinks.length < 6) {
      let href = m[1];
      const uddg = href.match(/uddg=([^&]+)/);
      if (uddg) href = decodeURIComponent(uddg[1]);
      rawLinks.push({ url: href, title: stripHtmlToText(m[2]) });
    }

    const snippets: string[] = [];
    while ((m = snippetRegex.exec(html)) !== null && snippets.length < 6) {
      snippets.push(stripHtmlToText(m[1]));
    }

    for (let i = 0; i < rawLinks.length; i++) {
      links.push({
        title: rawLinks[i].title,
        url: rawLinks[i].url,
        snippet: snippets[i] || "",
      });
    }

    if (links.length === 0) {
      return `No results parsed for "${q}".`;
    }

    return links
      .map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}\n   ${r.snippet}`)
      .join("\n\n");
  } finally {
    clearTimeout(timeout);
  }
}

function extractFormsAndLinks(html: string): string {
  const forms: string[] = [];
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let fm: RegExpExecArray | null;
  while ((fm = formRegex.exec(html)) !== null && forms.length < 5) {
    const attrs = fm[1];
    const body = fm[2];
    const action = (attrs.match(/action\s*=\s*['"]([^'"]*)['"]/i) || [])[1] || "(same page)";
    const method = ((attrs.match(/method\s*=\s*['"]([^'"]*)['"]/i) || [])[1] || "GET").toUpperCase();
    const inputs: string[] = [];
    const inputRegex = /<input\b([^>]*)>/gi;
    let im: RegExpExecArray | null;
    while ((im = inputRegex.exec(body)) !== null && inputs.length < 10) {
      const iAttrs = im[1];
      const name = (iAttrs.match(/name\s*=\s*['"]([^'"]*)['"]/i) || [])[1] || "(unnamed)";
      const type = (iAttrs.match(/type\s*=\s*['"]([^'"]*)['"]/i) || [])[1] || "text";
      inputs.push(`${name}:${type}`);
    }
    forms.push(`- ${method} ${action} [inputs: ${inputs.join(", ") || "none"}]`);
  }
  return forms.length > 0 ? `Forms:\n${forms.join("\n")}\n\n` : "";
}

async function runFetchUrl(rawUrl: string): Promise<string> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new Error("Fetching private/local network addresses is blocked");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(parsed.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.5",
      },
      redirect: "follow",
      signal: controller.signal,
    });
    const contentType = res.headers.get("content-type") || "";
    const interestingHeaders = [
      "server",
      "x-powered-by",
      "strict-transport-security",
      "content-security-policy",
      "x-frame-options",
      "x-content-type-options",
      "access-control-allow-origin",
      "permissions-policy",
      "set-cookie",
    ];
    const headerLines = interestingHeaders
      .map((h) => {
        const val = res.headers.get(h);
        return val ? `${h}: ${val}` : null;
      })
      .filter(Boolean);

    const body = await res.text();
    const formsBlock = contentType.includes("html") ? extractFormsAndLinks(body) : "";
    const cleaned = contentType.includes("html") ? stripHtmlToText(body) : body.trim();
    const preview = cleaned.slice(0, 5000);

    return [
      `Final URL: ${res.url}`,
      `Status: ${res.status} ${res.statusText}`,
      `Content-Type: ${contentType}`,
      headerLines.length > 0 ? `Headers:\n${headerLines.join("\n")}` : "Headers: (no notable security/server headers present)",
      "",
      formsBlock + preview + (cleaned.length > 5000 ? "\n\n[...truncated]" : ""),
    ].join("\n");
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Request timed out after 8s — host ${parsed.hostname} is unreachable or too slow from this network`);
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function runCodeSnippet(code: string): Promise<string> {
  ensureWorkspace();
  const src = String(code || "").trim();
  if (!src) throw new Error("Code is required");

  const wrapped = `
const __run = async () => {
${src}
};
__run().then((res) => {
  if (res !== undefined) {
    console.log(typeof res === "string" ? res : JSON.stringify(res, null, 2));
  }
}).catch((err) => {
  console.error(err?.stack || String(err));
  process.exitCode = 1;
});
`;

  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    ["--input-type=module", "-e", wrapped],
    {
      cwd: WORKSPACE_DIR,
      timeout: 5000,
      maxBuffer: 512 * 1024,
      env: { PATH: process.env.PATH || "" },
    }
  );

  const out = [stdout.trim(), stderr.trim() ? `stderr:\n${stderr.trim()}` : ""]
    .filter(Boolean)
    .join("\n");
  return out || "(no output)";
}

async function runAuditSecurityHeaders(rawUrl: string): Promise<string> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new Error("Auditing private/local network addresses is blocked");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: { "User-Agent": "SupaAI-DefensiveAudit/2.0" },
    });

    const checks: Array<{ header: string; present: boolean; value: string; advice: string }> = [
      {
        header: "strict-transport-security",
        present: Boolean(res.headers.get("strict-transport-security")),
        value: res.headers.get("strict-transport-security") || "MISSING",
        advice: "Add Strict-Transport-Security: max-age=31536000; includeSubDomains",
      },
      {
        header: "content-security-policy",
        present: Boolean(res.headers.get("content-security-policy")),
        value: res.headers.get("content-security-policy") || "MISSING",
        advice: "Define a strict Content-Security-Policy to mitigate XSS and data injection",
      },
      {
        header: "x-content-type-options",
        present: (res.headers.get("x-content-type-options") || "").toLowerCase() === "nosniff",
        value: res.headers.get("x-content-type-options") || "MISSING",
        advice: "Set X-Content-Type-Options: nosniff",
      },
      {
        header: "x-frame-options",
        present: Boolean(res.headers.get("x-frame-options")),
        value: res.headers.get("x-frame-options") || "MISSING",
        advice: "Set X-Frame-Options: DENY or SAMEORIGIN (or CSP frame-ancestors)",
      },
      {
        header: "referrer-policy",
        present: Boolean(res.headers.get("referrer-policy")),
        value: res.headers.get("referrer-policy") || "MISSING",
        advice: "Set Referrer-Policy: strict-origin-when-cross-origin",
      },
      {
        header: "permissions-policy",
        present: Boolean(res.headers.get("permissions-policy")),
        value: res.headers.get("permissions-policy") || "MISSING",
        advice: "Set Permissions-Policy to restrict unused browser features",
      },
    ];

    const passed = checks.filter((c) => c.present).length;
    const grade = passed >= 6 ? "A" : passed === 5 ? "B" : passed >= 3 ? "C" : passed >= 2 ? "D" : "F";
    const cors = res.headers.get("access-control-allow-origin");
    const serverHdr = res.headers.get("server");

    const lines = [
      `Target: ${res.url} (HTTP ${res.status})`,
      `HTTPS: ${res.url.startsWith("https://") ? "Yes" : "No (recommend enforcing HTTPS)"}`,
      `Security Header Grade: ${grade} (${passed}/${checks.length} passed)`,
      serverHdr ? `Server Header: ${serverHdr}` : "",
      cors === "*" ? "Warning: Access-Control-Allow-Origin is '*' (restrict to trusted origins if auth/cookies are used)" : "",
      "",
      "Header Checks:",
      ...checks.map((c) => `- ${c.header}: ${c.present ? "PASS" : "MISSING"} (${c.value.slice(0, 120)})`),
      "",
      "Recommended Fixes:",
      ...checks.filter((c) => !c.present).map((c) => `- ${c.advice}`),
    ].filter((l) => l !== "");

    return lines.join("\n");
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Timed out after 8s contacting ${parsed.hostname}`);
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function runDnsTlsCheck(domainInput: string): Promise<string> {
  const host = domainInput.trim().replace(/^https?:\/\//i, "").split("/")[0].split(":")[0];
  if (!host || isPrivateHost(host)) {
    throw new Error("Valid public domain name is required");
  }

  const [aRecs, txtRecs] = await Promise.all([
    dns.resolve4(host).catch(() => [] as string[]),
    dns.resolveTxt(host).catch(() => [] as string[][]),
  ]);

  const flatTxt = txtRecs.map((chunks) => chunks.join(""));
  const hasSpf = flatTxt.some((t) => t.toLowerCase().startsWith("v=spf1"));
  const dmarcRecs = await dns.resolveTxt(`_dmarc.${host}`).catch(() => [] as string[][]);
  const hasDmarc = dmarcRecs.some((chunks) => chunks.join("").toLowerCase().startsWith("v=dmarc1"));

  const tlsInfo = await new Promise<string>((resolve) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: 6000 }, () => {
      const cert = socket.getPeerCertificate();
      const proto = socket.getProtocol();
      const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
      const daysLeft = validTo ? Math.floor((validTo.getTime() - Date.now()) / 86400000) : null;
      socket.end();
      resolve(
        `TLS Protocol: ${proto || "unknown"}\nCert Issuer: ${cert?.issuer?.O || cert?.issuer?.CN || "unknown"}\nValid Until: ${cert?.valid_to || "unknown"}${daysLeft !== null ? ` (${daysLeft} days left)` : ""}`
      );
    });
    socket.on("error", (err) => resolve(`TLS Check: unavailable (${err.message})`));
    socket.on("timeout", () => {
      socket.destroy();
      resolve("TLS Check: timed out");
    });
  });

  return [
    `Domain: ${host}`,
    `IPv4 (A): ${aRecs.length ? aRecs.join(", ") : "none"}`,
    `Email Auth Hygiene: SPF=${hasSpf ? "present" : "missing"}, DMARC=${hasDmarc ? "present" : "missing"}`,
    tlsInfo,
  ].join("\n");
}

function runAnalyzeCode(codeOrPath: string): string {
  let content = codeOrPath;
  let label = "inline snippet";

  if (codeOrPath && !codeOrPath.includes("\n") && codeOrPath.length < 200) {
    try {
      const target = resolveSafeWorkspacePath(codeOrPath);
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        content = fs.readFileSync(target, "utf8");
        label = path.relative(WORKSPACE_DIR, target).replace(/\\/g, "/");
      }
    } catch {
      // treat as inline code
    }
  }

  const rules: Array<{ pattern: RegExp; severity: string; message: string }> = [
    { pattern: /\beval\s*\(/g, severity: "HIGH", message: "Avoid eval() — use safe parsers like JSON.parse()" },
    { pattern: /\.innerHTML\s*=/g, severity: "MEDIUM", message: "Direct innerHTML assignment risks XSS — prefer textContent or sanitized rendering" },
    { pattern: /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/gi, severity: "HIGH", message: "Possible hardcoded credential/secret — move to environment variables" },
    { pattern: /(SELECT|INSERT|UPDATE|DELETE)[\s\S]{0,60}\$\{/gi, severity: "HIGH", message: "Possible SQL string interpolation — use parameterized queries" },
    { pattern: /rejectUnauthorized\s*:\s*false/g, severity: "HIGH", message: "TLS certificate verification disabled — remove rejectUnauthorized: false" },
    { pattern: /Math\.random\s*\(/g, severity: "LOW", message: "Math.random() is not cryptographically secure — use crypto.randomBytes() for tokens" },
  ];

  const lines = content.split(/\r?\n/);
  const findings: string[] = [];

  lines.forEach((line, idx) => {
    for (const r of rules) {
      r.pattern.lastIndex = 0;
      if (r.pattern.test(line)) {
        findings.push(`[${r.severity}] Line ${idx + 1}: ${r.message}`);
      }
    }
  });

  if (findings.length === 0) {
    return `Static analysis of ${label} (${lines.length} lines): No common defensive security anti-patterns detected.`;
  }

  return `Static analysis of ${label} (${lines.length} lines) — ${findings.length} finding(s):\n${findings.join("\n")}`;
}

function runSummarizeCsv(relativePath: string): string {
  const target = resolveSafeWorkspacePath(relativePath);
  if (!fs.existsSync(target)) throw new Error("CSV file not found in agent_workspace/");
  const raw = fs.readFileSync(target, "utf8").trim();
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return "CSV file is empty.";

  const headers = lines[0].split(",").map((h) => h.trim());
  const rows = lines.slice(1).map((l) => l.split(",").map((c) => c.trim()));

  const numericStats: string[] = [];
  headers.forEach((col, ci) => {
    const nums = rows.map((r) => Number(r[ci])).filter((n) => !Number.isNaN(n) && rHasVal(rows, ci));
    if (nums.length > 0 && nums.length >= rows.length * 0.5) {
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
      numericStats.push(`- ${col}: min=${min}, max=${max}, avg=${avg.toFixed(2)} (n=${nums.length})`);
    }
  });

  return [
    `File: ${relativePath}`,
    `Rows: ${rows.length}, Columns (${headers.length}): ${headers.join(", ")}`,
    numericStats.length ? `Numeric Summary:\n${numericStats.join("\n")}` : "Numeric Summary: none",
    `Sample Rows:\n${lines.slice(0, 4).join("\n")}`,
  ].join("\n\n");
}

function rHasVal(rows: string[][], ci: number): boolean {
  return rows.some((r) => r[ci] !== undefined && r[ci] !== "");
}

function runSearchFiles(pattern: string, subPath?: string): string {
  const rawPattern = pattern.trim();
  if (!rawPattern) throw new Error("Search pattern is required");

  const startDir = subPath && subPath.trim()
    ? resolveSafeWorkspacePath(subPath)
    : resolveSafeWorkspacePath("");

  if (!fs.existsSync(startDir)) {
    throw new Error("Search path not found in agent_workspace/");
  }

  let regex: RegExp;
  try {
    regex = new RegExp(rawPattern, "i");
  } catch {
    const escaped = rawPattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    regex = new RegExp(escaped, "i");
  }

  const MAX_MATCHES = 50;
  const matches: string[] = [];

  function searchFile(filePath: string): void {
    if (matches.length >= MAX_MATCHES) return;
    const stat = fs.statSync(filePath);
    if (stat.size > 1024 * 1024) return; // skip files > 1MB
    const ext = path.extname(filePath).toLowerCase();
    if ([".png", ".webp", ".jpg", ".jpeg", ".gif", ".pdf", ".zip"].includes(ext)) return;

    const rel = path.relative(WORKSPACE_DIR, filePath).replace(/\\/g, "/");
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length && matches.length < MAX_MATCHES; i++) {
      regex.lastIndex = 0;
      if (regex.test(lines[i])) {
        matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
      }
    }
  }

  function walk(target: string): void {
    if (matches.length >= MAX_MATCHES) return;
    const stat = fs.statSync(target);
    if (stat.isFile()) {
      searchFile(target);
      return;
    }
    const entries = fs.readdirSync(target, { withFileTypes: true });
    for (const entry of entries) {
      if (matches.length >= MAX_MATCHES) break;
      if (entry.name.startsWith(".")) continue;
      walk(path.join(target, entry.name));
    }
  }

  walk(startDir);
  if (matches.length === 0) return `No matches found for "${rawPattern}".`;
  const suffix = matches.length >= MAX_MATCHES ? `\n[capped at ${MAX_MATCHES} matches]` : "";
  return matches.join("\n") + suffix;
}

function runDeleteFile(relativePath: string): string {
  const target = resolveSafeWorkspacePath(relativePath);
  if (target === WORKSPACE_DIR) {
    throw new Error("Cannot delete the workspace root directory");
  }
  if (!fs.existsSync(target)) {
    throw new Error("File not found in agent_workspace/");
  }
  const stat = fs.statSync(target);
  if (!stat.isFile()) {
    throw new Error("Target is a directory, not a file");
  }
  fs.unlinkSync(target);
  return `Deleted ${path.relative(WORKSPACE_DIR, target).replace(/\\/g, "/")}`;
}

function runMoveFile(fromPath: string, toPath: string): string {
  const src = resolveSafeWorkspacePath(fromPath);
  const dst = resolveSafeWorkspacePath(toPath);
  if (src === WORKSPACE_DIR || dst === WORKSPACE_DIR) {
    throw new Error("Invalid source or destination path");
  }
  if (!fs.existsSync(src)) {
    throw new Error("Source file not found in agent_workspace/");
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.renameSync(src, dst);
  const relSrc = path.relative(WORKSPACE_DIR, src).replace(/\\/g, "/");
  const relDst = path.relative(WORKSPACE_DIR, dst).replace(/\\/g, "/");
  return `Moved ${relSrc} -> ${relDst}`;
}

async function runHttpRequest(
  method: string,
  rawUrl: string,
  headers?: Record<string, unknown>,
  body?: unknown,
  timeoutMs?: number
): Promise<string> {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new Error("Requests to private/local network addresses are blocked");
  }

  const upperMethod = (method || "GET").trim().toUpperCase();
  const allowedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
  if (!allowedMethods.has(upperMethod)) {
    throw new Error(`Unsupported HTTP method: ${upperMethod}`);
  }

  const cleanHeaders: Record<string, string> = {
    "User-Agent": "SupaAI-HttpClient/2.0",
  };
  if (headers && typeof headers === "object" && !Array.isArray(headers)) {
    for (const [k, v] of Object.entries(headers)) {
      if (typeof v === "string" || typeof v === "number") {
        cleanHeaders[k] = String(v);
      }
    }
  }

  let bodyStr: string | undefined;
  if (body !== undefined && body !== null && upperMethod !== "GET" && upperMethod !== "HEAD") {
    if (typeof body === "string") {
      bodyStr = body;
    } else {
      bodyStr = JSON.stringify(body);
      if (!Object.keys(cleanHeaders).some((k) => k.toLowerCase() === "content-type")) {
        cleanHeaders["Content-Type"] = "application/json";
      }
    }
  }

  const effectiveTimeout = Math.min(Math.max(Number(timeoutMs) || 15000, 1000), 30000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);

  try {
    const res = await fetch(parsed.toString(), {
      method: upperMethod,
      headers: cleanHeaders,
      body: bodyStr,
      redirect: "follow",
      signal: controller.signal,
    });

    const respHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      respHeaders[k] = v;
    });

    const rawText = upperMethod === "HEAD" ? "" : await res.text();
    const MAX_BODY = 12000;
    const truncated = rawText.length > MAX_BODY;
    const bodyOut = truncated ? `${rawText.slice(0, MAX_BODY)}\n[...truncated]` : rawText;

    return [
      `HTTP ${res.status} ${res.statusText} (${res.url})`,
      `Headers: ${JSON.stringify(respHeaders, null, 2)}`,
      "",
      bodyOut || "(empty body)",
    ].join("\n");
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`HTTP request timed out after ${effectiveTimeout}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function compareValues(actual: unknown, op: string, rawExpected: string): boolean {
  const trimmed = rawExpected.trim().replace(/^['"]|['"]$/g, "");
  const numActual = typeof actual === "number" ? actual : Number(actual);
  const numExpected = Number(trimmed);
  const bothNumeric =
    actual !== null &&
    actual !== "" &&
    trimmed !== "" &&
    !Number.isNaN(numActual) &&
    !Number.isNaN(numExpected);

  switch (op) {
    case "==":
    case "=":
      return bothNumeric
        ? numActual === numExpected
        : String(actual ?? "").toLowerCase() === trimmed.toLowerCase();
    case "!=":
      return bothNumeric
        ? numActual !== numExpected
        : String(actual ?? "").toLowerCase() !== trimmed.toLowerCase();
    case ">":
      return bothNumeric && numActual > numExpected;
    case ">=":
      return bothNumeric && numActual >= numExpected;
    case "<":
      return bothNumeric && numActual < numExpected;
    case "<=":
      return bothNumeric && numActual <= numExpected;
    case "~=":
      return String(actual ?? "").toLowerCase().includes(trimmed.toLowerCase());
    default:
      return false;
  }
}

function runQueryJson(relativePath: string, query: string): string {
  const target = resolveSafeWorkspacePath(relativePath);
  if (!fs.existsSync(target)) throw new Error("JSON file not found in agent_workspace/");
  const data: unknown = JSON.parse(fs.readFileSync(target, "utf8"));
  const q = query.trim();
  if (!q || q === "$" || q === ".") {
    return JSON.stringify(data, null, 2).slice(0, 12000);
  }

  // Try structured JSONPath-style traversal (e.g. $.users[0].name, items[*].price, users[role=admin].name)
  const cleaned = q.replace(/^\$\.?/, "");
  const tokenRegex = /([^.[\]]+)|\[([^\]]+)\]/g;
  const tokens: Array<{ kind: "prop" | "bracket"; value: string }> = [];
  let tm: RegExpExecArray | null;
  while ((tm = tokenRegex.exec(cleaned)) !== null) {
    if (tm[1] !== undefined) tokens.push({ kind: "prop", value: tm[1].trim() });
    else if (tm[2] !== undefined) tokens.push({ kind: "bracket", value: tm[2].trim() });
  }

  let current: unknown[] = [data];
  let matchedPath = tokens.length > 0;

  for (const tok of tokens) {
    const next: unknown[] = [];
    for (const node of current) {
      if (node === null || node === undefined) continue;
      if (tok.kind === "prop") {
        if (Array.isArray(node)) {
          for (const item of node) {
            if (item && typeof item === "object" && tok.value in (item as Record<string, unknown>)) {
              next.push((item as Record<string, unknown>)[tok.value]);
            }
          }
        } else if (typeof node === "object" && tok.value in (node as Record<string, unknown>)) {
          next.push((node as Record<string, unknown>)[tok.value]);
        }
      } else {
        const inner = tok.value;
        if (inner === "*") {
          if (Array.isArray(node)) next.push(...node);
          else if (typeof node === "object") next.push(...Object.values(node as Record<string, unknown>));
        } else if (/^\d+$/.test(inner)) {
          const idx = Number(inner);
          if (Array.isArray(node) && idx < node.length) next.push(node[idx]);
        } else {
          // Filter expression: field==val, field=val, field!=val, field>=10, field~=substr
          const filterMatch = inner.match(/^([a-zA-Z0-9_.-]+)\s*(==|!=|>=|<=|~=|!|=|>|<)\s*(.+)$/);
          if (filterMatch && Array.isArray(node)) {
            const [, field, op, rawVal] = filterMatch;
            const fieldParts = field.split(".");
            for (const item of node) {
              let val: unknown = item;
              for (const fp of fieldParts) {
                if (val && typeof val === "object" && fp in (val as Record<string, unknown>)) {
                  val = (val as Record<string, unknown>)[fp];
                } else {
                  val = undefined;
                  break;
                }
              }
              if (compareValues(val, op, rawVal)) next.push(item);
            }
          }
        }
      }
    }
    current = next;
    if (current.length === 0) {
      matchedPath = false;
      break;
    }
  }

  if (matchedPath && current.length > 0) {
    const result = current.length === 1 ? current[0] : current;
    const out = JSON.stringify(result, null, 2);
    return out.length > 12000 ? `${out.slice(0, 12000)}\n[...truncated]` : out;
  }

  // Fallback: natural-language keyword search over keys/values
  const keywords = q
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((w) => w.length >= 2);
  const hits: Array<{ path: string; value: unknown }> = [];

  function searchNode(node: unknown, nodePath: string): void {
    if (hits.length >= 30 || node === null || node === undefined) return;
    if (Array.isArray(node)) {
      node.forEach((item, i) => searchNode(item, `${nodePath}[${i}]`));
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        const nextPath = nodePath ? `${nodePath}.${k}` : k;
        const keyLower = k.toLowerCase();
        if (keywords.some((kw) => keyLower.includes(kw))) {
          hits.push({ path: nextPath, value: v });
        } else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
          const valLower = String(v).toLowerCase();
          if (keywords.some((kw) => valLower.includes(kw))) {
            hits.push({ path: nextPath, value: v });
          }
        } else {
          searchNode(v, nextPath);
        }
      }
    }
  }

  searchNode(data, "$");
  if (hits.length === 0) return `No matches found in ${relativePath} for query "${q}".`;
  const out = JSON.stringify(hits, null, 2);
  return out.length > 12000 ? `${out.slice(0, 12000)}\n[...truncated]` : out;
}

function formatPlan(p: Plan): string {
  const status = p.completed ? "COMPLETED" : "IN PROGRESS";
  const stepsStr = p.steps.map((s, i) => `  ${i + 1}. [${s.done ? "x" : " "}] ${s.text}`).join("\n");
  return `[${p.id}] ${p.title} (${status})\n${stepsStr}`;
}

async function runGenerateImage(
  prompt: string,
  model?: string,
  width?: number,
  height?: number,
  steps?: number,
  onProgress?: (percent: number, stage: string) => void
): Promise<string> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) throw new Error("Image prompt is required");
  if (!activeImageEndpoint) {
    throw new Error("Image generation server URL is not configured. Set it in Agent Settings.");
  }

  const selectedModel = (model || "flux2-klein").toLowerCase().includes("chroma")
    ? "chroma"
    : "flux2-klein";
  const w = Math.min(Math.max(Number(width) || 768, 512), 1024);
  const h = Math.min(Math.max(Number(height) || 768, 512), 1024);
  const defaultSteps = selectedModel === "chroma" ? 8 : 4;
  const numSteps = Math.min(Math.max(Number(steps) || defaultSteps, 4), 20);

  onProgress?.(5, "Starting image generation...");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 300000);
  try {
    const res = await fetch(`${activeImageEndpoint}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        prompt: cleanPrompt,
        model: selectedModel,
        width: w,
        height: h,
        steps: numSteps,
        stream: true,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Image server HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }

    const contentType = res.headers.get("content-type") || "";
    let data: {
      image_base64?: string;
      format?: string;
      duration_ms?: number;
      model?: string;
      error?: string;
    } = {};

    if (contentType.includes("ndjson") && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          let obj: Record<string, unknown>;
          try {
            obj = JSON.parse(trimmed) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (typeof obj.error === "string") throw new Error(obj.error);
          if (typeof obj.percent === "number") {
            onProgress?.(
              Math.min(100, Math.max(0, Math.round(obj.percent))),
              typeof obj.stage === "string" ? obj.stage : "Generating..."
            );
          }
          if (obj.done === true || typeof obj.image_base64 === "string") {
            data = obj as typeof data;
          }
        }
      }
      if (buf.trim()) {
        try {
          const obj = JSON.parse(buf.trim()) as typeof data;
          if (obj.error) throw new Error(obj.error);
          if (obj.image_base64) data = obj;
        } catch (e) {
          if (e instanceof Error && e.message !== "Unexpected end of JSON input") throw e;
        }
      }
    } else {
      data = (await res.json()) as typeof data;
    }

    if (data.error) throw new Error(data.error);
    if (!data.image_base64) throw new Error("Image server did not return image_base64");

    onProgress?.(100, "Ready");

    fs.mkdirSync(IMAGES_DIR, { recursive: true });
    const ext = data.format === "webp" ? "webp" : "png";
    const filename = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
    const fullPath = path.join(IMAGES_DIR, filename);
    fs.writeFileSync(fullPath, Buffer.from(data.image_base64, "base64"));

    const imageUrl = `/api/images/${filename}`;
    const modelLabel = data.model || (selectedModel === "chroma" ? "Chroma1-Flash" : "FLUX.2-klein-4B");
    return `Image generated successfully with ${modelLabel} (${w}x${h}, ${numSteps} steps${data.duration_ms ? `, ${(data.duration_ms / 1000).toFixed(1)}s` : ""}).\nInclude this exact Markdown image in your final response:\n![${cleanPrompt.slice(0, 80)}](${imageUrl})`;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Image generation timed out after 300s");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export const AGENT_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "get_current_time",
      description: "Get the current local date, time, day of week, and UTC timestamp.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the live web using DuckDuckGo for up-to-date information, news, docs, or facts.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query string" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description: "Fetch a public webpage or API URL and return its HTTP status and extracted readable text.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full http:// or https:// URL to fetch" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_code",
      description: "Execute JavaScript (Node.js) code in a sandboxed 5s process for math, data processing, or algorithm verification. Use console.log() or return a value.",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "JavaScript code to execute" },
        },
        required: ["code"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Create or overwrite a file inside the agent workspace directory (agent_workspace/).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside agent_workspace, e.g. notes.md or scripts/calc.js" },
          content: { type: "string", description: "Full text content to write" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read the text contents of a file inside agent_workspace/.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside agent_workspace" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List all files currently saved in agent_workspace/.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_memory",
      description: "Save an important fact or user preference to persistent long-term memory across all future chats.",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "Short descriptive key, e.g. user_name or favorite_stack" },
          value: { type: "string", description: "Fact or preference to remember" },
        },
        required: ["key", "value"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recall_memory",
      description: "Search or list saved facts from persistent long-term memory.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional search keyword (leave empty to list all memories)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audit_security_headers",
      description: "Run a passive defensive HTTP security header audit (HSTS, CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy) on a public URL and grade A-F with hardening fixes.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Public http:// or https:// URL to audit passively" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_tls_check",
      description: "Inspect a public domain's DNS A records, email hygiene (SPF/DMARC), and TLS certificate validity & expiry.",
      parameters: {
        type: "object",
        properties: {
          domain: { type: "string", description: "Public domain name, e.g. example.com" },
        },
        required: ["domain"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "analyze_code",
      description: "Run static defensive code analysis on a file in agent_workspace/ or an inline code snippet to spot common security anti-patterns (eval, innerHTML, hardcoded secrets, SQL interpolation, disabled TLS).",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", description: "Relative file path in agent_workspace/ or inline code string" },
        },
        required: ["target"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_tasks",
      description: "Manage the user's persistent to-do task list (list, add, complete, or delete tasks).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "One of: list, add, complete, delete" },
          title: { type: "string", description: "Task title (required for add)" },
          id: { type: "string", description: "Task ID (required for complete or delete)" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "summarize_csv",
      description: "Analyze a CSV file stored in agent_workspace/ and return row/column counts, numeric min/max/avg stats, and sample rows.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative path to CSV file inside agent_workspace/" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_image",
      description: "Generate a high-resolution 1024x1024 image using either 'flux2-klein' (FLUX.2-klein-4B — best for natural/photorealistic images) or 'chroma' (Chroma1-Flash — best for uncensored, artistic, and stylized images). Always use this tool when the user asks to generate, create, draw, or render an image, and include the returned Markdown image link in your reply.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "Detailed visual description of the image to generate" },
          model: { type: "string", description: "Image model to use: 'flux2-klein' (default, natural/photorealistic) or 'chroma' (uncensored/artistic)" },
          width: { type: "number", description: "Image width in pixels (default 768, max 1024)" },
          height: { type: "number", description: "Image height in pixels (default 768, max 1024)" },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_colab_status",
      description: "Check live Google Colab GPU model, VRAM usage, System RAM usage, session uptime, active image model, and remaining Compute Units estimate. Always call this when the user asks about Colab compute units, GPU, or VRAM.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_files",
      description: "Recursively search workspace files (agent_workspace/) for a regex or text pattern and return matching file paths and line numbers (up to 50 matches).",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Regex or substring pattern to search for" },
          path: { type: "string", description: "Optional relative subdirectory or file inside agent_workspace/" },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_file",
      description: "Delete a file inside agent_workspace/. Paths outside agent_workspace/ are strictly blocked.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path inside agent_workspace/ to delete" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "move_file",
      description: "Move or rename a file inside agent_workspace/. Paths outside agent_workspace/ are strictly blocked.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "Current relative path inside agent_workspace/" },
          to: { type: "string", description: "New relative path inside agent_workspace/" },
        },
        required: ["from", "to"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "http_request",
      description: "Perform an HTTP request (GET, POST, PUT, PATCH, DELETE, HEAD) to a public URL with optional headers, body, and timeout. Private/local IPs are blocked.",
      parameters: {
        type: "object",
        properties: {
          method: { type: "string", description: "HTTP method: GET, POST, PUT, PATCH, DELETE, or HEAD" },
          url: { type: "string", description: "Public http:// or https:// URL" },
          headers: { type: "object", description: "Optional HTTP headers key-value map" },
          body: { type: "string", description: "Optional request body string or JSON" },
          timeoutMs: { type: "number", description: "Optional timeout in milliseconds (default 15000, max 30000)" },
        },
        required: ["method", "url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_json",
      description: "Load a .json file from agent_workspace/ and query or filter it using JSONPath-style traversal (e.g. $.users[role=admin].name, items[score>=20]) or keyword search.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative path to a .json file inside agent_workspace/" },
          query: { type: "string", description: "JSONPath-style expression or keyword query" },
        },
        required: ["path", "query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_plan",
      description: "Create and manage persistent multi-step plans in data/plans.json. Supports actions: create, list, advance (mark next step done), complete, delete.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "One of: create (default), list, advance, complete, delete" },
          title: { type: "string", description: "Plan title (required for create)" },
          steps: { type: "array", items: { type: "string" }, description: "Ordered list of step descriptions (required for create)" },
          id: { type: "string", description: "Plan ID (required for advance, complete, delete)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_memory",
      description: "Delete a saved memory entry from persistent long-term memory (data/memory.json) by its key.",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "The key of the memory entry to delete" },
        },
        required: ["key"],
      },
    },
  },
];

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  onProgress?: (percent: number, stage: string) => void
): Promise<ToolExecutionResult> {
  const startedAt = Date.now();
  try {
    let output = "";
    switch (name) {
      case "get_current_time": {
        const now = new Date();
        output = JSON.stringify(
          {
            local: now.toString(),
            iso: now.toISOString(),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
          null,
          2
        );
        break;
      }
      case "web_search": {
        output = await runWebSearch(String(args.query || ""));
        break;
      }
      case "fetch_url": {
        output = await runFetchUrl(String(args.url || ""));
        break;
      }
      case "run_code": {
        output = await runCodeSnippet(String(args.code || ""));
        break;
      }
      case "write_file": {
        const target = resolveSafeWorkspacePath(String(args.path || ""));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const content = String(args.content ?? "");
        fs.writeFileSync(target, content, "utf8");
        output = `Wrote ${content.length} bytes to ${path.relative(WORKSPACE_DIR, target).replace(/\\/g, "/")}`;
        break;
      }
      case "read_file": {
        const target = resolveSafeWorkspacePath(String(args.path || ""));
        if (!fs.existsSync(target)) throw new Error("File not found");
        const content = fs.readFileSync(target, "utf8");
        output = content.slice(0, 12000) + (content.length > 12000 ? "\n[...truncated]" : "");
        break;
      }
      case "list_files": {
        const files = listWorkspaceFiles();
        output =
          files.length === 0
            ? "agent_workspace/ is empty."
            : files.map((f) => `- ${f.name} (${f.size} bytes)`).join("\n");
        break;
      }
      case "save_memory": {
        const saved = saveMemory(String(args.key || ""), String(args.value || ""));
        output = `Saved memory "${saved.key}": ${saved.value}`;
        break;
      }
      case "recall_memory": {
        const items = recallMemory(typeof args.query === "string" ? args.query : undefined);
        output =
          items.length === 0
            ? "No matching memories found."
            : items.map((m) => `- ${m.key}: ${m.value}`).join("\n");
        break;
      }
      case "audit_security_headers": {
        output = await runAuditSecurityHeaders(String(args.url || ""));
        break;
      }
      case "dns_tls_check": {
        output = await runDnsTlsCheck(String(args.domain || ""));
        break;
      }
      case "analyze_code": {
        output = runAnalyzeCode(String(args.target || ""));
        break;
      }
      case "manage_tasks": {
        const action = String(args.action || "list").toLowerCase();
        if (action === "add") {
          const t = addTask(String(args.title || ""));
          output = `Added task [${t.id}]: ${t.title}`;
        } else if (action === "complete") {
          const t = toggleTask(String(args.id || ""), true);
          if (!t) throw new Error("Task not found");
          output = `Marked task [${t.id}] complete: ${t.title}`;
        } else if (action === "delete") {
          const ok = deleteTask(String(args.id || ""));
          if (!ok) throw new Error("Task not found");
          output = `Deleted task [${String(args.id || "")}]`;
        } else {
          const all = listTasks();
          output =
            all.length === 0
              ? "No tasks yet."
              : all.map((t) => `- [${t.done ? "x" : " "}] (${t.id}) ${t.title}`).join("\n");
        }
        break;
      }
      case "summarize_csv": {
        output = runSummarizeCsv(String(args.path || ""));
        break;
      }
      case "generate_image": {
        output = await runGenerateImage(
          String(args.prompt || ""),
          typeof args.model === "string" ? args.model : undefined,
          typeof args.width === "number" ? args.width : undefined,
          typeof args.height === "number" ? args.height : undefined,
          typeof args.steps === "number" ? args.steps : undefined,
          onProgress
        );
        break;
      }
      case "get_colab_status": {
        const stats = await fetchColabStats();
        output = JSON.stringify(stats, null, 2);
        break;
      }
      case "search_files": {
        output = runSearchFiles(
          String(args.pattern || ""),
          typeof args.path === "string" ? args.path : undefined
        );
        break;
      }
      case "delete_file": {
        output = runDeleteFile(String(args.path || ""));
        break;
      }
      case "move_file": {
        output = runMoveFile(String(args.from || ""), String(args.to || ""));
        break;
      }
      case "http_request": {
        output = await runHttpRequest(
          String(args.method || "GET"),
          String(args.url || ""),
          args.headers && typeof args.headers === "object"
            ? (args.headers as Record<string, unknown>)
            : undefined,
          args.body,
          typeof args.timeoutMs === "number" ? args.timeoutMs : undefined
        );
        break;
      }
      case "query_json": {
        output = runQueryJson(String(args.path || ""), String(args.query || ""));
        break;
      }
      case "create_plan": {
        const action = String(args.action || (args.title ? "create" : "list")).toLowerCase();
        if (action === "create") {
          const stepsArr = Array.isArray(args.steps) ? args.steps.map(String) : [];
          const p = createPlan(String(args.title || ""), stepsArr);
          output = `Created plan:\n${formatPlan(p)}`;
        } else if (action === "advance") {
          const p = advancePlan(String(args.id || ""));
          if (!p) throw new Error("Plan not found");
          output = `Advanced plan:\n${formatPlan(p)}`;
        } else if (action === "complete") {
          const p = completePlan(String(args.id || ""));
          if (!p) throw new Error("Plan not found");
          output = `Completed plan:\n${formatPlan(p)}`;
        } else if (action === "delete") {
          const ok = deletePlan(String(args.id || ""));
          if (!ok) throw new Error("Plan not found");
          output = `Deleted plan [${String(args.id || "")}]`;
        } else {
          const all = listPlans();
          output = all.length === 0 ? "No plans yet." : all.map(formatPlan).join("\n\n");
        }
        break;
      }
      case "delete_memory": {
        const key = String(args.key || "").trim();
        if (!key) throw new Error("Memory key is required");
        const ok = deleteMemory(key);
        if (!ok) throw new Error(`Memory "${key}" not found`);
        output = `Deleted memory "${key}"`;
        break;
      }
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
    return { ok: true, output, durationMs: Date.now() - startedAt };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, output: `Error: ${message}`, durationMs: Date.now() - startedAt };
  }
}
