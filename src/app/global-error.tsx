"use client";

import { useEffect } from "react";

function isStaleChunkError(error: Error): boolean {
  const name = (error?.name || "").toLowerCase();
  const msg = (error?.message || "").toLowerCase();
  return (
    name.includes("chunkloaderror") ||
    msg.includes("chunk") ||
    msg.includes("dynamically imported module") ||
    msg.includes("module script failed") ||
    msg.includes("loading css") ||
    msg.includes("failed to load")
  );
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("We-STAR Global Error:", error);

    if (isStaleChunkError(error) && typeof window !== "undefined") {
      const key = "westar_global_chunk_reload_at";
      const last = Number(sessionStorage.getItem(key) || "0");
      if (Date.now() - last > 15000) {
        sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    }
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#0f172a",
          color: "#f8fafc",
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: "24px",
        }}
      >
        <div
          style={{
            maxWidth: "420px",
            width: "100%",
            padding: "32px",
            borderRadius: "16px",
            border: "1px solid rgba(255,255,255,0.1)",
            backgroundColor: "rgba(30,41,59,0.85)",
            textAlign: "center",
          }}
        >
          <h2 style={{ margin: "0 0 8px", fontSize: "18px", fontWeight: 700 }}>
            We-STAR mengalami kendala sementara
          </h2>
          <p
            style={{
              margin: "0 0 14px",
              fontSize: "13px",
              color: "#94a3b8",
              lineHeight: 1.5,
            }}
          >
            Kemungkinan ada pembaruan aplikasi atau gangguan jaringan sesaat. Silakan muat ulang halaman.
          </p>
          {error?.message && (
            <p
              style={{
                margin: "0 0 18px",
                fontSize: "11px",
                fontFamily: "monospace",
                color: "#cbd5e1",
                backgroundColor: "rgba(15,23,42,0.7)",
                padding: "8px 10px",
                borderRadius: "8px",
                wordBreak: "break-word",
              }}
            >
              {error.name ? `${error.name}: ` : ""}
              {error.message}
            </p>
          )}
          <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
            <button
              onClick={() => window.location.reload()}
              style={{
                padding: "9px 16px",
                borderRadius: "10px",
                border: "none",
                backgroundColor: "#2563eb",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Muat Ulang
            </button>
            <button
              onClick={() => reset()}
              style={{
                padding: "9px 16px",
                borderRadius: "10px",
                border: "1px solid rgba(255,255,255,0.2)",
                backgroundColor: "transparent",
                color: "#e2e8f0",
                fontWeight: 600,
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Coba Lagi
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
