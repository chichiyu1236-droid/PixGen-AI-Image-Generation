import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AgentWorkbench, mapAgentErrorMessage } from "@/components/agent-workbench";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean }) => {
    const { fill: _fill, ...rest } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={rest.alt ?? ""} {...rest} />;
  },
}));

afterEach(() => {
  cleanup();
  router.refresh.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const sentText = "画一张茶具海报";
const createdAt = "2026-11-27T00:00:00Z";
const artwork = {
  generationId: "gen-1", imageUrl: "/images/showcase-perfume.webp", origin: "agent", version: "图 1 · v1",
  basedOn: null, promptSummary: sentText, createdAt,
};

function reply(content: string, remainingCredits: number | null, costCredits = 0, canvas: unknown[] = []) {
  return {
    userMessage: { id: "m-user", role: "user", content: sentText, created_at: createdAt },
    assistantMessage: {
      id: "m-assistant", role: "assistant", content, created_at: createdAt,
      trace: costCredits ? [{ type: "tool", name: "generate_image", costCredits, status: "done" }] : [],
    },
    canvas,
    remainingCredits,
  };
}

function mockTurn(response: Response) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (input === "/api/agent/sessions" && init?.method === "POST") {
      return Response.json({ session: { id: "sess-1" } });
    }
    if (input === "/api/agent/sessions/sess-1/messages") return response;
    return Response.json({ sessions: [] });
  });
}

function sendTurn() {
  const view = render(<AgentWorkbench credits={10} membershipActive />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: sentText } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  return view;
}

describe("AgentWorkbench streamed turns", () => {
  it("shows incremental steps, ticks the timer, and applies the completed turn", async () => {
    vi.useFakeTimers();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(value) { controller = value; } });
    const encoder = new TextEncoder();
    const emitProgress = (data: object) => controller.enqueue(encoder.encode(`event: progress\ndata: ${JSON.stringify(data)}\n\n`));
    const fetchMock = mockTurn(new Response(stream, { headers: { "Content-Type": "Text/Event-Stream; charset=utf-8" } }));

    sendTurn();
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledWith("/api/agent/sessions/sess-1/messages", expect.objectContaining({
      headers: expect.objectContaining({ Accept: "text/event-stream" }),
    }));
    expect(screen.getByRole("status").textContent).toBe("正在理解需求并规划步骤…");

    await act(async () => {
      controller.enqueue(encoder.encode(": ping\n\n"));
      emitProgress({ type: "tool_done", tool: "build_prompt", label: "组装专业提示词", ok: true });
      const frame = encoder.encode('event: progress\r\ndata: {"type":"tool_start","tool":"generate_image","label":"正在生成图片…"}\r\n\r\n');
      controller.enqueue(frame.slice(0, -8));
      controller.enqueue(frame.slice(-8));
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("status").textContent).toBe("正在生成图片…");
    expect(screen.getByText("组装专业提示词完成")).toBeDefined();
    expect(screen.getByText("已等待 2 秒")).toBeDefined();
    expect(router.refresh).not.toHaveBeenCalled();

    await act(async () => {
      emitProgress({ type: "tool_done", tool: "generate_image", label: "生成图片", ok: true, creditsDeducted: 1 });
      controller.enqueue(encoder.encode(`event: result\ndata: ${JSON.stringify(reply("生成好了", 9, 1, [artwork]))}`));
      controller.close();
    });
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(screen.queryByText(/已等待/)).toBeNull();
    expect(screen.getByText("生成好了")).toBeDefined();
    expect(screen.getByText(sentText)).toBeDefined();
    expect(screen.getByAltText("画布作品 图 1 · v1")).toBeDefined();
    expect(screen.getByText("✓ 编辑对象")).toBeDefined();
    expect(screen.getByText(/剩余积分：9/)).toBeDefined();
  });

  it("clears the progress interval on unmount during a turn", async () => {
    vi.useFakeTimers();
    const clearInterval = vi.spyOn(globalThis, "clearInterval");
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(value) { controller = value; } });
    mockTurn(new Response(stream, { headers: { "Content-Type": "text/event-stream" } }));
    const { unmount } = sendTurn();
    await act(async () => {});
    expect(screen.getByText("已等待 0 秒")).toBeDefined();

    unmount();
    expect(clearInterval).toHaveBeenCalledOnce();
    await act(async () => controller.close());
  });

  it("uses refreshed server credits after receiving a local turn balance", async () => {
    mockTurn(Response.json(reply("已完成", 9, 1)));
    const { rerender } = sendTurn();
    await screen.findByText(/剩余积分：9/);

    rerender(<AgentWorkbench credits={8} membershipActive />);

    expect(screen.getByText(/剩余积分：8/)).toBeDefined();
    expect(screen.getByText("已完成")).toBeDefined();
  });

  it.each([
    ["recorded debit with unavailable balance", null, 1, [], 1],
    ["independent balance change", 11, 0, [], 1],
    ["new artwork without a trace", 10, 0, [artwork], 1],
    ["text-only reply at the same balance", 10, 0, [], 0],
  ] as const)("handles shell refresh for %s in legacy JSON", async (_type, balance, debit, canvas, refreshCount) => {
    mockTurn(Response.json(reply("收到", balance, debit, [...canvas])));
    sendTurn();

    await screen.findByText("收到");
    expect(router.refresh).toHaveBeenCalledTimes(refreshCount);
  });

  it("renders assistant links, bold and bullets while preserving disallowed links as text", async () => {
    mockTurn(Response.json(reply(
      "**图片已完成**\n- [查看图片](https://example.com/img.png)\n- [历史](/history)\n[click](javascript:alert(1))\n[open](//example.com/a)\n[escape](/\\example.com/a)",
      10,
    )));
    sendTurn();

    const link = await screen.findByRole("link", { name: "查看图片" });
    expect(link.getAttribute("href")).toBe("https://example.com/img.png");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("link", { name: "历史" }).getAttribute("href")).toBe("/history");
    expect(screen.queryByText(/https:\/\/example.com/)).toBeNull();
    expect(screen.queryByRole("link", { name: /click|open|escape/ })).toBeNull();
    expect(screen.getByText(/\[click\]\(javascript:alert\(1\)\)/)).toBeDefined();
    expect(screen.getByText("图片已完成").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("AgentWorkbench historical reply formatting", () => {
  it("renders image links and compact storage URLs without URL.canParse", async () => {
    const canParse = Object.getOwnPropertyDescriptor(URL, "canParse");
    Object.defineProperty(URL, "canParse", { configurable: true, value: undefined });

    try {
      const storage = "https://project.supabase.co/storage/v1/object/public/generated-images";
      const ordinary = "https://example.com/long-path_(v2)?size=full";
      const longWord = "a".repeat(200);
      const content = [
        `原图 ${storage}/a.png。`,
        `另存（${storage}/b.png）`,
        `链接 (${ordinary}),`,
        "![描述](https://example.com/art.png)",
        "![](https://example.com/other.png)",
        "**[查看图片](https://example.com/image.png)**",
        "[click](javascript:alert(1))",
        "[data](data:image/png;base64,abc)",
        "[script](vbscript:msgbox(1))",
      ].join("\n");
      const { userMessage, assistantMessage } = reply(content, 10);
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(Response.json({ sessions: [{ id: "historical" }] }))
        .mockResolvedValueOnce(Response.json({
          session: { id: "historical" }, messages: [{ ...userMessage, content: longWord }, assistantMessage],
        }));
      render(<AgentWorkbench credits={10} membershipActive />);

      const originals = await screen.findAllByRole("link", { name: "查看原图" });
      expect(originals.map((link) => link.getAttribute("href"))).toEqual([`${storage}/a.png`, `${storage}/b.png`]);
      expect(originals[0].nextSibling?.textContent).toContain("。");
      expect(originals[1].nextSibling?.textContent).toContain("）");
      const link = screen.getByRole("link", { name: ordinary });
      expect(link.getAttribute("href")).toBe(ordinary);
      expect(link.classList.contains("break-all")).toBe(true);
      expect(link.nextSibling?.textContent).toContain("),");
      expect(screen.getByRole("link", { name: "描述" }).getAttribute("href")).toBe("https://example.com/art.png");
      const images = screen.getAllByRole("link", { name: "查看图片" });
      expect(images.map((item) => item.parentElement?.tagName)).toEqual(["DIV", "STRONG"]);
      const bubble = originals[0].parentElement!;
      for (const message of [bubble, screen.getByText(longWord)]) {
        expect(message.classList.contains("[overflow-wrap:anywhere]")).toBe(true);
      }
      expect(bubble.textContent).not.toMatch(/supabase\.co|!|\*\*|https:\/\/example.com\/(?:art|other|image)\.png/);
      expect(bubble.querySelectorAll("a")).toHaveLength(6);
      expect(bubble.textContent).toContain("[click](javascript:alert(1))");
      expect(bubble.textContent).toContain("[data](data:image/png;base64,abc)");
      expect(bubble.textContent).toContain("[script](vbscript:msgbox(1))");
    } finally {
      if (canParse) Object.defineProperty(URL, "canParse", canParse);
      else Reflect.deleteProperty(URL, "canParse");
    }
  });
});

describe("AgentWorkbench history switcher", () => {
  it("silently degrades to empty session list when GET /api/agent/sessions fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network_down"));

    render(<AgentWorkbench credits={10} membershipActive />);

    expect(screen.getByText("DIALOGUE")).toBeDefined();
    expect(screen.getByText("和 Agent 聊")).toBeDefined();
    expect(screen.getByText("聊出来的图会出现在这里")).toBeDefined();

    // Expanding history drawer should show empty hint without rendering an error banner
    fireEvent.click(screen.getByRole("button", { name: /历史对话/ }));
    await waitFor(() => {
      expect(screen.getByText(/暂无历史会话/)).toBeDefined();
    });
    expect(screen.queryByText(/失败/)).toBeNull();
  });

  it("lists historical sessions and switches session messages and canvas on click", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url === "/api/agent/sessions") {
        return new Response(
          JSON.stringify({
            sessions: [
              { id: "sess-1", title: "香氛海报草稿", last_message_at: "2026-11-23T10:00:00Z" },
              { id: "sess-2", title: "茶具主图迭代", last_message_at: "2026-11-22T09:00:00Z" },
            ],
          }),
          { status: 200 },
        );
      }

      if (url === "/api/agent/sessions/sess-1") {
        return new Response(
          JSON.stringify({
            session: { id: "sess-1", title: "香氛海报草稿" },
            messages: [{ id: "m1", role: "user", content: "做一个香氛主图", created_at: "2026-11-23T10:00:00Z" }],
            canvas: [],
          }),
          { status: 200 },
        );
      }

      if (url === "/api/agent/sessions/sess-2") {
        return new Response(
          JSON.stringify({
            session: { id: "sess-2", title: "茶具主图迭代" },
            messages: [{ id: "m2", role: "user", content: "东方青瓷茶具静物", created_at: "2026-11-22T09:00:00Z" }],
            canvas: [
              {
                generationId: "gen-2",
                imageUrl: "/images/showcase-perfume.webp",
                origin: "agent",
                version: "图 1 · v1",
                basedOn: null,
                promptSummary: "tea set",
                createdAt: "2026-11-22T09:01:00Z",
              },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({}), { status: 404 });
    });

    render(<AgentWorkbench credits={20} membershipActive />);

    await waitFor(() => {
      expect(screen.getByText("做一个香氛主图")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: /历史对话/ }));
    await waitFor(() => {
      expect(screen.getByText("茶具主图迭代")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: /茶具主图迭代/ }));

    await waitFor(() => {
      expect(screen.getByText("东方青瓷茶具静物")).toBeDefined();
      expect(screen.getByAltText("画布作品 图 1 · v1")).toBeDefined();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/agent/sessions/sess-2", { cache: "no-store" });
  });

  it("resets into an empty client draft on 新建对话 without POSTing /api/agent/sessions, and lazily creates a session on first send", async () => {
    let postSessionCount = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/agent/sessions" && method === "GET") {
        return Response.json({ sessions: [{ id: "sess-old", title: "旧对话" }] });
      }
      if (url === "/api/agent/sessions/sess-old" && method === "GET") {
        return Response.json({
          session: { id: "sess-old", title: "旧对话" },
          messages: [{ id: "m-old", role: "user", content: "旧消息", created_at: createdAt }],
          canvas: [artwork],
        });
      }
      if (url === "/api/agent/sessions" && method === "POST") {
        postSessionCount += 1;
        return Response.json({ session: { id: "sess-new", title: null, created_at: createdAt } });
      }
      if (url === "/api/agent/sessions/sess-new/messages" && method === "POST") {
        return Response.json(reply("新对话回复", 9, 1, [artwork]));
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    render(<AgentWorkbench credits={10} membershipActive />);

    await waitFor(() => {
      expect(screen.getByText("旧消息")).toBeDefined();
    });

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "未发送的草稿" } });
    fireEvent.click(screen.getByRole("button", { name: /历史对话/ }));
    expect(screen.getByText("最近会话（点击切换）")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "新建对话" }));

    expect(postSessionCount).toBe(0);
    expect(screen.queryByText("旧消息")).toBeNull();
    expect(screen.getByText("聊出来的图会出现在这里")).toBeDefined();
    expect(textarea.value).toBe("");
    expect(screen.queryByText("最近会话（点击切换）")).toBeNull();

    // Sending from the draft lazily creates a new session and posts the message there.
    fireEvent.change(textarea, { target: { value: sentText } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await screen.findByText("新对话回复");
    expect(postSessionCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/sessions/sess-new/messages",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("disables 新建对话 while a turn is in flight", async () => {
    let resolveTurn!: (value: Response) => void;
    const pendingTurn = new Promise<Response>((resolve) => {
      resolveTurn = resolve;
    });
    mockTurn(pendingTurn as unknown as Response);

    sendTurn();
    const newSessionBtn = screen.getByRole<HTMLButtonElement>("button", { name: "新建对话" });
    expect(newSessionBtn.disabled).toBe(true);

    resolveTurn(Response.json(reply("完成", 10)));
    await screen.findByText("完成");
    expect(newSessionBtn.disabled).toBe(false);
  });
});

describe("mapAgentErrorMessage", () => {
  it("maps known backend and client error codes to friendly Chinese without leaking raw codes", () => {
    expect(mapAgentErrorMessage("agent_turn_failed")).toBe("AI 对话服务暂时繁忙，请稍后重试（未出图不会扣积分）。");
    expect(mapAgentErrorMessage("agent_provider_unavailable")).toBe("AI 对话服务暂未就绪，请稍后重试。");
    expect(mapAgentErrorMessage("message_store_failed")).toBe("对话记录保存失败，请稍后重试。");
    expect(mapAgentErrorMessage("session_not_found")).toBe("当前对话不存在或已失效，请新建对话重试。");
    expect(mapAgentErrorMessage("not_authenticated")).toBe("登录状态已失效，请重新登录。");
    expect(mapAgentErrorMessage("invalid_request")).toBe("消息内容不符合要求，请调整后重试。");
    expect(mapAgentErrorMessage("insufficient_credits")).toContain("积分");
    expect(mapAgentErrorMessage("network_error")).toContain("网络");

    const unknown = mapAgentErrorMessage("some_internal_backend_error_500");
    expect(unknown).not.toContain("some_internal_backend_error_500");
    expect(unknown).toBe("发送失败，请稍后重试。");
    expect(mapAgentErrorMessage(null)).toBe("发送失败，请稍后重试。");
    expect(mapAgentErrorMessage(undefined)).toBe("发送失败，请稍后重试。");
  });
});

describe("AgentWorkbench error handling and orphan bubble cleanup", () => {
  it("maps agent_turn_failed to friendly Chinese, removes the optimistic bubble, and restores empty input", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/agent/sessions" && method === "GET") {
        return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
      }
      if (url === "/api/agent/sessions" && method === "POST") {
        return new Response(
          JSON.stringify({ session: { id: "sess-fail-1", title: null, created_at: "2026-11-27T00:00:00Z" } }),
          { status: 200 },
        );
      }
      if (url === "/api/agent/sessions/sess-fail-1/messages" && method === "POST") {
        return new Response(
          JSON.stringify({ error: "agent_turn_failed", userMessageRemoved: true }),
          { status: 502 },
        );
      }

      return new Response(JSON.stringify({}), { status: 404 });
    });

    render(<AgentWorkbench credits={10} membershipActive />);

    const textarea = screen.getByPlaceholderText("不知道想要什么也没关系，随便说一句…") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "你好" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => {
      expect(screen.getByText("AI 对话服务暂时繁忙，请稍后重试（未出图不会扣积分）。")).toBeDefined();
    });

    expect(screen.queryByText(/agent_turn_failed/)).toBeNull();
    // Optimistic bubble removed; welcome empty state restored; input refilled.
    expect(screen.queryByText("你好", { selector: "div" })).toBeNull();
    expect(textarea.value).toBe("你好");
  });

  it("does not overwrite newly typed input when rolling back a failed send", async () => {
    let rejectMessages!: (value: Response) => void;
    const pendingMessages = new Promise<Response>((resolve) => {
      rejectMessages = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/agent/sessions" && method === "GET") {
        return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
      }
      if (url === "/api/agent/sessions" && method === "POST") {
        return new Response(JSON.stringify({ session: { id: "sess-fail-2" } }), { status: 200 });
      }
      if (url === "/api/agent/sessions/sess-fail-2/messages" && method === "POST") {
        return pendingMessages;
      }

      return new Response(JSON.stringify({}), { status: 404 });
    });

    render(<AgentWorkbench credits={10} membershipActive />);

    const textarea = screen.getByPlaceholderText("不知道想要什么也没关系，随便说一句…") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "第一句" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => {
      expect(screen.getByText("第一句")).toBeDefined();
    });

    fireEvent.change(textarea, { target: { value: "用户改写的新内容" } });

    rejectMessages(
      new Response(JSON.stringify({ error: "agent_turn_failed", userMessageRemoved: true }), { status: 502 }),
    );

    await waitFor(() => {
      expect(screen.getByText("AI 对话服务暂时繁忙，请稍后重试（未出图不会扣积分）。")).toBeDefined();
    });

    expect(screen.queryByText("第一句")).toBeNull();
    expect(textarea.value).toBe("用户改写的新内容");
  });

  it("keeps the user bubble and leaves input empty when backend reports userMessageRemoved: false", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/agent/sessions" && method === "GET") {
        return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
      }
      if (url === "/api/agent/sessions" && method === "POST") {
        return new Response(JSON.stringify({ session: { id: "sess-fail-3" } }), { status: 200 });
      }
      if (url === "/api/agent/sessions/sess-fail-3/messages" && method === "POST") {
        return new Response(
          JSON.stringify({ error: "agent_turn_failed", userMessageRemoved: false }),
          { status: 502 },
        );
      }

      return new Response(JSON.stringify({}), { status: 404 });
    });

    render(<AgentWorkbench credits={10} membershipActive />);

    const textarea = screen.getByPlaceholderText("不知道想要什么也没关系，随便说一句…") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "做一张已经出图的请求" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => {
      expect(screen.getByText("AI 对话服务暂时繁忙，请稍后重试（未出图不会扣积分）。")).toBeDefined();
    });

    expect(screen.getByText("做一张已经出图的请求")).toBeDefined();
    expect(textarea.value).toBe("");
  });

  it("rolls back optimistic bubble and restores input when fetch throws a network error", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "/api/agent/sessions" && method === "GET") {
        return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
      }
      if (url === "/api/agent/sessions" && method === "POST") {
        return new Response(JSON.stringify({ session: { id: "sess-net-err" } }), { status: 200 });
      }

      throw new TypeError("Failed to fetch");
    });

    render(<AgentWorkbench credits={10} membershipActive />);

    const textarea = screen.getByPlaceholderText("不知道想要什么也没关系，随便说一句…") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "网络中断测试" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    await waitFor(() => {
      expect(screen.getByText("网络连接异常，请检查网络后重试。")).toBeDefined();
    });

    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    expect(screen.queryByText("网络中断测试", { selector: "div" })).toBeNull();
    expect(textarea.value).toBe("网络中断测试");
  });
});
