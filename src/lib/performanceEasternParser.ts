import type {
  PerformanceEasternData,
  SegmentSummaryRow,
  IndicatorRow,
  PeriodMetric,
  SummaryVariations,
  WeekOption,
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

interface DbMetric {
  target: number | string | null;
  real: number | string | null;
  ach: number | string | null;
}

function computeSummaryFromIndicators(
  indicators: IndicatorRow[],
  weekKey: "W2" | "W3" | "W4" | "FM",
  prevSummaryList?: SegmentSummaryRow[]
): SummaryVariations {
  const segmentOrder = ["CNOP", "WSA", "Network", "OLO", "Enterprise", "TOTAL"];

  const buildSummary = (rule: "standard" | "naDianggapAch" | "naDiexclude"): SegmentSummaryRow[] => {
    const segmentMap: Record<
      string,
      {
        segmen: string;
        currAch: number;
        currNotAch: number;
        currNa: number;
        currTotal: number;
        bogorAch: number;
        bogorNotAch: number;
        bogorNa: number;
        bogorTotal: number;
        bekasiAch: number;
        bekasiNotAch: number;
        bekasiNa: number;
        bekasiTotal: number;
        karawangAch: number;
        karawangNotAch: number;
        karawangNa: number;
        karawangTotal: number;
      }
    > = {};

    segmentOrder.forEach((seg) => {
      segmentMap[seg.toUpperCase()] = {
        segmen: seg,
        currAch: 0,
        currNotAch: 0,
        currNa: 0,
        currTotal: 0,
        bogorAch: 0,
        bogorNotAch: 0,
        bogorNa: 0,
        bogorTotal: 0,
        bekasiAch: 0,
        bekasiNotAch: 0,
        bekasiNa: 0,
        bekasiTotal: 0,
        karawangAch: 0,
        karawangNotAch: 0,
        karawangNa: 0,
        karawangTotal: 0,
      };
    });

    indicators.forEach((ind) => {
      let seg = ind.segmen.toUpperCase();
      if (seg === "EBIS") seg = "ENTERPRISE";
      const sObj = segmentMap[seg];
      const totObj = segmentMap["TOTAL"];
      if (!sObj) return;

      const weekMetrics = ind.weeks?.[weekKey] || {
        eastern: ind.eastern,
        bogor: ind.bogor,
        bekasi: ind.bekasi,
        karawang: ind.karawang,
      };

      // Eastern evaluation
      const eAch = typeof weekMetrics.eastern.ach === "number" ? weekMetrics.eastern.ach : null;
      if (eAch !== null) {
        if (eAch >= 100) {
          sObj.currAch++;
          totObj.currAch++;
        } else {
          sObj.currNotAch++;
          totObj.currNotAch++;
        }
        sObj.currTotal++;
        totObj.currTotal++;
      } else {
        sObj.currNa++;
        totObj.currNa++;
        if (rule === "naDianggapAch") {
          sObj.currAch++;
          totObj.currAch++;
          sObj.currTotal++;
          totObj.currTotal++;
        }
      }

      // Districts evaluation (Only for 50 KPI Racing indicators or standard evaluated)
      if (ind.kpiRacing) {
        // Bogor
        const bogorAch = typeof weekMetrics.bogor.ach === "number" ? weekMetrics.bogor.ach : null;
        if (bogorAch !== null) {
          if (bogorAch >= 100) {
            sObj.bogorAch++;
            totObj.bogorAch++;
          } else {
            sObj.bogorNotAch++;
            totObj.bogorNotAch++;
          }
          sObj.bogorTotal++;
          totObj.bogorTotal++;
        } else {
          sObj.bogorNa++;
          totObj.bogorNa++;
        }

        // Bekasi
        const bekasiAch = typeof weekMetrics.bekasi.ach === "number" ? weekMetrics.bekasi.ach : null;
        if (bekasiAch !== null) {
          if (bekasiAch >= 100) {
            sObj.bekasiAch++;
            totObj.bekasiAch++;
          } else {
            sObj.bekasiNotAch++;
            totObj.bekasiNotAch++;
          }
          sObj.bekasiTotal++;
          totObj.bekasiTotal++;
        } else {
          sObj.bekasiNa++;
          totObj.bekasiNa++;
        }

        // Karawang
        const karawangAch = typeof weekMetrics.karawang.ach === "number" ? weekMetrics.karawang.ach : null;
        if (karawangAch !== null) {
          if (karawangAch >= 100) {
            sObj.karawangAch++;
            totObj.karawangAch++;
          } else {
            sObj.karawangNotAch++;
            totObj.karawangNotAch++;
          }
          sObj.karawangTotal++;
          totObj.karawangTotal++;
        } else {
          sObj.karawangNa++;
          totObj.karawangNa++;
        }
      }
    });

    const rows: SegmentSummaryRow[] = segmentOrder.map((segName) => {
      const d = segmentMap[segName.toUpperCase()];
      const prevRow = prevSummaryList?.find((p) => p.segmen.toUpperCase() === segName.toUpperCase());

      const currPercent = d.currTotal > 0 ? `${((d.currAch / d.currTotal) * 100).toFixed(2)}%` : "0.00%";
      const bogorPercent = d.bogorTotal > 0 ? `${((d.bogorAch / d.bogorTotal) * 100).toFixed(2)}%` : "0.00%";
      const bekasiPercent = d.bekasiTotal > 0 ? `${((d.bekasiAch / d.bekasiTotal) * 100).toFixed(2)}%` : "0.00%";
      const karawangPercent =
        d.karawangTotal > 0 ? `${((d.karawangAch / d.karawangTotal) * 100).toFixed(2)}%` : "0.00%";

      const prevAch = prevRow?.prevMonth.ach ?? 0;
      const currAch = d.currAch;

      return {
        segmen: segName,
        prevMonth: prevRow?.prevMonth || {
          ach: 0,
          notAch: 0,
          na: 0,
          total: 0,
          percent: "0.00%",
        },
        currentMonth: {
          ach: currAch,
          notAch: d.currNotAch,
          na: d.currNa,
          total: d.currTotal,
          percent: currPercent,
        },
        trend: computeTrend(prevAch, currAch),
        districts: {
          bogor: {
            ach: d.bogorAch,
            notAch: d.bogorNotAch,
            na: d.bogorNa,
            total: d.bogorTotal,
            percent: bogorPercent,
          },
          bekasi: {
            ach: d.bekasiAch,
            notAch: d.bekasiNotAch,
            na: d.bekasiNa,
            total: d.bekasiTotal,
            percent: bekasiPercent,
          },
          karawang: {
            ach: d.karawangAch,
            notAch: d.karawangNotAch,
            na: d.karawangNa,
            total: d.karawangTotal,
            percent: karawangPercent,
          },
        },
      };
    });

    return rows;
  };

  return {
    standard: buildSummary("standard"),
    naDianggapAch: buildSummary("naDianggapAch"),
    naDiexclude: buildSummary("naDiexclude"),
  };
}

interface ParsedWeekSheet {
  summaries: SummaryVariations;
  byName: Map<string, WeekDistrictMetrics>;
  byIndex: WeekDistrictMetrics[];
}

function parseSummaryBlockFromRows(rows: string[][], startRow: number): SegmentSummaryRow[] {
  const segments: SegmentSummaryRow[] = [];
  for (let r = startRow; r <= startRow + 5; r++) {
    const row = rows[r];
    if (!row || !row[22]) continue;

    const segName = cleanString(row[22]);
    if (!segName) continue;

    const prevAch = parseNum(row[23]);
    const currAch = parseNum(row[28]);
    const explicitTrend = cleanString(row[33]);

    const prevMonth: PeriodMetric = {
      ach: prevAch,
      notAch: parseNum(row[24]),
      na: parseNum(row[25]),
      total: parseNum(row[26]),
      percent: cleanString(row[27]),
    };

    const currentMonth: PeriodMetric = {
      ach: currAch,
      notAch: parseNum(row[29]),
      na: parseNum(row[30]),
      total: parseNum(row[31]),
      percent: cleanString(row[32]),
    };

    segments.push({
      segmen: segName,
      prevMonth,
      currentMonth,
      trend: computeTrend(prevAch, currAch, explicitTrend),
      districts: {
        bogor: {
          ach: parseNum(row[36]),
          notAch: parseNum(row[37]),
          na: parseNum(row[38]),
          total: parseNum(row[39]),
          percent: cleanString(row[40]),
        },
        bekasi: {
          ach: parseNum(row[41]),
          notAch: parseNum(row[42]),
          na: parseNum(row[43]),
          total: parseNum(row[44]),
          percent: cleanString(row[45]),
        },
        karawang: {
          ach: parseNum(row[46]),
          notAch: parseNum(row[47]),
          na: parseNum(row[48]),
          total: parseNum(row[49]),
          percent: cleanString(row[50]),
        },
      },
    });
  }
  return segments;
}

function parseSingleWeekSheet(csvText: string): ParsedWeekSheet | null {
  const rows = parseCSV(csvText);
  if (rows.length < 10) return null;

  const summaries: SummaryVariations = {
    standard: parseSummaryBlockFromRows(rows, 5),
    naDianggapAch: parseSummaryBlockFromRows(rows, 16),
    naDiexclude: parseSummaryBlockFromRows(rows, 27),
  };

  const byName = new Map<string, WeekDistrictMetrics>();
  const byIndex: WeekDistrictMetrics[] = [];

  for (let r = 3; r < rows.length; r++) {
    const row = rows[r];
    const rawNo = cleanString(row[0]);
    if (!rawNo) continue;
    const no = parseInt(rawNo);
    if (isNaN(no) || no < 1 || no > 90) continue;

    const indikatorName = cleanString(row[1]);
    if (!indikatorName) continue;

    const metrics: WeekDistrictMetrics = {
      target: parseNum(row[3]),
      eastern: { real: parseNum(row[4]), ach: parseNum(row[5]) },
      bogor: { real: parseNum(row[6]), ach: parseNum(row[7]) },
      bekasi: { real: parseNum(row[8]), ach: parseNum(row[9]) },
      karawang: { real: parseNum(row[10]), ach: parseNum(row[11]) },
    };

    byName.set(indikatorName, metrics);
    byIndex.push(metrics);

    if (byIndex.length >= 90) break;
  }

  return { summaries, byName, byIndex };
}

export function parsePerformanceEasternCSV(
  csvText: string,
  csvDbText?: string,
  weekSheets?: { W3?: string; W2?: string }
): PerformanceEasternData {
  const rows = parseCSV(csvText);

  if (rows.length < 10) {
    throw new Error("Invalid CSV format: too few rows");
  }

  // Header period strings (Row 3, 0-indexed)
  let prevPeriod = cleanString(rows[3]?.[23]) || "REALISASI FM OKTOBER 2026";
  let currentPeriod = cleanString(rows[3]?.[28]) || "REALISASI W4 NOVEMBER 2026";

  // Normalize month name if template cell still has outdated month text (Oktober/September -> November/Oktober)
  if (currentPeriod.toUpperCase().includes("OKTOBER")) {
    currentPeriod = currentPeriod.replace(/OKTOBER/gi, "NOVEMBER").replace(/W2/gi, "W4");
  }
  if (prevPeriod.toUpperCase().includes("SEPTEMBER")) {
    prevPeriod = prevPeriod.replace(/SEPTEMBER/gi, "OKTOBER");
  }

  const standard = parseSummaryBlockFromRows(rows, 5);
  const naDianggapAch = parseSummaryBlockFromRows(rows, 16);
  const naDiexclude = parseSummaryBlockFromRows(rows, 27);

  // Parse dedicated per-week sheets (KPI W3, KPI W2) if available
  const parsedW3 = weekSheets?.W3 ? parseSingleWeekSheet(weekSheets.W3) : null;
  const parsedW2 = weekSheets?.W2 ? parseSingleWeekSheet(weekSheets.W2) : null;

  // Parse DB KPI EASTERN as fallback if dedicated week sheets are unavailable
  const dbMap: Record<string, Record<string, Record<string, DbMetric>>> = {};
  if (csvDbText && (!parsedW3 || !parsedW2)) {
    const dbRows = parseCSV(csvDbText);
    for (let r = 2; r < dbRows.length; r++) {
      const row = dbRows[r];
      if (!row || row.length < 5) continue;
      const indName = cleanString(row[1]);
      const district = cleanString(row[4]).toUpperCase();
      if (!indName || !district) continue;

      if (!dbMap[indName]) dbMap[indName] = {};
      dbMap[indName][district] = {
        W2: { target: parseNum(row[6]), real: parseNum(row[7]), ach: parseNum(row[8]) },
        W3: { target: parseNum(row[9]), real: parseNum(row[10]), ach: parseNum(row[11]) },
        W4: { target: parseNum(row[12]), real: parseNum(row[13]), ach: parseNum(row[14]) },
        FM: { target: parseNum(row[15]), real: parseNum(row[16]), ach: parseNum(row[17]) },
      };
    }
  }

  // Indicators: Exactly 90 KPI indicators (Rows with valid No 1 to 90)
  const indicators: IndicatorRow[] = [];
  for (let r = 3; r < rows.length; r++) {
    const row = rows[r];
    const rawNo = cleanString(row[0]);
    if (!rawNo) continue;
    const no = parseInt(rawNo);
    if (isNaN(no) || no < 1 || no > 90) continue;

    const indikatorName = cleanString(row[1]);
    if (!indikatorName) continue;

    const rowIdx = indicators.length;

    const activeEastern: DistrictMetric = {
      real: parseNum(row[4]),
      ach: parseNum(row[5]),
    };
    const activeBogor: DistrictMetric = {
      real: parseNum(row[6]),
      ach: parseNum(row[7]),
    };
    const activeBekasi: DistrictMetric = {
      real: parseNum(row[8]),
      ach: parseNum(row[9]),
    };
    const activeKarawang: DistrictMetric = {
      real: parseNum(row[10]),
      ach: parseNum(row[11]),
    };
    const target = parseNum(row[3]);

    // Build multi-week dataset for this indicator
    const dbInd = dbMap[indikatorName];
    const buildWeekMetrics = (wk: "W2" | "W3" | "W4"): WeekDistrictMetrics => {
      if (wk === "W4") {
        return {
          target,
          eastern: activeEastern,
          bogor: activeBogor,
          bekasi: activeBekasi,
          karawang: activeKarawang,
        };
      }

      // Prefer exact per-week KPI tab (KPI W3 / KPI W2)
      const parsedSheet = wk === "W3" ? parsedW3 : parsedW2;
      if (parsedSheet) {
        const matched = parsedSheet.byName.get(indikatorName) || parsedSheet.byIndex[rowIdx];
        if (matched) return matched;
      }

      if (!dbInd) {
        return {
          target,
          eastern: activeEastern,
          bogor: activeBogor,
          bekasi: activeBekasi,
          karawang: activeKarawang,
        };
      }

      const bogorData = dbInd["BOGOR"]?.[wk];
      const bekasiData = dbInd["BEKASI"]?.[wk];
      const karawangData = dbInd["KARAWANG"]?.[wk];

      const bogorMetric: DistrictMetric = {
        real: bogorData?.real ?? activeBogor.real,
        ach: bogorData?.ach ?? activeBogor.ach,
      };
      const bekasiMetric: DistrictMetric = {
        real: bekasiData?.real ?? activeBekasi.real,
        ach: bekasiData?.ach ?? activeBekasi.ach,
      };
      const karawangMetric: DistrictMetric = {
        real: karawangData?.real ?? activeKarawang.real,
        ach: karawangData?.ach ?? activeKarawang.ach,
      };

      let easternAch: number | string | null = activeEastern.ach;
      let easternReal: number | string | null = activeEastern.real;

      const validAchs = [bogorMetric.ach, bekasiMetric.ach, karawangMetric.ach].filter(
        (v): v is number => typeof v === "number"
      );
      if (validAchs.length > 0) {
        const avgAch = validAchs.reduce((a, b) => a + b, 0) / validAchs.length;
        easternAch = parseFloat(avgAch.toFixed(2));
      }

      const validReals = [bogorMetric.real, bekasiMetric.real, karawangMetric.real].filter(
        (v): v is number => typeof v === "number"
      );
      if (validReals.length > 0) {
        const avgReal = validReals.reduce((a, b) => a + b, 0) / validReals.length;
        easternReal = parseFloat(avgReal.toFixed(2));
      }

      return {
        target: dbInd["BEKASI"]?.[wk]?.target ?? target,
        eastern: { real: easternReal, ach: easternAch },
        bogor: bogorMetric,
        bekasi: bekasiMetric,
        karawang: karawangMetric,
      };
    };

    const weeks: Record<string, WeekDistrictMetrics> = {
      W4: buildWeekMetrics("W4"),
      W3: buildWeekMetrics("W3"),
      W2: buildWeekMetrics("W2"),
    };

    indicators.push({
      no,
      indikator: indikatorName,
      segmen: cleanString(row[2]),
      target,
      eastern: activeEastern,
      bogor: activeBogor,
      bekasi: activeBekasi,
      karawang: activeKarawang,
      formula: {
        eastern: cleanString(row[12]),
        bogor: cleanString(row[13]),
        bekasi: cleanString(row[14]),
        karawang: cleanString(row[15]),
      },
      kpiRacing: cleanString(row[16]).toUpperCase() === "YES",
      weeks,
    });

    if (indicators.length >= 90) break;
  }

  // Build week summaries directly from each week's KPI sheet when available
  const weekSummaries: Record<string, SummaryVariations> = {
    W4: { standard, naDianggapAch, naDiexclude },
    W3: parsedW3?.summaries || computeSummaryFromIndicators(indicators, "W3", standard),
    W2: parsedW2?.summaries || computeSummaryFromIndicators(indicators, "W2", standard),
  };

  const availableWeeks: WeekOption[] = [
    { key: "W4", label: "REALISASI W4 NOVEMBER 2026" },
    { key: "W3", label: "REALISASI W3 NOVEMBER 2026" },
    { key: "W2", label: "REALISASI W2 NOVEMBER 2026" },
  ];

  return {
    periods: {
      prevPeriod,
      currentPeriod,
    },
    availableWeeks,
    weekSummaries,
    summaries: {
      standard,
      naDianggapAch,
      naDiexclude,
    },
    indicators,
    lastUpdated: new Date().toISOString(),
  };
}
