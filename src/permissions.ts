import type { PermissionMode } from "./config.ts";

export type { PermissionMode } from "./config.ts";

export type RiskLevel = "safe" | "caution" | "dangerous";

export interface PermissionRequest {
  toolName: string;
  args: Record<string, unknown>;
  risk: RiskLevel;
  reason: string;
}

export interface PermissionDecision {
  approved: boolean;
  remember?: boolean;
}

const rememberedApprovals = new Set<string>();

export function classifyRisk(toolName: string, args: Record<string, unknown>): { risk: RiskLevel; reason: string } {
  switch (toolName) {
    case "read_file":
    case "read_project_file":
    case "list_files":
    case "list_project_files":
    case "glob":
    case "grep":
    case "git_status":
    case "git_diff":
    case "git_log":
    case "git_branch":
    case "analyze_code":
    case "get_current_time":
    case "web_search":
    case "fetch_url":
    case "query_json":
    case "summarize_csv":
    case "recall_memory":
      return { risk: "safe", reason: "Read-only operation" };

    case "write_file":
    case "write_project_file":
    case "apply_patch":
    case "move_file":
    case "run_tests":
    case "http_request":
    case "save_memory":
    case "manage_tasks":
    case "create_plan":
      return { risk: "caution", reason: "Modifies files or state" };

    case "shell":
    case "run_code":
    case "delete_file":
    case "git_commit":
    case "git_push":
    case "git_checkout":
    case "git_reset":
    case "delete_memory":
    case "revert_file":
    case "generate_image":
      return { risk: "dangerous", reason: "Can execute arbitrary commands or delete data" };

    default:
      return { risk: "caution", reason: "Unknown operation" };
  }
}

export function canAutoApprove(toolName: string, args: Record<string, unknown>, mode: PermissionMode): boolean {
  const { risk } = classifyRisk(toolName, args);
  const sig = `${toolName}:${JSON.stringify(args)}`;

  if (rememberedApprovals.has(sig)) return true;

  switch (mode) {
    case "full":
      return true;
    case "auto":
      return risk === "safe" || risk === "caution";
    case "read-only":
      return risk === "safe";
    default:
      return false;
  }
}

export function rememberApproval(toolName: string, args: Record<string, unknown>): void {
  rememberedApprovals.add(`${toolName}:${JSON.stringify(args)}`);
}

export function clearRememberedApprovals(): void {
  rememberedApprovals.clear();
}

export function describeMode(mode: PermissionMode): string {
  switch (mode) {
    case "read-only":
      return "Read-only: only safe read operations allowed. All writes/shell require manual approval.";
    case "auto":
      return "Auto: safe + caution operations auto-approved. Dangerous ops (shell, delete, git write) ask once.";
    case "full":
      return "Full access (YOLO): everything runs without asking. Use with caution.";
  }
}
