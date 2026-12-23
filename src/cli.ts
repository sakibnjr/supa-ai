#!/usr/bin/env node
// Supa AI — Standalone TUI Coding Agent (Claude Code style)
// Full-screen terminal app. No web UI, no browser, no server.
// Usage: supa-ai  |  supa-ai -p "prompt"  |  supa-ai --resume <id>

import { loadConfig, saveConfig, getConfigPath, type PermissionMode, type SupaConfig } from "./config.ts";
import { describeMode, clearRememberedApprovals } from "./permissions.ts";
import { runCodingAgentStream, ALL_TOOLS } from "./coding-agent.ts";
import {
  createSession,
  loadSession,
  listSessions,
  deleteSession,
  addMessage,
  type Session,
  type SessionMessage,
} from "./session.ts";
import { Tui, ANSI } from "./tui.ts";
import { renderMarkdown, stripAnsi } from "./markdown.ts";
import type { AgentStreamEvent } from "./types.ts";

// ---------- State ----------
const state: {
  config: SupaConfig;
  session: Session | null;
  isGenerating: boolean;
  abortController: AbortController | null;
} = {
  config: loadConfig(),
  session: null,
  isGenerating: false,
  abortController: null,
};

let tui: Tui;

// ---------- Helpers ----------
function p(text: string, ...codes: string[]): string {
  return codes.join("") + text + ANSI.reset;
}

function headerText(): string {
  const mode = state.config.permissionMode;
  const modeColor = mode === "full" ? ANSI.brightRed : mode === "auto" ? ANSI.brightYellow : ANSI.brightGreen;
  return `${ANSI.brightCyan}${ANSI.bold} Supa AI ${ANSI.reset}${ANSI.gray}│${ANSI.reset} ${state.config.model} ${ANSI.gray}│${ANSI.reset} ${modeColor}${mode}${ANSI.reset} ${ANSI.gray}│${ANSI.reset} ${state.config.endpoint} ${ANSI.gray}│${ANSI.reset} ${state.session ? state.session.id.slice(0, 8) : "no-session"}`;
}

function statusText(): string {
  const parts = [
    `${ALL_TOOLS.length} tools`,
    state.isGenerating ? p("● generating", ANSI.brightYellow) : p("○ idle", ANSI.gray),
    `cwd: ${state.config.workingDirectory.length > 40 ? "..." + state.config.workingDirectory.slice(-37) : state.config.workingDirectory}`,
  ];
  return parts.join(`  ${ANSI.gray}│${ANSI.reset}  `);
}

function refreshChrome(): void {
  tui.setHeader(headerText());
  tui.setStatus(statusText());
}

// ---------- Slash commands ----------
interface SlashCommand {
  name: string;
  description: string;
  run: (args: string) => void;
}

const commands: SlashCommand[] = [
  { name: "help", description: "Show all commands", run: () => {
    const lines = [p("\n  Commands:", ANSI.bold)];
    for (const c of commands) {
      lines.push(`  ${p("/" + c.name, ANSI.brightCyan)}  ${p(c.description, ANSI.gray)}`);
    }
    tui.appendLines(lines);
  }},
  { name: "clear", description: "Clear messages", run: () => tui.clearMessages() },
  { name: "exit", description: "Quit", run: () => quit() },
  { name: "quit", description: "Quit", run: () => quit() },
  { name: "model", description: "Show/set model — /model <name>", run: (args) => {
    if (args.trim()) { state.config = saveConfig({ model: args.trim() }); tui.appendLines([p(`  Model → ${state.config.model}`, ANSI.brightGreen)]); }
    else tui.appendLines([p(`  Model: ${state.config.model}`, ANSI.brightCyan)]);
    refreshChrome();
  }},
  { name: "endpoint", description: "Show/set Ollama endpoint — /endpoint <url>", run: (args) => {
    if (args.trim()) { state.config = saveConfig({ endpoint: args.trim().replace(/\/+$/, "") }); tui.appendLines([p(`  Endpoint → ${state.config.endpoint}`, ANSI.brightGreen)]); }
    else tui.appendLines([p(`  Endpoint: ${state.config.endpoint}`, ANSI.brightCyan)]);
    refreshChrome();
  }},
  { name: "mode", description: "Set permission mode — /mode <read-only|auto|full>", run: (args) => {
    const m = args.trim().toLowerCase();
    if (!["read-only", "auto", "full"].includes(m)) { tui.appendLines([p("  Usage: /mode <read-only|auto|full>", ANSI.brightRed)]); return; }
    clearRememberedApprovals();
    state.config = saveConfig({ permissionMode: m as PermissionMode });
    tui.appendLines([p(`  Mode → ${describeMode(m as PermissionMode)}`, ANSI.brightGreen)]);
    refreshChrome();
  }},
  { name: "tools", description: "List all agent tools", run: () => {
    const lines = [p(`\n  ${ALL_TOOLS.length} tools:`, ANSI.bold)];
    for (const t of ALL_TOOLS) lines.push(`  ${p("• " + t.function.name, ANSI.brightCyan)} ${p(t.function.description.slice(0, 70), ANSI.gray)}`);
    tui.appendLines(lines);
  }},
  { name: "think", description: "Toggle thinking — /think [on|off]", run: (args) => {
    const v = args.trim().toLowerCase();
    const on = v === "on" ? true : v === "off" ? false : !state.config.enableThinking;
    state.config = saveConfig({ enableThinking: on });
    tui.appendLines([p(`  Thinking: ${on ? "ON" : "OFF"}`, on ? ANSI.brightGreen : ANSI.gray)]);
  }},
  { name: "new", description: "New session — /new [title]", run: (args) => {
    state.session = createSession(state.config.workingDirectory, args.trim() || undefined);
    tui.appendLines([p(`\n  New session: ${state.session.id} — ${state.session.title}`, ANSI.brightGreen)]);
    refreshChrome();
  }},
  { name: "sessions", description: "List saved sessions", run: () => {
    const ss = listSessions();
    if (!ss.length) { tui.appendLines([p("  No saved sessions.", ANSI.gray)]); return; }
    const lines = [p(`\n  Sessions (${ss.length}):`, ANSI.bold)];
    for (const s of ss.slice(0, 15)) {
      const active = state.session?.id === s.id ? p(" ●", ANSI.brightGreen) : "";
      lines.push(`  ${p("• " + s.id.slice(0, 12), ANSI.brightCyan)} ${p(s.title, ANSI.gray)}${active} ${p(`${s.messages.length} msgs`, ANSI.gray)}`);
    }
    tui.appendLines(lines);
  }},
  { name: "resume", description: "Resume session — /resume <id>", run: (args) => {
    const s = loadSession(args.trim());
    if (!s) { tui.appendLines([p(`  Not found: ${args.trim()}`, ANSI.brightRed)]); return; }
    state.session = s;
    tui.appendLines([p(`\n  Resumed: ${s.id} — ${s.title} (${s.messages.length} msgs)`, ANSI.brightGreen)]);
    refreshChrome();
  }},
  { name: "forget", description: "Delete session — /forget <id>", run: (args) => {
    tui.appendLines([deleteSession(args.trim()) ? p(`  Deleted ${args.trim()}`, ANSI.brightGreen) : p(`  Not found: ${args.trim()}`, ANSI.brightRed)]);
  }},
  { name: "config", description: "Show configuration", run: () => {
    tui.appendLines([
      p("\n  Configuration:", ANSI.bold),
      `  ${p("config file:", ANSI.gray)}  ${getConfigPath()}`,
      `  ${p("endpoint:", ANSI.gray)}     ${state.config.endpoint}`,
      `  ${p("model:", ANSI.gray)}        ${state.config.model}`,
      `  ${p("mode:", ANSI.gray)}         ${state.config.permissionMode}`,
      `  ${p("working dir:", ANSI.gray)}  ${state.config.workingDirectory}`,
      `  ${p("thinking:", ANSI.gray)}     ${state.config.enableThinking ? "on" : "off"}`,
      `  ${p("tools:", ANSI.gray)}        ${state.config.enableTools ? "on" : "off"} (${ALL_TOOLS.length})`,
    ]);
  }},
  { name: "cwd", description: "Show/set working dir — /cwd [path]", run: (args) => {
    if (args.trim()) { state.config = saveConfig({ workingDirectory: args.trim() }); tui.appendLines([p(`  cwd → ${args.trim()}`, ANSI.brightGreen)]); }
    else tui.appendLines([p(`  cwd: ${state.config.workingDirectory}`, ANSI.brightCyan)]);
    refreshChrome();
  }},
  { name: "status", description: "Check Ollama endpoint health", run: async () => {
    tui.appendLines([p("  Checking...", ANSI.gray)]);
    try {
      const t1 = Date.now();
      const res = await fetch(`${state.config.endpoint}/api/version`, { signal: AbortSignal.timeout(7000) });
      const ms = Date.now() - t1;
      const data = res.ok ? (await res.json()) as { version?: string } : null;
      tui.appendLines([res.ok ? p(`  ● ONLINE (${ms}ms, Ollama v${data?.version || "?"})`, ANSI.brightGreen) : p(`  HTTP ${res.status}`, ANSI.brightRed)]);
    } catch (e) {
      tui.appendLines([p(`  ● OFFLINE — ${e instanceof Error ? e.message : String(e)}`, ANSI.brightRed)]);
    }
  }},
  { name: "version", description: "Show version", run: () => tui.appendLines([p("\n  Supa AI v2.0.0 — standalone TUI coding agent", ANSI.brightCyan)]) },
];

function quit(): void {
  tui.appendLines([p("\n  Goodbye! 👋", ANSI.brightCyan)]);
  setTimeout(() => { tui.stop(); process.exit(0); }, 300);
}

// ---------- Permission prompt (inline in TUI) ----------
async function askPermission(toolName: string, args: Record<string, unknown>, risk: string, reason: string): Promise<boolean> {
  return new Promise((resolve) => {
    const riskColor = risk === "dangerous" ? ANSI.brightRed : risk === "caution" ? ANSI.brightYellow : ANSI.brightGreen;
    tui.appendLines([
      "",
      p("  ⚠ Permission required", ANSI.bold, riskColor),
      `  ${p("Tool:", ANSI.gray)}   ${p(toolName, ANSI.brightCyan)}`,
      `  ${p("Risk:", ANSI.gray)}   ${p(risk, riskColor)} — ${p(reason, ANSI.gray)}`,
      `  ${p("Args:", ANSI.gray)}   ${p(JSON.stringify(args).slice(0, 150), ANSI.gray)}`,
      "",
      p("  Allow? Type: ", ANSI.brightYellow) + p("yes", ANSI.brightGreen) + " / " + p("no", ANSI.brightRed) + " / " + p("always", ANSI.brightCyan) + "  then Enter",
    ]);
    pendingPermission = { resolve };
  });
}

let pendingPermission: { resolve: (v: boolean) => void } | null = null;

// ---------- Message rendering ----------
function renderUserMessage(text: string): string[] {
  const lines = renderMarkdown(text, { width: tui ? Math.min(tui["width"] || 80, 100) - 4 : 76 });
  return ["", p("  ┃ USER", ANSI.bold, ANSI.brightBlue), ...lines.map((l) => `  ${l}`)];
}

function renderAssistantMessage(text: string): string[] {
  const w = (tui && (tui as unknown as { width: number }).width) || 80;
  const lines = renderMarkdown(text, { width: Math.min(w - 4, 120) });
  return [p("  ┃ ASSISTANT", ANSI.bold, ANSI.brightMagenta), ...lines.map((l) => `  ${l}`)];
}

function renderToolStart(name: string, args: Record<string, unknown>): string[] {
  const preview = JSON.stringify(args).slice(0, 120);
  return [p(`  🔧 ${name}`, ANSI.brightMagenta) + p(` ${preview}${JSON.stringify(args).length > 120 ? "..." : ""}`, ANSI.gray)];
}

function renderToolEnd(name: string, ok: boolean, durationMs: number, output: string): string[] {
  const icon = ok ? p("✓", ANSI.brightGreen) : p("✗", ANSI.brightRed);
  const lines = [`  ${icon} ${p(name, ANSI.brightCyan)} ${p(`(${durationMs}ms)`, ANSI.gray)}`];
  if (!ok) {
    const errLines = stripAnsi(output).split("\n").slice(0, 5);
    for (const el of errLines) lines.push(p(`    ${el.slice(0, 100)}`, ANSI.brightRed));
  }
  return lines;
}

// ---------- Send message ----------
async function sendMessage(text: string): Promise<void> {
  if (state.isGenerating) {
    tui.appendLines([p("  Already generating. Ctrl+C to stop.", ANSI.brightYellow)]);
    return;
  }

  // Handle slash commands
  if (text.startsWith("/")) {
    const parts = text.slice(1).split(/\s+/);
    const cmd = commands.find((c) => c.name === parts[0].toLowerCase());
    if (cmd) {
      // Check for pending permission answer
      if (pendingPermission && ["yes", "y", "no", "n", "always", "a"].includes(parts[0].toLowerCase())) {
        const ans = parts[0].toLowerCase();
        const approved = ans === "yes" || ans === "y" || ans === "always" || ans === "a";
        pendingPermission.resolve(approved);
        pendingPermission = null;
        tui.appendLines([p(`  → ${approved ? "allowed" : "denied"}`, approved ? ANSI.brightGreen : ANSI.brightRed)]);
        return;
      }
      cmd.run(parts.slice(1).join(" "));
      return;
    } else {
      tui.appendLines([p(`  Unknown command: ${text}. Type /help`, ANSI.brightRed)]);
      return;
    }
  }

  if (!state.session) {
    state.session = createSession(state.config.workingDirectory);
  }

  state.isGenerating = true;
  state.abortController = new AbortController();
  refreshChrome();

  addMessage(state.session, { role: "user", content: text, timestamp: new Date().toISOString() });
  tui.appendLines(renderUserMessage(text));

  // Streaming assistant placeholder
  let streamedLines: string[] = [];
  let fullReply = "";
  let toolCount = 0;

  const flushStream = (): void => {
    if (fullReply) {
      const rendered = renderAssistantMessage(fullReply);
      tui.appendLines(rendered);
    }
  };

  const emit = (event: AgentStreamEvent): void => {
    switch (event.type) {
      case "tool_start":
        tui.appendLines(renderToolStart(event.name, event.args));
        break;
      case "tool_progress":
        // Could update a progress line — keep simple
        break;
      case "tool_end":
        tui.appendLines(renderToolEnd(event.name, event.ok, event.durationMs, event.output));
        break;
      case "delta":
        fullReply = event.reply;
        break;
      case "done":
        fullReply = event.reply;
        toolCount = event.toolCount;
        flushStream();
        break;
      case "error":
        tui.appendLines([p(`\n  Error: ${event.error}`, ANSI.brightRed)]);
        break;
    }
  };

  tui.startSpinner("thinking");
  try {
    await runCodingAgentStream(
      text,
      state.config.endpoint,
      state.config.model,
      {
        permissionMode: state.config.permissionMode,
        enableThinking: state.config.enableThinking,
        history: state.session.messages.slice(0, -1),
        compactThreshold: state.config.compactThreshold,
        onPermissionRequest: askPermission,
      },
      emit,
      state.abortController.signal
    );
    if (fullReply.trim() || toolCount > 0) {
      addMessage(state.session, {
        role: "assistant",
        content: fullReply || "(tool calls only)",
        timestamp: new Date().toISOString(),
        toolCalls: toolCount,
      });
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      tui.appendLines([p("\n  Stopped.", ANSI.brightYellow)]);
    } else {
      tui.appendLines([p(`\n  Error: ${err instanceof Error ? err.message : String(err)}`, ANSI.brightRed)]);
    }
  } finally {
    tui.stopSpinner();
    state.isGenerating = false;
    state.abortController = null;
    refreshChrome();
    tui.appendLines([""]);
  }
}

// ---------- Non-TTY fallback (piped stdin / CI / one-shot) ----------
async function runNonTty(args: string[], promptIdx: number): Promise<void> {
  const readline = await import("node:readline");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  console.log(`Supa AI v2.0.0 — ${state.config.model} @ ${state.config.endpoint} [${state.config.permissionMode}] — ${ALL_TOOLS.length} tools`);
  console.log("Type /help for commands, /exit to quit.\n");

  const ask = (): Promise<void> => new Promise((resolve) => {
    rl.question("supa ❯ ", async (line) => {
      const text = line.trim();
      if (text === "/exit" || text === "/quit") { rl.close(); process.exit(0); }
      if (text) await sendMessageNonTty(text);
      resolve();
    });
  });

  // One-shot mode
  if (promptIdx !== -1 && args[promptIdx + 1]) {
    const oneShot = args.slice(promptIdx + 1).join(" ");
    await sendMessageNonTty(oneShot);
    if (state.session) {
      const last = state.session.messages[state.session.messages.length - 1];
      if (last?.role === "assistant") process.stdout.write("\n" + stripAnsi(last.content) + "\n");
    }
    process.exit(0);
  }

  // Interactive piped mode
  rl.on("line", async (line) => {
    const text = line.trim();
    if (!text) return;
    if (text === "/exit" || text === "/quit") { rl.close(); process.exit(0); }
    await sendMessageNonTty(text);
    rl.prompt();
  });
  rl.prompt();
}

async function sendMessageNonTty(text: string): Promise<void> {
  if (text.startsWith("/")) {
    const parts = text.slice(1).split(/\s+/);
    const cmd = commands.find((c) => c.name === parts[0].toLowerCase());
    if (cmd) {
      // Redirect tui calls to console in non-TTY mode
      const fakeTui = { appendLines: (l: string[]) => l.forEach((x) => console.log(stripAnsi(x))), clearMessages: () => {} };
      const saved = tui;
      (globalThis as unknown as { __tui: unknown }).__tui = fakeTui;
      tui = fakeTui as unknown as Tui;
      try { cmd.run(parts.slice(1).join(" ")); } finally { tui = saved; }
    } else {
      console.log(`Unknown command: ${text}`);
    }
    return;
  }
  if (state.isGenerating) { console.log("Already generating..."); return; }
  if (!state.session) state.session = createSession(state.config.workingDirectory);
  state.isGenerating = true;
  state.abortController = new AbortController();
  addMessage(state.session, { role: "user", content: text, timestamp: new Date().toISOString() });
  console.log(`\n> ${text}\n`);

  let fullReply = "";
  let toolCount = 0;
  const emit = (event: AgentStreamEvent): void => {
    if (event.type === "tool_start") console.log(`  🔧 ${event.name} ${JSON.stringify(event.args).slice(0, 80)}`);
    else if (event.type === "tool_end") console.log(`  ${event.ok ? "✓" : "✗"} ${event.name} (${event.durationMs}ms)`);
    else if (event.type === "delta") fullReply = event.reply;
    else if (event.type === "done") { fullReply = event.reply; toolCount = event.toolCount; }
    else if (event.type === "error") console.error(`  Error: ${event.error}`);
  };

  try {
    await runCodingAgentStream(text, state.config.endpoint, state.config.model, {
      permissionMode: state.config.permissionMode,
      enableThinking: state.config.enableThinking,
      history: state.session.messages.slice(0, -1),
      compactThreshold: state.config.compactThreshold,
      onPermissionRequest: async (name, args, risk, reason) => {
        if (risk === "safe") return true;
        if (state.config.permissionMode === "full") return true;
        if (state.config.permissionMode === "read-only" && risk !== "safe") return false;
        if (state.config.permissionMode === "auto" && risk === "dangerous") {
          console.log(`\n  ⚠ Allow ${name}? [y/N]: `);
          return await new Promise((res) => {
            process.stdin.once("data", (d) => res(d.toString().trim().toLowerCase().startsWith("y")));
          });
        }
        return true;
      },
    }, emit, state.abortController.signal);
    if (fullReply.trim()) {
      console.log("\n" + stripAnsi(fullReply) + "\n");
      addMessage(state.session, { role: "assistant", content: fullReply, timestamp: new Date().toISOString(), toolCalls: toolCount });
    }
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.isGenerating = false;
    state.abortController = null;
  }
}

// ---------- Main ----------
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const promptIdx = args.indexOf("-p");
  const resumeIdx = args.indexOf("--resume");

  if (resumeIdx !== -1 && args[resumeIdx + 1]) {
    const s = loadSession(args[resumeIdx + 1]);
    if (s) state.session = s;
  } else if (!state.session) {
    state.session = createSession(state.config.workingDirectory);
  }

  // Non-TTY fallback (piped stdin, CI, one-shot): simple line-based mode
  const isTTY = process.stdin.isTTY && process.stdout.isTTY;
  if (!isTTY) {
    await runNonTty(args, promptIdx);
    return;
  }

  tui = new Tui({
    onSubmit: (text) => { void sendMessage(text); },
    onInterrupt: () => {
      if (state.isGenerating && state.abortController) {
        state.abortController.abort();
        tui.appendLines([p("\n  Stopping...", ANSI.brightYellow)]);
      } else {
        quit();
      }
    },
    onQuit: () => quit(),
  });

  tui.start();
  refreshChrome();
  tui.setPlaceholder("Ask Supa AI anything... (/help for commands)");

  // Welcome
  const w = process.stdout.columns || 80;
  tui.appendLines([
    p("  ┌─────────────────────────────────────────────┐", ANSI.brightCyan),
    p("  │  " + p("SUPA AI", ANSI.bold, ANSI.brightCyan) + p(" — Standalone Coding Agent", ANSI.gray) + "   │", ANSI.brightCyan),
    p("  └─────────────────────────────────────────────┘", ANSI.brightCyan),
    "",
    `  ${p("Model:", ANSI.gray)}    ${state.config.model}`,
    `  ${p("Endpoint:", ANSI.gray)} ${state.config.endpoint}`,
    `  ${p("Project:", ANSI.gray)}  ${state.config.workingDirectory}`,
    `  ${p("Mode:", ANSI.gray)}     ${describeMode(state.config.permissionMode)}`,
    `  ${p("Tools:", ANSI.gray)}    ${ALL_TOOLS.length} loaded`,
    "",
    p("  Type /help for commands. Ctrl+C stop, Ctrl+D quit.", ANSI.gray),
    "",
  ]);

  // One-shot prompt mode
  if (promptIdx !== -1 && args[promptIdx + 1]) {
    const oneShot = args.slice(promptIdx + 1).join(" ");
    await sendMessage(oneShot);
    tui.stop();
    // Print final reply to stdout for piping
    if (state.session) {
      const last = state.session.messages[state.session.messages.length - 1];
      if (last && last.role === "assistant") {
        process.stdout.write("\n" + stripAnsi(last.content) + "\n");
      }
    }
    process.exit(0);
  }
}

main().catch((err) => {
  console.error(`Fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
