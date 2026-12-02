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

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("We-STAR App Error:", error);

    if (isStaleChunkError(error) && typeof window !== "undefined") {
      const key = "westar_chunk_reload_at";
      const last = Number(sessionStorage.getItem(key) || "0");
      if (Date.now() - last > 15000) {
        sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    }
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="glass-card max-w-md w-full p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mx-auto text-amber-500">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-foreground">
            Halaman mengalami gangguan sementara
          </h2>
          <p className="text-xs text-foreground-muted leading-relaxed">
            Terjadi kendala koneksi atau pembaruan sistem. Klik tombol di bawah untuk memulihkan tampilan tanpa kehilangan data.
          </p>
          {error?.message && (
            <p className="text-[10px] font-mono text-foreground-muted/70 bg-[var(--surface-hover)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 mt-2 break-words">
              {error.name ? `${error.name}: ` : ""}
              {error.message}
            </p>
          )}
        </div>

        <div className="flex items-center justify-center gap-2.5 pt-2">
          <button
            onClick={() => window.location.reload()}
            className="btn-primary text-xs px-4 py-2"
          >
            Muat Ulang
          </button>
          <button
            onClick={() => reset()}
            className="btn-secondary text-xs px-4 py-2"
          >
            Coba Lagi
          </button>
        </div>
      </div>
    </div>
  );
}
