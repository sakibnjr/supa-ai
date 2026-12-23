---
title: Supa AI
emoji: ⚡
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# Supa AI — Standalone TUI Coding Agent

A **complete standalone terminal app** (Claude Code / Codex style) — full-screen TUI, no browser, no web server, no dependencies. Powered by Ollama (local GPU or remote Kaggle/Colab tunnel).

> 🌐 A legacy web UI also exists (`npm run dev` → localhost:3003), but the **primary app is the standalone CLI** below.

## 💻 Standalone App (primary)

```bash
npm run cli                          # Full-screen TUI agent
supa-ai                              # Installed binary (RPM/Windows exe)
node src/cli.ts -p "fix the login bug"  # One-shot prompt (pipeable)
node src/cli.ts --resume <session-id> # Resume a session
```

### TUI Features (Claude Code style)

- **Full-screen alternate-screen TUI** — header, scrollable messages, input box, status bar
- **Rich markdown rendering** — headers, code blocks with borders, bold/italic/inline-code, lists, tables, blockquotes, links
- **Live tool visualization** — 🔧 tool starts, ✓/✗ results with duration
- **Streaming output** — assistant reply renders as tokens arrive
- **Input history** — ↑/↓ arrows, cursor movement (←/→/Home/End), PageUp/PageDown to scroll
- **Status bar** — model, permission mode, endpoint, session id, tool count, idle/generating
- **Inline permission prompts** — type `yes`/`no`/`always` for dangerous tools
- **Keyboard** — Ctrl+C stop generation (or quit when idle), Ctrl+D quit

### Slash Commands

| Command | Description |
|---------|-------------|
| `/help` | Show all commands |
| `/model [name]` | Show or set Ollama model |
| `/endpoint [url]` | Show or set Ollama endpoint (default `http://localhost:11434`) |
| `/mode <read-only\|auto\|full>` | Set permission mode |
| `/tools` | List all 37 agent tools |
| `/think [on\|off]` | Toggle reasoning mode |
| `/new [title]` | Start a new session |
| `/sessions` | List saved sessions |
| `/resume <id>` | Resume a session |
| `/forget <id>` | Delete a session |
| `/config` | Show current configuration |
| `/cwd [path]` | Show or change working directory |
| `/status` | Check Ollama endpoint health |
| `/clear` | Clear screen |
| `/exit` | Quit |

### Permission Modes

| Mode | Behavior |
|------|----------|
| `read-only` | Only safe reads auto-approved. Everything else asks. |
| `auto` (default) | Safe + caution auto-approved. Dangerous (shell, delete, git write) asks once. |
| `full` | YOLO — everything runs without asking. |

Config saved at `~/.config/supa-ai/config.json`. Sessions saved at `~/.config/supa-ai/sessions/`.

### Coding Tools (14 new)

`shell` · `read_project_file` · `write_project_file` · `apply_patch` (SEARCH/REPLACE) · `revert_file` · `list_project_files` · `glob` · `grep` · `git_status` · `git_diff` · `git_log` · `git_commit` · `git_branch` · `run_tests`

---

## 🌐 Web UI Agent (23 tools)

- **Web & HTTP:** `web_search`, `fetch_url`, `http_request` (GET/POST/PUT/PATCH/DELETE/HEAD, SSRF-protected)
- **Image Generation & Telemetry:** `generate_image` (dual-model `FLUX.2-klein-4B` + `Chroma1-Flash` with live `%` progress), `get_colab_status`
- **Code & Data:** `run_code` (sandboxed 5s Node.js), `analyze_code` (static defensive linter), `summarize_csv`, `query_json` (JSONPath-style, no `eval`)
- **Defensive Audits:** `audit_security_headers` (A–F grading), `dns_tls_check` (DNS, SPF/DMARC, TLS expiry)
- **Workspace Files (sandboxed to `agent_workspace/`):** `write_file`, `read_file`, `list_files`, `search_files`, `move_file`, `delete_file`
- **Planning, Tasks & Memory:** `create_plan`, `manage_tasks`, `save_memory`, `recall_memory`, `delete_memory`, `get_current_time`

### UI Features

- Minimal dark monochrome studio — zero frameworks
- Live tool execution trace (name, args, duration, expandable output)
- Tools toggle & Reason mode, file attachments, memory/workspace inspector, Markdown export, custom system prompt

---

## Why TypeScript?

- Runs **natively on Node 22+** (`node src/server.ts`) — zero build step, zero runtime npm dependencies
- Strict type safety (`src/types.ts`) for tool schemas, ReAct loops, and SSE event contracts
- Built-in `node:test` test suite — **31 tests**

## Project Structure

```text
src/
  types.ts          # Strict TypeScript interfaces (messages, tools, plans, SSE events)
  cli.ts            # Full TUI coding CLI with slash commands
  coding-agent.ts   # Agent loop: parallel tools + permissions + compaction
  coding-tools.ts   # 14 coding tools (shell, fs, git, glob, grep, patch, tests)
  patch.ts          # SEARCH/REPLACE patch engine + .supa-backup revert
  permissions.ts    # read-only/auto/full modes + risk classification
  config.ts         # ~/.config/supa-ai/config.json
  session.ts        # Session persistence (~/.config/supa-ai/sessions/)
  memory.ts         # Persistent JSON long-term memory
  tasks.ts          # Persistent JSON to-do store
  plans.ts          # Persistent JSON plan store
  tools.ts          # 23 web agent tools & executor
  agent.ts          # Web UI ReAct agent loop (15 steps, Ollama tool calling)
  server.ts         # Zero-dependency HTTP + SSE server (port 3003)
public/
  index.html  styles.css  app.js
tests/
  agent.test.ts     # 31 tests via node:test
scripts/
  build.mjs         # esbuild bundler
packaging/          # Cross-platform packaging
  linux/            # Linux standalone binary (Node SEA)
    build-bin.mjs     # → dist/linux/supa-ai (single ELF, no Node needed)
    build.sh          # build binary (+ optional --rpm)
  rpm/              # Fedora/RHEL RPM
    SPECS/supa-ai.spec
    build-rpm.sh
    mock.cfg
  windows/          # Windows single-exe + installer
    build-exe.mjs       # Node SEA builder → supa-ai.exe
    build-windows.ps1   # Full Windows build script
    supa-ai.iss         # Inno Setup installer
    supa-ai.bat         # Portable CLI launcher
    supa-ai-web.bat     # Portable web UI launcher
  install-local.sh       # Quick Linux install to /opt/supa-ai
  supa-ai.service        # systemd unit (web UI)
  supa-ai.desktop        # Desktop entry
dist/
  server.mjs        # Production web server bundle
  cli.mjs           # Production CLI bundle
```

## Quick Start

```bash
npm install          # Install dev tooling (esbuild + TypeScript)

# --- Web UI ---
npm run build        # Typecheck + bundle into dist/
npm test             # Run 31 automated tests
npm start            # Production web server on http://localhost:3003
npm run dev          # Watch/dev mode from source

# --- Coding CLI ---
npm run cli          # Interactive TUI agent (needs local Ollama at :11434)
npm run build:cli    # Bundle CLI into dist/cli.mjs
```

## Local Ollama Setup (for CLI)

```bash
# Install Ollama (Linux/macOS/Windows)
curl -fsSL https://ollama.com/install.sh | sh

# Pull a model
ollama pull huihui_ai/qwen3.6-abliterated:35b   # or any model you prefer

# Start Ollama (runs on http://localhost:11434 by default)
ollama serve

# In another terminal, start Supa AI CLI
npm run cli
```

## Deployment

- **GitHub:** https://github.com/sakibnjr/supa-ai.git
- **Heroku:** https://supa-ai-sakib-67a60636004e.herokuapp.com/ — see Heroku Deploy section above
- **Kaggle GPU Notebook (T4 x2):** https://www.kaggle.com/code/sakibnjr/notebookcfc90040c9/edit — see Kaggle/Colab section above
- **Docker:** `docker build -t supa-ai . && docker run -p 3003:3003 supa-ai`

### 🐧 Fedora / Linux — Standalone Binary (same as Windows exe)

**Primary app = single self-contained binary** (Node SEA) — no Node.js install needed, same as the Windows `.exe`:

```bash
# On your Fedora machine, build the standalone binary:
sudo dnf install nodejs npm git
./packaging/linux/build.sh            # → dist/linux/supa-ai (single ELF binary, ~95MB)

# Run it — full-screen TUI, no dependencies:
./dist/linux/supa-ai                  # TUI coding agent
./dist/linux/supa-ai-web              # optional web UI on :3003
```

### 🐧 Fedora RPM Package

```bash
# 1. Install build deps (one-time)
sudo dnf install rpm-build rpmdevtools nodejs npm git

# 2. Build the RPM (builds the standalone binary inside, then rpmbuild)
./packaging/rpm/build-rpm.sh          # add --rpm to also build the binary first

# 3. Install
sudo dnf install ~/rpmbuild/RPMS/x86_64/supa-ai-2.0.0-2.*.x86_64.rpm

# 4. Run
supa-ai              # 💻 Standalone TUI coding agent (primary)
supa-ai-web          # 🌐 Optional web UI on http://localhost:3003
sudo systemctl enable --now supa-ai-web   # web UI as background service
```

**Quick install without rpmbuild** (installs to `/opt/supa-ai`):
```bash
sudo ./packaging/install-local.sh
```

**RPM contents:**
- `/usr/bin/supa-ai` — **standalone TUI binary** (self-contained, Node SEA — primary app)
- `/usr/bin/supa-ai-tui` — terminal launcher alias
- `/usr/bin/supa-ai-web` — optional web UI binary
- `/usr/share/supa-ai/public/` — web UI static assets
- `/usr/share/applications/supa-ai.desktop` — terminal launcher (TUI)
- `/usr/share/applications/supa-ai-web.desktop` — browser UI launcher
- `/usr/lib/systemd/system/supa-ai-web.service` — optional web UI service
- `/etc/supa-ai/config.json` — default config
- Per-user config & sessions: `~/.config/supa-ai/`

### 🪟 Windows — Native Desktop App (like ChatGPT / Claude / Antigravity)

The **main app is a true native desktop window** — no browser. Built with Electron:

```powershell
# 1. Build the native app (uses local Electron runtime)
node packaging/electron/build-app.mjs
# → dist\app\SupaAI-win32-x64\SupaAI.exe

# 2. Double-click SupaAI.exe — native window opens with the sidebar UI
#    (or install everything:)
powershell -ExecutionPolicy Bypass -File packaging\windows\install.ps1
# → Desktop + Start Menu shortcut: "Supa AI" (the native app)
```

The native app starts its own server in-process on `127.0.0.1:3210` and opens a native window with the sidebar UI (Projects, Sessions, composer). It minimizes to the system tray. Config at `%USERPROFILE%\.config\supa-ai\`.

### 🪟 Windows — Standalone .exe (no Node.js needed)

```powershell
node packaging/windows/build-exe.mjs
#   dist\windows\supa-ai.exe          — TUI coding CLI (95 MB, self-contained)
#   dist\windows\supa-ai-web.exe      — Web UI on http://localhost:3003
```

**Batch launchers** (if you prefer .bat over .exe):
- `packaging/windows/supa-ai.bat` — opens CLI in Windows Terminal
- `packaging/windows/supa-ai-web.bat` — starts web server + opens browser

**Windows config & sessions** live at `%USERPROFILE%\.config\supa-ai\` (same path structure as Linux).

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3003` | Web server port |
| `ENDPOINT_URL` | Colab tunnel | Ollama endpoint for web UI |
| `IMAGE_ENDPOINT_URL` | Colab tunnel | Image gen server URL |
| `OLLAMA_MODEL` | `huihui_ai/qwen3.6-abliterated:35b` | Model name |
| `HOST` | `127.0.0.1` (or `0.0.0.0` if PORT set) | Bind address |
| `COLAB_COMPUTE_UNITS` | `0` | CU balance for telemetry display |

**Sob env optional** — default value diyei kaj kore. Kono env set na korle local Ollama (`localhost:11434`) use hoy.

---

## ☁️ Kaggle / Colab GPU Backend (Cloudflare Tunnel)

Jodi local GPU na thake, Kaggle/Colab e Ollama run kore public tunnel diye use koro:

### Kaggle Notebook e:
```python
# 1. Ollama install + model pull
!curl -fsSL https://ollama.com/install.sh | sh
!ollama pull huihui_ai/qwen3.6-abliterated:35b
!nohup ollama serve &

# 2. Cloudflare tunnel (cloudflared)
!wget https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
!chmod +x cloudflared-linux-amd64
!nohup ./cloudflared-linux-amd64 tunnel --url http://localhost:11434 --no-autoupdate > /tmp/tunnel.log 2>&1 &

# 3. Tunnel URL dekho
!grep -o 'https://.*\.trycloudflare\.com' /tmp/tunnel.log | head -1
```

### Ei URL ta use koro:

**Web UI te:** Settings (⚙️ bottom-left) → paste koro `OLLAMA_TUNNEL_URL` + `IMAGE_TUNNEL_URL` → Save → Test

**CLI te:** 
```bash
supa-ai
/endpoint https://xxxx.trycloudflare.com
/model huihui_ai/qwen3.6-abliterated:35b
```

**Heroku config vars:**
```bash
heroku config:set ENDPOINT_URL=https://xxxx.trycloudflare.com -a supa-ai-sakib
heroku config:set IMAGE_ENDPOINT_URL=https://yyyy.trycloudflare.com -a supa-ai-sakib
```

> ⚠️ Kaggle session restart korle **notun tunnel URL** generate hoy — abar set korte hobe. Ei jonno AGENTS.md teo likha ache.

---

## 🐳 Docker

```bash
# Build
docker build -t supa-ai .

# Run web UI
docker run -p 3003:3003 -e ENDPOINT_URL=https://xxxx.trycloudflare.com supa-ai

# Run CLI (interactive)
docker run -it --rm supa-ai node /app/dist/cli.mjs
```

---

## 🚀 Heroku Deploy

```bash
# Login + create app (one-time)
heroku login
heroku create supa-ai-sakib

# Set backend URLs (after Kaggle tunnel is up)
heroku config:set ENDPOINT_URL=https://xxxx.trycloudflare.com
heroku config:set IMAGE_ENDPOINT_URL=https://yyyy.trycloudflare.com
heroku config:set OLLAMA_MODEL=huihui_ai/qwen3.6-abliterated:35b

# Deploy
git push heroku main

# Open
heroku open
```
