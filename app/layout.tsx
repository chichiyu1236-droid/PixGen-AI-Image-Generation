import type { Metadata } from "next";
import { Noto_Sans_SC, Noto_Serif_SC } from "next/font/google";
import { BASE_OPEN_GRAPH, getSiteOrigin } from "@/lib/seo/site-origin";
import "./globals.css";

const displayFont = Noto_Serif_SC({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-display",
  display: "swap",
});

const bodyFont = Noto_Sans_SC({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteOrigin()),
  title: "PixGen",
  description: "选好方向直接出图，也能和 Agent 边聊边改的 AI 生图工具。",
  openGraph: { ...BASE_OPEN_GRAPH },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className={`${displayFont.variable} ${bodyFont.variable} oil-linen-surface antialiased`}>
        {children}
      </body>
    </html>
  );
}
