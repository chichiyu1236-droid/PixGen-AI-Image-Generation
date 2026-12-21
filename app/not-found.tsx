import { ArrowLeft, Compass } from "lucide-react";
import Link from "next/link";
import { BrandMark } from "@/components/app-shell";
import { PublicFooter } from "@/components/public-footer";
import { getSupportEmail } from "@/lib/billing/support";

export default function NotFound() {
  const supportEmail = getSupportEmail();

  return (
    <div className="flex min-h-screen flex-col bg-[#f6f3ea] text-[#171916]">
      <header className="px-4 pt-4 sm:px-6">
        <nav
          aria-label="主导航"
          className="oil-glass-bar mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-full px-4 py-2.5 sm:px-6"
        >
          <BrandMark href="/" compact />
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#171916]/15 bg-[#fbf9f3] px-3.5 py-1.5 text-xs font-medium text-[#484e45] transition hover:border-[#171916]/25 hover:text-[#171916]"
          >
            <ArrowLeft size={13} aria-hidden />
            返回首页
          </Link>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-6 py-16">
        <section className="w-full rounded-[2rem] border border-[#171916]/10 bg-[#fbf9f3]/95 p-8 text-center shadow-[0_24px_64px_rgba(23,25,22,0.06)] sm:p-12">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-[#566c58]/25 bg-[#e7eee5] text-[#384a3a]">
            <Compass size={20} aria-hidden />
          </div>
          <p className="mt-5 font-display text-xs tracking-[0.22em] text-[#566c58] uppercase">404 · NOT FOUND</p>
          <h1 className="mt-2.5 font-display text-3xl font-normal text-[#171916] sm:text-4xl">找不到这个页面</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-[#484e45]">
            你访问的地址可能已移动、下线，或输入有误。
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-full bg-[#171916] px-6 py-3 text-sm font-medium text-[#faf7ef] shadow-[0_12px_28px_rgba(23,25,22,0.14)] transition hover:bg-[#2a2e28]"
            >
              返回首页
            </Link>
            <Link
              href="/generate"
              className="inline-flex items-center justify-center rounded-full border border-[#171916]/15 bg-[#fbf9f3] px-6 py-3 text-sm font-medium text-[#171916] transition hover:border-[#171916]/30 hover:bg-[#f4f0e5]"
            >
              进入创作工作台
            </Link>
          </div>
        </section>
      </main>

      <PublicFooter supportEmail={supportEmail} />
    </div>
  );
}
