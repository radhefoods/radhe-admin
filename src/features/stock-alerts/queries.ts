"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  Id,
  StockAlert,
  StockAlertDemandQuery,
  StockAlertQuery,
  StockAlertSettings,
} from "@/lib/api/types";

/** How many requests one request brings (the API allows 1 to 100). */
const PAGE_SIZE = 50;
/** How many pack sizes one page of the demand shows. */
export const DEMAND_PAGE_SIZE = 25;

export function useStockAlertSettings() {
  return useQuery({
    queryKey: queryKeys.stockAlerts.settings,
    queryFn: async ({ signal }) =>
      (await api.stockAlerts.getSettings(signal)).settings,
  });
}

/**
 * `PUT` replaces all six rules; the answer is what the API keeps. The
 * summary names two of them, and "back" in the demand follows the stock
 * asked for.
 */
export function useSaveStockAlertSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (settings: StockAlertSettings) =>
      (await api.stockAlerts.putSettings(settings)).settings,
    onSuccess: (settings) => {
      client.setQueryData(queryKeys.stockAlerts.settings, settings);
    },
    meta: {
      invalidates: [
        queryKeys.stockAlerts.summary,
        queryKeys.stockAlerts.demandAll,
      ],
      silent: true,
    },
  });
}

export function useStockAlertSummary() {
  return useQuery({
    queryKey: queryKeys.stockAlerts.summary,
    queryFn: ({ signal }) => api.stockAlerts.summary(signal),
  });
}

/** The demand per pack size, by page with a total. */
export function useStockAlertDemand(query: StockAlertDemandQuery) {
  return useQuery({
    queryKey: queryKeys.stockAlerts.demand(query),
    queryFn: ({ signal }) => api.stockAlerts.demand(query, signal),
    placeholderData: keepPreviousData,
  });
}

export type StockAlertFilters = Omit<StockAlertQuery, "limit" | "cursor">;

/** The requests, newest first, by cursor without a total (0.8): "load more". */
export function useStockAlerts(filters: StockAlertFilters, enabled = true) {
  const query: StockAlertQuery = { ...filters, limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: [...queryKeys.stockAlerts.list(query), "pages"] as const,
    queryFn: ({ pageParam, signal }) =>
      api.stockAlerts.list({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** How many requests the filters match (`GET /stock-alerts/count`). */
export function useStockAlertCount(
  filters: Omit<StockAlertFilters, "sort">,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.stockAlerts.count(filters),
    queryFn: ({ signal }) => api.stockAlerts.count(filters, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** One request with its email; `row` is what the list already has of it. */
export function useStockAlert(id: Id | undefined, row?: StockAlert) {
  return useQuery({
    queryKey: queryKeys.stockAlerts.detail(id ?? ""),
    queryFn: async ({ signal }) =>
      (await api.stockAlerts.get(id as Id, signal)).alert,
    enabled: Boolean(id),
    placeholderData: row,
  });
}

/**
 * Takes back a request that waits, which deletes it (35, since
 * 2026-12-26). `gone`: the API answered `404 STOCK_ALERT_NOT_FOUND`: the
 * request was deleted already (its email was sent, it was taken back, or
 * it waited too long), which leaves the list in the same state. Either
 * way the request is dropped here and the lists are read again.
 */
export function useCancelStockAlert() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: Id; reason?: string }) => {
      try {
        await api.stockAlerts.cancel(input.id, input.reason);
        return { id: input.id, gone: false };
      } catch (error) {
        if (!hasErrorCode(error, "STOCK_ALERT_NOT_FOUND")) throw error;
        return { id: input.id, gone: true };
      }
    },
    onSuccess: ({ id }) => {
      client.removeQueries({ queryKey: queryKeys.stockAlerts.detail(id) });
    },
    meta: { invalidates: invalidation.stockAlert, silent: true },
  });
}

/** What the scheduled run does, at once. */
export function useRunStockAlerts() {
  return useMutation({
    mutationFn: async () => (await api.stockAlerts.run()).run,
    meta: { invalidates: invalidation.stockAlert },
  });
}

/**
 * How long after "Notify now" the page reads again. The emails leave at
 * once, and a request turns `notified` when the provider has taken its
 * email (35): a few seconds later, and once more for a slow provider.
 */
export const NOTIFY_REREAD_MS = [3000, 10_000] as const;

/**
 * Tells the customers who wait for one pack size now. The requests, the
 * demand and the emails are read again at once, and again a little later.
 */
export function useNotifyNow() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (variantId: Id) => api.stockAlerts.notify(variantId),
    onSuccess: () => {
      for (const delay of NOTIFY_REREAD_MS) {
        setTimeout(() => {
          for (const queryKey of invalidation.stockAlert) {
            void client.invalidateQueries({ queryKey });
          }
        }, delay);
      }
    },
    meta: { invalidates: invalidation.stockAlert, silent: true },
  });
}
