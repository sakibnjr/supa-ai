import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadConfig, resolveWorkingPath } from "./config.ts";
import { applyPatchToFile, revertFile } from "./patch.ts";
import type { ToolDefinition, ToolExecutionResult } from "./types.ts";

const execFileAsync = promisify(execFile);

const IS_WINDOWS = process.platform === "win32";

function getShellInvocation(command: string): { file: string; args: string[] } {
  if (IS_WINDOWS) {
    // Git Bash is available on this Windows setup; fall back to cmd.exe
    return { file: "bash", args: ["-c", command] };
  }
  return { file: "bash", args: ["-c", command] };
}

function getCwd(): string {
  return loadConfig().workingDirectory;
}

// ---------- Shell ----------

export async function runShell(
  command: string,
  timeoutMs = 30000,
  cwd?: string
): Promise<ToolExecutionResult> {
  const startedAt = Date.now();
  const workDir = cwd ? path.resolve(getCwd(), cwd) : getCwd();
  try {
    const shell = getShellInvocation(command);
    const { stdout, stderr } = await execFileAsync(shell.file, shell.args, {
      cwd: workDir,
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, FORCE_COLOR: "0", TERM: "dumb" },
    });
    const out = [stdout.trim(), stderr.trim() ? `stderr:\n${stderr.trim()}` : ""]
      .filter(Boolean)
      .join("\n");
    return { ok: true, output: out || "(no output)", durationMs: Date.now() - startedAt };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string; killed?: boolean };
    // Fallback: try cmd.exe on Windows if bash failed
    if (IS_WINDOWS) {
      try {
        const { stdout, stderr } = await execFileAsync("cmd", ["/c", command], {
          cwd: workDir,
          timeout: timeoutMs,
          maxBuffer: 1024 * 1024,
          env: { ...process.env },
        });
        const out = [stdout.trim(), stderr.trim() ? `stderr:\n${stderr.trim()}` : ""]
          .filter(Boolean)
          .join("\n");
        return { ok: true, output: out || "(no output)", durationMs: Date.now() - startedAt };
      } catch { /* fall through to error */ }
    }
    const msg = e.killed ? `Command timed out after ${timeoutMs}ms` : e.message || String(err);
    const out = [e.stdout?.trim(), e.stderr?.trim(), `Error: ${msg}`].filter(Boolean).join("\n");
    return { ok: false, output: out || `Error: ${msg}`, durationMs: Date.now() - startedAt };
  }
}

// ---------- Real filesystem (project directory) ----------

export function readProjectFile(relativePath: string, maxChars = 50000): string {
  const target = resolveWorkingPath(relativePath);
  if (!fs.existsSync(target)) throw new Error(`File not found: ${relativePath}`);
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new Error(`Not a file: ${relativePath}`);
  const content = fs.readFileSync(target, "utf8");
  return content.slice(0, maxChars) + (content.length > maxChars ? `\n[...truncated at ${maxChars} chars, total ${content.length}]` : "");
}

export function writeProjectFile(relativePath: string, content: string): string {
  const target = resolveWorkingPath(relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // Backup existing
  if (fs.existsSync(target)) {
    fs.writeFileSync(target + ".supa-backup", fs.readFileSync(target, "utf8"), "utf8");
  }
  fs.writeFileSync(target, content, "utf8");
  return `Wrote ${content.length} bytes to ${relativePath}`;
}

export function applyPatch(relativePath: string, patchText: string): string {
  const target = resolveWorkingPath(relativePath);
  const result = applyPatchToFile(target, patchText);
  if (!result.ok) throw new Error(result.error || "Patch failed");
  return `Applied ${result.appliedBlocks}/${result.totalBlocks} patch block(s) to ${relativePath}\n\nDiff:\n${result.diff || "(no diff)"}`;
}

export function revertProjectFile(relativePath: string): string {
  const target = resolveWorkingPath(relativePath);
  const result = revertFile(target);
  if (!result.ok) throw new Error(result.message);
  return result.message;
}

export function listProjectFiles(subPath = "", maxEntries = 200): string {
  const startDir = resolveWorkingPath(subPath || ".");
  if (!fs.existsSync(startDir)) throw new Error(`Directory not found: ${subPath || "."}`);
  const results: string[] = [];
  const ignoreDirs = new Set(["node_modules", ".git", "dist", ".next", "__pycache__", ".venv", "venv", "target", ".idea", ".vscode"]);

  function walk(dir: string, prefix: string): void {
    if (results.length >= maxEntries) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxEntries) break;
      if (entry.name.startsWith(".") && entry.name !== ".github") continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (ignoreDirs.has(entry.name)) continue;
        results.push(rel + "/");
        walk(path.join(dir, entry.name), rel);
      } else {
        const stat = fs.statSync(path.join(dir, entry.name));
        results.push(`${rel} (${formatSize(stat.size)})`);
      }
    }
  }

  walk(startDir, "");
  return results.length === 0 ? "(empty directory)" : results.join("\n");
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// ---------- Glob ----------

export function globFiles(pattern: string, subPath = ""): string {
  const startDir = resolveWorkingPath(subPath || ".");
  const regex = globToRegex(pattern);
  const matches: string[] = [];
  const ignoreDirs = new Set(["node_modules", ".git", "dist", ".next", "__pycache__", ".venv", "venv", "target"]);

  function walk(dir: string, prefix: string): void {
    if (matches.length >= 300) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (matches.length >= 300) break;
      if (entry.name.startsWith(".") && entry.name !== ".github") continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (ignoreDirs.has(entry.name)) continue;
        walk(path.join(dir, entry.name), rel);
      } else if (regex.test(rel)) {
        matches.push(rel);
      }
    }
  }

  walk(startDir, "");
  if (matches.length === 0) return `No files match pattern "${pattern}"`;
  return matches.sort().join("\n") + (matches.length >= 300 ? "\n[...capped at 300]" : "");
}

function globToRegex(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "<<GLOBSTAR>>")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/<<GLOBSTAR>>/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

// ---------- Grep (project-wide) ----------

export function grepProject(pattern: string, subPath = "", fileGlob = "*"): string {
  const startDir = resolveWorkingPath(subPath || ".");
  const fileRegex = globToRegex(fileGlob);
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, "i");
  } catch {
    regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }

  const ignoreDirs = new Set(["node_modules", ".git", "dist", ".next", "__pycache__", ".venv", "venv", "target"]);
  const skipExts = new Set([".png", ".webp", ".jpg", ".jpeg", ".gif", ".pdf", ".zip", ".ico", ".woff", ".woff2", ".ttf", ".exe", ".dll", ".so"]);
  const matches: string[] = [];
  const MAX = 100;

  function searchFile(filePath: string, rel: string): void {
    if (matches.length >= MAX) return;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return;
    }
    if (stat.size > 2 * 1024 * 1024) return;
    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      return;
    }
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length && matches.length < MAX; i++) {
      regex.lastIndex = 0;
      if (regex.test(lines[i])) {
        matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 250)}`);
      }
    }
  }

  function walk(dir: string, prefix: string): void {
    if (matches.length >= MAX) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (matches.length >= MAX) break;
      if (entry.name.startsWith(".") && entry.name !== ".github") continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (ignoreDirs.has(entry.name)) continue;
        walk(path.join(dir, entry.name), rel);
      } else {
        if (skipExts.has(path.extname(entry.name).toLowerCase())) continue;
        // Match fileGlob against basename (e.g. "*.ts" matches "src/a.ts")
        if (fileGlob === "*" || fileRegex.test(entry.name) || fileRegex.test(rel)) {
          searchFile(path.join(dir, entry.name), rel);
        }
      }
    }
  }

  walk(startDir, "");
  if (matches.length === 0) return `No matches for "${pattern}"`;
  return matches.join("\n") + (matches.length >= MAX ? `\n[...capped at ${MAX} matches]` : "");
}

// ---------- Git ----------

export async function runGit(args: string[], cwd?: string): Promise<ToolExecutionResult> {
  const startedAt = Date.now();
  const workDir = cwd ? path.resolve(getCwd(), cwd) : getCwd();
  try {
    const { stdout, stderr } = await execFileAsync("git", args, {
      cwd: workDir,
      timeout: 15000,
      maxBuffer: 512 * 1024,
    });
    const out = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n");
    return { ok: true, output: out || "(no output)", durationMs: Date.now() - startedAt };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const out = [e.stdout?.trim(), e.stderr?.trim(), e.message].filter(Boolean).join("\n");
    return { ok: false, output: out, durationMs: Date.now() - startedAt };
  }
}

// ---------- Test runner ----------

export async function runTests(command?: string): Promise<ToolExecutionResult> {
  const startedAt = Date.now();
  const cwd = getCwd();

  let cmd = command;
  if (!cmd) {
    // Auto-detect test command from package.json
    const pkgPath = path.join(cwd, "package.json");
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, string> };
        if (pkg.scripts?.test) cmd = "npm test";
        else if (pkg.scripts?.["test:run"]) cmd = "npm run test:run";
      } catch { /* ignore */ }
    }
    if (!cmd && fs.existsSync(path.join(cwd, "go.mod"))) cmd = "go test ./...";
    if (!cmd && fs.existsSync(path.join(cwd, "Cargo.toml"))) cmd = "cargo test";
    if (!cmd && fs.existsSync(path.join(cwd, "pyproject.toml")) || fs.existsSync(path.join(cwd, "pytest.ini"))) cmd = "python -m pytest";
    if (!cmd) cmd = "echo 'No test runner detected. Specify a command.'";
  }

  return runShell(cmd, 120000);
}

// ---------- Tool definitions for the agent ----------

export const CODING_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "shell",
      description: "Execute a bash shell command in the project directory. Use for build, test, git, npm, or any CLI command. Returns stdout/stderr. Timeout default 30s, max 120s.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Bash command to execute, e.g. 'npm run build' or 'ls -la src/'" },
          timeoutMs: { type: "number", description: "Optional timeout in ms (default 30000, max 120000)" },
          cwd: { type: "string", description: "Optional subdirectory relative to project root" },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_project_file",
      description: "Read a file from the actual project directory (not the sandbox). Returns full content up to 50k chars.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative path from project root, e.g. src/server.ts" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_project_file",
      description: "Write/overwrite a file in the project directory. Creates a .supa-backup of the existing file first. Creates parent dirs if needed.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative path from project root" },
          content: { type: "string", description: "Full file content to write" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "apply_patch",
      description: "Apply a SEARCH/REPLACE patch to a file for precise line-level edits. Format: <<<<<<< SEARCH\\nold code\\n=======\\nnew code\\n>>>>>>> REPLACE. Each SEARCH must match exactly once. Shows a diff of changes.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path from project root" },
          patch: { type: "string", description: "Patch text with SEARCH/REPLACE blocks" },
        },
        required: ["path", "patch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "revert_file",
      description: "Revert a file to its .supa-backup version (undo last write/patch to that file).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path from project root" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_project_files",
      description: "List files and directories in the project (recursive, max 200 entries). Ignores node_modules, .git, dist, etc.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Optional subdirectory relative to project root (default: root)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "glob",
      description: "Find files matching a glob pattern in the project, e.g. '**/*.ts' or 'src/**/*.test.ts'. Max 300 results.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Glob pattern, e.g. '**/*.ts'" },
          path: { type: "string", description: "Optional subdirectory to search in" },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep",
      description: "Search file contents project-wide with a regex pattern. Returns file:line: content matches (max 100). Optionally filter by file glob.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Regex pattern to search for" },
          path: { type: "string", description: "Optional subdirectory to search in" },
          fileGlob: { type: "string", description: "Optional glob to filter files, e.g. '*.ts' (default: all text files)" },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_status",
      description: "Show git working tree status (short format).",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "git_diff",
      description: "Show git diff. Use 'staged' for cached changes, or omit for unstaged. Optionally pass a file path.",
      parameters: {
        type: "object",
        properties: {
          staged: { type: "boolean", description: "Show staged (cached) diff instead of unstaged" },
          file: { type: "string", description: "Optional file path to diff" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_log",
      description: "Show recent git commit history.",
      parameters: {
        type: "object",
        properties: {
          count: { type: "number", description: "Number of commits to show (default 10)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_commit",
      description: "Stage all changes and create a git commit with the given message.",
      parameters: {
        type: "object",
        properties: {
          message: { type: "string", description: "Commit message" },
          addAll: { type: "boolean", description: "Run 'git add -A' first (default true)" },
        },
        required: ["message"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_branch",
      description: "List branches, or create/switch to a branch.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", description: "'list' (default), 'create', or 'switch'" },
          name: { type: "string", description: "Branch name (required for create/switch)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_tests",
      description: "Run the project's test suite. Auto-detects npm test / go test / cargo test / pytest, or use a custom command.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Optional custom test command (auto-detected if omitted)" },
        },
        required: [],
      },
    },
  },
];

export async function executeCodingTool(
  name: string,
  args: Record<string, unknown>,
  onProgress?: (percent: number, stage: string) => void
): Promise<ToolExecutionResult> {
  const startedAt = Date.now();
  try {
    let output = "";
    switch (name) {
      case "shell": {
        const r = await runShell(
          String(args.command || ""),
          Math.min(Number(args.timeoutMs) || 30000, 120000),
          typeof args.cwd === "string" ? args.cwd : undefined
        );
        return r;
      }
      case "read_project_file":
        output = readProjectFile(String(args.path || ""));
        break;
      case "write_project_file":
        output = writeProjectFile(String(args.path || ""), String(args.content ?? ""));
        break;
      case "apply_patch":
        output = applyPatch(String(args.path || ""), String(args.patch || ""));
        break;
      case "revert_file":
        output = revertProjectFile(String(args.path || ""));
        break;
      case "list_project_files":
        output = listProjectFiles(typeof args.path === "string" ? args.path : "");
        break;
      case "glob":
        output = globFiles(String(args.pattern || ""), typeof args.path === "string" ? args.path : "");
        break;
      case "grep":
        output = grepProject(
          String(args.pattern || ""),
          typeof args.path === "string" ? args.path : "",
          typeof args.fileGlob === "string" ? args.fileGlob : "*"
        );
        break;
      case "git_status": {
        const r = await runGit(["status", "--short"]);
        return r;
      }
      case "git_diff": {
        const gitArgs = ["diff"];
        if (args.staged) gitArgs.push("--staged");
        if (typeof args.file === "string" && args.file) gitArgs.push("--", args.file);
        const r = await runGit(gitArgs);
        return r.ok && r.output === "(no output)" ? { ...r, output: "(no changes)" } : r;
      }
      case "git_log": {
        const count = Math.min(Math.max(Number(args.count) || 10, 1), 50);
        const r = await runGit(["log", `--oneline`, `-${count}`]);
        return r;
      }
      case "git_commit": {
        const msg = String(args.message || "").trim();
        if (!msg) throw new Error("Commit message is required");
        if (args.addAll !== false) {
          const addR = await runGit(["add", "-A"]);
          if (!addR.ok) throw new Error(`git add failed: ${addR.output}`);
        }
        const r = await runGit(["commit", "-m", msg]);
        return r;
      }
      case "git_branch": {
        const action = String(args.action || "list").toLowerCase();
        if (action === "create" || action === "switch") {
          const branchName = String(args.name || "").trim();
          if (!branchName) throw new Error("Branch name is required");
          const r = await runGit([action === "create" ? "checkout" : "checkout", action === "create" ? "-b" : "", branchName].filter(Boolean));
          return r;
        }
        const r = await runGit(["branch", "-a"]);
        return r;
      }
      case "run_tests": {
        return runTests(typeof args.command === "string" ? args.command : undefined);
      }
      default:
        throw new Error(`Unknown coding tool: ${name}`);
    }
    return { ok: true, output, durationMs: Date.now() - startedAt };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, output: `Error: ${message}`, durationMs: Date.now() - startedAt };
  }
}
