---
title: Supa AI
emoji: ⚡
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# Supa AI — Autonomous AI Agent + Coding CLI

A dual-mode **TypeScript** AI agent: a **web chat UI** (`http://localhost:3003`) and a **terminal coding CLI** (`npm run cli`) — like Codex / Claude Code — powered by Ollama (`huihui_ai/qwen3.6-abliterated:35b`) on local GPU or remote Colab/Kaggle tunnels.

## Two Ways to Use Supa AI

| Mode | Command | Use Case |
|------|---------|----------|
| 🌐 **Web UI** | `npm run dev` or `npm start` | Chat, image gen, web search, security audits, workspace files |
| 💻 **Coding CLI** | `npm run cli` | Code editing, shell commands, git, tests — operates directly on your project |

---

## 💻 Coding CLI (Codex / Claude Code style)

```bash
npm run cli                          # Interactive TUI agent
node src/cli.ts -p "fix the login bug"  # One-shot prompt
node src/cli.ts --resume <session-id>   # Resume a saved session
```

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
packaging/          # Fedora RPM packaging
  rpm/
    SPECS/supa-ai.spec   # RPM spec file
    SOURCES/             # Source tarballs (generated)
    build-rpm.sh         # rpmbuild script
    mock.cfg             # mock config for COPR/koji
  install-local.sh       # Quick install without rpmbuild
  supa-ai.service        # systemd unit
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
- **Heroku:** https://supa-ai-sakib-67a60636004e.herokuapp.com/ (`npm start` → `dist/server.mjs`)
- **Kaggle GPU Notebook (T4 x2):** Ollama + image gen backend via Cloudflare tunnel

### 🐧 Fedora / RPM Package

```bash
# 1. Install build deps (one-time)
sudo dnf install rpm-build rpmdevtools nodejs npm git

# 2. Build the RPM
./packaging/rpm/build-rpm.sh

# 3. Install the built RPM
sudo dnf install ~/rpmbuild/RPMS/noarch/supa-ai-2.0.0-1.*.noarch.rpm

# 4. Run
supa-ai              # Coding CLI (interactive TUI)
supa-ai-web          # Web UI on http://localhost:3003

# 5. (Optional) Run web UI as a systemd service
sudo systemctl enable --now supa-ai
```

**Quick install without rpmbuild** (bundles + installs to `/opt/supa-ai`):

```bash
sudo ./packaging/install-local.sh
```

**RPM contents:**
- `/usr/bin/supa-ai` — coding CLI wrapper
- `/usr/bin/supa-ai-web` — web UI wrapper  
- `/usr/share/supa-ai/` — app files (dist/, src/, public/)
- `/usr/lib/systemd/system/supa-ai.service` — systemd unit for web UI
- `/usr/share/applications/supa-ai.desktop` — desktop entry
- `/etc/supa-ai/config.json` — default config (endpoint, model, permission mode)
- Config & sessions per-user at `~/.config/supa-ai/`

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3003` | Web server port |
| `ENDPOINT_URL` | Colab tunnel | Ollama endpoint for web UI |
| `IMAGE_ENDPOINT_URL` | Colab tunnel | Image gen server URL |
| `OLLAMA_MODEL` | `huihui_ai/qwen3.6-abliterated:35b` | Model name |
