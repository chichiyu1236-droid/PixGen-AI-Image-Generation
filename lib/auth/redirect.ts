const SAFE_ORIGIN = "https://pixgen.local";
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/**
 * Normalizes an untrusted `next` query parameter into a safe in-app relative path.
 * Blocks external origins, protocol-relative `//`, backslashes, control characters,
 * and self-redirect loops (`/login`, `/auth/callback`).
 */
export function getSafeNextPath(
  next: string | null | undefined,
  fallback = "/generate",
): string {
  if (
    typeof next !== "string" ||
    next.length === 0 ||
    !next.startsWith("/") ||
    next.includes("//") ||
    next.includes("\\") ||
    CONTROL_CHARS_RE.test(next)
  ) {
    return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(next, SAFE_ORIGIN);
  } catch {
    return fallback;
  }

  if (parsed.origin !== SAFE_ORIGIN) {
    return fallback;
  }

  const { pathname } = parsed;
  if (
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/auth/callback" ||
    pathname.startsWith("/auth/callback/")
  ) {
    return fallback;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function buildLoginPath(pathname: string, search?: string): string {
  const query = search && !search.startsWith("?") ? `?${search}` : search ?? "";
  const next = getSafeNextPath(`${pathname}${query}`, "");
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

export function serializeSearchParams(params?: Record<string, string | string[] | undefined>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params ?? {})) {
    if (typeof value === "string") {
      search.append(key, value);
    } else {
      value?.forEach((item) => search.append(key, item));
    }
  }

  return search.toString();
}

export function hasSupabaseAuthCookie(cookies: ReadonlyArray<{ name: string; value?: string }>): boolean {
  return cookies.some(({ name, value }) => Boolean(value) && /^sb-.+-auth-token(?:\.\d+)?$/.test(name));
}
