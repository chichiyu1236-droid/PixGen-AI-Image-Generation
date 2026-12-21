import { beforeEach, describe, expect, it, vi } from "vitest";
import { runAgentTurn, type AgentTurnInput } from "@/lib/agent/loop";
import type { ToolContext } from "@/lib/agent/tools";
import type { AgentBrain, BrainTurnResponse, ToolResult } from "@/lib/agent/types";
import type { Database } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/agent/tools", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/agent/tools")>();

  return {
    ...original,
    runAgentTool: vi.fn(),
  };
});

vi.mock("@/lib/agent/env", () => ({
  getAgentEnv: () => ({ AGENT_MAX_ITERATIONS: 3, AGENT_PROVIDER: "mock" }),
}));

import { runAgentTool } from "@/lib/agent/tools";

/** Brain that replays scripted responses in order. */
function scriptedBrain(responses: BrainTurnResponse[]): AgentBrain {
  let index = 0;

  return {
    async respond() {
      const response = responses[index];
      index += 1;
      return response ?? { kind: "text", text: "（结束）" };
    },
  };
}

function toolResult(overrides: Partial<ToolResult> = {}): ToolResult {
  return { ok: true, data: {}, ...overrides } as ToolResult;
}

function turnInput(brain: AgentBrain): AgentTurnInput {
  return {
    brain,
    userText: "做一张海报",
    history: [],
    context: { canvas: [], selectedGenerationId: null },
    ctx: {
      userId: "user-1",
      sessionId: "session-1",
      admin: {} as SupabaseClient<Database>,
      totalCredits: 5,
      lastBuiltPrompt: null,
    } satisfies ToolContext,
  };
}

beforeEach(() => {
  vi.mocked(runAgentTool).mockReset();
});

describe("runAgentTurn", () => {
  it("short-circuits a single generate_image call after 1 brain call with deterministic Chinese copy and no raw URLs", async () => {
    vi.mocked(runAgentTool).mockResolvedValueOnce(
      toolResult({ data: { generationId: "gen-1", imageUrl: "https://example.test/1.png", origin: "agent", costCredits: 1 } }),
    );
    const respond = vi.fn<AgentBrain["respond"]>().mockResolvedValueOnce({
      kind: "tool_call",
      toolName: "generate_image",
      args: { prompt: "白底茶具", subject: "" },
    });
    const onProgress = vi.fn();

    const turn = await runAgentTurn({ ...turnInput({ respond }), onProgress });

    expect(respond).toHaveBeenCalledTimes(1);
    expect(turn.replyText).toBe("图片已生成（消耗 1 积分），已放入右侧画布。点击画面即可选中继续修改。");
    expect(turn.replyText).not.toMatch(/https?:\/\//);
    expect(turn.trace).toContainEqual(expect.objectContaining({ type: "tool", argsSummary: "prompt: 白底茶具" }));
    expect(onProgress.mock.calls.map(([event]) => [event.type, event.type === "status" ? event.message : event.tool])).toEqual([
      ["status", "正在理解需求并规划步骤…"],
      ["tool_start", "generate_image"],
      ["tool_done", "generate_image"],
    ]);
  });

  it("short-circuits single and batch edit_image and multi-image batches after 1 brain call", async () => {
    // 1) Single non-variant edit
    vi.mocked(runAgentTool).mockResolvedValueOnce(
      toolResult({ data: { generationId: "gen-2", imageUrl: "https://example.test/2.png", origin: "agent_edit", parentId: "gen-1", costCredits: 1 } }),
    );
    const editRespond = vi.fn<AgentBrain["respond"]>().mockResolvedValueOnce({
      kind: "tool_call",
      toolName: "edit_image",
      args: { generationId: "gen-1", instruction: "换成樱花背景" },
    });
    const editTurn = await runAgentTurn(turnInput({ respond: editRespond }));
    expect(editRespond).toHaveBeenCalledTimes(1);
    expect(editTurn.replyText).toBe("图片已修改完成（消耗 1 积分），新版本已放入右侧画布，原版已保留。");

    // 2) Single variant edit
    vi.mocked(runAgentTool).mockResolvedValueOnce(
      toolResult({ data: { generationId: "gen-3", imageUrl: "https://example.test/3.png", origin: "agent_variant", parentId: "gen-1", costCredits: 1 } }),
    );
    const singleVariantRespond = vi.fn<AgentBrain["respond"]>().mockResolvedValueOnce({
      kind: "tool_call",
      toolName: "edit_image",
      args: { generationId: "gen-1", instruction: "海洋蓝方向", kind: "variant" },
    });
    const singleVariantTurn = await runAgentTurn(turnInput({ respond: singleVariantRespond }));
    expect(singleVariantRespond).toHaveBeenCalledTimes(1);
    expect(singleVariantTurn.replyText).toBe("新变体已生成（消耗 1 积分），已放入右侧画布，原版已保留。");

    // 3) Multiple variant edits in one batch
    vi.mocked(runAgentTool)
      .mockResolvedValueOnce(
        toolResult({ data: { generationId: "gen-4", imageUrl: "https://example.test/4.png", origin: "agent_variant", parentId: "gen-1", costCredits: 1 } }),
      )
      .mockResolvedValueOnce(
        toolResult({ data: { generationId: "gen-5", imageUrl: "https://example.test/5.png", origin: "agent_variant", parentId: "gen-1", costCredits: 1 } }),
      );
    const batchVariantRespond = vi.fn<AgentBrain["respond"]>().mockResolvedValueOnce({
      kind: "tool_calls",
      calls: [
        { id: "v1", toolName: "edit_image", args: { generationId: "gen-1", instruction: "海洋蓝", kind: "variant" } },
        { id: "v2", toolName: "edit_image", args: { generationId: "gen-1", instruction: "森林绿", kind: "variant" } },
      ],
    });
    const batchVariantTurn = await runAgentTurn(turnInput({ respond: batchVariantRespond }));
    expect(batchVariantRespond).toHaveBeenCalledTimes(1);
    expect(batchVariantTurn.replyText).toBe("已生成 2 张新变体（共消耗 2 积分），已放入右侧画布，原版均已保留。");
    expect(batchVariantTurn.replyText).not.toMatch(/https?:\/\//);

    // 4) Mixed / multi generate_image batch
    vi.mocked(runAgentTool)
      .mockResolvedValueOnce(
        toolResult({ data: { generationId: "gen-6", imageUrl: "https://example.test/6.png", origin: "agent", costCredits: 1 } }),
      )
      .mockResolvedValueOnce(
        toolResult({ data: { generationId: "gen-7", imageUrl: "https://example.test/7.png", origin: "agent_edit", parentId: "gen-1", costCredits: 1 } }),
      );
    const mixedRespond = vi.fn<AgentBrain["respond"]>().mockResolvedValueOnce({
      kind: "tool_calls",
      calls: [
        { id: "m1", toolName: "generate_image", args: { subject: "茶杯" } },
        { id: "m2", toolName: "edit_image", args: { generationId: "gen-1", instruction: "调暖色" } },
      ],
    });
    const mixedTurn = await runAgentTurn(turnInput({ respond: mixedRespond }));
    expect(mixedRespond).toHaveBeenCalledTimes(1);
    expect(mixedTurn.replyText).toBe("已完成 2 张图片创作（共消耗 2 积分），全部已放入右侧画布。点击任意一张即可继续修改。");
  });

  it("runs build_prompt then generate_image in 2 brain calls and short-circuits before a 3rd call", async () => {
    vi.mocked(runAgentTool)
      .mockResolvedValueOnce(toolResult({ data: { prompt: "p", costCredits: 0 } }))
      .mockResolvedValueOnce(
        toolResult({ data: { generationId: "gen-1", imageUrl: "https://example.test/1.png", origin: "agent", costCredits: 1 } }),
      );

    const onProgress = vi.fn();
    const respond = vi
      .fn<AgentBrain["respond"]>()
      .mockResolvedValueOnce({ kind: "tool_call", toolName: "build_prompt", args: { subject: "海报" } })
      .mockResolvedValueOnce({ kind: "tool_call", toolName: "generate_image", args: {} })
      .mockResolvedValueOnce({ kind: "text", text: "不应触发第三次调用" });

    const result = await runAgentTurn({
      ...turnInput({ respond }),
      onProgress,
    });

    expect(respond).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls.map(([event]) => [event.type, event.tool, event.creditsDeducted])).toEqual([
      ["status", undefined, undefined],
      ["tool_start", "build_prompt", undefined],
      ["tool_done", "build_prompt", 0],
      ["status", undefined, undefined],
      ["tool_start", "generate_image", undefined],
      ["tool_done", "generate_image", 1],
    ]);

    expect(result.replyText).toBe("图片已生成（消耗 1 积分），已放入右侧画布。点击画面即可选中继续修改。");
    expect(result.toolCalls.map((call) => call.name)).toEqual(["build_prompt", "generate_image"]);
    expect(result.trace).toEqual([
      { type: "step", name: "组装专业提示词", status: "done" },
      { type: "tool", name: "build_prompt", argsSummary: "subject: 海报", costCredits: 0, status: "done" },
      { type: "step", name: "生成图片", status: "done" },
      { type: "tool", name: "generate_image", argsSummary: "", costCredits: 1, status: "done" },
      { type: "image", generationId: "gen-1", imageUrl: "https://example.test/1.png", version: "", origin: "agent" },
    ]);
  });

  it("marks failed steps in the trace and feeds the failure back to the brain", async () => {
    vi.mocked(runAgentTool).mockResolvedValueOnce({ ok: false, error: "provider_unavailable", retryable: true });

    const seenResults: ToolResult[] = [];
    let calls = 0;
    const brain: AgentBrain = {
      async respond(request) {
        calls += 1;

        if (calls === 1) {
          return { kind: "tool_call", toolName: "generate_image", args: {} };
        }

        const last = request.messages.at(-1);
        if (last && last.role === "tool") seenResults.push(last.result);
        return { kind: "text", text: "失败了，稍后再试。" };
      },
    };

    const result = await runAgentTurn(turnInput(brain));

    expect(seenResults).toEqual([{ ok: false, error: "provider_unavailable", retryable: true }]);
    expect(result.trace).toEqual([
      { type: "step", name: "生成图片", status: "failed" },
      { type: "tool", name: "generate_image", argsSummary: "", costCredits: 0, status: "failed", detail: "provider_unavailable" },
    ]);
  });

  it("stops at the iteration cap with an honest fallback reply", async () => {
    vi.mocked(runAgentTool).mockResolvedValue(toolResult());

    const result = await runAgentTurn(
      turnInput(
        scriptedBrain([
          { kind: "tool_call", toolName: "list_canvas", args: {} },
          { kind: "tool_call", toolName: "list_canvas", args: {} },
          { kind: "tool_call", toolName: "list_canvas", args: {} },
          { kind: "tool_call", toolName: "list_canvas", args: {} },
        ]),
      ),
    );

    expect(vi.mocked(runAgentTool)).toHaveBeenCalledTimes(3);
    expect(result.replyText).toContain("先停在这里");
  });

  it("returns text-only turns with an empty trace", async () => {
    const result = await runAgentTurn(turnInput(scriptedBrain([{ kind: "text", text: "先聊聊你想做什么。" }])));

    expect(result.replyText).toBe("先聊聊你想做什么。");
    expect(result.trace).toEqual([]);
    expect(result.toolCalls).toEqual([]);
  });

  it("pushes assistant toolCalls, updates live context.canvas, and invokes call #2 on partial batch failure", async () => {
    vi.mocked(runAgentTool)
      .mockResolvedValueOnce({
        ok: true,
        data: { generationId: "gen-2", imageUrl: "https://example.test/2.png", origin: "agent_variant", parentId: "gen-1", costCredits: 1 },
      })
      .mockResolvedValueOnce({ ok: false, error: "insufficient_credits", retryable: false });

    const observedBatches: BrainTurnResponse[] = [];
    const observedCanvases: unknown[][] = [];
    let observedMessages: unknown[] = [];
    let turn = 0;

    const brain: AgentBrain = {
      async respond(req) {
        turn += 1;
        observedCanvases.push(req.context.canvas.map((item) => ({ ...item })));
        if (turn === 1) {
          const response: BrainTurnResponse = {
            kind: "tool_calls",
            content: "开始出两个变体",
            calls: [
              { id: "call_1", toolName: "edit_image", args: { generationId: "gen-1", instruction: "海洋蓝", kind: "variant" } },
              { id: "call_2", toolName: "edit_image", args: { generationId: "gen-1", instruction: "森林绿", kind: "variant" } },
            ],
          };
          observedBatches.push(response);
          return response;
        }

        observedMessages = req.messages.map((m) => ({ ...m }));
        return { kind: "text", text: "完成了第一个变体，第二个因积分不足未生成。" };
      },
    };

    const initialInput = turnInput(brain);
    initialInput.context = {
      selectedGenerationId: "gen-1",
      canvas: [
        {
          generationId: "gen-1",
          imageUrl: "https://example.test/1.png",
          origin: "agent",
          version: "图 1 · v1",
          basedOn: null,
          promptSummary: "海报",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    };

    const result = await runAgentTurn(initialInput);

    expect(turn).toBe(2);
    expect(observedBatches).toHaveLength(1);
    expect(observedCanvases[0]).toHaveLength(1);
    expect(observedCanvases[1]).toHaveLength(2);
    expect(observedCanvases[1][1]).toMatchObject({
      generationId: "gen-2",
      imageUrl: "https://example.test/2.png",
      origin: "agent_variant",
      version: "图 2 · v2",
      basedOn: "图 1 · v1",
    });
    expect(result.replyText).toBe("完成了第一个变体，第二个因积分不足未生成。");
    expect(vi.mocked(runAgentTool)).toHaveBeenCalledTimes(2);
    expect(result.toolCalls).toEqual([
      { name: "edit_image", argsSummary: "instruction: 海洋蓝", ok: true },
      { name: "edit_image", argsSummary: "instruction: 森林绿", ok: false },
    ]);

    expect(observedMessages).toEqual([
      { role: "user", content: "做一张海报" },
      {
        role: "assistant",
        content: "开始出两个变体",
        toolCalls: [
          { id: "call_1", toolName: "edit_image", args: { generationId: "gen-1", instruction: "海洋蓝", kind: "variant" } },
          { id: "call_2", toolName: "edit_image", args: { generationId: "gen-1", instruction: "森林绿", kind: "variant" } },
        ],
      },
      {
        role: "tool",
        toolCallId: "call_1",
        toolName: "edit_image",
        result: {
          ok: true,
          data: { generationId: "gen-2", imageUrl: "https://example.test/2.png", origin: "agent_variant", parentId: "gen-1", costCredits: 1 },
        },
      },
      {
        role: "tool",
        toolCallId: "call_2",
        toolName: "edit_image",
        result: { ok: false, error: "insufficient_credits", retryable: false },
      },
    ]);
  });
});
