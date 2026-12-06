const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";
const DEFAULT_GRADIO_URL = (
  process.env.GRADIO_URL || "https://abb37e41fa753ca696.gradio.live"
).replace(/\/+$/, "");
const MODEL_NAME = "huihui-ai/Huihui-Qwen3-8B-abliterated-v2";

const PUBLIC_DIR = path.join(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function normalizeEndpoint(raw) {
  if (!raw || typeof raw !== "string") return DEFAULT_GRADIO_URL;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) return DEFAULT_GRADIO_URL;
  return trimmed;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 2 * 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function extractThinkingAndReply(text) {
  if (typeof text !== "string") {
    return { thinking: "", reply: String(text ?? "") };
  }
  const thinkMatch = text.match(/<think>([\s\S]*?)<\/think>/i);
  if (thinkMatch) {
    const thinking = thinkMatch[1].trim();
    const reply = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    return { thinking, reply };
  }
  return { thinking: "", reply: text.trim() };
}

function extractTextFromGradioData(parsed) {
  if (typeof parsed === "string") return parsed;
  if (Array.isArray(parsed)) {
    for (let i = parsed.length - 1; i >= 0; i--) {
      const item = parsed[i];
      if (typeof item === "string" && item.trim()) return item;
      if (item && typeof item === "object") {
        if (typeof item.text === "string") return item.text;
        if (typeof item.content === "string") return item.content;
      }
    }
    return JSON.stringify(parsed);
  }
  if (parsed && typeof parsed === "object") {
    if (typeof parsed.text === "string") return parsed.text;
    if (typeof parsed.content === "string") return parsed.content;
    return JSON.stringify(parsed);
  }
  return String(parsed ?? "");
}

async function callGradioChat(endpoint, message) {
  const startedAt = Date.now();
  let eventId = null;

  // Try Gradio v6 named v2 endpoint first
  let initRes = await fetch(`${endpoint}/gradio_api/call/v2/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });

  if (initRes.ok) {
    const initJson = await initRes.json();
    eventId = initJson.event_id;
  } else {
    // Fallback to Gradio v5 /call/chat format
    initRes = await fetch(`${endpoint}/gradio_api/call/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: [message] }),
    });
    if (!initRes.ok) {
      const errText = await initRes.text().catch(() => "");
      throw new Error(
        `Gradio init failed (${initRes.status}): ${errText.slice(0, 200)}`
      );
    }
    const initJson = await initRes.json();
    eventId = initJson.event_id;
  }

  if (!eventId) {
    throw new Error("Gradio did not return an event_id");
  }

  const sseRes = await fetch(`${endpoint}/gradio_api/call/chat/${eventId}`, {
    headers: { Accept: "text/event-stream" },
  });

  if (!sseRes.ok) {
    const errText = await sseRes.text().catch(() => "");
    throw new Error(
      `Gradio stream failed (${sseRes.status}): ${errText.slice(0, 200)}`
    );
  }

  const rawSse = await sseRes.text();
  const lines = rawSse.split(/\r?\n/);

  let currentEvent = "";
  let completeData = null;
  let errorData = null;

  for (const line of lines) {
    if (line.startsWith("event:")) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      const payload = line.slice(5).trim();
      if (currentEvent === "complete") {
        completeData = payload;
      } else if (currentEvent === "error") {
        errorData = payload;
      }
    }
  }

  if (errorData) {
    throw new Error(`Gradio returned an error: ${errorData}`);
  }

  if (completeData === null) {
    throw new Error("Gradio stream ended without a complete event");
  }

  let parsed = completeData;
  try {
    parsed = JSON.parse(completeData);
  } catch {
    // keep as raw string
  }

  const rawText = extractTextFromGradioData(parsed);
  const { thinking, reply } = extractThinkingAndReply(rawText);

  return {
    reply,
    thinking,
    durationMs: Date.now() - startedAt,
  };
}

function serveStatic(reqPath, res) {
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `localhost:${PORT}`}`);

  if (req.method === "GET" && url.pathname === "/api/config") {
    return sendJson(res, 200, {
      defaultEndpoint: DEFAULT_GRADIO_URL,
      modelName: MODEL_NAME,
    });
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    const endpoint = normalizeEndpoint(url.searchParams.get("endpoint"));
    const startedAt = Date.now();
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const r = await fetch(`${endpoint}/gradio_api/info`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!r.ok) {
        return sendJson(res, 200, {
          online: false,
          endpoint,
          error: `HTTP ${r.status}`,
        });
      }
      return sendJson(res, 200, {
        online: true,
        endpoint,
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      return sendJson(res, 200, {
        online: false,
        endpoint,
        error: err.name === "AbortError" ? "Connection timed out" : err.message,
      });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/chat") {
    try {
      const body = await readJsonBody(req);
      const message = typeof body.message === "string" ? body.message.trim() : "";
      const endpoint = normalizeEndpoint(body.endpoint);

      if (!message) {
        return sendJson(res, 400, { error: "Message is required" });
      }

      const result = await callGradioChat(endpoint, message);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 502, {
        error: err.message || "Failed to contact Colab Gradio server",
      });
    }
  }

  if (req.method === "GET") {
    return serveStatic(url.pathname, res);
  }

  res.writeHead(405);
  res.end("Method Not Allowed");
});

server.listen(PORT, HOST, () => {
  console.log(`Supa AI running at http://localhost:${PORT}`);
  console.log(`Default Colab Gradio endpoint: ${DEFAULT_GRADIO_URL}`);
});
