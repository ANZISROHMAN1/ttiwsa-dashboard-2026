import { NextResponse } from "next/server";
import { REPORT_EBIS_ASSURANCE_API_URL } from "@/lib/constants";
import { getCachedData, setCachedData } from "@/lib/redisCache";

export const dynamic = "force-dynamic";

const ASSURANCE_TARGETS = {
  qGangguan: 2.4,
  asgarHsi: 91.0,
  asgarDatin: 90.0,
  asgarWifi: 90.5,
  ttr24jRegulerIndibiz: 91.0,
  complianceDatinK2: 95.0,
  complianceDatinK3: 92.0,
} as const;

function isValidNum(v: unknown): v is number {
  return typeof v === "number" && !isNaN(v) && isFinite(v);
}

/**
 * Unshift EBIS Assurance counts (upstream GAS shifts count pairs 1 metric left)
 * and normalize `ach` uniformly as decimal ratio across all 7 metrics.
 */
function normalizeAssuranceData(data: any[]) {
  if (!Array.isArray(data)) return data;

  const normalizeItem = (item: any) => {
    if (!item || typeof item !== "object") return;

    // If complianceDatinK2 is missing or broken, but grandTotal exists (e.g. Karawang)
    if (!item.complianceDatinK2 && item.grandTotal) {
      const gt = item.grandTotal;
      const real =
        typeof gt["100"] === "number"
          ? gt["100"]
          : typeof gt.real === "number"
          ? gt.real
          : 100;
      item.complianceDatinK2 = {
        real,
        ach: real / ASSURANCE_TARGETS.complianceDatinK2,
        h1: typeof gt.h1 === "number" ? gt.h1 : real,
        trend: gt.trend || "🟡",
        comply: gt.comply ?? 0,
        notCmply: gt.notCmply ?? gt.notComply ?? 0,
        grandTotal: gt.grandTotal ?? 0,
      };
    }

    // Ensure complianceDatinK3 exists
    if (!item.complianceDatinK3) {
      item.complianceDatinK3 = {
        real: 100,
        ach: 100 / ASSURANCE_TARGETS.complianceDatinK3,
        h1: 100,
        trend: "🟡",
        comply: 0,
        notCmply: 0,
        grandTotal: 0,
      };
    }

    // Snapshot raw objects BEFORE unshifting so we never lose or double-shift fields
    const rawGeneral = item.general ? { ...item.general } : null;
    const rawQ = item.qGangguan ? { ...item.qGangguan } : null;
    const rawHsi = item.asgarHsi ? { ...item.asgarHsi } : null;
    const rawDatin = item.asgarDatin ? { ...item.asgarDatin } : null;
    const rawWifi = item.asgarWifi ? { ...item.asgarWifi } : null;
    const rawTtr = item.ttr24jRegulerIndibiz ? { ...item.ttr24jRegulerIndibiz } : null;
    const rawK2 = item.complianceDatinK2 ? { ...item.complianceDatinK2 } : null;

    // 1. qGangguan <- general ({ tiketGgn, lisPlgn })
    if (item.qGangguan) {
      delete item.qGangguan.gaul;
      if (rawGeneral && (isValidNum(rawGeneral.tiketGgn) || isValidNum(rawGeneral.lisPlgn))) {
        item.qGangguan.tiketGgn = rawGeneral.tiketGgn ?? 0;
        item.qGangguan.lisPlgn = rawGeneral.lisPlgn ?? 0;
      }
      if (isValidNum(item.qGangguan.real)) {
        item.qGangguan.ach =
          item.qGangguan.real > 0 ? ASSURANCE_TARGETS.qGangguan / item.qGangguan.real : 1;
      }
    }

    // 2. asgarHsi <- rawQ ({ tiketGgn, gaul })
    if (item.asgarHsi) {
      if (rawQ && (isValidNum(rawQ.tiketGgn) || isValidNum(rawQ.gaul))) {
        item.asgarHsi.tiketGgn = rawQ.tiketGgn ?? 0;
        item.asgarHsi.gaul = rawQ.gaul ?? 0;
      }
      if (isValidNum(item.asgarHsi.real)) {
        item.asgarHsi.ach = item.asgarHsi.real / ASSURANCE_TARGETS.asgarHsi;
      }
    }

    // 3. asgarDatin <- rawHsi ({ tiketGgn, gaul })
    if (item.asgarDatin) {
      delete item.asgarDatin.terganggu;
      if (rawHsi && (isValidNum(rawHsi.tiketGgn) || isValidNum(rawHsi.gaul))) {
        item.asgarDatin.tiketGgn = rawHsi.tiketGgn ?? 0;
        item.asgarDatin.gaul = rawHsi.gaul ?? 0;
      }
      if (isValidNum(item.asgarDatin.real)) {
        item.asgarDatin.ach = item.asgarDatin.real / ASSURANCE_TARGETS.asgarDatin;
      }
    }

    // 4. asgarWifi <- rawDatin ({ gaul, terganggu })
    if (item.asgarWifi) {
      delete item.asgarWifi.comply;
      delete item.asgarWifi.notComp;
      if (rawDatin && (isValidNum(rawDatin.gaul) || isValidNum(rawDatin.terganggu))) {
        item.asgarWifi.gaul = rawDatin.gaul ?? 0;
        item.asgarWifi.terganggu = rawDatin.terganggu ?? 0;
      }
      if (isValidNum(item.asgarWifi.real)) {
        item.asgarWifi.ach = item.asgarWifi.real / ASSURANCE_TARGETS.asgarWifi;
      }
    }

    // 5. ttr24jRegulerIndibiz <- rawWifi ({ comply, notComp })
    if (item.ttr24jRegulerIndibiz) {
      delete item.ttr24jRegulerIndibiz.notComply;
      delete item.ttr24jRegulerIndibiz.grandTotal;
      if (rawWifi && (isValidNum(rawWifi.comply) || isValidNum(rawWifi.notComp))) {
        item.ttr24jRegulerIndibiz.comply = rawWifi.comply ?? 0;
        item.ttr24jRegulerIndibiz.notComp = rawWifi.notComp ?? 0;
      }
      if (isValidNum(item.ttr24jRegulerIndibiz.real)) {
        item.ttr24jRegulerIndibiz.ach =
          item.ttr24jRegulerIndibiz.real / ASSURANCE_TARGETS.ttr24jRegulerIndibiz;
      }
    }

    // 6. complianceDatinK2 <- rawTtr ({ comply, notComply, grandTotal })
    if (item.complianceDatinK2) {
      if (rawTtr && (isValidNum(rawTtr.comply) || isValidNum(rawTtr.notComply) || isValidNum(rawTtr.grandTotal))) {
        item.complianceDatinK2.comply = rawTtr.comply ?? 0;
        item.complianceDatinK2.notCmply = rawTtr.notComply ?? rawTtr.notCmply ?? 0;
        item.complianceDatinK2.grandTotal = rawTtr.grandTotal ?? 0;
      }
      if (isValidNum(item.complianceDatinK2.real)) {
        item.complianceDatinK2.ach =
          item.complianceDatinK2.real / ASSURANCE_TARGETS.complianceDatinK2;
      }
    }

    // 7. complianceDatinK3 <- rawK2 ({ comply, notCmply, grandTotal })
    if (item.complianceDatinK3) {
      if (rawK2 && (isValidNum(rawK2.comply) || isValidNum(rawK2.notCmply) || isValidNum(rawK2.grandTotal))) {
        item.complianceDatinK3.comply = rawK2.comply ?? 0;
        item.complianceDatinK3.notCmply = rawK2.notCmply ?? rawK2.notComply ?? 0;
        item.complianceDatinK3.grandTotal = rawK2.grandTotal ?? 0;
      }
      if (isValidNum(item.complianceDatinK3.real)) {
        item.complianceDatinK3.ach =
          item.complianceDatinK3.real / ASSURANCE_TARGETS.complianceDatinK3;
      }
    }
  };

  data.forEach((d: any) => {
    if (!d) return;
    normalizeItem(d.districtSummary);
    d.serviceAreas?.forEach((sa: any) => {
      if (!sa) return;
      normalizeItem(sa.summary);
      sa.stos?.forEach((sto: any) => {
        normalizeItem(sto);
      });
    });
  });

  return data;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const refresh = url.searchParams.get("refresh") === "true";
    const cacheKey = "report_ebis_assurance_data_v3";

    if (!refresh) {
      const cached = await getCachedData(cacheKey);
      if (cached) {
        return NextResponse.json(cached);
      }
    }

    if (!REPORT_EBIS_ASSURANCE_API_URL) {
      return NextResponse.json(
        { error: "API_ASS_EBIS is not configured" },
        { status: 500 }
      );
    }

    const response = await fetch(REPORT_EBIS_ASSURANCE_API_URL, {
      signal: request.signal,
      next: { revalidate: 0 },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Upstream API error: ${response.status}` },
        { status: response.status }
      );
    }

    const json = await response.json();
    const rawData = json.Data || json;
    const data = normalizeAssuranceData(rawData);

    await setCachedData(cacheKey, data, 60);
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return NextResponse.json({ error: "Request aborted" }, { status: 499 });
    }
    console.error("Report EBIS Assurance API Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch assurance data" },
      { status: 500 }
    );
  }
}
