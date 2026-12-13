"use client";

import { useState, useMemo, useEffect } from "react";
import { Line } from "react-chartjs-2";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  type ChartOptions,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import {
  TrendingUp,
  Layers,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Calendar,
  Filter,
  RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import type { PerformanceEasternData, SegmentSummaryRow } from "@/types/performance-eastern";

// Register ONLY core elements globally; ChartDataLabels is passed locally per-chart
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

type TrendTab = "district" | "segment" | "indicator";
type TrendGranularity = "weekly" | "monthly";
type DistrictFilterKey = "ALL" | "BOGOR" | "BEKASI" | "KARAWANG";

interface PerformanceEasternTrendCardProps {
  data: PerformanceEasternData;
  selectedPeriod: string;
  selectedDistrict: DistrictFilterKey;
  selectedSegmen: string;
  onDistrictChange?: (district: DistrictFilterKey) => void;
  onSegmenChange?: (segmen: string) => void;
  focusedIndicatorNo?: number | null;
  onClearFocusedIndicator?: () => void;
}

interface TrendPoint {
  periodKey: string;
  shortLabel: string;
  fullLabel: string;
}

const SEGMENT_META: Record<
  string,
  { label: string; color: string; textClass: string }
> = {
  CNOP: { label: "CNOP", color: "#d97706", textClass: "text-amber-600 dark:text-amber-400" },
  WSA: { label: "WSA", color: "#059669", textClass: "text-emerald-600 dark:text-emerald-400" },
  NETWORK: { label: "Network", color: "#0891b2", textClass: "text-cyan-600 dark:text-cyan-400" },
  OLO: { label: "OLO", color: "#2563eb", textClass: "text-blue-600 dark:text-blue-400" },
  ENTERPRISE: { label: "Enterprise", color: "#9333ea", textClass: "text-purple-600 dark:text-purple-400" },
};

function parseNumVal(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return isNaN(val) ? null : val;
  const cleaned = String(val).replace("%", "").replace(",", ".").trim();
  if (!cleaned || cleaned.toLowerCase() === "n/a" || cleaned.toLowerCase() === "no ticket" || cleaned === "-") {
    return null;
  }
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
}

function getDeltaBadge(first: number | null, last: number | null) {
  if (first === null || last === null) return null;
  const diff = parseFloat((last - first).toFixed(2));
  if (diff > 0) {
    return {
      text: `+${diff.toFixed(2)}%`,
      cls: "text-emerald-500 bg-emerald-500/10 border-emerald-500/25",
      icon: "up" as const,
    };
  }
  if (diff < 0) {
    return {
      text: `${diff.toFixed(2)}%`,
      cls: "text-rose-500 bg-rose-500/10 border-rose-500/25",
      icon: "down" as const,
    };
  }
  return {
    text: "0.00%",
    cls: "text-foreground-muted bg-[var(--surface-hover)] border-[var(--border)]",
    icon: "flat" as const,
  };
}

interface SegmentExecutiveCardData {
  key: string;
  label: string;
  color: string;
  textClass: string;
  values: (number | null)[];
  latestAch: number | null;
  latestTotal: number | null;
  latestPercent: number | null;
  prevPercent: number | null;
  latestPointLabel: string;
  prevPointLabel: string | null;
  best: { val: number; point: string } | null;
  worst: { val: number; point: string } | null;
  avg: number | null;
}

function SegmentExecutiveCard({
  card,
  labels,
  theme,
}: {
  card: SegmentExecutiveCardData;
  labels: string[];
  theme: "light" | "dark";
}) {
  const isDark = theme === "dark";
  const diff =
    card.latestPercent !== null && card.prevPercent !== null && card.prevPointLabel
      ? parseFloat((card.latestPercent - card.prevPercent).toFixed(2))
      : null;

  const chartData = useMemo(() => {
    const benchmarkLine = labels.map(() => 80);
    return {
      labels,
      datasets: [
        {
          label: "Acuan 80%",
          data: benchmarkLine,
          borderColor: isDark ? "rgba(148, 163, 184, 0.35)" : "rgba(148, 163, 184, 0.55)",
          borderWidth: 1.25,
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
          tension: 0,
          datalabels: { display: false },
        },
        {
          label: card.label,
          data: card.values,
          borderColor: card.color,
          backgroundColor: card.color,
          borderWidth: 3,
          pointStyle: "rect" as const,
          pointRadius: 5.5,
          pointHoverRadius: 7.5,
          pointBackgroundColor: card.color,
          pointBorderColor: isDark ? "#0f172a" : "#ffffff",
          pointBorderWidth: 1.5,
          tension: 0,
          fill: false,
          spanGaps: true,
        },
      ],
    };
  }, [labels, card.label, card.values, card.color, isDark]);

  const options: ChartOptions<"line"> = useMemo(() => {
    const axisColor = isDark ? "rgba(226, 232, 240, 0.6)" : "#334155";
    const tickColor = isDark ? "rgba(203, 213, 225, 0.85)" : "#475569";

    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false,
      },
      layout: {
        padding: { top: 24, right: 16, left: 4, bottom: 2 },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(15, 23, 42, 0.95)",
          titleColor: "#ffffff",
          bodyColor: "#e2e8f0",
          borderColor: "rgba(255, 255, 255, 0.12)",
          borderWidth: 1,
          padding: 9,
          filter: (item) => item.datasetIndex === 1,
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed.y;
              if (v === null || v === undefined) return ` ${card.label}: -`;
              return ` ${card.label}: ${v.toFixed(2)}%`;
            },
          },
        },
        datalabels: {
          display: (ctx) => {
            if (ctx.datasetIndex !== 1) return false;
            const v = ctx.dataset.data[ctx.dataIndex];
            return v !== null && v !== undefined;
          },
          align: "top",
          offset: 6,
          color: card.color,
          font: { size: 10.5, weight: "bold" },
          formatter: (val: any) => {
            if (val === null || val === undefined || isNaN(Number(val))) return "";
            return `${Number(val).toFixed(2)}%`;
          },
          clamp: true,
        },
      },
      scales: {
        x: {
          offset: true,
          grid: { display: false },
          border: { display: true, color: axisColor, width: 1.5 },
          ticks: {
            color: tickColor,
            font: { size: 11, weight: 600 },
          },
        },
        y: {
          min: 0,
          max: 114,
          grid: { display: false },
          border: { display: true, color: axisColor, width: 1.5 },
          afterBuildTicks: (axis) => {
            axis.ticks = [{ value: 80 }];
          },
          ticks: {
            color: tickColor,
            font: { size: 11, weight: 600 },
            callback: (val) => (Number(val) === 80 ? "80" : ""),
          },
        },
      },
    };
  }, [isDark, card.color, card.label]);

  const compactTag = (lbl: string) => lbl.replace(/\s+\d{2}$/, "").replace(" Nov", "").replace(" Des", "");

  return (
    <div
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm overflow-hidden flex flex-col justify-between transition-all hover:shadow-md"
      style={{ borderTopWidth: "4px", borderTopColor: card.color }}
    >
      {/* Top Executive Header */}
      <div className="p-4 pb-3 grid grid-cols-12 gap-2 items-start">
        {/* Left: Segment Name, KPI Count & Big Latest % */}
        <div className="col-span-5 space-y-1">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <h4 className={cn("text-sm font-black tracking-tight uppercase", card.textClass)}>
              {card.label}
            </h4>
            <span className="text-[11px] font-medium text-foreground-muted tabular-nums">
              {card.latestTotal ?? 0} KPI
            </span>
          </div>
          <div
            className="text-2xl sm:text-[26px] font-black leading-none tracking-tight tabular-nums"
            style={{ color: card.color }}
          >
            {card.latestPercent !== null ? `${card.latestPercent.toFixed(2)}%` : "-"}
          </div>
        </div>

        {/* Center: Ratio + Delta vs Previous Period */}
        <div className="col-span-3 flex flex-col items-start justify-center pt-3 space-y-0.5">
          <div className="text-[11px] font-semibold text-foreground-muted tabular-nums whitespace-nowrap">
            ({card.latestAch ?? 0}/{card.latestTotal ?? 0}) {card.latestPointLabel}
          </div>
          {diff !== null && card.prevPointLabel && (
            <div
              className={cn(
                "text-[11px] font-bold tabular-nums flex items-center gap-0.5 whitespace-nowrap",
                diff > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : diff < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-foreground-muted"
              )}
            >
              <span>{diff > 0 ? "▲" : diff < 0 ? "▼" : "—"}</span>
              <span>
                {Math.abs(diff).toFixed(2)} vs {compactTag(card.prevPointLabel)}
              </span>
            </div>
          )}
        </div>

        {/* Right: Terbaik / Terendah / Rata-rata */}
        <div className="col-span-4 text-right text-[10.5px] leading-relaxed space-y-0.5">
          <div className="text-foreground-muted">
            Terbaik:{" "}
            <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {card.best ? `${card.best.val.toFixed(2)}%` : "-"}
            </span>
            {card.best && (
              <span className="text-[9.5px] text-foreground-muted/80 ml-0.5">
                ({compactTag(card.best.point)})
              </span>
            )}
          </div>
          <div className="text-foreground-muted">
            Terendah:{" "}
            <span className="font-bold text-rose-600 dark:text-rose-400 tabular-nums">
              {card.worst ? `${card.worst.val.toFixed(2)}%` : "-"}
            </span>
            {card.worst && (
              <span className="text-[9.5px] text-foreground-muted/80 ml-0.5">
                ({compactTag(card.worst.point)})
              </span>
            )}
          </div>
          <div className="text-foreground-muted">
            Rata-rata:{" "}
            <span className="font-extrabold text-foreground tabular-nums">
              {card.avg !== null ? `${card.avg.toFixed(2)}%` : "-"}
            </span>
          </div>
        </div>
      </div>

      {/* Inner Framed Chart Box */}
      <div className="px-3.5 pb-3.5">
        <div className="rounded-xl border border-[var(--border)]/80 bg-[var(--background)]/50 px-2 pt-1 pb-2 h-[175px] relative">
          <Line data={chartData} options={options} plugins={[ChartDataLabels]} />
        </div>
      </div>
    </div>
  );
}

export function PerformanceEasternTrendCard({
  data,
  selectedPeriod,
  selectedDistrict,
  selectedSegmen,
  onDistrictChange,
  onSegmenChange,
  focusedIndicatorNo,
  onClearFocusedIndicator,
}: PerformanceEasternTrendCardProps) {
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<TrendTab>("segment");
  const [granularity, setGranularity] = useState<TrendGranularity>("monthly");
  const [selectedIndicatorNo, setSelectedIndicatorNo] = useState<number>(
    data.indicators?.[0]?.no ?? 1
  );
  const [indicatorMetricMode, setIndicatorMetricMode] = useState<"ach" | "real">("ach");

  // Months that actually have weekly trend data (KPI W2 / W3 / W4)
  const weeklyMonths = useMemo(() => {
    const monthSet = new Set(
      (data.availableWeeks || [])
        .filter((w) => Boolean(w.week) && Boolean(w.month))
        .map((w) => w.month as string)
    );
    return (data.availableMonths || []).filter((m) => monthSet.has(m.key));
  }, [data.availableMonths, data.availableWeeks]);

  // Local trend period controls (auto-synced when top PERIODE changes, overridable in-card)
  const latestTrendMonthKey =
    weeklyMonths[weeklyMonths.length - 1]?.key ||
    data.availableMonths?.[data.availableMonths.length - 1]?.key ||
    "Nov 2026";
  const [selectedTrendMonth, setSelectedTrendMonth] = useState<string>(latestTrendMonthKey);
  const [weekCutoff, setWeekCutoff] = useState<string>("ALL");
  const [selectedMonthlyKeys, setSelectedMonthlyKeys] = useState<string[]>([]);

  // Auto-sync month & week cutoff when user changes top PERIODE dropdown
  useEffect(() => {
    const matched = data.availableWeeks?.find((w) => w.key === selectedPeriod);
    if (matched?.week) {
      if (matched.month) {
        setSelectedTrendMonth(matched.month);
      }
      setWeekCutoff(matched.week);
    } else {
      setSelectedTrendMonth(latestTrendMonthKey);
      setWeekCutoff("ALL");
    }
  }, [selectedPeriod, data.availableWeeks, latestTrendMonthKey]);

  // Jump to indicator tab if user clicked a row in the table
  useEffect(() => {
    if (focusedIndicatorNo !== null && focusedIndicatorNo !== undefined) {
      setSelectedIndicatorNo(focusedIndicatorNo);
      setActiveTab("indicator");
      onClearFocusedIndicator?.();
    }
  }, [focusedIndicatorNo, onClearFocusedIndicator]);

  // Active month for Weekly mode (strictly from months that have W2/W3/W4 data)
  const activeMonthKey = useMemo(() => {
    const exists = weeklyMonths.some((m) => m.key === selectedTrendMonth);
    if (exists) return selectedTrendMonth;
    return latestTrendMonthKey;
  }, [weeklyMonths, selectedTrendMonth, latestTrendMonthKey]);

  // All chronological weeks for activeMonthKey (for rendering week filter pills)
  const allMonthWeeks = useMemo(() => {
    const rawWeeks = (data.availableWeeks || []).filter(
      (w) => Boolean(w.week) && (!w.month || w.month === activeMonthKey)
    );
    const weekWeight = (wk: string) => {
      const m = wk.toUpperCase().match(/W(\d+)/);
      return m ? parseInt(m[1], 10) : 99;
    };
    return [...rawWeeks].sort(
      (a, b) => weekWeight(a.week || a.key) - weekWeight(b.week || b.key)
    );
  }, [data.availableWeeks, activeMonthKey]);

  // Chronological trend points: either Weekly (W2 -> W3 -> W4 of active month, sliced by weekCutoff) OR Monthly
  const trendPoints: TrendPoint[] = useMemo(() => {
    if (granularity === "monthly") {
      const months = data.availableMonths || [];
      const filteredMonths =
        selectedMonthlyKeys.length > 0
          ? months.filter((m) => selectedMonthlyKeys.includes(m.key))
          : months;
      const effective = filteredMonths.length > 0 ? filteredMonths : months;
      return effective.map((m) => ({
        periodKey: m.latestPeriodKey,
        shortLabel: m.shortLabel,
        fullLabel: m.label,
      }));
    }

    const weekWeight = (wk: string) => {
      const m = wk.toUpperCase().match(/W(\d+)/);
      return m ? parseInt(m[1], 10) : 99;
    };

    const cutoffWeight = weekCutoff !== "ALL" ? weekWeight(weekCutoff) : 99;
    const filteredWeeks = allMonthWeeks.filter(
      (w) => weekWeight(w.week || w.key) <= cutoffWeight
    );
    const effectiveWeeks = filteredWeeks.length > 0 ? filteredWeeks : allMonthWeeks;
    const monthShort = activeMonthKey.split(" ")[0] || "";

    return effectiveWeeks.map((w) => {
      const wkTag = w.week || w.key;
      return {
        periodKey: w.key,
        shortLabel: monthShort ? `${wkTag} ${monthShort}` : wkTag,
        fullLabel: w.label,
      };
    });
  }, [granularity, data.availableMonths, selectedMonthlyKeys, allMonthWeeks, weekCutoff, activeMonthKey]);

  const toggleMonthlyKey = (monthKey: string) => {
    setSelectedMonthlyKeys((prev) => {
      if (prev.includes(monthKey)) {
        return prev.filter((k) => k !== monthKey);
      }
      return [...prev, monthKey];
    });
  };

  const hasActiveTrendFilter =
    selectedDistrict !== "ALL" ||
    selectedSegmen !== "ALL" ||
    (granularity === "weekly" && weekCutoff !== "ALL") ||
    (granularity === "monthly" && selectedMonthlyKeys.length > 0);

  const handleResetTrendFilters = () => {
    onDistrictChange?.("ALL");
    onSegmenChange?.("ALL");
    setWeekCutoff("ALL");
    setSelectedMonthlyKeys([]);
    setSelectedTrendMonth(latestTrendMonthKey);
  };

  // Indicators filtered by active segment for Tab 3 dropdown
  const segmentFilteredIndicators = useMemo(() => {
    if (selectedSegmen === "ALL") return data.indicators;
    return data.indicators.filter((ind) => {
      const seg = String(ind.segmen || "").toUpperCase();
      if (selectedSegmen === "EBIS") return seg === "ENTERPRISE" || seg === "EBIS";
      return seg === selectedSegmen;
    });
  }, [data.indicators, selectedSegmen]);

  const activeIndicator = useMemo(() => {
    const found = segmentFilteredIndicators.find((i) => i.no === selectedIndicatorNo);
    return found || segmentFilteredIndicators[0] || data.indicators[0];
  }, [segmentFilteredIndicators, selectedIndicatorNo, data.indicators]);

  // Helper to get summary row for a periodKey & segment
  const getSummaryRow = (periodKey: string, segmenKey: string): SegmentSummaryRow | undefined => {
    const list = data.weekSummaries?.[periodKey]?.standard || data.summaries.standard || [];
    if (segmenKey === "ALL") {
      return list.find((s) => s.segmen.toUpperCase().includes("TOTAL")) || list[list.length - 1];
    }
    return list.find((s) => {
      const up = s.segmen.toUpperCase();
      if (segmenKey === "EBIS") return up === "ENTERPRISE" || up === "EBIS";
      return up === segmenKey.toUpperCase();
    });
  };

  // ─── TAB 1 DATA: 5 Individual Executive Segment Cards ───────────────────────
  const segmentCards = useMemo(() => {
    const allSegKeys = ["CNOP", "WSA", "NETWORK", "OLO", "ENTERPRISE"] as const;
    const filteredKeys =
      selectedSegmen === "ALL"
        ? allSegKeys
        : allSegKeys.filter(
            (sk) => sk === selectedSegmen || (selectedSegmen === "EBIS" && sk === "ENTERPRISE")
          );

    const distKey =
      selectedDistrict === "ALL"
        ? null
        : (selectedDistrict.toLowerCase() as "bogor" | "bekasi" | "karawang");

    const latestPt = trendPoints[trendPoints.length - 1];
    const prevPt = trendPoints.length >= 2 ? trendPoints[trendPoints.length - 2] : null;

    return filteredKeys.map((sk): SegmentExecutiveCardData => {
      const meta = SEGMENT_META[sk];
      const values: (number | null)[] = [];
      let latestAch: number | null = null;
      let latestTotal: number | null = null;

      trendPoints.forEach((pt, idx) => {
        const row = getSummaryRow(pt.periodKey, sk);
        const metric = distKey ? row?.districts?.[distKey] : row?.currentMonth;
        const pct = parseNumVal(metric?.percent);
        values.push(pct);

        if (idx === trendPoints.length - 1) {
          latestAch = parseNumVal(metric?.ach);
          latestTotal = parseNumVal(metric?.total);
        }
      });

      const validEntries = values
        .map((v, i) => (v !== null ? { val: v, point: trendPoints[i]?.shortLabel || "" } : null))
        .filter((x): x is { val: number; point: string } => x !== null);

      let best: { val: number; point: string } | null = null;
      let worst: { val: number; point: string } | null = null;
      let avg: number | null = null;

      if (validEntries.length > 0) {
        best = validEntries.reduce((a, b) => (b.val >= a.val ? b : a), validEntries[0]);
        worst = validEntries.reduce((a, b) => (b.val <= a.val ? b : a), validEntries[0]);
        avg = validEntries.reduce((sum, x) => sum + x.val, 0) / validEntries.length;
      }

      return {
        key: sk,
        label: meta.label,
        color: meta.color,
        textClass: meta.textClass,
        values,
        latestAch,
        latestTotal,
        latestPercent: values[values.length - 1] ?? null,
        prevPercent: values.length >= 2 ? values[values.length - 2] ?? null : null,
        latestPointLabel: latestPt?.shortLabel || "-",
        prevPointLabel: prevPt?.shortLabel || null,
        best,
        worst,
        avg,
      };
    });
  }, [trendPoints, selectedDistrict, selectedSegmen, data]);

  // ─── TAB 2 DATA: Eastern & 3 District Trend ─────────────────────────────────
  const districtTrend = useMemo(() => {
    const labels = trendPoints.map((pt) => pt.shortLabel);
    const easternVals: (number | null)[] = [];
    const bogorVals: (number | null)[] = [];
    const bekasiVals: (number | null)[] = [];
    const karawangVals: (number | null)[] = [];

    trendPoints.forEach((pt) => {
      const row = getSummaryRow(pt.periodKey, selectedSegmen);
      easternVals.push(parseNumVal(row?.currentMonth?.percent));
      bogorVals.push(parseNumVal(row?.districts?.bogor?.percent));
      bekasiVals.push(parseNumVal(row?.districts?.bekasi?.percent));
      karawangVals.push(parseNumVal(row?.districts?.karawang?.percent));
    });

    const isFocused = (dist: DistrictFilterKey) =>
      selectedDistrict === "ALL" || selectedDistrict === dist;

    const datasets = [
      {
        label: "EASTERN",
        data: easternVals,
        borderColor: "#3b82f6",
        backgroundColor: "rgba(59, 130, 246, 0.12)",
        borderWidth: 3,
        pointRadius: 5,
        pointHoverRadius: 7,
        pointBackgroundColor: "#3b82f6",
        tension: 0.3,
        fill: true,
        spanGaps: true,
      },
      {
        label: "BOGOR",
        data: bogorVals,
        borderColor: isFocused("BOGOR") ? "#10b981" : "rgba(16, 185, 129, 0.3)",
        backgroundColor: "rgba(16, 185, 129, 0.08)",
        borderWidth: selectedDistrict === "BOGOR" ? 3.5 : 2.2,
        pointRadius: selectedDistrict === "BOGOR" ? 5.5 : 4,
        pointHoverRadius: 6,
        pointBackgroundColor: "#10b981",
        tension: 0.3,
        fill: false,
        spanGaps: true,
      },
      {
        label: "BEKASI",
        data: bekasiVals,
        borderColor: isFocused("BEKASI") ? "#f59e0b" : "rgba(245, 158, 11, 0.3)",
        backgroundColor: "rgba(245, 158, 11, 0.08)",
        borderWidth: selectedDistrict === "BEKASI" ? 3.5 : 2.2,
        pointRadius: selectedDistrict === "BEKASI" ? 5.5 : 4,
        pointHoverRadius: 6,
        pointBackgroundColor: "#f59e0b",
        tension: 0.3,
        fill: false,
        spanGaps: true,
      },
      {
        label: "KARAWANG",
        data: karawangVals,
        borderColor: isFocused("KARAWANG") ? "#a855f7" : "rgba(168, 85, 247, 0.3)",
        backgroundColor: "rgba(168, 85, 247, 0.08)",
        borderWidth: selectedDistrict === "KARAWANG" ? 3.5 : 2.2,
        pointRadius: selectedDistrict === "KARAWANG" ? 5.5 : 4,
        pointHoverRadius: 6,
        pointBackgroundColor: "#a855f7",
        tension: 0.3,
        fill: false,
        spanGaps: true,
      },
    ];

    const summaryCards = [
      { name: "EASTERN", color: "#3b82f6", vals: easternVals },
      { name: "BOGOR", color: "#10b981", vals: bogorVals },
      { name: "BEKASI", color: "#f59e0b", vals: bekasiVals },
      { name: "KARAWANG", color: "#a855f7", vals: karawangVals },
    ];

    return { chartData: { labels, datasets }, summaryCards };
  }, [trendPoints, selectedSegmen, selectedDistrict, data]);

  // ─── TAB 3 DATA: Single Indicator Trend ────────────────────────────────────
  const indicatorTrend = useMemo(() => {
    const labels = trendPoints.map((pt) => pt.shortLabel);
    if (!activeIndicator) {
      return { chartData: { labels, datasets: [] }, summaryCards: [], targetVal: null as number | null };
    }

    const easternVals: (number | null)[] = [];
    const bogorVals: (number | null)[] = [];
    const bekasiVals: (number | null)[] = [];
    const karawangVals: (number | null)[] = [];
    const targetVals: (number | null)[] = [];

    trendPoints.forEach((pt) => {
      const wm = activeIndicator.weeks?.[pt.periodKey];
      const e = wm?.eastern || activeIndicator.eastern;
      const b = wm?.bogor || activeIndicator.bogor;
      const bk = wm?.bekasi || activeIndicator.bekasi;
      const k = wm?.karawang || activeIndicator.karawang;
      const t = wm?.target ?? activeIndicator.target;

      easternVals.push(parseNumVal(indicatorMetricMode === "ach" ? e?.ach : e?.real));
      bogorVals.push(parseNumVal(indicatorMetricMode === "ach" ? b?.ach : b?.real));
      bekasiVals.push(parseNumVal(indicatorMetricMode === "ach" ? bk?.ach : bk?.real));
      karawangVals.push(parseNumVal(indicatorMetricMode === "ach" ? k?.ach : k?.real));
      targetVals.push(indicatorMetricMode === "ach" ? 100 : parseNumVal(t));
    });

    const datasets = [
      {
        label: "EASTERN",
        data: easternVals,
        borderColor: "#3b82f6",
        backgroundColor: "rgba(59, 130, 246, 0.12)",
        borderWidth: 3,
        pointRadius: 5,
        pointHoverRadius: 7,
        pointBackgroundColor: "#3b82f6",
        tension: 0.25,
        fill: true,
        spanGaps: true,
      },
      {
        label: "BOGOR",
        data: bogorVals,
        borderColor: "#10b981",
        backgroundColor: "transparent",
        borderWidth: 2,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: "#10b981",
        tension: 0.25,
        fill: false,
        spanGaps: true,
      },
      {
        label: "BEKASI",
        data: bekasiVals,
        borderColor: "#f59e0b",
        backgroundColor: "transparent",
        borderWidth: 2,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: "#f59e0b",
        tension: 0.25,
        fill: false,
        spanGaps: true,
      },
      {
        label: "KARAWANG",
        data: karawangVals,
        borderColor: "#a855f7",
        backgroundColor: "transparent",
        borderWidth: 2,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: "#a855f7",
        tension: 0.25,
        fill: false,
        spanGaps: true,
      },
      {
        label: indicatorMetricMode === "ach" ? "Target (100%)" : "Target",
        data: targetVals,
        borderColor: theme === "dark" ? "rgba(244, 63, 94, 0.7)" : "rgba(225, 29, 72, 0.65)",
        backgroundColor: "transparent",
        borderWidth: 1.5,
        borderDash: [6, 4],
        pointRadius: 0,
        pointHoverRadius: 0,
        tension: 0,
        fill: false,
        spanGaps: true,
        datalabels: { display: false },
      },
    ];

    const summaryCards = [
      { name: "EASTERN", color: "#3b82f6", vals: easternVals },
      { name: "BOGOR", color: "#10b981", vals: bogorVals },
      { name: "BEKASI", color: "#f59e0b", vals: bekasiVals },
      { name: "KARAWANG", color: "#a855f7", vals: karawangVals },
    ];

    return {
      chartData: { labels, datasets },
      summaryCards,
      targetVal: parseNumVal(activeIndicator.target),
    };
  }, [trendPoints, activeIndicator, indicatorMetricMode, theme]);

  const activeMultiLineData =
    activeTab === "district" ? districtTrend.chartData : indicatorTrend.chartData;

  const activeSummaryCards =
    activeTab === "district" ? districtTrend.summaryCards : indicatorTrend.summaryCards;

  const isPercentUnit = activeTab !== "indicator" || indicatorMetricMode === "ach";

  const multiLineOptions: ChartOptions<"line"> = useMemo(() => {
    const isDark = theme === "dark";
    const textColor = isDark ? "rgba(226, 232, 240, 0.85)" : "#334155";
    const mutedColor = isDark ? "rgba(148, 163, 184, 0.75)" : "#64748b";
    const gridColor = isDark ? "rgba(148, 163, 184, 0.12)" : "rgba(148, 163, 184, 0.22)";

    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false,
      },
      layout: {
        padding: { top: 24, right: 20, left: 8, bottom: 4 },
      },
      plugins: {
        legend: {
          position: "top",
          align: "end",
          labels: {
            color: textColor,
            font: { size: 11, weight: 600 },
            usePointStyle: true,
            pointStyle: "circle",
            boxWidth: 8,
            padding: 14,
          },
        },
        tooltip: {
          backgroundColor: "rgba(15, 23, 42, 0.95)",
          titleColor: "#ffffff",
          bodyColor: "#e2e8f0",
          borderColor: "rgba(255, 255, 255, 0.12)",
          borderWidth: 1,
          padding: 10,
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed.y;
              if (v === null || v === undefined) return ` ${ctx.dataset.label}: -`;
              return ` ${ctx.dataset.label}: ${v.toFixed(2)}${isPercentUnit ? "%" : ""}`;
            },
          },
        },
        datalabels: {
          display: (ctx) => {
            const val = ctx.dataset.data[ctx.dataIndex];
            return val !== null && val !== undefined;
          },
          align: "top",
          offset: 4,
          color: (ctx) => {
            const c = ctx.dataset.borderColor;
            return typeof c === "string" && !c.includes("0.3") && !c.endsWith("40") ? c : mutedColor;
          },
          font: { size: 10, weight: "bold" },
          formatter: (val: any) => {
            if (val === null || val === undefined || isNaN(Number(val))) return "";
            return `${Number(val).toFixed(1)}${isPercentUnit ? "%" : ""}`;
          },
          clamp: true,
        },
      },
      scales: {
        x: {
          offset: true,
          grid: { display: false },
          ticks: {
            color: textColor,
            font: { size: 11, weight: 700 },
          },
        },
        y: {
          beginAtZero: activeTab !== "indicator",
          suggestedMax: isPercentUnit ? 105 : undefined,
          grid: { color: gridColor },
          ticks: {
            color: mutedColor,
            font: { size: 10 },
            callback: (val) => `${val}${isPercentUnit ? "%" : ""}`,
          },
        },
      },
    };
  }, [theme, isPercentUnit, activeTab]);

  if (trendPoints.length === 0) return null;

  const pointLabels = trendPoints.map((pt) => pt.shortLabel);
  const monthCount = data.availableMonths?.length || 1;

  return (
    <div id="performance-eastern-trend" className="glass-card p-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-accent-blue/10 text-accent-blue border border-accent-blue/25 uppercase">
              {granularity === "weekly" ? "Weekly Trend Analysis" : "Monthly Trend Analysis"}
            </span>
            <span className="text-xs text-foreground-muted font-medium">
              {pointLabels.join(" → ")}
            </span>
          </div>
          <h3 className="text-base font-bold text-foreground mt-1 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-accent-blue" />
            {granularity === "weekly"
              ? `Grafik Trend Mingguan (${activeMonthKey})`
              : "Grafik Trend Bulanan"}
          </h3>
          <p className="text-xs text-foreground-muted mt-0.5">
            {activeTab === "segment" &&
              `Tren pencapaian per segmen (${selectedDistrict === "ALL" ? "POV Regional Eastern" : `POV District ${selectedDistrict}`}) dengan garis acuan 80%.`}
            {activeTab === "district" &&
              `Perbandingan tren Eastern & 3 District (${selectedSegmen === "ALL" ? "Semua Segmen" : `Segmen ${selectedSegmen}`}).`}
            {activeTab === "indicator" &&
              `Tren indikator #${activeIndicator?.no ?? "-"} — ${activeIndicator?.indikator ?? "-"}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start xl:self-auto">
          {/* Monthly (Default) vs Weekly Switch */}
          <div className="inline-flex items-center p-1 bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl">
            <button
              onClick={() => setGranularity("monthly")}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer",
                granularity === "monthly"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-foreground-muted hover:text-foreground"
              )}
            >
              <Calendar className="w-3.5 h-3.5" />
              Bulanan ({monthCount})
            </button>
            <button
              onClick={() => setGranularity("weekly")}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer",
                granularity === "weekly"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-foreground-muted hover:text-foreground"
              )}
            >
              <Calendar className="w-3.5 h-3.5" />
              Mingguan
            </button>
          </div>

          {/* 3 Mode Tabs */}
          <div className="inline-flex items-center p-1 bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl flex-wrap gap-1">
            <button
              onClick={() => setActiveTab("segment")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                activeTab === "segment"
                  ? "bg-accent-blue text-white shadow-sm"
                  : "text-foreground-muted hover:text-foreground"
              )}
            >
              <Layers className="w-3.5 h-3.5" />
              Per Segmen
            </button>
            <button
              onClick={() => setActiveTab("district")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                activeTab === "district"
                  ? "bg-accent-blue text-white shadow-sm"
                  : "text-foreground-muted hover:text-foreground"
              )}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              Eastern & 3 District
            </button>
            <button
              onClick={() => setActiveTab("indicator")}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                activeTab === "indicator"
                  ? "bg-accent-blue text-white shadow-sm"
                  : "text-foreground-muted hover:text-foreground"
              )}
            >
              <Activity className="w-3.5 h-3.5" />
              Per Indikator (90 KPI)
            </button>
          </div>
        </div>
      </div>

      {/* ─── Built-in Interactive Filter Bar (Synced with Page Filters) ─── */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-hover)]/45 px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-foreground-muted">
          <Filter className="w-3.5 h-3.5 text-accent-blue" />
          <span>Filter Trend:</span>
        </div>

        {/* District Quick Filter */}
        {onDistrictChange && (
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-semibold text-foreground-muted mr-0.5">District:</span>
            {(
              [
                { key: "ALL", label: "Eastern" },
                { key: "BOGOR", label: "Bogor" },
                { key: "BEKASI", label: "Bekasi" },
                { key: "KARAWANG", label: "Karawang" },
              ] as const
            ).map((d) => (
              <button
                key={d.key}
                onClick={() => onDistrictChange(d.key)}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                  selectedDistrict === d.key
                    ? "bg-accent-blue text-white shadow-xs"
                    : "bg-[var(--surface)] text-foreground-muted hover:text-foreground border border-[var(--border)]"
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}

        {/* Segmen Quick Filter */}
        {onSegmenChange && (
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-semibold text-foreground-muted mr-0.5">Segmen:</span>
            {(
              [
                { key: "ALL", label: "Semua" },
                { key: "CNOP", label: "CNOP" },
                { key: "WSA", label: "WSA" },
                { key: "NETWORK", label: "Network" },
                { key: "OLO", label: "OLO" },
                { key: "EBIS", label: "Enterprise" },
              ] as const
            ).map((s) => (
              <button
                key={s.key}
                onClick={() => onSegmenChange(s.key)}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                  selectedSegmen === s.key
                    ? "bg-accent-blue text-white shadow-xs"
                    : "bg-[var(--surface)] text-foreground-muted hover:text-foreground border border-[var(--border)]"
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        {/* Period / Month / Week Filter */}
        {granularity === "weekly" ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            {weeklyMonths.length > 1 && (
              <select
                value={activeMonthKey}
                onChange={(e) => {
                  setSelectedTrendMonth(e.target.value);
                  setWeekCutoff("ALL");
                }}
                className="px-2 py-1 rounded-lg text-[11px] font-bold bg-[var(--surface)] text-foreground border border-[var(--border)] focus:outline-none focus:border-accent-blue cursor-pointer"
              >
                {weeklyMonths.map((m) => (
                  <option key={m.key} value={m.key} className="bg-[var(--surface)] text-foreground">
                    {m.label}
                  </option>
                ))}
              </select>
            )}
            <span className="text-[10px] font-semibold text-foreground-muted">Minggu:</span>
            <button
              onClick={() => setWeekCutoff("ALL")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                weekCutoff === "ALL"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-[var(--surface)] text-foreground-muted hover:text-foreground border border-[var(--border)]"
              )}
            >
              Semua
            </button>
            {allMonthWeeks.map((w) => {
              const wk = w.week || w.key;
              return (
                <button
                  key={w.key}
                  onClick={() => setWeekCutoff(wk)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                    weekCutoff === wk
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "bg-[var(--surface)] text-foreground-muted hover:text-foreground border border-[var(--border)]"
                  )}
                >
                  s.d. {wk}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-semibold text-foreground-muted mr-0.5">Bulan:</span>
            <button
              onClick={() => setSelectedMonthlyKeys([])}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                selectedMonthlyKeys.length === 0
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-[var(--surface)] text-foreground-muted hover:text-foreground border border-[var(--border)]"
              )}
            >
              Semua ({monthCount})
            </button>
            {(data.availableMonths || []).map((m) => {
              const active = selectedMonthlyKeys.includes(m.key);
              return (
                <button
                  key={m.key}
                  onClick={() => toggleMonthlyKey(m.key)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer",
                    active
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "bg-[var(--surface)] text-foreground-muted hover:text-foreground border border-[var(--border)]"
                  )}
                >
                  {m.shortLabel}
                </button>
              );
            })}
          </div>
        )}

        {/* One-Click Reset */}
        {hasActiveTrendFilter && (
          <button
            onClick={handleResetTrendFilters}
            className="ml-auto px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-500 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-all flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        )}
      </div>

      {/* Info Banner if Monthly Mode only has 1 month so far */}
      {granularity === "monthly" && monthCount < 2 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <Calendar className="w-4 h-4 shrink-0" />
          <span>
            Saat ini baru terdeteksi <strong>1 bulan ({pointLabels[0]})</strong> dari kolom <code>BULAN</code>. Tambahkan baris bulan baru (misal <code>Okt 2026</code> / <code>Des 2026</code>) di sheet <strong>KPI W4 / W3 / W2</strong> maka garis tren bulanan akan otomatis muncul.
          </span>
        </div>
      )}

      {/* ─── TAB 1: EXECUTIVE SMALL MULTIPLES PER SEGMENT ─── */}
      {activeTab === "segment" ? (
        <div
          className={cn(
            "grid gap-4",
            segmentCards.length === 1
              ? "grid-cols-1 max-w-2xl"
              : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
          )}
        >
          {segmentCards.map((card) => (
            <SegmentExecutiveCard
              key={card.key}
              card={card}
              labels={pointLabels}
              theme={theme}
            />
          ))}
        </div>
      ) : (
        /* ─── TAB 2 & TAB 3: MULTI-LINE COMPARISON VIEW ─── */
        <>
          {/* Indicator Selector Bar (only on Tab 3) */}
          {activeTab === "indicator" && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <select
                value={activeIndicator?.no ?? 1}
                onChange={(e) => setSelectedIndicatorNo(Number(e.target.value))}
                className="flex-1 px-3 py-2 bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl text-xs font-semibold text-foreground focus:outline-none focus:border-accent-blue transition-colors"
              >
                {segmentFilteredIndicators.map((ind) => (
                  <option key={ind.no} value={ind.no} className="bg-[var(--surface)] text-foreground">
                    #{ind.no} [{ind.segmen}] {ind.indikator}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center p-1 bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl shrink-0">
                <button
                  onClick={() => setIndicatorMetricMode("ach")}
                  className={cn(
                    "px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer",
                    indicatorMetricMode === "ach"
                      ? "bg-accent-blue text-white shadow-sm"
                      : "text-foreground-muted hover:text-foreground"
                  )}
                >
                  Ach (%)
                </button>
                <button
                  onClick={() => setIndicatorMetricMode("real")}
                  className={cn(
                    "px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer",
                    indicatorMetricMode === "real"
                      ? "bg-accent-blue text-white shadow-sm"
                      : "text-foreground-muted hover:text-foreground"
                  )}
                >
                  Realisasi{" "}
                  {indicatorTrend.targetVal !== null
                    ? `(T: ${indicatorTrend.targetVal.toFixed(2)})`
                    : ""}
                </button>
              </div>
            </div>
          )}

          {/* Delta Summary Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {activeSummaryCards.map((card) => {
              const firstVal = card.vals[0] ?? null;
              const lastVal = card.vals[card.vals.length - 1] ?? null;
              const delta = trendPoints.length >= 2 ? getDeltaBadge(firstVal, lastVal) : null;

              return (
                <div
                  key={card.name}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-hover)]/60 px-3 py-2.5 flex flex-col justify-between gap-1"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-foreground-muted flex items-center gap-1.5 truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: card.color }}
                      />
                      {card.name}
                    </span>
                    {delta && (
                      <span
                        className={cn(
                          "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold border tabular-nums",
                          delta.cls
                        )}
                      >
                        {delta.icon === "up" && <ArrowUpRight className="w-2.5 h-2.5" />}
                        {delta.icon === "down" && <ArrowDownRight className="w-2.5 h-2.5" />}
                        {delta.icon === "flat" && <Minus className="w-2.5 h-2.5" />}
                        {isPercentUnit ? delta.text : delta.text.replace("%", "")}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-sm font-black text-foreground tabular-nums">
                      {lastVal !== null
                        ? `${lastVal.toFixed(2)}${isPercentUnit ? "%" : ""}`
                        : "-"}
                    </span>
                    <span className="text-[10px] text-foreground-muted tabular-nums">
                      {trendPoints[0]?.shortLabel}:{" "}
                      {firstVal !== null
                        ? `${firstVal.toFixed(1)}${isPercentUnit ? "%" : ""}`
                        : "-"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Line Chart Canvas */}
          <div className="h-[290px] w-full relative">
            <Line
              data={activeMultiLineData}
              options={multiLineOptions}
              plugins={[ChartDataLabels]}
            />
          </div>
        </>
      )}
    </div>
  );
}
