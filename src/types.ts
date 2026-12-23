export type MessageRole = "system" | "user" | "assistant" | "tool";

export interface ToolCallFunction {
  name: string;
  arguments: Record<string, unknown> | string;
}

export interface ToolCall {
  id?: string;
  function: ToolCallFunction;
}

export interface ChatMessage {
  role: MessageRole;
  content: string;
  tool_calls?: ToolCall[];
  tool_name?: string;
}

export interface ToolParameterSchema {
  type: "object";
  properties: Record<
    string,
    {
      type: string;
      description: string;
      items?: { type: string };
    }
  >;
  required: string[];
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: ToolParameterSchema;
  };
}

export interface ToolExecutionResult {
  ok: boolean;
  output: string;
  durationMs: number;
}

export interface MemoryEntry {
  key: string;
  value: string;
  updatedAt: string;
}

export interface PlanStep {
  text: string;
  done: boolean;
}

export interface Plan {
  id: string;
  title: string;
  steps: PlanStep[];
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HealthResult {
  online: boolean;
  endpoint: string;
  backend?: "ollama" | "gradio";
  latencyMs?: number;
  error?: string;
}

export interface AgentStreamRequest {
  message: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  endpoint?: string;
  imageEndpoint?: string;
  enableThinking?: boolean;
  enableTools?: boolean;
  systemPrompt?: string;
}

export type AgentStreamEvent =
  | {
      type: "tool_start";
      id: string;
      name: string;
      args: Record<string, unknown>;
    }
  | {
      type: "tool_progress";
      id: string;
      name: string;
      percent: number;
      stage: string;
    }
  | {
      type: "tool_end";
      id: string;
      name: string;
      args: Record<string, unknown>;
      ok: boolean;
      output: string;
      durationMs: number;
    }
  | {
      type: "delta";
      reply: string;
      thinking: string;
      isThinking: boolean;
      ttftMs: number | null;
      durationMs: number;
    }
  | {
      type: "done";
      reply: string;
      thinking: string;
      truncatedThinking?: boolean;
      ttftMs: number | null;
      durationMs: number;
      tokensPerSec: number | null;
      toolCount: number;
    }
  | {
      type: "error";
      error: string;
    }
  | {
      type: "permission_request";
      id: string;
      toolName: string;
      args: Record<string, unknown>;
      risk: string;
      reason: string;
    };
