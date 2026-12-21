import { NextResponse } from "next/server";
import { EBIS_API_URL } from "@/lib/constants";
import { getCachedData, setCachedData } from "@/lib/redisCache";

export const dynamic = "force-dynamic";

const EBIS_FF_TARGETS = {
  fulfillmentGuarantee: 99.4,
  tti1X24Jam: 93.0,
  ttrFulfillmentGuarantee3Jam: 87.0,
  underspecGuarantee: 99.3,
  psToPiRatio: 93.0,
} as const;

function isValidNum(v: unknown): v is number {
  return typeof v === "number" && !isNaN(v) && isFinite(v);
}

function computeTrendEmoji(real: unknown, h1: unknown, fallback: string = "🟡"): string {
  if (isValidNum(real) && isValidNum(h1)) {
    const diff = parseFloat((real - h1).toFixed(2));
    if (diff > 0) return "🟢";
    if (diff < 0) return "🔴";
    return "🟡";
  }
  return fallback || "🟡";
}

/**
 * Unshift EBIS Fulfillment counts (upstream GAS shifts count pairs 1 metric left)
 * and repair broken SA-level `comply / notCmply` formulas on TTI 1x24 & TTR FFG 3 Jam.
 */
function normalizeEbisFFRecord(rec: any) {
  if (!rec || typeof rec !== "object") return;

  const rawGeneral = rec.general ? { ...rec.general } : null;
  const rawFfg = rec.fulfillmentGuarantee ? { ...rec.fulfillmentGuarantee } : null;
  const rawTti = rec.tti1X24Jam ? { ...rec.tti1X24Jam } : null;
  const rawTtrFfg = rec.ttrFulfillmentGuarantee3Jam ? { ...rec.ttrFulfillmentGuarantee3Jam } : null;
  const rawUnd = rec.underspecGuarantee ? { ...rec.underspecGuarantee } : null;

  // 1. Fulfillment Guarantee: true counts come from `general` ({ avgPs, notComply })
  if (rec.fulfillmentGuarantee) {
    if (rawGeneral && isValidNum(rawGeneral.avgPs) && isValidNum(rawGeneral.notComply)) {
      rec.fulfillmentGuarantee.comply = Math.max(0, rawGeneral.avgPs - rawGeneral.notComply);
      rec.fulfillmentGuarantee.notCmply = rawGeneral.notComply;
      rec.fulfillmentGuarantee.avgPs = rawGeneral.avgPs;
    } else {
      delete rec.fulfillmentGuarantee.comply;
      delete rec.fulfillmentGuarantee.notCmply;
    }
    if (isValidNum(rec.fulfillmentGuarantee.real)) {
      rec.fulfillmentGuarantee.ach = rec.fulfillmentGuarantee.real / EBIS_FF_TARGETS.fulfillmentGuarantee;
    }
  }

  // 2. TTI 1x24 Jam: true counts come from raw `fulfillmentGuarantee` ({ comply, notCmply })
  if (rec.tti1X24Jam) {
    const c = rawFfg?.comply;
    const nc = rawFfg?.notCmply ?? rawFfg?.notComply;
    if (isValidNum(c) && isValidNum(nc)) {
      rec.tti1X24Jam.comply = c;
      rec.tti1X24Jam.notCmply = nc;
      if (c + nc > 0) {
        const expected = (c / (c + nc)) * 100;
        // Fix upstream SA formula bug where GAS computed comply / notCmply * 100 (>100%)
        if (!isValidNum(rec.tti1X24Jam.real) || rec.tti1X24Jam.real > 100 || Math.abs(rec.tti1X24Jam.real - expected) > 0.05) {
          rec.tti1X24Jam.real = expected;
        }
      }
    }
    if (isValidNum(rec.tti1X24Jam.h1) && rec.tti1X24Jam.h1 > 100) {
      // Exact algebraic inverse of (c / nc) * 100 -> (c / (c + nc)) * 100
      rec.tti1X24Jam.h1 = (rec.tti1X24Jam.h1 / (rec.tti1X24Jam.h1 + 100)) * 100;
    }
    if (isValidNum(rec.tti1X24Jam.real)) {
      rec.tti1X24Jam.ach = rec.tti1X24Jam.real / EBIS_FF_TARGETS.tti1X24Jam;
      rec.tti1X24Jam.trend = computeTrendEmoji(rec.tti1X24Jam.real, rec.tti1X24Jam.h1, rec.tti1X24Jam.trend);
    }
  }

  // 3. TTR FFG 3 Jam: true counts come from raw `tti1X24Jam` ({ comply, notCmply })
  if (rec.ttrFulfillmentGuarantee3Jam) {
    delete rec.ttrFulfillmentGuarantee3Jam.undrspc;
    delete rec.ttrFulfillmentGuarantee3Jam.jmlTerukur;
    const c = rawTti?.comply;
    const nc = rawTti?.notCmply ?? rawTti?.notComply;
    if (isValidNum(c) && isValidNum(nc)) {
      rec.ttrFulfillmentGuarantee3Jam.comply = c;
      rec.ttrFulfillmentGuarantee3Jam.notCmply = nc;
      if (c + nc > 0) {
        const expected = (c / (c + nc)) * 100;
        if (
          !isValidNum(rec.ttrFulfillmentGuarantee3Jam.real) ||
          rec.ttrFulfillmentGuarantee3Jam.real > 100 ||
          Math.abs(rec.ttrFulfillmentGuarantee3Jam.real - expected) > 0.05
        ) {
          rec.ttrFulfillmentGuarantee3Jam.real = expected;
        }
      }
    }
    if (isValidNum(rec.ttrFulfillmentGuarantee3Jam.h1) && rec.ttrFulfillmentGuarantee3Jam.h1 > 100) {
      rec.ttrFulfillmentGuarantee3Jam.h1 =
        (rec.ttrFulfillmentGuarantee3Jam.h1 / (rec.ttrFulfillmentGuarantee3Jam.h1 + 100)) * 100;
    }
    if (isValidNum(rec.ttrFulfillmentGuarantee3Jam.real)) {
      rec.ttrFulfillmentGuarantee3Jam.ach =
        rec.ttrFulfillmentGuarantee3Jam.real / EBIS_FF_TARGETS.ttrFulfillmentGuarantee3Jam;
      rec.ttrFulfillmentGuarantee3Jam.trend = computeTrendEmoji(
        rec.ttrFulfillmentGuarantee3Jam.real,
        rec.ttrFulfillmentGuarantee3Jam.h1,
        rec.ttrFulfillmentGuarantee3Jam.trend
      );
    }
  }

  // 4. Underspec Guarantee: true counts come from raw `ttrFulfillmentGuarantee3Jam` ({ jmlTerukur, undrspc })
  if (rec.underspecGuarantee) {
    delete rec.underspecGuarantee.jmlPs;
    delete rec.underspecGuarantee.jmlPi;
    if (rawTtrFfg && (isValidNum(rawTtrFfg.jmlTerukur) || isValidNum(rawTtrFfg.undrspc))) {
      rec.underspecGuarantee.jmlTerukur = rawTtrFfg.jmlTerukur ?? 0;
      rec.underspecGuarantee.undrspc = rawTtrFfg.undrspc ?? 0;
    }
    if (isValidNum(rec.underspecGuarantee.real)) {
      rec.underspecGuarantee.ach = rec.underspecGuarantee.real / EBIS_FF_TARGETS.underspecGuarantee;
    }
  }

  // 5. PS to PI Ratio: true counts come from raw `underspecGuarantee` ({ jmlPs, jmlPi })
  if (rec.psToPiRatio) {
    if (rawUnd && (isValidNum(rawUnd.jmlPs) || isValidNum(rawUnd.jmlPi))) {
      rec.psToPiRatio.jmlPs = rawUnd.jmlPs ?? 0;
      rec.psToPiRatio.jmlPi = rawUnd.jmlPi ?? 0;
    }
    if (isValidNum(rec.psToPiRatio.real)) {
      rec.psToPiRatio.ach = rec.psToPiRatio.real / EBIS_FF_TARGETS.psToPiRatio;
    }
  }
}

function normalizeEbisFFData(data: any) {
  if (!Array.isArray(data)) return data;
  data.forEach((district: any) => {
    if (!district) return;
    normalizeEbisFFRecord(district.districtSummary);
    district.serviceAreas?.forEach((sa: any) => {
      if (!sa) return;
      normalizeEbisFFRecord(sa.summary);
      sa.stos?.forEach((sto: any) => normalizeEbisFFRecord(sto));
    });
  });
  return data;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const refresh = url.searchParams.get("refresh") === "true";
    const cacheKey = "report_ebis_data_v2";

    if (!refresh) {
      const cached = await getCachedData(cacheKey);
      if (cached) {
        return NextResponse.json(cached);
      }
    }

    if (!EBIS_API_URL) {
      return NextResponse.json(
        { error: "EBIS_API is not configured" },
        { status: 500 }
      );
    }

    const response = await fetch(EBIS_API_URL, {
      signal: request.signal,
      next: { revalidate: 0 },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Upstream API error: ${response.status}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    const rawData = data.Data || data;
    const finalData = normalizeEbisFFData(rawData);
    await setCachedData(cacheKey, finalData, 60);
    return NextResponse.json(finalData);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return NextResponse.json({ error: "Request aborted" }, { status: 499 });
    }
    console.error("Report EBIS API Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch report data" },
      { status: 500 }
    );
  }
}
