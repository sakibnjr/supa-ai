import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { saveMemory, recallMemory } from "./memory.ts";
import type { ToolDefinition, ToolExecutionResult } from "./types.ts";

const execFileAsync = promisify(execFile);

export const WORKSPACE_DIR = path.resolve(process.cwd(), "agent_workspace");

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
];

export async function executeTool(
  name: string,
  args: Record<string, unknown>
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
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
    return { ok: true, output, durationMs: Date.now() - startedAt };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, output: `Error: ${message}`, durationMs: Date.now() - startedAt };
  }
}
