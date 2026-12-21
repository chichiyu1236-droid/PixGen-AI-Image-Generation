/** Shared contracts between the agent loop, brains, and tools. */

export type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ToolResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; retryable: boolean };

export type CanvasItem = {
  generationId: string;
  imageUrl: string;
  origin: "agent" | "agent_edit" | "agent_variant" | "classic";
  version: string;
  /** Label of the canvas item this one was derived from, if any. */
  basedOn: string | null;
  promptSummary: string;
  createdAt: string;
};

export type BrainContext = {
  canvas: CanvasItem[];
  selectedGenerationId: string | null;
};

export type ToolCallSpec = {
  id: string;
  toolName: string;
  args: unknown;
};

export type BrainTurnMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCallSpec[] }
  | { role: "tool"; toolCallId?: string; toolName: string; result: ToolResult };

export type BrainTurnRequest = {
  messages: BrainTurnMessage[];
  tools: ToolDefinition[];
  context: BrainContext;
};

export type BrainTurnResponse =
  | { kind: "text"; text: string }
  | { kind: "tool_call"; id?: string; toolName: string; args: unknown }
  | { kind: "tool_calls"; content?: string; calls: ToolCallSpec[] };

export interface AgentBrain {
  respond(input: BrainTurnRequest): Promise<BrainTurnResponse>;
}

export type AgentProgressEvent =
  | { type: "status"; stage: "thinking"; message: string }
  | { type: "tool_start"; tool: string; label: string }
  | { type: "tool_done"; tool: string; label: string; ok: boolean; creditsDeducted?: number };

/** Ordered, UI-renderable record of one assistant turn. */
export type TraceItem =
  | { type: "step"; name: string; status: "running" | "done" | "failed"; detail?: string }
  | { type: "tool"; name: string; argsSummary: string; costCredits: number; status: "done" | "failed"; detail?: string }
  | { type: "image"; generationId: string; imageUrl: string; version: string; origin: CanvasItem["origin"] };
