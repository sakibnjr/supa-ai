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
- `src/types.ts` — Strict TypeScript interfaces for messages, tools, memory, health, and SSE events
- `src/agent.ts` — Multi-step ReAct streaming agent loop (up to 6 chained tool calls, duplicate-call guard, `<think>` parser)
- `src/tools.ts` — 16 built-in agent tools + live Colab GPU/CU telemetry
- `src/memory.ts` — Persistent long-term memory store (`data/memory.json`)
- `src/tasks.ts` — Persistent to-do task store (`data/tasks.json`)
- `src/server.ts` — Zero-dependency HTTP/SSE server (port `3003` local, `PORT` env on Heroku/Docker)
- `public/` — Responsive dark monochrome UI (centered greeting, pill composer, quick task dock, live tool trace, inline image cards, file attachments, inspector modal)
- `scripts/build.mjs` — `esbuild` bundler (~45ms) outputting `dist/server.mjs` + minified `dist/public/`
- `tests/agent.test.ts` — Automated test suite (14 tests via `node:test`)
- `Procfile` / `Dockerfile` — Ready for Heroku (`web: npm start`) and Docker deployments

## Built-In Agent Tools (16)
- **Web & Research:** `web_search`, `fetch_url` (with HTTP headers & form extraction, SSRF-protected)
- **Image Generation:** `generate_image` (1024×1024 PNG via Colab RealVisXL V4.0 Lightning, rendered inline with download)
- **Colab Telemetry:** `get_colab_status` (live GPU, VRAM, RAM, uptime, and Compute Units estimate)
- **Code & Data:** `run_code` (sandboxed 5s Node.js execution), `analyze_code` (static defensive linter), `summarize_csv`
- **Defensive Audits:** `audit_security_headers` (passive A–F header grading), `dns_tls_check` (DNS, SPF/DMARC, TLS expiry)
- **Workspace & State:** `write_file`, `read_file`, `list_files` (sandboxed to `agent_workspace/`), `save_memory`, `recall_memory`, `manage_tasks`, `get_current_time`

## Commands
```bash
npm run dev        # Watch mode directly from src/server.ts (http://localhost:3003)
npm run typecheck  # Strict tsc --noEmit
npm run build      # Typecheck + esbuild bundle into dist/
npm test           # Run 14 automated tests
npm start          # Run production bundle (node dist/server.mjs)
```

## Deployment & Endpoints
- **GitHub:** https://github.com/sakibnjr/supa-ai.git (`main`)
- **Heroku App:** https://supa-ai-sakib-67a60636004e.herokuapp.com/ (`supa-ai-sakib`)
- **Kaggle Dual-GPU Notebook (Active — 30 hrs/week Free `T4 x2`):** https://www.kaggle.com/code/sakibnjr/notebookcfc90040c9/edit (GPU 0 = Ollama Qwen3-8B, GPU 1 = RealVisXL V4.0 Lightning 100% resident)
- **Colab Notebook (Backup):** `supa-ai-v2.ipynb`
- **Updating Tunnels After Restart:** Paste the new `OLLAMA_TUNNEL_URL` and `IMAGE_TUNNEL_URL` into the UI's bottom-left **Settings** modal (or set Heroku Config Vars `ENDPOINT_URL` and `IMAGE_ENDPOINT_URL`).
