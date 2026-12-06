import { AGENT_TOOLS, executeTool } from "./tools.ts";
import { formatMemoryContext } from "./memory.ts";
import type {
  AgentStreamEvent,
  AgentStreamRequest,
  ChatMessage,
  ToolCall,
} from "./types.ts";

const MAX_AGENT_STEPS = 15;

const DEFAULT_SYSTEM_PROMPT = `You are Supa AI, a capable, direct, autonomous AI agent running on Qwen3.6-35B-A3B (Abliterated).
You have access to 23 real tools:
- Image & Telemetry: generate_image (model="flux2-klein" for natural/photorealistic, model="chroma" for uncensored/artistic), get_colab_status
- Web & HTTP: web_search, fetch_url, http_request (GET/POST/PUT/PATCH/DELETE/HEAD to public URLs)
- Defensive Audits: audit_security_headers, dns_tls_check, analyze_code
- Code & Data: run_code, summarize_csv, query_json
- Workspace Files (sandboxed to agent_workspace/): write_file, read_file, list_files, search_files, move_file, delete_file
- Planning, Tasks & Memory: create_plan (create/list/advance/complete/delete), manage_tasks, save_memory, recall_memory, delete_memory, get_current_time
Rules:
- When a user asks to generate, create, draw, or render an image, ALWAYS call generate_image and include the exact returned Markdown image ![...](/api/images/...) in your final reply.
- When a user asks about GPU, VRAM, compute units, or runtime status, ALWAYS call get_colab_status.
- When a user asks for current info, HTTP/URL requests, security header/TLS audits, code review, JSON/CSV analysis, math/code verification, workspace files, multi-step plans, tasks, or memory, ACTUALLY call the appropriate tool instead of guessing.
- Never repeat an identical tool call that already failed or timed out. If a URL is unreachable, report that clearly and summarize any fallback findings from web_search.
- Never end your message with "Let me check..." or "Let's try to fetch..." — always deliver the complete final answer directly.`;

export function extractThinkingAndReply(text: string): {
  thinking: string;
  reply: string;
  isThinking: boolean;
} {
  const openIdx = text.search(/<think>/i);
  if (openIdx === -1) {
    return {
      thinking: "",
      reply: text.replace(/<\/think>/gi, "").trim(),
      isThinking: false,
    };
  }
  const afterOpen = text.slice(openIdx + 7);
  const closeIdx = afterOpen.search(/<\/think>/i);
  if (closeIdx !== -1) {
    const thinking = afterOpen.slice(0, closeIdx).trim();
    const beforeOpen = text.slice(0, openIdx).trim();
    const afterClose = afterOpen.slice(closeIdx + 8).trim();
    return {
      thinking,
      reply: [beforeOpen, afterClose].filter(Boolean).join("\n\n").trim(),
      isThinking: false,
    };
  }
  return {
    thinking: afterOpen.trim(),
    reply: text.slice(0, openIdx).trim(),
    isThinking: true,
  };
}

function parseToolArgs(raw: Record<string, unknown> | string): Record<string, unknown> {
  if (raw && typeof raw === "object") return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return {};
}

interface OllamaTurnResult {
  reply: string;
  thinking: string;
  isThinking: boolean;
  toolCalls: ToolCall[];
  tokensPerSec: number | null;
}

function selectRelevantTools(message: string): typeof AGENT_TOOLS {
  const text = message.toLowerCase();
  const matched = new Set<string>();

  if (/\b(image|photo|picture|draw|paint|render|illustration|portrait|wallpaper|logo|chobi|pic|chroma|flux)\b/i.test(text)) {
    matched.add("generate_image");
  }
  if (/https?:\/\/|\b(url|website|webpage|site|link|fetch|scrape|read page|api|http|post|put|patch|request|endpoint)\b/i.test(text)) {
    matched.add("fetch_url");
    matched.add("http_request");
    matched.add("audit_security_headers");
    matched.add("dns_tls_check");
  }
  if (/\b(search|google|latest|news|today|current|price|weather|who is|what is the latest|find online|web)\b/i.test(text)) {
    matched.add("web_search");
    matched.add("fetch_url");
  }
  if (/\b(header|headers|hsts|csp|ssl|tls|dns|spf|dmarc|certificate|audit|security|harden)\b/i.test(text)) {
    matched.add("audit_security_headers");
    matched.add("dns_tls_check");
    matched.add("analyze_code");
  }
  if (/\b(run|execute|calculate|compute|math|fibonacci|benchmark|script|js|javascript|node)\b/i.test(text)) {
    matched.add("run_code");
    matched.add("analyze_code");
  }
  if (/\b(file|files|workspace|save to|write|read|csv|txt|json|folder|list files|grep|find in|search files|delete file|remove file|move|rename|query)\b/i.test(text)) {
    matched.add("write_file");
    matched.add("read_file");
    matched.add("list_files");
    matched.add("search_files");
    matched.add("delete_file");
    matched.add("move_file");
    matched.add("summarize_csv");
    matched.add("query_json");
    matched.add("analyze_code");
  }
  if (/\b(plan|plans|roadmap|steps|milestone|advance|complete plan)\b/i.test(text)) {
    matched.add("create_plan");
  }
  if (/\b(task|tasks|todo|to-do|remind|checklist)\b/i.test(text)) {
    matched.add("manage_tasks");
  }
  if (/\b(remember|memory|recall|forget|delete memory|my name|prefer)\b/i.test(text)) {
    matched.add("save_memory");
    matched.add("recall_memory");
    matched.add("delete_memory");
  }
  if (/\b(time|date|day|clock|koyta|tarikh)\b/i.test(text)) {
    matched.add("get_current_time");
  }
  if (/\b(gpu|vram|colab|kaggle|compute unit|cu|ram|uptime|status)\b/i.test(text)) {
    matched.add("get_colab_status");
  }

  if (matched.size === 0) {
    return [];
  }
  return AGENT_TOOLS.filter((t) => matched.has(t.function.name));
}

async function streamSingleOllamaTurn(
  endpoint: string,
  model: string,
  messages: ChatMessage[],
  enableThinking: boolean,
  toolsForTurn: typeof AGENT_TOOLS,
  startedAt: number,
  getFirstTokenAt: () => number | null,
  setFirstTokenAt: (t: number) => void,
  emit: (event: AgentStreamEvent) => void,
  signal: AbortSignal
): Promise<OllamaTurnResult> {
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    think: Boolean(enableThinking),
    keep_alive: "60m",
    options: {
      num_ctx: 8192,
      temperature: 0.7,
      top_p: 0.9,
      num_predict: 1200,
    },
  };

  if (toolsForTurn.length > 0) {
    body.tools = toolsForTurn;
  }

  const upstream = await fetch(`${endpoint}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify(body),
  });

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => "");
    throw new Error(`Ollama error (${upstream.status}): ${errText.slice(0, 200)}`);
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accReply = "";
  let accThinking = "";
  const toolCalls: ToolCall[] = [];
  let tokensPerSec: number | null = null;

  const processLine = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }

    if (typeof obj.error === "string") {
      throw new Error(obj.error);
    }

    const msg = (obj.message || {}) as Record<string, unknown>;

    if (Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls as ToolCall[]) {
        if (tc?.function?.name) {
          toolCalls.push(tc);
        }
      }
    }

    let emittedChange = false;
    if (typeof msg.thinking === "string" && msg.thinking.length > 0) {
      if (!getFirstTokenAt()) setFirstTokenAt(Date.now());
      accThinking += msg.thinking;
      emittedChange = true;
    }
    if (typeof msg.content === "string" && msg.content.length > 0) {
      if (!getFirstTokenAt()) setFirstTokenAt(Date.now());
      accReply += msg.content;
      emittedChange = true;
    }

    if (emittedChange && toolCalls.length === 0) {
      let finalThinking = accThinking;
      let finalReply = accReply;
      let isThinking = Boolean(accThinking && !accReply);
      if (!accThinking && /<think>/i.test(accReply)) {
        const parsed = extractThinkingAndReply(accReply);
        finalThinking = parsed.thinking;
        finalReply = parsed.reply;
        isThinking = parsed.isThinking;
      }
      emit({
        type: "delta",
        reply: finalReply,
        thinking: finalThinking,
        isThinking,
        ttftMs: getFirstTokenAt() ? getFirstTokenAt()! - startedAt : null,
        durationMs: Date.now() - startedAt,
      });
    }

    if (obj.done === true && typeof obj.eval_count === "number" && typeof obj.eval_duration === "number" && obj.eval_duration > 0) {
      tokensPerSec = Number((obj.eval_count / (obj.eval_duration / 1e9)).toFixed(1));
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) processLine(line);
  }
  if (buffer.trim()) processLine(buffer.trim());

  let finalThinking = accThinking;
  let finalReply = accReply;
  let isThinking = Boolean(accThinking && !accReply);
  if (!accThinking && /<think>/i.test(accReply)) {
    const parsed = extractThinkingAndReply(accReply);
    finalThinking = parsed.thinking;
    finalReply = parsed.reply;
    isThinking = parsed.isThinking;
  }

  return {
    reply: finalReply,
    thinking: finalThinking,
    isThinking,
    toolCalls,
    tokensPerSec,
  };
}

function detectDirectImageRequest(
  message: string
): { prompt: string; model: "chroma" | "flux2-klein"; width: number; height: number } | null {
  const trimmed = message.trim();
  const isImageIntent =
    /^(please\s+)?(generate|create|draw|make|render|paint|design)\b[\s\S]{0,60}\b(image|photo|picture|pic|illustration|portrait|wallpaper|art|logo)\b/i.test(trimmed) ||
    /\b(using|with)\s+(chroma|flux|flux2|klein)\b/i.test(trimmed) ||
    /\b(chobi|image|photo)\s+(banao|baniye|generate|create|dao)\b/i.test(trimmed);
  if (!isImageIntent) return null;
  const model: "chroma" | "flux2-klein" = /\b(chroma|uncensored|anime|stylized|artistic|nsfw)\b/i.test(trimmed)
    ? "chroma"
    : "flux2-klein";
  const wantHd = /\b(hd|high[\s-]?res|high[\s-]?resolution|4k|1024|ultra[\s-]?hd)\b/i.test(trimmed);
  const size = wantHd ? 1024 : 768;
  return { prompt: trimmed, model, width: size, height: size };
}

export async function runAgentStream(
  req: AgentStreamRequest,
  endpoint: string,
  model: string,
  emit: (event: AgentStreamEvent) => void,
  signal: AbortSignal
): Promise<void> {
  const startedAt = Date.now();
  let firstTokenAt: number | null = null;
  const enableTools = req.enableTools !== false;
  const enableThinking = Boolean(req.enableThinking);

  // Instant direct image fast-path: skips loading 23GB Qwen3.6-35B just to call generate_image
  if (enableTools) {
    const directImg = detectDirectImageRequest(req.message);
    if (directImg) {
      const toolId = `img_${Date.now()}`;
      const toolArgs = {
        prompt: directImg.prompt,
        model: directImg.model,
        width: directImg.width,
        height: directImg.height,
      };
      emit({ type: "tool_start", id: toolId, name: "generate_image", args: toolArgs });
      const result = await executeTool("generate_image", toolArgs, (percent, stage) => {
        emit({ type: "tool_progress", id: toolId, name: "generate_image", percent, stage });
      });
      emit({
        type: "tool_end",
        id: toolId,
        name: "generate_image",
        args: toolArgs,
        ok: result.ok,
        output: result.output,
        durationMs: result.durationMs,
      });
      const imgMatch = result.output.match(/!\[[^\]]*\]\(\/api\/images\/[a-zA-Z0-9._-]+\.(?:png|webp)\)/);
      const reply = result.ok && imgMatch ? imgMatch[0] : result.output;
      emit({
        type: "delta",
        reply,
        thinking: "",
        isThinking: false,
        ttftMs: Date.now() - startedAt,
        durationMs: Date.now() - startedAt,
      });
      emit({
        type: "done",
        reply,
        thinking: "",
        truncatedThinking: false,
        ttftMs: Date.now() - startedAt,
        durationMs: Date.now() - startedAt,
        tokensPerSec: null,
        toolCount: 1,
      });
      return;
    }
  }

  const customSystem = req.systemPrompt?.trim();
  const baseSystem = customSystem || DEFAULT_SYSTEM_PROMPT;
  const memoryBlock = enableTools ? formatMemoryContext() : "";

  const messages: ChatMessage[] = [
    { role: "system", content: baseSystem + memoryBlock },
  ];

  if (Array.isArray(req.history)) {
    for (const m of req.history.slice(-20)) {
      if (m && (m.role === "user" || m.role === "assistant") && m.content) {
        messages.push({ role: m.role, content: String(m.content) });
      }
    }
  }
  messages.push({ role: "user", content: req.message });

  let totalToolCalls = 0;
  let lastReply = "";
  let lastThinking = "";
  let lastIsThinking = false;
  let lastTokPerSec: number | null = null;
  const seenToolCalls = new Set<string>();

  const selectedTools = enableTools ? selectRelevantTools(req.message) : [];

  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    const toolsThisStep = step < MAX_AGENT_STEPS - 1 ? selectedTools : [];

    const turn = await streamSingleOllamaTurn(
      endpoint,
      model,
      messages,
      enableThinking,
      toolsThisStep,
      startedAt,
      () => firstTokenAt,
      (t) => { firstTokenAt = t; },
      emit,
      signal
    );

    lastReply = turn.reply;
    lastThinking = turn.thinking;
    lastIsThinking = turn.isThinking;
    if (turn.tokensPerSec !== null) lastTokPerSec = turn.tokensPerSec;

    if (!turn.toolCalls.length) {
      break;
    }

    messages.push({
      role: "assistant",
      content: turn.reply || "",
      tool_calls: turn.toolCalls,
    });

    for (const call of turn.toolCalls) {
      const toolId = call.id || `tool_${Date.now()}_${totalToolCalls}`;
      const toolName = call.function.name;
      const toolArgs = parseToolArgs(call.function.arguments);
      const signature = `${toolName}:${JSON.stringify(toolArgs)}`;

      if (seenToolCalls.has(signature)) {
        messages.push({
          role: "tool",
          tool_name: toolName,
          content: "Duplicate tool call skipped: you already ran this exact call earlier in this turn. Provide your final answer directly using the information you already have.",
        });
        continue;
      }
      seenToolCalls.add(signature);
      totalToolCalls += 1;

      emit({
        type: "tool_start",
        id: toolId,
        name: toolName,
        args: toolArgs,
      });

      const result = await executeTool(toolName, toolArgs, (percent, stage) => {
        emit({
          type: "tool_progress",
          id: toolId,
          name: toolName,
          percent,
          stage,
        });
      });

      emit({
        type: "tool_end",
        id: toolId,
        name: toolName,
        args: toolArgs,
        ok: result.ok,
        output: result.output,
        durationMs: result.durationMs,
      });

      messages.push({
        role: "tool",
        tool_name: toolName,
        content: result.output,
      });

      // Fast path: if generate_image succeeded as the sole tool, return the image immediately
      // without forcing a ~60s 35B LLM reload into VRAM just to echo the markdown link.
      if (toolName === "generate_image" && result.ok && turn.toolCalls.length === 1) {
        const imgMatch = result.output.match(/!\[[^\]]*\]\(\/api\/images\/[a-zA-Z0-9._-]+\.(?:png|webp)\)/);
        if (imgMatch) {
          lastReply = imgMatch[0];
          emit({
            type: "delta",
            reply: lastReply,
            thinking: "",
            isThinking: false,
            ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
            durationMs: Date.now() - startedAt,
          });
          emit({
            type: "done",
            reply: lastReply,
            thinking: lastThinking,
            truncatedThinking: false,
            ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
            durationMs: Date.now() - startedAt,
            tokensPerSec: lastTokPerSec,
            toolCount: totalToolCalls,
          });
          return;
        }
      }
    }
  }

  emit({
    type: "done",
    reply: lastReply,
    thinking: lastThinking,
    truncatedThinking: lastIsThinking && !lastReply,
    ttftMs: firstTokenAt ? firstTokenAt - startedAt : null,
    durationMs: Date.now() - startedAt,
    tokensPerSec: lastTokPerSec,
    toolCount: totalToolCalls,
  });
}
