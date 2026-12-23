import type { Metadata } from "next";
import { Noto_Sans_SC, Noto_Serif_SC } from "next/font/google";
import { getSiteOrigin } from "@/lib/seo/site-origin";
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

const title = "PixGen";
const description = "选好方向直接出图，也能和 Agent 边聊边改的 AI 生图工具。";

export const metadata: Metadata = {
  metadataBase: new URL(getSiteOrigin()),
  title,
  description,
  openGraph: {
    type: "website",
    locale: "zh_CN",
    siteName: title,
    title,
    description,
    url: "/",
  },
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
