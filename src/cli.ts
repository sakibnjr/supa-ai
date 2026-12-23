#!/usr/bin/env node
import readline from "node:readline";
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
import type { AgentStreamEvent } from "./types.ts";

// ---------- ANSI helpers ----------
const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

function paint(text: string, ...colors: string[]): string {
  return colors.join("") + text + C.reset;
}

function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

// ---------- CLI state ----------
interface CliState {
  config: SupaConfig;
  session: Session | null;
  isGenerating: boolean;
  abortController: AbortController | null;
  currentReply: string;
  currentThinking: string;
  showThinking: boolean;
}

const state: CliState = {
  config: loadConfig(),
  session: null,
  isGenerating: false,
  abortController: null,
  currentReply: "",
  currentThinking: "",
  showThinking: false,
};

// ---------- Readline ----------
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "",
});

function prompt(): string {
  const mode = state.config.permissionMode;
  const modeColor = mode === "full" ? C.red : mode === "auto" ? C.yellow : C.green;
  return paint("supa", C.cyan, C.bold) + paint(" ❯ ", C.gray) + paint(`[${mode}]`, modeColor) + " ";
}

function refreshPrompt(): void {
  rl.setPrompt(prompt());
  rl.prompt();
}

// ---------- Banner ----------
function printBanner(): void {
  console.log();
  console.log(paint("  ┌──────────────────────────────────────┐", C.cyan));
  console.log(paint("  │   ", C.cyan) + paint("SUPA AI", C.bold, C.cyan) + paint(" — Autonomous Coding Agent   │", C.cyan));
  console.log(paint("  └──────────────────────────────────────┘", C.cyan));
  console.log();
  console.log(paint("  Model:    ", C.gray) + state.config.model);
  console.log(paint("  Endpoint: ", C.gray) + state.config.endpoint);
  console.log(paint("  Project:  ", C.gray) + state.config.workingDirectory);
  console.log(paint("  Mode:     ", C.gray) + describeMode(state.config.permissionMode));
  console.log(paint("  Tools:    ", C.gray) + `${ALL_TOOLS.length} tools loaded`);
  console.log();
  console.log(paint("  Type /help for commands, /exit to quit.", C.gray));
  console.log();
}

// ---------- Slash commands ----------
interface SlashCommand {
  name: string;
  description: string;
  usage: string;
  run: (args: string) => Promise<void> | void;
}

const commands: SlashCommand[] = [
  {
    name: "help",
    description: "Show all available commands",
    usage: "/help",
    run: () => {
      console.log(paint("\n  Commands:", C.bold));
      for (const cmd of commands) {
        console.log(paint(`  /${cmd.name.padEnd(12)}`, C.cyan) + paint(cmd.description, C.gray) + paint(`  ${cmd.usage}`, C.gray));
      }
      console.log();
    },
  },
  {
    name: "clear",
    description: "Clear the terminal screen",
    usage: "/clear",
    run: () => {
      process.stdout.write("\x1b[2J\x1b[0f");
    },
  },
  {
    name: "exit",
    description: "Exit Supa AI",
    usage: "/exit",
    run: () => {
      console.log(paint("\n  Goodbye! 👋\n", C.cyan));
      process.exit(0);
    },
  },
  {
    name: "quit",
    description: "Alias for /exit",
    usage: "/quit",
    run: () => {
      console.log(paint("\n  Goodbye! 👋\n", C.cyan));
      process.exit(0);
    },
  },
  {
    name: "model",
    description: "Show or set the Ollama model",
    usage: "/model [model-name]",
    run: (args) => {
      if (args.trim()) {
        state.config = saveConfig({ model: args.trim() });
        console.log(paint(`  Model set to: ${state.config.model}`, C.green));
      } else {
        console.log(paint(`  Current model: ${state.config.model}`, C.cyan));
      }
    },
  },
  {
    name: "endpoint",
    description: "Show or set the Ollama endpoint URL",
    usage: "/endpoint [url]",
    run: (args) => {
      if (args.trim()) {
        state.config = saveConfig({ endpoint: args.trim().replace(/\/+$/, "") });
        console.log(paint(`  Endpoint set to: ${state.config.endpoint}`, C.green));
      } else {
        console.log(paint(`  Current endpoint: ${state.config.endpoint}`, C.cyan));
      }
    },
  },
  {
    name: "mode",
    description: "Set permission mode: read-only, auto, or full",
    usage: "/mode <read-only|auto|full>",
    run: (args) => {
      const mode = args.trim().toLowerCase();
      if (mode !== "read-only" && mode !== "auto" && mode !== "full") {
        console.log(paint(`  Invalid mode. Choose: read-only, auto, full`, C.red));
        return;
      }
      clearRememberedApprovals();
      state.config = saveConfig({ permissionMode: mode as PermissionMode });
      console.log(paint(`  Permission mode: ${describeMode(mode)}`, C.green));
    },
  },
  {
    name: "config",
    description: "Show current configuration",
    usage: "/config",
    run: () => {
      console.log(paint("\n  Current config:", C.bold));
      console.log(paint(`  Config file:     `, C.gray) + getConfigPath());
      console.log(paint(`  Endpoint:        `, C.gray) + state.config.endpoint);
      console.log(paint(`  Model:           `, C.gray) + state.config.model);
      console.log(paint(`  Permission mode: `, C.gray) + state.config.permissionMode);
      console.log(paint(`  Working dir:     `, C.gray) + state.config.workingDirectory);
      console.log(paint(`  Max steps:       `, C.gray) + state.config.maxAgentSteps);
      console.log(paint(`  Thinking:        `, C.gray) + (state.config.enableThinking ? "on" : "off"));
      console.log(paint(`  Tools:           `, C.gray) + (state.config.enableTools ? "on" : "off"));
      console.log();
    },
  },
  {
    name: "tools",
    description: "List all available agent tools",
    usage: "/tools",
    run: () => {
      console.log(paint(`\n  ${ALL_TOOLS.length} tools available:`, C.bold));
      for (const t of ALL_TOOLS) {
        console.log(paint(`  • ${t.function.name}`, C.cyan) + paint(` — ${t.function.description.slice(0, 80)}`, C.gray));
      }
      console.log();
    },
  },
  {
    name: "think",
    description: "Toggle thinking/reasoning mode",
    usage: "/think [on|off]",
    run: (args) => {
      const val = args.trim().toLowerCase();
      const on = val === "on" ? true : val === "off" ? false : !state.config.enableThinking;
      state.config = saveConfig({ enableThinking: on });
      state.showThinking = on;
      console.log(paint(`  Thinking mode: ${on ? "ON" : "OFF"}`, on ? C.green : C.gray));
    },
  },
  {
    name: "new",
    description: "Start a new session",
    usage: "/new [title]",
    run: (args) => {
      state.session = createSession(state.config.workingDirectory, args.trim() || undefined);
      console.log(paint(`\n  New session created: ${state.session.id}`, C.green));
      console.log(paint(`  Title: ${state.session.title}\n`, C.gray));
    },
  },
  {
    name: "sessions",
    description: "List all saved sessions",
    usage: "/sessions",
    run: () => {
      const sessions = listSessions();
      if (sessions.length === 0) {
        console.log(paint("\n  No saved sessions.\n", C.gray));
        return;
      }
      console.log(paint(`\n  Sessions (${sessions.length}):`, C.bold));
      for (const s of sessions.slice(0, 20)) {
        const active = state.session?.id === s.id ? paint(" (active)", C.green) : "";
        console.log(paint(`  • ${s.id}`, C.cyan) + paint(` ${s.title}`, C.gray) + active + paint(` — ${s.messages.length} msgs, updated ${s.updatedAt.slice(0, 19)}`, C.gray));
      }
      console.log();
    },
  },
  {
    name: "resume",
    description: "Resume a session by ID",
    usage: "/resume <session-id>",
    run: (args) => {
      const id = args.trim();
      if (!id) {
        console.log(paint("  Usage: /resume <session-id> — use /sessions to list", C.red));
        return;
      }
      const s = loadSession(id);
      if (!s) {
        console.log(paint(`  Session not found: ${id}`, C.red));
        return;
      }
      state.session = s;
      console.log(paint(`\n  Resumed session: ${s.id} — ${s.title}`, C.green));
      console.log(paint(`  ${s.messages.length} messages restored.\n`, C.gray));
    },
  },
  {
    name: "forget",
    description: "Delete a session by ID",
    usage: "/forget <session-id>",
    run: (args) => {
      const id = args.trim();
      if (!id) {
        console.log(paint("  Usage: /forget <session-id>", C.red));
        return;
      }
      if (deleteSession(id)) {
        console.log(paint(`  Deleted session: ${id}`, C.green));
      } else {
        console.log(paint(`  Session not found: ${id}`, C.red));
      }
    },
  },
  {
    name: "compact",
    description: "Manually compact conversation history",
    usage: "/compact",
    run: () => {
      if (!state.session || state.session.messages.length === 0) {
        console.log(paint("  Nothing to compact.", C.gray));
        return;
      }
      console.log(paint(`  History has ${state.session.messages.length} messages — compaction happens automatically during agent runs.`, C.gray));
    },
  },
  {
    name: "cwd",
    description: "Show or change the working directory",
    usage: "/cwd [path]",
    run: (args) => {
      if (args.trim()) {
        const newDir = args.trim();
        state.config = saveConfig({ workingDirectory: newDir });
        console.log(paint(`  Working directory: ${newDir}`, C.green));
      } else {
        console.log(paint(`  Working directory: ${state.config.workingDirectory}`, C.cyan));
      }
    },
  },
  {
    name: "status",
    description: "Check Ollama endpoint health",
    usage: "/status",
    run: async () => {
      process.stdout.write(paint("  Checking endpoint... ", C.gray));
      try {
        const t1 = Date.now();
        const res = await fetch(`${state.config.endpoint}/api/version`, {
          signal: AbortSignal.timeout(7000),
        });
        const ms = Date.now() - t1;
        if (res.ok) {
          const data = (await res.json()) as { version?: string };
          console.log(paint(`ONLINE`, C.green, C.bold) + paint(` (${ms}ms, Ollama v${data.version || "?"})`, C.gray));
        } else {
          console.log(paint(`HTTP ${res.status}`, C.red));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.log(paint(`OFFLINE — ${msg}`, C.red));
      }
    },
  },
  {
    name: "version",
    description: "Show Supa AI version",
    usage: "/version",
    run: () => {
      console.log(paint("\n  Supa AI v2.0.0 — Autonomous Coding Agent\n", C.cyan));
    },
  },
];

// ---------- Permission prompt ----------
async function askPermission(toolName: string, args: Record<string, unknown>, risk: string, reason: string): Promise<boolean> {
  return new Promise((resolve) => {
    const riskColor = risk === "dangerous" ? C.red : risk === "caution" ? C.yellow : C.green;
    console.log();
    console.log(paint("  ⚠ Permission required", C.bold, riskColor));
    console.log(paint(`  Tool:   ${toolName}`, C.cyan));
    console.log(paint(`  Risk:   ${risk} — ${reason}`, riskColor));
    const argsPreview = JSON.stringify(args).slice(0, 200);
    console.log(paint(`  Args:   ${argsPreview}${JSON.stringify(args).length > 200 ? "..." : ""}`, C.gray));
    console.log();

    const askRl = readline.createInterface({ input: process.stdin, output: process.stdout });
    askRl.question(paint("  Allow? [y]es / [n]o / [a]lways: ", C.yellow), (answer) => {
      askRl.close();
      const a = answer.trim().toLowerCase();
      if (a === "y" || a === "yes" || a === "") {
        resolve(true);
      } else if (a === "a" || a === "always") {
        resolve(true);
      } else {
        resolve(false);
      }
    });
  });
}

// ---------- Streaming output ----------
let spinnerFrames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
let spinnerIdx = 0;
let spinnerInterval: ReturnType<typeof setInterval> | null = null;

function startSpinner(text: string): void {
  spinnerInterval = setInterval(() => {
    process.stdout.write(`\r${C.gray}${spinnerFrames[spinnerIdx++ % spinnerFrames.length]} ${text}${C.reset}`);
  }, 80);
}

function stopSpinner(): void {
  if (spinnerInterval) {
    clearInterval(spinnerInterval);
    spinnerInterval = null;
    process.stdout.write("\r" + " ".repeat(60) + "\r");
  }
}

function renderToolEvent(event: AgentStreamEvent): void {
  if (event.type === "tool_start") {
    const argsPreview = JSON.stringify(event.args).slice(0, 100);
    console.log(paint(`  🔧 ${event.name}`, C.magenta) + paint(` ${argsPreview}${JSON.stringify(event.args).length > 100 ? "..." : ""}`, C.gray));
  } else if (event.type === "tool_progress") {
    process.stdout.write(`\r  ${paint("⏳", C.yellow)} ${event.name}: ${event.percent}% ${event.stage}   `);
  } else if (event.type === "tool_end") {
    stopSpinner();
    const icon = event.ok ? paint("✓", C.green) : paint("✗", C.red);
    console.log(`  ${icon} ${event.name} ${paint(`(${event.durationMs}ms)`, C.gray)}`);
    if (!event.ok) {
      console.log(paint(`    ${stripAnsi(event.output).slice(0, 300)}`, C.red));
    }
  }
}

// ---------- Send message ----------
async function sendMessage(text: string): Promise<void> {
  if (state.isGenerating) {
    console.log(paint("  Already generating. Wait or press Ctrl+C to stop.", C.yellow));
    return;
  }

  if (!state.session) {
    state.session = createSession(state.config.workingDirectory);
  }

  state.isGenerating = true;
  state.abortController = new AbortController();
  state.currentReply = "";
  state.currentThinking = "";

  // Save user message
  const userMsg: SessionMessage = { role: "user", content: text, timestamp: new Date().toISOString() };
  addMessage(state.session, userMsg);

  console.log();
  startSpinner("Thinking...");

  let fullReply = "";
  let toolCount = 0;

  const emit = (event: AgentStreamEvent): void => {
    switch (event.type) {
      case "tool_start":
      case "tool_progress":
      case "tool_end":
        stopSpinner();
        renderToolEvent(event);
        if (event.type === "tool_end") startSpinner("Thinking...");
        break;
      case "delta":
        stopSpinner();
        if (event.reply && event.reply !== state.currentReply) {
          // Print only the new delta portion
          const newPart = event.reply.slice(state.currentReply.length);
          if (newPart) process.stdout.write(newPart);
          state.currentReply = event.reply;
        }
        if (event.thinking && state.showThinking && event.thinking !== state.currentThinking) {
          const newPart = event.thinking.slice(state.currentThinking.length);
          if (newPart) process.stdout.write(paint(newPart, C.gray));
          state.currentThinking = event.thinking;
        }
        break;
      case "done":
        stopSpinner();
        fullReply = event.reply;
        toolCount = event.toolCount;
        console.log(); // newline after streaming
        if (!fullReply.trim()) {
          console.log(paint("  (no reply)", C.gray));
        }
        break;
      case "error":
        stopSpinner();
        console.log(paint(`\n  Error: ${event.error}`, C.red));
        break;
    }
  };

  try {
    await runCodingAgentStream(
      text,
      state.config.endpoint,
      state.config.model,
      {
        permissionMode: state.config.permissionMode,
        enableThinking: state.config.enableThinking,
        history: state.session.messages.slice(0, -1), // exclude the just-added user msg
        compactThreshold: state.config.compactThreshold,
        onPermissionRequest: askPermission,
      },
      emit,
      state.abortController.signal
    );

    // Save assistant reply to session
    if (fullReply.trim() || toolCount > 0) {
      const assistantMsg: SessionMessage = {
        role: "assistant",
        content: fullReply || "(tool calls only)",
        timestamp: new Date().toISOString(),
        toolCalls: toolCount,
      };
      addMessage(state.session, assistantMsg);
    }
  } catch (err) {
    stopSpinner();
    if (err instanceof Error && err.name === "AbortError") {
      console.log(paint("\n  Stopped.", C.yellow));
    } else {
      console.log(paint(`\n  Error: ${err instanceof Error ? err.message : String(err)}`, C.red));
    }
  } finally {
    state.isGenerating = false;
    state.abortController = null;
    console.log();
  }
}

// ---------- Main loop ----------
async function main(): Promise<void> {
  printBanner();

  // Handle CLI args
  const args = process.argv.slice(2);
  const promptIdx = args.indexOf("-p");
  const resumeIdx = args.indexOf("--resume");

  if (resumeIdx !== -1 && args[resumeIdx + 1]) {
    const s = loadSession(args[resumeIdx + 1]);
    if (s) {
      state.session = s;
      console.log(paint(`  Resumed session: ${s.id} — ${s.title}\n`, C.green));
    }
  }

  refreshPrompt();

  rl.on("line", async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) {
      refreshPrompt();
      return;
    }

    if (trimmed.startsWith("/")) {
      const parts = trimmed.slice(1).split(/\s+/);
      const cmdName = parts[0].toLowerCase();
      const cmdArgs = parts.slice(1).join(" ");
      const cmd = commands.find((c) => c.name === cmdName);
      if (cmd) {
        await cmd.run(cmdArgs);
      } else {
        console.log(paint(`  Unknown command: /${cmdName}. Type /help for available commands.`, C.red));
      }
      refreshPrompt();
      return;
    }

    await sendMessage(trimmed);
    refreshPrompt();
  });

  rl.on("SIGINT", () => {
    if (state.isGenerating && state.abortController) {
      state.abortController.abort();
      console.log(paint("\n  Stopping generation...", C.yellow));
    } else {
      console.log(paint("\n  Goodbye! 👋\n", C.cyan));
      process.exit(0);
    }
  });

  // Handle -p flag for one-shot prompt
  if (promptIdx !== -1 && args[promptIdx + 1]) {
    const oneShot = args.slice(promptIdx + 1).join(" ");
    await sendMessage(oneShot);
    process.exit(0);
  }
}

main().catch((err) => {
  console.error(paint(`Fatal error: ${err instanceof Error ? err.message : String(err)}`, C.red));
  process.exit(1);
});
