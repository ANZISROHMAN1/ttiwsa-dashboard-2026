"use client";

import useSWR from "swr";
import { useEffect, useCallback } from "react";
import type { DistrictData } from "@/types/report-ih-eastern";

interface UseReportIHEasternReturn {
  data: DistrictData[] | null;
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
  let parsedData = await res.json();

  // Filter out junk Service Areas (e.g., merged Google Sheet headers)
  if (Array.isArray(parsedData)) {
    parsedData = parsedData.map((district: DistrictData) => ({
      ...district,
      serviceAreas: district.serviceAreas?.filter(
        (sa) => !String(sa?.serviceArea || "").toUpperCase().includes("KPI WISA")
      ) || []
    }));
  }
  return parsedData;
};

/**
 * Client-side hook for fetching Report IH Eastern data.
 * Utilizes SWR for caching and background polling.
 */
export function useReportIHEastern(): UseReportIHEasternReturn {
  const { data, error, isLoading, mutate } = useSWR<DistrictData[]>(
    "/api/report-ih-eastern",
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
    try {
      const freshData = await fetcher("/api/report-ih-eastern?refresh=true");
      mutate(freshData, false);
    } catch (err) {
      console.error("Failed to refetch report-ih-eastern:", err);
    }
  }, [mutate]);

  useEffect(() => {
    // Listen to global refresh (triggered by Header button)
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
