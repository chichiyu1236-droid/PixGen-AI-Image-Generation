import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/app-shell";
import { buildSupportMailto } from "@/lib/billing/support";
import { SITE_COPYRIGHT } from "@/lib/legal/meta";

export function PublicFooter({ supportEmail, children }: { supportEmail: string; children?: ReactNode }) {
  const supportMailto = buildSupportMailto(supportEmail);

  return (
    <footer className="border-t border-[#171916]/10 bg-[#f2eee2] px-6 py-9 text-xs text-[#6d7368] lg:px-10">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <BrandMark compact />
          <span>{SITE_COPYRIGHT}</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
          {children}
          <Link className="transition hover:text-[#171916]" href="/terms">服务条款</Link>
          <Link className="transition hover:text-[#171916]" href="/privacy">隐私政策</Link>
          {supportMailto ? (
            <a className="min-w-0 [overflow-wrap:anywhere] transition hover:text-[#171916]" href={supportMailto}>
              联系支持（{supportEmail}）
            </a>
          ) : (
            <Link className="transition hover:text-[#171916]" href="/terms#contact">联系支持</Link>
          )}
        </div>
      </div>
    </footer>
  );
}
