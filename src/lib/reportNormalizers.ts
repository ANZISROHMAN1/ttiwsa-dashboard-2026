import { WSA_TARGETS, type MetricKey } from "@/types/report-ih-eastern";

export const EBIS_FF_TARGETS = {
  fulfillmentGuarantee: 99.4,
  tti1X24Jam: 93.0,
  ttrFulfillmentGuarantee3Jam: 87.0,
  underspecGuarantee: 99.3,
  psToPiRatio: 93.0,
} as const;

export const EBIS_ASSURANCE_TARGETS = {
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

function computeTrendEmoji(real: unknown, h1: unknown, fallback: string = "🟡"): string {
  if (isValidNum(real) && isValidNum(h1)) {
    const diff = parseFloat((real - h1).toFixed(2));
    if (diff > 0) return "🟢";
    if (diff < 0) return "🔴";
    return "🟡";
  }
  return fallback || "🟡";
}

function fixComplyOverNotComplyMetric(
  metric: any,
  comply: unknown,
  notComply: unknown,
  target: number
) {
  if (!metric || typeof metric !== "object") return;
  if (isValidNum(comply) && isValidNum(notComply) && comply + notComply > 0) {
    const expected = (comply / (comply + notComply)) * 100;
    if (
      !isValidNum(metric.real) ||
      metric.real > 100 ||
      Math.abs(metric.real - expected) > 0.05
    ) {
      metric.real = expected;
    }
  } else if (isValidNum(metric.real) && metric.real > 100) {
    // Exact algebraic inverse of (c / nc) * 100 -> (c / (c + nc)) * 100
    metric.real = (metric.real / (metric.real + 100)) * 100;
  }

  if (isValidNum(metric.h1) && metric.h1 > 100) {
    metric.h1 = (metric.h1 / (metric.h1 + 100)) * 100;
  }

  if (isValidNum(metric.real)) {
    metric.ach = metric.real / target;
    metric.trend = computeTrendEmoji(metric.real, metric.h1, metric.trend);
  }
}

// ─── 1. EBIS Fulfillment Normalizer ─────────────────────────────────────────

function normalizeEbisFFRecord(rec: any) {
  if (!rec || typeof rec !== "object") return;

  const rawGeneral = rec.general ? { ...rec.general } : null;
  const rawFfg = rec.fulfillmentGuarantee ? { ...rec.fulfillmentGuarantee } : null;
  const rawTti = rec.tti1X24Jam ? { ...rec.tti1X24Jam } : null;
  const rawTtrFfg = rec.ttrFulfillmentGuarantee3Jam ? { ...rec.ttrFulfillmentGuarantee3Jam } : null;
  const rawUnd = rec.underspecGuarantee ? { ...rec.underspecGuarantee } : null;

  // 1. Fulfillment Guarantee <- general ({ avgPs, notComply })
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
      rec.fulfillmentGuarantee.ach =
        rec.fulfillmentGuarantee.real / EBIS_FF_TARGETS.fulfillmentGuarantee;
    }
  }

  // 2. TTI 1x24 Jam <- rawFfg ({ comply, notCmply })
  if (rec.tti1X24Jam) {
    const c = rawFfg?.comply;
    const nc = rawFfg?.notCmply ?? rawFfg?.notComply;
    if (isValidNum(c) && isValidNum(nc)) {
      rec.tti1X24Jam.comply = c;
      rec.tti1X24Jam.notCmply = nc;
    }
    fixComplyOverNotComplyMetric(rec.tti1X24Jam, c, nc, EBIS_FF_TARGETS.tti1X24Jam);
  }

  // 3. TTR FFG 3 Jam <- rawTti ({ comply, notCmply })
  if (rec.ttrFulfillmentGuarantee3Jam) {
    delete rec.ttrFulfillmentGuarantee3Jam.undrspc;
    delete rec.ttrFulfillmentGuarantee3Jam.jmlTerukur;
    const c = rawTti?.comply;
    const nc = rawTti?.notCmply ?? rawTti?.notComply;
    if (isValidNum(c) && isValidNum(nc)) {
      rec.ttrFulfillmentGuarantee3Jam.comply = c;
      rec.ttrFulfillmentGuarantee3Jam.notCmply = nc;
    }
    fixComplyOverNotComplyMetric(
      rec.ttrFulfillmentGuarantee3Jam,
      c,
      nc,
      EBIS_FF_TARGETS.ttrFulfillmentGuarantee3Jam
    );
  }

  // 4. Underspec Guarantee <- rawTtrFfg ({ jmlTerukur, undrspc })
  if (rec.underspecGuarantee) {
    delete rec.underspecGuarantee.jmlPs;
    delete rec.underspecGuarantee.jmlPi;
    if (rawTtrFfg && (isValidNum(rawTtrFfg.jmlTerukur) || isValidNum(rawTtrFfg.undrspc))) {
      rec.underspecGuarantee.jmlTerukur = rawTtrFfg.jmlTerukur ?? 0;
      rec.underspecGuarantee.undrspc = rawTtrFfg.undrspc ?? 0;
    }
    if (isValidNum(rec.underspecGuarantee.real)) {
      rec.underspecGuarantee.ach =
        rec.underspecGuarantee.real / EBIS_FF_TARGETS.underspecGuarantee;
    }
  }

  // 5. PS to PI Ratio <- rawUnd ({ jmlPs, jmlPi })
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

export function normalizeEbisFFData(data: any) {
  const arr = Array.isArray(data) ? data : data?.Data;
  if (!Array.isArray(arr)) return data;
  arr.forEach((district: any) => {
    if (!district) return;
    normalizeEbisFFRecord(district.districtSummary);
    if (Array.isArray(district.serviceAreas)) {
      district.serviceAreas = district.serviceAreas.filter(
        (sa: any) =>
          sa &&
          !(
            (!Array.isArray(sa.stos) || sa.stos.length === 0) &&
            /KPI\s+WISA/i.test(String(sa.serviceArea || ""))
          )
      );
      district.serviceAreas.forEach((sa: any) => {
        normalizeEbisFFRecord(sa.summary);
        sa.stos?.forEach((sto: any) => normalizeEbisFFRecord(sto));
      });
    }
  });
  return arr;
}

// ─── 2. EBIS Assurance Normalizer ───────────────────────────────────────────

function normalizeAssuranceRecord(item: any) {
  if (!item || typeof item !== "object") return;

  // Fallback for districts where complianceDatinK2 arrived under grandTotal (e.g. Karawang)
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
      ach: real / EBIS_ASSURANCE_TARGETS.complianceDatinK2,
      h1: typeof gt.h1 === "number" ? gt.h1 : real,
      trend: gt.trend || "🟡",
      comply: gt.comply ?? 0,
      notCmply: gt.notCmply ?? gt.notComply ?? 0,
      grandTotal: gt.grandTotal ?? 0,
    };
  }

  if (!item.complianceDatinK3) {
    item.complianceDatinK3 = {
      real: 100,
      ach: 100 / EBIS_ASSURANCE_TARGETS.complianceDatinK3,
      h1: 100,
      trend: "🟡",
      comply: 0,
      notCmply: 0,
      grandTotal: 0,
    };
  }

  // Snapshot raw objects BEFORE unshifting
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
        item.qGangguan.real > 0 ? EBIS_ASSURANCE_TARGETS.qGangguan / item.qGangguan.real : 1;
    }
  }

  // 2. asgarHsi <- rawQ ({ tiketGgn, gaul })
  if (item.asgarHsi) {
    if (rawQ && (isValidNum(rawQ.tiketGgn) || isValidNum(rawQ.gaul))) {
      item.asgarHsi.tiketGgn = rawQ.tiketGgn ?? 0;
      item.asgarHsi.gaul = rawQ.gaul ?? 0;
    }
    if (isValidNum(item.asgarHsi.real)) {
      item.asgarHsi.ach = item.asgarHsi.real / EBIS_ASSURANCE_TARGETS.asgarHsi;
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
      item.asgarDatin.ach = item.asgarDatin.real / EBIS_ASSURANCE_TARGETS.asgarDatin;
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
      item.asgarWifi.ach = item.asgarWifi.real / EBIS_ASSURANCE_TARGETS.asgarWifi;
    }
  }

  // 5. ttr24jRegulerIndibiz <- rawWifi ({ comply, notComp }) + fix broken comply / notComp * 100 formula!
  if (item.ttr24jRegulerIndibiz) {
    delete item.ttr24jRegulerIndibiz.notComply;
    delete item.ttr24jRegulerIndibiz.grandTotal;
    const c = rawWifi?.comply;
    const nc = rawWifi?.notComp;
    if (isValidNum(c) || isValidNum(nc)) {
      item.ttr24jRegulerIndibiz.comply = c ?? 0;
      item.ttr24jRegulerIndibiz.notComp = nc ?? 0;
    }
    fixComplyOverNotComplyMetric(
      item.ttr24jRegulerIndibiz,
      c,
      nc,
      EBIS_ASSURANCE_TARGETS.ttr24jRegulerIndibiz
    );
  }

  // 6. complianceDatinK2 <- rawTtr ({ comply, notComply, grandTotal })
  if (item.complianceDatinK2) {
    if (
      rawTtr &&
      (isValidNum(rawTtr.comply) || isValidNum(rawTtr.notComply) || isValidNum(rawTtr.grandTotal))
    ) {
      item.complianceDatinK2.comply = rawTtr.comply ?? 0;
      item.complianceDatinK2.notCmply = rawTtr.notComply ?? rawTtr.notCmply ?? 0;
      item.complianceDatinK2.grandTotal = rawTtr.grandTotal ?? 0;
    }
    if (isValidNum(item.complianceDatinK2.real)) {
      item.complianceDatinK2.ach =
        item.complianceDatinK2.real / EBIS_ASSURANCE_TARGETS.complianceDatinK2;
    }
  }

  // 7. complianceDatinK3 <- rawK2 ({ comply, notCmply, grandTotal })
  if (item.complianceDatinK3) {
    if (
      rawK2 &&
      (isValidNum(rawK2.comply) || isValidNum(rawK2.notCmply) || isValidNum(rawK2.grandTotal))
    ) {
      item.complianceDatinK3.comply = rawK2.comply ?? 0;
      item.complianceDatinK3.notCmply = rawK2.notCmply ?? rawK2.notComply ?? 0;
      item.complianceDatinK3.grandTotal = rawK2.grandTotal ?? 0;
    }
    if (isValidNum(item.complianceDatinK3.real)) {
      item.complianceDatinK3.ach =
        item.complianceDatinK3.real / EBIS_ASSURANCE_TARGETS.complianceDatinK3;
    }
  }
}

/**
 * Reconcile broken SA summary rows (e.g. PAGELARAN qGgn=100% / asgarHsi=0%, GUNUNG PUTRI ttr24j missing)
 * from the exact sum of their normalized child STO rows.
 */
function reconcileAssuranceSAFromSTOs(sa: any) {
  if (!sa?.summary || !Array.isArray(sa.stos) || sa.stos.length === 0) return;
  const s = sa.summary;
  const stos = sa.stos;

  // 1. Reconcile qGangguan if SA lisPlgn doesn't match sum of child STOs
  let sumQTiket = 0;
  let sumQLis = 0;
  let hasQ = false;
  for (const st of stos) {
    if (isValidNum(st.qGangguan?.tiketGgn) && isValidNum(st.qGangguan?.lisPlgn)) {
      sumQTiket += st.qGangguan.tiketGgn;
      sumQLis += st.qGangguan.lisPlgn;
      hasQ = true;
    }
  }
  if (hasQ && sumQLis > 0 && s.qGangguan && s.qGangguan.lisPlgn !== sumQLis) {
    s.qGangguan.tiketGgn = sumQTiket;
    s.qGangguan.lisPlgn = sumQLis;
    s.qGangguan.real = (sumQTiket / sumQLis) * 100;
    s.qGangguan.ach =
      s.qGangguan.real > 0 ? EBIS_ASSURANCE_TARGETS.qGangguan / s.qGangguan.real : 1;
  }

  // 2. Reconcile asgarHsi if SA counts don't match sum of child STOs (e.g. PAGELARAN 20/20 -> 0%)
  let sumHsiTiket = 0;
  let sumHsiGaul = 0;
  let hasHsi = false;
  for (const st of stos) {
    if (isValidNum(st.asgarHsi?.tiketGgn) && isValidNum(st.asgarHsi?.gaul)) {
      sumHsiTiket += st.asgarHsi.tiketGgn;
      sumHsiGaul += st.asgarHsi.gaul;
      hasHsi = true;
    }
  }
  if (
    hasHsi &&
    sumHsiTiket > 0 &&
    s.asgarHsi &&
    (s.asgarHsi.tiketGgn !== sumHsiTiket || s.asgarHsi.gaul !== sumHsiGaul)
  ) {
    s.asgarHsi.tiketGgn = sumHsiTiket;
    s.asgarHsi.gaul = sumHsiGaul;
    s.asgarHsi.real = ((sumHsiTiket - sumHsiGaul) / sumHsiTiket) * 100;
    s.asgarHsi.ach = s.asgarHsi.real / EBIS_ASSURANCE_TARGETS.asgarHsi;
  }

  // 3. Reconcile ttr24jRegulerIndibiz if SA counts don't match sum of child STOs (e.g. GUNUNG PUTRI, PAGELARAN)
  let sumT24Comply = 0;
  let sumT24NotComp = 0;
  let hasT24 = false;
  for (const st of stos) {
    if (
      isValidNum(st.ttr24jRegulerIndibiz?.comply) &&
      isValidNum(st.ttr24jRegulerIndibiz?.notComp)
    ) {
      sumT24Comply += st.ttr24jRegulerIndibiz.comply;
      sumT24NotComp += st.ttr24jRegulerIndibiz.notComp;
      hasT24 = true;
    }
  }
  if (
    hasT24 &&
    sumT24Comply + sumT24NotComp > 0 &&
    s.ttr24jRegulerIndibiz &&
    (s.ttr24jRegulerIndibiz.comply !== sumT24Comply ||
      s.ttr24jRegulerIndibiz.notComp !== sumT24NotComp)
  ) {
    s.ttr24jRegulerIndibiz.comply = sumT24Comply;
    s.ttr24jRegulerIndibiz.notComp = sumT24NotComp;
    s.ttr24jRegulerIndibiz.real = (sumT24Comply / (sumT24Comply + sumT24NotComp)) * 100;
    s.ttr24jRegulerIndibiz.ach =
      s.ttr24jRegulerIndibiz.real / EBIS_ASSURANCE_TARGETS.ttr24jRegulerIndibiz;
    s.ttr24jRegulerIndibiz.trend = computeTrendEmoji(
      s.ttr24jRegulerIndibiz.real,
      s.ttr24jRegulerIndibiz.h1,
      s.ttr24jRegulerIndibiz.trend
    );
  }
}

export function normalizeEbisAssuranceData(data: any) {
  const arr = Array.isArray(data) ? data : data?.Data;
  if (!Array.isArray(arr)) return data;
  arr.forEach((d: any) => {
    if (!d) return;
    normalizeAssuranceRecord(d.districtSummary);
    if (Array.isArray(d.serviceAreas)) {
      // Remove stray sheet title rows that leaked into serviceAreas with 0 STOs
      d.serviceAreas = d.serviceAreas.filter(
        (sa: any) =>
          sa &&
          !(
            (!Array.isArray(sa.stos) || sa.stos.length === 0) &&
            /KPI\s+WISA/i.test(String(sa.serviceArea || ""))
          )
      );
      d.serviceAreas.forEach((sa: any) => {
        normalizeAssuranceRecord(sa.summary);
        sa.stos?.forEach((sto: any) => normalizeAssuranceRecord(sto));
        reconcileAssuranceSAFromSTOs(sa);
      });
    }
  });
  return arr;
}

// ─── 3. IH / WSA Normalizer ─────────────────────────────────────────────────

function normalizeIHRecord(rec: any) {
  if (!rec || typeof rec !== "object") return;
  (Object.keys(WSA_TARGETS) as MetricKey[]).forEach((key) => {
    const m = rec[key];
    if (!m || typeof m !== "object") return;
    const target = WSA_TARGETS[key];
    if (isValidNum(m.real) && target > 0) {
      m.ach = m.real / target;
    }
  });
}

export function normalizeIHData(data: any) {
  const arr = Array.isArray(data) ? data : data?.Data;
  if (!Array.isArray(arr)) return data;
  arr.forEach((district: any) => {
    if (!district) return;
    normalizeIHRecord(district.districtSummary);
    if (Array.isArray(district.serviceAreas)) {
      district.serviceAreas = district.serviceAreas.filter(
        (sa: any) =>
          sa &&
          !(
            (!Array.isArray(sa.stos) || sa.stos.length === 0) &&
            /KPI\s+WISA/i.test(String(sa.serviceArea || ""))
          )
      );
      district.serviceAreas.forEach((sa: any) => {
        normalizeIHRecord(sa.summary);
        sa.stos?.forEach((sto: any) => normalizeIHRecord(sto));
      });
    }
  });
  return arr;
}
