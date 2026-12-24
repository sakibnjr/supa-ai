import { AGENT_TOOLS, executeTool } from "./tools.ts";
import { CODING_TOOLS, executeCodingTool } from "./coding-tools.ts";
import { formatMemoryContext } from "./memory.ts";
import { canAutoApprove, classifyRisk, rememberApproval, type PermissionMode } from "./permissions.ts";
import { compactSessionMessages, type SessionMessage } from "./session.ts";
import type { AgentStreamEvent, ChatMessage, ToolCall } from "./types.ts";

const MAX_AGENT_STEPS = 15;

export const ALL_TOOLS = [...CODING_TOOLS, ...AGENT_TOOLS];

const CODING_SYSTEM_PROMPT = `You are Supa AI, a powerful autonomous coding agent running locally (like Codex / Claude Code).
You operate directly on the user's project filesystem and can run shell commands, edit files with patches, and use git.

CAPABILITIES:
- shell: run any bash command (build, test, npm, git, etc.)
- read_project_file / write_project_file / apply_patch: read, write, and precisely edit project files
- revert_file: undo the last change to a file
- list_project_files / glob / grep: explore and search the codebase
- git_status / git_diff / git_log / git_commit / git_branch: full git integration
- run_tests: run the project's test suite
- Plus web search, image generation, memory, tasks, and more

RULES:
- When editing files, prefer apply_patch with SEARCH/REPLACE blocks for precise edits. Use write_project_file only for new files or full rewrites.
- Always read a file with read_project_file before patching it, so your SEARCH block matches exactly.
- After making changes, run git_diff to show what changed, and run_tests to verify nothing broke.
- Be proactive: explore the codebase with glob/grep before making changes.
- Never end your message with "Let me check..." — always deliver the complete final answer.
- When the user asks to commit, use git_commit with a clear message.
- Report what you did clearly and concisely at the end.`;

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

function extractThinkingAndReply(text: string): { thinking: string; reply: string; isThinking: boolean } {
  const openIdx = text.search(/<think>/i);
  if (openIdx === -1) {
    return { thinking: "", reply: text.replace(/<\/think>/gi, "").trim(), isThinking: false };
  }
  const afterOpen = text.slice(openIdx + 7);
  const closeIdx = afterOpen.search(/<\/think>/i);
  if (closeIdx !== -1) {
    return {
      thinking: afterOpen.slice(0, closeIdx).trim(),
      reply: [text.slice(0, openIdx).trim(), afterOpen.slice(closeIdx + 8).trim()].filter(Boolean).join("\n\n").trim(),
      isThinking: false,
    };
  }
  return { thinking: afterOpen.trim(), reply: text.slice(0, openIdx).trim(), isThinking: true };
}

interface OllamaTurnResult {
  reply: string;
  thinking: string;
  isThinking: boolean;
  toolCalls: ToolCall[];
  tokensPerSec: number | null;
}

async function streamSingleTurn(
  endpoint: string,
  model: string,
  messages: ChatMessage[],
  enableThinking: boolean,
  tools: typeof ALL_TOOLS,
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
  if (tools.length > 0) body.tools = tools;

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
    try { obj = JSON.parse(trimmed) as Record<string, unknown>; } catch { return; }
    if (typeof obj.error === "string") throw new Error(obj.error);
    const msg = (obj.message || {}) as Record<string, unknown>;
    if (Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls as ToolCall[]) {
        if (tc?.function?.name) toolCalls.push(tc);
      }
    }
    let changed = false;
    if (typeof msg.thinking === "string" && msg.thinking.length > 0) {
      if (!getFirstTokenAt()) setFirstTokenAt(Date.now());
      accThinking += msg.thinking;
      changed = true;
    }
    if (typeof msg.content === "string" && msg.content.length > 0) {
      if (!getFirstTokenAt()) setFirstTokenAt(Date.now());
      accReply += msg.content;
      changed = true;
    }
    if (changed && toolCalls.length === 0) {
      let ft = accThinking, fr = accReply, it = Boolean(accThinking && !accReply);
      if (!accThinking && /<think>/i.test(accReply)) {
        const p = extractThinkingAndReply(accReply);
        ft = p.thinking; fr = p.reply; it = p.isThinking;
      }
      emit({ type: "delta", reply: fr, thinking: ft, isThinking: it, ttftMs: getFirstTokenAt() ? getFirstTokenAt()! - startedAt : null, durationMs: Date.now() - startedAt });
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

  let ft = accThinking, fr = accReply, it = Boolean(accThinking && !accReply);
  if (!accThinking && /<think>/i.test(accReply)) {
    const p = extractThinkingAndReply(accReply);
    ft = p.thinking; fr = p.reply; it = p.isThinking;
  }
  return { reply: fr, thinking: ft, isThinking: it, toolCalls, tokensPerSec };
}

export interface CodingAgentOptions {
  permissionMode: PermissionMode;
  enableThinking: boolean;
  enableTools?: boolean;
  systemPrompt?: string;
  history?: SessionMessage[];
  compactThreshold?: number;
  onPermissionRequest?: (toolName: string, args: Record<string, unknown>, risk: string, reason: string) => Promise<boolean>;
}

async function executeToolWithPermission(
  name: string,
  args: Record<string, unknown>,
  options: CodingAgentOptions,
  onProgress?: (p: number, s: string) => void
): Promise<{ ok: boolean; output: string; durationMs: number; skipped?: boolean }> {
  const { risk, reason } = classifyRisk(name, args);

  if (!canAutoApprove(name, args, options.permissionMode)) {
    if (options.onPermissionRequest) {
      const approved = await options.onPermissionRequest(name, args, risk, reason);
      if (!approved) {
        return { ok: false, output: `Permission denied by user for ${name} (${risk}: ${reason})`, durationMs: 0, skipped: true };
      }
      rememberApproval(name, args);
    } else {
      return { ok: false, output: `Permission required for ${name} (${risk}: ${reason}) but no approval handler configured`, durationMs: 0, skipped: true };
    }
  }

  const codingToolNames = new Set(CODING_TOOLS.map((t) => t.function.name));
  if (codingToolNames.has(name)) {
    return executeCodingTool(name, args, onProgress);
  }
  return executeTool(name, args, onProgress);
}

export async function runCodingAgentStream(
  message: string,
  endpoint: string,
  model: string,
  options: CodingAgentOptions,
  emit: (event: AgentStreamEvent) => void,
  signal: AbortSignal
): Promise<void> {
  const startedAt = Date.now();
  let firstTokenAt: number | null = null;
  const seenToolCalls = new Set<string>();

  let messages: ChatMessage[] = [
    { role: "system", content: (options.systemPrompt?.trim() || CODING_SYSTEM_PROMPT) + formatMemoryContext() },
  ];

  // Add history with compaction
  if (options.history && options.history.length > 0) {
    const threshold = options.compactThreshold || 12;
    const { compacted } = compactSessionMessages(options.history, Math.min(6, threshold));
    for (const m of compacted) {
      if (m.role === "user" || m.role === "assistant") {
        messages.push({ role: m.role, content: m.content });
      } else if (m.role === "system" && m.content.startsWith("Previous conversation summary")) {
        // Append compaction summary to system prompt
        messages[0] = { role: "system", content: messages[0].content + "\n\n" + m.content };
      }
    }
  }
  messages.push({ role: "user", content: message });

  let totalToolCalls = 0;
  let lastReply = "";
  let lastThinking = "";
  let lastTokPerSec: number | null = null;

  const useTools = options.enableTools !== false;
  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    const toolsThisStep = useTools && step < MAX_AGENT_STEPS - 1 ? ALL_TOOLS : [];

    const turn = await streamSingleTurn(
      endpoint, model, messages, options.enableThinking, toolsThisStep, startedAt,
      () => firstTokenAt, (t) => { firstTokenAt = t; }, emit, signal
    );

    lastReply = turn.reply;
    lastThinking = turn.thinking;
    if (turn.tokensPerSec !== null) lastTokPerSec = turn.tokensPerSec;

    if (!turn.toolCalls.length) break;

    messages.push({ role: "assistant", content: turn.reply || "", tool_calls: turn.toolCalls });

    // Deduplicate
    const uniqueCalls: ToolCall[] = [];
    for (const call of turn.toolCalls) {
      const args = parseToolArgs(call.function.arguments);
      const sig = `${call.function.name}:${JSON.stringify(args)}`;
      if (seenToolCalls.has(sig)) {
        messages.push({ role: "tool", tool_name: call.function.name, content: "Duplicate tool call skipped. Provide your final answer directly." });
        continue;
      }
      seenToolCalls.add(sig);
      uniqueCalls.push(call);
    }

    if (uniqueCalls.length === 0) break;

    // Execute tools — parallel if >1, sequential if 1
    if (uniqueCalls.length === 1) {
      const call = uniqueCalls[0];
      const toolId = call.id || `tool_${Date.now()}_${totalToolCalls}`;
      const toolName = call.function.name;
      const toolArgs = parseToolArgs(call.function.arguments);
      totalToolCalls++;

      emit({ type: "tool_start", id: toolId, name: toolName, args: toolArgs });
      const result = await executeToolWithPermission(toolName, toolArgs, options, (p, s) => {
        emit({ type: "tool_progress", id: toolId, name: toolName, percent: p, stage: s });
      });
      emit({ type: "tool_end", id: toolId, name: toolName, args: toolArgs, ok: result.ok, output: result.output, durationMs: result.durationMs });
      messages.push({ role: "tool", tool_name: toolName, content: result.output });
    } else {
      // PARALLEL execution
      const results = await Promise.all(
        uniqueCalls.map(async (call) => {
          const toolId = call.id || `tool_${Date.now()}_${totalToolCalls}`;
          const toolName = call.function.name;
          const toolArgs = parseToolArgs(call.function.arguments);
          totalToolCalls++;

          emit({ type: "tool_start", id: toolId, name: toolName, args: toolArgs });
          const result = await executeToolWithPermission(toolName, toolArgs, options, (p, s) => {
            emit({ type: "tool_progress", id: toolId, name: toolName, percent: p, stage: s });
          });
          emit({ type: "tool_end", id: toolId, name: toolName, args: toolArgs, ok: result.ok, output: result.output, durationMs: result.durationMs });
          return { role: "tool" as const, tool_name: toolName, content: result.output };
        })
      );
      for (const r of results) {
        messages.push({ role: "tool", tool_name: r.tool_name, content: r.content });
      }
    }
  }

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
}
