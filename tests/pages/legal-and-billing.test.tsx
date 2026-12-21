import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { AppShell } from "@/components/app-shell";
import { EMPTY_BALANCE, type CreditBalance } from "@/lib/auth/balance";
import {
  buildSupportMailto,
  getSupportEmail,
  isSafeHttpsUrl,
} from "@/lib/billing/support";
import BillingPage from "@/app/billing/page";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import UpgradePage from "@/app/upgrade/page";

const {
  redirectMock,
  getUserMock,
  fromMock,
  ensureUserProfileMock,
  getCreditBalanceMock,
} = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  getUserMock: vi.fn(),
  fromMock: vi.fn(),
  ensureUserProfileMock: vi.fn(async () => undefined),
  getCreditBalanceMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  usePathname: () => "/billing",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/auth-button", () => ({
  LogoutButton: ({ className }: { className?: string }) => (
    <button type="button" className={className}>
      退出登录
    </button>
  ),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: { getUser: getUserMock },
    from: fromMock,
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({ __admin: true })),
}));

vi.mock("@/lib/auth/ensure-profile", () => ({
  ensureUserProfile: ensureUserProfileMock,
}));

vi.mock("@/lib/auth/balance", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/balance")>();
  return {
    ...actual,
    getCreditBalance: getCreditBalanceMock,
  };
});

function createQueryStub(result: { data: unknown; error?: unknown }) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(async () => ({ data: result.data, error: result.error ?? null })),
    maybeSingle: vi.fn(async () => ({ data: result.data, error: result.error ?? null })),
  };
  return chain;
}

const originalSupportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;

beforeEach(() => {
  redirectMock.mockClear();
  getUserMock.mockReset();
  fromMock.mockReset();
  ensureUserProfileMock.mockClear();
  getCreditBalanceMock.mockReset();
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL = "support@pixgen.example";
});

afterEach(() => {
  cleanup();
  if (originalSupportEmail === undefined) {
    delete process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
  } else {
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL = originalSupportEmail;
  }
});

describe("support helpers", () => {
  it("validates support emails and strictly enforces https for external checkout redirects", () => {
    expect(getSupportEmail()).toBe("support@pixgen.example");
    const mailto = buildSupportMailto("support@pixgen.example", { subject: "PixGen 退款" });
    expect(mailto).toContain("mailto:support@pixgen.example?subject=");
    expect(mailto).not.toContain("+");

    process.env.NEXT_PUBLIC_SUPPORT_EMAIL = "javascript:alert(1)";
    expect(getSupportEmail()).toBe("");
    expect(buildSupportMailto("not-an-email")).toBe("");

    expect(isSafeHttpsUrl("https://checkout.stripe.com/c/pay/cs_test_1")).toBe(true);
    expect(isSafeHttpsUrl("http://checkout.stripe.com/c/pay/cs_test_1")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("data:text/html,<h1>x</h1>")).toBe(false);
    expect(isSafeHttpsUrl("")).toBe(false);
  });
});

describe("Legal static pages (/terms and /privacy)", () => {
  it.each([TermsPage, PrivacyPage])("shows both policy dates and the copyright for %p", (LegalPage) => {
    render(<LegalPage />);

    expect(screen.getByText("生效日期：2026 年 12 月 21 日 · 最近更新：2026 年 12 月 21 日")).toBeDefined();
    expect(screen.getByText("© 2026 PixGen")).toBeDefined();
  });

  it("renders key service, CNY single-payment, refund, UGC compliance sections and support email on /terms", () => {
    render(<TermsPage />);

    expect(screen.getByRole("heading", { name: "服务条款与退款规则" })).toBeDefined();
    expect(screen.getByText(/单次手动付款模式/)).toBeDefined();
    expect(screen.getByText(/不会开通任何形式的自动续费或周期免密代扣/)).toBeDefined();
    expect(screen.getByText(/标准年卡/)).toBeDefined();
    expect(screen.getByText(/¥199\.00/)).toBeDefined();
    expect(screen.getByText(/数字商品退款与争议处理政策/)).toBeDefined();
    expect(screen.getByText(/7 个自然日内，且该笔订单发放的订阅积分完全未被消耗、未使用会员专属功能/)).toBeDefined();
    expect(screen.getByText(/个人独立运营，暂不支持开具增值税发票/)).toBeDefined();
    expect(document.querySelector("#contact")?.contains(screen.getByRole("heading", { name: /服务变更、免责与联系方式/ }))).toBe(true);
    expect(screen.getByText(/用户生成内容（UGC）合规责任/)).toBeDefined();

    const mailLink = screen.getByRole("link", { name: "support@pixgen.example" });
    expect(mailLink.getAttribute("href")).toContain("mailto:support@pixgen.example");
    expect(screen.getByRole("link", { name: "阅读隐私政策" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "查看会员方案" }).getAttribute("href")).toBe("/upgrade");
  });

  it("renders data collection, Stripe non-storage of cards, user rights and support email on /privacy", () => {
    render(<PrivacyPage />);

    expect(screen.getByRole("heading", { name: "隐私政策" })).toBeDefined();
    expect(screen.getByText(/不留存银行卡号与支付密码/)).toBeDefined();
    expect(screen.getByText(/绝不收集、不经手也不存储/)).toBeDefined();
    expect(screen.getByText(/已登录用户账号邮箱/)).toBeDefined();
    expect(screen.getByText(/预填收银台与支付回执/)).toBeDefined();
    expect(screen.getByText(/行级安全策略（RLS）/)).toBeDefined();
    expect(screen.getByText(/删除个人账号与作品数据/)).toBeDefined();

    const mailLink = screen.getByRole("link", { name: "support@pixgen.example" });
    expect(mailLink.getAttribute("href")).toContain("mailto:support@pixgen.example");
    expect(screen.getByRole("link", { name: "阅读服务条款与退款规则" }).getAttribute("href")).toBe("/terms");
  });

  it.each([TermsPage, PrivacyPage])("has no hardcoded contact address when support email is unset for %p", (LegalPage) => {
    delete process.env.NEXT_PUBLIC_SUPPORT_EMAIL;

    render(<LegalPage />);
    expect(screen.queryByRole("link", { name: /@/ })).toBeNull();
    expect(screen.queryByText(/@gmail\.com/i)).toBeNull();
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(screen.getByText(/保留注册邮箱与订单编号/)).toBeDefined();
  });
});

describe("AppShell navigation", () => {
  it("mounts /billing navigation item and legal footer links", () => {
    render(
      <AppShell balance={EMPTY_BALANCE}>
        <div>content</div>
      </AppShell>,
    );

    expect(screen.getByRole("link", { name: "账单与明细" }).getAttribute("href")).toBe("/billing");
    expect(screen.getByRole("link", { name: "服务条款" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "隐私政策" }).getAttribute("href")).toBe("/privacy");
  });
});

describe("BillingPage (/billing)", () => {
  it("preserves the billing path and filters when the session is invalid", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null } });

    await expect(BillingPage({ searchParams: Promise.resolve({ status: "paid" }) })).rejects.toThrow(
      "NEXT_REDIRECT:/login?next=%2Fbilling%3Fstatus%3Dpaid",
    );
  });

  it("renders empty states and free-tier dual-pool summary when user has no orders or events", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "user-empty", email: "free@example.com" } },
    });
    getCreditBalanceMock.mockResolvedValueOnce({
      permanentCredits: 5,
      subCredits: 0,
      subCreditsExpiresAt: null,
      planId: null,
      paidUntil: null,
      membershipActive: false,
      totalCredits: 5,
    } satisfies CreditBalance);

    fromMock.mockImplementation((table: string) => {
      if (table === "memberships") return createQueryStub({ data: null });
      return createQueryStub({ data: [] });
    });

    const page = await BillingPage({});
    render(page);

    expect(ensureUserProfileMock).toHaveBeenCalledTimes(1);
    expect(getCreditBalanceMock).toHaveBeenCalledWith({ __admin: true }, "user-empty");
    expect(screen.getByRole("heading", { name: "账单与积分明细" })).toBeDefined();
    expect(screen.getByRole("link", { name: "设置 / 修改密码" }).getAttribute("href")).toBe(
      "/auth/reset-password?from=billing",
    );
    expect(screen.getByText("免费体验版")).toBeDefined();
    expect(screen.getByText("暂无订单记录")).toBeDefined();
    expect(screen.getByText("暂无积分变动记录")).toBeDefined();
    expect(screen.getByRole("link", { name: "support@pixgen.example" })).toBeDefined();
  });

  it("renders active annual membership, orders with lazy expiry handling, Stripe channel label, and all 6 credit event types", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "user-pro", email: "member@example.com" } },
    });
    getCreditBalanceMock.mockResolvedValueOnce({
      permanentCredits: 12,
      subCredits: 95,
      subCreditsExpiresAt: "2026-12-24T00:00:00.000Z",
      planId: "std-year",
      paidUntil: "2027-11-24T00:00:00.000Z",
      membershipActive: true,
      totalCredits: 107,
    } satisfies CreditBalance);

    const futureIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const pastIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();

    fromMock.mockImplementation((table: string) => {
      if (table === "memberships") {
        return createQueryStub({
          data: {
            plan_id: "std-year",
            paid_until: "2027-11-24T00:00:00.000Z",
            next_grant_at: "2026-12-24T00:00:00.000Z",
            pending_tranches: [100, 100, 100],
          },
        });
      }

      if (table === "orders") {
        return createQueryStub({
          data: [
            {
              id: "ord-pending-active",
              pack_id: "pro-month",
              credits: 300,
              amount_fen: 4990,
              status: "pending",
              channel: "stripe",
              provider: "stripe",
              kind: "plan",
              plan_snapshot: { planId: "pro-month", quotaPerTranche: 300, tranches: 1, periodDays: 30 },
              expires_at: futureIso,
              created_at: "2026-11-24T10:00:00.000Z",
              paid_at: null,
            },
            {
              id: "ord-pending-stale",
              pack_id: "std-month",
              credits: 100,
              amount_fen: 1990,
              status: "pending",
              channel: "wechat",
              provider: "mock",
              kind: "plan",
              plan_snapshot: { planId: "std-month", quotaPerTranche: 100, tranches: 1, periodDays: 30 },
              expires_at: pastIso,
              created_at: "2026-11-23T10:00:00.000Z",
              paid_at: null,
            },
            {
              id: "ord-paid-stripe",
              pack_id: "std-year",
              credits: 100,
              amount_fen: 19900,
              status: "paid",
              channel: "stripe",
              provider: "stripe",
              kind: "plan",
              plan_snapshot: { planId: "std-year", quotaPerTranche: 100, tranches: 12, periodDays: 365 },
              expires_at: pastIso,
              created_at: "2026-11-20T10:00:00.000Z",
              paid_at: "2026-11-20T10:01:00.000Z",
            },
            {
              id: "ord-legacy-pack",
              pack_id: "starter-20",
              credits: 20,
              amount_fen: 990,
              status: "paid",
              channel: "alipay",
              provider: "lantu",
              kind: "pack",
              plan_snapshot: null,
              expires_at: pastIso,
              created_at: "2026-10-01T10:00:00.000Z",
              paid_at: "2026-10-01T10:01:00.000Z",
            },
          ],
        });
      }

      return createQueryStub({
        data: [
          {
            id: "evt-1",
            type: "membership_grant",
            amount: 100,
            reason: "Membership std-year order ord-paid-stripe first tranche",
            created_at: "2026-11-20T10:01:00.000Z",
          },
          {
            id: "evt-2",
            type: "generation_charge",
            amount: -1,
            reason: "Image generation (subscription pool)",
            created_at: "2026-11-20T11:00:00.000Z",
          },
          {
            id: "evt-3",
            type: "membership_expire",
            amount: -10,
            reason: "Subscription credits expired",
            created_at: "2026-11-19T00:00:00.000Z",
          },
          {
            id: "evt-4",
            type: "purchase",
            amount: 20,
            reason: "Credit pack purchase",
            created_at: "2026-10-01T10:01:00.000Z",
          },
          {
            id: "evt-5",
            type: "admin_adjustment",
            amount: 5,
            reason: "人工补偿",
            created_at: "2026-09-15T10:00:00.000Z",
          },
          {
            id: "evt-6",
            type: "signup_bonus",
            amount: 5,
            reason: "Welcome credits",
            created_at: "2026-09-01T10:00:00.000Z",
          },
        ],
      });
    });

    const page = await BillingPage({});
    render(page);

    expect(screen.getAllByText("标准年卡").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/年卡待发剩余 3 期/)).toBeDefined();
    expect(screen.getByText("95")).toBeDefined();
    expect(screen.getByText("12")).toBeDefined();

    // Only the unexpired pending order should offer "继续支付"; the stale pending order flips to "已过期".
    const continueLinks = screen.getAllByRole("link", { name: "继续支付" });
    expect(continueLinks).toHaveLength(1);
    expect(continueLinks[0].getAttribute("href")).toBe("/pay/ord-pending-active");
    expect(screen.getByText("已过期")).toBeDefined();
    expect(screen.getAllByText("Stripe 在线支付").length).toBe(2);
    expect(screen.getByText(/历史积分包 \(starter-20\)/)).toBeDefined();

    // All 6 Chinese credit event labels appear.
    expect(screen.getByText("会员额度发放")).toBeDefined();
    expect(screen.getByText("生图消耗")).toBeDefined();
    expect(screen.getByText("订阅额度清零")).toBeDefined();
    expect(screen.getByText("积分包充值")).toBeDefined();
    expect(screen.getByText("人工调整")).toBeDefined();
    expect(screen.getByText("注册赠送")).toBeDefined();
    expect(screen.getByText("图像生成扣减（订阅池）")).toBeDefined();
    expect(screen.getByText("订阅周期到期自动清零")).toBeDefined();
  });

  it("renders expired membership summary and query error notices when orders or events fail to load", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "user-expired", email: "expired@example.com" } },
    });
    getCreditBalanceMock.mockResolvedValueOnce({
      permanentCredits: 3,
      subCredits: 0,
      subCreditsExpiresAt: "2026-10-01T00:00:00.000Z",
      planId: "std-month",
      paidUntil: "2026-10-01T00:00:00.000Z",
      membershipActive: false,
      totalCredits: 3,
    } satisfies CreditBalance);

    fromMock.mockImplementation((table: string) => {
      if (table === "memberships") {
        return createQueryStub({ data: null });
      }
      return createQueryStub({ data: null, error: { message: "db_timeout" } });
    });

    const page = await BillingPage({});
    render(page);

    expect(screen.getAllByText("会员已过期").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/到期，续费即重新激活/)).toBeDefined();
    expect(screen.getByText("历史订单暂时加载失败，请刷新页面重试。")).toBeDefined();
    expect(screen.getByText("积分变动流水暂时加载失败，请刷新页面重试。")).toBeDefined();
  });
});

describe("UpgradePage (/upgrade)", () => {
  it("renders public pricing and FAQs without reading a guest balance", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null } });

    render(await UpgradePage({}));

    expect(screen.getByRole("heading", { name: "会员与积分方案" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "免费体验" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "标准月卡" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Pro 月卡" })).toBeDefined();
    const faqSection = screen.getByRole("region", { name: "常见问题" });
    expect(faqSection.id).toBe("faq");
    const faq = within(faqSection);
    expect(faq.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
      "会触发自动续费吗？",
      "会员期内续费或升级怎么计算？",
      "订阅积分与永久积分如何扣减？",
      "开通后支持退款吗？",
      "支持开具发票吗？",
      "每期未用完的积分会清零吗？",
    ]);
    expect(faq.getByText("支付完成后 7 个自然日内，若该笔订单订阅积分完全未消耗且未使用会员专属功能，可申请全额退款；重复扣款或系统故障未到账同样支持全额退款或补发，详情见服务条款。")).toBeDefined();
    expect(faq.getByText("当前由个人独立运营，暂不支持开具增值税发票。每笔订单均在站内保留完整账单与积分明细，方便核对记录。")).toBeDefined();
    expect(screen.getByText(/会员卡为人民币单次付费/)).toBeDefined();
    expect(screen.getByRole("link", { name: "登录 / 注册" }).getAttribute("href")).toBe("/login?next=/upgrade");
    expect(screen.queryByRole("link", { name: "账单与明细" })).toBeNull();
    expect(redirectMock).not.toHaveBeenCalled();
    expect(ensureUserProfileMock).not.toHaveBeenCalled();
    expect(getCreditBalanceMock).not.toHaveBeenCalled();
  });

  it.each([
    { cycle: "yearly", label: "年付省 17%", card: "年卡", loginHref: "/login?next=%2Fupgrade%3Fcycle%3Dyearly" },
    { cycle: "invalid", label: "月付", card: "月卡", loginHref: "/login?next=/upgrade" },
    { cycle: ["yearly", "monthly"], label: "月付", card: "月卡", loginHref: "/login?next=/upgrade" },
  ])("initializes pricing from cycle=$cycle and preserves cycle on guest login links", async ({ cycle, label, card, loginHref }) => {
    getUserMock.mockResolvedValueOnce({ data: { user: null } });
    render(await UpgradePage({ searchParams: Promise.resolve({ cycle }) }));

    expect(screen.getByRole("button", { name: label }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: `标准${card}` })).toBeDefined();
    expect(screen.getByRole("heading", { name: `Pro ${card}` })).toBeDefined();
    expect(screen.getByRole("link", { name: "登录 / 注册" }).getAttribute("href")).toBe(loginHref);
    for (const paidLink of screen.getAllByRole("link", { name: "登录后开通" })) {
      expect(paidLink.getAttribute("href")).toBe(loginHref);
    }
  });

  it.each([
    ["support@pixgen.example", "mailto:support@pixgen.example"],
    ["", "/terms#contact"],
  ])("renders the guest footer contact for support email %j", async (email, href) => {
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL = email;
    getUserMock.mockResolvedValueOnce({ data: { user: null } });
    render(await UpgradePage({}));

    const footer = within(screen.getByRole("contentinfo"));
    expect(footer.getByText("© 2026 PixGen")).toBeDefined();
    expect(footer.getByRole("link", { name: email ? `联系支持（${email}）` : "联系支持" }).getAttribute("href")).toBe(href);
  });

  it("shows the member renewal reminder and checkout in the signed-in shell", async () => {
    const user = { id: "user-member", email: "member@example.com" };
    getUserMock.mockResolvedValueOnce({ data: { user } });
    getCreditBalanceMock.mockResolvedValueOnce({
      ...EMPTY_BALANCE,
      membershipActive: true,
      paidUntil: new Date(Date.now() + 86_400_000).toISOString(),
    } satisfies CreditBalance);

    render(await UpgradePage({}));

    expect(ensureUserProfileMock).toHaveBeenCalledWith(user);
    expect(getCreditBalanceMock).toHaveBeenCalledWith({ __admin: true }, user.id);
    expect(screen.getByRole("link", { name: "去续费" }).getAttribute("href")).toBe("/upgrade");
    expect(screen.getByRole("link", { name: "查看历史账单与积分明细" }).getAttribute("href")).toBe("/billing");
    expect(screen.getAllByRole("button", { name: "立即开通" })).toHaveLength(2);
  });

  it("passes active planId and paidUntil to PricingPlans for active members", async () => {
    const user = { id: "user-std", email: "std@example.com" };
    getUserMock.mockResolvedValueOnce({ data: { user } });
    getCreditBalanceMock.mockResolvedValueOnce({
      ...EMPTY_BALANCE,
      membershipActive: true,
      planId: "std-month",
      paidUntil: "2027-02-10T00:00:00.000Z",
    } satisfies CreditBalance);

    render(await UpgradePage({}));

    expect(screen.getByText(/有效期至 2027-02-10/)).toBeDefined();
    expect(screen.getByText("当前方案")).toBeDefined();
    expect(screen.getByRole("button", { name: "续费当前方案" })).toBeDefined();
    expect(screen.getByRole("button", { name: "升级至 Pro" })).toBeDefined();
  });
});
