import "server-only";

import { getAgentEnv } from "@/lib/agent/env";
import { agentToolDefinitions, runAgentTool, type ToolContext } from "@/lib/agent/tools";
import type { AgentBrain, AgentProgressEvent, BrainContext, BrainTurnMessage, CanvasItem, ToolCallSpec, TraceItem } from "@/lib/agent/types";

export type AgentTurnInput = {
  brain: AgentBrain;
  userText: string;
  /** Prior turns, condensed to user/assistant text messages. */
  history: BrainTurnMessage[];
  /** Canvas state the brain uses to resolve edit targets. */
  context: BrainContext;
  ctx: ToolContext;
  onProgress?: (event: AgentProgressEvent) => void;
};

export type AgentTurnResult = {
  replyText: string;
  trace: TraceItem[];
  toolCalls: { name: string; argsSummary: string; ok: boolean }[];
};

const TOOL_LABELS: Record<string, string> = {
  build_prompt: "组装专业提示词",
  generate_image: "生成图片",
  edit_image: "编辑所选图片",
  generate_variants: "生成变体",
  list_canvas: "查看画布",
};

const TOOL_PROGRESS_LABELS: Record<string, string> = {
  build_prompt: "正在组装专业提示词…",
  generate_image: "正在生成图片（约 20–40 秒）…",
  edit_image: "正在修改选中图片…",
  generate_variants: "正在生成多张变体…",
  list_canvas: "正在查看画布…",
};

export async function runAgentTurn(input: AgentTurnInput): Promise<AgentTurnResult> {
  const { brain, ctx, context, onProgress } = input;
  const maxIterations = getAgentEnv().AGENT_MAX_ITERATIONS;
  const messages: BrainTurnMessage[] = [...input.history, { role: "user", content: input.userText }];
  const workingCanvas: CanvasItem[] = [...context.canvas];
  const trace: TraceItem[] = [];
  const toolCalls: AgentTurnResult["toolCalls"] = [];

  let callSeq = 0;

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    onProgress?.({
      type: "status",
      stage: "thinking",
      message: iteration === 0 ? "正在理解需求并规划步骤…" : "正在确认结果与后续步骤…",
    });
    const response = await brain.respond({
      messages,
      tools: agentToolDefinitions,
      context: {
        ...context,
        canvas: [...workingCanvas],
      },
    });

    if (response.kind === "text") {
      return { replyText: response.text, trace, toolCalls };
    }

    const batch: ToolCallSpec[] =
      response.kind === "tool_calls"
        ? response.calls
        : [
            {
              id: response.id ?? `call_${response.toolName}_${iteration}_${(callSeq += 1)}`,
              toolName: response.toolName,
              args: response.args,
            },
          ];

    if (batch.length === 0) {
      return {
        replyText: (response.kind === "tool_calls" ? response.content : undefined) || "（无回复，请重试）",
        trace,
        toolCalls,
      };
    }

    messages.push({
      role: "assistant",
      content: response.kind === "tool_calls" ? (response.content ?? "") : "",
      toolCalls: batch,
    });

    const batchOutcomes: Array<{ call: ToolCallSpec; result: Awaited<ReturnType<typeof runAgentTool>>; costCredits: number }> = [];

    for (const call of batch) {
      const argsSummary = summarizeArgs(call.args);
      const label = TOOL_LABELS[call.toolName] ?? call.toolName;
      const stepIndex = trace.length;
      trace.push({ type: "step", name: label, status: "running" });
      const variant = call.toolName === "edit_image" && (call.args as { kind?: string } | null)?.kind === "variant";
      const progressTool = variant ? "generate_variants" : call.toolName;
      onProgress?.({ type: "tool_start", tool: call.toolName, label: TOOL_PROGRESS_LABELS[progressTool] ?? "正在执行工具…" });

      const result = await runAgentTool(call.toolName, call.args, ctx);
      const costCredits = result.ok ? Number(result.data.costCredits ?? 0) : 0;
      batchOutcomes.push({ call, result, costCredits });
      onProgress?.({ type: "tool_done", tool: call.toolName, label: TOOL_LABELS[progressTool] ?? label, ok: result.ok, creditsDeducted: costCredits });

      trace[stepIndex] = { type: "step", name: label, status: result.ok ? "done" : "failed" };

      trace.push({
        type: "tool",
        name: call.toolName,
        argsSummary,
        costCredits,
        status: result.ok ? "done" : "failed",
        detail: result.ok ? undefined : result.error,
      });
      toolCalls.push({ name: call.toolName, argsSummary, ok: result.ok });

      if (result.ok) {
        const assetItem = extractCanvasItemFromResult(call, result.data, argsSummary, workingCanvas);
        if (assetItem) {
          if (!workingCanvas.some((existing) => existing.generationId === assetItem.generationId)) {
            workingCanvas.push(assetItem);
          }

          if (assetItem.imageUrl) {
            trace.push({
              type: "image",
              generationId: assetItem.generationId,
              imageUrl: assetItem.imageUrl,
              version: "",
              origin: assetItem.origin,
            });
          }
        }
      }

      messages.push({
        role: "tool",
        toolCallId: call.id,
        toolName: call.toolName,
        result,
      });
    }

    const isTerminalImageBatch =
      batchOutcomes.length > 0 &&
      batchOutcomes.every(
        ({ call, result }) =>
          (call.toolName === "generate_image" || call.toolName === "edit_image") && result.ok,
      );

    if (isTerminalImageBatch) {
      return {
        replyText: buildTerminalImageReply(batchOutcomes),
        trace,
        toolCalls,
      };
    }
  }

  // Iteration budget exhausted: guarantee an honest final assistant message.
  return {
    replyText: "这一轮的步骤有点多，我先停在这里。可以换个说法再试，或直接告诉我要改哪一步。",
    trace,
    toolCalls,
  };
}

function isVariantEdit(
  call: ToolCallSpec,
  result: Awaited<ReturnType<typeof runAgentTool>>,
): boolean {
  if (call.toolName !== "edit_image") return false;
  const argsKind = (call.args as { kind?: unknown } | null)?.kind;
  if (argsKind === "variant") return true;
  if (!result.ok) return false;
  const data = result.data as Record<string, unknown>;
  const asset = data.asset && typeof data.asset === "object" && !Array.isArray(data.asset)
    ? (data.asset as Record<string, unknown>)
    : data;
  return asset.origin === "agent_variant" || asset.kind === "variant" || data.origin === "agent_variant";
}

function buildTerminalImageReply(
  outcomes: Array<{ call: ToolCallSpec; result: Awaited<ReturnType<typeof runAgentTool>>; costCredits: number }>,
): string {
  const count = outcomes.length;
  const credits = outcomes.reduce((sum, item) => sum + (item.costCredits > 0 ? item.costCredits : 1), 0);

  if (count === 1) {
    const single = outcomes[0];
    if (single.call.toolName === "generate_image") {
      return "图片已生成（消耗 1 积分），已放入右侧画布。点击画面即可选中继续修改。";
    }
    if (isVariantEdit(single.call, single.result)) {
      return "新变体已生成（消耗 1 积分），已放入右侧画布，原版已保留。";
    }
    return "图片已修改完成（消耗 1 积分），新版本已放入右侧画布，原版已保留。";
  }

  if (outcomes.every(({ call, result }) => isVariantEdit(call, result))) {
    return `已生成 ${count} 张新变体（共消耗 ${credits} 积分），已放入右侧画布，原版均已保留。`;
  }

  return `已完成 ${count} 张图片创作（共消耗 ${credits} 积分），全部已放入右侧画布。点击任意一张即可继续修改。`;
}

function parseVersionDepth(version: string): number {
  const match = /v(\d+)$/.exec(version);
  return match ? Number(match[1]) : 1;
}

function resolveCanvasOrigin(
  call: ToolCallSpec,
  assetRecord: Record<string, unknown>,
  rawData: Record<string, unknown>,
): CanvasItem["origin"] {
  const candidate = assetRecord.origin ?? rawData.origin;
  if (candidate === "agent" || candidate === "agent_edit" || candidate === "agent_variant" || candidate === "classic") {
    return candidate;
  }

  const kind = assetRecord.kind ?? rawData.kind ?? (call.args as { kind?: unknown } | null)?.kind;
  if (call.toolName === "edit_image") {
    return kind === "variant" ? "agent_variant" : "agent_edit";
  }

  return "agent";
}

function extractCanvasItemFromResult(
  call: ToolCallSpec,
  rawData: Record<string, unknown>,
  argsSummary: string,
  workingCanvas: readonly CanvasItem[],
): CanvasItem | null {
  if (call.toolName !== "generate_image" && call.toolName !== "edit_image") {
    const image = rawData as Partial<CanvasItem> & { imageUrl?: string };
    if (image.generationId && image.imageUrl) {
      return {
        generationId: image.generationId,
        imageUrl: image.imageUrl,
        origin: image.origin ?? "agent",
        version: image.version ?? "",
        basedOn: image.basedOn ?? null,
        promptSummary: image.promptSummary ?? "",
        createdAt: image.createdAt ?? new Date().toISOString(),
      };
    }
    return null;
  }

  const assetRecord =
    rawData.asset && typeof rawData.asset === "object" && !Array.isArray(rawData.asset)
      ? (rawData.asset as Record<string, unknown>)
      : rawData;

  const generationId =
    typeof assetRecord.generationId === "string"
      ? assetRecord.generationId
      : typeof rawData.generationId === "string"
        ? rawData.generationId
        : undefined;

  if (!generationId) {
    return null;
  }

  const imageUrl =
    typeof assetRecord.imageUrl === "string"
      ? assetRecord.imageUrl
      : typeof rawData.imageUrl === "string"
        ? rawData.imageUrl
        : "";

  const argsRecord = call.args && typeof call.args === "object" ? (call.args as Record<string, unknown>) : null;
  const parentGenerationId =
    typeof assetRecord.parentGenerationId === "string"
      ? assetRecord.parentGenerationId
      : typeof rawData.parentGenerationId === "string"
        ? rawData.parentGenerationId
        : typeof assetRecord.parentId === "string"
          ? assetRecord.parentId
          : typeof rawData.parentId === "string"
            ? rawData.parentId
            : call.toolName === "edit_image" && typeof argsRecord?.generationId === "string"
              ? argsRecord.generationId
              : null;

  const parentItem = parentGenerationId
    ? workingCanvas.find((item) => item.generationId === parentGenerationId) ?? null
    : null;
  const depth = parentItem ? parseVersionDepth(parentItem.version) + 1 : 1;
  const version =
    (typeof assetRecord.version === "string" && assetRecord.version) ||
    (typeof assetRecord.label === "string" && assetRecord.label) ||
    `图 ${workingCanvas.length + 1} · v${depth}`;
  const basedOn =
    typeof assetRecord.basedOn === "string"
      ? assetRecord.basedOn
      : parentItem
        ? parentItem.version
        : null;

  return {
    generationId,
    imageUrl,
    origin: resolveCanvasOrigin(call, assetRecord, rawData),
    version,
    basedOn,
    promptSummary: typeof assetRecord.promptSummary === "string" ? assetRecord.promptSummary : argsSummary.slice(0, 80),
    createdAt: typeof assetRecord.createdAt === "string" ? assetRecord.createdAt : new Date().toISOString(),
  };
}

function summarizeArgs(args: unknown): string {
  if (!args || typeof args !== "object") return "";

  const record = args as Record<string, unknown>;

  if (typeof record.instruction === "string") {
    return `instruction: ${record.instruction}`;
  }

  if (typeof record.subject === "string" && record.subject.trim()) {
    return `subject: ${record.subject}`;
  }

  if (typeof record.prompt === "string" && record.prompt.trim()) {
    return `prompt: ${record.prompt.trim()}`;
  }

  return "";
}
