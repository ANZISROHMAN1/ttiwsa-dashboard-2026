import { NextResponse } from "next/server";
import {
  PERFORMANCE_EASTERN_SHEET_URL,
  PERFORMANCE_EASTERN_W4_SHEET_URL,
  PERFORMANCE_EASTERN_W3_SHEET_URL,
  PERFORMANCE_EASTERN_W2_SHEET_URL,
} from "@/lib/constants";
import { getCachedData, setCachedData } from "@/lib/redisCache";
import { parsePerformanceEasternCSV } from "@/lib/performanceEasternParser";
import type { PerformanceEasternData } from "@/types/performance-eastern";

export const dynamic = "force-dynamic";

// In-memory fallback cache (120s TTL)
let memoryCache: { data: PerformanceEasternData; timestamp: number } | null = null;
const MEMORY_CACHE_TTL = 120 * 1000;

async function fetchSheetWithTimeout(
  url: string,
  externalSignal?: AbortSignal,
  timeoutMs: number = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onAbort, { once: true });
    }
  }
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
      next: { revalidate: 0 },
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onAbort);
    }
  }
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const refresh = url.searchParams.get("refresh") === "true";
    const cacheKey = "performance_eastern_data_v6";

    if (!refresh) {
      // 1. Try In-memory cache first (instant)
      if (memoryCache && Date.now() - memoryCache.timestamp < MEMORY_CACHE_TTL) {
        return NextResponse.json(memoryCache.data, {
          headers: {
            "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
          },
        });
      }

      // 2. Try Redis
      const cached = await getCachedData<PerformanceEasternData>(cacheKey);
      if (cached) {
        memoryCache = { data: cached, timestamp: Date.now() };
        return NextResponse.json(cached, {
          headers: {
            "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
          },
        });
      }
    }

    if (!PERFORMANCE_EASTERN_SHEET_URL) {
      return NextResponse.json(
        { error: "PERFORMANCE_EASTERN_SHEET_URL is not configured" },
        { status: 500 }
      );
    }

    const [kpiMainRes, kpiW4Res, kpiW3Res, kpiW2Res] = await Promise.all([
      fetchSheetWithTimeout(PERFORMANCE_EASTERN_SHEET_URL, request.signal),
      PERFORMANCE_EASTERN_W4_SHEET_URL
        ? fetchSheetWithTimeout(PERFORMANCE_EASTERN_W4_SHEET_URL, request.signal).catch((err) => {
            console.warn("KPI W4 fetch warning:", err);
            return null;
          })
        : Promise.resolve(null),
      PERFORMANCE_EASTERN_W3_SHEET_URL
        ? fetchSheetWithTimeout(PERFORMANCE_EASTERN_W3_SHEET_URL, request.signal).catch((err) => {
            console.warn("KPI W3 fetch warning:", err);
            return null;
          })
        : Promise.resolve(null),
      PERFORMANCE_EASTERN_W2_SHEET_URL
        ? fetchSheetWithTimeout(PERFORMANCE_EASTERN_W2_SHEET_URL, request.signal).catch((err) => {
            console.warn("KPI W2 fetch warning:", err);
            return null;
          })
        : Promise.resolve(null),
    ]);

    if (!kpiMainRes.ok) {
      if (memoryCache) {
        console.warn(`Performance Eastern sheet returned ${kpiMainRes.status}, serving stale cache`);
        return NextResponse.json(memoryCache.data, {
          headers: {
            "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
            "X-Cache": "STALE",
          },
        });
      }
      return NextResponse.json(
        { error: `Google Sheet fetch failed: ${kpiMainRes.status} ${kpiMainRes.statusText}` },
        { status: kpiMainRes.status }
      );
    }

    const [csvKpiMainText, csvKpiW4Text, csvKpiW3Text, csvKpiW2Text] = await Promise.all([
      kpiMainRes.text(),
      kpiW4Res && kpiW4Res.ok ? kpiW4Res.text() : Promise.resolve(undefined),
      kpiW3Res && kpiW3Res.ok ? kpiW3Res.text() : Promise.resolve(undefined),
      kpiW2Res && kpiW2Res.ok ? kpiW2Res.text() : Promise.resolve(undefined),
    ]);

    const data = parsePerformanceEasternCSV(csvKpiMainText, undefined, {
      W4: csvKpiW4Text,
      W3: csvKpiW3Text,
      W2: csvKpiW2Text,
    });

    // Update caches
    memoryCache = { data, timestamp: Date.now() };
    await setCachedData(cacheKey, data, 120);

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError" && request.signal.aborted) {
      return NextResponse.json({ error: "Request aborted" }, { status: 499 });
    }
    console.error("Performance Eastern API Error:", error);
    if (memoryCache) {
      console.warn("Serving stale Performance Eastern memory cache due to fetch error");
      return NextResponse.json(memoryCache.data, {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
          "X-Cache": "STALE",
        },
      });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch Performance Eastern data" },
      { status: 500 }
    );
  }
}
