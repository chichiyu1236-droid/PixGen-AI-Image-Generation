import { expect, test } from "@playwright/test";
import { getSupportEmail } from "../lib/billing/support";

test("robots.txt links to the sitemap and exposes crawler rules", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^text\/plain(?:;|$)/i);

  const robots = await response.text();
  expect(robots).toContain("User-Agent: *");
  expect(robots).toContain("Allow: /upgrade");
  expect(robots).toContain("Disallow: /admin/");
  expect(robots).toMatch(/^Sitemap: https?:\/\/[^\s]+\/sitemap\.xml$/m);
});

test("sitemap.xml lists only public indexable pages", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^application\/xml(?:;|$)/i);

  const sitemap = await response.text();
  const paths = Array.from(sitemap.matchAll(/<loc>(https?:\/\/[^<]+)<\/loc>/g), ([, url]) => new URL(url).pathname);
  expect(paths.sort()).toEqual(["/", "/privacy", "/terms", "/upgrade"]);
});

for (const [path, title] of [
  ["/upgrade", "会员与积分方案 · PixGen"],
  ["/terms", "服务条款与退款规则 · PixGen"],
  ["/privacy", "隐私政策 · PixGen"],
]) {
  test(`${path} publishes its own canonical URL and social metadata`, async ({ page }) => {
    await page.goto(path);
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute("href", new RegExp(`^https?://[^/]+${path}$`));
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      "content", (await canonical.getAttribute("href")) ?? "",
    );

    await expect(page).toHaveTitle(title);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", title);
    await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute("content", title);

    const description = page.locator('meta[name="description"]');
    await expect(description).toHaveAttribute("content", /\S/);
    const content = (await description.getAttribute("content")) ?? "";
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", content);
    await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute("content", content);
  });
}

test("home page renders and login entry points to /login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("PixGen");
  await expect(page.getByRole("heading", { name: /从一句模糊/ })).toBeVisible();
  await expect(page.locator('header nav a[href="/login"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Google 登录" })).toHaveCount(0);
  const hero = page.getByRole("region", { name: /从一句模糊/ });
  await expect(hero.getByRole("link", { name: "登录领 5 张免费额度" })).toHaveAttribute("href", "/login?next=/generate");
  await expect(hero.getByRole("link", { name: "查看完整定价" })).toHaveAttribute("href", "/upgrade");
  const guestCtas = page.getByRole("link", { name: "登录领 5 张免费额度" });
  await expect(guestCtas).toHaveCount(2);
  await expect(guestCtas.nth(1)).toHaveAttribute("href", "/login?next=/generate");

  // Nav anchors: the agent entry is named 智能体. CSS locators — the nav
  // collapses (display:none) on mobile, which removes the links from the
  // accessibility tree.
  await expect(page.locator('nav a[href="#agent"]')).toHaveText("智能体");
  await expect(page.locator('nav a[href="#pricing"]')).toHaveText("价格");

  // Footer legal compliance links
  await expect(page.locator('footer a[href="/terms"]')).toHaveText("服务条款");
  await expect(page.locator('footer a[href="/privacy"]')).toHaveText("隐私政策");
  await expect(page.locator('footer a[href="/login"]')).toHaveText("登录");
  const footer = page.getByRole("contentinfo");
  const supportEmail = getSupportEmail();
  await expect(footer.getByText("© 2026 PixGen")).toBeVisible();
  await expect(footer.getByRole("link", { name: /联系支持/ })).toHaveAttribute(
    "href", supportEmail ? `mailto:${supportEmail}` : "/terms#contact",
  );
});

test("pricing previews monthly and annual plans and links to the complete FAQ", async ({ page }) => {
  await page.goto("/");

  const pricing = page.locator("#pricing");
  await expect(pricing.getByRole("heading", { name: "免费体验" })).toBeVisible();
  await expect(pricing.getByRole("heading", { name: "标准会员" })).toBeVisible();
  await expect(pricing.getByRole("heading", { name: "Pro 会员" })).toBeVisible();

  const monthly = pricing.getByRole("button", { name: "月付" });
  const yearly = pricing.getByRole("button", { name: "年付省 17%" });
  await expect(monthly).toHaveAttribute("aria-pressed", "true");
  await expect(pricing.getByText(/^¥19\.90\s*\/月$/)).toBeVisible();
  await expect(pricing.getByText(/^¥49\.90\s*\/月$/)).toBeVisible();
  await expect(pricing.getByText(/年付 .*\/年，省 17%/).first()).toBeVisible();
  await expect(pricing.locator('a[href="/login?next=/upgrade"]')).toHaveCount(2);

  await yearly.click();
  await expect(yearly).toHaveAttribute("aria-pressed", "true");
  await expect(pricing.getByText(/^¥199\.00\s*\/年$/)).toBeVisible();
  await expect(pricing.getByText(/^¥499\.00\s*\/年$/)).toBeVisible();
  await expect(pricing.getByText("¥0", { exact: true })).toBeVisible();
  await expect(pricing.locator('a[href="/login?next=%2Fupgrade%3Fcycle%3Dyearly"]')).toHaveCount(2);

  await monthly.click();
  await expect(monthly).toHaveAttribute("aria-pressed", "true");
  await expect(pricing.getByText(/^¥19\.90\s*\/月$/)).toBeVisible();
  await expect(pricing.getByText("¥0", { exact: true })).toBeVisible();

  // The landing page is display-only: no inline checkout controls.
  await expect(pricing.getByRole("button", { name: "立即开通" })).toHaveCount(0);
  await expect(pricing.getByText("微信支付")).toHaveCount(0);

  await expect(pricing.getByText("单次付费、不自动续费 · 7 个自然日内未消耗可全额退 · 暂不提供增值税发票")).toBeVisible();
  await expect(pricing.getByRole("link", { name: "服务条款与退款规则" })).toHaveAttribute("href", "/terms");
  const faqLink = pricing.getByRole("link", { name: "查看完整 FAQ" });
  await expect(faqLink).toHaveAttribute("href", "/upgrade#faq");
  await faqLink.click();
  await expect(page).toHaveURL(/\/upgrade#faq$/);
  const faq = page.locator("#faq");
  await expect(faq.getByRole("heading")).toHaveCount(6);
  await expect(faq.getByRole("heading", { name: "开通后支持退款吗？" })).toBeInViewport();
  await expect(faq.getByText(/7 个自然日内.*且未使用会员专属功能/)).toBeVisible();
  await expect(faq.getByText(/暂不支持开具增值税发票/)).toBeVisible();
});

test("unauthenticated Agent entry preserves its destination through a 307 redirect", async ({ page, request }) => {
  const response = await request.get("/generate?mode=agent", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(new URL(response.headers().location, response.url()).searchParams.get("next")).toBe("/generate?mode=agent");

  await page.goto("/generate?mode=agent");
  await expect(page).toHaveURL((url) => url.pathname === "/login" && url.searchParams.get("next") === "/generate?mode=agent");
  await expect(page).toHaveTitle("登录 · PixGen");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "登录 · PixGen");
  await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute("content", "登录 · PixGen");
  await expect(page.getByRole("heading", { name: "登录后开始生成" })).toBeVisible();
});

test("oauth code delivered to the site root is forwarded to the callback and surfaces error on login", async ({
  page,
}) => {
  // Supabase falls back to the Site URL root when the redirect URL is not
  // allowlisted; the homepage forwards the code to /auth/callback, and an
  // invalid code redirects back to /login?error=auth_callback_failed with a clear alert.
  await page.goto("/?code=invalid-test-code&next=%2Fupgrade");

  await expect(page).toHaveURL((url) =>
    url.pathname === "/login" &&
    url.searchParams.get("error") === "auth_callback_failed" &&
    url.searchParams.get("next") === "/upgrade",
  );
  await expect(page.getByRole("heading", { name: "登录后开始生成" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("登录授权链接已失效或验证失败");
});
