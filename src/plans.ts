import fs from "node:fs";
import path from "node:path";
import type { Plan, PlanStep } from "./types.ts";

const DATA_DIR = path.resolve(process.cwd(), "data");
const PLANS_FILE = path.join(DATA_DIR, "plans.json");

function ensureStore(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(PLANS_FILE)) fs.writeFileSync(PLANS_FILE, "[]", "utf8");
}

export function listPlans(): Plan[] {
  ensureStore();
  try {
    const raw = fs.readFileSync(PLANS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Plan[]) : [];
  } catch {
    return [];
  }
}

function writePlans(plans: Plan[]): void {
  ensureStore();
  fs.writeFileSync(PLANS_FILE, JSON.stringify(plans, null, 2), "utf8");
}

export function createPlan(title: string, stepTexts: string[]): Plan {
  const cleanTitle = title.trim().slice(0, 200);
  if (!cleanTitle) throw new Error("Plan title is required");
  const steps: PlanStep[] = stepTexts
    .map((s) => String(s || "").trim().slice(0, 300))
    .filter((s) => s.length > 0)
    .map((text) => ({ text, done: false }));
  if (steps.length === 0) throw new Error("At least one plan step is required");

  const now = new Date().toISOString();
  const plan: Plan = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: cleanTitle,
    steps,
    completed: false,
    createdAt: now,
    updatedAt: now,
  };
  const plans = listPlans();
  plans.unshift(plan);
  writePlans(plans.slice(0, 50));
  return plan;
}

export function advancePlan(id: string): Plan | null {
  const plans = listPlans();
  const plan = plans.find((p) => p.id === id);
  if (!plan) return null;
  const nextStep = plan.steps.find((s) => !s.done);
  if (nextStep) {
    nextStep.done = true;
  }
  plan.completed = plan.steps.every((s) => s.done);
  plan.updatedAt = new Date().toISOString();
  writePlans(plans);
  return plan;
}

export function completePlan(id: string): Plan | null {
  const plans = listPlans();
  const plan = plans.find((p) => p.id === id);
  if (!plan) return null;
  for (const step of plan.steps) step.done = true;
  plan.completed = true;
  plan.updatedAt = new Date().toISOString();
  writePlans(plans);
  return plan;
}

export function deletePlan(id: string): boolean {
  const plans = listPlans();
  const next = plans.filter((p) => p.id !== id);
  if (next.length === plans.length) return false;
  writePlans(next);
  return true;
}
