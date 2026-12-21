import { cleanup, render, screen, within } from "@testing-library/react";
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
});

describe("landing page conversion links", () => {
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
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
    expect(getCreditBalance).not.toHaveBeenCalled();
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
