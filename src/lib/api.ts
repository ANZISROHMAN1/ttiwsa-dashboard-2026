import { API_BASE_URL, SALDO_PSPI_API_URL, UNSPEC_API_URL, EVIDENCE_API_URL, KPI_TARGET, REPORT_IH_EASTERN_API_URL, EBIS_API_URL, REPORT_EBIS_ASSURANCE_API_URL } from "./constants";
import { normalizeEbisFFData, normalizeEbisAssuranceData, normalizeIHData } from "./reportNormalizers";
import type { DashboardData, SaldoPspiTicket, UnspecTicket, KPISimulation, TTITicket, FFGTicket, RankingSA, RankingSTO, DashboardSummary, Resume } from "@/types/dashboard";
import { getCachedData, setCachedData } from "./redisCache";

// ─── API Error ──────────────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// ─── Feed Level Caching Helper ─────────────────────────────────────────────

const memoryCacheFeed = new Map<string, { data: any; timestamp: number }>();
const FEED_TTL_MS = 120 * 1000;

async function fetchWithTimeout(
  url: string,
  externalSignal?: AbortSignal,
  timeoutMs: number = 30000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Upstream fetch timeout")), timeoutMs);

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(url, { signal: controller.signal, next: { revalidate: 0 } });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

async function getFeedData<T>(
  key: string,
  fetcher: () => Promise<T>,
  forceRefresh: boolean,
  fallbackValue?: T
): Promise<T> {
  const memCached = memoryCacheFeed.get(key);
  if (!forceRefresh) {
    if (memCached && Date.now() - memCached.timestamp < FEED_TTL_MS) {
      return memCached.data as T;
    }
    const redisCached = await getCachedData<T>(key);
    if (redisCached !== null) {
      memoryCacheFeed.set(key, { data: redisCached, timestamp: Date.now() });
      return redisCached;
    }
  }

  try {
    const fresh = await fetcher();
    memoryCacheFeed.set(key, { data: fresh, timestamp: Date.now() });
    await setCachedData(key, fresh, 120);
    return fresh;
  } catch (err) {
    if (memCached) {
      console.warn(`Feed ${key} failed, serving stale memory cache:`, err);
      return memCached.data as T;
    }
    if (fallbackValue !== undefined) {
      console.warn(`Feed ${key} failed with no cache, using fallback:`, err);
      return fallbackValue;
    }
    throw err;
  }
}

function compactTicket<T extends TTITicket | FFGTicket>(ticket: T): T {
  const out: Record<string, any> = {
    SA: ticket.SA,
    STO: ticket.STO,
    SC: ticket.SC,
    STATUS: ticket.STATUS,
    SYMTOM: ticket.SYMTOM,
    NULL_GDOC: ticket.NULL_GDOC,
    REASON: ticket.REASON,
    EVIDENT: ticket.EVIDENT,
  };
  if (ticket.DURASI !== undefined && ticket.DURASI !== null && ticket.DURASI !== "") {
    out.DURASI = ticket.DURASI;
  }
  if (ticket.kpi) out.kpi = ticket.kpi;
  if (ticket.EVIDENT2) out.EVIDENT2 = ticket.EVIDENT2;
  if (ticket.EVIDENT3) out.EVIDENT3 = ticket.EVIDENT3;
  if (ticket.EVIDENT4) out.EVIDENT4 = ticket.EVIDENT4;
  if (ticket.EVIDENT5) out.EVIDENT5 = ticket.EVIDENT5;
  if (ticket.EVIDENT6) out.EVIDENT6 = ticket.EVIDENT6;
  if (ticket.EVIDENT7) out.EVIDENT7 = ticket.EVIDENT7;
  if (ticket.NAMA_TEKNISI) out.NAMA_TEKNISI = ticket.NAMA_TEKNISI;
  if (ticket.NIK_TEKNISI) out.NIK_TEKNISI = ticket.NIK_TEKNISI;
  if (ticket.MITRA) out.MITRA = ticket.MITRA;
  if (ticket.TIMESTAMP) out.TIMESTAMP = ticket.TIMESTAMP;
  if (ticket.ITEM_NOT_COMPLY) out.ITEM_NOT_COMPLY = ticket.ITEM_NOT_COMPLY;
  if (ticket.ORDER_TYPE) out.ORDER_TYPE = ticket.ORDER_TYPE;
  if (ticket.isUpdated) out.isUpdated = true;
  return out as T;
}

// ─── Fetch Dashboard Data ───────────────────────────────────────────────────

export async function fetchDashboardData(
  signal?: AbortSignal,
  basic: boolean = false,
  refreshTarget?: "regular" | "pspi" | "unspec" | "all"
): Promise<DashboardData> {
  try {
    if (!API_BASE_URL || !SALDO_PSPI_API_URL || !UNSPEC_API_URL || !EVIDENCE_API_URL) {
      throw new ApiError(
        "API URLs are not configured. Please ensure API are set in your environment variables.",
        500
      );
    }

    const refreshRegular = refreshTarget === "regular" || refreshTarget === "all";
    const refreshPspi = refreshTarget === "pspi" || refreshTarget === "all";
    const refreshUnspec = refreshTarget === "unspec" || refreshTarget === "all";

    const [rawData, saldoPspiTickets, unspecTickets, evidenceData, reportIh, reportIb, reportIbAssurance] = await Promise.all([
      getFeedData(
        "feed_raw_ttiwsa",
        async () => {
          const res = await fetchWithTimeout(API_BASE_URL, signal);
          if (!res.ok) throw new ApiError(`API returned ${res.status}: ${res.statusText}`, res.status);
          return res.json();
        },
        refreshRegular
      ),
      basic
        ? Promise.resolve([])
        : getFeedData<SaldoPspiTicket[]>(
            "feed_saldo_pspi",
            async () => {
              const res = await fetchWithTimeout(SALDO_PSPI_API_URL, signal, 25000);
              if (!res.ok) throw new Error(`Saldo API returned ${res.status}: ${res.statusText}`);
              return res.json();
            },
            refreshPspi,
            []
          ),
      basic
        ? Promise.resolve([])
        : getFeedData<UnspecTicket[]>(
            "feed_unspec_v2",
            async () => {
              const res = await fetchWithTimeout(UNSPEC_API_URL, signal, 25000);
              if (!res.ok) throw new Error(`Unspec API returned ${res.status}: ${res.statusText}`);
              const rawUnspec: any[] = await res.json();
              if (!Array.isArray(rawUnspec)) return [];
              return rawUnspec.map((item) => ({
                SA: item?.SA ?? "",
                sto: item?.sto ?? "",
                nd_speedy: item?.nd_speedy ?? "",
                sc_orderid: item?.sc_orderid ?? "",
                last_status_ukur: item?.last_status_ukur ?? "",
              }));
            },
            refreshUnspec,
            []
          ),
      basic
        ? Promise.resolve([])
        : getFeedData<any[]>(
            "feed_evidence",
            async () => {
              const res = await fetchWithTimeout(EVIDENCE_API_URL, signal, 25000);
              if (!res.ok) throw new Error(`Evidence API returned ${res.status}: ${res.statusText}`);
              return res.json();
            },
            refreshRegular,
            []
          ),
      basic
        ? Promise.resolve([])
        : getFeedData<any>(
            "feed_report_ih_v2",
            async () => {
              const res = await fetchWithTimeout(REPORT_IH_EASTERN_API_URL, signal, 25000);
              if (!res.ok) throw new Error(`Report IH API returned ${res.status}`);
              return normalizeIHData(await res.json());
            },
            refreshRegular,
            []
          ),
      basic
        ? Promise.resolve([])
        : getFeedData<any>(
            "feed_report_ib_v3",
            async () => {
              const res = await fetchWithTimeout(EBIS_API_URL, signal, 25000);
              if (!res.ok) throw new Error(`Report IB API returned ${res.status}`);
              return normalizeEbisFFData(await res.json());
            },
            refreshRegular,
            []
          ),
      basic
        ? Promise.resolve([])
        : getFeedData<any>(
            "feed_report_ib_ass_v4",
            async () => {
              if (!REPORT_EBIS_ASSURANCE_API_URL) return [];
              const res = await fetchWithTimeout(REPORT_EBIS_ASSURANCE_API_URL, signal, 25000);
              if (!res.ok) throw new Error(`Report IB Ass API returned ${res.status}`);
              return normalizeEbisAssuranceData(await res.json());
            },
            refreshRegular,
            []
          ),
    ]);

    const evidenceMap = new Map<string, any>();
    for (const ev of evidenceData) {
      const sc = ev["NOMOR ORDER / NOMOR TIKET INCIDENT"];
      if (sc) evidenceMap.set(sc, ev);
    }


    const toStr = (val: any): string => (val != null ? String(val).trim() : "");

    const getMergedEvidence = (sc: string, ttiwsaEvidence: string) => {
      let teknisi = "";
      let nik = "";
      let mitra = "";

      const newEv = evidenceMap.get(sc);
      if (newEv) {
        teknisi = toStr(newEv["NAMA TEKNISI"]);
        nik = toStr(newEv["NIK TEKNISI"]);
        mitra = toStr(newEv["MITRA"]);
      }

      return {
        EVIDENT: toStr(ttiwsaEvidence),
        EVIDENT2: toStr(newEv?.["EVIDENCE 1"]),
        EVIDENT3: toStr(newEv?.["EVIDENCE 2"]),
        EVIDENT4: toStr(newEv?.["EVIDENCE 3"]),
        EVIDENT5: toStr(newEv?.["EVIDENCE 4"]),
        EVIDENT6: toStr(newEv?.["BA GANGGUAN FFG PELANGGAN"]),
        EVIDENT7: toStr(newEv?.["FOTO DENGAN PELANGGAN MEMEGANG BA"]),
        NAMA_TEKNISI: teknisi,
        NIK_TEKNISI: nik,
        MITRA: mitra,
        isUpdated: !!newEv
      };
    };

    const internalTti: (TTITicket & { kpi: string })[] = [];
    const internalFfg: (FFGTicket & { kpi: string })[] = [];
    const psIhList: { sa: string; sto: string; jml: number }[] = [];
    const psIbList: { sa: string; sto: string; jml: number }[] = [];
    const matchedSCs = new Set<string>();

    let totalNullGdoc = 0;
    let ti_ih_notc = 0;
    let ti_ib_notc = 0;
    let ffg_ih_comp = 0;
    let ffg_ih_notc = 0;
    let ffg_ib_comp = 0;
    let ffg_ib_notc = 0;

    for (const row of rawData) {
      if (row['SC-TTI-IH']) {
        const scTtiIh = toStr(row['SC-TTI-IH']);
        if (scTtiIh) matchedSCs.add(scTtiIh);
        const symtomTtiIh = toStr(row['SYMTOM-TTI-IH']);
        const reasonTtiIh = toStr(row['REASON-TTI-IH']);
        const statusTtiIh = toStr(row['STATUS-TTI-IH']);
        const isNullGdoc = symtomTtiIh === 'NULL GDOC' || reasonTtiIh === 'NULL GDOC';
        if (isNullGdoc) totalNullGdoc++;
        if (statusTtiIh === 'TTI-NOTC') ti_ih_notc++;
        const evMerged = getMergedEvidence(scTtiIh, row['EVIDENT-TTI-IH']);
        internalTti.push({
          SA: toStr(row['SA-TTI-IH']), STO: toStr(row['STO-TTI-IH']), SC: scTtiIh,
          STATUS: statusTtiIh as any, SYMTOM: symtomTtiIh,
          NULL_GDOC: isNullGdoc,
          REASON: reasonTtiIh,
          EVIDENT: evMerged.EVIDENT,
          EVIDENT2: evMerged.EVIDENT2, EVIDENT3: evMerged.EVIDENT3, EVIDENT4: evMerged.EVIDENT4, EVIDENT5: evMerged.EVIDENT5, EVIDENT6: evMerged.EVIDENT6, EVIDENT7: evMerged.EVIDENT7,
          NAMA_TEKNISI: evMerged.NAMA_TEKNISI, NIK_TEKNISI: evMerged.NIK_TEKNISI, MITRA: evMerged.MITRA,
          DURASI: row['DURASI-TTI-IH'],
          kpi: 'TTI IH',
          isUpdated: evMerged.isUpdated
        });
      }
      if (row['SC-FFG-IH']) {
        const scFfgIh = toStr(row['SC-FFG-IH']);
        if (scFfgIh) matchedSCs.add(scFfgIh);
        const symtomFfgIh = toStr(row['SYMTOM-FFG-IH']);
        const reasonFfgIh = toStr(row['REASON-FFG-IH']);
        const statusFfgIh = toStr(row['STATUS-FFG-IH']);
        const isNullGdoc = symtomFfgIh === 'NULL GDOC' || reasonFfgIh === 'NULL GDOC';
        if (isNullGdoc) totalNullGdoc++;
        if (statusFfgIh === 'TTR-COMP') ffg_ih_comp++;
        if (statusFfgIh === 'TTR-NOTC') ffg_ih_notc++;
        const evMerged = getMergedEvidence(scFfgIh, row['EVIDENT-FFG-IH']);
        internalFfg.push({
          SA: toStr(row['SA-FFG-IH']), STO: toStr(row['STO-FFG-IH']), SC: scFfgIh,
          STATUS: statusFfgIh as any, SYMTOM: symtomFfgIh,
          NULL_GDOC: isNullGdoc,
          REASON: reasonFfgIh,
          EVIDENT: evMerged.EVIDENT,
          EVIDENT2: evMerged.EVIDENT2, EVIDENT3: evMerged.EVIDENT3, EVIDENT4: evMerged.EVIDENT4, EVIDENT5: evMerged.EVIDENT5, EVIDENT6: evMerged.EVIDENT6, EVIDENT7: evMerged.EVIDENT7,
          NAMA_TEKNISI: evMerged.NAMA_TEKNISI, NIK_TEKNISI: evMerged.NIK_TEKNISI, MITRA: evMerged.MITRA,
          DURASI: row['DURASI-FFG-IH'],
          kpi: 'FFG IH',
          isUpdated: evMerged.isUpdated
        });
      }
      if (row['SC-TTI-IB']) {
        const scTtiIb = toStr(row['SC-TTI-IB']);
        if (scTtiIb) matchedSCs.add(scTtiIb);
        const symtomTtiIb = toStr(row['SYMTOM-TTI-IB']);
        const reasonTtiIb = toStr(row['REASON-TTI-IB']);
        const statusTtiIb = toStr(row['STATUS-TTI-IB']);
        const isNullGdoc = symtomTtiIb === 'NULL GDOC' || reasonTtiIb === 'NULL GDOC';
        if (isNullGdoc) totalNullGdoc++;
        if (statusTtiIb === 'TTI-NOTC') ti_ib_notc++;
        const evMerged = getMergedEvidence(scTtiIb, row['EVIDENT-TTI-IB']);
        internalTti.push({
          SA: toStr(row['SA-TTI-IB']), STO: toStr(row['STO-TTI-IB']), SC: scTtiIb,
          STATUS: statusTtiIb as any, SYMTOM: symtomTtiIb,
          NULL_GDOC: isNullGdoc,
          REASON: reasonTtiIb,
          EVIDENT: evMerged.EVIDENT,
          EVIDENT2: evMerged.EVIDENT2, EVIDENT3: evMerged.EVIDENT3, EVIDENT4: evMerged.EVIDENT4, EVIDENT5: evMerged.EVIDENT5, EVIDENT6: evMerged.EVIDENT6, EVIDENT7: evMerged.EVIDENT7,
          NAMA_TEKNISI: evMerged.NAMA_TEKNISI, NIK_TEKNISI: evMerged.NIK_TEKNISI, MITRA: evMerged.MITRA,
          DURASI: row['DURASI-TTI-IB'],
          kpi: 'TTI IB',
          ORDER_TYPE: toStr(row['TYPETTI-IB']),
          isUpdated: evMerged.isUpdated
        });
      }
      if (row['SC-FFG-IB']) {
        const scFfgIb = toStr(row['SC-FFG-IB']);
        if (scFfgIb) matchedSCs.add(scFfgIb);
        const symtomFfgIb = toStr(row['SYMTOM-FFG-IB']);
        const reasonFfgIb = toStr(row['REASON-FFG-IB']);
        const statusFfgIb = toStr(row['STATUS-FFG-IB']);
        const isNullGdoc = symtomFfgIb === 'NULL GDOC' || reasonFfgIb === 'NULL GDOC';
        if (isNullGdoc) totalNullGdoc++;
        if (statusFfgIb === 'TTR-COMP') ffg_ib_comp++;
        if (statusFfgIb === 'TTR-NOTC') ffg_ib_notc++;
        const evMerged = getMergedEvidence(scFfgIb, row['EVIDENT-FFG-IB']);
        internalFfg.push({
          SA: toStr(row['SA-FFG-IB']), STO: toStr(row['STO-FFG-IB']), SC: scFfgIb,
          STATUS: statusFfgIb as any, SYMTOM: symtomFfgIb,
          NULL_GDOC: isNullGdoc,
          REASON: reasonFfgIb,
          EVIDENT: evMerged.EVIDENT,
          EVIDENT2: evMerged.EVIDENT2, EVIDENT3: evMerged.EVIDENT3, EVIDENT4: evMerged.EVIDENT4, EVIDENT5: evMerged.EVIDENT5, EVIDENT6: evMerged.EVIDENT6, EVIDENT7: evMerged.EVIDENT7,
          NAMA_TEKNISI: evMerged.NAMA_TEKNISI, NIK_TEKNISI: evMerged.NIK_TEKNISI, MITRA: evMerged.MITRA,
          DURASI: row['DURASI-FFG-IB'],
          kpi: 'FFG IB',
          isUpdated: evMerged.isUpdated
        });
      }
      if (row['PS-SA-IH']) {
        psIhList.push({ sa: toStr(row['PS-SA-IH']), sto: toStr(row['PS-STO-IH']), jml: Number(row['Jml PS-IH']) || 0 });
      }
      if (row['PS-SA-IB']) {
        psIbList.push({ sa: toStr(row['PS-SA-IB']), sto: toStr(row['PS-STO-IB']), jml: Number(row['Jml PS-IB']) || 0 });
      }
    }

    for (const ev of evidenceData) {
      const rawSc = ev["NOMOR ORDER / NOMOR TIKET INCIDENT"];
      const sc = rawSc ? String(rawSc).trim() : null;
      if (sc && !matchedSCs.has(sc)) {
        internalTti.push({
          SA: "UNKNOWN",
          STO: toStr(ev["STO"]) || "UNKNOWN",
          SC: sc,
          STATUS: "UPDATED-COMP" as any,
          SYMTOM: toStr(ev["SYMTOM KENDALA"]) || "SUDAH UPDATE",
          NULL_GDOC: false,
          REASON: toStr(ev["KETERANGAN DETAIL KENDALA"]),
          EVIDENT: toStr(ev["EVIDENCE 1"]),
          EVIDENT2: toStr(ev["EVIDENCE 2"]),
          EVIDENT3: toStr(ev["EVIDENCE 3"]),
          EVIDENT4: toStr(ev["EVIDENCE 3"]),
          EVIDENT5: toStr(ev["EVIDENCE 4"]),
          EVIDENT6: toStr(ev["BA GANGGUAN FFG PELANGGAN"]),
          EVIDENT7: toStr(ev["FOTO DENGAN PELANGGAN MEMEGANG BA"]),
          NAMA_TEKNISI: toStr(ev["NAMA TEKNISI"]),
          NIK_TEKNISI: toStr(ev["NIK TEKNISI"]),
          MITRA: toStr(ev["MITRA"]),
          DURASI: 0,
          kpi: 'UPDATED',
          TIMESTAMP: toStr(ev["Timestamp"]),
          ITEM_NOT_COMPLY: toStr(ev["ITEM NOT COMPLY"]),
          isUpdated: true
        });
      }
    }

    const resume: Resume = {
      totalNullGdoc, ti_ih_notc, ti_ib_notc, ffg_ih_comp, ffg_ih_notc, ffg_ib_comp, ffg_ib_notc
    };

    const getMetric = (tickets: any[], kpiTag: string, target: number) => {
      const filtered = tickets.filter(t => t.kpi === kpiTag);
      const comply = filtered.filter(t => String(t?.STATUS || "").includes('COMP')).length;
      const notcomply = filtered.length - comply;
      const achievement = filtered.length > 0 ? (comply / filtered.length) * 100 : 100;
      return { comply, notcomply, target, achievement };
    };

    const getGaransi = (psList: any[], tickets: any[], kpiTag: string) => {
      const totalPS = psList.reduce((acc, p) => acc + p.jml, 0);
      const totalTicket = tickets.filter(t => t.kpi === kpiTag).length;
      const achievement = totalPS > 0 ? ((totalPS - totalTicket) / totalPS) * 100 : 100;
      return { totalPS, totalTicket, achievement };
    };

    const summary: DashboardSummary = {
      "TTI INDIHOME": getMetric(internalTti, 'TTI IH', KPI_TARGET["TTI_IH"]),
      "FFG INDIHOME": getMetric(internalFfg, 'FFG IH', KPI_TARGET["FFG_IH"]),
      "TTI INDIBIZ": getMetric(internalTti, 'TTI IB', KPI_TARGET["TTI_IB"]),
      "FFG INDIBIZ": getMetric(internalFfg, 'FFG IB', KPI_TARGET["FFG_IB"]),
      "GARANSI INDIHOME": getGaransi(psIhList, internalFfg, 'FFG IH'),
      "GARANSI INDIBIZ": getGaransi(psIbList, internalFfg, 'FFG IB')
    };

    const parseVal = (v: any) => {
      if (typeof v === 'number') return v;
      if (!v) return 0;
      return parseFloat(String(v).replace(',', '.')) || 0;
    };

    const ihDistricts = Array.isArray(reportIh) ? reportIh : (reportIh?.Data || []);
    const ibDistricts = Array.isArray(reportIb) ? reportIb : (reportIb?.Data || []);
    const ibAssDistricts = Array.isArray(reportIbAssurance) ? reportIbAssurance : (reportIbAssurance?.Data || []);

    const saMap = new Map<string, any>();
    const stoMap = new Map<string, any>();

    const initData = (name: string, isSA: boolean) => ({
      [isSA ? 'sa' : 'sto']: name,
      achievement: 0,
      achievementIH: 0, achievementIB: 0,
      saIH: 0, asgarIH: 0, diamondIH: 0, platinumIH: 0, manjaIH: 0, ttr36IH: 0,
      ttiIH: 0, ffgIH: 0, garansiIH: 0,
      saIB: 0, ttiIB: 0, ffgIB: 0, garansiIB: 0, underspecIB: 0, pspiIB: 0,
      qggnIB: 0, asgarHsiIB: 0, asgarDtnIB: 0, asgarWifiIB: 0, ttr24jIB: 0
    });

    const getAverageMetric = (...summaries: any[]) => {
      let total = 0;
      let count = 0;
      for (const summary of summaries) {
        if (!summary) continue;
        Object.values(summary).forEach((metric: any) => {
          if (metric && typeof metric.real !== 'undefined') {
            total += parseVal(metric.real);
            count++;
          }
        });
      }
      return count > 0 ? total / count : 0;
    };

    const getAverageAch = (...summaries: any[]) => {
      let total = 0;
      let count = 0;
      for (const summary of summaries) {
        if (!summary) continue;
        Object.values(summary).forEach((metric: any) => {
          if (metric && typeof metric.ach !== 'undefined') {
            let ach = parseVal(metric.ach);
            if (ach > 10) ach = ach / 100; // Normalize percentages like 73.6 to 0.736
            ach = Math.min(ach, 1.1);
            total += ach;
            count++;
          }
        });
      }
      return count > 0 ? (total / count) * 100 : 0;
    };

    ihDistricts.forEach((d: any) => {
      d.serviceAreas?.forEach((sa: any) => {
        const name = String(sa?.serviceArea || "").toUpperCase();
        if (!name) return;
        if (!saMap.has(name)) saMap.set(name, initData(sa.serviceArea, true));
        const row = saMap.get(name);
        row.achievementIH = getAverageMetric(sa.summary);
        row.saIH = parseVal(sa.summary?.serviceAvailability?.real);
        row.asgarIH = parseVal(sa.summary?.assuranceGuarantee?.real);
        row.diamondIH = parseVal(sa.summary?.ttrCompDiamond3Jam?.real);
        row.platinumIH = parseVal(sa.summary?.ttrCompPlatinum6Jam?.real);
        row.manjaIH = parseVal(sa.summary?.ttrCompManja3Jam?.real);
        row.ttr36IH = parseVal(sa.summary?.ttr36Jam?.real);
        row.ttiIH = parseVal(sa.summary?.tti3x24Jam?.real);
        row.ffgIH = parseVal(sa.summary?.ttrFfg?.real);
        row.garansiIH = parseVal(sa.summary?.ffg?.real);
        
        sa.stos?.forEach((sto: any) => {
          const stoName = String(sto?.sto || "").toUpperCase();
          if (!stoName) return;
          if (!stoMap.has(stoName)) stoMap.set(stoName, initData(sto.sto, false));
          const stoRow = stoMap.get(stoName);
          const s = sto?.summary || sto;
          stoRow.achievementIH = getAverageMetric(s);
          stoRow.saIH = parseVal(s?.serviceAvailability?.real);
          stoRow.asgarIH = parseVal(s?.assuranceGuarantee?.real);
          stoRow.diamondIH = parseVal(s?.ttrCompDiamond3Jam?.real);
          stoRow.platinumIH = parseVal(s?.ttrCompPlatinum6Jam?.real);
          stoRow.manjaIH = parseVal(s?.ttrCompManja3Jam?.real);
          stoRow.ttr36IH = parseVal(s?.ttr36Jam?.real);
          stoRow.ttiIH = parseVal(s?.tti3x24Jam?.real);
          stoRow.ffgIH = parseVal(s?.ttrFfg?.real);
          stoRow.garansiIH = parseVal(s?.ffg?.real);
        });
      });
    });

    ibDistricts.forEach((d: any) => {
      d.serviceAreas?.forEach((sa: any) => {
        const name = String(sa?.serviceArea || "").toUpperCase();
        if (!name) return;
        if (!saMap.has(name)) saMap.set(name, initData(sa.serviceArea, true));
        const row = saMap.get(name);
        row.achievementIB = getAverageAch(sa.summary);
        row.ttiIB = parseVal(sa.summary?.tti1X24Jam?.real);
        row.ffgIB = parseVal(sa.summary?.ttrFulfillmentGuarantee3Jam?.real || sa.summary?.ttrFfg?.real);
        row.garansiIB = parseVal(sa.summary?.fulfillmentGuarantee?.real);
        row.underspecIB = parseVal(sa.summary?.underspecGuarantee?.real);
        row.pspiIB = parseVal(sa.summary?.psToPiRatio?.real);
        
        sa.stos?.forEach((sto: any) => {
          const stoName = String(sto?.sto || "").toUpperCase();
          if (!stoName) return;
          if (!stoMap.has(stoName)) stoMap.set(stoName, initData(sto.sto, false));
          const stoRow = stoMap.get(stoName);
          const s = sto?.summary || sto;
          stoRow.achievementIB = getAverageAch(s);
          stoRow.ttiIB = parseVal(s?.tti1X24Jam?.real);
          stoRow.ffgIB = parseVal(s?.ttrFulfillmentGuarantee3Jam?.real || s?.ttrFfg?.real);
          stoRow.garansiIB = parseVal(s?.fulfillmentGuarantee?.real);
          stoRow.underspecIB = parseVal(s?.underspecGuarantee?.real);
          stoRow.pspiIB = parseVal(s?.psToPiRatio?.real);
        });
      });
    });

    ibAssDistricts?.forEach?.((d: any) => {
      d.serviceAreas?.forEach((sa: any) => {
        const name = String(sa?.serviceArea || "").toUpperCase();
        if (!name) return;
        if (!saMap.has(name)) saMap.set(name, initData(sa.serviceArea, true));
        const row = saMap.get(name);
        
        row.qggnIB = parseVal(sa.summary?.qGangguan?.real);
        row.asgarHsiIB = parseVal(sa.summary?.asgarHsi?.real);
        row.asgarDtnIB = parseVal(sa.summary?.asgarDatin?.real);
        row.asgarWifiIB = parseVal(sa.summary?.asgarWifi?.real);
        row.ttr24jIB = parseVal(sa.summary?.ttr24jRegulerIndibiz?.real);
        row.datinK2IB = parseVal(sa.summary?.complianceDatinK2?.real);
        row.datinK3IB = parseVal(sa.summary?.complianceDatinK3?.real);

        // recalculate achievement IB by looking up the FF summary
        const ffD = ibDistricts.find((x: any) => x.district === d.district);
        const ffSa = ffD?.serviceAreas?.find((x: any) => String(x.serviceArea || "").toUpperCase() === name);
        row.achievementIB = getAverageAch(ffSa?.summary, sa.summary);

        sa.stos?.forEach((sto: any) => {
          const stoName = String(sto?.sto || "").toUpperCase();
          if (!stoName) return;
          if (!stoMap.has(stoName)) stoMap.set(stoName, initData(sto.sto, false));
          const stoRow = stoMap.get(stoName);
          const s = sto?.summary || sto;
          
          stoRow.qggnIB = parseVal(s?.qGangguan?.real);
          stoRow.asgarHsiIB = parseVal(s?.asgarHsi?.real);
          stoRow.asgarDtnIB = parseVal(s?.asgarDatin?.real);
          stoRow.asgarWifiIB = parseVal(s?.asgarWifi?.real);
          stoRow.ttr24jIB = parseVal(s?.ttr24jRegulerIndibiz?.real);
          stoRow.datinK2IB = parseVal(s?.complianceDatinK2?.real);
          stoRow.datinK3IB = parseVal(s?.complianceDatinK3?.real);

          const ffSto = ffSa?.stos?.find((x: any) => String(x.sto || "").toUpperCase() === stoName);
          stoRow.achievementIB = getAverageAch(ffSto?.summary || ffSto, s);
        });
      });
    });

    const rankingSA: RankingSA[] = Array.from(saMap.values()).map((row) => {
      row.performanceIH = row.ttiIH > 0 || row.ffgIH > 0 || row.garansiIH > 0 ? (row.ttiIH + row.ffgIH + row.garansiIH) / 3 : 0;
      row.performanceIB = row.ttiIB > 0 || row.ffgIB > 0 || row.garansiIB > 0 ? (row.ttiIB + row.ffgIB + row.garansiIB) / 3 : 0;
      row.performance = (row.performanceIH + row.performanceIB) / 2;

      if (row.achievementIH === 0 && row.performanceIH > 0) row.achievementIH = row.performanceIH;
      if (row.achievementIB === 0 && row.performanceIB > 0) row.achievementIB = row.performanceIB;
      row.achievement = (row.achievementIH + row.achievementIB) / 2;
      return row;
    }); // we will sort this in the component based on the page

    const rankingSTO: RankingSTO[] = Array.from(stoMap.values()).map((row) => {
      row.performanceIH = row.ttiIH > 0 || row.ffgIH > 0 || row.garansiIH > 0 ? (row.ttiIH + row.ffgIH + row.garansiIH) / 3 : 0;
      row.performanceIB = row.ttiIB > 0 || row.ffgIB > 0 || row.garansiIB > 0 ? (row.ttiIB + row.ffgIB + row.garansiIB) / 3 : 0;
      row.performance = (row.performanceIH + row.performanceIB) / 2;

      if (row.achievementIH === 0 && row.performanceIH > 0) row.achievementIH = row.performanceIH;
      if (row.achievementIB === 0 && row.performanceIB > 0) row.achievementIB = row.performanceIB;
      row.achievement = (row.achievementIH + row.achievementIB) / 2;
      return row;
    }); // we will sort this in the component based on the page

    const calcSimulation = (sa: string, kpi: string, target: number, actual: number, total: number, comply: number) => {
      let status: "ACHIEVE" | "NOT ACHIEVE" = actual >= target ? "ACHIEVE" : "NOT ACHIEVE";
      let action = "TARGET TERCAPAI";
      if (status === "NOT ACHIEVE") {
        const needed = Math.ceil((target * total - 100 * comply) / (100 - target));
        action = `Butuh ${Math.max(0, needed)} tiket COMP tambahan`;
      } else if (total === 0 && actual === 0) {
        actual = 100;
        status = "ACHIEVE";
      }
      return { sa, kpi, actual: actual.toFixed(2), target, status, action };
    };

    const calcGaransiSim = (sa: string, kpi: string, target: number, actual: number, ps: number, tickets: number) => {
      let status: "ACHIEVE" | "NOT ACHIEVE" = actual >= target ? "ACHIEVE" : "NOT ACHIEVE";
      let action = "TARGET TERCAPAI";
      if (status === "NOT ACHIEVE") {
        const ticketsAllowed = (100 - target) * ps / 100;
        const toReduce = tickets - Math.floor(ticketsAllowed);
        action = `Kurangi ${Math.max(0, toReduce)} ticket FFG`;
      } else if (ps === 0 && actual === 0) {
        actual = 100;
        status = "ACHIEVE";
      }
      return { sa, kpi, actual: actual.toFixed(2), target, status, action };
    };

    const generateSimulations = (saFilter: string, saName: string) => {
      const ticketsFilter = saFilter ? (t: any) => t.SA === saFilter : () => true;
      const psIhFilter = saFilter ? (p: any) => p.sa === saFilter : () => true;
      const psIbFilter = saFilter ? (p: any) => p.sa === saFilter : () => true;

      const m1 = getMetric(internalTti.filter(ticketsFilter), 'TTI IH', KPI_TARGET["TTI_IH"]);
      const m2 = getMetric(internalFfg.filter(ticketsFilter), 'FFG IH', KPI_TARGET["FFG_IH"]);
      const m3 = getMetric(internalTti.filter(ticketsFilter), 'TTI IB', KPI_TARGET["TTI_IB"]);
      const m4 = getMetric(internalFfg.filter(ticketsFilter), 'FFG IB', KPI_TARGET["FFG_IB"]);
      const g1 = getGaransi(psIhList.filter(psIhFilter), internalFfg.filter(ticketsFilter), 'FFG IH');
      const g2 = getGaransi(psIbList.filter(psIbFilter), internalFfg.filter(ticketsFilter), 'FFG IB');

      return [
        calcSimulation(saName, 'TTI IH', m1.target, m1.achievement, m1.comply + m1.notcomply, m1.comply),
        calcSimulation(saName, 'FFG IH', m2.target, m2.achievement, m2.comply + m2.notcomply, m2.comply),
        calcSimulation(saName, 'TTI IB', m3.target, m3.achievement, m3.comply + m3.notcomply, m3.comply),
        calcSimulation(saName, 'FFG IB', m4.target, m4.achievement, m4.comply + m4.notcomply, m4.comply),
        calcGaransiSim(saName, 'GARANSI IH', KPI_TARGET["GARANSI_IH"], g1.achievement, g1.totalPS, g1.totalTicket),
        calcGaransiSim(saName, 'GARANSI IB', KPI_TARGET["GARANSI_IB"], g2.achievement, g2.totalPS, g2.totalTicket),
      ];
    };

    let kpiSimulation: KPISimulation[] = [];
    for (const sa of Array.from(saMap.keys())) {
      kpiSimulation = kpiSimulation.concat(generateSimulations(sa, sa));
    }
    const branchBogor = generateSimulations("", "BOGOR");
    const branchBogorIncludeBanten = generateSimulations("", "BOGOR (Include Banten)");

    const ttiTickets = internalTti.map((t) => compactTicket(t as TTITicket));
    const ffgTickets = internalFfg.map((t) => compactTicket(t as FFGTicket));

    return {
      summary,
      rankingSA,
      rankingSTO,
      ttiTickets,
      ffgTickets,
      saldoPspiTickets,
      unspecTickets,
      kpiSimulation,
      resume,
      branchBogor,
      branchBogorIncludeBanten
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      error instanceof Error ? error.message : "Failed to fetch dashboard data"
    );
  }
}
