import { NextResponse } from "next/server";
import {
  LEADERBOARD_WISA_SHEET_URL,
  LEADERBOARD_WISA_RACING_SHEET_URL,
} from "@/lib/constants";
import { getCachedData, setCachedData } from "@/lib/redisCache";
import { parseLeaderboardWisaCSV } from "@/lib/leaderboardWisaParser";
import type { LeaderboardWisaData } from "@/types/leaderboard-wisa";

export const dynamic = "force-dynamic";

// In-memory fallback cache (120s TTL)
let memoryCache: { data: LeaderboardWisaData; timestamp: number } | null = null;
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
    const cacheKey = "leaderboard_wisa_data_v5";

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
      const cached = await getCachedData<LeaderboardWisaData>(cacheKey);
      if (cached) {
        memoryCache = { data: cached, timestamp: Date.now() };
        return NextResponse.json(cached, {
          headers: {
            "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
          },
        });
      }
    }

    if (!LEADERBOARD_WISA_SHEET_URL) {
      return NextResponse.json(
        { error: "LEADERBOARD_WISA_SHEET_URL is not configured" },
        { status: 500 }
      );
    }

    const [nonRacingRes, racingRes] = await Promise.all([
      fetchSheetWithTimeout(LEADERBOARD_WISA_SHEET_URL, request.signal),
      LEADERBOARD_WISA_RACING_SHEET_URL
        ? fetchSheetWithTimeout(LEADERBOARD_WISA_RACING_SHEET_URL, request.signal).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!nonRacingRes.ok) {
      if (memoryCache) {
        console.warn(`Leaderboard WISA sheet returned ${nonRacingRes.status}, serving stale cache`);
        return NextResponse.json(memoryCache.data, {
          headers: {
            "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
            "X-Cache": "STALE",
          },
        });
      }
      return NextResponse.json(
        { error: `Google Sheet fetch failed: ${nonRacingRes.status} ${nonRacingRes.statusText}` },
        { status: nonRacingRes.status }
      );
    }

    const nonRacingCsv = await nonRacingRes.text();
    const racingCsv = racingRes && racingRes.ok ? await racingRes.text() : undefined;
    const data = parseLeaderboardWisaCSV(nonRacingCsv, racingCsv);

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
    console.error("Leaderboard WISA API Error:", error);
    if (memoryCache) {
      console.warn("Serving stale Leaderboard WISA memory cache due to fetch error");
      return NextResponse.json(memoryCache.data, {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
          "X-Cache": "STALE",
        },
      });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch Leaderboard WISA data" },
      { status: 500 }
    );
  }
}

