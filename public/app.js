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

// Per-chat streaming controllers so multiple chats can run simultaneously
const activeStreams = new Map(); // chatId -> AbortController

function isChatGenerating(chatId) {
  return Boolean(chatId && activeStreams.has(chatId));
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

  // Sidebar segmented buttons
  document.querySelectorAll("#sidebarModeSeg .mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
  });
  const desc = $("modeDesc");
  desc.textContent = MODE_META[mode].desc;
  desc.classList.toggle("full", mode === "full");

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
  ["sendBtn", "sendBtn2"].forEach((id) => {
    const btn = $(id);
    if (!btn) return;
    btn.classList.toggle("stop", active);
    btn.title = active ? "Stop generation (Esc)" : "Send (Enter)";
    btn.innerHTML = active
      ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>`
      : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`;
  });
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

async function activateProject(p) {
  state.activeProject = p;
  await api("/api/projects/activate", { method: "POST", body: { path: p } }).catch(() => {});
  renderProjects();
  toast(`Switched folder: ${folderName(p)}`, "ok");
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

function renderChatList() {
  const box = $("chatList");
  box.innerHTML = "";
  if (!state.chats.length) {
    box.innerHTML = `<div class="chat-empty">No chats yet — click + new</div>`;
  } else {
    for (const c of state.chats) {
      const running = isChatGenerating(c.id);
      const count = Array.isArray(c.messages) ? Math.ceil(c.messages.length / 2) : 0;
      const row = document.createElement("div");
      row.className = "chat-item" + (c.id === state.activeChatId ? " active" : "");
      row.innerHTML = `
        ${running ? `<span class="spinner"></span>` : ""}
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
  }
  renderChatTabs();
}

function renderChatTabs() {
  const box = $("chatTabs");
  if (!box) return;
  box.innerHTML = "";
  for (const c of state.chats.slice(0, 12)) {
    const running = isChatGenerating(c.id);
    const tab = document.createElement("div");
    tab.className = "chat-tab" + (c.id === state.activeChatId ? " active" : "");
    tab.title = c.title || "New chat";
    tab.innerHTML = `
      ${running ? `<span class="spinner"></span>` : ""}
      <span class="chat-tab-title">${esc(c.title || "New chat")}</span>
      <button class="chat-tab-close" title="Close chat">×</button>
    `;
    tab.onclick = () => selectChat(c.id);
    tab.querySelector(".chat-tab-close").onclick = (e) => {
      e.stopPropagation();
      deleteChat(c.id);
    };
    box.appendChild(tab);
  }
}

function selectChat(chatId) {
  const chat = state.chats.find((c) => c.id === chatId);
  if (!chat) return;
  state.activeChatId = chat.id;
  setGeneratingUI(isChatGenerating(chat.id));
  renderChatList();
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
  state.chats = state.chats.filter((x) => x.id !== chatId);
  if (state.activeChatId === chatId) {
    if (state.chats.length > 0) {
      selectChat(state.chats[0].id);
    } else {
      state.activeChatId = null;
      setGeneratingUI(false);
      showEmptyState();
    }
  }
  saveChats();
  renderChatList();
}

function newChat() {
  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const num = state.chats.length + 1;
  const chat = { id, title: `New chat ${num}`, messages: [], createdAt: Date.now() };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  saveChats();
  setGeneratingUI(false);
  renderChatList();
  showEmptyState();
  $("promptInput").focus();
  toast(`Opened ${chat.title}`, "ok");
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
        item.innerHTML = `
          <div class="tool-row ${t.ok || t.running ? "" : "err"}">
            ${statusIcon}
            <span class="tool-name">${esc(t.name)}</span>
            <span class="tool-dur">${t.running ? "running..." : `${t.durationMs}ms`}</span>
          </div>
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
    if (!state.endpoint) state.endpoint = cfg.defaultEndpoint;
    if (!state.imageEndpoint && cfg.defaultImageEndpoint) state.imageEndpoint = cfg.defaultImageEndpoint;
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

// ---------- Send / Stream (supports multiple parallel chats) ----------
async function send(text) {
  if (isChatGenerating(state.activeChatId)) {
    const ctrl = activeStreams.get(state.activeChatId);
    if (ctrl) ctrl.abort();
    return;
  }
  if (!text.trim()) return;
  if (!state.activeChatId || !state.chats.find((c) => c.id === state.activeChatId)) {
    const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const chatObj = { id, title: text.slice(0, 40), messages: [], createdAt: Date.now() };
    state.chats.unshift(chatObj);
    state.activeChatId = id;
  }
  const chat = state.chats.find((c) => c.id === state.activeChatId);
  if (!chat) return;
  const chatId = chat.id;

  chat.messages.push({ role: "user", content: text });
  if (chat.messages.length === 1) chat.title = text.slice(0, 40);
  saveChats();

  const abortController = new AbortController();
  activeStreams.set(chatId, abortController);
  setGeneratingUI(true);
  renderChatList();
  showChat();

  const assistantMsg = { role: "assistant", content: "", tools: [] };
  chat.messages.push(assistantMsg);
  if (state.activeChatId === chatId) renderMessages(true);

  const rerenderIfActive = () => {
    if (state.activeChatId === chatId) renderMessages();
  };

  try {
    const res = await fetch("/api/coding/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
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
            assistantMsg.tools.push({ id: ev.id, name: ev.name, ok: true, running: true, durationMs: 0, output: "" });
            rerenderIfActive();
          }
          else if (ev.type === "tool_end") {
            const t = assistantMsg.tools.find((x) => (ev.id && x.id === ev.id) || (x.name === ev.name && x.running));
            if (t) { t.ok = ev.ok; t.running = false; t.durationMs = ev.durationMs; t.output = ev.output || ""; }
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
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (isChatGenerating(state.activeChatId)) return;
      const v = input.value; input.value = ""; grow(); send(v);
    }
  });
  btn.addEventListener("click", () => {
    if (isChatGenerating(state.activeChatId)) { send(""); return; }
    const v = input.value; input.value = ""; grow(); send(v);
  });
}

function openSettings() {
  $("endpointInput").value = state.endpoint || "";
  $("modelInput").value = state.model || "";
  $("imageEndpointInput").value = state.imageEndpoint || "";
  $("modeSettingsSelect").value = state.permissionMode || "auto";
  $("userNameInput").value = state.userName || "";
  $("testResult").className = "test-result hidden";
  $("settingsModal").classList.remove("hidden");
}

$("newSessionBtn").addEventListener("click", newChat);
$("newChatSideBtn").addEventListener("click", newChat);
$("tabNewBtn").addEventListener("click", newChat);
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

// Permission mode controls (sidebar + top badge + both composers)
document.querySelectorAll("#sidebarModeSeg .mode-btn").forEach((b) => {
  b.addEventListener("click", () => setPermissionMode(b.dataset.mode, true));
});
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
