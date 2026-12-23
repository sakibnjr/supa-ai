// Supa AI — sidebar UI app logic

const $ = (id) => document.getElementById(id);

const state = {
  projects: [],
  activeProject: "",
  sessions: [],
  endpoint: localStorage.getItem("supa_endpoint") || "",
  model: localStorage.getItem("supa_model") || "",
  imageEndpoint: localStorage.getItem("supa_image_endpoint") || "",
  userName: localStorage.getItem("supa_username") || "",
  chats: JSON.parse(localStorage.getItem("supa_chats_v2") || "[]"),
  activeChatId: null,
  isGenerating: false,
  abortController: null,
  acceptEdits: true,
};

// ---------- API helper ----------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return res.json();
}

// ---------- Sidebar ----------
const DOT_COLORS = ["#a78bfa", "#3ddc84", "#60a5fa", "#f472b6", "#fbbf24", "#f87171", "#22d3ee", "#fb923c"];

function renderProjects() {
  const list = $("projectList");
  list.innerHTML = "";
  state.projects.forEach((p, i) => {
    const el = document.createElement("div");
    el.className = "project-item" + (p.path === state.activeProject ? " active" : "");
    const color = DOT_COLORS[i % DOT_COLORS.length];
    el.innerHTML = `<span class="dot" style="background:${color}"></span><span>${esc(p.name)}${p.exists === false ? " ⚠" : ""}</span>`;
    el.title = p.path;
    el.onclick = () => activateProject(p.path);
    list.appendChild(el);
  });
  // Greeting folder name
  const active = state.projects.find((p) => p.path === state.activeProject);
  $("greetFolder").textContent = "📁 " + (active ? active.name : "workspace");
  $("workspaceName").textContent = active ? active.name : "Default Workspace";
}

async function activateProject(p) {
  state.activeProject = p;
  await api("/api/projects/activate", { method: "POST", body: { path: p } }).catch(() => {});
  renderProjects();
}

function renderSessions() {
  const list = $("sessionList");
  list.innerHTML = "";
  if (state.sessions.length === 0) {
    list.innerHTML = `<div style="padding:6px 10px;font-size:12px;color:var(--text-faint)">No sessions yet</div>`;
    return;
  }
  for (const s of state.sessions) {
    const el = document.createElement("div");
    el.className = "session-item";
    el.innerHTML = `<span class="dot" style="background:var(--text-faint)"></span><span>${esc(s.title || s.id)}</span>`;
    el.title = `${s.messages?.length || 0} messages — ${s.updatedAt?.slice(0, 16) || ""}`;
    list.appendChild(el);
  }
}

async function loadSidebarData() {
  try {
    const [proj, sess, profile, cfg] = await Promise.all([
      api("/api/projects"),
      api("/api/sessions"),
      api("/api/profile"),
      api("/api/config"),
    ]);
    state.projects = proj.projects || [];
    state.activeProject = proj.active || "";
    state.sessions = sess.sessions || [];
    if (profile.userName) { state.userName = profile.userName; $("userName").textContent = profile.userName; }
    if (!state.endpoint) state.endpoint = cfg.defaultEndpoint;
    if (!state.model) state.model = cfg.ollamaModel || cfg.modelName;
    renderProjects();
    renderSessions();
  } catch (e) {
    console.error("sidebar load failed", e);
  }
}

// ---------- Chat ----------
function newChat() {
  const chat = { id: Date.now().toString(36), title: "New session", messages: [], tools: [] };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  saveChats();
  showChatView();
}

function saveChats() {
  localStorage.setItem("supa_chats_v2", JSON.stringify(state.chats.slice(0, 50)));
}

function showChatView() {
  $("emptyState").classList.add("hidden");
  $("chatView").classList.remove("hidden");
  renderMessages();
}

function showEmptyState() {
  $("emptyState").classList.remove("hidden");
  $("chatView").classList.add("hidden");
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function md(text) {
  // Simple markdown: code blocks, inline code, bold
  let html = esc(text);
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => `<pre><code>${code}</code></pre>`);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;border-radius:8px">');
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
    div.innerHTML = `<div class="msg-role ${m.role}">${m.role === "user" ? "You" : "Supa AI"}</div><div class="msg-body">${md(m.content)}</div>`;
    box.appendChild(div);
    if (m.tools && m.tools.length) {
      const trace = document.createElement("div");
      trace.className = "tool-trace";
      for (const t of m.tools) {
        const row = document.createElement("div");
        row.className = "tool-row " + (t.ok ? "ok" : "err");
        row.innerHTML = `<span>${t.ok ? "✓" : "✗"}</span><span class="tool-name">${esc(t.name)}</span><span>${t.durationMs}ms</span>`;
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
  showChatView();

  state.isGenerating = true;
  state.abortController = new AbortController();

  const assistantMsg = { role: "assistant", content: "", tools: [] };
  chat.messages.push(assistantMsg);
  renderMessages();

  try {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        history: chat.messages.slice(0, -2).map((m) => ({ role: m.role, content: m.content })),
        endpoint: state.endpoint,
        imageEndpoint: state.imageEndpoint,
        enableTools: true,
        enableThinking: false,
      }),
      signal: state.abortController.signal,
    });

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
          else if (ev.type === "done") { assistantMsg.content = ev.reply; }
        } catch { /* skip */ }
      }
    }
  } catch (e) {
    if (e.name !== "AbortError") assistantMsg.content += `\n\n*Error: ${e.message}*`;
  } finally {
    state.isGenerating = false;
    state.abortController = null;
    saveChats();
    renderMessages();
  }
}

// ---------- Wire up ----------
function setupComposer(inputId, btnId) {
  const input = $(inputId);
  const btn = $(btnId);
  const autoGrow = () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 200) + "px";
  };
  input.addEventListener("input", autoGrow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const v = input.value;
      input.value = "";
      autoGrow();
      send(v);
    }
  });
  btn.addEventListener("click", () => {
    const v = input.value;
    input.value = "";
    autoGrow();
    send(v);
  });
}

$("newSessionBtn").addEventListener("click", () => { newChat(); $("promptInput2").focus(); });
$("addProjectBtn").addEventListener("click", async () => {
  const p = prompt("Enter project folder path:", state.activeProject || "C:\\");
  if (p) {
    await api("/api/projects", { method: "POST", body: { path: p } });
    await loadSidebarData();
  }
});
$("contextBtn").addEventListener("click", () => $("settingsModal").classList.remove("hidden"));
$("closeSettings").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
$("userBar").addEventListener("click", () => $("settingsModal").classList.remove("hidden"));
$("tabWork").addEventListener("click", () => {
  $("tabWork").classList.add("active"); $("tabCode").classList.remove("active");
});
$("tabCode").addEventListener("click", () => {
  $("tabCode").classList.add("active"); $("tabWork").classList.remove("active");
});
$("editsBtn").addEventListener("click", () => {
  state.acceptEdits = !state.acceptEdits;
  $("editsBtn").classList.toggle("active", state.acceptEdits);
});
$("editsBtn").classList.add("active");

$("saveSettings").addEventListener("click", async () => {
  state.endpoint = $("endpointInput").value.trim() || state.endpoint;
  state.model = $("modelInput").value.trim() || state.model;
  state.imageEndpoint = $("imageEndpointInput").value.trim();
  state.userName = $("userNameInput").value.trim();
  localStorage.setItem("supa_endpoint", state.endpoint);
  localStorage.setItem("supa_model", state.model);
  localStorage.setItem("supa_image_endpoint", state.imageEndpoint);
  localStorage.setItem("supa_username", state.userName);
  if (state.userName) $("userName").textContent = state.userName;
  await api("/api/profile", { method: "POST", body: { userName: state.userName } }).catch(() => {});
  $("settingsModal").classList.add("hidden");
});

$("testBtn").addEventListener("click", async () => {
  const r = await api(`/api/health?endpoint=${encodeURIComponent($("endpointInput").value || state.endpoint)}`);
  alert(r.online ? `✅ Online (${r.latencyMs}ms)` : `❌ Offline: ${r.error || "unreachable"}`);
});

// Model select cycles through a few presets
$("modelSelect").addEventListener("click", () => {
  const models = ["Mistral Large 4 High", "Mistral Large 4", "Mistral 5 Flash", "Local Qwen3.6-35B"];
  const cur = $("modelLabel").textContent;
  const next = models[(models.indexOf(cur) + 1) % models.length];
  $("modelLabel").textContent = next;
});

// Init
setupComposer("promptInput", "sendBtn");
setupComposer("promptInput2", "sendBtn2");
loadSidebarData();
