function getHttpOrigin(value?: string): string | undefined {
  const url = value?.trim();
  if (!url || !/^https?:\/\/[^/\\\s]/i.test(url)) return;

  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

function getVercelOrigin(value?: string): string | undefined {
  const host = value?.trim();
  if (!host || /[/\\?#@\s]/.test(host)) return;

  return getHttpOrigin(`https://${host}`);
}

export function getSiteOrigin(): string {
  return (
    getHttpOrigin(process.env.NEXT_PUBLIC_SITE_URL) ??
    getVercelOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL) ??
    getVercelOrigin(process.env.VERCEL_URL) ??
    "http://localhost:3000"
  );
}
