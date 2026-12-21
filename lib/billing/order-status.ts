export function getEffectiveOrderStatus(
  order: { status: string; expires_at?: string | null },
  nowMs = Date.now(),
): string {
  if (order.status !== "pending" || !order.expires_at) {
    return order.status;
  }

  const expiresAtMs = new Date(order.expires_at).getTime();

  if (!Number.isNaN(expiresAtMs) && expiresAtMs <= nowMs) {
    return "expired";
  }

  return order.status;
}
