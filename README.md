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

## Agent Capabilities (9 Built-In Tools)

- **`web_search`** — Live DuckDuckGo web search for up-to-date information
- **`fetch_url`** — Fetches public webpages/APIs and extracts clean text (with SSRF protection)
- **`run_code`** — Sandboxed JavaScript execution (5s timeout) for math, data crunching, and verification
- **`write_file` / `read_file` / `list_files`** — File management scoped safely inside `agent_workspace/`
- **`save_memory` / `recall_memory`** — Persistent cross-chat long-term memory (`data/memory.json`)
- **`get_current_time`** — Real local & UTC clock

## UI Features

- **Minimal Dark Monochrome Studio** — clean editorial layout, zero frameworks
- **Live Tool Execution Trace** — see every tool call (`name`, args, duration, expandable output) in real time
- **Tools Toggle & Direct / Reason Mode** — switch between autonomous agent mode and pure chat
- **File Attachments** — attach `.txt`, `.md`, `.js`, `.ts`, `.py`, `.json`, `.csv`, `.html` files directly in chat
- **Memory & Workspace Inspector** + **Markdown Export** + **Custom System Prompt**

## Project Structure

```text
src/
  types.ts    # Strict TypeScript interfaces for messages, tools & SSE events
  memory.ts   # Persistent JSON long-term memory store
  tools.ts    # 9 sandboxed agent tools & executor
  agent.ts    # Multi-step streaming ReAct agent loop (Ollama native tool calling)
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
