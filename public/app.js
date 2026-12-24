// supa.ai — original UI logic

const $ = (id) => document.getElementById(id);

const state = {
  projects: [],
  activeProject: "",
  endpoint: localStorage.getItem("supa_endpoint") || "",
  model: localStorage.getItem("supa_model") || "",
  imageEndpoint: localStorage.getItem("supa_image_endpoint") || "",
  userName: localStorage.getItem("supa_username") || "",
  chats: JSON.parse(localStorage.getItem("supa_chats_v3") || "[]"),
  activeChatId: null,
  isGenerating: false,
  abortController: null,
  agentOn: true,
};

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

// ---------- Rail / projects ----------
const PROJECT_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function renderRail() {
  const rail = $("projectList");
  rail.innerHTML = "";
  state.projects.slice(0, 8).forEach((p, i) => {
    const b = document.createElement("button");
    b.className = "rail-proj" + (p.path === state.activeProject ? " active" : "");
    b.textContent = p.name.slice(0, 1).toUpperCase();
    b.title = p.path;
    b.onclick = () => activateProject(p.path);
    rail.appendChild(b);
  });
  const active = state.projects.find((p) => p.path === state.activeProject);
  $("projectChip").textContent = active ? active.name : "no project";
}

async function activateProject(p) {
  state.activeProject = p;
  await api("/api/projects/activate", { method: "POST", body: { path: p } }).catch(() => {});
  renderRail();
}

async function loadMeta() {
  try {
    const [proj, profile, cfg] = await Promise.all([
      api("/api/projects"), api("/api/profile"), api("/api/config"),
    ]);
    state.projects = proj.projects || [];
    state.activeProject = proj.active || "";
    if (!state.endpoint) state.endpoint = cfg.defaultEndpoint;
    if (!state.imageEndpoint && cfg.defaultImageEndpoint) state.imageEndpoint = cfg.defaultImageEndpoint;
    if (!state.model) state.model = cfg.ollamaModel || "qwen3.6-35b";
    $("modelLabel").textContent = state.model.split("/").pop().split(":")[0];
    if (profile.userName) {
      state.userName = profile.userName;
      $("avatar").textContent = profile.userName.slice(0, 1).toUpperCase();
    }
    renderRail();
    checkHealth();
  } catch (e) { console.error(e); }
}

async function checkHealth() {
  try {
    const r = await api(`/api/health?endpoint=${encodeURIComponent(state.endpoint)}`);
    $("statusDot").className = "status-dot " + (r.online ? "on" : "off");
    $("statusText").textContent = r.online ? `${r.latencyMs}ms` : "offline";
  } catch {
    $("statusDot").className = "status-dot off";
    $("statusText").textContent = "offline";
  }
}

// ---------- Chat ----------
function newChat() {
  const chat = { id: Date.now().toString(36), title: "new chat", messages: [] };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  saveChats();
  showChat();
}
function saveChats() {
  try { localStorage.setItem("supa_chats_v3", JSON.stringify(state.chats.slice(0, 50))); } catch { /* ignore quota errors */ }
}
function showChat() { $("emptyState").classList.add("hidden"); $("chatView").classList.remove("hidden"); renderMessages(); }

function md(text) {
  let html = esc(text);
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, l, code) => `<pre><code>${code}</code></pre>`);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1">');
  return html;
}

function renderMessages() {
  const box = $("messages");
  box.innerHTML = "";
  const chat = state.chats.find((c) => c.id === state.activeChatId);
  if (!chat) return;
  for (const m of chat.messages) {
    const div = document.createElement("div");
    div.className = "msg";
    const isLastPending = state.isGenerating && m.role === "assistant" && !m.content && m === chat.messages[chat.messages.length - 1];
    const bodyHtml = m.content ? md(m.content) : (isLastPending ? '<span style="color:var(--dim);font-style:italic">thinking...</span>' : "");
    div.innerHTML = `<div class="msg-role ${m.role}">${m.role === "user" ? "you" : "supa"}</div><div class="msg-body">${bodyHtml}</div>`;
    box.appendChild(div);
    if (m.tools?.length) {
      const trace = document.createElement("div");
      trace.className = "tool-trace";
      for (const t of m.tools) {
        const row = document.createElement("div");
        row.className = "tool-row" + (t.ok ? "" : " err");
        row.innerHTML = `<span class="tick">${t.ok ? "✓" : "✗"}</span><span class="tool-name">${esc(t.name)}</span><span>${t.durationMs}ms</span>`;
        trace.appendChild(row);
      }
      div.appendChild(trace);
    }
  }
  box.scrollTop = box.scrollHeight;
}

async function send(text) {
  if (!text.trim() || state.isGenerating) return;
  if (!state.activeChatId) newChat();
  const chat = state.chats.find((c) => c.id === state.activeChatId);
  chat.messages.push({ role: "user", content: text });
  chat.title = text.slice(0, 40);
  saveChats();
  showChat();

  state.isGenerating = true;
  state.abortController = new AbortController();
  const assistantMsg = { role: "assistant", content: "", tools: [] };
  chat.messages.push(assistantMsg);
  renderMessages();

  // auto-edit chip → permission mode (on = auto, off = read-only)
  const permissionMode = $("editsBtn").classList.contains("active") ? "auto" : "read-only";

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
        permissionMode,
      }),
      signal: state.abortController.signal,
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
          if (ev.type === "delta") { assistantMsg.content = ev.reply; renderMessages(); }
          else if (ev.type === "tool_start") { assistantMsg.tools.push({ name: ev.name, ok: true, durationMs: 0 }); renderMessages(); }
          else if (ev.type === "tool_end") {
            const t = assistantMsg.tools.find((x) => x.name === ev.name && x.durationMs === 0);
            if (t) { t.ok = ev.ok; t.durationMs = ev.durationMs; }
            renderMessages();
          }
          else if (ev.type === "permission_request") { showPermissionPrompt(ev); }
          else if (ev.type === "error") { assistantMsg.content = (assistantMsg.content ? assistantMsg.content + "\n\n" : "") + `*error: ${ev.error || "unknown error"}*`; renderMessages(); }
          else if (ev.type === "done") { if (ev.reply) assistantMsg.content = ev.reply; }
        } catch { /* skip */ }
      }
    }
    if (!assistantMsg.content && assistantMsg.tools.length === 0) {
      assistantMsg.content = "*no response from model*";
    }
  } catch (e) {
    if (e.name !== "AbortError") assistantMsg.content += `\n\n*error: ${e.message}*`;
  } finally {
    state.isGenerating = false;
    state.abortController = null;
    saveChats();
    renderMessages();
  }
}

// ---------- Inline permission prompt (agentic approval, Claude-style) ----------
function showPermissionPrompt(ev) {
  const box = $("messages");
  const div = document.createElement("div");
  div.className = "msg";
  div.id = "perm-" + ev.id;
  const argsPreview = JSON.stringify(ev.args).slice(0, 200);
  div.innerHTML = `
    <div class="msg-role">permission</div>
    <div class="perm-card">
      <div class="perm-title">⚠ <span class="tool-name">${esc(ev.toolName)}</span> wants to run</div>
      <div class="perm-reason">${esc(ev.reason)} <span class="perm-risk">[${esc(ev.risk)}]</span></div>
      <code class="perm-args">${esc(argsPreview)}${JSON.stringify(ev.args).length > 200 ? "…" : ""}</code>
      <div class="perm-actions">
        <button class="solid-btn" data-approve="true">allow</button>
        <button class="ghost-btn" data-approve="false">deny</button>
      </div>
    </div>`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  div.querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", async () => {
      await fetch("/api/permission", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ev.id, approved: b.dataset.approve === "true" }),
      });
      div.remove();
    });
  });
}

// ---------- Wiring ----------
function setupComposer(inputId, btnId) {
  const input = $(inputId), btn = $(btnId);
  const grow = () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 180) + "px"; };
  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const v = input.value; input.value = ""; grow(); send(v); }
  });
  btn.addEventListener("click", () => { const v = input.value; input.value = ""; grow(); send(v); });
}

$("newSessionBtn").addEventListener("click", () => { newChat(); $("promptInput2").focus(); });
$("addProjectBtn").addEventListener("click", async () => {
  // Native folder picker inside the desktop app; text prompt in browser
  let p = null;
  if (window.supaAI && window.supaAI.pickFolder) {
    p = await window.supaAI.pickFolder();
  } else {
    p = prompt("Project folder path:", state.activeProject || "C:\\");
  }
  if (p) { await api("/api/projects", { method: "POST", body: { path: p } }); await loadMeta(); }
});
function openSettings() {
  $("endpointInput").value = state.endpoint || "";
  $("modelInput").value = state.model || "";
  $("imageEndpointInput").value = state.imageEndpoint || "";
  $("userNameInput").value = state.userName || "";
  $("settingsModal").classList.remove("hidden");
}
$("contextBtn").addEventListener("click", openSettings);
$("userBar").addEventListener("click", openSettings);
$("closeSettings").addEventListener("click", () => $("settingsModal").classList.add("hidden"));

$("agentToggle").addEventListener("click", () => {
  state.agentOn = !state.agentOn;
  $("agentToggle").classList.toggle("active", state.agentOn);
});
$("editsBtn").addEventListener("click", () => $("editsBtn").classList.toggle("active"));
$("editsBtn").classList.add("active");

document.querySelectorAll(".quick-chip").forEach((chip) => {
  chip.addEventListener("click", () => send(chip.dataset.q));
});

$("saveSettings").addEventListener("click", async () => {
  state.endpoint = $("endpointInput").value.trim() || state.endpoint;
  state.model = $("modelInput").value.trim() || state.model;
  state.imageEndpoint = $("imageEndpointInput").value.trim();
  state.userName = $("userNameInput").value.trim();
  localStorage.setItem("supa_endpoint", state.endpoint);
  localStorage.setItem("supa_model", state.model);
  localStorage.setItem("supa_image_endpoint", state.imageEndpoint);
  localStorage.setItem("supa_username", state.userName);
  if (state.userName) $("avatar").textContent = state.userName.slice(0, 1).toUpperCase();
  $("modelLabel").textContent = state.model.split("/").pop().split(":")[0];
  await api("/api/settings", {
    method: "POST",
    body: {
      endpoint: state.endpoint,
      model: state.model,
      imageEndpoint: state.imageEndpoint,
      userName: state.userName,
    },
  }).catch(() => {});
  $("settingsModal").classList.add("hidden");
  checkHealth();
});

$("testBtn").addEventListener("click", async () => {
  const r = await api(`/api/health?endpoint=${encodeURIComponent($("endpointInput").value || state.endpoint)}`);
  alert(r.online ? `online — ${r.latencyMs}ms` : `offline: ${r.error || "unreachable"}`);
});

setupComposer("promptInput", "sendBtn");
setupComposer("promptInput2", "sendBtn2");
loadMeta();
