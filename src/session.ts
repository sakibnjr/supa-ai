import fs from "node:fs";
import path from "node:path";
import { getSessionsDir } from "./config.ts";

export interface SessionMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  toolCalls?: number;
}

export interface Session {
  id: string;
  title: string;
  workingDirectory: string;
  createdAt: string;
  updatedAt: string;
  messages: SessionMessage[];
  totalToolCalls: number;
  totalTokens: number;
}

function sessionFile(id: string): string {
  return path.join(getSessionsDir(), `${id}.json`);
}

export function createSession(workingDirectory: string, title?: string): Session {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const now = new Date().toISOString();
  const session: Session = {
    id,
    title: title || `Session ${new Date().toLocaleString()}`,
    workingDirectory,
    createdAt: now,
    updatedAt: now,
    messages: [],
    totalToolCalls: 0,
    totalTokens: 0,
  };
  saveSession(session);
  return session;
}

export function saveSession(session: Session): void {
  session.updatedAt = new Date().toISOString();
  fs.writeFileSync(sessionFile(session.id), JSON.stringify(session, null, 2), "utf8");
}

export function loadSession(id: string): Session | null {
  const file = sessionFile(id);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Session;
  } catch {
    return null;
  }
}

export function listSessions(): Session[] {
  const dir = getSessionsDir();
  if (!fs.existsSync(dir)) return [];
  const sessions: Session[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    try {
      const s = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as Session;
      sessions.push(s);
    } catch { /* skip corrupt */ }
  }
  return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteSession(id: string): boolean {
  const file = sessionFile(id);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

export function addMessage(session: Session, message: SessionMessage): void {
  session.messages.push(message);
  if (message.toolCalls) session.totalToolCalls += message.toolCalls;
  saveSession(session);
}

export function compactSessionMessages(messages: SessionMessage[], keepLast = 6): { compacted: SessionMessage[]; summary: string } {
  if (messages.length <= keepLast + 2) {
    return { compacted: messages, summary: "" };
  }
  const toCompact = messages.slice(0, messages.length - keepLast);
  const keep = messages.slice(messages.length - keepLast);
  const summary = toCompact
    .map((m) => `[${m.role}]: ${m.content.slice(0, 300)}`)
    .join("\n");
  const summaryMsg: SessionMessage = {
    role: "system",
    content: `Previous conversation summary (${toCompact.length} messages compacted):\n${summary}`,
    timestamp: new Date().toISOString(),
  };
  return { compacted: [summaryMsg, ...keep], summary };
}
