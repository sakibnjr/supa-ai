import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export type PermissionMode = "read-only" | "auto" | "full";

export interface SupaConfig {
  endpoint: string;
  model: string;
  imageEndpoint: string;
  permissionMode: PermissionMode;
  maxAgentSteps: number;
  enableThinking: boolean;
  enableTools: boolean;
  workingDirectory: string;
  autoApproveReads: boolean;
  contextWindow: number;
  theme: "dark" | "light";
  compactThreshold: number;
  projects: string[];
  userName: string;
}

const CONFIG_DIR = path.join(os.homedir(), ".config", "supa-ai");
const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");
const SESSIONS_DIR = path.join(CONFIG_DIR, "sessions");

export const DEFAULT_CONFIG: SupaConfig = {
  endpoint: process.env.ENDPOINT_URL || "http://localhost:11434",
  model: process.env.OLLAMA_MODEL || "huihui_ai/qwen3.6-abliterated:35b",
  imageEndpoint: process.env.IMAGE_ENDPOINT_URL || "",
  permissionMode: "auto",
  maxAgentSteps: 15,
  enableThinking: false,
  enableTools: true,
  workingDirectory: process.cwd(),
  autoApproveReads: true,
  contextWindow: 8192,
  theme: "dark",
  compactThreshold: 12,
  projects: [],
  userName: "Md Najmus Sakib Nahid",
};

function ensureConfigDir(): void {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }
}

export function loadConfig(): SupaConfig {
  ensureConfigDir();
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<SupaConfig>;
      const merged = { ...DEFAULT_CONFIG, ...parsed };
      // Don't let empty saved values override defaults
      if (!merged.userName) merged.userName = DEFAULT_CONFIG.userName;
      return merged;
    }
  } catch {
    // fall through to defaults
  }
  return { ...DEFAULT_CONFIG };
}

export function saveConfig(config: Partial<SupaConfig>): SupaConfig {
  ensureConfigDir();
  const current = loadConfig();
  const merged = { ...current, ...config };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2), "utf8");
  return merged;
}

export function getConfigPath(): string {
  return CONFIG_FILE;
}

export function getSessionsDir(): string {
  ensureConfigDir();
  return SESSIONS_DIR;
}

export function resolveWorkingPath(relativePath: string, workingDir?: string): string {
  const base = workingDir || loadConfig().workingDirectory;
  const cleaned = String(relativePath || "").replace(/^[/\\]+/, "");
  const resolved = path.resolve(base, cleaned);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error(`Access denied: path must stay inside ${base}`);
  }
  return resolved;
}
