# Supa AI — Fast Localhost UI for Uncensored Qwen3-8B on Google Colab

A minimal, zero-dependency localhost web UI (`http://localhost:3003`) for running `huihui_ai/qwen3-abliterated:8b` on a Google Colab T4 GPU via **Ollama CUDA (`llama.cpp`) + Cloudflare Tunnel**.

## Features

- **High-Speed Inference** — Ollama CUDA `llama.cpp` with Flash Attention + Q8 KV cache + Cloudflare HTTP/2 Tunnel (4–5× faster than PyTorch `bitsandbytes` + Gradio)
- **1-Hop SSE Streaming & 60fps Incremental DOM** — tokens stream directly with `requestAnimationFrame` node updates and live `tok/s`, TTFT, and total duration telemetry
- **Direct vs Reason Mode** — toggle `think: false` / `think: true` natively in the top bar
- **Multi-Turn Memory** — full per-chat conversation history persisted in `localStorage`
- **Minimal Dark Monochrome UI** — clean editorial layout, zero frameworks, zero external npm dependencies

## Quick Start

1. **Run Ollama + Cloudflare Tunnel in Google Colab (T4 GPU):**

```python
import os, re, subprocess, time, urllib.request, json

subprocess.run("apt-get update -qq && apt-get install -y -qq zstd pciutils", shell=True, check=True)
subprocess.run("curl -fsSL https://ollama.com/install.sh | sh", shell=True, check=True)
subprocess.run(
    "curl -fsSL -o /usr/local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 && chmod +x /usr/local/bin/cloudflared",
    shell=True,
    check=True,
)

env = os.environ.copy()
env["OLLAMA_HOST"] = "127.0.0.1:11434"
env["OLLAMA_FLASH_ATTENTION"] = "1"
env["OLLAMA_KV_CACHE_TYPE"] = "q8_0"
env["OLLAMA_KEEP_ALIVE"] = "30m"
subprocess.Popen(["ollama", "serve"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

for _ in range(30):
    try:
        urllib.request.urlopen("http://127.0.0.1:11434/api/tags", timeout=2)
        break
    except Exception:
        time.sleep(1)

MODEL = "huihui_ai/qwen3-abliterated:8b"
subprocess.run(["ollama", "pull", MODEL], check=True)

cf = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", "http://127.0.0.1:11434", "--http-host-header=localhost:11434", "--protocol", "http2", "--no-autoupdate"],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
)
for line in cf.stdout:
    m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
    if m:
        print("CLOUDFLARE_TUNNEL_URL:", m.group(0), flush=True)
        break
cf.wait()
```

2. **Start the localhost UI:**

```bash
node server.js
```

Open **http://localhost:3003**, click the bottom-left status bar to paste your `*.trycloudflare.com` URL whenever you restart Colab.
