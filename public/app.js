// supa.ai — upgraded UI logic with Full Access mode, workspace clarity, chat sidebar & rich UX

const $ = (id) => document.getElementById(id);

const MODE_META = {
  "read-only": { label: "Read only", desc: "Inspect & read only. Edits and shell commands ask first." },
  "auto": { label: "Auto edit", desc: "Auto-approves safe edits; asks before dangerous commands." },
  "full": { label: "Full access", desc: "Unrestricted: shell, file edits, delete & git run without asking." },
};

const state = {
  projects: [],
  activeProject: "",
  endpoint: localStorage.getItem("supa_endpoint") || "",
  model: localStorage.getItem("supa_model") || "",
  imageEndpoint: localStorage.getItem("supa_image_endpoint") || "",
  permissionMode: localStorage.getItem("supa_permission_mode") || "auto",
  userName: localStorage.getItem("supa_username") || "",
  chats: (() => { const c = safeParse(localStorage.getItem("supa_chats_v3"), []); return Array.isArray(c) ? c : []; })(),
  activeChatId: null,
  agentOn: localStorage.getItem("supa_agent_on") !== "false",
};

// Per-chat streaming controllers & message queues so multiple chats run & queue independently
const activeStreams = new Map(); // chatId -> AbortController
const messageQueues = new Map(); // chatId -> string[]

function isChatGenerating(chatId) {
  return Boolean(chatId && activeStreams.has(chatId));
}

function getQueue(chatId) {
  if (!chatId) return [];
  if (!messageQueues.has(chatId)) messageQueues.set(chatId, []);
  return messageQueues.get(chatId);
}

function enqueueMessage(chatId, text) {
  const q = getQueue(chatId);
  q.push(text);
  renderQueue();
  toast(`Queued message (#${q.length})`, "ok");
}

function renderQueue() {
  const panel = $("queuePanel");
  if (!panel) return;
  const chatId = state.activeChatId;
  const q = chatId ? getQueue(chatId) : [];
  if (!q.length) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");
  $("queueTitle").textContent = `QUEUED (${q.length})`;
  const runBtn = $("queueRunBtn");
  if (runBtn) runBtn.classList.toggle("hidden", isChatGenerating(chatId));

  const list = $("queueList");
  list.innerHTML = "";
  q.forEach((msg, idx) => {
    const row = document.createElement("div");
    row.className = "queue-item";
    row.innerHTML = `
      <span class="queue-num">#${idx + 1}</span>
      <span class="queue-text" title="${esc(msg)}">${esc(msg)}</span>
      <div class="queue-item-actions">
        <button class="queue-btn edit" title="Move back to input to edit">edit</button>
        <button class="queue-btn del" title="Remove from queue">×</button>
      </div>
    `;
    row.querySelector(".edit").onclick = () => {
      const [removed] = q.splice(idx, 1);
      const inp = $("promptInput2");
      inp.value = removed;
      inp.focus();
      inp.dispatchEvent(new Event("input"));
      renderQueue();
    };
    row.querySelector(".del").onclick = () => {
      q.splice(idx, 1);
      renderQueue();
    };
    list.appendChild(row);
  });
}

function safeParse(raw, fallback) {
  try { return JSON.parse(raw || "null") ?? fallback; } catch { return fallback; }
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return res.json();
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function shortPath(p) {
  if (!p) return "no project";
  const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts.length <= 2 ? p : `.../${parts.slice(-2).join("/")}`;
}

function formatDuration(sec) {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

// Live 1s ticker so running tools update elapsed time & ETA smoothly
setInterval(() => {
  if (activeStreams.size === 0 || !state.activeChatId) return;
  const chat = state.chats.find((c) => c.id === state.activeChatId);
  if (!chat) return;
  const hasRunningTool = chat.messages.some((m) => m.tools?.some((t) => t.running));
  if (hasRunningTool) renderMessages();
}, 1000);
function folderName(p) {
  if (!p) return "No project";
  const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

function toast(msg, kind = "") {
  const host = $("toastHost");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast" + (kind ? " " + kind : "");
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity 0.2s"; setTimeout(() => el.remove(), 220); }, 2600);
}

// ---------- Permission mode sync ----------
async function setPermissionMode(mode, persistServer = true) {
  if (!MODE_META[mode]) mode = "auto";
  state.permissionMode = mode;
  localStorage.setItem("supa_permission_mode", mode);

  // Top badge
  const badge = $("accessBadge");
  badge.className = `access-badge ${mode}`;
  $("accessBadgeText").textContent = MODE_META[mode].label;

  // Both composer dropdowns & settings dropdown
  ["modeSelect", "modeSelect2"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.value = mode;
    el.className = `mode-select ${mode}`;
  });
  const setSel = $("modeSettingsSelect");
  if (setSel) setSel.value = mode;
  const chatMode = $("chatModeLabel");
  if (chatMode) chatMode.textContent = MODE_META[mode].label;

  if (persistServer) {
    await api("/api/settings", { method: "POST", body: { permissionMode: mode } }).catch(() => {});
    toast(
      mode === "full"
        ? "Full access enabled — commands & edits run without asking"
        : `Access mode: ${MODE_META[mode].label}`,
      mode === "full" ? "warn" : "ok"
    );
  }
}

function syncAgentToggles() {
  ["agentToggle", "agentToggle2"].forEach((id) => {
    const el = $(id);
    if (el) el.classList.toggle("active", state.agentOn);
  });
  localStorage.setItem("supa_agent_on", String(state.agentOn));
}

function syncModelLabels() {
  const short = (state.model || "qwen3.6-35b").split("/").pop().split(":")[0];
  ["modelLabel", "modelLabel2"].forEach((id) => {
    const el = $(id);
    if (el) { el.textContent = short; el.title = state.model || short; }
  });
}

function setGeneratingUI(active) {
  const stopBtn2 = $("stopBtn2");
  if (stopBtn2) stopBtn2.classList.toggle("hidden", !active);

  const sendBtn2 = $("sendBtn2");
  if (sendBtn2) {
    sendBtn2.classList.toggle("queue-mode", active);
    sendBtn2.title = active ? "Queue message (Enter)" : "Send (Enter)";
  }
  const input2 = $("promptInput2");
  if (input2) {
    input2.placeholder = active
      ? "Type to queue next message... (Enter to queue)"
      : "Follow up or describe the next task...";
  }
  renderQueue();
}

// ---------- Projects / workspace clarity ----------
function renderProjects() {
  const rail = $("projectList");
  rail.innerHTML = "";
  state.projects.slice(0, 8).forEach((p) => {
    const b = document.createElement("button");
    b.className = "rail-proj" + (p.path === state.activeProject ? " active" : "");
    b.textContent = (p.name || "?").slice(0, 1).toUpperCase();
    b.title = p.path;
    b.onclick = () => activateProject(p.path);
    rail.appendChild(b);
  });

  const activePath = state.activeProject;
  const activeName = folderName(activePath);

  // Sidebar workspace card
  $("wsName").textContent = activePath ? activeName : "No project";
  $("wsPath").textContent = activePath || "Click + folder to pick a directory";
  $("workspaceCard").title = activePath || "";

  // Topbar pill
  $("projectChip").textContent = activePath ? activeName : "no project";
  $("projectPathMini").textContent = activePath ? shortPath(activePath) : "";
  $("projectChipBtn").title = activePath ? `Active folder: ${activePath}` : "Pick a project folder";

  // Empty state & chat context bar
  $("heroFolder").textContent = activePath || "no project selected";
  $("chatFolderPath").textContent = activePath || "no project";
  $("chatFolderPath").title = activePath || "";

  // Sidebar project list
  const items = $("projectItems");
  items.innerHTML = "";
  state.projects.forEach((p) => {
    const row = document.createElement("div");
    row.className = "proj-row" + (p.path === activePath ? " active" : "");
    row.title = p.path;
    row.innerHTML = `
      <span class="proj-row-name">${esc(p.name)}</span>
      <button class="proj-del" title="Remove from list">×</button>
    `;
    row.querySelector(".proj-row-name").onclick = () => activateProject(p.path);
    row.querySelector(".proj-del").onclick = async (e) => {
      e.stopPropagation();
      await api(`/api/projects/${encodeURIComponent(p.path)}`, { method: "DELETE" }).catch(() => {});
      await loadMeta();
    };
    items.appendChild(row);
  });
}

async function activateProject(p, silent = false) {
  state.activeProject = p;
  await api("/api/projects/activate", { method: "POST", body: { path: p } }).catch(() => {});
  renderProjects();
  renderChatList();
  if (!silent) toast(`Switched folder: ${folderName(p)}`, "ok");
}

async function pickAndAddProject() {
  let p = null;
  if (window.supaAI && window.supaAI.pickFolder) {
    p = await window.supaAI.pickFolder();
  } else {
    p = prompt("Project folder path:", state.activeProject || "C:\\");
  }
  if (p) {
    const r = await api("/api/projects", { method: "POST", body: { path: p } });
    if (r.error) { toast(r.error, "warn"); return; }
    await loadMeta();
    toast(`Opened folder: ${folderName(p)}`, "ok");
  }
}

// ---------- Chats sidebar ----------
function saveChats() {
  try { localStorage.setItem("supa_chats_v3", JSON.stringify(state.chats.slice(0, 50))); } catch { /* ignore */ }
}

const ICON_FOLDER = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;
const ICON_CHAT = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;

function syncChatContextBanner() {
  const chat = state.chats.find((c) => c.id === state.activeChatId);
  const proj = chat ? (chat.projectPath || "") : (state.activeProject || "");
  const label = proj || "Normal conversation (no folder)";
  if ($("heroFolder")) $("heroFolder").textContent = label;
  if ($("chatFolderPath")) {
    $("chatFolderPath").textContent = label;
    $("chatFolderPath").title = label;
  }
}

function renderChatList() {
  const box = $("chatList");
  box.innerHTML = "";
  if (!state.chats.length) {
    box.innerHTML = `<div class="chat-empty">No chats yet — click + normal or + folder</div>`;
    return;
  }

  // Group chats by folder path (empty string = Normal conversation)
  const folderGroups = new Map(); // path -> chat[]
  const normalChats = [];
  for (const c of state.chats) {
    const p = (c.projectPath || "").trim();
    if (p) {
      if (!folderGroups.has(p)) folderGroups.set(p, []);
      folderGroups.get(p).push(c);
    } else {
      normalChats.push(c);
    }
  }

  // Sort folder groups so the active project appears first
  const sortedFolders = Array.from(folderGroups.entries()).sort((a, b) => {
    if (a[0] === state.activeProject) return -1;
    if (b[0] === state.activeProject) return 1;
    return 0;
  });

  const appendGroup = (title, tooltip, kind, items) => {
    const head = document.createElement("div");
    head.className = `chat-group-head ${kind}`;
    head.title = tooltip;
    head.innerHTML = `
      ${kind === "folder" ? ICON_FOLDER : ICON_CHAT}
      <span class="chat-group-name">${esc(title)}</span>
      <span class="chat-group-count">${items.length}</span>
    `;
    box.appendChild(head);

    for (const c of items) {
      const running = isChatGenerating(c.id);
      const count = Array.isArray(c.messages) ? Math.ceil(c.messages.length / 2) : 0;
      const row = document.createElement("div");
      row.className = `chat-item ${kind}` + (c.id === state.activeChatId ? " active" : "");
      row.title = kind === "folder" ? `${c.title || "New chat"} — ${c.projectPath}` : `${c.title || "New chat"} (Normal conversation)`;
      row.innerHTML = `
        <span class="chat-item-icon">${running ? `<span class="spinner"></span>` : (kind === "folder" ? ICON_FOLDER : ICON_CHAT)}</span>
        <span class="chat-item-title">${esc(c.title || "New chat")}</span>
        ${count > 0 ? `<span class="chat-item-meta">${count}</span>` : ""}
        <button class="chat-item-del" title="Delete chat">×</button>
      `;
      row.onclick = () => selectChat(c.id);
      row.querySelector(".chat-item-del").onclick = (e) => {
        e.stopPropagation();
        deleteChat(c.id);
      };
      box.appendChild(row);
    }
  };

  for (const [pathKey, items] of sortedFolders) {
    appendGroup(folderName(pathKey), `Folder: ${pathKey}`, "folder", items);
  }
  if (normalChats.length) {
    appendGroup("Normal chats", "General conversations (no folder)", "normal", normalChats);
  }
}

function selectChat(chatId) {
  const chat = state.chats.find((c) => c.id === chatId);
  if (!chat) return;
  state.activeChatId = chat.id;
  if (chat.projectPath && chat.projectPath !== state.activeProject) {
    activateProject(chat.projectPath, true);
  }
  setGeneratingUI(isChatGenerating(chat.id));
  renderChatList();
  syncChatContextBanner();
  if (chat.messages && chat.messages.length > 0) {
    showChat();
    $("promptInput2").focus();
  } else {
    showEmptyState();
    $("promptInput").focus();
  }
}

function deleteChat(chatId) {
  const ctrl = activeStreams.get(chatId);
  if (ctrl) { ctrl.abort(); activeStreams.delete(chatId); }
  messageQueues.delete(chatId);
  state.chats = state.chats.filter((x) => x.id !== chatId);
  if (state.activeChatId === chatId) {
    if (state.chats.length > 0) {
      selectChat(state.chats[0].id);
    } else {
      state.activeChatId = null;
      setGeneratingUI(false);
      syncChatContextBanner();
      showEmptyState();
    }
  }
  saveChats();
  renderChatList();
}

function newChat(isNormal = false) {
  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const projPath = isNormal ? "" : (state.activeProject || "");
  const label = projPath ? `${folderName(projPath)} chat` : "Normal chat";
  const chat = { id, title: label, projectPath: projPath, messages: [], createdAt: Date.now() };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  saveChats();
  setGeneratingUI(false);
  renderChatList();
  syncChatContextBanner();
  showEmptyState();
  $("promptInput").focus();
  toast(projPath ? `New chat in ${folderName(projPath)}` : "New normal conversation", "ok");
}

function showEmptyState() {
  $("chatView").classList.add("hidden");
  $("emptyState").classList.remove("hidden");
}

function showChat() {
  $("emptyState").classList.add("hidden");
  $("chatView").classList.remove("hidden");
  renderMessages(true);
}

// ---------- Rich Markdown rendering ----------
function md(text) {
  const blocks = [];
  let safe = String(text || "").replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = blocks.length;
    const label = esc(lang || "code");
    const rawCode = esc(code.replace(/\n$/, ""));
    blocks.push(
      `<div class="code-wrap"><div class="code-head"><span>${label}</span><button class="code-copy" data-copy-idx="${idx}">copy</button></div><pre><code>${rawCode}</code></pre></div>`
    );
    return `@@CODEBLOCK_${idx}@@`;
  });

  safe = esc(safe);
  safe = safe.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  safe = safe.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  safe = safe.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1">');
  safe = safe.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  safe = safe.replace(/@@CODEBLOCK_(\d+)@@/g, (_, i) => blocks[Number(i)] || "");
  return safe;
}

function renderMessages(forceScroll = false) {
  const box = $("messages");
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  box.innerHTML = "";
  const chat = state.chats.find((c) => c.id === state.activeChatId);
  if (!chat) return;

  const chatGenerating = isChatGenerating(chat.id);
  for (const m of chat.messages) {
    const div = document.createElement("div");
    div.className = `msg ${m.role}`;
    const isLastPending = chatGenerating && m.role === "assistant" && !m.content && m === chat.messages[chat.messages.length - 1];
    const bodyHtml = m.content
      ? md(m.content)
      : (isLastPending ? `<span class="msg-thinking"><span class="spinner"></span>${m.tools?.length ? "running tools..." : "thinking..."}</span>` : "");

    div.innerHTML = `
      <div class="msg-head">
        <span class="msg-role ${m.role}">${m.role === "user" ? "you" : "supa"}</span>
        ${m.content ? `<button class="copy-msg-btn" title="Copy message">copy</button>` : ""}
      </div>
      <div class="msg-body">${bodyHtml}</div>
    `;

    const copyBtn = div.querySelector(".copy-msg-btn");
    if (copyBtn) {
      copyBtn.onclick = () => {
        navigator.clipboard.writeText(m.content).then(() => toast("Copied", "ok")).catch(() => {});
      };
    }

    div.querySelectorAll(".code-copy").forEach((btn) => {
      btn.onclick = () => {
        const pre = btn.closest(".code-wrap")?.querySelector("code");
        if (pre) navigator.clipboard.writeText(pre.textContent || "").then(() => { btn.textContent = "copied"; setTimeout(() => { btn.textContent = "copy"; }, 1200); });
      };
    });

    if (m.tools?.length) {
      const trace = document.createElement("div");
      trace.className = "tool-trace";
      for (const t of m.tools) {
        const item = document.createElement("div");
        item.className = "tool-item";
        const statusIcon = t.running ? `<span class="spinner"></span>` : `<span class="tick">${t.ok ? "✓" : "✗"}</span>`;
        let rightLabel = `${t.durationMs}ms`;
        let progHtml = "";
        if (t.running) {
          const elapsedSec = Math.max(0, Math.floor((Date.now() - (t.startedAt || Date.now())) / 1000));
          const pct = typeof t.percent === "number" ? t.percent : null;
          let etaText = "";
          if (pct !== null && pct >= 15 && pct < 100 && elapsedSec >= 2) {
            const etaSec = Math.max(1, Math.round((elapsedSec / pct) * (100 - pct)));
            etaText = `~${formatDuration(etaSec)} left`;
          }
          const stageText = (pct !== null && pct <= 5 && elapsedSec >= 8)
            ? "Loading / downloading image model (first run takes ~2 min)..."
            : (t.stage || "Running...");
          rightLabel = pct !== null ? `${pct}% • ${formatDuration(elapsedSec)}` : `${formatDuration(elapsedSec)}`;
          const barWidth = pct !== null ? Math.max(3, Math.min(100, pct)) : 12;
          progHtml = `
            <div class="tool-prog-wrap">
              <div class="tool-prog-bar"><div class="tool-prog-fill" style="width:${barWidth}%"></div></div>
              <div class="tool-prog-meta">
                <span>${esc(stageText)}</span>
                <span>${pct !== null ? `<span class="tool-prog-pct">${pct}%</span>` : ""}${etaText ? ` • ${etaText}` : ""} (${formatDuration(elapsedSec)})</span>
              </div>
            </div>
          `;
        }
        item.innerHTML = `
          <div class="tool-row ${t.ok || t.running ? "" : "err"}">
            ${statusIcon}
            <span class="tool-name">${esc(t.name)}</span>
            <span class="tool-dur">${rightLabel}</span>
          </div>
          ${progHtml}
          ${t.output ? `<div class="tool-out">${esc(String(t.output).slice(0, 2000))}</div>` : ""}
        `;
        if (t.output) {
          item.querySelector(".tool-row").onclick = () => item.classList.toggle("open");
        }
        trace.appendChild(item);
      }
      div.appendChild(trace);
    }

    box.appendChild(div);
  }

  if (forceScroll || nearBottom) box.scrollTop = box.scrollHeight;
}

// ---------- Health & meta ----------
async function loadMeta() {
  try {
    const [proj, profile, cfg] = await Promise.all([
      api("/api/projects"), api("/api/profile"), api("/api/config"),
    ]);
    state.projects = proj.projects || [];
    state.activeProject = proj.active || cfg.workingDirectory || "";
    if (cfg.defaultEndpoint && (!state.endpoint || state.endpoint === "http://localhost:11434")) {
      state.endpoint = cfg.defaultEndpoint;
      localStorage.setItem("supa_endpoint", state.endpoint);
    }
    if (cfg.defaultImageEndpoint) {
      state.imageEndpoint = cfg.defaultImageEndpoint;
      localStorage.setItem("supa_image_endpoint", state.imageEndpoint);
    }
    if (!state.model) state.model = cfg.ollamaModel || "qwen3.6-35b";
    if (!localStorage.getItem("supa_permission_mode") && cfg.permissionMode) {
      state.permissionMode = cfg.permissionMode;
    }
    if (profile.userName) {
      state.userName = profile.userName;
      $("avatar").textContent = profile.userName.slice(0, 1).toUpperCase();
    }
    syncModelLabels();
    syncAgentToggles();
    setPermissionMode(state.permissionMode, false);
    renderProjects();
    renderChatList();
    checkHealth();
  } catch (e) { console.error(e); }
}

async function checkHealth() {
  try {
    $("statusText").textContent = "checking...";
    const r = await api(`/api/health?endpoint=${encodeURIComponent(state.endpoint)}`);
    $("statusDot").className = "status-dot " + (r.online ? "on" : "off");
    $("statusText").textContent = r.online ? `${r.latencyMs}ms` : "offline";
    $("statusPill").title = r.online ? `Connected: ${r.endpoint} (${r.latencyMs}ms)` : `Offline: ${r.error || r.endpoint}`;
  } catch {
    $("statusDot").className = "status-dot off";
    $("statusText").textContent = "offline";
  }
}

// ---------- Send / Stream (supports parallel chats + per-chat message queue) ----------
async function send(text, explicitChatId = null) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return;

  let chatId = explicitChatId || state.activeChatId;
  if (!chatId || !state.chats.find((c) => c.id === chatId)) {
    const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const chatObj = { id, title: trimmed.slice(0, 40), projectPath: state.activeProject || "", messages: [], createdAt: Date.now() };
    state.chats.unshift(chatObj);
    state.activeChatId = id;
    chatId = id;
  }

  // If this chat is already generating, queue the message instead of blocking/aborting
  if (isChatGenerating(chatId)) {
    enqueueMessage(chatId, trimmed);
    return;
  }

  const chat = state.chats.find((c) => c.id === chatId);
  if (!chat) return;

  chat.messages.push({ role: "user", content: trimmed });
  if (chat.messages.length === 1) chat.title = trimmed.slice(0, 40);
  saveChats();

  const abortController = new AbortController();
  activeStreams.set(chatId, abortController);
  if (state.activeChatId === chatId) setGeneratingUI(true);
  renderChatList();
  if (state.activeChatId === chatId) showChat();

  const assistantMsg = { role: "assistant", content: "", tools: [] };
  chat.messages.push(assistantMsg);
  if (state.activeChatId === chatId) renderMessages(true);

  const rerenderIfActive = () => {
    if (state.activeChatId === chatId) renderMessages();
  };

  let wasAborted = false;
  try {
    const res = await fetch("/api/coding/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: trimmed,
        history: chat.messages.slice(0, -2).map((m) => ({ role: m.role, content: m.content })),
        endpoint: state.endpoint,
        imageEndpoint: state.imageEndpoint,
        enableTools: state.agentOn,
        enableThinking: false,
        permissionMode: state.permissionMode,
      }),
      signal: abortController.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => `HTTP ${res.status}`);
      assistantMsg.content = `*error (${res.status}): ${errText}*`;
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        try {
          const ev = JSON.parse(line.slice(6));
          if (ev.type === "delta") { assistantMsg.content = ev.reply; rerenderIfActive(); }
          else if (ev.type === "tool_start") {
            assistantMsg.tools.push({ id: ev.id, name: ev.name, ok: true, running: true, durationMs: 0, output: "", percent: null, stage: "Starting...", startedAt: Date.now() });
            rerenderIfActive();
          }
          else if (ev.type === "tool_progress") {
            const t = assistantMsg.tools.find((x) => (ev.id && x.id === ev.id) || (x.name === ev.name && x.running));
            if (t) {
              if (typeof ev.percent === "number") t.percent = ev.percent;
              if (typeof ev.stage === "string") t.stage = ev.stage;
              rerenderIfActive();
            }
          }
          else if (ev.type === "tool_end") {
            const t = assistantMsg.tools.find((x) => (ev.id && x.id === ev.id) || (x.name === ev.name && x.running));
            if (t) { t.ok = ev.ok; t.running = false; t.durationMs = ev.durationMs; t.output = ev.output || ""; t.percent = 100; }
            rerenderIfActive();
          }
          else if (ev.type === "permission_request") {
            if (state.activeChatId !== chatId) selectChat(chatId);
            showPermissionPrompt(ev);
          }
          else if (ev.type === "error") {
            assistantMsg.content = (assistantMsg.content ? assistantMsg.content + "\n\n" : "") + `*error: ${ev.error || "unknown error"}*`;
            rerenderIfActive();
          }
          else if (ev.type === "done") { if (ev.reply) assistantMsg.content = ev.reply; }
        } catch { /* skip malformed line */ }
      }
    }
    if (!assistantMsg.content && assistantMsg.tools.length === 0) {
      assistantMsg.content = "*no response from model*";
    }
  } catch (e) {
    if (e.name === "AbortError") {
      wasAborted = true;
      if (!assistantMsg.content) assistantMsg.content = "*stopped*";
    } else {
      assistantMsg.content += `\n\n*error: ${e.message}*`;
    }
  } finally {
    activeStreams.delete(chatId);
    if (state.activeChatId === chatId) setGeneratingUI(false);
    saveChats();
    renderChatList();
    rerenderIfActive();
    renderQueue();

    // Auto-dequeue next message if finished normally (not manually aborted)
    if (!wasAborted && state.chats.some((c) => c.id === chatId)) {
      const q = getQueue(chatId);
      if (q.length > 0) {
        const nextMsg = q.shift();
        renderQueue();
        if (nextMsg) setTimeout(() => send(nextMsg, chatId), 50);
      }
    }
  }
}

// ---------- Inline permission prompt ----------
function showPermissionPrompt(ev) {
  const box = $("messages");
  const div = document.createElement("div");
  div.className = "msg";
  div.id = "perm-" + ev.id;
  const argsStr = JSON.stringify(ev.args);
  const argsPreview = argsStr.slice(0, 220);
  div.innerHTML = `
    <div class="msg-head"><span class="msg-role">permission required</span></div>
    <div class="perm-card">
      <div class="perm-title">⚠ <span class="tool-name">${esc(ev.toolName)}</span> wants to run</div>
      <div class="perm-reason">${esc(ev.reason)} <span class="perm-risk">[${esc(ev.risk)}]</span></div>
      <code class="perm-args">${esc(argsPreview)}${argsStr.length > 220 ? "…" : ""}</code>
      <div class="perm-actions">
        <button class="solid-btn" data-approve="true">allow</button>
        <button class="ghost-btn" data-approve="false">deny</button>
        <button class="ghost-btn" data-full="true" title="Switch to Full Access mode">allow all (full access)</button>
      </div>
    </div>`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  div.querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", async () => {
      if (b.dataset.full === "true") {
        await setPermissionMode("full", true);
        await fetch("/api/permission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: ev.id, approved: true }),
        });
      } else {
        await fetch("/api/permission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: ev.id, approved: b.dataset.approve === "true" }),
        });
      }
      div.remove();
    });
  });
}

// ---------- Event wiring ----------
function setupComposer(inputId, btnId) {
  const input = $(inputId), btn = $(btnId);
  const grow = () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 180) + "px"; };
  input.addEventListener("input", grow);
  const submit = () => {
    const v = input.value;
    if (!v.trim()) return;
    input.value = "";
    grow();
    send(v);
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  });
  btn.addEventListener("click", submit);
}

$("stopBtn2").addEventListener("click", () => {
  if (isChatGenerating(state.activeChatId)) {
    activeStreams.get(state.activeChatId)?.abort();
  }
});
$("queueClearBtn").addEventListener("click", () => {
  if (!state.activeChatId) return;
  messageQueues.set(state.activeChatId, []);
  renderQueue();
  toast("Queue cleared", "ok");
});
$("queueRunBtn").addEventListener("click", () => {
  if (!state.activeChatId || isChatGenerating(state.activeChatId)) return;
  const q = getQueue(state.activeChatId);
  const nextMsg = q.shift();
  renderQueue();
  if (nextMsg) send(nextMsg, state.activeChatId);
});

function openSettings() {
  $("endpointInput").value = state.endpoint || "";
  $("modelInput").value = state.model || "";
  $("imageEndpointInput").value = state.imageEndpoint || "";
  $("modeSettingsSelect").value = state.permissionMode || "auto";
  $("userNameInput").value = state.userName || "";
  $("testResult").className = "test-result hidden";
  $("settingsModal").classList.remove("hidden");
}

$("newSessionBtn").addEventListener("click", () => newChat(false));
$("newChatSideBtn").addEventListener("click", () => newChat(false));
$("newNormalChatBtn").addEventListener("click", () => newChat(true));
$("toggleSidebarBtn").addEventListener("click", () => {
  $("sidebar").classList.toggle("collapsed");
  $("toggleSidebarBtn").classList.toggle("active", !$("sidebar").classList.contains("collapsed"));
});
$("toggleSidebarBtn").classList.add("active");

$("addProjectBtn").addEventListener("click", pickAndAddProject);
$("addProjectBtn2").addEventListener("click", pickAndAddProject);
$("projectChipBtn").addEventListener("click", pickAndAddProject);
$("statusPill").addEventListener("click", checkHealth);

$("contextBtn").addEventListener("click", openSettings);
$("userBar").addEventListener("click", openSettings);
$("closeSettings").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
$("settingsModal").addEventListener("click", (e) => {
  if (e.target === $("settingsModal")) $("settingsModal").classList.add("hidden");
});

// Permission mode controls (top badge + both composers)
$("accessBadge").addEventListener("click", () => {
  const order = ["read-only", "auto", "full"];
  const next = order[(order.indexOf(state.permissionMode) + 1) % order.length];
  setPermissionMode(next, true);
});
["modeSelect", "modeSelect2"].forEach((id) => {
  $(id).addEventListener("change", (e) => setPermissionMode(e.target.value, true));
});

// Agent toggles (both composers synced)
["agentToggle", "agentToggle2"].forEach((id) => {
  $(id).addEventListener("click", () => {
    state.agentOn = !state.agentOn;
    syncAgentToggles();
    toast(state.agentOn ? "Agent tools ON (37 tools)" : "Agent tools OFF (fast chat)", "ok");
  });
});

document.querySelectorAll(".quick-chip").forEach((chip) => {
  chip.addEventListener("click", () => send(chip.dataset.q));
});

$("saveSettings").addEventListener("click", async () => {
  state.endpoint = $("endpointInput").value.trim() || state.endpoint;
  state.model = $("modelInput").value.trim() || state.model;
  state.imageEndpoint = $("imageEndpointInput").value.trim();
  state.userName = $("userNameInput").value.trim();
  const nextMode = $("modeSettingsSelect").value || state.permissionMode;

  localStorage.setItem("supa_endpoint", state.endpoint);
  localStorage.setItem("supa_model", state.model);
  localStorage.setItem("supa_image_endpoint", state.imageEndpoint);
  localStorage.setItem("supa_username", state.userName);

  if (state.userName) $("avatar").textContent = state.userName.slice(0, 1).toUpperCase();
  syncModelLabels();
  await setPermissionMode(nextMode, false);

  await api("/api/settings", {
    method: "POST",
    body: {
      endpoint: state.endpoint,
      model: state.model,
      imageEndpoint: state.imageEndpoint,
      userName: state.userName,
      permissionMode: nextMode,
    },
  }).catch(() => {});

  $("settingsModal").classList.add("hidden");
  toast("Settings saved", "ok");
  checkHealth();
});

$("testBtn").addEventListener("click", async () => {
  const el = $("testResult");
  el.className = "test-result";
  el.textContent = "Testing...";
  const r = await api(`/api/health?endpoint=${encodeURIComponent($("endpointInput").value || state.endpoint)}`);
  el.className = `test-result ${r.online ? "ok" : "err"}`;
  el.textContent = r.online ? `Online — ${r.latencyMs}ms (${r.endpoint})` : `Offline — ${r.error || "unreachable"}`;
});

// Keyboard shortcuts
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!$("settingsModal").classList.contains("hidden")) $("settingsModal").classList.add("hidden");
    else if (isChatGenerating(state.activeChatId)) activeStreams.get(state.activeChatId)?.abort();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
    e.preventDefault();
    $("sidebar").classList.toggle("collapsed");
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
    e.preventDefault();
    newChat();
  }
});

setupComposer("promptInput", "sendBtn");
setupComposer("promptInput2", "sendBtn2");
loadMeta();
