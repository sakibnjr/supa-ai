---
title: Supa AI
emoji: ⚡
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# ⚡ Supa AI

**An autonomous AI coding agent & studio** — available as a **native desktop app (Windows & Linux)**, **full-screen terminal TUI**, and **web app**. Built in zero-dependency **TypeScript (Node 22+)** and powered by **Ollama** (local GPU or free **Kaggle Dual-GPU `T4 × 2`** via Cloudflare Tunnels) with on-demand **dual image generation** (`FLUX.2-klein-4B` + `Chroma1-Flash`).

---

## Table of Contents

- [Architecture](#-architecture)
- [Features](#-features)
- [Quick Start](#-quick-start)
- [Kaggle Dual-GPU Backend (`supa-ai.ipynb`)](#%EF%B8%8F-kaggle-dual-gpu-backend-supa-aiipynb)
- [Local Ollama Setup](#-local-ollama-setup)
- [Native Desktop Apps & Packaging](#-native-desktop-apps--packaging)
- [CLI & TUI Reference](#-cli--tui-reference)
- [Built-in Agent Tools (37)](#-built-in-agent-tools-37)
- [Configuration & Environment Variables](#%EF%B8%8F-configuration--environment-variables)
- [Docker & Heroku Deployment](#-docker--heroku-deployment)
- [Project Structure](#-project-structure)

---

## 🏗 Architecture

```text
Desktop App (Electron) / Browser UI / Terminal TUI
        │
        ▼ (HTTP + SSE on 127.0.0.1:3210 or :3003)
TypeScript Agent Server (src/server.ts → dist/server.mjs / dist/server.cjs)
   ├── 37 Built-in Tools (Coding, Git, Shell, Patch, Web, Audits, Images, Memory)
   ├── Ollama Endpoint (Local :11434 or Cloudflare Tunnel)
   │     └── huihui_ai/qwen3.6-abliterated:35b (spans Kaggle T4 × 2)
   └── Image & Telemetry Endpoint (:8001 or Cloudflare Tunnel)
         └── FLUX.2-klein-4B + Chroma1-Flash (NDJSON live % progress + /stats)
```

---

## ✨ Features

### 🖥️ Native Desktop App (Windows & Linux)
- **Workspace Clarity** — Collapsible sidebar (`Ctrl+B`) with an active **Workspace card** showing the current project name and full path, plus one-click folder switching and native folder picker.
- **Folder vs. Normal Conversations** — Sidebar automatically groups chats by **Folder** (orange folder icon, auto-switches workspace on click) vs. **Normal chats** (blue chat icon, no folder attached), with `+ normal` and `+ folder` quick buttons.
- **Parallel Multi-Chat** — Run multiple conversations simultaneously; background chats display a live spinner without blocking other chats.
- **Per-Chat Message Queue** — Keep typing and press `Enter` while the agent is streaming to queue follow-up messages (`#1`, `#2`, …) with **edit**, **remove**, **clear all**, and automatic dequeue when the current turn completes.
- **Access Control Modes** — Switch between **Read only**, **Auto edit**, and **Full access** from the top bar, composer bar, or Settings (persisted to `~/.config/supa-ai/config.json`).
- **Live Image Generation Progress** — Real-time progress bar, stage label (`Freeing VRAM` → `Loading model` → `Denoising step X/N` → `Encoding WebP`), percentage, elapsed time, and ETA.
- **Rich Markdown & Tool Cards** — Syntax-ready code blocks with one-click copy, message copy, dedicated Stop button (`Esc`), and expandable tool execution cards.

### 💻 Full-Screen Terminal TUI (`npm run cli`)
- Claude Code / Codex style alternate-screen terminal interface with streaming markdown, inline permission approvals (`yes`/`no`/`always`), input history, and persistent sessions.

---

## 🚀 Quick Start

Requires **Node.js 22+**.

```bash
git clone https://github.com/sakibnjr/supa-ai.git
cd supa-ai
npm install
```

| Mode | Command | URL / Interface |
|------|---------|-----------------|
| **Desktop App (dev)** | `npm run build && npm run app` | Native Electron window (`127.0.0.1:3210`) |
| **Web UI (dev)** | `npm run dev` | `http://localhost:3003` |
| **Web UI (prod)** | `npm run build && npm start` | `http://localhost:3003` |
| **Terminal TUI** | `npm run cli` | Full-screen terminal app |
| **Tests** | `npm test` | Runs 31 automated tests (`node:test`) |

---

## ☁️ Kaggle Dual-GPU Backend (`supa-ai.ipynb`)

Don't have a local GPU? Run the included 6-cell notebook [**`supa-ai.ipynb`**](./supa-ai.ipynb) on **Kaggle (Free 30 hrs/week `Tesla T4 × 2`, 30 GB VRAM)**:

1. Import [`supa-ai.ipynb`](./supa-ai.ipynb) into Kaggle (or raw URL: `https://raw.githubusercontent.com/sakibnjr/supa-ai/main/supa-ai.ipynb`).
2. In Kaggle **Settings**, enable **Accelerator: GPU T4 x2** and **Internet: On**.
3. Click **Run All** (Cells 1 → 6):
   - **Cell 1** — Cleanup old processes & verify GPUs/disk.
   - **Cell 2** — Install `zstd`, `ollama`, `cloudflared`, and `diffusers` *(run once per session)*.
   - **Cell 3** — Start Ollama across both T4 GPUs, pull & warm up `huihui_ai/qwen3.6-abliterated:35b` *(run once)*.
   - **Cell 4** — *(Optional)* Pre-download `FLUX.2-klein-4B` into `/tmp/hf_cache` so the first image is fast.
   - **Cell 5** — Start the multi-threaded **Dual Image + Stats Server** (`127.0.0.1:8001`) with live NDJSON `%` progress and WebP encoding.
   - **Cell 6** — Launch both **Cloudflare HTTP/2 Tunnels** with auto-restart and print:
     ```text
     OLLAMA_TUNNEL_URL: https://xxxx.trycloudflare.com
     IMAGE_TUNNEL_URL:  https://yyyy.trycloudflare.com
     ```
4. Paste both URLs into **Supa AI → Settings (⚙️)** → **Save** (or click **test connection**).

> **Tip:** To restart tunnels or the image server later in the same Kaggle session, re-run **only Cell 5 or Cell 6** — models stay cached in `/tmp`.

---

## 🖥 Local Ollama Setup

If you have a local GPU, Supa AI connects to `http://localhost:11434` by default:

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull huihui_ai/qwen3.6-abliterated:35b   # or any tool-capable Ollama model
ollama serve
```

---

## 📦 Native Desktop Apps & Packaging

### 🪟 Windows (Native Electron App + Standalone EXE)

```powershell
# Build bundles + Windows Electron app
npm run build
npm run build:cli:cjs
node packaging/electron/build-app.mjs
# Output: dist\app\SupaAI-win32-x64\SupaAI.exe

# Install Desktop & Start Menu shortcuts (optional)
powershell -ExecutionPolicy Bypass -File packaging\windows\install.ps1

# Or build standalone Node SEA executables (no Node.js required)
node packaging/windows/build-exe.mjs
# Output: dist\windows\supa-ai.exe (TUI) & dist\windows\supa-ai-web.exe (Web)
```

### 🐧 Linux (Native Electron App + Fedora RPM + Standalone ELF)

The Linux desktop app uses the exact same Electron shell, server bundle, and UI as Windows:

```bash
# 1. Build Linux Electron GUI app (auto-downloads Linux Electron runtime)
npm run build
npm run build:cli:cjs
node packaging/electron/build-app-linux.mjs
# Run: dist/app/supa-ai-linux-x64/supa-ai

# 2. Or build standalone ELF binaries (Node SEA — run on Linux)
./packaging/linux/build.sh

# 3. Or build & install Fedora/RHEL RPM (includes GUI + TUI + Web)
sudo dnf install rpm-build rpmdevtools nodejs npm git unzip
./packaging/rpm/build-rpm.sh
sudo dnf install ~/rpmbuild/RPMS/x86_64/supa-ai-*.x86_64.rpm
```

After installing the RPM: `supa-ai` (native GUI), `supa-ai-tui` (terminal), `supa-ai-web` (web server).

---

## 💻 CLI & TUI Reference

```bash
npm run cli                              # Interactive full-screen TUI
node src/cli.ts -p "fix the login bug"   # One-shot prompt (pipeable)
node src/cli.ts --resume <session-id>    # Resume a saved session
```

### Slash Commands

| Command | Description |
|---------|-------------|
| `/help` | Show all commands |
| `/model [name]` | Show or change Ollama model |
| `/endpoint [url]` | Show or change Ollama endpoint |
| `/mode <read-only\|auto\|full>` | Switch permission mode |
| `/tools` | List all 37 built-in tools |
| `/think [on\|off]` | Toggle `<think>` reasoning mode |
| `/new [title]` | Start a new session |
| `/sessions` / `/resume <id>` / `/forget <id>` | Manage saved sessions |
| `/cwd [path]` | Show or change working directory |
| `/config` / `/status` | Inspect config or ping endpoint |
| `/clear` / `/exit` | Clear screen or quit |

### Permission Modes

| Mode | Behavior |
|------|----------|
| `read-only` | Auto-approves safe read/inspect tools only. Edits and shell require approval. |
| `auto` *(default)* | Auto-approves safe & caution tools; prompts before dangerous ops (shell, delete, git write). |
| `full` | **Full access** — runs shell, file edits, deletes, and git commands without prompting. |

---

## 🛠 Built-in Agent Tools (37)

| Category | Count | Tools |
|----------|-------|-------|
| **Coding & FS** | 9 | `shell`, `read_project_file`, `write_project_file`, `apply_patch`, `revert_file`, `list_project_files`, `glob`, `grep`, `run_tests` |
| **Git** | 5 | `git_status`, `git_diff`, `git_log`, `git_commit`, `git_branch` |
| **Web & HTTP** | 3 | `web_search`, `fetch_url` (SSRF-protected), `http_request` (SSRF-protected) |
| **Images & GPU** | 2 | `generate_image` (`FLUX.2-klein-4B` + `Chroma1-Flash`), `get_colab_status` |
| **Code & Data** | 4 | `run_code` (sandboxed Node), `analyze_code`, `summarize_csv`, `query_json` |
| **Defensive Audits** | 2 | `audit_security_headers` (A–F), `dns_tls_check` |
| **Sandbox Files** | 6 | `write_file`, `read_file`, `list_files`, `search_files`, `move_file`, `delete_file` (`agent_workspace/`) |
| **Memory & Plans** | 6 | `create_plan`, `manage_tasks`, `save_memory`, `recall_memory`, `delete_memory`, `get_current_time` |

---

## ⚙️ Configuration & Environment Variables

Settings are stored at **`~/.config/supa-ai/config.json`** (Windows: `%USERPROFILE%\.config\supa-ai\config.json`) and shared across the Desktop App, Web UI, and CLI. Sessions are saved in `~/.config/supa-ai/sessions/`.

| Env Variable | Default | Description |
|--------------|---------|-------------|
| `PORT` | `3003` (`3210` in Electron) | HTTP/SSE server port |
| `HOST` | `127.0.0.1` (`0.0.0.0` if `PORT` set) | Bind address |
| `ENDPOINT_URL` | `config.json` → `http://localhost:11434` | Ollama API base URL |
| `IMAGE_ENDPOINT_URL` | `config.json` → `""` | Dual Image + Stats server URL |
| `OLLAMA_MODEL` | `huihui_ai/qwen3.6-abliterated:35b` | Default Ollama model |
| `COLAB_COMPUTE_UNITS` | `0` | Optional CU balance for telemetry |

All environment variables are optional — values saved in Settings (`config.json`) automatically take precedence.

---

## 🐳 Docker & Heroku Deployment

### Docker
```bash
docker build -t supa-ai .
docker run -p 3003:3003 \
  -e ENDPOINT_URL=https://xxxx.trycloudflare.com \
  -e IMAGE_ENDPOINT_URL=https://yyyy.trycloudflare.com \
  supa-ai
```

### Heroku
```bash
heroku config:set ENDPOINT_URL=https://xxxx.trycloudflare.com -a supa-ai-sakib
heroku config:set IMAGE_ENDPOINT_URL=https://yyyy.trycloudflare.com -a supa-ai-sakib
heroku config:set OLLAMA_MODEL=huihui_ai/qwen3.6-abliterated:35b -a supa-ai-sakib
git push heroku main
```

---

## 📁 Project Structure

```text
supaai/
├── supa-ai.ipynb           # 6-cell Kaggle Dual-GPU (T4 x2) backend notebook
├── src/
│   ├── server.ts           # Zero-dep HTTP + SSE server
│   ├── coding-agent.ts     # Parallel tool-calling ReAct loop + permissions + compaction
│   ├── coding-tools.ts     # 14 coding, filesystem, git & test tools
│   ├── tools.ts            # 23 web, image, audit, data & memory tools
│   ├── cli.ts / tui.ts     # Full-screen terminal TUI & CLI
│   ├── config.ts           # Persistent config (~/.config/supa-ai/config.json)
│   ├── permissions.ts      # read-only / auto / full risk classifier
│   ├── patch.ts            # SEARCH/REPLACE patch engine + backup revert
│   ├── session.ts          # Session persistence & compaction
│   ├── memory.ts / tasks.ts / plans.ts
│   └── types.ts            # Strict TypeScript contracts
├── public/                 # Native desktop & web UI (index.html, styles.css, app.js)
├── packaging/              # Electron (Windows & Linux), Node SEA, Fedora RPM, Inno Setup
├── scripts/build.mjs       # Fast esbuild bundler (ESM + CJS + minified UI)
├── tests/agent.test.ts     # 31 automated tests (node:test)
├── Dockerfile / Procfile   # Docker & Heroku deployment
└── AGENTS.md               # Agent workspace guidelines
```

---

**Author:** Md Najmus Sakib Nahid · **License:** MIT
