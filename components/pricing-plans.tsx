"use client";

import { Check, CreditCard, Crown, Loader2, Mail, ShieldCheck, Sparkles, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BillingCycleToggle, type BillingCycle } from "@/components/billing-cycle-toggle";
import { buildLoginPath } from "@/lib/auth/redirect";
import { formatFenAsCny } from "@/lib/billing/money";
import { getMembershipPlan, type MembershipPlan } from "@/lib/billing/plans";
import {
  buildSupportMailto,
  getSupportEmail,
  isSafeHttpsUrl,
  redirectToExternalUrl,
} from "@/lib/billing/support";
import { formatShanghaiDate } from "@/lib/format/date";

type CheckoutResult =
  | { orderId: string; reused?: boolean; redirectUrl?: string }
  | { error: string };

const CHANNELS = [
  { id: "wechat" as const, label: "微信支付" },
  { id: "alipay" as const, label: "支付宝" },
];

const ERROR_MESSAGES: Record<string, string> = {
  too_many_pending_orders: "你有太多未完成的订单，请先完成或等待它们过期。",
  provider_unavailable: "支付通道暂时不可用，请稍后再试。",
  unknown_sku: "商品不存在，请刷新页面重试。",
  invalid_request: "请求参数有误，请刷新页面重试。",
};

const TIERS = [
  { key: "std" as const, quota: 100, label: "标准", blurb: "适合日常出图与轻量使用", popular: false },
  { key: "pro" as const, quota: 300, label: "Pro", blurb: "适合高频出图与多轮改图", popular: true },
];

const FAQ_ITEMS = [
  {
    q: "会触发自动续费吗？",
    a: "不会。所有会员卡均为手动续费，到期前 3 天站内提醒，不会自动扣款。",
  },
  {
    q: "会员期内续费或升级怎么计算？",
    a: "立即发放所购档位一期额度，会员有效期在原到期日基础上叠加顺延。",
  },
  {
    q: "订阅积分与永久积分如何扣减？",
    a: "优先扣减当期订阅池积分，订阅池用完后自动使用永久池积分兜底，永久积分不过期。",
  },
  {
    q: "开通后支持退款吗？",
    a: "支付完成后 7 个自然日内，若该笔订单订阅积分完全未消耗且未使用会员专属功能，可申请全额退款；重复扣款或系统故障未到账同样支持全额退款或补发，详情见服务条款。",
  },
  {
    q: "支持开具发票吗？",
    a: "当前由个人独立运营，暂不支持开具增值税发票。每笔订单均在站内保留完整账单与积分明细，方便核对记录。",
  },
  {
    q: "每期未用完的积分会清零吗？",
    a: "订阅池每期额度在当前 30 天周期及会员有效期内可用，期满自动清零、不滚存；年卡共 12 期按 30 天逐期发放，注册赠送等永久积分不过期。",
  },
] as const;

function savingsPercent(monthly: MembershipPlan, yearly: MembershipPlan): number {
  const fullPrice = monthly.amountFen * 12;

  return Math.round(((fullPrice - yearly.amountFen) / fullPrice) * 100);
}

export function PricingPlans({
  plans,
  isAuthenticated = true,
  billingProvider = "mock",
  supportEmail,
  initialCycle = "monthly",
  membershipActive = false,
  currentPlanId = null,
  paidUntil = null,
}: {
  plans: MembershipPlan[];
  isAuthenticated?: boolean;
  billingProvider?: string;
  supportEmail?: string;
  initialCycle?: BillingCycle;
  membershipActive?: boolean;
  currentPlanId?: string | null;
  paidUntil?: string | null;
}) {
  const router = useRouter();
  const isStripe = (billingProvider ?? "mock").trim().toLowerCase() === "stripe";
  const resolvedSupportEmail = (supportEmail ?? getSupportEmail()).trim();
  const supportMailto = buildSupportMailto(resolvedSupportEmail, { subject: "PixGen 会员购买咨询" });
  const [channel, setChannel] = useState<"wechat" | "alipay">("wechat");
  const [billing, setBilling] = useState<BillingCycle>(initialCycle);
  const [loadingPlanId, setLoadingPlanId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isWeChat, setIsWeChat] = useState(false);

  const isActiveMember = isAuthenticated && membershipActive;
  const currentPlan = currentPlanId
    ? plans.find((candidate) => candidate.id === currentPlanId) ?? getMembershipPlan(currentPlanId)
    : undefined;
  const currentTier: "std" | "pro" | null =
    currentPlanId?.startsWith("pro-") || currentPlan?.quotaPerTranche === 300
      ? "pro"
      : currentPlanId?.startsWith("std-") || currentPlan?.quotaPerTranche === 100
        ? "std"
        : null;
  const currentCycle: BillingCycle | null =
    currentPlanId?.endsWith("-year") || currentPlan?.periodDays === 365
      ? "yearly"
      : currentPlanId?.endsWith("-month") || currentPlan?.periodDays === 30
        ? "monthly"
        : null;
  const formattedPaidUntil = paidUntil ? formatShanghaiDate(paidUntil) : null;
  const guestPaidLoginHref =
    billing === "yearly" ? buildLoginPath("/upgrade", "cycle=yearly") : "/login?next=/upgrade";

  function getBuyLabel(tierKey: "std" | "pro"): string {
    if (!isActiveMember || !currentTier) {
      return "立即开通";
    }
    if (tierKey === currentTier) {
      return currentCycle === "monthly" && billing === "yearly" ? "续费年卡" : "续费当前方案";
    }
    return tierKey === "pro" ? "升级至 Pro" : "续费标准版";
  }

  useEffect(() => {
    if (typeof navigator !== "undefined" && /MicroMessenger/i.test(navigator.userAgent)) {
      setIsWeChat(true);
      setChannel("alipay");
    }
  }, []);

  function planForTier(quota: number): MembershipPlan | undefined {
    return plans.find(
      (plan) => plan.quotaPerTranche === quota && (billing === "monthly" ? plan.periodDays === 30 : plan.periodDays === 365),
    );
  }

  async function onBuy(plan: MembershipPlan) {
    setLoadingPlanId(plan.id);
    setMessage(null);

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan.id,
          channel: isStripe ? "stripe" : channel,
        }),
      });
      const body = (await response.json().catch(() => null)) as CheckoutResult | null;

      if (!response.ok || !body || "error" in body) {
        const error = body && "error" in body ? body.error : "unknown";
        setMessage(ERROR_MESSAGES[error] ?? "下单失败，请稍后再试。");
        return;
      }

      if (body.redirectUrl && isSafeHttpsUrl(body.redirectUrl)) {
        redirectToExternalUrl(body.redirectUrl);
        return;
      }

      router.push(`/pay/${body.orderId}`);
    } catch {
      setMessage("网络异常，请稍后重试。");
    } finally {
      setLoadingPlanId(null);
    }
  }

  return (
    <section className="space-y-8">
      {isAuthenticated && isWeChat && !isStripe ? (
        <div className="rounded-2xl border border-[#b48a52]/35 bg-[#f6ebd9] px-5 py-4 text-sm leading-6 text-[#5a411e]">
          检测到你正在微信内打开本页。微信内无法拉起微信支付，请点击右上角「···」选择「在浏览器打开」，或直接使用支付宝支付。
        </div>
      ) : null}

      {/* Billing Cycle & Payment Channel Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#171916]/10 bg-[#fbf9f3]/90 p-3 shadow-[0_12px_32px_rgba(23,25,22,0.04)]">
        <BillingCycleToggle value={billing} onChange={setBilling} />

        {isStripe ? (
          <div className="flex flex-wrap items-center gap-2 rounded-full border border-[#566c58]/20 bg-[#e7eee5]/70 px-4 py-2 text-xs text-[#384a3a]">
            <CreditCard size={14} className="shrink-0" aria-hidden />
            <span>Stripe 安全收银台 · 支持支付宝 / 微信支付 / 银行卡（人民币单次付款）</span>
          </div>
        ) : isAuthenticated ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#6d7368]">支付方式</span>
            {CHANNELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setChannel(item.id)}
                aria-pressed={channel === item.id}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                  channel === item.id
                    ? "bg-[#384a3a] text-[#faf7ef]"
                    : "border border-[#171916]/15 bg-[#fbf9f3] text-[#484e45] hover:border-[#171916]/30 hover:text-[#171916]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[#6d7368]">支付方式 · 微信支付 / 支付宝</p>
        )}
      </div>

      {isActiveMember ? (
        <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#566c58]/25 bg-[#e7eee5]/70 px-5 py-3.5 text-sm leading-6 text-[#243426] tabular-nums">
          <Crown size={16} className="shrink-0 text-[#384a3a]" aria-hidden />
          <span>
            当前会员：<strong className="font-semibold text-[#171916]">{currentPlan?.name ?? "有效会员"}</strong>
            {formattedPaidUntil && formattedPaidUntil !== "-" ? ` · 有效期至 ${formattedPaidUntil}` : ""}
            {" · 续费或升级将在原到期日基础上顺延"}
          </span>
        </div>
      ) : null}

      {/* Three-Column Oil Gallery Pricing Cards */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Free Tier */}
        <div className="flex flex-col rounded-[1.85rem] border border-[#171916]/10 bg-[#fbf9f3]/90 p-7 shadow-[0_18px_48px_rgba(23,25,22,0.045)]">
          <p className="flex min-h-6 items-center font-display text-xs tracking-[0.22em] text-[#6d7368]">FREE</p>
          <h2 className="mt-2 font-display text-2xl font-normal text-[#171916]">免费体验</h2>
          <p className="mt-4 font-display text-4xl font-normal tabular-nums text-[#171916]">¥0</p>
          <p className="mt-1.5 text-xs leading-5 text-[#6d7368]">5 张试用积分 · 经典模式。</p>

          {isAuthenticated ? (
            <button
              type="button"
              disabled
              className="mt-6 inline-flex items-center justify-center rounded-full border border-[#171916]/10 bg-[#f4f0e5] px-5 py-3 text-sm font-medium text-[#92978b]"
            >
              当前基础层
            </button>
          ) : (
            <Link
              href="/login?next=/generate"
              className="mt-6 inline-flex items-center justify-center rounded-full border border-[#171916]/15 bg-[#f4f0e5] px-5 py-3 text-sm font-medium text-[#171916] transition hover:border-[#171916]/30 hover:bg-[#fbf9f3]"
            >
              免费登录体验
            </Link>
          )}

          <ul className="mt-7 space-y-2.5 border-t border-[#171916]/10 pt-6 text-sm leading-6 text-[#484e45]">
            <li className="flex items-start gap-2">
              <Check size={15} className="mt-1 shrink-0 text-[#566c58]" aria-hidden />
              <span>5 张一次性试用积分，不刷新</span>
            </li>
            <li className="flex items-start gap-2">
              <Check size={15} className="mt-1 shrink-0 text-[#566c58]" aria-hidden />
              <span>经典生成模式与参考图上传</span>
            </li>
            <li className="flex items-start gap-2 text-[#92978b]">
              <X size={15} className="mt-1 shrink-0" aria-hidden />
              <span>Agent 对话（会员专属）</span>
            </li>
          </ul>
        </div>

        {/* Standard & Pro Tiers */}
        {TIERS.map((tier) => {
          const plan = planForTier(tier.quota);

          if (!plan) {
            return null;
          }

          const monthlyPlan = plans.find(
            (candidate) => candidate.quotaPerTranche === tier.quota && candidate.periodDays === 30,
          );
          const savings = monthlyPlan && billing === "yearly" ? savingsPercent(monthlyPlan, plan) : 0;
          const isCurrentTier = isActiveMember && currentTier === tier.key;
          const buyLabel = getBuyLabel(tier.key);
          const buyClassName = [
            "mt-6 inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-medium transition disabled:opacity-60",
            tier.popular
              ? "bg-[#171916] text-[#faf7ef] shadow-[0_12px_28px_rgba(23,25,22,0.16)] hover:bg-[#2a2e28]"
              : "bg-[#171916] text-[#faf7ef] hover:bg-[#2a2e28]",
          ].join(" ");

          return (
            <div
              key={tier.quota}
              className={[
                "relative flex flex-col overflow-hidden rounded-[1.85rem] border p-7 transition",
                tier.popular
                  ? "border-[#566c58]/55 bg-[#fbf9f3] shadow-[0_24px_64px_rgba(56,74,58,0.12)]"
                  : "border-[#171916]/10 bg-[#fbf9f3]/90 shadow-[0_18px_48px_rgba(23,25,22,0.045)]",
              ].join(" ")}
            >
              {tier.popular ? (
                <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-36 opacity-55">
                  <Image src="/images/oil-section-wash.webp" alt="" fill sizes="35vw" className="object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-b from-[#fbf9f3]/40 to-[#fbf9f3]" />
                </div>
              ) : null}

              <div className="relative z-10 flex flex-1 flex-col">
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <p className="font-display text-xs tracking-[0.22em] text-[#6d7368]">{tier.label.toUpperCase()}</p>
                  {isCurrentTier ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#566c58]/35 bg-[#e7eee5] px-3 py-1 text-[11px] leading-4 font-semibold text-[#243426]">
                      当前方案
                    </span>
                  ) : tier.popular ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#384a3a] px-3 py-1 text-[11px] leading-4 font-medium text-[#faf7ef]">
                      <Sparkles size={11} aria-hidden /> 推荐方案
                    </span>
                  ) : null}
                </div>

                <h2 className="mt-2 font-display text-2xl font-normal text-[#171916]">{plan.name}</h2>

                <p className="mt-4 font-display text-4xl font-normal tabular-nums text-[#171916]">
                  {formatFenAsCny(plan.amountFen)}
                  <span className="ml-1 font-sans text-sm font-normal text-[#6d7368]">
                    {billing === "monthly" ? "/月" : "/年"}
                  </span>
                </p>

                {savings > 0 ? (
                  <p className="mt-1.5 text-xs leading-5 font-semibold text-[#384a3a]">较月付省 {savings}%</p>
                ) : (
                  <p className="mt-1.5 text-xs leading-5 text-[#6d7368]">{tier.blurb}</p>
                )}

                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => void onBuy(plan)}
                    disabled={loadingPlanId !== null}
                    className={buyClassName}
                  >
                    {loadingPlanId === plan.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    {loadingPlanId === plan.id ? "正在创建订单…" : buyLabel}
                  </button>
                ) : (
                  <Link href={guestPaidLoginHref} className={buyClassName}>
                    登录后开通
                  </Link>
                )}

                <ul className="mt-7 space-y-2.5 border-t border-[#171916]/10 pt-6 text-sm leading-6 text-[#484e45]">
                  <li className="flex items-start gap-2">
                    <Check size={15} className="mt-1 shrink-0 text-[#566c58]" aria-hidden />
                    <span>每期 {plan.quotaPerTranche} 张生成额度</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check size={15} className="mt-1 shrink-0 text-[#566c58]" aria-hidden />
                    <span>Agent 对话工作台（会员专属）</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check size={15} className="mt-1 shrink-0 text-[#566c58]" aria-hidden />
                    <span>{billing === "yearly" ? `年卡共 ${plan.tranches} 期，按 30 天逐期发放` : "会员期 30 天"}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check size={15} className="mt-1 shrink-0 text-[#566c58]" aria-hidden />
                    <span>订阅积分优先消耗，永久积分兜底</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check size={15} className="mt-1 shrink-0 text-[#566c58]" aria-hidden />
                    <span>有效期内续费或升级随时顺延</span>
                  </li>
                </ul>
              </div>
            </div>
          );
        })}
      </div>

      {message ? (
        <p className="rounded-2xl border border-[#b45340]/25 bg-[#fdf3f0] px-4 py-3 text-sm text-[#8a3222]">{message}</p>
      ) : null}

      {/* Concise Editorial FAQ Strip */}
      <section id="faq" aria-label="常见问题" className="grid gap-6 rounded-[1.75rem] border border-[#171916]/10 bg-[#fbf9f3]/80 p-6 md:grid-cols-3">
        {FAQ_ITEMS.map((item) => (
          <div key={item.q} className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#171916]">{item.q}</h3>
            <p className="text-xs leading-6 text-[#6d7368]">{item.a}</p>
          </div>
        ))}
      </section>

      {/* Pre-Purchase Compliance Notice & Support */}
      <div className="space-y-2 rounded-2xl border border-[#171916]/10 bg-[#f4f0e5]/75 px-5 py-4 text-xs leading-6 text-[#6d7368]">
        <p className="flex items-start gap-2">
          <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-[#566c58]" aria-hidden />
          <span>
            {isAuthenticated ? (isActiveMember && currentTier ? "点击上方按钮" : "点击「立即开通」") : "开通会员"}即表示你已阅读并同意{" "}
            <Link href="/terms" className="font-medium text-[#384a3a] underline underline-offset-4 hover:text-[#171916]">
              服务条款与退款规则
            </Link>{" "}
            及{" "}
            <Link href="/privacy" className="font-medium text-[#384a3a] underline underline-offset-4 hover:text-[#171916]">
              隐私政策
            </Link>
            。会员卡为人民币单次付费，到期前 3 天站内提醒，不会自动扣款；每期额度按期有效、不滚存。
          </span>
        </p>
        {isAuthenticated || Boolean(resolvedSupportEmail) ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6">
            {isAuthenticated ? (
              <Link href="/billing" className="font-medium text-[#484e45] underline underline-offset-4 hover:text-[#171916]">
                查看历史账单与积分明细
              </Link>
            ) : null}
            {resolvedSupportEmail ? (
              <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">
                <Mail size={13} className="shrink-0 text-[#566c58]" aria-hidden />
                客服邮箱：
                <a
                  href={supportMailto}
                  className="min-w-0 [overflow-wrap:anywhere] font-medium text-[#384a3a] underline underline-offset-4 hover:text-[#171916]"
                >
                  {resolvedSupportEmail}
                </a>
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
    </section>
  );
}
