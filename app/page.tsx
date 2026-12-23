import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LandingPage } from "@/components/landing-page";
import { getCreditBalance } from "@/lib/auth/balance";
import { getSafeNextPath } from "@/lib/auth/redirect";
import { getSupportEmail } from "@/lib/billing/support";
import { BASE_OPEN_GRAPH } from "@/lib/seo/site-origin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { ...BASE_OPEN_GRAPH, url: "/" },
};

type HomePageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function HomePage({ searchParams }: HomePageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};

  // When the auth redirect URL is not on the project allowlist, Supabase falls
  // back to delivering the OAuth code or token_hash to the Site URL root.
  // Forward them (along with optional `next`) to /auth/callback so session
  // exchange still completes cleanly.
  const code = typeof resolvedSearchParams.code === "string" ? resolvedSearchParams.code : "";
  const tokenHash =
    typeof resolvedSearchParams.token_hash === "string" ? resolvedSearchParams.token_hash : "";
  const type = typeof resolvedSearchParams.type === "string" ? resolvedSearchParams.type : "";
  const next = getSafeNextPath(
    typeof resolvedSearchParams.next === "string" ? resolvedSearchParams.next : undefined,
    "",
  );

  if (code !== "") {
    const params = new URLSearchParams({ code });
    if (next !== "") {
      params.set("next", next);
    }
    redirect(`/auth/callback?${params.toString()}`);
  }

  if (tokenHash !== "") {
    const params = new URLSearchParams({ token_hash: tokenHash });
    if (type !== "") {
      params.set("type", type);
    }
    if (next !== "") {
      params.set("next", next);
    }
    redirect(`/auth/callback?${params.toString()}`);
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let isActiveMember = false;
  if (user) {
    try {
      const balance = await getCreditBalance(createSupabaseAdminClient(), user.id);
      isActiveMember = balance.membershipActive;
    } catch {
      // Keep the public homepage available if membership evaluation fails.
    }
  }

  return <LandingPage isAuthenticated={Boolean(user)} isActiveMember={isActiveMember} supportEmail={getSupportEmail()} />;
}
