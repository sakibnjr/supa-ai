import fs from "node:fs";
import path from "node:path";
import type { MemoryEntry } from "./types.ts";

const DATA_DIR = path.resolve(process.cwd(), "data");
const MEMORY_FILE = path.join(DATA_DIR, "memory.json");

function ensureStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(MEMORY_FILE)) {
    fs.writeFileSync(MEMORY_FILE, "[]", "utf8");
  }
}

export function listMemories(): MemoryEntry[] {
  ensureStore();
  try {
    const raw = fs.readFileSync(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MemoryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeMemories(entries: MemoryEntry[]): void {
  ensureStore();
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(entries, null, 2), "utf8");
}

export function saveMemory(key: string, value: string): MemoryEntry {
  const cleanKey = key.trim().slice(0, 120);
  const cleanValue = value.trim().slice(0, 2000);
  const entries = listMemories();
  const entry: MemoryEntry = {
    key: cleanKey,
    value: cleanValue,
    updatedAt: new Date().toISOString(),
  };
  const idx = entries.findIndex((e) => e.key.toLowerCase() === cleanKey.toLowerCase());
  if (idx >= 0) {
    entries[idx] = entry;
  } else {
    entries.unshift(entry);
  }
  writeMemories(entries.slice(0, 100));
  return entry;
}

export function recallMemory(query?: string): MemoryEntry[] {
  const entries = listMemories();
  if (!query || !query.trim()) return entries.slice(0, 20);
  const q = query.trim().toLowerCase();
  return entries.filter(
    (e) => e.key.toLowerCase().includes(q) || e.value.toLowerCase().includes(q)
  );
}

export function deleteMemory(key: string): boolean {
  const entries = listMemories();
  const next = entries.filter((e) => e.key.toLowerCase() !== key.trim().toLowerCase());
  if (next.length === entries.length) return false;
  writeMemories(next);
  return true;
}

export function formatMemoryContext(): string {
  const entries = listMemories().slice(0, 15);
  if (entries.length === 0) return "";
  const lines = entries.map((e) => `- ${e.key}: ${e.value}`);
  return `\n\nPersistent User Memory:\n${lines.join("\n")}`;
}
