"use client";

import useSWR from "swr";
import { useEffect, useCallback } from "react";
import type { IHTrendResponse } from "@/types/report-ih-eastern";

interface UseReportDatinTrendReturn {
  data: IHTrendResponse | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `API error: ${res.status}`);
  }
  return res.json();
};

/**
 * Client-side hook for fetching DATIN monthly trend data (API_DATIN_TIGABULAN).
 * Returns values per STO across Jan–Dec 2026, grouped by metric parameter.
 */
export function useReportDatinTrend(): UseReportDatinTrendReturn {
  const { data, error, isLoading, mutate } = useSWR<IHTrendResponse>(
    "/api/report-datin-trend",
    fetcher,
    {
      refreshInterval: 300000,
      revalidateOnFocus: false,
      dedupingInterval: 60000,
      keepPreviousData: true,
      errorRetryCount: 2,
      errorRetryInterval: 5000,
    }
  );

  const refetch = useCallback(async () => {
    const freshData = await fetcher("/api/report-datin-trend?refresh=true");
    mutate(freshData, false);
  }, [mutate]);

  useEffect(() => {
    const handleGlobalRefresh = () => {
      refetch();
    };
    window.addEventListener("global-refresh", handleGlobalRefresh);

    return () => {
      window.removeEventListener("global-refresh", handleGlobalRefresh);
    };
  }, [refetch]);

  return {
    data: data || null,
    isLoading,
    error: error?.message || null,
    refetch,
  };
}
