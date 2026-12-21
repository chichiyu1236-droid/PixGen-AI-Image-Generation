"use client";

import { AlertTriangle, RotateCw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { BrandMark } from "@/components/app-shell";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col bg-[#f6f3ea] text-[#171916]">
      <header className="px-4 pt-4 sm:px-6">
        <div className="oil-glass-bar mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-full px-4 py-2.5 sm:px-6">
          <BrandMark href="/" compact />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-6 py-16">
        <section className="w-full rounded-[2rem] border border-[#171916]/10 bg-[#fbf9f3]/95 p-8 text-center shadow-[0_24px_64px_rgba(23,25,22,0.06)] sm:p-12">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-[#b48a52]/30 bg-[#f6ebd9] text-[#7c5922]">
            <AlertTriangle size={20} aria-hidden />
          </div>
          <p className="mt-5 font-display text-xs tracking-[0.22em] text-[#566c58] uppercase">ERROR</p>
          <h1 className="mt-2.5 font-display text-3xl font-normal text-[#171916] sm:text-4xl">页面加载出错了</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-[#484e45]">
            可能是网络波动或服务暂时异常，请重新尝试，或先返回首页继续使用。
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#171916] px-6 py-3 text-sm font-medium text-[#faf7ef] shadow-[0_12px_28px_rgba(23,25,22,0.14)] transition hover:bg-[#2a2e28]"
            >
              <RotateCw size={15} aria-hidden />
              重新尝试
            </button>
            <Link
              href="/"
              className="inline-flex items-center justify-center rounded-full border border-[#171916]/15 bg-[#fbf9f3] px-6 py-3 text-sm font-medium text-[#171916] transition hover:border-[#171916]/30 hover:bg-[#f4f0e5]"
            >
              返回首页
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
