import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ErrorPage from "@/app/error";
import NotFound from "@/app/not-found";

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Warm-light error and 404 pages", () => {
  it("renders Chinese 404 copy, navigation CTAs, and footer on app/not-found.tsx", () => {
    render(<NotFound />);

    expect(screen.getByText("404 · NOT FOUND")).toBeDefined();
    expect(screen.getByRole("heading", { name: "找不到这个页面" })).toBeDefined();
    expect(screen.getByText("你访问的地址可能已移动、下线，或输入有误。")).toBeDefined();

    const homeLinks = screen.getAllByRole("link", { name: "返回首页" });
    expect(homeLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of homeLinks) {
      expect(link.getAttribute("href")).toBe("/");
    }
    expect(screen.getByRole("link", { name: "进入创作工作台" }).getAttribute("href")).toBe("/generate");
    expect(screen.getByRole("contentinfo")).toBeDefined();
  });

  it("renders Chinese recovery UI without leaking raw error details and invokes reset on app/error.tsx", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = vi.fn();
    const secretError = new Error("SENSITIVE_DB_STACK_TRACE_12345");

    render(<ErrorPage error={secretError} reset={reset} />);

    expect(consoleSpy).toHaveBeenCalledWith(secretError);
    expect(screen.getByRole("heading", { name: "页面加载出错了" })).toBeDefined();
    expect(screen.queryByText(/SENSITIVE_DB_STACK_TRACE_12345/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "重新尝试" }));
    expect(reset).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("link", { name: "返回首页" }).getAttribute("href")).toBe("/");
  });
});
