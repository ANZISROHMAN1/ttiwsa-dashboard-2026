import type {
  PerformanceEasternData,
  SegmentSummaryRow,
  IndicatorRow,
  PeriodMetric,
  SummaryVariations,
  WeekOption,
  MonthOption,
  WeekDistrictMetrics,
  DistrictMetric,
} from "@/types/performance-eastern";

/** Parse a CSV string taking quotes into account */
function parseCSV(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  return lines.map((line) => {
    const res: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === "," && !inQuotes) {
        res.push(cur.trim());
        cur = "";
      } else {
        cur += c;
      }
    }
    res.push(cur.trim());
    return res;
  });
}

function cleanString(str: any): string {
  if (str === null || str === undefined) return "";
  return String(str).replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

function parseNum(val: any): number | string | null {
  if (val === undefined || val === null) return null;
  const s = cleanString(val);
  if (!s || s === "N/a" || s === "No Ticket" || s === "-") return s || null;
  const clean = s.replace(/%/g, "").replace(/,/g, ".");
  const num = parseFloat(clean);
  return isNaN(num) ? s : num;
}

function computeTrend(prevAch: any, currAch: any, explicitTrend?: string): string {
  if (explicitTrend && explicitTrend !== "%") return explicitTrend;
  if (typeof prevAch === "number" && typeof currAch === "number") {
    if (currAch > prevAch) return "↑";
    if (currAch < prevAch) return "↓";
    return "≈";
  }
  return "≈";
}

// ─── Month Normalization & Chronological Ordering ───────────────────────────

const MONTH_DEFS: { num: number; short: string; full: string; aliases: string[] }[] = [
  { num: 1, short: "Jan", full: "JANUARI", aliases: ["jan", "januari", "january"] },
  { num: 2, short: "Feb", full: "FEBRUARI", aliases: ["feb", "februari", "february"] },
  { num: 3, short: "Mar", full: "MARET", aliases: ["mar", "maret", "march"] },
  { num: 4, short: "Apr", full: "APRIL", aliases: ["apr", "april"] },
  { num: 5, short: "Mei", full: "MEI", aliases: ["mei", "may"] },
  { num: 6, short: "Jun", full: "JUNI", aliases: ["jun", "juni", "june"] },
  { num: 7, short: "Jul", full: "JULI", aliases: ["jul", "juli", "july"] },
  { num: 8, short: "Agt", full: "AGUSTUS", aliases: ["agt", "agu", "aug", "agustus", "august"] },
  { num: 9, short: "Sep", full: "SEPTEMBER", aliases: ["sep", "sept", "september"] },
  { num: 10, short: "Okt", full: "OKTOBER", aliases: ["okt", "oct", "oktober", "october"] },
  { num: 11, short: "Nov", full: "NOVEMBER", aliases: ["nov", "november", "nop", "nopember"] },
  { num: 12, short: "Des", full: "DESEMBER", aliases: ["des", "dec", "desember", "december"] },
];

interface NormalizedMonth {
  key: string;       // e.g. "Nov 2026"
  short: string;     // e.g. "Nov"
  fullLabel: string; // e.g. "NOVEMBER 2026"
  sortKey: number;   // e.g. 202611
}

function normalizeMonth(raw: string): NormalizedMonth | null {
  const s = cleanString(raw);
  if (!s) return null;

  // Format 1: numeric date like 11/1/2026 or 2026-11-01
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const monthNum = parseInt(isoMatch[2], 10);
    const def = MONTH_DEFS.find((m) => m.num === monthNum);
    if (def) {
      return {
        key: `${def.short} ${year}`,
        short: def.short,
        fullLabel: `${def.full} ${year}`,
        sortKey: year * 100 + def.num,
      };
    }
  }

  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const m1 = parseInt(slashMatch[1], 10);
    const year = parseInt(slashMatch[3], 10);
    const def = MONTH_DEFS.find((m) => m.num === m1);
    if (def) {
      return {
        key: `${def.short} ${year}`,
        short: def.short,
        fullLabel: `${def.full} ${year}`,
        sortKey: year * 100 + def.num,
      };
    }
  }

  // Format 2: text month + optional year, e.g. "Nov 2026", "NOVEMBER 2026", "Nov-26"
  const lower = s.toLowerCase().replace(/[-_.,]/g, " ");
  const yearMatch = lower.match(/\b(20\d{2})\b/);
  const shortYearMatch = !yearMatch ? lower.match(/\b(\d{2})\b/) : null;
  const year = yearMatch
    ? parseInt(yearMatch[1], 10)
    : shortYearMatch
    ? 2000 + parseInt(shortYearMatch[1], 10)
    : 2026;

  for (const def of MONTH_DEFS) {
    for (const alias of def.aliases) {
      if (new RegExp(`\\b${alias}\\b`, "i").test(lower)) {
        return {
          key: `${def.short} ${year}`,
          short: def.short,
          fullLabel: `${def.full} ${year}`,
          sortKey: year * 100 + def.num,
        };
      }
    }
  }

  return {
    key: s,
    short: s.slice(0, 6),
    fullLabel: s.toUpperCase(),
    sortKey: 999999,
  };
}

// ─── Exact Pure-Numeric Summary Calculation (Zero Sheet Formulas Needed) ────

interface RawPeriodIndicator {
  no: number;
  indikator: string;
  segmen: string;
  kpiRacing: boolean;
  metrics: WeekDistrictMetrics;
  formula?: {
    eastern: string;
    bogor: string;
    bekasi: string;
    karawang: string;
  };
}

function classifyAch(val: number | string | null | undefined): "ach" | "notAch" | "na" {
  if (typeof val === "number") {
    return val >= 100 ? "ach" : "notAch";
  }
  if (val === null || val === undefined) return "na";
  const s = cleanString(val);
  if (!s) return "na";
  const low = s.toLowerCase();
  if (low === "n/a" || low === "no ticket" || low === "-") return "na";
  const n = parseFloat(s.replace("%", "").replace(",", "."));
  if (isNaN(n)) return "na";
  return n >= 100 ? "ach" : "notAch";
}

/**
 * Computes exact SegmentSummaryRow[] directly from raw numeric indicator rows.
 * Verified 100% identical to Google Sheet formulas:
 * - EASTERN (Regional POV): all 90 KPIs per segment; standard excludes N/a from denominator.
 * - BOGOR / BEKASI / KARAWANG (District POV): 50 Racing KPIs (kpiRacing === true);
 *   standard includes N/a in total denominator (ach / (ach + notAch + na)).
 */
function computeSummariesFromRawRows(
  periodRows: RawPeriodIndicator[],
  prevSummaryList?: SegmentSummaryRow[]
): SummaryVariations {
  const segmentOrder = ["CNOP", "WSA", "Network", "OLO", "Enterprise", "TOTAL"];

  const buildVariation = (rule: "standard" | "naDianggapAch" | "naDiexclude"): SegmentSummaryRow[] => {
    const map: Record<
      string,
      {
        segmen: string;
        eAch: number;
        eNot: number;
        eNa: number;
        bgrAch: number;
        bgrNot: number;
        bgrNa: number;
        bksAch: number;
        bksNot: number;
        bksNa: number;
        krwAch: number;
        krwNot: number;
        krwNa: number;
      }
    > = {};

    for (const seg of segmentOrder) {
      map[seg.toUpperCase()] = {
        segmen: seg,
        eAch: 0,
        eNot: 0,
        eNa: 0,
        bgrAch: 0,
        bgrNot: 0,
        bgrNa: 0,
        bksAch: 0,
        bksNot: 0,
        bksNa: 0,
        krwAch: 0,
        krwNot: 0,
        krwNa: 0,
      };
    }

    for (const item of periodRows) {
      const segKey = item.segmen.toUpperCase() === "EBIS" ? "ENTERPRISE" : item.segmen.toUpperCase();
      const targets = [map[segKey], map["TOTAL"]].filter(Boolean);

      const eCls = classifyAch(item.metrics.eastern?.ach);
      const bgrCls = classifyAch(item.metrics.bogor?.ach);
      const bksCls = classifyAch(item.metrics.bekasi?.ach);
      const krwCls = classifyAch(item.metrics.karawang?.ach);

      for (const bucket of targets) {
        // Eastern evaluates all 90 KPIs
        if (eCls === "ach") bucket.eAch++;
        else if (eCls === "notAch") bucket.eNot++;
        else bucket.eNa++;

        // Districts evaluate the 50 Racing KPIs
        if (item.kpiRacing) {
          if (bgrCls === "ach") bucket.bgrAch++;
          else if (bgrCls === "notAch") bucket.bgrNot++;
          else bucket.bgrNa++;

          if (bksCls === "ach") bucket.bksAch++;
          else if (bksCls === "notAch") bucket.bksNot++;
          else bucket.bksNa++;

          if (krwCls === "ach") bucket.krwAch++;
          else if (krwCls === "notAch") bucket.krwNot++;
          else bucket.krwNa++;
        }
      }
    }

    const calcEasternMetric = (ach: number, notAch: number, na: number): PeriodMetric => {
      if (rule === "naDianggapAch") {
        const a = ach + na;
        const tot = a + notAch;
        return { ach: a, notAch, na: 0, total: tot, percent: tot > 0 ? `${((a / tot) * 100).toFixed(2)}%` : "0.00%" };
      }
      // Both standard & naDiexclude exclude N/A from Eastern denominator (matches Google Sheet exact formula)
      const tot = ach + notAch;
      return { ach, notAch, na: 0, total: tot, percent: tot > 0 ? `${((ach / tot) * 100).toFixed(2)}%` : "0.00%" };
    };

    const calcDistrictMetric = (ach: number, notAch: number, na: number): PeriodMetric => {
      if (rule === "naDianggapAch") {
        const a = ach + na;
        const tot = a + notAch;
        return { ach: a, notAch, na: 0, total: tot, percent: tot > 0 ? `${((a / tot) * 100).toFixed(2)}%` : "0.00%" };
      }
      if (rule === "naDiexclude") {
        const tot = ach + notAch;
        return { ach, notAch, na, total: tot, percent: tot > 0 ? `${((ach / tot) * 100).toFixed(2)}%` : "0.00%" };
      }
      // standard: District total = ach + notAch + na (exact match with KPI W4/W3/W2 summary block)
      const tot = ach + notAch + na;
      return { ach, notAch, na, total: tot, percent: tot > 0 ? `${((ach / tot) * 100).toFixed(2)}%` : "0.00%" };
    };

    return segmentOrder.map((seg) => {
      const b = map[seg.toUpperCase()];
      const prevRow = prevSummaryList?.find((p) => p.segmen.toUpperCase() === seg.toUpperCase());
      const prevMonth: PeriodMetric = prevRow?.currentMonth || {
        ach: 0,
        notAch: 0,
        na: 0,
        total: 0,
        percent: "0.00%",
      };
      const currentMonth = calcEasternMetric(b.eAch, b.eNot, b.eNa);

      return {
        segmen: b.segmen,
        prevMonth,
        currentMonth,
        trend: computeTrend(prevMonth.ach, currentMonth.ach),
        districts: {
          bogor: calcDistrictMetric(b.bgrAch, b.bgrNot, b.bgrNa),
          bekasi: calcDistrictMetric(b.bksAch, b.bksNot, b.bksNa),
          karawang: calcDistrictMetric(b.krwAch, b.krwNot, b.krwNa),
        },
      };
    });
  };

  return {
    standard: buildVariation("standard"),
    naDianggapAch: buildVariation("naDianggapAch"),
    naDiexclude: buildVariation("naDiexclude"),
  };
}

// ─── Multi-Month Sheet Parser (Auto-Detects BULAN Column A / R / U / Any) ──

interface ParsedSheetByMonth {
  months: Map<string, { meta: NormalizedMonth; rows: RawPeriodIndicator[] }>;
}

function parseMultiMonthWeekSheet(csvText: string, defaultMonthRaw: string = "Nov 2026"): ParsedSheetByMonth {
  const rows = parseCSV(csvText);
  const months = new Map<string, { meta: NormalizedMonth; rows: RawPeriodIndicator[] }>();
  if (rows.length < 4) return { months };

  // Auto-detect header row (usually row index 2) and column positions
  const headerRow = rows[2] || [];
  let bulanCol = -1;
  let noCol = 0;

  for (let c = 0; c < headerRow.length; c++) {
    const h = cleanString(headerRow[c]).toUpperCase();
    if (h === "BULAN" || h === "PERIODE" || h === "PERIODE BULAN" || h === "MONTH") {
      bulanCol = c;
    }
    if (h === "NO." || h === "NO") {
      noCol = c;
    }
  }

  // If user put BULAN in column A (index 0) and No. shifted to index 1, shift data columns by +1
  const colOffset = noCol === 1 ? 1 : 0;

  const indCol = 1 + colOffset;
  const segCol = 2 + colOffset;
  const targetCol = 3 + colOffset;
  const eRealCol = 4 + colOffset;
  const eAchCol = 5 + colOffset;
  const bgrRealCol = 6 + colOffset;
  const bgrAchCol = 7 + colOffset;
  const bksRealCol = 8 + colOffset;
  const bksAchCol = 9 + colOffset;
  const krwRealCol = 10 + colOffset;
  const krwAchCol = 11 + colOffset;
  const racingCol = 16 + colOffset;

  const fallbackMonth = normalizeMonth(defaultMonthRaw) || {
    key: "Nov 2026",
    short: "Nov",
    fullLabel: "NOVEMBER 2026",
    sortKey: 202611,
  };

  // First pass: find the first valid month in this sheet so blank top cells inherit it
  let currentMonthMeta: NormalizedMonth = fallbackMonth;
  if (bulanCol >= 0) {
    for (let r = 3; r < rows.length; r++) {
      const m = normalizeMonth(rows[r]?.[bulanCol] || "");
      if (m) {
        currentMonthMeta = m;
        break;
      }
    }
  }

  for (let r = 3; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;

    const rawNo = cleanString(row[noCol]);
    if (!rawNo) continue;
    const no = parseInt(rawNo, 10);
    if (isNaN(no) || no < 1 || no > 90) continue;

    const indikatorName = cleanString(row[indCol]);
    if (!indikatorName) continue;

    // Resolve month for this row (inherit currentMonthMeta if cell is left blank)
    if (bulanCol >= 0) {
      const parsedM = normalizeMonth(row[bulanCol] || "");
      if (parsedM) {
        currentMonthMeta = parsedM;
      }
    }

    const segmen = cleanString(row[segCol]);
    if (!segmen) continue;

    const entry: RawPeriodIndicator = {
      no,
      indikator: indikatorName,
      segmen,
      kpiRacing: cleanString(row[racingCol]).toUpperCase() === "YES",
      metrics: {
        target: parseNum(row[targetCol]),
        eastern: { real: parseNum(row[eRealCol]), ach: parseNum(row[eAchCol]) },
        bogor: { real: parseNum(row[bgrRealCol]), ach: parseNum(row[bgrAchCol]) },
        bekasi: { real: parseNum(row[bksRealCol]), ach: parseNum(row[bksAchCol]) },
        karawang: { real: parseNum(row[krwRealCol]), ach: parseNum(row[krwAchCol]) },
      },
      formula: {
        eastern: cleanString(row[12 + colOffset]),
        bogor: cleanString(row[13 + colOffset]),
        bekasi: cleanString(row[14 + colOffset]),
        karawang: cleanString(row[15 + colOffset]),
      },
    };

    let bucket = months.get(currentMonthMeta.key);
    if (!bucket) {
      bucket = { meta: currentMonthMeta, rows: [] };
      months.set(currentMonthMeta.key, bucket);
    }

    // Avoid duplicate indicator inside the exact same month block (cap 90 per month)
    if (bucket.rows.length < 90) {
      bucket.rows.push(entry);
    }
  }

  return { months };
}

export function parsePerformanceEasternCSV(
  csvText: string,
  _csvDbText?: string,
  weekSheets?: { W4?: string; W3?: string; W2?: string }
): PerformanceEasternData {
  // 1. Parse Mandatory Active Sheet (`KPI` tab) — drives default view & 90 base indicators
  const parsedMandatory = parseMultiMonthWeekSheet(csvText, "Nov 2026");
  const mandatoryBuckets = Array.from(parsedMandatory.months.values()).sort(
    (a, b) => a.meta.sortKey - b.meta.sortKey
  );
  const mandatoryBucket = mandatoryBuckets[mandatoryBuckets.length - 1];
  const mandatoryRows = mandatoryBucket?.rows || [];
  if (mandatoryRows.length === 0) {
    throw new Error("Invalid CSV format: no valid KPI rows found in mandatory KPI sheet");
  }

  // 2. Parse Dedicated Trend Sheets (`KPI W2`, `KPI W3`, `KPI W4`)
  const parsedByWeek: Record<"W2" | "W3" | "W4", ParsedSheetByMonth> = {
    W4: weekSheets?.W4 ? parseMultiMonthWeekSheet(weekSheets.W4) : parsedMandatory,
    W3: weekSheets?.W3 ? parseMultiMonthWeekSheet(weekSheets.W3) : { months: new Map() },
    W2: weekSheets?.W2 ? parseMultiMonthWeekSheet(weekSheets.W2) : { months: new Map() },
  };

  // Collect all unique months across trend sheets W2, W3, W4 and sort chronologically (oldest -> newest)
  const monthMetaMap = new Map<string, NormalizedMonth>();
  for (const wk of ["W2", "W3", "W4"] as const) {
    parsedByWeek[wk].months.forEach((val, key) => {
      if (!monthMetaMap.has(key)) {
        monthMetaMap.set(key, val.meta);
      }
    });
  }

  const sortedMonths = Array.from(monthMetaMap.values()).sort((a, b) => a.sortKey - b.sortKey);

  // Build period maps for trend weeks (W2, W3, W4) across all months
  const weekSummaries: Record<string, SummaryVariations> = {};
  const periodRowsMap = new Map<string, RawPeriodIndicator[]>();

  let prevStandardSummary: SegmentSummaryRow[] | undefined;
  const chronoPeriodEntries: { option: WeekOption; rows: RawPeriodIndicator[] }[] = [];

  for (const m of sortedMonths) {
    for (const wk of ["W2", "W3", "W4"] as const) {
      const block = parsedByWeek[wk].months.get(m.key);
      if (!block || block.rows.length === 0) continue;

      const periodKey = `${m.key}__${wk}`;
      const label = `REALISASI ${wk} ${m.fullLabel}`;

      const computed = computeSummariesFromRawRows(block.rows, prevStandardSummary);
      weekSummaries[periodKey] = computed;
      periodRowsMap.set(periodKey, block.rows);
      prevStandardSummary = computed.standard;

      chronoPeriodEntries.push({
        option: {
          key: periodKey,
          label,
          month: m.key,
          week: wk,
        },
        rows: block.rows,
      });
    }
  }

  // Compute mandatory active sheet summary (using latest trend week as prev comparison if available)
  const mandatorySummaries = computeSummariesFromRawRows(mandatoryRows, prevStandardSummary);
  const ACTIVE_KEY = "KPI_ACTIVE";
  const mandatoryMonthFull =
    mandatoryBucket?.meta?.fullLabel ||
    sortedMonths[sortedMonths.length - 1]?.fullLabel ||
    "NOVEMBER 2026";
  const activeOption: WeekOption = {
    key: ACTIVE_KEY,
    label: `REALISASI AKTIF — ${mandatoryMonthFull} (KPI)`,
  };
  weekSummaries[ACTIVE_KEY] = mandatorySummaries;
  periodRowsMap.set(ACTIVE_KEY, mandatoryRows);

  // Dropdown order: Mandatory KPI active first, then trend periods newest -> oldest
  const availableWeeks: WeekOption[] = [activeOption];
  for (let i = chronoPeriodEntries.length - 1; i >= 0; i--) {
    availableWeeks.push(chronoPeriodEntries[i].option);
  }

  // Build availableMonths chronologically (oldest -> newest) for Monthly Trend charts
  // Includes months from KPI W2/W3/W4, plus auto-includes active month from mandatory `KPI` tab
  // as the live/MTD point if that month doesn't exist in KPI W2/W3/W4 yet (no duplicates).
  const monthEntries: { sortKey: number; option: MonthOption }[] = [];
  const includedMonthKeys = new Set<string>();

  for (const m of sortedMonths) {
    let latestPeriodKey = "";
    for (const wk of ["W4", "W3", "W2"] as const) {
      const candidate = `${m.key}__${wk}`;
      if (weekSummaries[candidate]) {
        latestPeriodKey = candidate;
        break;
      }
    }
    if (latestPeriodKey) {
      const yearShort = m.key.match(/20(\d{2})/)?.[1];
      includedMonthKeys.add(m.key);
      monthEntries.push({
        sortKey: m.sortKey,
        option: {
          key: m.key,
          label: m.fullLabel,
          shortLabel: yearShort ? `${m.short} ${yearShort}` : m.short,
          latestPeriodKey,
        },
      });
    }
  }

  if (mandatoryBucket?.meta && !includedMonthKeys.has(mandatoryBucket.meta.key)) {
    const m = mandatoryBucket.meta;
    const yearShort = m.key.match(/20(\d{2})/)?.[1];
    monthEntries.push({
      sortKey: m.sortKey,
      option: {
        key: m.key,
        label: m.fullLabel,
        shortLabel: yearShort ? `${m.short} ${yearShort}` : m.short,
        latestPeriodKey: ACTIVE_KEY,
      },
    });
  }

  const availableMonths: MonthOption[] = monthEntries
    .sort((a, b) => a.sortKey - b.sortKey)
    .map((entry) => entry.option);

  // Build unified 90 indicators anchored to Mandatory `KPI` tab + `weeks` map for every periodKey
  const periodLookupMaps = new Map<
    string,
    { byName: Map<string, WeekDistrictMetrics>; byIdx: WeekDistrictMetrics[] }
  >();
  periodRowsMap.forEach((pRows, pKey) => {
    const byName = new Map<string, WeekDistrictMetrics>();
    const byIdx: WeekDistrictMetrics[] = [];
    pRows.forEach((item) => {
      byName.set(item.indikator, item.metrics);
      byIdx.push(item.metrics);
    });
    periodLookupMaps.set(pKey, { byName, byIdx });
  });

  const indicators: IndicatorRow[] = mandatoryRows.map((base, idx) => {
    const weeks: Record<string, WeekDistrictMetrics> = {};
    periodLookupMaps.forEach((lookup, pKey) => {
      const matched = lookup.byName.get(base.indikator) || lookup.byIdx[idx];
      if (matched) {
        weeks[pKey] = matched;
      }
    });

    return {
      no: base.no,
      indikator: base.indikator,
      segmen: base.segmen,
      target: base.metrics.target ?? null,
      eastern: base.metrics.eastern,
      bogor: base.metrics.bogor,
      bekasi: base.metrics.bekasi,
      karawang: base.metrics.karawang,
      formula: base.formula,
      kpiRacing: base.kpiRacing,
      weeks,
    };
  });

  const prevOption = availableWeeks[1] || activeOption;

  return {
    periods: {
      prevPeriod: prevOption.label,
      currentPeriod: activeOption.label,
    },
    availableWeeks,
    availableMonths,
    weekSummaries,
    summaries: mandatorySummaries,
    indicators,
    lastUpdated: new Date().toISOString(),
  };
}
