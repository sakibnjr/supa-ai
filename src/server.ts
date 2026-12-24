import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCodingAgentStream } from "./coding-agent.ts";
import {
  AGENT_TOOLS,
  IMAGES_DIR,
  listWorkspaceFiles,
  setImageEndpoint,
  getImageEndpoint,
  setComputeUnits,
  getComputeUnits,
  fetchColabStats,
} from "./tools.ts";
import { listMemories, deleteMemory } from "./memory.ts";
import { listTasks, toggleTask, deleteTask } from "./tasks.ts";
import { listSessions, loadSession } from "./session.ts";
import { loadConfig, saveConfig } from "./config.ts";
import type { AgentStreamEvent, AgentStreamRequest, HealthResult } from "./types.ts";

const PORT = Number(process.env.PORT) || 3003;
const HOST = process.env.HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const DEFAULT_ENDPOINT_URL = (
  process.env.ENDPOINT_URL ||
  process.env.GRADIO_URL ||
  "https://wall-law-tactics-mysql.trycloudflare.com"
).replace(/\/+$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "huihui_ai/qwen3.6-abliterated:35b";
// ESM/CJS compatible: import.meta.url works in ESM; __filename in CJS (SEA exe)
const CURRENT_FILE: string =
  typeof import.meta !== "undefined" && import.meta.url
    ? fileURLToPath(import.meta.url)
    : (globalThis as { __filename?: string }).__filename || process.argv[1] || "";
const DIST_PUBLIC_DIR = path.resolve(path.dirname(CURRENT_FILE), "public");
// Robust public dir resolution: next to exe/bundle → dist/public → cwd/public → project-root/public
const PUBLIC_DIR = [
  DIST_PUBLIC_DIR,
  path.resolve(path.dirname(CURRENT_FILE), "..", "public"),
  path.resolve(process.cwd(), "public"),
  path.resolve(process.cwd(), "dist", "public"),
].find((d) => fs.existsSync(path.join(d, "index.html"))) || DIST_PUBLIC_DIR;

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function normalizeEndpoint(raw: string | null | undefined): string {
  const cfgEndpoint = loadConfig().endpoint;
  const fallback = (cfgEndpoint || DEFAULT_ENDPOINT_URL).trim().replace(/\/+$/, "");
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) return fallback;
  return trimmed;
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk: Buffer) => {
      data += chunk.toString("utf8");
      if (data.length > 4 * 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!data) return resolve({} as T);
      try {
        resolve(JSON.parse(data) as T);
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

async function pingEndpoint(endpoint: string): Promise<HealthResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const t1 = Date.now();
    const r1 = await fetch(`${endpoint}/api/version`, { signal: controller.signal });
    if (!r1.ok && r1.status >= 500) {
      return { online: false, endpoint, error: `HTTP ${r1.status}` };
    }
    const ms1 = Date.now() - t1;

    const t2 = Date.now();
    const r2 = await fetch(`${endpoint}/api/version`, { signal: controller.signal });
    const ms2 = Date.now() - t2;

    return {
      online: r2.ok || r2.status < 500,
      endpoint,
      backend: "ollama",
      latencyMs: Math.min(ms1, ms2),
    };
  } catch (err) {
    const message = err instanceof Error ? (err.name === "AbortError" ? "Timed out" : err.message) : String(err);
    return { online: false, endpoint, error: message };
  } finally {
    clearTimeout(timeout);
  }
}

function serveStatic(reqPath: string, res: http.ServerResponse): void {
  const cleanPath = reqPath === "/" ? "/index.html" : reqPath;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, cleanPath));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(content);
  });
}

export function createServer(): http.Server {
  return http.createServer(async (req, res) => {
    const method = req.method || "GET";
    const url = new URL(req.url || "/", `http://${req.headers.host || `localhost:${PORT}`}`);

    if (method === "GET" && url.pathname === "/api/config") {
      const cfg = loadConfig();
      const effectiveEndpoint = (cfg.endpoint || DEFAULT_ENDPOINT_URL).trim().replace(/\/+$/, "");
      const effectiveImageEndpoint = (cfg.imageEndpoint || getImageEndpoint() || "").trim().replace(/\/+$/, "");
      if (effectiveImageEndpoint) setImageEndpoint(effectiveImageEndpoint);
      return sendJson(res, 200, {
        defaultEndpoint: effectiveEndpoint,
        defaultImageEndpoint: effectiveImageEndpoint,
        computeUnits: getComputeUnits(),
        modelName: "Qwen3.6-35B",
        ollamaModel: cfg.model || OLLAMA_MODEL,
        permissionMode: cfg.permissionMode || "auto",
        workingDirectory: cfg.workingDirectory || process.cwd(),
        backend: "ollama",
        toolCount: AGENT_TOOLS.length,
      });
    }

    if (method === "POST" && url.pathname === "/api/settings") {
      const body = await readJsonBody<{
        endpoint?: string;
        imageEndpoint?: string;
        model?: string;
        userName?: string;
        permissionMode?: string;
      }>(req);
      const patch: Partial<ReturnType<typeof loadConfig>> = {};
      if (typeof body.endpoint === "string" && /^https?:\/\//i.test(body.endpoint.trim())) {
        patch.endpoint = body.endpoint.trim().replace(/\/+$/, "");
      }
      if (typeof body.imageEndpoint === "string") {
        const cleanedImg = body.imageEndpoint.trim().replace(/\/+$/, "");
        patch.imageEndpoint = cleanedImg;
        setImageEndpoint(cleanedImg);
      }
      if (typeof body.model === "string" && body.model.trim()) {
        patch.model = body.model.trim();
      }
      if (typeof body.userName === "string" && body.userName.trim()) {
        patch.userName = body.userName.trim().slice(0, 40);
      }
      if (body.permissionMode === "read-only" || body.permissionMode === "auto" || body.permissionMode === "full") {
        patch.permissionMode = body.permissionMode;
      }
      const updated = saveConfig(patch);
      return sendJson(res, 200, { ok: true, config: updated });
    }

    if (method === "GET" && url.pathname === "/api/colab-stats") {
      const cuParam = url.searchParams.get("cu");
      if (cuParam !== null && cuParam !== "") {
        setComputeUnits(Number(cuParam));
      }
      return sendJson(res, 200, await fetchColabStats());
    }

    if (method === "GET" && url.pathname === "/api/health") {
      const endpoint = normalizeEndpoint(url.searchParams.get("endpoint"));
      return sendJson(res, 200, await pingEndpoint(endpoint));
    }

    if (method === "GET" && url.pathname === "/api/tools") {
      return sendJson(
        res,
        200,
        AGENT_TOOLS.map((t) => ({
          name: t.function.name,
          description: t.function.description,
        }))
      );
    }

    if (method === "GET" && url.pathname === "/api/memory") {
      return sendJson(res, 200, { memories: listMemories() });
    }

    if (method === "DELETE" && url.pathname.startsWith("/api/memory/")) {
      const key = decodeURIComponent(url.pathname.slice("/api/memory/".length));
      const deleted = deleteMemory(key);
      return sendJson(res, deleted ? 200 : 404, { deleted, key });
    }

    if (method === "GET" && url.pathname === "/api/workspace") {
      return sendJson(res, 200, { files: listWorkspaceFiles() });
    }

    // Projects list (sidebar)
    if (method === "GET" && url.pathname === "/api/projects") {
      const cfg = loadConfig();
      let projects = cfg.projects || [];
      // Ensure the active working directory is always listed
      if (cfg.workingDirectory && !projects.includes(cfg.workingDirectory)) {
        projects = [cfg.workingDirectory, ...projects];
        saveConfig({ projects: projects.slice(0, 20) });
      }
      const list = projects.map((p) => {
        let exists = false;
        try { exists = fs.existsSync(p) && fs.statSync(p).isDirectory(); } catch { /* ignore */ }
        return { path: p, name: path.basename(p) || p, exists };
      });
      return sendJson(res, 200, { projects: list, active: cfg.workingDirectory });
    }

    if (method === "POST" && url.pathname === "/api/projects") {
      const body = await readJsonBody<{ path?: string }>(req);
      const p = String(body.path || "").trim();
      if (!p) return sendJson(res, 400, { error: "path required" });
      if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) {
        return sendJson(res, 400, { error: "Not a valid directory" });
      }
      const cfg = loadConfig();
      const projects = cfg.projects || [];
      if (!projects.includes(p)) {
        projects.unshift(p);
        saveConfig({ projects: projects.slice(0, 20), workingDirectory: p });
      } else {
        saveConfig({ workingDirectory: p });
      }
      return sendJson(res, 200, { ok: true, active: p });
    }

    if (method === "DELETE" && url.pathname.startsWith("/api/projects/")) {
      const p = decodeURIComponent(url.pathname.slice("/api/projects/".length));
      const cfg = loadConfig();
      saveConfig({ projects: (cfg.projects || []).filter((x) => x !== p) });
      return sendJson(res, 200, { ok: true });
    }

    // Switch active project
    if (method === "POST" && url.pathname === "/api/projects/activate") {
      const body = await readJsonBody<{ path?: string }>(req);
      const p = String(body.path || "").trim();
      if (!p || !fs.existsSync(p)) return sendJson(res, 400, { error: "Invalid path" });
      saveConfig({ workingDirectory: p });
      return sendJson(res, 200, { ok: true, active: p });
    }

    // Sessions list (sidebar) — from CLI session store
    if (method === "GET" && url.pathname === "/api/sessions") {
      return sendJson(res, 200, { sessions: listSessions().slice(0, 30) });
    }

    if (method === "GET" && url.pathname.startsWith("/api/sessions/")) {
      const id = decodeURIComponent(url.pathname.slice("/api/sessions/".length));
      const s = loadSession(id);
      return sendJson(res, s ? 200 : 404, s ? { session: s } : { error: "not found" });
    }

    // User profile
    if (method === "GET" && url.pathname === "/api/profile") {
      const cfg = loadConfig();
      return sendJson(res, 200, { userName: cfg.userName || "user", workspace: cfg.workingDirectory });
    }

    if (method === "POST" && url.pathname === "/api/profile") {
      const body = await readJsonBody<{ userName?: string }>(req);
      if (body.userName) saveConfig({ userName: String(body.userName).slice(0, 40) });
      return sendJson(res, 200, { ok: true });
    }

    if (method === "GET" && url.pathname === "/api/tasks") {
      return sendJson(res, 200, { tasks: listTasks() });
    }

    if (method === "POST" && url.pathname.startsWith("/api/tasks/") && url.pathname.endsWith("/toggle")) {
      const id = decodeURIComponent(url.pathname.slice("/api/tasks/".length, -"/toggle".length));
      const updated = toggleTask(id);
      return sendJson(res, updated ? 200 : 404, { task: updated });
    }

    if (method === "DELETE" && url.pathname.startsWith("/api/tasks/")) {
      const id = decodeURIComponent(url.pathname.slice("/api/tasks/".length));
      const deleted = deleteTask(id);
      return sendJson(res, deleted ? 200 : 404, { deleted, id });
    }

    if (method === "GET" && url.pathname.startsWith("/api/images/")) {
      const filename = path.basename(decodeURIComponent(url.pathname.slice("/api/images/".length)));
      if (!/^[a-zA-Z0-9._-]+\.(png|webp)$/.test(filename)) {
        res.writeHead(400);
        res.end("Invalid image name");
        return;
      }
      const fullPath = path.join(IMAGES_DIR, filename);
      fs.readFile(fullPath, (err, content) => {
        if (err) {
          res.writeHead(404);
          res.end("Image not found");
          return;
        }
        const mime = filename.endsWith(".webp") ? "image/webp" : "image/png";
        res.writeHead(200, {
          "Content-Type": mime,
          "Cache-Control": "public, max-age=31536000, immutable",
        });
        res.end(content);
      });
      return;
    }

    // ═══ Coding agent stream (full agentic: shell, real FS, git, patch — 37 tools) ═══
    // Permission flow: dangerous ops emit a `permission_request` SSE event and wait
    // for the client to POST /api/permission { id, approved }.
    const pendingPermissions = new Map<string, { resolve: (v: boolean) => void; timer: ReturnType<typeof setTimeout> }>();

    if (method === "POST" && url.pathname === "/api/permission") {
      const body = await readJsonBody<{ id?: string; approved?: boolean }>(req);
      const entry = body.id ? pendingPermissions.get(body.id) : undefined;
      if (entry) {
        clearTimeout(entry.timer);
        pendingPermissions.delete(body.id!);
        entry.resolve(Boolean(body.approved));
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 404, { error: "no pending permission" });
    }

    if (method === "POST" && url.pathname === "/api/coding/stream") {
      const controller = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) controller.abort();
      });

      try {
        const body = await readJsonBody<AgentStreamRequest & { permissionMode?: string }>(req);
        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!message) return sendJson(res, 400, { error: "Message is required" });

        const endpoint = normalizeEndpoint(body.endpoint);
        const cfg = loadConfig();
        const imgEndpoint = (typeof body.imageEndpoint === "string" && body.imageEndpoint.trim())
          ? body.imageEndpoint
          : cfg.imageEndpoint;
        if (imgEndpoint && imgEndpoint.trim()) {
          setImageEndpoint(imgEndpoint);
        }
        const permissionMode = (body.permissionMode === "read-only" || body.permissionMode === "full" || body.permissionMode === "auto")
          ? body.permissionMode
          : cfg.permissionMode;

        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        res.write(": connected\n\n");
        const keepalive = setInterval(() => {
          if (!res.writableEnded) res.write(": ping\n\n");
        }, 10000);

        const emit = (event: AgentStreamEvent): void => {
          if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
        };

        try {
          await runCodingAgentStream(
            message,
            endpoint,
            cfg.model || OLLAMA_MODEL,
            {
              permissionMode,
              enableThinking: Boolean(body.enableThinking),
              enableTools: body.enableTools !== false,
              systemPrompt: body.systemPrompt,
              history: Array.isArray(body.history)
                ? body.history.map((m) => ({ role: m.role, content: String(m.content), timestamp: new Date().toISOString() }))
                : [],
              compactThreshold: cfg.compactThreshold,
              onPermissionRequest: (toolName, args, risk, reason) => {
                // Auto-approve safe/caution in auto+full; ask via SSE for the rest
                if (permissionMode === "full") return Promise.resolve(true);
                if (permissionMode === "auto" && (risk === "safe" || risk === "caution")) return Promise.resolve(true);
                if (permissionMode === "read-only" && risk === "safe") return Promise.resolve(true);
                const id = `perm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                emit({ type: "permission_request", id, toolName, args, risk, reason });
                return new Promise<boolean>((resolve) => {
                  const timer = setTimeout(() => {
                    pendingPermissions.delete(id);
                    resolve(false); // deny on timeout
                  }, 120000);
                  pendingPermissions.set(id, { resolve, timer });
                });
              },
            },
            emit,
            controller.signal
          );
        } finally {
          clearInterval(keepalive);
          // Resolve any lingering permission requests as denied
          for (const [, entry] of pendingPermissions) {
            clearTimeout(entry.timer);
            entry.resolve(false);
          }
          pendingPermissions.clear();
        }

        if (!res.writableEnded) res.end();
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          if (!res.writableEnded) res.end();
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (!res.headersSent) return sendJson(res, 502, { error: msg });
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ type: "error", error: msg })}\n\n`);
          res.end();
        }
      }
      return;
    }

    if (method === "GET" && url.pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (method === "GET") {
      return serveStatic(url.pathname, res);
    }

    res.writeHead(405);
    res.end("Method Not Allowed");
  });
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(CURRENT_FILE);

if (isDirectEntry) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`Supa AI Agent running at http://localhost:${PORT}`);
    console.log(`Serving UI from: ${PUBLIC_DIR}`);
    console.log(`Default Colab Ollama endpoint: ${DEFAULT_ENDPOINT_URL}`);
    console.log(`Loaded ${AGENT_TOOLS.length} agent tools`);
  });
}
