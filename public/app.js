const STORAGE_CHATS_KEY = "supa_ai_chats_v1";
const STORAGE_ENDPOINT_KEY = "supa_ai_endpoint_v1";
const STORAGE_THINK_KEY = "supa_ai_think_mode_v1";

const STARTERS = [
  {
    title: "Explain a concept simply",
    desc: "Break down how 4-bit NF4 quantization works on a T4 GPU.",
    prompt: "Explain how 4-bit NF4 quantization lets an 8B LLM run smoothly on a 15GB T4 GPU.",
  },
  {
    title: "Write clean Python code",
    desc: "Generate a fast async FastAPI endpoint with streaming.",
    prompt: "Write a clean FastAPI server with a streaming Server-Sent Events endpoint in Python.",
  },
  {
    title: "Bangla / Banglish chat",
    desc: "Test Qwen3-8B's Bengali & Banglish fluency.",
    prompt: "Bangla te amake ekta choto sci-fi story likhe dao Dhaka 2099 niye.",
  },
  {
    title: "Brainstorm app ideas",
    desc: "Get 5 practical SaaS ideas you can build this weekend.",
    prompt: "Give me 5 practical developer tool micro-SaaS ideas I can build in a weekend.",
  },
];

const state = {
  chats: [],
  activeChatId: null,
  endpoint: "",
  modelName: "Qwen3-8B Abliterated",
  enableThinking: false,
  isGenerating: false,
  abortController: null,
};

// DOM references
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const menuBtn = document.getElementById("menuBtn");
const chatList = document.getElementById("chatList");
const newChatBtn = document.getElementById("newChatBtn");
const clearChatBtn = document.getElementById("clearChatBtn");
const refreshHealthBtn = document.getElementById("refreshHealthBtn");
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const latencyBadge = document.getElementById("latencyBadge");
const statusMeta = document.getElementById("statusMeta");
const modelNameLabel = document.getElementById("modelNameLabel");
const modeFastBtn = document.getElementById("modeFastBtn");
const modeThinkBtn = document.getElementById("modeThinkBtn");
const messagesViewport = document.getElementById("messagesViewport");
const messagesContainer = document.getElementById("messagesContainer");
const chatForm = document.getElementById("chatForm");
const promptInput = document.getElementById("promptInput");
const sendBtn = document.getElementById("sendBtn");
const stopBtn = document.getElementById("stopBtn");

// Modal references
const settingsModal = document.getElementById("settingsModal");
const openSettingsBtn = document.getElementById("openSettingsBtn");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");
const endpointInput = document.getElementById("endpointInput");
const testEndpointBtn = document.getElementById("testEndpointBtn");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const testResult = document.getElementById("testResult");

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeThinkTags(msg) {
  // Clean up any legacy or unclosed <think> tags stored in message content
  if (typeof msg.content !== "string") return msg;
  const openIdx = msg.content.search(/<think>/i);
  if (openIdx === -1) {
    return { ...msg, content: msg.content.replace(/<\/think>/gi, "").trim() };
  }
  const afterOpen = msg.content.slice(openIdx + 7);
  const closeIdx = afterOpen.search(/<\/think>/i);
  if (closeIdx !== -1) {
    const extracted = afterOpen.slice(0, closeIdx).trim();
    const reply = [msg.content.slice(0, openIdx).trim(), afterOpen.slice(closeIdx + 8).trim()]
      .filter(Boolean)
      .join("\n\n");
    return {
      ...msg,
      thinking: msg.thinking || extracted,
      content: reply,
    };
  }
  return {
    ...msg,
    thinking: msg.thinking || afterOpen.trim(),
    content: msg.content.slice(0, openIdx).trim(),
    truncatedThinking: !msg.streaming,
  };
}

function renderMarkdown(text) {
  const codeBlocks = [];
  let src = String(text || "").replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang: lang || "code", code: code.replace(/\n$/, "") });
    return `@@CODEBLOCK_${idx}@@`;
  });

  src = escapeHtml(src);
  src = src.replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>');
  src = src.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  src = src.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");

  const lines = src.split("\n");
  const out = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { out.push("</ul>"); inUl = false; }
    if (inOl) { out.push("</ol>"); inOl = false; }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
      closeLists();
      out.push(trimmed);
      continue;
    }
    if (trimmed.startsWith("### ")) {
      closeLists();
      out.push(`<h3>${trimmed.slice(4)}</h3>`);
    } else if (trimmed.startsWith("## ")) {
      closeLists();
      out.push(`<h2>${trimmed.slice(3)}</h2>`);
    } else if (trimmed.startsWith("# ")) {
      closeLists();
      out.push(`<h1>${trimmed.slice(2)}</h1>`);
    } else if (/^[-*]\s+/.test(trimmed)) {
      if (inOl) { out.push("</ol>"); inOl = false; }
      if (!inUl) { out.push("<ul>"); inUl = true; }
      out.push(`<li>${trimmed.replace(/^[-*]\s+/, "")}</li>`);
    } else if (/^\d+\.\s+/.test(trimmed)) {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (!inOl) { out.push("<ol>"); inOl = true; }
      out.push(`<li>${trimmed.replace(/^\d+\.\s+/, "")}</li>`);
    } else if (trimmed === "") {
      closeLists();
    } else {
      closeLists();
      out.push(`<p>${line}</p>`);
    }
  }
  closeLists();

  let html = out.join("\n");
  html = html.replace(/@@CODEBLOCK_(\d+)@@/g, (_, idx) => {
    const block = codeBlocks[Number(idx)];
    const safeCode = escapeHtml(block.code);
    const safeLang = escapeHtml(block.lang);
    return `
      <div class="code-block">
        <div class="code-header">
          <span>${safeLang}</span>
          <button type="button" class="copy-code-btn" data-copy-code="${idx}">Copy</button>
        </div>
        <pre><code>${safeCode}</code></pre>
      </div>
    `;
  });

  return { html, codeBlocks };
}

function saveChats() {
  localStorage.setItem(STORAGE_CHATS_KEY, JSON.stringify(state.chats));
}

function loadChats() {
  try {
    const raw = localStorage.getItem(STORAGE_CHATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) state.chats = parsed;
    }
  } catch {
    state.chats = [];
  }
  if (state.chats.length === 0) {
    createNewChat(false);
  } else {
    state.activeChatId = state.chats[0].id;
  }
}

function getActiveChat() {
  return state.chats.find((c) => c.id === state.activeChatId) || state.chats[0];
}

function createNewChat(render = true) {
  const chat = {
    id: uid(),
    title: "New Chat",
    messages: [],
    createdAt: Date.now(),
  };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  saveChats();
  if (render) {
    renderSidebar();
    renderMessages();
    promptInput.focus();
  }
}

function deleteChat(id, event) {
  event.stopPropagation();
  state.chats = state.chats.filter((c) => c.id !== id);
  if (state.chats.length === 0) {
    createNewChat(false);
  } else if (state.activeChatId === id) {
    state.activeChatId = state.chats[0].id;
  }
  saveChats();
  renderSidebar();
  renderMessages();
}

function renderSidebar() {
  chatList.innerHTML = "";
  for (const chat of state.chats) {
    const item = document.createElement("div");
    item.className = "chat-item" + (chat.id === state.activeChatId ? " active" : "");
    item.onclick = () => {
      state.activeChatId = chat.id;
      renderSidebar();
      renderMessages();
      closeMobileSidebar();
    };

    const title = document.createElement("span");
    title.className = "chat-item-title";
    title.textContent = chat.title;

    const del = document.createElement("button");
    del.type = "button";
    del.className = "chat-item-delete";
    del.title = "Delete chat";
    del.innerHTML = "×";
    del.onclick = (e) => deleteChat(chat.id, e);

    item.append(title, del);
    chatList.appendChild(item);
  }
}

function renderMessages() {
  const chat = getActiveChat();
  messagesContainer.innerHTML = "";

  if (!chat || chat.messages.length === 0) {
    const welcome = document.createElement("div");
    welcome.className = "welcome";
    welcome.innerHTML = `
      <span class="welcome-badge">Localhost Studio · Live Streaming · Colab T4</span>
      <h1>What can Supa AI help you with?</h1>
      <p>Powered by <strong>Qwen3-8B Abliterated</strong> in 4-bit on Google Colab. Switch between <strong>Fast</strong> and <strong>Think</strong> modes anytime.</p>
      <div class="starter-grid"></div>
    `;
    const grid = welcome.querySelector(".starter-grid");
    for (const s of STARTERS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "starter-card";
      btn.innerHTML = `<strong>${escapeHtml(s.title)}</strong><span>${escapeHtml(s.desc)}</span>`;
      btn.onclick = () => {
        promptInput.value = s.prompt;
        autoResizeTextarea();
        sendMessage();
      };
      grid.appendChild(btn);
    }
    messagesContainer.appendChild(welcome);
    return;
  }

  for (const rawMsg of chat.messages) {
    const msg = rawMsg.role === "assistant" ? sanitizeThinkTags(rawMsg) : rawMsg;
    messagesContainer.appendChild(buildMessageElement(msg));
  }

  scrollToBottom();
}

function buildMessageElement(msg) {
  const row = document.createElement("div");
  row.className = `message-row ${msg.role}`;

  if (msg.role === "user") {
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.textContent = msg.content;
    row.appendChild(bubble);
    return row;
  }

  const avatar = document.createElement("div");
  avatar.className = "avatar assistant";
  avatar.textContent = "Q3";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble" + (msg.error ? " error" : "");

  if (msg.loading && !msg.content && !msg.thinking) {
    bubble.innerHTML = `
      <div class="typing-row">
        <div class="dots"><span></span><span></span><span></span></div>
        <span class="typing-label">Streaming from Colab T4 GPU...</span>
      </div>
    `;
    row.append(avatar, bubble);
    return row;
  }

  if (msg.thinking) {
    const details = document.createElement("details");
    details.className = "think-box";
    if (msg.isThinking || msg.truncatedThinking) {
      details.open = true;
    }
    const summary = document.createElement("summary");
    summary.textContent = msg.isThinking
      ? "Thinking..."
      : msg.truncatedThinking
        ? "Reasoning trace (stopped at token limit)"
        : "Reasoning trace";
    const body = document.createElement("div");
    body.className = "think-content";
    body.textContent = msg.thinking;
    details.append(summary, body);
    bubble.appendChild(details);
  }

  if (msg.content) {
    const mdWrap = document.createElement("div");
    mdWrap.className = "md-body";
    const { html, codeBlocks } = renderMarkdown(msg.content);
    mdWrap.innerHTML = html + (msg.streaming ? '<span class="stream-cursor"></span>' : "");

    mdWrap.querySelectorAll(".copy-code-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.getAttribute("data-copy-code"));
        const code = codeBlocks[idx]?.code || "";
        await navigator.clipboard.writeText(code);
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = "Copy"; }, 1400);
      });
    });

    bubble.appendChild(mdWrap);
  } else if (msg.truncatedThinking) {
    const note = document.createElement("div");
    note.className = "md-body";
    note.innerHTML = "<p><em>Response reached the token limit during reasoning. Switch to <strong>⚡ Fast</strong> mode for direct answers.</em></p>";
    bubble.appendChild(note);
  }

  if (!msg.error && !msg.loading && !msg.streaming) {
    const meta = document.createElement("div");
    meta.className = "msg-meta";
    const parts = ["Qwen3-8B"];
    if (msg.ttftMs) parts.push(`first token ${(msg.ttftMs / 1000).toFixed(1)}s`);
    if (msg.durationMs) parts.push(`total ${(msg.durationMs / 1000).toFixed(1)}s`);

    const left = document.createElement("span");
    left.textContent = parts.join(" · ");

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copy-msg-btn";
    copyBtn.textContent = "Copy response";
    copyBtn.onclick = async () => {
      await navigator.clipboard.writeText(msg.content || msg.thinking || "");
      copyBtn.textContent = "Copied!";
      setTimeout(() => { copyBtn.textContent = "Copy response"; }, 1400);
    };

    meta.append(left, copyBtn);
    bubble.appendChild(meta);
  }

  row.append(avatar, bubble);
  return row;
}

function scrollToBottom() {
  messagesViewport.scrollTop = messagesViewport.scrollHeight;
}

function autoResizeTextarea() {
  promptInput.style.height = "auto";
  promptInput.style.height = Math.min(promptInput.scrollHeight, 180) + "px";
}

function setGenerating(active) {
  state.isGenerating = active;
  sendBtn.classList.toggle("hidden", active);
  stopBtn.classList.toggle("hidden", !active);
  promptInput.disabled = active;
}

function updateModeButtons() {
  modeFastBtn.classList.toggle("active", !state.enableThinking);
  modeThinkBtn.classList.toggle("active", state.enableThinking);
}

async function sendMessage() {
  if (state.isGenerating) return;
  const text = promptInput.value.trim();
  if (!text) return;

  const chat = getActiveChat();
  if (chat.messages.length === 0) {
    chat.title = text.slice(0, 38) + (text.length > 38 ? "…" : "");
    renderSidebar();
  }

  chat.messages.push({ role: "user", content: text });
  const pendingMsg = {
    role: "assistant",
    content: "",
    thinking: "",
    loading: true,
    streaming: true,
  };
  chat.messages.push(pendingMsg);
  saveChats();

  promptInput.value = "";
  autoResizeTextarea();
  renderMessages();

  setGenerating(true);
  state.abortController = new AbortController();

  try {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: state.abortController.signal,
      body: JSON.stringify({
        message: text,
        endpoint: state.endpoint,
        enableThinking: state.enableThinking,
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Server error (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() || "";

      for (const chunk of chunks) {
        const line = chunk.trim();
        if (!line.startsWith("data:")) continue;
        const payload = JSON.parse(line.slice(5).trim());

        if (payload.error) {
          throw new Error(payload.error);
        }

        pendingMsg.loading = false;
        pendingMsg.content = payload.reply || "";
        pendingMsg.thinking = payload.thinking || "";
        pendingMsg.isThinking = Boolean(payload.isThinking);
        pendingMsg.truncatedThinking = Boolean(payload.truncatedThinking);
        pendingMsg.ttftMs = payload.ttftMs || pendingMsg.ttftMs;
        pendingMsg.durationMs = payload.durationMs || pendingMsg.durationMs;
        pendingMsg.streaming = !payload.done;

        renderMessages();
      }
    }

    pendingMsg.loading = false;
    pendingMsg.streaming = false;
    pendingMsg.isThinking = false;
  } catch (err) {
    pendingMsg.loading = false;
    pendingMsg.streaming = false;
    pendingMsg.isThinking = false;
    if (err.name === "AbortError") {
      if (!pendingMsg.content && !pendingMsg.thinking) {
        pendingMsg.content = "Generation stopped.";
      }
    } else {
      pendingMsg.error = true;
      pendingMsg.content = `Could not reach Colab model: ${err.message}`;
    }
  } finally {
    state.abortController = null;
    setGenerating(false);
    saveChats();
    renderMessages();
    promptInput.focus();
  }
}

async function checkHealth(endpointToCheck = state.endpoint) {
  statusDot.className = "status-dot";
  statusText.textContent = "Checking Colab...";
  latencyBadge.classList.add("hidden");
  statusMeta.textContent = (endpointToCheck || "No endpoint set").replace(/^https?:\/\//, "");

  try {
    const res = await fetch(
      `/api/health?endpoint=${encodeURIComponent(endpointToCheck)}`
    );
    const data = await res.json();
    if (data.online) {
      statusDot.className = "status-dot online";
      statusText.textContent = "Colab Online";
      latencyBadge.textContent = `${data.latencyMs}ms`;
      latencyBadge.className =
        "latency-badge" +
        (data.latencyMs > 800 ? " slow" : data.latencyMs > 350 ? " med" : "");
      statusMeta.textContent = data.endpoint.replace(/^https?:\/\//, "");
      return data;
    } else {
      statusDot.className = "status-dot offline";
      statusText.textContent = "Colab Offline";
      latencyBadge.classList.add("hidden");
      statusMeta.textContent = data.error || "Check Colab runtime";
      return data;
    }
  } catch (err) {
    statusDot.className = "status-dot offline";
    statusText.textContent = "Server Error";
    latencyBadge.classList.add("hidden");
    statusMeta.textContent = err.message;
    return { online: false, error: err.message };
  }
}

function openSettings() {
  endpointInput.value = state.endpoint;
  testResult.className = "test-result hidden";
  settingsModal.classList.remove("hidden");
  endpointInput.focus();
}

function closeSettings() {
  settingsModal.classList.add("hidden");
}

function closeMobileSidebar() {
  sidebar.classList.remove("open");
  sidebarBackdrop.classList.remove("open");
}

// Event Listeners
chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendMessage();
});

promptInput.addEventListener("input", autoResizeTextarea);
promptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

stopBtn.addEventListener("click", () => {
  if (state.abortController) {
    state.abortController.abort();
  }
});

modeFastBtn.addEventListener("click", () => {
  state.enableThinking = false;
  localStorage.setItem(STORAGE_THINK_KEY, "0");
  updateModeButtons();
});

modeThinkBtn.addEventListener("click", () => {
  state.enableThinking = true;
  localStorage.setItem(STORAGE_THINK_KEY, "1");
  updateModeButtons();
});

newChatBtn.addEventListener("click", () => {
  createNewChat(true);
  closeMobileSidebar();
});

clearChatBtn.addEventListener("click", () => {
  const chat = getActiveChat();
  if (!chat) return;
  chat.messages = [];
  chat.title = "New Chat";
  saveChats();
  renderSidebar();
  renderMessages();
});

refreshHealthBtn.addEventListener("click", () => checkHealth());
openSettingsBtn.addEventListener("click", openSettings);
closeSettingsBtn.addEventListener("click", closeSettings);
settingsModal.addEventListener("click", (e) => {
  if (e.target === settingsModal) closeSettings();
});

testEndpointBtn.addEventListener("click", async () => {
  const candidate = endpointInput.value.trim().replace(/\/+$/, "");
  testResult.className = "test-result";
  testResult.textContent = "Testing connection...";
  const res = await fetch(
    `/api/health?endpoint=${encodeURIComponent(candidate)}`
  ).then((r) => r.json());

  if (res.online) {
    testResult.className = "test-result ok";
    testResult.textContent = `Connected! Warm ping: ${res.latencyMs}ms`;
  } else {
    testResult.className = "test-result err";
    testResult.textContent = `Failed: ${res.error || "Endpoint unreachable"}`;
  }
});

saveSettingsBtn.addEventListener("click", () => {
  const next = endpointInput.value.trim().replace(/\/+$/, "");
  if (next) {
    state.endpoint = next;
    localStorage.setItem(STORAGE_ENDPOINT_KEY, next);
    checkHealth(next);
  }
  closeSettings();
});

menuBtn.addEventListener("click", () => {
  sidebar.classList.toggle("open");
  sidebarBackdrop.classList.toggle("open");
});

sidebarBackdrop.addEventListener("click", closeMobileSidebar);

// Bootstrap
async function init() {
  state.enableThinking = localStorage.getItem(STORAGE_THINK_KEY) === "1";
  updateModeButtons();

  loadChats();
  renderSidebar();
  renderMessages();

  try {
    const cfg = await fetch("/api/config").then((r) => r.json());
    const savedEndpoint = localStorage.getItem(STORAGE_ENDPOINT_KEY);
    state.endpoint = savedEndpoint || cfg.defaultEndpoint;
    if (cfg.modelName) {
      state.modelName = cfg.modelName;
      modelNameLabel.textContent = cfg.modelName.split("/").pop();
    }
    const health = await checkHealth(state.endpoint);
    if (!health.online && cfg.defaultEndpoint && state.endpoint !== cfg.defaultEndpoint) {
      state.endpoint = cfg.defaultEndpoint;
      localStorage.setItem(STORAGE_ENDPOINT_KEY, cfg.defaultEndpoint);
      await checkHealth(state.endpoint);
    }
  } catch {
    state.endpoint = localStorage.getItem(STORAGE_ENDPOINT_KEY) || "";
    checkHealth();
  }

  setInterval(() => checkHealth(), 30000);
}

init();
