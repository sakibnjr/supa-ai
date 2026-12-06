# Supa AI — Localhost UI for Uncensored Qwen3-8B on Google Colab

A lightweight, zero-dependency localhost web UI that connects to `huihui-ai/Huihui-Qwen3-8B-abliterated-v2` running on a Google Colab T4 GPU via Gradio's streaming API.

## Features

- **Real-Time Token Streaming (SSE)** — streams responses live from Google Colab to localhost (`TextIteratorStreamer` → Node SSE proxy → browser)
- **⚡ Fast vs 🧠 Think Mode Toggle** — skip slow `<think>` tokens for instant answers, or toggle Thinking Mode on when you want step-by-step reasoning
- **Clean Reasoning Trace** — safely parses both complete and truncated `<think>...</think>` blocks into a collapsible drawer (never leaks raw `<think>` tags)
- **Warm Keep-Alive Latency Ping** — lightweight `HEAD` ping with color-coded latency badge and auto-refresh
- **Multi-Chat History & Markdown** — persisted in `localStorage` with syntax-styled code blocks and 1-click copy buttons

## Quick Start

1. **Run the streaming model server on Google Colab (T4 GPU):**

```python
# Cell 1
!pip install -q -U transformers accelerate bitsandbytes gradio

# Cell 2
import torch
from threading import Thread
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, TextIteratorStreamer
import gradio as gr

model_id = "huihui-ai/Huihui-Qwen3-8B-abliterated-v2"

bnb_config = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_compute_dtype=torch.float16,
    bnb_4bit_use_double_quant=True,
)

tokenizer = AutoTokenizer.from_pretrained(model_id)
model = AutoModelForCausalLM.from_pretrained(
    model_id,
    quantization_config=bnb_config,
    device_map="auto",
)

def chat(message, history, enable_thinking=False):
    messages = [{"role": "system", "content": "You are a helpful, direct, uncensored assistant."}]
    for h in history:
        if isinstance(h, dict):
            messages.append({"role": h["role"], "content": h["content"]})
        else:
            messages.append({"role": "user", "content": h[0]})
            if h[1]:
                messages.append({"role": "assistant", "content": h[1]})
    messages.append({"role": "user", "content": message})

    text = tokenizer.apply_chat_template(
        messages,
        tokenize=False,
        add_generation_prompt=True,
        enable_thinking=bool(enable_thinking),
    )
    inputs = tokenizer([text], return_tensors="pt").to(model.device)
    streamer = TextIteratorStreamer(tokenizer, skip_prompt=True, skip_special_tokens=True)

    thread = Thread(
        target=model.generate,
        kwargs=dict(
            **inputs,
            streamer=streamer,
            max_new_tokens=1024,
            do_sample=True,
            temperature=0.7,
            top_p=0.9,
        ),
    )
    thread.start()

    partial = ""
    for chunk in streamer:
        partial += chunk
        yield partial

gr.ChatInterface(
    chat,
    additional_inputs=[gr.Checkbox(value=False, label="Thinking Mode")],
    title="Qwen3-8B Uncensored (Fast Streaming)",
).launch(share=True)
```

2. **Start the localhost UI:**

```bash
node server.js
```

Open **http://localhost:3000** in your browser. Click **Colab Endpoint** in the sidebar to update the `*.gradio.live` URL whenever you restart Colab.
