import fs from "node:fs";
import path from "node:path";

export interface AgentTask {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const TASKS_FILE = path.join(DATA_DIR, "tasks.json");

function ensureStore(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(TASKS_FILE)) fs.writeFileSync(TASKS_FILE, "[]", "utf8");
}

export function listTasks(): AgentTask[] {
  ensureStore();
  try {
    const raw = fs.readFileSync(TASKS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AgentTask[]) : [];
  } catch {
    return [];
  }
}

function writeTasks(tasks: AgentTask[]): void {
  ensureStore();
  fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2), "utf8");
}

export function addTask(title: string): AgentTask {
  const clean = title.trim().slice(0, 240);
  if (!clean) throw new Error("Task title is required");
  const tasks = listTasks();
  const task: AgentTask = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: clean,
    done: false,
    createdAt: new Date().toISOString(),
  };
  tasks.unshift(task);
  writeTasks(tasks.slice(0, 100));
  return task;
}

export function toggleTask(id: string, done?: boolean): AgentTask | null {
  const tasks = listTasks();
  const task = tasks.find((t) => t.id === id);
  if (!task) return null;
  task.done = typeof done === "boolean" ? done : !task.done;
  writeTasks(tasks);
  return task;
}

export function deleteTask(id: string): boolean {
  const tasks = listTasks();
  const next = tasks.filter((t) => t.id !== id);
  if (next.length === tasks.length) return false;
  writeTasks(next);
  return true;
}
