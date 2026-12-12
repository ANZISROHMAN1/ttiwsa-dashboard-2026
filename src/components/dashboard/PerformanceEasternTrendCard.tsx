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
import { TrendingUp, Layers, Activity, ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/ThemeProvider";
import type { PerformanceEasternData, SegmentSummaryRow } from "@/types/performance-eastern";

// Register ONLY core elements globally; ChartDataLabels is passed locally per-chart
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

type TrendTab = "district" | "segment" | "indicator";
type DistrictFilterKey = "ALL" | "BOGOR" | "BEKASI" | "KARAWANG";

interface PerformanceEasternTrendCardProps {
  data: PerformanceEasternData;
  selectedDistrict: DistrictFilterKey;
  selectedSegmen: string;
  focusedIndicatorNo?: number | null;
  onClearFocusedIndicator?: () => void;
}

const SEGMENT_META: Record<string, { label: string; color: string; badgeBg: string; badgeText: string }> = {
  CNOP: { label: "CNOP", color: "#f59e0b", badgeBg: "bg-amber-500/10 border-amber-500/30", badgeText: "text-amber-500" },
  WSA: { label: "WSA", color: "#10b981", badgeBg: "bg-emerald-500/10 border-emerald-500/30", badgeText: "text-emerald-500" },
  NETWORK: { label: "Network", color: "#06b6d4", badgeBg: "bg-cyan-500/10 border-cyan-500/30", badgeText: "text-cyan-500" },
  OLO: { label: "OLO", color: "#3b82f6", badgeBg: "bg-blue-500/10 border-blue-500/30", badgeText: "text-blue-500" },
  ENTERPRISE: { label: "Enterprise", color: "#a855f7", badgeBg: "bg-purple-500/10 border-purple-500/30", badgeText: "text-purple-500" },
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

export function PerformanceEasternTrendCard({
  data,
  selectedDistrict,
  selectedSegmen,
  focusedIndicatorNo,
  onClearFocusedIndicator,
}: PerformanceEasternTrendCardProps) {
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<TrendTab>("district");
  const [selectedIndicatorNo, setSelectedIndicatorNo] = useState<number>(
    data.indicators?.[0]?.no ?? 1
  );
  const [indicatorMetricMode, setIndicatorMetricMode] = useState<"ach" | "real">("ach");

  // Jump to indicator tab if user clicked a row in the table
  useEffect(() => {
    if (focusedIndicatorNo !== null && focusedIndicatorNo !== undefined) {
      setSelectedIndicatorNo(focusedIndicatorNo);
      setActiveTab("indicator");
      onClearFocusedIndicator?.();
    }
  }, [focusedIndicatorNo, onClearFocusedIndicator]);

  // Chronological week order: W2 -> W3 -> W4 (oldest to newest left-to-right)
  const orderedWeeks = useMemo(() => {
    const raw = data.availableWeeks && data.availableWeeks.length > 0
      ? [...data.availableWeeks]
      : [
          { key: "W4", label: "REALISASI W4 NOVEMBER 2026" },
          { key: "W3", label: "REALISASI W3 NOVEMBER 2026" },
          { key: "W2", label: "REALISASI W2 NOVEMBER 2026" },
        ];

    const orderWeight = (k: string) => {
      const up = k.toUpperCase();
      if (up === "FM") return 0;
      const m = up.match(/^W(\d+)$/);
      if (m) return parseInt(m[1], 10);
      return 99;
    };

    return raw
      .filter((w) => w.key.toUpperCase() !== "FM")
      .sort((a, b) => orderWeight(a.key) - orderWeight(b.key))
      .map((w) => ({
        key: w.key,
        shortLabel: w.key.toUpperCase().startsWith("W")
          ? `${w.key.toUpperCase()} Nov`
          : w.key,
        fullLabel: w.label,
      }));
  }, [data.availableWeeks]);

  // Indicators filtered by active segment for Tab 3 dropdown
  const segmentFilteredIndicators = useMemo(() => {
    if (selectedSegmen === "ALL") return data.indicators;
    return data.indicators.filter((ind) => {
      const seg = String(ind.segmen || "").toUpperCase();
      if (selectedSegmen === "EBIS") return seg === "ENTERPRISE" || seg === "EBIS";
      return seg === selectedSegmen;
    });
  }, [data.indicators, selectedSegmen]);

  // Ensure selectedIndicatorNo stays valid when segment changes
  const activeIndicator = useMemo(() => {
    const found = segmentFilteredIndicators.find((i) => i.no === selectedIndicatorNo);
    return found || segmentFilteredIndicators[0] || data.indicators[0];
  }, [segmentFilteredIndicators, selectedIndicatorNo, data.indicators]);

  // Helper to get summary row for a week & segment
  const getSummaryRow = (weekKey: string, segmenKey: string): SegmentSummaryRow | undefined => {
    const list = data.weekSummaries?.[weekKey]?.standard || data.summaries.standard || [];
    if (segmenKey === "ALL") {
      return list.find((s) => s.segmen.toUpperCase().includes("TOTAL")) || list[list.length - 1];
    }
    return list.find((s) => {
      const up = s.segmen.toUpperCase();
      if (segmenKey === "EBIS") return up === "ENTERPRISE" || up === "EBIS";
      return up === segmenKey.toUpperCase();
    });
  };

  // ─── TAB 1 DATA: Eastern & 3 District Trend ─────────────────────────────────
  const districtTrend = useMemo(() => {
    const labels = orderedWeeks.map((w) => w.shortLabel);
    const easternVals: (number | null)[] = [];
    const bogorVals: (number | null)[] = [];
    const bekasiVals: (number | null)[] = [];
    const karawangVals: (number | null)[] = [];

    orderedWeeks.forEach((w) => {
      const row = getSummaryRow(w.key, selectedSegmen);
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
  }, [orderedWeeks, selectedSegmen, selectedDistrict, data]);

  // ─── TAB 2 DATA: 5 Segments Trend ──────────────────────────────────────────
  const segmentTrend = useMemo(() => {
    const labels = orderedWeeks.map((w) => w.shortLabel);
    const segKeys = ["CNOP", "WSA", "NETWORK", "OLO", "ENTERPRISE"] as const;
    const distKey =
      selectedDistrict === "ALL"
        ? null
        : (selectedDistrict.toLowerCase() as "bogor" | "bekasi" | "karawang");

    const summaryCards: { name: string; color: string; vals: (number | null)[] }[] = [];

    const datasets = segKeys.map((sk) => {
      const meta = SEGMENT_META[sk];
      const vals = orderedWeeks.map((w) => {
        const row = getSummaryRow(w.key, sk);
        if (!row) return null;
        return distKey
          ? parseNumVal(row.districts?.[distKey]?.percent)
          : parseNumVal(row.currentMonth?.percent);
      });

      const isActive =
        selectedSegmen === "ALL" ||
        selectedSegmen === sk ||
        (selectedSegmen === "EBIS" && sk === "ENTERPRISE");

      summaryCards.push({ name: meta.label, color: meta.color, vals });

      return {
        label: meta.label,
        data: vals,
        borderColor: isActive ? meta.color : `${meta.color}40`,
        backgroundColor: `${meta.color}18`,
        borderWidth: isActive ? 2.8 : 1.5,
        pointRadius: isActive ? 4.5 : 3,
        pointHoverRadius: 6,
        pointBackgroundColor: meta.color,
        tension: 0.3,
        fill: false,
        spanGaps: true,
      };
    });

    return { chartData: { labels, datasets }, summaryCards };
  }, [orderedWeeks, selectedDistrict, selectedSegmen, data]);

  // ─── TAB 3 DATA: Single Indicator Trend ────────────────────────────────────
  const indicatorTrend = useMemo(() => {
    const labels = orderedWeeks.map((w) => w.shortLabel);
    if (!activeIndicator) {
      return { chartData: { labels, datasets: [] }, summaryCards: [], targetVal: null as number | null };
    }

    const easternVals: (number | null)[] = [];
    const bogorVals: (number | null)[] = [];
    const bekasiVals: (number | null)[] = [];
    const karawangVals: (number | null)[] = [];
    const targetVals: (number | null)[] = [];

    orderedWeeks.forEach((w) => {
      const wm = activeIndicator.weeks?.[w.key];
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
  }, [orderedWeeks, activeIndicator, indicatorMetricMode, theme]);

  const activeChartData =
    activeTab === "district"
      ? districtTrend.chartData
      : activeTab === "segment"
      ? segmentTrend.chartData
      : indicatorTrend.chartData;

  const activeSummaryCards =
    activeTab === "district"
      ? districtTrend.summaryCards
      : activeTab === "segment"
      ? segmentTrend.summaryCards
      : indicatorTrend.summaryCards;

  const isPercentUnit = activeTab !== "indicator" || indicatorMetricMode === "ach";

  const chartOptions: ChartOptions<"line"> = useMemo(() => {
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
            if (val === null || val === undefined) return false;
            // In multi-line charts, keep labels readable without crowding
            return true;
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

  if (orderedWeeks.length < 2) return null;

  return (
    <div id="performance-eastern-trend" className="glass-card p-6 space-y-4">
      {/* Header & Tab Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-accent-blue/10 text-accent-blue border border-accent-blue/25 uppercase">
              Weekly Trend Analysis
            </span>
            <span className="text-xs text-foreground-muted font-medium">
              {orderedWeeks.map((w) => w.shortLabel).join(" → ")}
            </span>
          </div>
          <h3 className="text-base font-bold text-foreground mt-1 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-accent-blue" />
            Grafik Trend Pencapaian Mingguan
          </h3>
          <p className="text-xs text-foreground-muted mt-0.5">
            {activeTab === "district" &&
              `Perbandingan tren Eastern & 3 District (${selectedSegmen === "ALL" ? "Semua Segmen" : `Segmen ${selectedSegmen}`}).`}
            {activeTab === "segment" &&
              `Perbandingan tren 5 Segmen (${selectedDistrict === "ALL" ? "POV Regional Eastern" : `POV District ${selectedDistrict}`}).`}
            {activeTab === "indicator" &&
              `Tren mingguan indikator #${activeIndicator?.no ?? "-"} — ${activeIndicator?.indikator ?? "-"}.`}
          </p>
        </div>

        {/* 3 Mode Tabs */}
        <div className="inline-flex items-center p-1 bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl self-start lg:self-auto flex-wrap gap-1">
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
              Realisasi {indicatorTrend.targetVal !== null ? `(T: ${indicatorTrend.targetVal.toFixed(2)})` : ""}
            </button>
          </div>
        </div>
      )}

      {/* Delta Summary Pills (W2 → W4) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
        {activeSummaryCards.map((card) => {
          const firstVal = card.vals[0] ?? null;
          const lastVal = card.vals[card.vals.length - 1] ?? null;
          const delta = getDeltaBadge(firstVal, lastVal);

          return (
            <div
              key={card.name}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-hover)]/60 px-3 py-2.5 flex flex-col justify-between gap-1"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-foreground-muted flex items-center gap-1.5 truncate">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: card.color }} />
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
                  {lastVal !== null ? `${lastVal.toFixed(2)}${isPercentUnit ? "%" : ""}` : "-"}
                </span>
                <span className="text-[10px] text-foreground-muted tabular-nums">
                  {orderedWeeks[0]?.shortLabel}: {firstVal !== null ? `${firstVal.toFixed(1)}${isPercentUnit ? "%" : ""}` : "-"}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Line Chart Canvas */}
      <div className="h-[290px] w-full relative">
        <Line data={activeChartData} options={chartOptions} plugins={[ChartDataLabels]} />
      </div>
    </div>
  );
}
