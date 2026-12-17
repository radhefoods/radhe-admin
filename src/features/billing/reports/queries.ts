"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { BillingOssQuery, BillingRangeQuery } from "@/lib/api/types";

// The reports (40; billing.md, sections 11 and 12). All of them are read
// only; the files of the exports are fetched by `useBillingDownload`.

/** A range is asked for only once both of its days are chosen. */
function complete(query: BillingRangeQuery): boolean {
  return query.from !== "" && query.to !== "";
}

/** The profit on the cash basis (EÜR) of a range. */
export function useEur(query: BillingRangeQuery) {
  return useQuery({
    queryKey: queryKeys.billing.eur(query),
    queryFn: ({ signal }) => api.billing.eur(query, signal),
    placeholderData: keepPreviousData,
    enabled: complete(query),
  });
}

/** How close a year is to its limits. `undefined`: this year, as the API has it. */
export function useThresholds(year: number | undefined) {
  return useQuery({
    queryKey: queryKeys.billing.thresholds(year),
    queryFn: ({ signal }) => api.billing.thresholds({ year }, signal),
    placeholderData: keepPreviousData,
  });
}

/** Sales to consumers in other EU countries; with a quarter, its OSS report. */
export function useOss(query: BillingOssQuery) {
  return useQuery({
    queryKey: queryKeys.billing.oss(query),
    queryFn: ({ signal }) => api.billing.oss(query, signal),
    placeholderData: keepPreviousData,
  });
}

/** What the DATEV file of a range would hold, before it is downloaded. */
export function useDatevPreview(query: BillingRangeQuery) {
  return useQuery({
    queryKey: queryKeys.billing.datevPreview(query),
    queryFn: ({ signal }) => api.billing.datevPreview(query, signal),
    enabled: complete(query),
  });
}
