// Full-screen TUI engine — zero-dependency, raw ANSI + readline
// Alternate screen buffer, header, scrollable message area, input box, status bar.

import readline from "node:readline";
import { stripAnsi } from "./markdown.ts";

export const ANSI = {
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
  brightRed: "\x1b[91m",
  brightGreen: "\x1b[92m",
  brightYellow: "\x1b[93m",
  brightBlue: "\x1b[94m",
  brightMagenta: "\x1b[95m",
  brightCyan: "\x1b[96m",
  brightWhite: "\x1b[97m",
  bgBlue: "\x1b[44m",
  bgDark: "\x1b[48;5;235m",
};

const ALT_SCREEN_ON = "\x1b[?1049h";
const ALT_SCREEN_OFF = "\x1b[?1049l";
const HIDE_CURSOR = "\x1b[?25l";
const SHOW_CURSOR = "\x1b[?25h";
const CLEAR = "\x1b[2J";
const HOME = "\x1b[H";

export interface TuiTheme {
  headerBg: string;
  headerFg: string;
  inputBg: string;
  accent: string;
}

export const darkTheme: TuiTheme = {
  headerBg: "\x1b[48;5;236m",
  headerFg: "\x1b[97m",
  inputBg: "\x1b[48;5;236m",
  accent: ANSI.brightCyan,
};

export interface TuiCallbacks {
  onSubmit: (text: string) => void;
  onInterrupt: () => void;
  onQuit: () => void;
}

export class Tui {
  private width = 80;
  private height = 24;
  private headerLines = 1;
  private statusLines = 1;
  private inputLines = 1;
  private messages: string[] = []; // rendered lines in the scroll area
  private input = "";
  private cursorPos = 0;
  private history: string[] = [];
  private historyIdx = -1;
  private theme = darkTheme;
  private callbacks: TuiCallbacks;
  private rl: readline.Interface;
  private running = false;
  private headerText = "";
  private statusText = "";
  private inputPlaceholder = "";
  private spinnerFrame = 0;
  private spinnerTimer: ReturnType<typeof setInterval> | null = null;
  private scrollOffset = 0;

  constructor(callbacks: TuiCallbacks) {
    this.callbacks = callbacks;
    this.updateSize();
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    process.stdout.on("resize", () => {
      this.updateSize();
      this.render();
    });
  }

  private updateSize(): void {
    this.width = process.stdout.columns || 80;
    this.height = process.stdout.rows || 24;
  }

  get contentHeight(): number {
    return Math.max(1, this.height - this.headerLines - this.statusLines - this.inputLines - 1);
  }

  start(): void {
    this.running = true;
    process.stdout.write(ALT_SCREEN_ON + HIDE_CURSOR + CLEAR + HOME);
    process.stdin.setRawMode(true);
    this.setupKeys();
    this.render();
  }

  stop(): void {
    this.running = false;
    this.stopSpinner();
    if (this.rl) this.rl.close();
    process.stdin.setRawMode(false);
    process.stdout.write(SHOW_CURSOR + ALT_SCREEN_OFF);
  }

  setHeader(text: string): void {
    this.headerText = text;
  }

  setStatus(text: string): void {
    this.statusText = text;
  }

  setPlaceholder(text: string): void {
    this.inputPlaceholder = text;
  }

  /** Append rendered lines to the message area. */
  appendLines(lines: string[]): void {
    this.messages.push(...lines);
    this.scrollOffset = 0; // 0 = bottom (latest)
    this.render();
  }

  /** Replace the last N lines (for streaming updates). */
  replaceTail(lines: string[]): void {
    // Remove last line if it's a streaming placeholder
    this.messages.push(...lines);
    this.render();
  }

  clearMessages(): void {
    this.messages = [];
    this.scrollOffset = 0;
    this.render();
  }

  startSpinner(text: string): void {
    this.stopSpinner();
    const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    let i = 0;
    this.spinnerTimer = setInterval(() => {
      this.setStatus(`${frames[i++ % frames.length]} ${text}`);
    }, 80);
  }

  stopSpinner(): void {
    if (this.spinnerTimer) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
  }

  private setupKeys(): void {
    process.stdin.on("data", (key: Buffer) => {
      if (!this.running) return;
      const s = key.toString();

      // Ctrl+C — interrupt
      if (s === "\x03") {
        this.callbacks.onInterrupt();
        return;
      }
      // Ctrl+D — quit
      if (s === "\x04") {
        this.callbacks.onQuit();
        return;
      }
      // Enter
      if (s === "\r") {
        const text = this.input.trim();
        if (text) {
          this.history.push(text);
          this.historyIdx = -1;
          this.callbacks.onSubmit(text);
        }
        this.input = "";
        this.cursorPos = 0;
        this.render();
        return;
      }
      // Backspace
      if (s === "\x7f" || s === "\x08") {
        if (this.cursorPos > 0) {
          this.input = this.input.slice(0, this.cursorPos - 1) + this.input.slice(this.cursorPos);
          this.cursorPos--;
        }
        this.render();
        return;
      }
      // Arrow up — history
      if (s === "\x1b[A") {
        if (this.history.length > 0) {
          this.historyIdx = this.historyIdx === -1 ? this.history.length - 1 : Math.max(0, this.historyIdx - 1);
          this.input = this.history[this.historyIdx] || "";
          this.cursorPos = this.input.length;
        }
        this.render();
        return;
      }
      // Arrow down — history forward
      if (s === "\x1b[B") {
        if (this.historyIdx !== -1) {
          this.historyIdx++;
          if (this.historyIdx >= this.history.length) {
            this.historyIdx = -1;
            this.input = "";
          } else {
            this.input = this.history[this.historyIdx];
          }
          this.cursorPos = this.input.length;
        }
        this.render();
        return;
      }
      // Arrow left/right — cursor movement
      if (s === "\x1b[D") {
        this.cursorPos = Math.max(0, this.cursorPos - 1);
        this.render();
        return;
      }
      if (s === "\x1b[C") {
        this.cursorPos = Math.min(this.input.length, this.cursorPos + 1);
        this.render();
        return;
      }
      // Home/End
      if (s === "\x1b[H" || s === "\x1b[F") {
        this.cursorPos = s === "\x1b[H" ? 0 : this.input.length;
        this.render();
        return;
      }
      // Page up/down — scroll messages
      if (s === "\x1b[5~") {
        this.scrollOffset = Math.min(this.scrollOffset + this.contentHeight, Math.max(0, this.messages.length - this.contentHeight));
        this.render();
        return;
      }
      if (s === "\x1b[6~") {
        this.scrollOffset = Math.max(0, this.scrollOffset - this.contentHeight);
        this.render();
        return;
      }
      // Regular printable characters
      if (s.length > 0 && s >= " " && s !== "\x1b") {
        this.input = this.input.slice(0, this.cursorPos) + s + this.input.slice(this.cursorPos);
        this.cursorPos += s.length;
        this.render();
      }
    });
  }

  private render(): void {
    if (!this.running) return;
    const { width, height } = this;
    const out: string[] = [];

    // Move home
    out.push(HOME);

    // === Header ===
    const headerContent = ` ${this.headerText}`;
    const headerPadded = headerContent.slice(0, width).padEnd(width);
    out.push(`${this.theme.headerBg}${this.theme.headerFg}${ANSI.bold}${headerPadded}${ANSI.reset}`);

    // === Messages area ===
    const contentH = this.contentHeight;
    const totalMsgLines = this.messages.length;
    const maxScroll = Math.max(0, totalMsgLines - contentH);
    this.scrollOffset = Math.min(this.scrollOffset, maxScroll);
    const start = Math.max(0, totalMsgLines - contentH - this.scrollOffset);
    const visible = this.messages.slice(start, start + contentH);

    for (let i = 0; i < contentH; i++) {
      const line = visible[i] || "";
      const truncated = line.length > width ? line.slice(0, width) : line;
      out.push(truncated.padEnd(width));
    }

    // Scroll indicator
    if (maxScroll > 0 && this.scrollOffset > 0) {
      // overlay at top-right of content area — skip for simplicity
    }

    // === Input box ===
    const prompt = "❯ ";
    const inputDisplay = this.input || "";
    const inputLine = `${prompt}${inputDisplay}`;
    const placeholder = this.input ? "" : `${ANSI.gray}${this.inputPlaceholder}${ANSI.reset}`;
    out.push(`${this.theme.inputBg}${ANSI.brightCyan}${prompt}${ANSI.reset}${this.theme.headerFg}${inputDisplay}${placeholder}`.slice(0, width).padEnd(width) + ANSI.reset);

    // === Status bar ===
    const statusPadded = ` ${this.statusText}`.slice(0, width).padEnd(width);
    out.push(`${this.theme.headerBg}${ANSI.gray}${statusPadded}${ANSI.reset}`);

    // Position cursor at input line
    const cursorRow = this.headerLines + contentH + 1; // 1-based
    const cursorCol = prompt.length + this.cursorPos + 1;
    out.push(`\x1b[${cursorRow};${cursorCol}H`);

    process.stdout.write(out.join("\n"));
  }
}
