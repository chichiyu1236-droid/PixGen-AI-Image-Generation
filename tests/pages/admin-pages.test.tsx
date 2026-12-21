import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import AdminCreditsPage from "@/app/admin/credits/page";
import AdminOrdersPage from "@/app/admin/orders/page";
import { isAdminEmail } from "@/lib/admin/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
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

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(),
}));

vi.mock("@/lib/admin/access", () => ({
  isAdminEmail: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createSupabaseServerClient).mockResolvedValue({
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "admin-1", email: "admin@example.com" } },
        error: null,
      })),
    },
  } as never);
  vi.mocked(isAdminEmail).mockReturnValue(true);
});

afterEach(() => {
  cleanup();
});

describe("AdminOrdersPage (/admin/orders)", () => {
  function setupOrdersMock(rows: unknown[]) {
    const calls = {
      select: [] as string[],
      eq: [] as Array<[string, unknown]>,
      or: [] as string[],
    };

    const chain = {
      order: vi.fn(() => chain),
      range: vi.fn(() => chain),
      eq: vi.fn((col: string, val: unknown) => {
        calls.eq.push([col, val]);
        return chain;
      }),
      or: vi.fn((expr: string) => {
        calls.or.push(expr);
        return chain;
      }),
      then: (resolve: (val: { data: unknown[]; error: null }) => unknown) =>
        Promise.resolve({ data: rows, error: null }).then(resolve),
    };

    vi.mocked(createSupabaseAdminClient).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn((columns: string) => {
          calls.select.push(columns);
          return chain;
        }),
      })),
    } as never);

    return calls;
  }

  it("formats created_at in Asia/Shanghai, renders stale pending orders as 已过期, and keeps ops actions enabled", async () => {
    const calls = setupOrdersMock([
      {
        id: "ord-stale-pending",
        user_id: "u1",
        pack_id: "std-month",
        credits: 100,
        amount_fen: 1990,
        status: "pending",
        channel: "stripe",
        provider: "stripe",
        provider_trade_no: "cs_test_stale",
        expires_at: "2020-01-01T00:00:00.000Z",
        created_at: "2026-12-21T16:30:00.000Z",
        paid_at: null,
        profiles: { email: "buyer@example.com" },
      },
    ]);

    render(await AdminOrdersPage({}));

    expect(calls.select[0]).toContain("expires_at");
    expect(screen.getByText("2026/12/22 00:30")).toBeDefined();
    expect(screen.getByText("已过期", { selector: "span" })).toBeDefined();
    expect(screen.getByRole("button", { name: "查询平台" })).toBeDefined();
    expect(screen.getByRole("button", { name: "手工补发" })).toBeDefined();
  });

  it("filters pending and expired tabs accurately on effective status", async () => {
    const pendingCalls = setupOrdersMock([]);
    render(await AdminOrdersPage({ searchParams: Promise.resolve({ status: "pending" }) }));
    expect(pendingCalls.eq).toContainEqual(["status", "pending"]);
    expect(pendingCalls.or[0]).toMatch(/^expires_at\.is\.null,expires_at\.gt\./);

    cleanup();

    const expiredCalls = setupOrdersMock([]);
    render(await AdminOrdersPage({ searchParams: Promise.resolve({ status: "expired" }) }));
    expect(expiredCalls.eq).toEqual([]);
    expect(expiredCalls.or[0]).toMatch(/^status\.eq\.expired,and\(status\.eq\.pending,expires_at\.lte\./);
  });
});

describe("AdminCreditsPage (/admin/credits)", () => {
  it("renders two-way nav to /admin/orders and formats timestamps in Asia/Shanghai", async () => {
    vi.mocked(createSupabaseAdminClient).mockReturnValue({
      from: vi.fn((table: string) => ({
        select: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn(async () => ({
              data:
                table === "profiles"
                  ? [
                      {
                        id: "u1",
                        email: "user@example.com",
                        display_name: "测试用户",
                        credits: 12,
                        updated_at: "2026-12-21T16:15:00.000Z",
                      },
                    ]
                  : [
                      {
                        id: "evt-1",
                        user_id: "u1",
                        type: "admin_adjustment",
                        amount: 10,
                        reason: "测试补发",
                        created_at: "2026-12-21T17:45:00.000Z",
                      },
                    ],
              error: null,
            })),
          })),
        })),
      })),
    } as never);

    render(await AdminCreditsPage());

    expect(screen.getByRole("link", { name: "订单管理" }).getAttribute("href")).toBe("/admin/orders");
    expect(screen.getByRole("link", { name: "返回生成页" }).getAttribute("href")).toBe("/generate");
    expect(screen.getByText("2026/12/22 00:15")).toBeDefined();
    expect(screen.getByText("2026/12/22 01:45")).toBeDefined();
  });
});
