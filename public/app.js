const STORAGE_CHATS_KEY = "supa_ai_chats_v1";
const STORAGE_ENDPOINT_KEY = "supa_ai_endpoint_v1";
const STORAGE_THINK_KEY = "supa_ai_think_mode_v1";

const STARTERS = [
  "Explain how 4-bit NF4 quantization works on a 15GB GPU",
  "Write a clean Node.js SSE streaming server with zero dependencies",
  "Bangla te ekta choto sci-fi story likho Dhaka 2099 niye",
  "Compare REST, GraphQL, and tRPC for a small TypeScript team",
];

const state = {
  chats: [],
  activeChatId: null,
  endpoint: "",
  modelName: "Qwen3-8B",
  enableThinking: false,
  isGenerating: false,
  abortController: null,
};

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
const modelNameLabel = document.getElementById("modelNameLabel");
const modeFastBtn = document.getElementById("modeFastBtn");
const modeThinkBtn = document.getElementById("modeThinkBtn");
const messagesViewport = document.getElementById("messagesViewport");
const messagesContainer = document.getElementById("messagesContainer");
const chatForm = document.getElementById("chatForm");
const promptInput = document.getElementById("promptInput");
const sendBtn = document.getElementById("sendBtn");
const stopBtn = document.getElementById("stopBtn");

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
    return { ...msg, thinking: msg.thinking || extracted, content: reply };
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
    codeBlocks.push({ lang: lang || "text", code: code.replace(/\n$/, "") });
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
    return `
      <div class="code-block">
        <div class="code-header">
          <span>${escapeHtml(block.lang)}</span>
          <button type="button" class="copy-code-btn" data-copy-code="${idx}">Copy</button>
        </div>
        <pre><code>${escapeHtml(block.code)}</code></pre>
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
  const chat = { id: uid(), title: "New chat", messages: [], createdAt: Date.now() };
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
    del.title = "Delete";
    del.textContent = "×";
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
      <h1>Supa AI</h1>
      <p>Local interface for Qwen3-8B running on Google Colab. Text-only model — no live web browsing.</p>
      <div class="starter-list"></div>
    `;
    const list = welcome.querySelector(".starter-list");
    for (const prompt of STARTERS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "starter-row";
      btn.innerHTML = `<span>${escapeHtml(prompt)}</span><span class="starter-arrow">→</span>`;
      btn.onclick = () => {
        promptInput.value = prompt;
        autoResizeTextarea();
        sendMessage();
      };
      list.appendChild(btn);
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

  const body = document.createElement("div");
  body.className = "message-body" + (msg.error ? " error" : "");

  if (msg.role === "user") {
    body.textContent = msg.content;
    row.appendChild(body);
    return row;
  }

  if (msg.thinking) {
    const details = document.createElement("details");
    details.className = "think-box";
    if (msg.isThinking || msg.truncatedThinking) details.open = true;
    const summary = document.createElement("summary");
    summary.textContent = msg.isThinking
      ? "Reasoning"
      : msg.truncatedThinking
        ? "Reasoning (stopped at token limit)"
        : "Reasoning";
    const content = document.createElement("div");
    content.className = "think-content";
    content.textContent = msg.thinking;
    details.append(summary, content);
    body.appendChild(details);
  }

  if (msg.content) {
    const mdWrap = document.createElement("div");
    mdWrap.className = "md-body";
    const { html, codeBlocks } = renderMarkdown(msg.content);
    mdWrap.innerHTML = html + (msg.streaming ? '<span class="stream-cursor"></span>' : "");

    mdWrap.querySelectorAll(".copy-code-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.getAttribute("data-copy-code"));
        await navigator.clipboard.writeText(codeBlocks[idx]?.code || "");
        btn.textContent = "Copied";
        setTimeout(() => { btn.textContent = "Copy"; }, 1200);
      });
    });
    body.appendChild(mdWrap);
  } else if (msg.truncatedThinking) {
    const note = document.createElement("div");
    note.className = "md-body";
    note.innerHTML = "<p><em>Reached token limit during reasoning. Switch to Direct mode for immediate answers.</em></p>";
    body.appendChild(note);
  }

  // Clear generation status footer (always shows whether still streaming or completely done)
  if (!msg.error) {
    const footer = document.createElement("div");
    footer.className = "msg-footer";

    const status = document.createElement("span");
    status.className = "state-pill";

    if (msg.loading || msg.streaming) {
      status.innerHTML = `<span class="state-dot active"></span><span>${msg.loading ? "Generating..." : "Streaming..."}</span>`;
    } else {
      const parts = ["Done"];
      if (msg.tokensPerSec) parts.push(`${msg.tokensPerSec} tok/s`);
      if (msg.ttftMs) parts.push(`${(msg.ttftMs / 1000).toFixed(2)}s TTFT`);
      if (msg.durationMs) parts.push(`${(msg.durationMs / 1000).toFixed(1)}s`);
      status.innerHTML = `<span class="state-dot"></span><span>${parts.join(" · ")}</span>`;
    }

    footer.appendChild(status);

    if (!msg.loading && !msg.streaming) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "copy-msg-btn";
      copyBtn.textContent = "Copy";
      copyBtn.onclick = async () => {
        await navigator.clipboard.writeText(msg.content || msg.thinking || "");
        copyBtn.textContent = "Copied";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 1200);
      };
      footer.appendChild(copyBtn);
    }

    body.appendChild(footer);
  }

  row.appendChild(body);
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
    chat.title = text.slice(0, 36) + (text.length > 36 ? "…" : "");
    renderSidebar();
  }

  // Capture prior conversation turns before appending the new message
  const history = chat.messages
    .filter((m) => !m.error && !m.loading && m.content)
    .map((m) => ({ role: m.role, content: m.content }));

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

  // Keep reference to the single active assistant node for 60fps incremental updates
  let activeRow = messagesContainer.lastElementChild;
  let rafScheduled = false;
  const scheduleStreamPaint = () => {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      const nextRow = buildMessageElement(pendingMsg);
      if (activeRow && activeRow.parentNode === messagesContainer) {
        messagesContainer.replaceChild(nextRow, activeRow);
      } else {
        messagesContainer.appendChild(nextRow);
      }
      activeRow = nextRow;
      scrollToBottom();
    });
  };

  setGenerating(true);
  state.abortController = new AbortController();

  try {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: state.abortController.signal,
      body: JSON.stringify({
        message: text,
        history,
        endpoint: state.endpoint,
        enableThinking: state.enableThinking,
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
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
        if (payload.error) throw new Error(payload.error);

        pendingMsg.loading = false;
        pendingMsg.content = payload.reply || "";
        pendingMsg.thinking = payload.thinking || "";
        pendingMsg.isThinking = Boolean(payload.isThinking);
        pendingMsg.truncatedThinking = Boolean(payload.truncatedThinking);
        pendingMsg.ttftMs = payload.ttftMs || pendingMsg.ttftMs;
        pendingMsg.durationMs = payload.durationMs || pendingMsg.durationMs;
        pendingMsg.tokensPerSec = payload.tokensPerSec || pendingMsg.tokensPerSec;
        pendingMsg.streaming = !payload.done;
        scheduleStreamPaint();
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
        pendingMsg.content = "Stopped.";
      }
    } else {
      pendingMsg.error = true;
      pendingMsg.content = `Connection error: ${err.message}`;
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
  statusText.textContent = "Connecting";
  latencyBadge.textContent = "";

  try {
    const res = await fetch(`/api/health?endpoint=${encodeURIComponent(endpointToCheck)}`);
    const data = await res.json();
    if (data.online) {
      statusDot.className = "status-dot online";
      statusText.textContent = "Colab connected";
      latencyBadge.textContent = `${data.latencyMs}ms`;
      return data;
    } else {
      statusDot.className = "status-dot offline";
      statusText.textContent = "Offline";
      latencyBadge.textContent = "";
      return data;
    }
  } catch {
    statusDot.className = "status-dot offline";
    statusText.textContent = "Offline";
    latencyBadge.textContent = "";
    return { online: false };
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
  if (state.abortController) state.abortController.abort();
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
  chat.title = "New chat";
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
  testResult.textContent = "Testing...";
  const res = await fetch(`/api/health?endpoint=${encodeURIComponent(candidate)}`).then((r) => r.json());
  if (res.online) {
    testResult.className = "test-result ok";
    testResult.textContent = `Connected (${res.latencyMs}ms)`;
  } else {
    testResult.className = "test-result err";
    testResult.textContent = `Unreachable: ${res.error || "failed"}`;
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
      modelNameLabel.textContent = "Qwen3-8B";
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
