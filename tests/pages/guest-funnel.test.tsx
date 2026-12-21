import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GeneratePage from "@/app/generate/page";
import HistoryPage from "@/app/history/page";
import PayPage from "@/app/pay/[orderId]/page";
import HomePage from "@/app/page";

const { getUser, getCreditBalance, createSupabaseAdminClient } = vi.hoisted(() => ({
  getUser: vi.fn(),
  getCreditBalance: vi.fn(),
  createSupabaseAdminClient: vi.fn(() => ({ role: "service" })),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(path); },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));
vi.mock("@/lib/auth/balance", () => ({ getCreditBalance }));

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: null } });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("landing page conversion links", () => {
  it("morphs the 01 classic preview frame aspect ratio when toggling 1:1 / 4:5 / 16:9", async () => {
    render(await HomePage({}));

    const features = within(document.querySelector<HTMLElement>("#features")!);
    const frame = features.getByTestId("classic-ratio-frame");
    const btn1x1 = features.getByRole("button", { name: "1:1" });
    const btn4x5 = features.getByRole("button", { name: "4:5" });
    const btn16x9 = features.getByRole("button", { name: "16:9" });

    expect(btn4x5.getAttribute("aria-pressed")).toBe("true");
    expect(frame.getAttribute("data-ratio")).toBe("4:5");
    expect(frame.className).toContain("aspect-[4/5]");

    fireEvent.click(btn1x1);
    expect(btn1x1.getAttribute("aria-pressed")).toBe("true");
    expect(btn4x5.getAttribute("aria-pressed")).toBe("false");
    expect(frame.getAttribute("data-ratio")).toBe("1:1");
    expect(frame.className).toContain("aspect-square");

    fireEvent.click(btn16x9);
    expect(btn16x9.getAttribute("aria-pressed")).toBe("true");
    expect(btn1x1.getAttribute("aria-pressed")).toBe("false");
    expect(frame.getAttribute("data-ratio")).toBe("16:9");
    expect(frame.className).toContain("aspect-video");
  });

  it("shows public pricing and login links for guests without evaluating membership", async () => {
    render(await HomePage({}));

    const hero = within(screen.getByRole("region", { name: /从一句模糊/ }));
    const agent = within(document.querySelector<HTMLElement>("#agent")!);
    const pricing = within(document.querySelector<HTMLElement>("#pricing")!);
    expect(hero.getByRole("link", { name: "登录领 5 张免费额度" }).getAttribute("href")).toBe("/login?next=/generate");
    expect(hero.getByRole("link", { name: "查看完整定价" }).getAttribute("href")).toBe("/upgrade");
    expect(agent.getByRole("link", { name: "查看会员方案" }).getAttribute("href")).toBe("/upgrade");
    expect(agent.getByRole("link", { name: "登录领 5 张体验经典模式" }).getAttribute("href")).toBe("/login?next=/generate");
    expect(pricing.getByRole("link", { name: "免费登录体验" }).getAttribute("href")).toBe("/login?next=/generate");
    expect(pricing.getByRole("link", { name: "查看完整定价" }).getAttribute("href")).toBe("/upgrade");
    expect(pricing.getAllByRole("link", { name: "登录后开通" }).map((link) => link.getAttribute("href"))).toEqual([
      "/login?next=/upgrade", "/login?next=/upgrade",
    ]);
    expect(within(screen.getByRole("contentinfo")).getByRole("link", { name: "会员方案" }).getAttribute("href")).toBe("/upgrade");
    expect(within(screen.getByRole("contentinfo")).getByRole("link", { name: "登录" }).getAttribute("href")).toBe("/login");
    const ctaLinks = screen.getAllByRole("link", { name: "登录领 5 张免费额度" });
    expect(ctaLinks).toHaveLength(2);
    for (const cta of ctaLinks) {
      expect(cta.getAttribute("href")).toBe("/login?next=/generate");
    }
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
    expect(getCreditBalance).not.toHaveBeenCalled();
  });

  it.each([false, true])("previews monthly and yearly pricing for signed-in state %s", async (signedIn) => {
    if (signedIn) {
      getUser.mockResolvedValue({ data: { user: { id: "user-id" } } });
      getCreditBalance.mockResolvedValue({ membershipActive: false });
    }
    render(await HomePage({}));

    const pricing = within(document.querySelector<HTMLElement>("#pricing")!);
    const monthly = pricing.getByRole("button", { name: "月付" });
    const yearly = pricing.getByRole("button", { name: "年付省 17%" });
    const paidLinks = pricing.getAllByRole("link", { name: signedIn ? "前往升级页" : "登录后开通" });

    expect(monthly.getAttribute("aria-pressed")).toBe("true");
    expect(pricing.getByText("¥19.90")).toBeDefined();
    expect(pricing.getByText("¥49.90")).toBeDefined();
    expect(pricing.getByText(/每期 100 张生成额度 · 会员期 30 天/)).toBeDefined();
    expect(pricing.getByText("年付 ¥199.00/年，省 17%")).toBeDefined();
    for (const link of paidLinks) {
      expect(link.getAttribute("href")).toBe(signedIn ? "/upgrade" : "/login?next=/upgrade");
    }

    fireEvent.click(yearly);

    expect(yearly.getAttribute("aria-pressed")).toBe("true");
    expect(monthly.getAttribute("aria-pressed")).toBe("false");
    expect(pricing.getByText("¥199.00")).toBeDefined();
    expect(pricing.getByText("¥499.00")).toBeDefined();
    expect(pricing.getAllByText("较月付省 17% · 年卡共 12 期，每 30 天发放")).toHaveLength(2);
    expect(pricing.getByText(/共 12 期 · 每 30 天发放 100 张/)).toBeDefined();
    expect(pricing.getByText(/共 12 期 · 每 30 天发放 300 张/)).toBeDefined();
    expect(pricing.getByText("¥0")).toBeDefined();
    expect(pricing.getByText(/5 张一次性试用积分，不刷新/)).toBeDefined();
    for (const link of paidLinks) {
      expect(link.getAttribute("href")).toBe(
        signedIn ? "/upgrade?cycle=yearly" : "/login?next=%2Fupgrade%3Fcycle%3Dyearly",
      );
    }

    fireEvent.click(monthly);
    expect(monthly.getAttribute("aria-pressed")).toBe("true");
    expect(pricing.getByText("¥19.90")).toBeDefined();
    expect(pricing.getByText("¥49.90")).toBeDefined();
    expect(pricing.queryByText("¥199.00")).toBeNull();
    expect(pricing.queryByText("¥499.00")).toBeNull();
  });

  it.each([
    ["support@pixgen.example", "mailto:support@pixgen.example"],
    ["", "/terms#contact"],
  ])("renders pricing trust copy and footer contact for support email %j", async (email, href) => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", email);
    render(await HomePage({}));

    const pricing = within(document.querySelector<HTMLElement>("#pricing")!);
    expect(pricing.getByText("单次付费、不自动续费 · 7 个自然日内未消耗可全额退 · 暂不提供增值税发票")).toBeDefined();
    expect(pricing.getByRole("link", { name: "查看完整 FAQ" }).getAttribute("href")).toBe("/upgrade#faq");
    expect(pricing.getByRole("link", { name: "服务条款与退款规则" }).getAttribute("href")).toBe("/terms");

    const footer = within(screen.getByRole("contentinfo"));
    expect(footer.getByText("© 2026 PixGen")).toBeDefined();
    expect(footer.getByRole("link", { name: email ? `联系支持（${email}）` : "联系支持" }).getAttribute("href")).toBe(href);
  });

  it.each([
    ["active member", true, "进入 Agent 工作台", "/generate?mode=agent"],
    ["non-member", false, "开通会员解锁 Agent", "/upgrade"],
    ["membership lookup failure", null, "开通会员解锁 Agent", "/upgrade"],
  ] as const)("shows the expected Agent link for a signed-in %s", async (_state, membershipActive, label, href) => {
    getUser.mockResolvedValue({ data: { user: { id: "user-id" } } });
    if (membershipActive === null) {
      getCreditBalance.mockRejectedValue(new Error("database unavailable"));
    } else {
      getCreditBalance.mockResolvedValue({ membershipActive });
    }

    render(await HomePage({}));

    const hero = within(screen.getByRole("region", { name: /从一句模糊/ }));
    const agent = within(document.querySelector<HTMLElement>("#agent")!);
    expect(hero.getByRole("link", { name: "开始生成" }).getAttribute("href")).toBe("/generate");
    expect(hero.getByRole("link", { name: "查看历史" }).getAttribute("href")).toBe("/history");
    expect(agent.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
    expect(agent.queryByRole("link", { name: "登录领 5 张体验经典模式" })).toBeNull();
    expect(within(screen.getByRole("contentinfo")).queryByRole("link", { name: "登录" })).toBeNull();
    expect(screen.getAllByRole("link", { name: "开始生成" }).every((el) => el.getAttribute("href") === "/generate")).toBe(true);
    expect(getCreditBalance).toHaveBeenCalledWith({ role: "service" }, "user-id");
  });
});

describe("protected server pages after session validation", () => {
  it("preserves Agent mode and repeated query values on /generate", async () => {
    const searchParams = Promise.resolve({ mode: "agent", tag: ["a & b", ""], ignored: undefined });
    await expect(GeneratePage({ searchParams })).rejects.toThrow(
      `/login?next=${encodeURIComponent("/generate?mode=agent&tag=a+%26+b&tag=")}`,
    );
  });

  it("preserves filters on /history", async () => {
    await expect(HistoryPage({ searchParams: Promise.resolve({ sort: "recent" }) })).rejects.toThrow(
      "/login?next=%2Fhistory%3Fsort%3Drecent",
    );
  });

  it("preserves the order path and Stripe return query on /pay", async () => {
    const orderId = "123e4567-e89b-12d3-a456-426614174000";
    const params = Promise.resolve({ orderId });
    const searchParams = Promise.resolve({ stripe_session_id: "cs_test_123", canceled: "true" });

    await expect(PayPage({ params, searchParams })).rejects.toThrow(
      `/login?next=${encodeURIComponent(`/pay/${orderId}?stripe_session_id=cs_test_123&canceled=true`)}`,
    );
  });
});
