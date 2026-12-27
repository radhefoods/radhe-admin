// Section 21: analytics, the second tab of the start page. Reads only.

import type { SessionTransport } from "../session";
import type {
  AnalyticsCustomers,
  AnalyticsDiscounts,
  AnalyticsInventory,
  AnalyticsPayments,
  AnalyticsProducts,
  AnalyticsProductSort,
  AnalyticsQuery,
  AnalyticsRegions,
  AnalyticsSales,
  AnalyticsSummary,
} from "../types";
import type { Query } from "../http";

export function analyticsApi({ request }: SessionTransport) {
  const base = "/v1/admin/analytics";
  const call = <T>(
    part: string,
    query: AnalyticsQuery & { limit?: number; sortBy?: AnalyticsProductSort },
    signal?: AbortSignal,
  ) => request<T>(`${base}/${part}`, { query: query as Query, signal });
  return {
    /** The KPI tiles. */
    summary: (query: AnalyticsQuery, signal?: AbortSignal) =>
      call<AnalyticsSummary>("summary", query, signal),
    /** The main chart: one point per bucket, for the period and the previous one. */
    sales: (query: AnalyticsQuery, signal?: AbortSignal) =>
      call<AnalyticsSales>("sales", query, signal),
    /** Best sellers and the sales by category. `limit` up to 50. */
    products: (
      query: AnalyticsQuery & { limit?: number; sortBy?: AnalyticsProductSort },
      signal?: AbortSignal,
    ) => call<AnalyticsProducts>("products", query, signal),
    customers: (
      query: AnalyticsQuery & { limit?: number },
      signal?: AbortSignal,
    ) => call<AnalyticsCustomers>("customers", query, signal),
    payments: (query: AnalyticsQuery, signal?: AbortSignal) =>
      call<AnalyticsPayments>("payments", query, signal),
    inventory: (
      query: AnalyticsQuery & { limit?: number },
      signal?: AbortSignal,
    ) => call<AnalyticsInventory>("inventory", query, signal),
    /** What discount codes did in the period. `limit`: the length of the ranking of codes, up to 50. */
    discounts: (
      query: AnalyticsQuery & { limit?: number },
      signal?: AbortSignal,
    ) => call<AnalyticsDiscounts>("discounts", query, signal),
    /** Where the orders go, by postcode area. `limit`: the length of `areas`, up to 50. */
    regions: (
      query: AnalyticsQuery & { limit?: number },
      signal?: AbortSignal,
    ) => call<AnalyticsRegions>("regions", query, signal),
  };
}
