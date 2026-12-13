import type {
  LeaderboardWisaData,
  DistrictRacingItem,
  DistrictRacingIndicator,
} from "@/types/leaderboard-wisa";

/** Parse a CSV string taking quotes into account */
function parseCSV(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const row: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let j = 0; j < line.length; j++) {
      const char = line[j];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === "," && !inQuotes) {
        row.push(cur.trim());
        cur = "";
      } else {
        cur += char;
      }
    }
    row.push(cur.trim());
    rows.push(row);
  }
  return rows;
}

export const NON_RACING_INDICATOR_PATTERNS = [
  /mttri premium site compliance/i,
  /ttr compliance k2 dan k1 repair datin/i,
  /ticket non-\s*numbering/i,
  /underspec warranty guarantee non hsi/i,
  /compliance order aging/i,
  /fallout order compliance/i,
  /compliance sl wdm/i,
  /who-ttd compliance datin/i,
  /who-ttd compliance in/i,
  /who-ttd compliance sip trunk/i,
  /ttr compliance k1 datin 43 menit/i,
  /ttr indibiz hvc \(4 jam\)/i,
  /mttrq ran to core major/i,
  /mttrq ran to core minor/i,
  /mttrq ran to core critical/i,
];

export function isRacingIndicator(indikatorName: string): boolean {
  return !NON_RACING_INDICATOR_PATTERNS.some((p) => p.test(indikatorName));
}

interface RawDistrictBlock {
  initialIndex: number;
  district: string;
  area: string;
  regional: string;
  indicators: DistrictRacingIndicator[];
}

function parseDistrictRows(csvText: string, markAllRacing?: boolean): {
  map: Map<string, RawDistrictBlock>;
  areas: Set<string>;
  regionals: Set<string>;
} {
  const rows = parseCSV(csvText);
  const map = new Map<string, RawDistrictBlock>();
  const areas = new Set<string>();
  const regionals = new Set<string>();
  if (rows.length < 2) return { map, areas, regionals };

  const dataRows = rows.slice(1);
  let districtCounter = 0;
  let currentArea = "";
  let currentRegional = "";
  let currentDistrict = "";

  dataRows.forEach((r) => {
    const no = parseInt(r[0]) || 0;
    const rawArea = (r[1] || "").trim();
    const rawRegional = (r[2] || "").trim();
    const rawDistrict = (r[3] || "").trim();
    const indikator = (r[4] || "-").trim();
    const target = (r[5] || "-").trim();
    const realisasi = (r[6] || "-").trim();
    const ach = (r[7] || "-").trim();
    const status = (r[8] || "N/A").trim();

    if (no === 1) {
      currentArea = rawArea;
      currentRegional = rawRegional;
      currentDistrict = rawDistrict;
    } else {
      if (rawArea) currentArea = rawArea;
      if (rawRegional) currentRegional = rawRegional;
      if (rawDistrict) currentDistrict = rawDistrict;
    }

    const area = currentArea || rawArea || "-";
    const regional = currentRegional || rawRegional || "-";
    const district = currentDistrict || rawDistrict;

    if (!district || district === "-") return;

    if (area && area !== "-") areas.add(area);
    if (regional && regional !== "-") regionals.add(regional);

    const key = district.toUpperCase();
    if (!map.has(key)) {
      districtCounter++;
      map.set(key, {
        initialIndex: districtCounter,
        district,
        area,
        regional,
        indicators: [],
      });
    }

    map.get(key)!.indicators.push({
      no,
      indikator,
      target,
      realisasi,
      ach,
      status,
      isRacing: markAllRacing !== undefined ? markAllRacing : isRacingIndicator(indikator),
    });
  });

  return { map, areas, regionals };
}

function scoreIndicatorList(list: DistrictRacingIndicator[]) {
  let ach = 0;
  let notAch = 0;
  let na = 0;
  let sumAch = 0;
  let countAch = 0;

  list.forEach((ind) => {
    const sUpper = ind.status.toUpperCase();
    const realUpper = String(ind.realisasi || "").toUpperCase();
    const isNoTicketAssurance =
      (sUpper === "NO TICKET" || realUpper === "NO TICKET") &&
      ind.indikator.toUpperCase().startsWith("ASR-");

    if (sUpper === "ACHIEVED" || sUpper === "ACH" || isNoTicketAssurance) {
      ach++;
      // Extract leading numeric value even when Ach (%) is formatted like "110.000% (No Ticket)"
      const match = String(ind.ach).trim().match(/^([0-9]+(?:[.,][0-9]+)?)/);
      const parsed = match ? parseFloat(match[1].replace(",", ".")) : NaN;
      const num = isNaN(parsed) && isNoTicketAssurance ? 110 : parsed;
      if (!isNaN(num)) {
        sumAch += Math.min(110, num);
        countAch++;
      }
    } else if (sUpper.includes("NOT") || sUpper === "NOT ACHIEVED") {
      notAch++;
    } else {
      na++;
    }
  });

  const evaluated = ach + notAch;
  const percent = evaluated > 0 ? (ach / evaluated) * 100 : 0;
  const achRate = evaluated > 0 ? `${percent.toFixed(2)}%` : "-";
  const avgNum = countAch > 0 ? sumAch / countAch : 0;
  const average = `${avgNum.toFixed(2)}%`;

  return {
    achieved: ach,
    notAchieved: notAch,
    na,
    total: list.length,
    percent: parseFloat(percent.toFixed(2)),
    achRate,
    average,
    avgNum,
  };
}

export function parseLeaderboardWisaCSV(
  csvText: string,
  racingCsvText?: string
): LeaderboardWisaData {
  const nonRacingParsed = parseDistrictRows(csvText);
  const racingParsed = racingCsvText ? parseDistrictRows(racingCsvText, true) : null;
  const hasDedicatedRacing = Boolean(racingParsed && racingParsed.map.size > 0);

  if (nonRacingParsed.map.size === 0 && !hasDedicatedRacing) {
    return { districts: [], areas: [], regionals: [], totalDistricts: 0 };
  }

  const areasSet = new Set<string>([
    ...Array.from(nonRacingParsed.areas),
    ...(racingParsed ? Array.from(racingParsed.areas) : []),
  ]);
  const regionalsSet = new Set<string>([
    ...Array.from(nonRacingParsed.regionals),
    ...(racingParsed ? Array.from(racingParsed.regionals) : []),
  ]);

  // Union of district keys preserving order from dedicated Racing sheet (or Non-Racing sheet)
  const orderedKeys: string[] = [];
  const seenKeys = new Set<string>();
  const primaryOrder = hasDedicatedRacing ? racingParsed!.map : nonRacingParsed.map;
  primaryOrder.forEach((_, k) => {
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      orderedKeys.push(k);
    }
  });
  nonRacingParsed.map.forEach((_, k) => {
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      orderedKeys.push(k);
    }
  });

  const districts: DistrictRacingItem[] = [];

  orderedKeys.forEach((key, orderIdx) => {
    const nrBlock = nonRacingParsed.map.get(key);
    const rBlock = racingParsed?.map.get(key);

    const nrIndicators = nrBlock?.indicators || [];
    const rIndicators =
      hasDedicatedRacing && rBlock && rBlock.indicators.length > 0
        ? rBlock.indicators
        : nrIndicators.filter((ind) => ind.isRacing);

    // Filter out malformed/empty rows (must have at least 30 KPIs in either sheet)
    if (nrIndicators.length < 30 && rIndicators.length < 30) return;

    // Mark exact `isRacing` flag on Non-Racing indicators using dedicated Racing sheet names when available
    const racingNameSet = hasDedicatedRacing
      ? new Set(rIndicators.map((ind) => ind.indikator.toUpperCase()))
      : null;

    const syncedNrIndicators =
      racingNameSet && nrIndicators.length > 0
        ? nrIndicators.map((ind) => ({
            ...ind,
            isRacing: racingNameSet.has(ind.indikator.toUpperCase()),
          }))
        : nrIndicators;

    const racingScore = scoreIndicatorList(rIndicators);
    const nonRacingScore = scoreIndicatorList(
      syncedNrIndicators.length > 0 ? syncedNrIndicators : rIndicators
    );

    const baseMeta = rBlock || nrBlock!;

    districts.push({
      rank: 0,
      initialIndex: baseMeta.initialIndex || orderIdx + 1,
      district: baseMeta.district,
      area: baseMeta.area,
      regional: baseMeta.regional,
      // Dedicated LEADERBOARD RACING metrics (50 KPI Racing)
      achieved: racingScore.achieved,
      notAchieved: racingScore.notAchieved,
      na: racingScore.na,
      total: racingScore.total || 50,
      percent: racingScore.percent,
      achRate: racingScore.achRate,
      average: racingScore.average,
      avgNum: racingScore.avgNum,
      indicators: syncedNrIndicators.length > 0 ? syncedNrIndicators : rIndicators,
      racingIndicators: rIndicators,
      // Dedicated LEADERBOARD NON RACING metrics (All / 66 KPI)
      achieved65: nonRacingScore.achieved,
      notAchieved65: nonRacingScore.notAchieved,
      na65: nonRacingScore.na,
      total65: nonRacingScore.total || 66,
      percent65: nonRacingScore.percent,
      achRate65: nonRacingScore.achRate,
      average65: nonRacingScore.average,
      avgNum65: nonRacingScore.avgNum,
    });
  });

  // Sort:
  // 1. percent descending (Ach Rate)
  // 2. average descending (ties broken by average achievement across achieved KPIs only capped at 110%)
  // 3. achieved descending
  // 4. initialIndex ascending (preserves the exact WISA order from file!)
  districts.sort((a, b) => {
    if (b.percent !== a.percent) return b.percent - a.percent;
    const aAvg = a.avgNum ?? 0;
    const bAvg = b.avgNum ?? 0;
    if (bAvg !== aAvg) return bAvg - aAvg;
    if (b.achieved !== a.achieved) return b.achieved - a.achieved;
    return a.initialIndex - b.initialIndex;
  });

  districts.forEach((d, idx) => {
    d.rank = idx + 1;
  });

  return {
    districts,
    areas: Array.from(areasSet).sort(),
    regionals: Array.from(regionalsSet).sort(),
    totalDistricts: districts.length,
  };
}
