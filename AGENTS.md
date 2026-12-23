# AGENTS.md — Supa AI

## Overview
**Supa AI** is a minimal, ChatGPT-style autonomous AI agent web app written in **TypeScript** (native Node 22+, bundled with **esbuild**) and powered by a **Kaggle Dual-GPU (`T4 × 2`, 30 GB VRAM)** backend running **Ollama (`huihui_ai/qwen3.6-abliterated:35b`)** and on-demand dual image generation (**`lodestones/Chroma1-Flash`** for uncensored/artistic + **`black-forest-labs/FLUX.2-klein-4B`** for natural/photorealistic) over Cloudflare HTTP/2 tunnels.

## Architecture
```text
Browser UI (public/) ──SSE──▶ TypeScript Agent Server (src/ -> dist/server.mjs, Heroku / localhost:3003)
                                  ├── Ollama Tunnel (11434) ──▶ Qwen3.6-35B-A3B Abliterated (spans T4 x2)
                                  └── Image/Stats Tunnel (8001) ──▶ Chroma1-Flash + FLUX.2-klein-4B + /stats
```

## Project Structure
- `src/types.ts` — Strict TypeScript interfaces for messages, tools, memory, plans, health, and SSE events
- `src/agent.ts` — Multi-step ReAct streaming agent loop for the web UI (up to 15 chained tool calls, duplicate-call guard, `<think>` parser)
- `src/coding-agent.ts` — **NEW** Coding agent loop with parallel tool execution, permission checks, and context compaction
- `src/tools.ts` — 23 built-in web agent tools + live Colab/Kaggle GPU/CU telemetry
- `src/coding-tools.ts` — **NEW** 14 coding tools: `shell`, `read_project_file`, `write_project_file`, `apply_patch`, `revert_file`, `list_project_files`, `glob`, `grep`, `git_status`, `git_diff`, `git_log`, `git_commit`, `git_branch`, `run_tests` (37 tools total)
- `src/patch.ts` — **NEW** SEARCH/REPLACE patch engine with unified diff + `.supa-backup` revert
- `src/permissions.ts` — **NEW** Permission modes: `read-only` / `auto` / `full` with risk classification (safe/caution/dangerous)
- `src/config.ts` — **NEW** Config system at `~/.config/supa-ai/config.json` (endpoint, model, mode, working dir)
- `src/session.ts` — **NEW** Session persistence at `~/.config/supa-ai/sessions/` (create/resume/list/compact/delete)
- `src/cli.ts` — **NEW** Full TUI CLI (`npm run cli`) with slash commands: `/help`, `/model`, `/endpoint`, `/mode`, `/tools`, `/think`, `/new`, `/sessions`, `/resume`, `/forget`, `/config`, `/cwd`, `/status`, `/clear`, `/exit`
- `src/memory.ts` — Persistent long-term memory store (`data/memory.json`)
- `src/tasks.ts` — Persistent to-do task store (`data/tasks.json`)
- `src/plans.ts` — Persistent multi-step plan store (`data/plans.json`)
- `src/server.ts` — Zero-dependency HTTP/SSE server (port `3003` local, `PORT` env on Heroku/Docker)
- `public/` — Responsive dark monochrome UI (centered greeting, pill composer, quick task dock, live tool trace, inline image cards, file attachments, inspector modal)
- `scripts/build.mjs` — `esbuild` bundler (~45ms) outputting `dist/server.mjs` + minified `dist/public/`
- `tests/agent.test.ts` — Automated test suite (31 tests via `node:test`)
- `Procfile` / `Dockerfile` — Ready for Heroku (`web: npm start`) and Docker deployments

## CLI Usage (Codex/Claude Code style)
```bash
npm run cli                      # Interactive TUI coding agent
node src/cli.ts -p "fix the bug" # One-shot prompt
node src/cli.ts --resume <id>    # Resume a saved session
```

## Built-In Agent Tools (37 total)
- **Coding (NEW):** `shell` (bash in project dir), `read_project_file`, `write_project_file`, `apply_patch` (SEARCH/REPLACE), `revert_file` (undo), `list_project_files`, `glob`, `grep`, `git_status`, `git_diff`, `git_log`, `git_commit`, `git_branch`, `run_tests` (auto-detect npm/go/cargo/pytest)
- **Web & HTTP:** `web_search`, `fetch_url` (with HTTP headers & form extraction, SSRF-protected), `http_request` (full GET/POST/PUT/PATCH/DELETE/HEAD client, SSRF-protected)
- **Image Generation:** `generate_image` (dual-model `FLUX.2-klein-4B` + `Chroma1-Flash` with live `%` progress, WebP preview + 2× HD PNG download)
- **GPU Telemetry:** `get_colab_status` (live GPU, VRAM, RAM, uptime, and Compute Units estimate)
- **Code & Data:** `run_code` (sandboxed 5s Node.js execution), `analyze_code` (static defensive linter), `summarize_csv`, `query_json` (JSONPath-style traversal & filtering, no `eval`)
- **Defensive Audits:** `audit_security_headers` (passive A–F header grading), `dns_tls_check` (DNS, SPF/DMARC, TLS expiry)
- **Workspace Files (`agent_workspace/`):** `write_file`, `read_file`, `list_files`, `search_files` (recursive grep), `move_file`, `delete_file`
- **Planning, Tasks & Memory:** `create_plan` (`data/plans.json`), `manage_tasks` (`data/tasks.json`), `save_memory`, `recall_memory`, `delete_memory` (`data/memory.json`), `get_current_time`

## Commands
```bash
npm run dev        # Watch mode directly from src/server.ts (http://localhost:3003)
npm run cli        # Interactive coding agent CLI (local Ollama at localhost:11434)
npm run typecheck  # Strict tsc --noEmit
npm run build      # Typecheck + esbuild bundle into dist/
npm run build:cli  # Bundle the CLI into dist/cli.mjs
npm test           # Run 31 automated tests
npm start          # Run production bundle (node dist/server.mjs)
```

## Deployment & Endpoints
- **GitHub:** https://github.com/sakibnjr/supa-ai.git (`main`)
- **Heroku App:** https://supa-ai-sakib-67a60636004e.herokuapp.com/ (`supa-ai-sakib`)
- **Kaggle Dual-GPU Notebook (Active — 30 hrs/week Free `T4 x2`):** https://www.kaggle.com/code/sakibnjr/notebookcfc90040c9/edit (GPU 0 = Ollama Qwen3-8B, GPU 1 = RealVisXL V4.0 Lightning 100% resident)
- **Colab Notebook (Backup):** `supa-ai-v2.ipynb`
- **Updating Tunnels After Restart:** Paste the new `OLLAMA_TUNNEL_URL` and `IMAGE_TUNNEL_URL` into the UI's bottom-left **Settings** modal (or set Heroku Config Vars `ENDPOINT_URL` and `IMAGE_ENDPOINT_URL`).
