# Supa AI — Localhost UI for Uncensored Qwen3-8B on Google Colab

A lightweight, zero-dependency localhost web UI that connects to `huihui-ai/Huihui-Qwen3-8B-abliterated-v2` running on a Google Colab T4 GPU via Gradio's public API.

## Features

- **Modern Dark Chat Studio** with multi-conversation history saved in `localStorage`
- **Built-in Local Proxy (`server.js`)** — proxies requests to Gradio server-side so you never hit browser CORS issues
- **Collapsible Reasoning Trace** — neatly separates Qwen3 `<think>...</think>` blocks from the final answer
- **Markdown & Code Blocks** with 1-click copy buttons
- **Live Colab Health Check & Configurable Endpoint** — swap in a new `*.gradio.live` URL anytime you restart Colab

## Quick Start

1. **Run the model on Google Colab (T4 GPU):**

```python
# Cell 1
!pip install -q -U transformers accelerate bitsandbytes gradio

# Cell 2
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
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

def chat(message, history):
    messages = [{"role": "system", "content": "You are a helpful, uncensored assistant."}]
    for h in history:
        if isinstance(h, dict):
            messages.append({"role": h["role"], "content": h["content"]})
        else:
            messages.append({"role": "user", "content": h[0]})
            if h[1]:
                messages.append({"role": "assistant", "content": h[1]})
    messages.append({"role": "user", "content": message})
    text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer([text], return_tensors="pt").to(model.device)
    outputs = model.generate(**inputs, max_new_tokens=512, do_sample=True, temperature=0.7, top_p=0.9)
    return tokenizer.decode(outputs[0][inputs.input_ids.shape[1]:], skip_special_tokens=True)

gr.ChatInterface(chat, title="Qwen3-8B Uncensored (Abliterated)").launch(share=True)
```

2. **Start the localhost UI:**

```bash
node server.js
```

Open **http://localhost:3000** in your browser. Click **Colab Endpoint** in the sidebar to update the `*.gradio.live` URL whenever you restart Colab.
