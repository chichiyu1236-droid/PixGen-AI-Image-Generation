import type { Metadata } from "next";
import Link from "next/link";
import { AppShell, BrandMark } from "@/components/app-shell";
import { MembershipNotice } from "@/components/membership-notice";
import { PricingPlans } from "@/components/pricing-plans";
import { PublicFooter } from "@/components/public-footer";
import { EMPTY_BALANCE, getCreditBalance, type CreditBalance } from "@/lib/auth/balance";
import { ensureUserProfile } from "@/lib/auth/ensure-profile";
import { buildLoginPath } from "@/lib/auth/redirect";
import { membershipPlans } from "@/lib/billing/plans";
import { getSupportEmail } from "@/lib/billing/support";
import { BASE_OPEN_GRAPH } from "@/lib/seo/site-origin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "会员与积分方案 · PixGen",
  description: "查看 PixGen 免费试用、标准会员与 Pro 会员月付/年付方案、双积分池扣减规则与常见问题。",
  alternates: { canonical: "/upgrade" },
  openGraph: { ...BASE_OPEN_GRAPH, url: "/upgrade" },
};

type UpgradePageProps = {
  searchParams?: Promise<{ cycle?: string | string[] }>;
};

export default async function UpgradePage({ searchParams }: UpgradePageProps) {
  const initialCycle = (await searchParams)?.cycle === "yearly" ? "yearly" : "monthly";
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const billingProvider = process.env.BILLING_PROVIDER?.trim().toLowerCase() || "mock";
  const supportEmail = getSupportEmail();

  function renderPricing(balance?: CreditBalance) {
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {balance ? <MembershipNotice balance={balance} compact /> : null}
        <header className="border-b border-[#171916]/10 pb-6">
          <p className="font-display text-xs tracking-[0.22em] text-[#566c58] uppercase">PLANS</p>
          <h1 className="mt-1.5 font-display text-3xl font-normal text-[#171916] sm:text-4xl">会员与积分方案</h1>
          <p className="mt-2.5 max-w-2xl text-sm leading-6 text-[#484e45]">
            1 张图扣 1 积分。会员按期给额度，包含 Agent 对话；免费账号含 5 张一次性试用，仅限经典模式。
          </p>
        </header>

        <PricingPlans
          key={initialCycle}
          plans={membershipPlans.map((plan) => ({ ...plan }))}
          isAuthenticated={Boolean(user)}
          billingProvider={billingProvider}
          supportEmail={supportEmail}
          initialCycle={initialCycle}
          membershipActive={balance?.membershipActive}
          currentPlanId={balance?.planId}
          paidUntil={balance?.paidUntil}
        />
      </main>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col bg-[#f6f3ea] text-[#171916]">
        <header className="px-4 pt-3.5 sm:px-6">
          <nav
            aria-label="主导航"
            className="oil-glass-bar mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-full px-4 py-2.5 sm:px-6"
          >
            <BrandMark href="/" compact />
            <div className="flex items-center gap-4">
              <Link href="/" className="text-sm text-[#484e45] transition hover:text-[#171916]">
                首页
              </Link>
              <Link
                href={initialCycle === "yearly" ? buildLoginPath("/upgrade", "cycle=yearly") : "/login?next=/upgrade"}
                className="rounded-full bg-[#171916] px-4 py-2 text-sm font-medium text-[#faf7ef] transition hover:bg-[#2a2e28]"
              >
                登录 / 注册
              </Link>
            </div>
          </nav>
        </header>
        {renderPricing()}
        <PublicFooter supportEmail={supportEmail} />
      </div>
    );
  }

  await ensureUserProfile(user).catch(() => undefined);
  // evaluate_membership is service-role-only because it may update the balance.
  const balance = await getCreditBalance(createSupabaseAdminClient(), user.id).catch(() => EMPTY_BALANCE);

  return <AppShell balance={balance}>{renderPricing(balance)}</AppShell>;
}
