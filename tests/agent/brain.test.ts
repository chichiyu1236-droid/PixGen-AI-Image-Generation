import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBrain } from "@/lib/agent/brain";
import { createMockBrain } from "@/lib/agent/brains/mock";
import type { BrainTurnRequest, ToolDefinition } from "@/lib/agent/types";

const openaiChatMocks = vi.hoisted(() => {
  const create = vi.fn();
  const OpenAI = vi.fn(() => ({
    chat: {
      completions: {
        create,
      },
    },
  }));

  return { create, OpenAI };
});

vi.mock("openai", () => ({
  default: openaiChatMocks.OpenAI,
}));

const tools: ToolDefinition[] = [];
const canvas = [
  { generationId: "gen-1", imageUrl: "https://example.test/1.png", origin: "agent", version: "图 1 · v1", promptSummary: "护肤品主图", createdAt: new Date().toISOString() },
] as BrainTurnRequest["context"]["canvas"];

function request(userText: string, contextOverrides: Partial<BrainTurnRequest["context"]> = {}): BrainTurnRequest {
  return {
    messages: [{ role: "user", content: userText }],
    tools,
    context: { canvas, selectedGenerationId: null, ...contextOverrides },
  };
}

async function drain(userText: string, contextOverrides: Partial<BrainTurnRequest["context"]> = {}) {
  const brain = createMockBrain();
  const actions: Array<{ kind: "tool_call"; toolName: string; args: unknown }> = [];
  let response = await brain.respond(request(userText, contextOverrides));
  let guard = 0;

  while ((response.kind === "tool_call" || response.kind === "tool_calls") && guard < 10) {
    const batch =
      response.kind === "tool_calls"
        ? response.calls.map((call) => ({ kind: "tool_call" as const, toolName: call.toolName, args: call.args }))
        : [response];
    actions.push(...batch);
    response = await brain.respond({
      messages: [
        { role: "user", content: userText },
        ...batch.map((call) => ({
          role: "tool" as const,
          toolName: call.toolName,
          result: { ok: true as const, data: { generationId: "gen-new" } },
        })),
      ],
      tools,
      context: { canvas, selectedGenerationId: null, ...contextOverrides },
    });
    guard += 1;
  }

  return { calls: actions, final: response };
}

describe("mock brain intent routing", () => {
  it("asks a clarifying question for fuzzy requests on an empty canvas", async () => {
    const { final } = await drain("我想发个小红书，但完全没想好要什么图", { canvas: [], selectedGenerationId: null });

    expect(final.kind).toBe("text");
    if (final.kind === "text") expect(final.text).toContain("聊出来");
  });

  it("plans direct generation for a concrete request", async () => {
    const { calls, final } = await drain("做一张高端护肤品的电商海报，极简风格", { canvas: [], selectedGenerationId: null });

    expect(calls.map((call) => call.toolName)).toEqual(["generate_image"]);

    if (calls[0].kind === "tool_call") {
      expect(calls[0].args).toMatchObject({ imageType: "ecommerce_hero", style: "premium_minimal", subject: "做一张高端护肤品的电商海报，极简风格" });
    }

    expect(final.kind).toBe("text");
  });

  it("edits the selected image when one is selected", async () => {
    const { calls } = await drain("背景换成樱花色调", { selectedGenerationId: "gen-1" });

    expect(calls).toHaveLength(1);

    if (calls[0].kind === "tool_call") {
      expect(calls[0].toolName).toBe("edit_image");
      expect(calls[0].args).toMatchObject({ generationId: "gen-1", instruction: "背景换成樱花色调" });
    }
  });

  it("falls back to the latest canvas image for edit requests without selection", async () => {
    const { calls } = await drain("把背景换成樱花", { selectedGenerationId: null });

    if (calls[0].kind === "tool_call") {
      expect(calls[0].args).toMatchObject({ generationId: "gen-1" });
    }
  });

  it("produces two edit calls for variant requests", async () => {
    const { calls, final } = await drain("给这张图生成两个不同配色的变体", { selectedGenerationId: "gen-1" });

    expect(calls.map((call) => call.toolName)).toEqual(["edit_image", "edit_image"]);
    expect(final.kind).toBe("text");
  });

  it("answers honestly after a tool failure instead of continuing the plan", async () => {
    const brain = createMockBrain();
    const first = await brain.respond(request("做一张海报", { canvas: [], selectedGenerationId: null }));

    expect(first.kind).toBe("tool_call");

    const second = await brain.respond({
      messages: [
        { role: "user", content: "做一张海报" },
        { role: "tool", toolName: "build_prompt", result: { ok: false, error: "provider_unavailable", retryable: true } },
      ],
      tools,
      context: { canvas: [], selectedGenerationId: null },
    });

    expect(second.kind).toBe("text");

    if (second.kind === "text") {
      expect(second.text).toContain("失败");
      expect(second.text).toContain("没有扣积分");
    }
  });

  it("guides to purchase on insufficient credits", async () => {
    const brain = createMockBrain();
    const first = await brain.respond(request("做一张海报", { canvas: [], selectedGenerationId: null }));
    expect(first.kind).toBe("tool_call");

    const second = await brain.respond({
      messages: [
        { role: "user", content: "做一张海报" },
        { role: "tool", toolName: "build_prompt", result: { ok: false, error: "insufficient_credits", retryable: false } },
      ],
      tools,
      context: { canvas: [], selectedGenerationId: null },
    });

    if (second.kind === "text") expect(second.text).toContain("积分");
  });
});

describe("RealBrain OpenAI tool-call protocol", () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    openaiChatMocks.create.mockReset();
    openaiChatMocks.OpenAI.mockClear();
    process.env = {
      ...ORIGINAL_ENV,
      AGENT_PROVIDER: "real",
      AGENT_LLM_API_KEY: "test-llm-key",
      AGENT_LLM_BASE_URL: "https://llm.example.com/v1",
      AGENT_LLM_MODEL: "glm-4.6",
      AGENT_LLM_THINKING: "disabled",
    };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it.each([400, 422])("defaults to disabled thinking and retries a relay rejection (%i) once without it", async (status) => {
    openaiChatMocks.create.mockRejectedValueOnce(Object.assign(new Error("Unsupported thinking field"), { status }));
    openaiChatMocks.create.mockResolvedValueOnce({ choices: [{ message: { content: "好的" } }] });

    const brain = createBrain();
    await expect(brain.respond(request("你好"))).resolves.toEqual({ kind: "text", text: "好的" });
    expect(openaiChatMocks.create).toHaveBeenCalledTimes(2);
    expect(openaiChatMocks.create.mock.calls[0][0]).toMatchObject({ thinking: { type: "disabled" } });
    expect(openaiChatMocks.create.mock.calls[1][0]).not.toHaveProperty("thinking");
    openaiChatMocks.create.mockResolvedValueOnce({ choices: [{ message: { content: "已完成" } }] });
    await expect(brain.respond(request("继续"))).resolves.toEqual({ kind: "text", text: "已完成" });
    expect(openaiChatMocks.create).toHaveBeenCalledTimes(3);
    expect(openaiChatMocks.create.mock.calls[2][0]).not.toHaveProperty("thinking");
  });

  it("uses fast settings for a provider-prefixed GLM ID without retrying a 503", async () => {
    process.env.AGENT_LLM_MODEL = "zai-org/GLM-4.6";
    const error = Object.assign(new Error("Provider unavailable"), { status: 503 });
    openaiChatMocks.create.mockRejectedValueOnce(error);

    const brain = createBrain();
    await expect(brain.respond(request("你好"))).rejects.toBe(error);
    expect(openaiChatMocks.create).toHaveBeenCalledTimes(1);
    expect(openaiChatMocks.create.mock.calls[0][0]).toMatchObject({ thinking: { type: "disabled" } });
  });

  it.each([
    ["glm-5", "enabled", { type: "enabled" }, 4096, undefined],
    ["glm-4.6", "disabled", { type: "disabled" }, 2048, 0.3],
    ["gpt-4o-mini", "enabled", undefined, 2048, 0.3],
    ["gpt-4o-mini", "disabled", undefined, 2048, 0.3],
  ] as const)("respects thinking support, bounded max_tokens, and temperature for %s (%s)", async (model, thinkingMode, thinking, maxTokens, temperature) => {
    process.env.AGENT_LLM_MODEL = model;
    process.env.AGENT_LLM_THINKING = thinkingMode;
    openaiChatMocks.create.mockResolvedValueOnce({ choices: [{ message: { content: "好的" } }] });

    await createBrain().respond(request("你好"));
    const sent = openaiChatMocks.create.mock.calls[0][0];
    expect(sent.thinking).toEqual(thinking);
    expect(sent.max_tokens).toBe(maxTokens);
    expect(sent.temperature).toBe(temperature);
  });

  it("extracts all tool_calls even when a relay returns finish_reason='stop'", async () => {
    openaiChatMocks.create.mockResolvedValueOnce({
      choices: [
        {
          finish_reason: "stop",
          message: {
            content: "马上生成两个变体",
            tool_calls: [
              {
                id: "call_1",
                type: "function",
                function: {
                  name: "edit_image",
                  arguments: JSON.stringify({ generationId: "gen-1", instruction: "海洋蓝", kind: "variant" }),
                },
              },
              {
                id: "call_2",
                type: "function",
                function: {
                  name: "edit_image",
                  arguments: JSON.stringify({ generationId: "gen-1", instruction: "森林绿", kind: "variant" }),
                },
              },
            ],
          },
        },
      ],
    });

    const brain = createBrain();
    const response = await brain.respond(request("生成两个不同配色变体", { selectedGenerationId: "gen-1" }));

    expect(response).toEqual({
      kind: "tool_calls",
      content: "马上生成两个变体",
      calls: [
        {
          id: "call_1",
          toolName: "edit_image",
          args: { generationId: "gen-1", instruction: "海洋蓝", kind: "variant" },
        },
        {
          id: "call_2",
          toolName: "edit_image",
          args: { generationId: "gen-1", instruction: "森林绿", kind: "variant" },
        },
      ],
    });
  });

  it("serializes assistant toolCalls and matches each tool message tool_call_id", async () => {
    openaiChatMocks.create.mockResolvedValueOnce({
      choices: [{ finish_reason: "stop", message: { content: "两个变体已完成" } }],
    });

    const brain = createBrain();
    const response = await brain.respond({
      messages: [
        { role: "user", content: "生成两个变体" },
        {
          role: "assistant",
          content: "",
          toolCalls: [
            { id: "call_a", toolName: "edit_image", args: { generationId: "gen-1", instruction: "海洋蓝" } },
            { id: "call_b", toolName: "edit_image", args: { generationId: "gen-1", instruction: "森林绿" } },
          ],
        },
        { role: "tool", toolCallId: "call_a", toolName: "edit_image", result: { ok: true, data: { generationId: "gen-2", imageUrl: "https://example.test/2.png" } } },
        { role: "tool", toolCallId: "call_b", toolName: "edit_image", result: { ok: false, error: "insufficient_credits", retryable: false } },
      ],
      tools,
      context: { canvas, selectedGenerationId: "gen-1" },
    });

    expect(response).toEqual({ kind: "text", text: "两个变体已完成" });

    const sent = openaiChatMocks.create.mock.calls[0][0] as { messages: Array<Record<string, unknown>> };
    expect(sent.messages[2]).toEqual({
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call_a",
          type: "function",
          function: {
            name: "edit_image",
            arguments: JSON.stringify({ generationId: "gen-1", instruction: "海洋蓝" }),
          },
        },
        {
          id: "call_b",
          type: "function",
          function: {
            name: "edit_image",
            arguments: JSON.stringify({ generationId: "gen-1", instruction: "森林绿" }),
          },
        },
      ],
    });
    expect(sent.messages[3]).toMatchObject({ role: "tool", tool_call_id: "call_a", content: '{"ok":true,"data":{"generationId":"gen-2"}}' });
    expect(sent.messages[0].content).not.toContain(canvas[0].imageUrl);
    expect(sent.messages[4]).toMatchObject({ role: "tool", tool_call_id: "call_b" });
  });
});
