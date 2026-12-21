import { expect, test } from "@playwright/test";
import { getSupportEmail } from "../lib/billing/support";

test.describe("Auth entry and legal compliance pages", () => {
  test("guest clicks login from landing page and uses dual-mode OTP / password login UI", async ({ page }) => {
    await page.goto("/");

    const loginLink = page.locator('header nav a[href="/login"]');
    await expect(loginLink).toBeVisible();
    await loginLink.click();

    await page.waitForURL(/\/login$/);
    await expect(page.getByRole("heading", { name: "登录后开始生成" })).toBeVisible();

    // Default tab is 6-digit email OTP login/signup.
    const otpTab = page.getByRole("tab", { name: "验证码登录 / 注册" });
    const passwordTab = page.getByRole("tab", { name: "密码登录" });
    await expect(otpTab).toHaveAttribute("aria-selected", "true");
    await expect(passwordTab).toHaveAttribute("aria-selected", "false");
    await expect(page.getByLabel("6 位邮箱验证码")).toBeVisible();
    await expect(page.getByRole("button", { name: "获取验证码" })).toBeVisible();
    await expect(page.getByRole("button", { name: "验证并登录" })).toBeVisible();

    // Secondary Google login is placed below the divider.
    await expect(page.getByText("或使用其他方式")).toBeVisible();
    await expect(page.getByRole("button", { name: /Google/ })).toBeVisible();

    // Switch to password mode and verify sign-in only + forgot/setup password entry (no separate sign-up).
    await passwordTab.click();
    await expect(passwordTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "注册新账号" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "使用邮箱密码登录" })).toBeVisible();

    await page.getByRole("button", { name: "忘记密码 / 首次设置密码？" }).click();
    await expect(page.getByText("设置 / 重置登录密码")).toBeVisible();
    await expect(page.getByRole("button", { name: "发送设置 / 重置邮件" })).toBeVisible();

    // Compliance links at the bottom of /login.
    await expect(page.locator('a[href="/terms"]')).toBeVisible();
    await expect(page.locator('a[href="/privacy"]')).toBeVisible();
  });

  test("/terms and /privacy are publicly accessible without login and cross-linked", async ({ page }) => {
    const termsRes = await page.goto("/terms");
    expect(termsRes?.status()).toBe(200);
    const legalDates = "生效日期：2026 年 12 月 21 日 · 最近更新：2026 年 12 月 21 日";
    await expect(page.getByRole("heading", { name: "服务条款与退款规则" })).toBeVisible();
    await expect(page.getByText(legalDates)).toBeVisible();
    await expect(page.locator("footer").getByText("© 2026 PixGen")).toBeVisible();
    await expect(page.getByText("不会开通任何形式的自动续费或周期免密代扣")).toBeVisible();
    await expect(page.getByText(/个人独立运营，暂不支持开具增值税发票/)).toBeVisible();
    await expect(page.getByText("标准月卡")).toBeVisible();
    await expect(page.getByText("¥19.90")).toBeVisible();
    await expect(page.getByRole("heading", { name: /数字商品退款与争议处理政策/ })).toBeVisible();

    await page.locator('header a[href="/privacy"]').click();
    await page.waitForURL(/\/privacy$/);
    await expect(page.getByRole("heading", { name: "隐私政策" })).toBeVisible();
    await expect(page.getByText(legalDates)).toBeVisible();
    await expect(page.locator("footer").getByText("© 2026 PixGen")).toBeVisible();
    await expect(page.getByText("不留存银行卡号与支付密码")).toBeVisible();
    await expect(page.locator('header a[href="/terms"]')).toBeVisible();
  });

  test("unauthenticated /billing redirects to /login with next parameter", async ({ page }) => {
    await page.goto("/billing");
    await page.waitForURL(/\/login\?next=(?:%2F|\/)billing/);
    await expect(page.getByRole("heading", { name: "登录后开始生成" })).toBeVisible();
  });

  test("/upgrade is public and paid plan CTAs open login without starting checkout", async ({ page }) => {
    const checkoutRequests: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/api/checkout") {
        checkoutRequests.push(request.url());
      }
    });

    const response = await page.goto("/upgrade");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/upgrade$/);
    await expect(page.getByRole("heading", { name: "会员与积分方案" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "会触发自动续费吗？" })).toBeVisible();
    await expect(page.getByRole("link", { name: "免费登录体验" })).toHaveAttribute("href", "/login?next=/generate");
    await expect(page.getByRole("link", { name: "登录后开通" }).first()).toHaveAttribute("href", "/login?next=/upgrade");
    await page.getByRole("button", { name: "年付省 17%" }).click();
    await expect(page.getByText("年卡共 12 期，按 30 天逐期发放")).toHaveCount(2);

    await page.getByRole("link", { name: "登录后开通" }).first().click();
    await expect(page).toHaveURL((url) => url.pathname === "/login" && url.searchParams.get("next") === "/upgrade?cycle=yearly");
    expect(checkoutRequests).toEqual([]);
  });

  test("/upgrade opens on yearly plans from the URL and exposes a guest contact entry", async ({ page }) => {
    await page.goto("/upgrade?cycle=yearly");
    await expect(page.getByRole("button", { name: "年付省 17%" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "标准年卡" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pro 年卡" })).toBeVisible();
    await expect(page.getByRole("link", { name: "登录 / 注册" })).toHaveAttribute("href", "/login?next=%2Fupgrade%3Fcycle%3Dyearly");

    const footer = page.getByRole("contentinfo");
    const supportEmail = getSupportEmail();
    const contact = footer.getByRole("link", { name: /联系支持/ });
    await expect(footer.getByText("© 2026 PixGen")).toBeVisible();
    await expect(contact).toHaveAttribute("href", supportEmail ? `mailto:${supportEmail}` : "/terms#contact");
    if (!supportEmail) {
      await contact.click();
      await expect(page).toHaveURL(/\/terms#contact$/);
      await expect(page.locator("#contact").getByRole("heading")).toBeInViewport();
    }
  });

  test("/auth/reset-password shows expired link guidance when opened without a recovery session", async ({ page }) => {
    await page.goto("/auth/reset-password");
    await expect(page.getByRole("heading", { name: "设置 / 重置登录密码" })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toContainText("重置链接已失效或已过期");
    await expect(page.getByRole("link", { name: "返回登录页" })).toHaveAttribute("href", "/login");
  });
});
