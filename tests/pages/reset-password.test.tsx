import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import ResetPasswordPage from "@/app/auth/reset-password/page";

const { getUserMock, routerMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  routerMock: { replace: vi.fn(), refresh: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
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

vi.mock("@/lib/supabase/browser", () => ({
  createSupabaseBrowserClient: () => ({
    auth: {
      getUser: getUserMock,
      updateUser: vi.fn(),
      signOut: vi.fn(),
    },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/auth/reset-password");
});

afterEach(() => {
  cleanup();
});

describe("ResetPasswordPage smart back link", () => {
  it("shows 返回账单 -> /billing for logged-in users arriving with ?from=billing", async () => {
    window.history.replaceState({}, "", "/auth/reset-password?from=billing");
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "u1", email: "member@example.com" } },
      error: null,
    });

    render(<ResetPasswordPage />);

    await waitFor(() => {
      const link = screen.getByRole("link", { name: "返回账单" });
      expect(link.getAttribute("href")).toBe("/billing");
    });
  });

  it("shows 返回工作台 -> /generate for logged-in users without from=billing", async () => {
    window.history.replaceState({}, "", "/auth/reset-password");
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "u1", email: "member@example.com" } },
      error: null,
    });

    render(<ResetPasswordPage />);

    await waitFor(() => {
      const link = screen.getByRole("link", { name: "返回工作台" });
      expect(link.getAttribute("href")).toBe("/generate");
    });
  });

  it("keeps 返回登录 -> /login when recovery session is invalid even if ?from=billing is present", async () => {
    window.history.replaceState({}, "", "/auth/reset-password?from=billing");
    getUserMock.mockResolvedValueOnce({
      data: { user: null },
      error: null,
    });

    render(<ResetPasswordPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeDefined();
    });
    expect(screen.getByRole("link", { name: "返回登录" }).getAttribute("href")).toBe("/login");
  });
});
