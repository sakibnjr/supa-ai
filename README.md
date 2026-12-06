---
title: Supa AI
emoji: ⚡
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# Supa AI — Autonomous TypeScript AI Agent

A minimal, zero-dependency **TypeScript** AI Agent (`http://localhost:3003`) powered by `huihui_ai/qwen3-abliterated:8b` running on Google Colab (Ollama CUDA `llama.cpp` + Cloudflare HTTP/2 Tunnel).

## Why TypeScript?

- Runs **natively on Node 26+** (`node src/server.ts`) with zero build step and zero external npm dependencies.
- Strict type safety (`src/types.ts`) for tool schemas, multi-step ReAct loops, and SSE event contracts.
- Built-in `node:test` test suite (`npm test`).

## Agent Capabilities (23 Built-In Tools)

- **Web & HTTP:** `web_search`, `fetch_url`, `http_request` (GET/POST/PUT/PATCH/DELETE/HEAD to public URLs, SSRF-protected)
- **Image Generation & Telemetry:** `generate_image` (dual-model `FLUX.2-klein-4B` + `Chroma1-Flash` with live `%` progress), `get_colab_status`
- **Code & Data:** `run_code` (sandboxed 5s Node.js), `analyze_code` (static defensive linter), `summarize_csv`, `query_json` (JSONPath-style traversal & filtering, no `eval`)
- **Defensive Audits:** `audit_security_headers` (passive A–F header grading), `dns_tls_check` (DNS, SPF/DMARC, TLS expiry)
- **Workspace File System (sandboxed to `agent_workspace/`):** `write_file`, `read_file`, `list_files`, `search_files` (recursive grep), `move_file`, `delete_file`
- **Planning, Tasks & Memory:** `create_plan` (`data/plans.json`: create/list/advance/complete/delete), `manage_tasks` (`data/tasks.json`), `save_memory`, `recall_memory`, `delete_memory` (`data/memory.json`), `get_current_time`

## UI Features

- **Minimal Dark Monochrome Studio** — clean editorial layout, zero frameworks
- **Live Tool Execution Trace** — see every tool call (`name`, args, duration, expandable output) in real time
- **Tools Toggle & Direct / Reason Mode** — switch between autonomous agent mode and pure chat
- **File Attachments** — attach `.txt`, `.md`, `.js`, `.ts`, `.py`, `.json`, `.csv`, `.html` files directly in chat
- **Memory & Workspace Inspector** + **Markdown Export** + **Custom System Prompt**

## Project Structure

```text
src/
  types.ts    # Strict TypeScript interfaces for messages, tools, plans & SSE events
  memory.ts   # Persistent JSON long-term memory store
  tasks.ts    # Persistent JSON to-do task store
  plans.ts    # Persistent JSON multi-step plan store
  tools.ts    # 23 sandboxed agent tools & executor
  agent.ts    # Multi-step streaming ReAct agent loop (up to 15 steps, Ollama native tool calling)
  server.ts   # Zero-dependency TypeScript HTTP + SSE server (port 3003)
public/
  index.html  # Minimal monochrome studio UI
  styles.css
  app.js
tests/
  agent.test.ts
```

## Quick Start

```bash
# Install dev tooling (esbuild + TypeScript)
npm install

# Typecheck & bundle backend + frontend into dist/ (~40ms with esbuild)
npm run build

# Run automated tests (14 tests)
npm test

# Start the bundled production server on http://localhost:3003
npm start

# Or run in watch/dev mode directly from TypeScript source
npm run dev
```
