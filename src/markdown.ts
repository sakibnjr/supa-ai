// Terminal markdown renderer — zero-dependency, ANSI only
// Renders markdown to colored/styled terminal lines with word-wrap.

export interface RenderOptions {
  width: number;
  theme?: "dark" | "light";
}

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  italic: "\x1b[3m",
  underline: "\x1b[4m",
  black: "\x1b[30m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
  gray: "\x1b[90m",
  brightRed: "\x1b[91m",
  brightGreen: "\x1b[92m",
  brightYellow: "\x1b[93m",
  brightBlue: "\x1b[94m",
  brightMagenta: "\x1b[95m",
  brightCyan: "\x1b[96m",
  brightWhite: "\x1b[97m",
};

export function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

export function visibleLength(s: string): number {
  return stripAnsi(s).length;
}

function wrapText(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    if (current.length + 1 + words[i].length <= width) {
      current += " " + words[i];
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

// Inline markdown: `code`, **bold**, *italic*, ~~strike~~
function renderInline(text: string): string {
  return (
    text
      // inline code
      .replace(/`([^`]+)`/g, (_, code) => `${C.gray}${C.brightCyan} ${code} ${C.reset}`)
      // bold
      .replace(/\*\*([^*]+)\*\*/g, (_, b) => `${C.bold}${C.brightWhite}${b}${C.reset}`)
      // italic
      .replace(/\*([^*]+)\*/g, (_, i) => `${C.italic}${i}${C.reset}`)
      // strikethrough
      .replace(/~~([^~]+)~~/g, (_, s) => `${C.dim}${s}${C.reset}`)
      // links [text](url)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => `${C.brightBlue}${C.underline}${label}${C.reset}${C.gray} (${url})${C.reset}`)
  );
}

/**
 * Render markdown text into an array of terminal lines (with ANSI codes).
 */
export function renderMarkdown(md: string, options: RenderOptions): string[] {
  const { width } = options;
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inCodeBlock = false;
  let codeLang = "";
  let codeLines: string[] = [];

  const flushCodeBlock = (): void => {
    if (codeLines.length === 0) return;
    const maxLen = Math.min(width - 4, Math.max(...codeLines.map((l) => l.length), 3));
    const top = `  ${C.gray}┌─${codeLang ? " " + codeLang : ""} ${"─".repeat(Math.max(0, maxLen - codeLang.length - (codeLang ? 1 : 0)))}┐${C.reset}`;
    out.push(top);
    for (const cl of codeLines) {
      const padded = cl.padEnd(maxLen);
      out.push(`  ${C.gray}│${C.reset} ${C.brightGreen}${padded}${C.reset} ${C.gray}│${C.reset}`);
    }
    out.push(`  ${C.gray}└${"─".repeat(maxLen + 2)}┘${C.reset}`);
    codeLines = [];
    codeLang = "";
  };

  for (const line of lines) {
    // Code fence
    const fenceMatch = line.match(/^```(\w*)\s*$/);
    if (fenceMatch) {
      if (inCodeBlock) {
        flushCodeBlock();
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
        codeLang = fenceMatch[1] || "";
      }
      continue;
    }
    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    // Headers
    const hMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2];
      const colors = [C.brightCyan, C.brightBlue, C.brightMagenta, C.brightYellow, C.brightGreen, C.gray];
      const color = colors[level - 1] || C.white;
      const prefix = level === 1 ? "▌ " : level === 2 ? "▐ " : "▸ ";
      out.push(`${color}${C.bold}${prefix}${text}${C.reset}`);
      if (level <= 2) out.push(`${color}${"─".repeat(Math.min(width - 2, visibleLength(text) + 2))}${C.reset}`);
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}\s*$/.test(line.trim())) {
      out.push(`${C.gray}${"─".repeat(Math.min(width - 2, 40))}${C.reset}`);
      continue;
    }

    // Blockquote
    const bqMatch = line.match(/^>\s?(.*)$/);
    if (bqMatch) {
      for (const wl of wrapText(bqMatch[1], width - 4)) {
        out.push(`  ${C.gray}│${C.reset} ${C.italic}${wl}${C.reset}`);
      }
      continue;
    }

    // Unordered list
    const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (ulMatch) {
      const indent = ulMatch[1].length;
      const content = renderInline(ulMatch[2]);
      const bullet = `${" ".repeat(indent)}${C.brightMagenta}•${C.reset}`;
      const firstWidth = width - indent - 2;
      const wrapped = wrapText(stripAnsi(renderInline(ulMatch[2])), Math.max(10, firstWidth));
      out.push(`${bullet} ${renderInline(ulMatch[2])}`);
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (olMatch) {
      const indent = olMatch[1].length;
      const num = olMatch[2];
      out.push(`${" ".repeat(indent)}${C.brightCyan}${num}.${C.reset} ${renderInline(olMatch[3])}`);
      continue;
    }

    // Table row (simple)
    if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
      const cells = line.trim().slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) {
        out.push(`${C.gray}  ${"─".repeat(Math.min(width - 4, 50))}${C.reset}`);
      } else {
        out.push(`  ${cells.map((c, i) => (i === 0 ? C.bold : "") + c + (i === 0 ? C.reset : "")).join(` ${C.gray}│${C.reset} `)}`);
      }
      continue;
    }

    // Regular paragraph — wrap
    if (line.trim() === "") {
      out.push("");
    } else {
      const rendered = renderInline(line);
      // Wrap by visible length
      const plain = stripAnsi(rendered);
      if (visibleLength(rendered) <= width - 2) {
        out.push(`  ${rendered}`);
      } else {
        for (const wl of wrapText(plain, width - 4)) {
          out.push(`  ${renderInline(wl)}`);
        }
      }
    }
  }

  if (inCodeBlock) flushCodeBlock();
  return out;
}
