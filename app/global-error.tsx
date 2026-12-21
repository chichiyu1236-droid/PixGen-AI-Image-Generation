"use client";

import { useEffect } from "react";

export default function GlobalError({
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
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          backgroundColor: "#f6f3ea",
          color: "#171916",
          fontFamily: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
        }}
      >
        <main
          style={{
            width: "100%",
            maxWidth: "520px",
            borderRadius: "28px",
            border: "1px solid rgba(23, 25, 22, 0.1)",
            backgroundColor: "#fbf9f3",
            padding: "40px 32px",
            textAlign: "center",
            boxShadow: "0 24px 64px rgba(23, 25, 22, 0.06)",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "12px",
              letterSpacing: "0.22em",
              color: "#566c58",
              textTransform: "uppercase",
            }}
          >
            PIXGEN · SYSTEM NOTICE
          </p>
          <h1
            style={{
              margin: "12px 0 0",
              fontSize: "28px",
              fontWeight: 400,
              lineHeight: 1.3,
              fontFamily: '"Noto Serif SC", "Songti SC", "Times New Roman", serif',
            }}
          >
            服务暂时遇到异常
          </h1>
          <p
            style={{
              margin: "14px auto 0",
              maxWidth: "360px",
              fontSize: "14px",
              lineHeight: 1.7,
              color: "#484e45",
            }}
          >
            页面遇到意外中断，请尝试刷新恢复，或返回首页继续浏览。
          </p>
          <div
            style={{
              marginTop: "28px",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: "12px",
            }}
          >
            <button
              type="button"
              onClick={() => reset()}
              style={{
                cursor: "pointer",
                border: "none",
                borderRadius: "999px",
                backgroundColor: "#171916",
                color: "#faf7ef",
                padding: "12px 24px",
                fontSize: "14px",
                fontWeight: 500,
              }}
            >
              刷新重试
            </button>
            <a
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "999px",
                border: "1px solid rgba(23, 25, 22, 0.15)",
                backgroundColor: "#fbf9f3",
                color: "#171916",
                padding: "11px 24px",
                fontSize: "14px",
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              返回首页
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
