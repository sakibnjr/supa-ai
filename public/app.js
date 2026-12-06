const STORAGE_CHATS_KEY = "supa_ai_chats_v1";
const STORAGE_ENDPOINT_KEY = "supa_ai_endpoint_v1";
const STORAGE_IMAGE_ENDPOINT_KEY = "supa_ai_image_endpoint_v1";
const STORAGE_CU_KEY = "supa_ai_compute_units_v1";
const STORAGE_THINK_KEY = "supa_ai_think_mode_v1";
const STORAGE_TOOLS_KEY = "supa_ai_tools_mode_v1";
const STORAGE_SYSTEM_KEY = "supa_ai_system_prompt_v1";

const TASK_CATEGORIES = [
  {
    id: "image",
    label: "Create image",
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>`,
    suggestions: [
      "Generate a cinematic cyberpunk street in Dhaka at night in the rain, neon reflections, ultra detailed",
      "Create a minimalist studio product photo of a matte black mechanical keyboard on dark oak desk",
      "Draw a cozy futuristic rooftop garden overlooking a glowing skyline at sunset",
    ],
  },
  {
    id: "search",
    label: "Search web",
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
    suggestions: [
      "Search the web for the latest Node.js LTS release and key features",
      "Look up today's top AI & open-source model news and summarize in 4 bullets",
      "Find the current TypeScript version and its most useful recent features",
    ],
  },
  {
    id: "audit",
    label: "Security audit",
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
    suggestions: [
      "Audit the security headers of https://juice-shop.herokuapp.com/ and grade them A-F",
      "Check DNS, SPF/DMARC, and TLS certificate expiry for github.com",
      "Run static security code analysis on my workspace files and suggest fixes",
    ],
  },
  {
    id: "code",
    label: "Write & run code",
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
    suggestions: [
      "Use run_code to compute the first 20 Fibonacci numbers and save them to fib.txt",
      "Write and test a JavaScript function that benchmarks sorting 50,000 random numbers",
      "Use run_code to calculate compound interest on $10,000 at 8% over 10 years",
    ],
  },
  {
    id: "url",
    label: "Read webpage",
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
    suggestions: [
      "Fetch https://example.com and summarize its contents",
      "Fetch https://nodejs.org/en and list the main highlights",
      "Fetch a webpage URL and extract the key takeaways",
    ],
  },
  {
    id: "files",
    label: "Workspace",
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
    suggestions: [
      "List all files currently in my agent workspace and summarize them",
      "Create a clean project roadmap in agent_workspace/roadmap.md",
      "Read calc.txt from my workspace and double the value inside it",
    ],
  },
  {
    id: "memory",
    label: "Memory",
    icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2a7 7 0 0 0-7 7c0 2.6 1.4 4.8 3.5 6v2.5a1.5 1.5 0 0 0 1.5 1.5h4a1.5 1.5 0 0 0 1.5-1.5V15c2.1-1.2 3.5-3.4 3.5-6a7 7 0 0 0-7-7z"/><path d="M9 22h6"/></svg>`,
    suggestions: [
      "Recall everything you remember about me from persistent memory",
      "Remember that my name is Sakib and I build web & AI projects",
      "Check what time it is right now and plan my next 3 hours",
    ],
  },
];

const state = {
  chats: [],
  activeChatId: null,
  activeTaskId: null,
  endpoint: "",
  imageEndpoint: "",
  computeUnits: 0,
  systemPrompt: "",
  userName: "",
  enableThinking: false,
  enableTools: true,
  attachments: [],
  isGenerating: false,
  abortController: null,
};

const mainArea = document.getElementById("mainArea");
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const menuBtn = document.getElementById("menuBtn");
const chatList = document.getElementById("chatList");
const newChatBtn = document.getElementById("newChatBtn");
const clearChatBtn = document.getElementById("clearChatBtn");
const exportChatBtn = document.getElementById("exportChatBtn");
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const latencyBadge = document.getElementById("latencyBadge");
const gpuStatsLine = document.getElementById("gpuStatsLine");
const agentSubLabel = document.getElementById("agentSubLabel");
const toolsToggleBtn = document.getElementById("toolsToggleBtn");
const reasonToggleBtn = document.getElementById("reasonToggleBtn");
const greetingTitle = document.getElementById("greetingTitle");
const taskPills = document.getElementById("taskPills");
const taskSuggestions = document.getElementById("taskSuggestions");
const messagesViewport = document.getElementById("messagesViewport");
const messagesContainer = document.getElementById("messagesContainer");
const chatForm = document.getElementById("chatForm");
const promptInput = document.getElementById("promptInput");
const sendBtn = document.getElementById("sendBtn");
const stopBtn = document.getElementById("stopBtn");
const attachBtn = document.getElementById("attachBtn");
const fileInput = document.getElementById("fileInput");
const attachmentBar = document.getElementById("attachmentBar");

const settingsModal = document.getElementById("settingsModal");
const openSettingsBtn = document.getElementById("openSettingsBtn");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");
const endpointInput = document.getElementById("endpointInput");
const imageEndpointInput = document.getElementById("imageEndpointInput");
const computeUnitsInput = document.getElementById("computeUnitsInput");
const systemPromptInput = document.getElementById("systemPromptInput");
const testEndpointBtn = document.getElementById("testEndpointBtn");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const testResult = document.getElementById("testResult");

const inspectorModal = document.getElementById("inspectorModal");
const openInspectorBtn = document.getElementById("openInspectorBtn");
const closeInspectorBtn = document.getElementById("closeInspectorBtn");
const inspectorCount = document.getElementById("inspectorCount");
const tasksList = document.getElementById("tasksList");
const memoryList = document.getElementById("memoryList");
const workspaceList = document.getElementById("workspaceList");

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

function updateGreeting() {
  const hour = new Date().getHours();
  const timeGreeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  greetingTitle.textContent = state.userName
    ? `${timeGreeting}, ${state.userName}`
    : `${timeGreeting}. What can I help with?`;
}

function renderTaskDock() {
  taskPills.innerHTML = "";
  for (const cat of TASK_CATEGORIES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "task-pill" + (state.activeTaskId === cat.id ? " active" : "");
    btn.innerHTML = `${cat.icon}<span>${escapeHtml(cat.label)}</span>`;
    btn.onclick = () => {
      state.activeTaskId = state.activeTaskId === cat.id ? null : cat.id;
      renderTaskDock();
    };
    taskPills.appendChild(btn);
  }

  const activeCat = TASK_CATEGORIES.find((c) => c.id === state.activeTaskId);
  if (!activeCat) {
    taskSuggestions.classList.add("hidden");
    taskSuggestions.innerHTML = "";
    return;
  }

  taskSuggestions.classList.remove("hidden");
  taskSuggestions.innerHTML = "";
  for (const prompt of activeCat.suggestions) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "suggestion-row";
    row.innerHTML = `<span>${escapeHtml(prompt)}</span><span class="suggestion-arrow">→</span>`;
    row.onclick = () => {
      state.activeTaskId = null;
      promptInput.value = prompt;
      autoResizeTextarea();
      sendMessage();
    };
    taskSuggestions.appendChild(row);
  }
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
  src = src.replace(
    /!\[([^\]]*)\]\((\/api\/images\/[a-zA-Z0-9._-]+\.(?:png|webp))\)/g,
    (_, alt, url) =>
      `<div class="gen-image-card"><a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${alt}" loading="eager" decoding="async" /></a><div class="gen-image-bar"><span>Generated Image</span><span class="gen-image-actions"><a class="gen-image-dl" href="${url}" download>WebP</a><button type="button" class="gen-image-dl" data-hd-url="${url}">HD PNG (2×)</button></span></div></div>`
  );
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
  state.activeTaskId = null;
  saveChats();
  if (render) {
    renderSidebar();
    renderMessages();
    renderTaskDock();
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

function renderAttachments() {
  if (state.attachments.length === 0) {
    attachmentBar.classList.add("hidden");
    attachmentBar.innerHTML = "";
    return;
  }
  attachmentBar.classList.remove("hidden");
  attachmentBar.innerHTML = "";
  state.attachments.forEach((att, idx) => {
    const chip = document.createElement("div");
    chip.className = "attachment-chip";
    chip.innerHTML = `<span>${escapeHtml(att.name)}</span>`;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "attachment-remove";
    rm.textContent = "×";
    rm.onclick = () => {
      state.attachments.splice(idx, 1);
      renderAttachments();
    };
    chip.appendChild(rm);
    attachmentBar.appendChild(chip);
  });
}

function renderMessages() {
  const chat = getActiveChat();
  const isEmpty = !chat || chat.messages.length === 0;
  mainArea.classList.toggle("is-empty", isEmpty);
  messagesContainer.innerHTML = "";

  if (isEmpty) {
    updateGreeting();
    renderTaskDock();
    return;
  }

  for (const rawMsg of chat.messages) {
    const msg = rawMsg.role === "assistant" ? sanitizeThinkTags(rawMsg) : rawMsg;
    messagesContainer.appendChild(buildMessageElement(msg));
  }

  scrollToBottom();
}

function formatArgPreview(args) {
  if (!args || typeof args !== "object") return "";
  const vals = Object.values(args).filter((v) => v !== undefined && v !== "");
  if (vals.length === 0) return "";
  const str = String(vals[0]).replace(/\s+/g, " ");
  return str.length > 52 ? str.slice(0, 52) + "…" : str;
}

function buildMessageElement(msg) {
  const row = document.createElement("div");
  row.className = `message-row ${msg.role}`;

  const body = document.createElement("div");
  body.className = "message-body" + (msg.error ? " error" : "");

  if (msg.role === "user") {
    body.textContent = msg.displayContent || msg.content;
    row.appendChild(body);
    return row;
  }

  if (Array.isArray(msg.tools) && msg.tools.length > 0) {
    const trace = document.createElement("div");
    trace.className = "tool-trace";

    for (const tool of msg.tools) {
      // While generate_image is running, render the ChatGPT-style % progress card instead of a duplicate "running..." card
      if (tool.name === "generate_image" && tool.running) {
        const pct = typeof tool.percent === "number" ? tool.percent : 5;
        const stage = tool.stage || "Creating image...";
        const pCard = document.createElement("div");
        pCard.className = "img-progress-card";
        pCard.innerHTML = `
          <div class="img-progress-canvas">
            <div class="img-progress-pct">${pct}%</div>
            <div class="img-progress-track"><div class="img-progress-fill" style="width:${pct}%"></div></div>
            <div class="img-progress-stage">${escapeHtml(stage)}</div>
          </div>
        `;
        trace.appendChild(pCard);
        continue;
      }

      const card = document.createElement("details");
      card.className = "tool-card";
      const summary = document.createElement("summary");

      const left = document.createElement("span");
      left.className = "tool-card-left";

      const dot = document.createElement("span");
      dot.className =
        "tool-dot" + (tool.running ? " running" : tool.ok === false ? " err" : "");

      const nameEl = document.createElement("span");
      nameEl.className = "tool-name";
      nameEl.textContent = tool.name;

      const argEl = document.createElement("span");
      argEl.className = "tool-arg-preview";
      const preview = formatArgPreview(tool.args);
      argEl.textContent = preview ? `(${preview})` : "()";

      left.append(dot, nameEl, argEl);

      const dur = document.createElement("span");
      dur.className = "tool-duration";
      dur.textContent = tool.running
        ? "running..."
        : tool.durationMs != null
          ? `${tool.durationMs}ms`
          : "";

      summary.append(left, dur);
      card.appendChild(summary);

      const detail = document.createElement("div");
      detail.className = "tool-detail";
      const argsJson = JSON.stringify(tool.args || {}, null, 2);
      detail.textContent = tool.running
        ? `Input:\n${argsJson}\n\nExecuting...`
        : `Input:\n${argsJson}\n\nOutput:\n${tool.output || "(empty)"}`;
      card.appendChild(detail);

      trace.appendChild(card);
    }

    body.appendChild(trace);
  }

  if (msg.thinking) {
    const details = document.createElement("details");
    details.className = "think-box";
    if (msg.isThinking || msg.truncatedThinking) details.open = true;
    const summary = document.createElement("summary");
    summary.textContent = "Reasoning";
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
    mdWrap.querySelectorAll("[data-hd-url]").forEach((btn) => {
      btn.addEventListener("click", () => downloadHdPng(btn.getAttribute("data-hd-url"), btn));
    });
    body.appendChild(mdWrap);
  }

  // Fallback: if generate_image succeeded and the LLM omitted the markdown link, render the image cleanly
  if (Array.isArray(msg.tools)) {
    for (const tool of msg.tools) {
      if (tool.name === "generate_image" && tool.ok && typeof tool.output === "string") {
        const m = tool.output.match(/(\/api\/images\/[a-zA-Z0-9._-]+\.(?:png|webp))/);
        if (m && !(msg.content || "").includes(m[1])) {
          const card = document.createElement("div");
          card.className = "gen-image-card";
          card.innerHTML = `<a href="${m[1]}" target="_blank" rel="noopener"><img src="${m[1]}" alt="Generated image" loading="eager" decoding="async" /></a><div class="gen-image-bar"><span>Generated Image</span><span class="gen-image-actions"><a class="gen-image-dl" href="${m[1]}" download>WebP</a><button type="button" class="gen-image-dl" data-hd-url="${m[1]}">HD PNG (2×)</button></span></div>`;
          card.querySelector("[data-hd-url]")?.addEventListener("click", (e) => {
            downloadHdPng(m[1], e.currentTarget);
          });
          body.appendChild(card);
        }
      }
    }
  }

  const hasRunningTool = Array.isArray(msg.tools) && msg.tools.some((t) => t.running);

  if (!msg.error && !hasRunningTool) {
    const footer = document.createElement("div");
    footer.className = "msg-footer";

    const status = document.createElement("span");
    status.className = "state-pill";

    if (msg.loading || msg.streaming) {
      const label = msg.loading ? "Thinking..." : "Streaming...";
      status.innerHTML = `<span class="state-dot active"></span><span>${escapeHtml(label)}</span>`;
    } else {
      const parts = ["Done"];
      if (msg.toolCount > 0) parts.push(`${msg.toolCount} tool${msg.toolCount > 1 ? "s" : ""}`);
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

async function downloadHdPng(url, btn) {
  if (!url) return;
  const origLabel = btn.textContent;
  btn.textContent = "Exporting...";
  btn.disabled = true;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth * scale;
    canvas.height = img.naturalHeight * scale;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = dlUrl;
    const baseName = url.split("/").pop().replace(/\.(webp|png)$/i, "");
    a.download = `${baseName}_${canvas.width}x${canvas.height}_hd.png`;
    a.click();
    URL.revokeObjectURL(dlUrl);
    btn.textContent = "Saved HD";
    setTimeout(() => { btn.textContent = origLabel; }, 1400);
  } catch {
    btn.textContent = origLabel;
  } finally {
    btn.disabled = false;
  }
}

function scrollToBottom() {
  messagesViewport.scrollTop = messagesViewport.scrollHeight;
}

function autoResizeTextarea() {
  promptInput.style.height = "auto";
  promptInput.style.height = Math.min(promptInput.scrollHeight, 200) + "px";
}

function setGenerating(active) {
  state.isGenerating = active;
  sendBtn.classList.toggle("hidden", active);
  stopBtn.classList.toggle("hidden", !active);
  promptInput.disabled = active;
}

function updateModeButtons() {
  toolsToggleBtn.classList.toggle("active", state.enableTools);
  reasonToggleBtn.classList.toggle("active", state.enableThinking);
  agentSubLabel.textContent = state.enableTools ? "Agent · 16 tools" : "Chat · Tools off";
}

async function sendMessage() {
  if (state.isGenerating) return;
  const rawText = promptInput.value.trim();
  if (!rawText && state.attachments.length === 0) return;

  let fullMessage = rawText;
  let displayContent = rawText;
  if (state.attachments.length > 0) {
    const fileNames = state.attachments.map((a) => `[Attached: ${a.name}]`).join(" ");
    displayContent = rawText ? `${fileNames}\n${rawText}` : fileNames;
    const fileBlocks = state.attachments
      .map((a) => `--- File: ${a.name} ---\n${a.content}\n--- End File ---`)
      .join("\n\n");
    fullMessage = rawText ? `${rawText}\n\n${fileBlocks}` : fileBlocks;
    state.attachments = [];
    renderAttachments();
  }

  const chat = getActiveChat();
  if (chat.messages.length === 0) {
    chat.title = (rawText || displayContent).slice(0, 36) + ((rawText || displayContent).length > 36 ? "…" : "");
    renderSidebar();
  }

  const history = chat.messages
    .filter((m) => !m.error && !m.loading && m.content)
    .map((m) => ({ role: m.role, content: m.content }));

  chat.messages.push({ role: "user", content: fullMessage, displayContent });
  const pendingMsg = {
    role: "assistant",
    content: "",
    thinking: "",
    tools: [],
    loading: true,
    streaming: true,
  };
  chat.messages.push(pendingMsg);
  saveChats();

  promptInput.value = "";
  autoResizeTextarea();
  renderMessages();

  let activeRow = messagesContainer.lastElementChild;
  let rafId = null;
  const scheduleStreamPaint = () => {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (!activeRow || activeRow.parentNode !== messagesContainer) return;
      const nextRow = buildMessageElement(pendingMsg);
      messagesContainer.replaceChild(nextRow, activeRow);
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
        message: fullMessage,
        history,
        endpoint: state.endpoint,
        imageEndpoint: state.imageEndpoint,
        enableThinking: state.enableThinking,
        enableTools: state.enableTools,
        systemPrompt: state.systemPrompt,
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
        const ev = JSON.parse(line.slice(5).trim());

        if (ev.type === "error") {
          throw new Error(ev.error || "Agent error");
        } else if (ev.type === "tool_start") {
          pendingMsg.tools.push({
            id: ev.id,
            name: ev.name,
            args: ev.args,
            running: true,
            percent: ev.name === "generate_image" ? 5 : undefined,
            stage: ev.name === "generate_image" ? "Starting image generation..." : undefined,
          });
          scheduleStreamPaint();
        } else if (ev.type === "tool_progress") {
          const t = pendingMsg.tools.find((x) => x.id === ev.id);
          if (t) {
            t.percent = ev.percent;
            t.stage = ev.stage;
          }
          scheduleStreamPaint();
        } else if (ev.type === "tool_end") {
          const t = pendingMsg.tools.find((x) => x.id === ev.id);
          if (t) {
            t.running = false;
            t.ok = ev.ok;
            t.output = ev.output;
            t.durationMs = ev.durationMs;
          }
          scheduleStreamPaint();
        } else if (ev.type === "delta") {
          pendingMsg.loading = false;
          pendingMsg.content = ev.reply || "";
          pendingMsg.thinking = ev.thinking || "";
          pendingMsg.isThinking = Boolean(ev.isThinking);
          pendingMsg.ttftMs = ev.ttftMs || pendingMsg.ttftMs;
          pendingMsg.durationMs = ev.durationMs || pendingMsg.durationMs;
          scheduleStreamPaint();
        } else if (ev.type === "done") {
          pendingMsg.loading = false;
          pendingMsg.streaming = false;
          pendingMsg.isThinking = false;
          pendingMsg.content = ev.reply || pendingMsg.content;
          pendingMsg.thinking = ev.thinking || pendingMsg.thinking;
          pendingMsg.truncatedThinking = Boolean(ev.truncatedThinking);
          pendingMsg.ttftMs = ev.ttftMs || pendingMsg.ttftMs;
          pendingMsg.durationMs = ev.durationMs || pendingMsg.durationMs;
          pendingMsg.tokensPerSec = ev.tokensPerSec || pendingMsg.tokensPerSec;
          pendingMsg.toolCount = ev.toolCount || pendingMsg.tools.length;
        }
      }
    }

    pendingMsg.loading = false;
    pendingMsg.streaming = false;
    pendingMsg.isThinking = false;
    refreshInspectorCounts();
  } catch (err) {
    pendingMsg.loading = false;
    pendingMsg.streaming = false;
    pendingMsg.isThinking = false;
    if (err.name === "AbortError") {
      if (!pendingMsg.content && !pendingMsg.thinking) pendingMsg.content = "Stopped.";
    } else {
      pendingMsg.error = true;
      pendingMsg.content = `Connection error: ${err.message}`;
    }
  } finally {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    state.abortController = null;
    setGenerating(false);
    saveChats();
    renderMessages();
    promptInput.focus();
  }
}

async function refreshColabStats() {
  try {
    const res = await fetch(`/api/colab-stats?cu=${encodeURIComponent(state.computeUnits)}`);
    const s = await res.json();
    if (!s.online) {
      gpuStatsLine.textContent = state.computeUnits > 0
        ? `CU: ${state.computeUnits} · GPU offline`
        : "Free T4 · 0 CU · offline";
      return;
    }
    const shortGpu = String(s.gpu_name || "GPU").replace(/Tesla |NVIDIA /gi, "");
    const vramUsed = ((s.vram_used_mb || 0) / 1024).toFixed(1);
    const vramTot = ((s.vram_total_mb || 0) / 1024).toFixed(0);
    const cuLabel = s.compute_units_configured > 0
      ? `${s.estimated_cu_remaining} CU left`
      : "0 CU (Free)";
    gpuStatsLine.textContent = `${shortGpu} · ${cuLabel} · ${vramUsed}/${vramTot}GB`;
  } catch {
    gpuStatsLine.textContent = "GPU stats unavailable";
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
      return data;
    }
  } catch {
    statusDot.className = "status-dot offline";
    statusText.textContent = "Offline";
    return { online: false };
  }
}

async function refreshInspectorCounts() {
  try {
    const [taskRes, memRes, wsRes] = await Promise.all([
      fetch("/api/tasks").then((r) => r.json()),
      fetch("/api/memory").then((r) => r.json()),
      fetch("/api/workspace").then((r) => r.json()),
    ]);
    const tasks = taskRes.tasks || [];
    const memories = memRes.memories || [];
    const files = wsRes.files || [];
    inspectorCount.textContent = String(tasks.length + memories.length + files.length);

    const nameMem = memories.find((m) => /name/i.test(m.key));
    if (nameMem && nameMem.value) {
      state.userName = nameMem.value.split(/\s+/)[0];
      updateGreeting();
    }
    return { tasks, memories, files };
  } catch {
    return { tasks: [], memories: [], files: [] };
  }
}

async function openInspector() {
  inspectorModal.classList.remove("hidden");
  const { tasks, memories, files } = await refreshInspectorCounts();

  tasksList.innerHTML = "";
  if (tasks.length === 0) {
    tasksList.innerHTML = `<div class="inspector-empty">No tasks yet. Ask the agent to add a task.</div>`;
  } else {
    for (const t of tasks) {
      const row = document.createElement("div");
      row.className = "inspector-row";
      row.innerHTML = `<div class="inspector-row-main"><div class="inspector-key">${t.done ? "[x] " : "[ ] "}${escapeHtml(t.title)}</div></div>`;
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn-ghost";
      toggleBtn.textContent = t.done ? "Undo" : "Done";
      toggleBtn.onclick = async () => {
        await fetch(`/api/tasks/${encodeURIComponent(t.id)}/toggle`, { method: "POST" });
        openInspector();
      };
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-ghost";
      delBtn.textContent = "Delete";
      delBtn.onclick = async () => {
        await fetch(`/api/tasks/${encodeURIComponent(t.id)}`, { method: "DELETE" });
        openInspector();
      };
      row.append(toggleBtn, delBtn);
      tasksList.appendChild(row);
    }
  }

  memoryList.innerHTML = "";
  if (memories.length === 0) {
    memoryList.innerHTML = `<div class="inspector-empty">No saved memories yet. Ask the agent to remember something.</div>`;
  } else {
    for (const m of memories) {
      const row = document.createElement("div");
      row.className = "inspector-row";
      row.innerHTML = `<div class="inspector-row-main"><div class="inspector-key">${escapeHtml(m.key)}</div><div class="inspector-val">${escapeHtml(m.value)}</div></div>`;
      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn-ghost";
      del.textContent = "Delete";
      del.onclick = async () => {
        await fetch(`/api/memory/${encodeURIComponent(m.key)}`, { method: "DELETE" });
        openInspector();
      };
      row.appendChild(del);
      memoryList.appendChild(row);
    }
  }

  workspaceList.innerHTML = "";
  if (files.length === 0) {
    workspaceList.innerHTML = `<div class="inspector-empty">No files created yet in agent_workspace/.</div>`;
  } else {
    for (const f of files) {
      const row = document.createElement("div");
      row.className = "inspector-row";
      row.innerHTML = `<div class="inspector-row-main"><div class="inspector-key">${escapeHtml(f.name)}</div><div class="inspector-val">${f.size} bytes</div></div>`;
      workspaceList.appendChild(row);
    }
  }
}

function exportActiveChat() {
  const chat = getActiveChat();
  if (!chat || chat.messages.length === 0) return;
  const md = chat.messages
    .map((m) => `### ${m.role === "user" ? "User" : "Supa AI"}\n\n${m.displayContent || m.content}\n`)
    .join("\n---\n\n");
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${chat.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "chat"}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function openSettings() {
  endpointInput.value = state.endpoint;
  imageEndpointInput.value = state.imageEndpoint;
  computeUnitsInput.value = String(state.computeUnits || 0);
  systemPromptInput.value = state.systemPrompt;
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

// Listeners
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

attachBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  const text = await file.text();
  state.attachments.push({ name: file.name, content: text.slice(0, 24000) });
  fileInput.value = "";
  renderAttachments();
  promptInput.focus();
});

toolsToggleBtn.addEventListener("click", () => {
  state.enableTools = !state.enableTools;
  localStorage.setItem(STORAGE_TOOLS_KEY, state.enableTools ? "1" : "0");
  updateModeButtons();
});

reasonToggleBtn.addEventListener("click", () => {
  state.enableThinking = !state.enableThinking;
  localStorage.setItem(STORAGE_THINK_KEY, state.enableThinking ? "1" : "0");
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
  state.activeTaskId = null;
  saveChats();
  renderSidebar();
  renderMessages();
});

exportChatBtn.addEventListener("click", exportActiveChat);
openSettingsBtn.addEventListener("click", openSettings);
closeSettingsBtn.addEventListener("click", closeSettings);
settingsModal.addEventListener("click", (e) => {
  if (e.target === settingsModal) closeSettings();
});

openInspectorBtn.addEventListener("click", () => {
  openInspector();
  closeMobileSidebar();
});
closeInspectorBtn.addEventListener("click", () => inspectorModal.classList.add("hidden"));
inspectorModal.addEventListener("click", (e) => {
  if (e.target === inspectorModal) inspectorModal.classList.add("hidden");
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
  const nextImg = imageEndpointInput.value.trim().replace(/\/+$/, "");
  state.imageEndpoint = nextImg;
  localStorage.setItem(STORAGE_IMAGE_ENDPOINT_KEY, nextImg);
  const nextCu = Math.max(0, Number(computeUnitsInput.value) || 0);
  state.computeUnits = nextCu;
  localStorage.setItem(STORAGE_CU_KEY, String(nextCu));
  refreshColabStats();
  state.systemPrompt = systemPromptInput.value.trim();
  localStorage.setItem(STORAGE_SYSTEM_KEY, state.systemPrompt);
  closeSettings();
});

menuBtn.addEventListener("click", () => {
  sidebar.classList.toggle("open");
  sidebarBackdrop.classList.toggle("open");
});
sidebarBackdrop.addEventListener("click", closeMobileSidebar);

async function init() {
  state.enableThinking = localStorage.getItem(STORAGE_THINK_KEY) === "1";
  const savedTools = localStorage.getItem(STORAGE_TOOLS_KEY);
  state.enableTools = savedTools === null ? true : savedTools === "1";
  state.systemPrompt = localStorage.getItem(STORAGE_SYSTEM_KEY) || "";
  state.computeUnits = Number(localStorage.getItem(STORAGE_CU_KEY) || 0);
  updateModeButtons();

  loadChats();
  renderSidebar();
  renderMessages();
  refreshInspectorCounts();

  try {
    const cfg = await fetch("/api/config").then((r) => r.json());
    const savedEndpoint = localStorage.getItem(STORAGE_ENDPOINT_KEY);
    state.endpoint = savedEndpoint || cfg.defaultEndpoint;
    const savedImg = localStorage.getItem(STORAGE_IMAGE_ENDPOINT_KEY);
    state.imageEndpoint = savedImg || cfg.defaultImageEndpoint || "";
    const health = await checkHealth(state.endpoint);
    if (!health.online && cfg.defaultEndpoint && state.endpoint !== cfg.defaultEndpoint) {
      state.endpoint = cfg.defaultEndpoint;
      localStorage.setItem(STORAGE_ENDPOINT_KEY, cfg.defaultEndpoint);
      if (cfg.defaultImageEndpoint) {
        state.imageEndpoint = cfg.defaultImageEndpoint;
        localStorage.setItem(STORAGE_IMAGE_ENDPOINT_KEY, cfg.defaultImageEndpoint);
      }
      await checkHealth(state.endpoint);
    }
  } catch {
    state.endpoint = localStorage.getItem(STORAGE_ENDPOINT_KEY) || "";
    state.imageEndpoint = localStorage.getItem(STORAGE_IMAGE_ENDPOINT_KEY) || "";
    checkHealth();
  }

  refreshColabStats();
  setInterval(() => {
    checkHealth();
    refreshColabStats();
  }, 30000);
}

init();
