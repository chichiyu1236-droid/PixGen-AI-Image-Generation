import { describe, expect, it } from "vitest";
import { getEffectiveOrderStatus } from "@/lib/billing/order-status";
import { formatShanghaiDate, formatShanghaiDateTime } from "@/lib/format/date";

describe("Asia/Shanghai date formatting helpers", () => {
  it("formats UTC ISO timestamps in Asia/Shanghai (UTC+8)", () => {
    expect(formatShanghaiDateTime("2026-12-21T15:05:00.000Z")).toBe("2026/12/21 23:05");
    expect(formatShanghaiDateTime("2026-12-21T16:30:00.000Z")).toBe("2026/12/22 00:30");
    expect(formatShanghaiDateTime(null)).toBe("-");
    expect(formatShanghaiDateTime(undefined)).toBe("-");
    expect(formatShanghaiDateTime("not-a-date")).toBe("not-a-date");
  });

  it("formats YYYY-MM-DD dates in Asia/Shanghai (UTC+8)", () => {
    expect(formatShanghaiDate("2026-12-21T15:59:59.000Z")).toBe("2026-12-21");
    expect(formatShanghaiDate("2026-12-21T16:00:00.000Z")).toBe("2026-12-22");
    expect(formatShanghaiDate(null)).toBe("-");
    expect(formatShanghaiDate(undefined)).toBe("-");
    expect(formatShanghaiDate("invalid")).toBe("invalid");
  });
});

describe("getEffectiveOrderStatus", () => {
  const nowMs = Date.parse("2026-12-21T12:00:00.000Z");

  it("resolves pending orders with expires_at at or before now as expired", () => {
    expect(getEffectiveOrderStatus({ status: "pending", expires_at: "2026-12-21T11:59:59.000Z" }, nowMs)).toBe("expired");
    expect(getEffectiveOrderStatus({ status: "pending", expires_at: "2026-12-21T12:00:00.000Z" }, nowMs)).toBe("expired");
  });

  it("keeps unexpired or null-expiry pending orders as pending", () => {
    expect(getEffectiveOrderStatus({ status: "pending", expires_at: "2026-12-21T12:00:01.000Z" }, nowMs)).toBe("pending");
    expect(getEffectiveOrderStatus({ status: "pending", expires_at: null }, nowMs)).toBe("pending");
    expect(getEffectiveOrderStatus({ status: "pending" }, nowMs)).toBe("pending");
    expect(getEffectiveOrderStatus({ status: "pending", expires_at: "invalid-date" }, nowMs)).toBe("pending");
  });

  it("preserves non-pending statuses regardless of expires_at", () => {
    expect(getEffectiveOrderStatus({ status: "paid", expires_at: "2020-01-01T00:00:00.000Z" }, nowMs)).toBe("paid");
    expect(getEffectiveOrderStatus({ status: "failed", expires_at: "2020-01-01T00:00:00.000Z" }, nowMs)).toBe("failed");
    expect(getEffectiveOrderStatus({ status: "flagged", expires_at: "2020-01-01T00:00:00.000Z" }, nowMs)).toBe("flagged");
    expect(getEffectiveOrderStatus({ status: "expired", expires_at: "2099-01-01T00:00:00.000Z" }, nowMs)).toBe("expired");
  });
});
