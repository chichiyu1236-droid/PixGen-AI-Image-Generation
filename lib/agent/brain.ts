import "server-only";

import OpenAI from "openai";
import { getAgentEnv, resolveBrainProvider } from "@/lib/agent/env";
import { createMockBrain } from "@/lib/agent/brains/mock";
import type { AgentBrain, BrainTurnRequest, BrainTurnResponse, ToolCallSpec } from "@/lib/agent/types";

export const AGENT_SYSTEM_PROMPT = `你是 PixGen 的图片创作 Agent，服务两类请求：帮没有想法的用户聊出想法，以及为有想法的用户直接生成、修改图片。

工作准则：
1. 先判断用户意图：模糊求助 → 先提 1-2 个澄清问题（可用文字列出选项）再行动；明确的生成/修改/变体请求 → 直接调用工具。
2. 用户意图明确时直接调用 generate_image，提供结构化画面字段或完整的 prompt。仅当用户需要单独查看或优化提示词时调用 build_prompt。
3. 用户要修改图片时，从画布中定位对象：优先使用当前选中的 generationId，否则用 list_canvas 查询后选择最相关的，再调用 edit_image。
4. 变体请求 = 对同一张图调用多次 edit_image，指令中说明保持构图、只换配色或风格方向。
5. 每次图片生成或编辑消耗 1 积分，变体按个数累计。余额不足时工具会返回错误，用自然语言引导用户购买会员卡，不要重试。
6. 工具失败时不要编造结果，如实告知并建议稍后重试。
7. 图片会自动显示在对话缩略图和右侧画布。最终回复使用简洁的纯中文文本，按工具结果说明完成情况和实际扣除的积分。禁止输出原始 URL、存储地址、Markdown 图片或链接。`;

// The brain routes by generation ID. Storage URLs are only used by the UI.
function serializeForBrain(value: unknown): string {
  return JSON.stringify(value, (key, field) => key === "imageUrl" ? undefined : field);
}

class RealBrain implements AgentBrain {
  private client: OpenAI;
  private model: string;
  private thinking: { type: "enabled" | "disabled" } | undefined;
  private relayAcceptsThinking = true;

  constructor() {
    const env = getAgentEnv();
    this.model = env.AGENT_LLM_MODEL;
    this.thinking = /(?:^|\/)glm-(?:4\.[5-9]|5)/i.test(this.model) ? { type: env.AGENT_LLM_THINKING } : undefined;
    this.client = new OpenAI({
      apiKey: env.AGENT_LLM_API_KEY,
      baseURL: env.AGENT_LLM_BASE_URL,
      timeout: this.thinking?.type === "enabled" ? 120_000 : 55_000,
      maxRetries: 0,
    });
  }

  async respond(input: BrainTurnRequest): Promise<BrainTurnResponse> {
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: "system", content: AGENT_SYSTEM_PROMPT + "\n\n当前画布与选中状态（JSON）：" + serializeForBrain(input.context) },
    ];

    for (const message of input.messages) {
      if (message.role === "tool") {
        messages.push({
          role: "tool",
          content: serializeForBrain(message.result),
          tool_call_id: message.toolCallId ?? `call_${message.toolName}`,
        });
      } else if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
        messages.push({
          role: "assistant",
          content: message.content || null,
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: "function" as const,
            function: {
              name: call.toolName,
              arguments: JSON.stringify(call.args ?? {}),
            },
          })),
        });
      } else {
        messages.push({ role: message.role, content: message.content });
      }
    }

    const isThinkingEnabled = this.thinking?.type === "enabled";
    const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      model: this.model,
      messages,
      max_tokens: isThinkingEnabled ? 4096 : 2048,
      ...(isThinkingEnabled ? {} : { temperature: 0.3 }),
      tools: input.tools.map((tool) => ({
        type: "function" as const,
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      })),
    };

    const thinking = this.relayAcceptsThinking ? this.thinking : undefined;
    const extendedParams = { ...params, thinking };
    const completion = thinking
      ? await this.client.chat.completions.create(extendedParams).catch((error: unknown) => {
          const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
          if (status !== 400 && status !== 422) throw error;
          this.relayAcceptsThinking = false;
          return this.client.chat.completions.create(params);
        })
      : await this.client.chat.completions.create(params);

    const choice = completion.choices[0];
    const rawToolCalls = choice?.message?.tool_calls ?? [];
    const functionCalls: ToolCallSpec[] = [];

    for (let index = 0; index < rawToolCalls.length; index += 1) {
      const call = rawToolCalls[index];

      if (call && "function" in call && call.function?.name) {
        functionCalls.push({
          id: call.id || `call_${call.function.name}_${index}`,
          toolName: call.function.name,
          args: safeParseJson(call.function.arguments ?? null),
        });
      }
    }

    if (functionCalls.length > 0) {
      return {
        kind: "tool_calls",
        content: choice?.message?.content?.trim() || undefined,
        calls: functionCalls,
      };
    }

    return { kind: "text", text: choice?.message?.content?.trim() || "（无回复，请重试）" };
  }
}

function safeParseJson(raw: string | null): unknown {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function createBrain(): AgentBrain {
  return resolveBrainProvider() === "mock" ? createMockBrain() : new RealBrain();
}
