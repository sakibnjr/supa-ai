const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 3003;
const HOST = process.env.HOST || "127.0.0.1";
const DEFAULT_ENDPOINT_URL = (
  process.env.ENDPOINT_URL ||
  process.env.GRADIO_URL ||
  "https://stored-expiration-pregnancy-demo.trycloudflare.com"
).replace(/\/+$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "huihui_ai/qwen3-abliterated:8b";
const MODEL_LABEL = "Qwen3-8B";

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
  if (!raw || typeof raw !== "string") return DEFAULT_ENDPOINT_URL;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) return DEFAULT_ENDPOINT_URL;
  return trimmed;
}

function isGradioEndpoint(endpoint) {
  return /gradio\.live/i.test(endpoint);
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
    return { thinking: "", reply: String(text ?? ""), isThinking: false };
  }

  const openIdx = text.search(/<think>/i);
  if (openIdx === -1) {
    return {
      thinking: "",
      reply: text.replace(/<\/think>/gi, "").trim(),
      isThinking: false,
    };
  }

  const afterOpen = text.slice(openIdx + 7);
  const closeIdx = afterOpen.search(/<\/think>/i);

  if (closeIdx !== -1) {
    const thinking = afterOpen.slice(0, closeIdx).trim();
    const beforeOpen = text.slice(0, openIdx).trim();
    const afterClose = afterOpen.slice(closeIdx + 8).trim();
    const reply = [beforeOpen, afterClose].filter(Boolean).join("\n\n").trim();
    return { thinking, reply, isThinking: false };
  }

  const beforeOpen = text.slice(0, openIdx).trim();
  const thinking = afterOpen.trim();
  return {
    thinking,
    reply: beforeOpen,
    isThinking: true,
  };
}

function extractTextFromGradioData(parsed) {
  if (typeof parsed === "string") return parsed;
  if (Array.isArray(parsed)) {
    for (let i = parsed.length - 1; i >= 0; i--) {
      const item = parsed[i];
      if (typeof item === "string" && item.length > 0) return item;
      if (item && typeof item === "object") {
        if (typeof item.text === "string") return item.text;
        if (typeof item.content === "string") return item.content;
      }
    }
    return "";
  }
  if (parsed && typeof parsed === "object") {
    if (typeof parsed.text === "string") return parsed.text;
    if (typeof parsed.content === "string") return parsed.content;
    return JSON.stringify(parsed);
  }
  return String(parsed ?? "");
}

function startSse(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  return (obj) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    }
  };
}

// Fast 1-hop Ollama native streaming (/api/chat)
async function streamOllamaChat(endpoint, message, enableThinking, history, res, signal) {
  const startedAt = Date.now();
  let firstTokenAt = null;

  const messages = [
    { role: "system", content: "You are a helpful, direct, uncensored assistant." },
  ];
  if (Array.isArray(history)) {
    for (const m of history.slice(-20)) {
      if (m && (m.role === "user" || m.role === "assistant") && m.content) {
        messages.push({ role: m.role, content: String(m.content) });
      }
    }
  }
  messages.push({ role: "user", content: message });

  const upstream = await fetch(`${endpoint}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      messages,
      stream: true,
      think: Boolean(enableThinking),
      keep_alive: "30m",
      options: {
        temperature: 0.7,
        top_p: 0.9,
        num_predict: 1024,
      },
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => "");
    throw new Error(`Ollama error (${upstream.status}): ${errText.slice(0, 200)}`);
  }

  const sendEvent = startSse(res);
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accReply = "";
  let accThinking = "";
  let tokensPerSec = null;
  let sentDone = false;

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return;
    }

    if (obj.error) {
      sendEvent({ error: obj.error, done: true });
      sentDone = true;
      return;
    }

    const msg = obj.message || {};
    if (typeof msg.thinking === "string" && msg.thinking.length > 0) {
      if (!firstTokenAt) firstTokenAt = Date.now();
      accThinking += msg.thinking;
    }
    if (typeof msg.content === "string" && msg.content.length > 0) {
      if (!firstTokenAt) firstTokenAt = Date.now();
      accReply += msg.content;
    }

    // Fallback in case model embeds <think> tags directly in content
    let finalThinking = accThinking;
    let finalReply = accReply;
    let isThinking = Boolean(accThinking && !accReply);
    if (!accThinking && /<think>/i.test(accReply)) {
      const parsed = extractThinkingAndReply(accReply);
      finalThinking = parsed.thinking;
      finalReply = parsed.reply;
      isThinking = parsed.isThinking;
    }

    if (obj.done) {
      sentDone = true;
      if (obj.eval_count && obj.eval_duration) {
        tokensPerSec = Number((obj.eval_count / (obj.eval_duration / 1e9)).toFixed(1));
      }
      sendEvent({
        reply: finalReply,
        thinking: finalThinking,
        isThinking: false,
        truncatedThinking: isThinking && !finalReply,
        ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
        durationMs: Date.now() - startedAt,
        tokensPerSec,
        done: true,
      });
    } else {
      sendEvent({
        reply: finalReply,
        thinking: finalThinking,
        isThinking,
        ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
        durationMs: Date.now() - startedAt,
        done: false,
      });
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) {
      handleLine(line);
    }
  }

  if (buffer.trim()) handleLine(buffer.trim());

  if (!sentDone) {
    sendEvent({
      reply: accReply,
      thinking: accThinking,
      isThinking: false,
      ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
      durationMs: Date.now() - startedAt,
      tokensPerSec,
      done: true,
    });
  }

  if (!res.writableEnded) res.end();
}

// Gradio SSE fallback for *.gradio.live endpoints
async function initGradioEvent(endpoint, message, enableThinking, history) {
  const historyJson =
    Array.isArray(history) && history.length > 0
      ? JSON.stringify(history.slice(-20))
      : "";

  const attempts = [
    {
      url: `${endpoint}/gradio_api/call/v2/chat`,
      body: { message, enable_thinking: Boolean(enableThinking), history_json: historyJson },
    },
    {
      url: `${endpoint}/gradio_api/call/v2/chat`,
      body: { message, enable_thinking: Boolean(enableThinking) },
    },
    {
      url: `${endpoint}/gradio_api/call/v2/chat`,
      body: { message },
    },
  ];

  let lastError = "Gradio init failed";
  for (const attempt of attempts) {
    try {
      const res = await fetch(attempt.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(attempt.body),
      });
      if (res.ok) {
        const json = await res.json();
        if (json && json.event_id) return json.event_id;
      } else {
        const errText = await res.text().catch(() => "");
        lastError = `HTTP ${res.status}: ${errText.slice(0, 160)}`;
      }
    } catch (err) {
      lastError = err.message;
    }
  }
  throw new Error(lastError);
}

async function streamGradioChat(endpoint, message, enableThinking, history, res, signal) {
  const startedAt = Date.now();
  let firstTokenAt = null;
  const eventId = await initGradioEvent(endpoint, message, enableThinking, history);

  const sseRes = await fetch(`${endpoint}/gradio_api/call/chat/${eventId}`, {
    headers: { Accept: "text/event-stream" },
    signal,
  });

  if (!sseRes.ok || !sseRes.body) {
    const errText = await sseRes.text().catch(() => "");
    throw new Error(`Gradio stream failed (${sseRes.status}): ${errText.slice(0, 200)}`);
  }

  const sendEvent = startSse(res);
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "";
  let lastRawText = "";
  let sentDone = false;

  const processLine = (line) => {
    if (line.startsWith("event:")) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      const payload = line.slice(5).trim();
      if (!payload) return;
      if (currentEvent === "error") {
        sendEvent({ error: `Gradio error: ${payload}`, done: true });
        sentDone = true;
        return;
      }
      if (currentEvent === "generating" || currentEvent === "complete") {
        let parsed = payload;
        try {
          parsed = JSON.parse(payload);
        } catch {
          // keep raw string
        }
        const rawText = extractTextFromGradioData(parsed);
        if (rawText) lastRawText = rawText;
        if (!firstTokenAt && rawText) firstTokenAt = Date.now();
        const { thinking, reply, isThinking } = extractThinkingAndReply(lastRawText);
        const isDone = currentEvent === "complete";
        if (isDone) sentDone = true;
        sendEvent({
          reply,
          thinking,
          isThinking: isDone ? false : isThinking,
          truncatedThinking: isDone && isThinking && !reply,
          ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
          durationMs: Date.now() - startedAt,
          done: isDone,
        });
      }
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) processLine(line);
  }
  if (buffer.trim()) processLine(buffer.trim());

  if (!sentDone) {
    const { thinking, reply, isThinking } = extractThinkingAndReply(lastRawText);
    sendEvent({
      reply,
      thinking,
      isThinking: false,
      truncatedThinking: isThinking && !reply,
      ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
      durationMs: Date.now() - startedAt,
      done: true,
    });
  }
  if (!res.writableEnded) res.end();
}

async function pingEndpoint(endpoint) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  const pingPath = isGradioEndpoint(endpoint) ? "/" : "/api/version";
  const method = isGradioEndpoint(endpoint) ? "HEAD" : "GET";

  try {
    const t1 = Date.now();
    const r1 = await fetch(`${endpoint}${pingPath}`, { method, signal: controller.signal });
    if (!r1.ok && r1.status >= 500) {
      return { online: false, endpoint, error: `HTTP ${r1.status}` };
    }
    const ms1 = Date.now() - t1;

    const t2 = Date.now();
    const r2 = await fetch(`${endpoint}${pingPath}`, { method, signal: controller.signal });
    const ms2 = Date.now() - t2;

    return {
      online: r2.ok || r2.status < 500,
      endpoint,
      backend: isGradioEndpoint(endpoint) ? "gradio" : "ollama",
      latencyMs: Math.min(ms1, ms2),
    };
  } catch (err) {
    return {
      online: false,
      endpoint,
      error: err.name === "AbortError" ? "Connection timed out" : err.message,
    };
  } finally {
    clearTimeout(timeout);
  }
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
      defaultEndpoint: DEFAULT_ENDPOINT_URL,
      modelName: MODEL_LABEL,
      backend: isGradioEndpoint(DEFAULT_ENDPOINT_URL) ? "gradio" : "ollama",
    });
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    const endpoint = normalizeEndpoint(url.searchParams.get("endpoint"));
    const result = await pingEndpoint(endpoint);
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/chat/stream") {
    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const body = await readJsonBody(req);
      const message = typeof body.message === "string" ? body.message.trim() : "";
      const endpoint = normalizeEndpoint(body.endpoint);
      const enableThinking = Boolean(body.enableThinking);
      const history = Array.isArray(body.history) ? body.history : [];

      if (!message) {
        return sendJson(res, 400, { error: "Message is required" });
      }

      if (isGradioEndpoint(endpoint)) {
        await streamGradioChat(endpoint, message, enableThinking, history, res, controller.signal);
      } else {
        await streamOllamaChat(endpoint, message, enableThinking, history, res, controller.signal);
      }
    } catch (err) {
      if (err.name === "AbortError") {
        if (!res.writableEnded) res.end();
        return;
      }
      if (!res.headersSent) {
        return sendJson(res, 502, {
          error: err.message || "Failed to contact Colab backend",
        });
      }
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: err.message, done: true })}\n\n`);
        res.end();
      }
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET") {
    return serveStatic(url.pathname, res);
  }

  res.writeHead(405);
  res.end("Method Not Allowed");
});

server.listen(PORT, HOST, () => {
  console.log(`Supa AI running at http://localhost:${PORT}`);
  console.log(`Default Colab endpoint: ${DEFAULT_ENDPOINT_URL}`);
});
