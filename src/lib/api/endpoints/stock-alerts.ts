// Section 35: back-in-stock emails ("Notify me").

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CountResult,
  CursorResult,
  Id,
  PageResult,
  StockAlert,
  StockAlertDemandQuery,
  StockAlertDemandRow,
  StockAlertNotifyResult,
  StockAlertQuery,
  StockAlertRun,
  StockAlertSettings,
  StockAlertSummary,
} from "../types";

export function stockAlertsApi({ request }: SessionTransport) {
  const base = "/v1/admin/stock-alerts";
  return {
    getSettings: (signal?: AbortSignal) =>
      request<{ settings: StockAlertSettings }>(`${base}/settings`, {
        signal,
      }),
    /** All six fields, every time. */
    putSettings: (settings: StockAlertSettings) =>
      request<{ settings: StockAlertSettings }>(`${base}/settings`, {
        method: "PUT",
        body: settings,
      }),
    summary: (signal?: AbortSignal) =>
      request<StockAlertSummary>(`${base}/summary`, { signal }),
    /** One row per pack size, the most wanted first. */
    demand: (query: StockAlertDemandQuery = {}, signal?: AbortSignal) =>
      request<PageResult<StockAlertDemandRow>>(`${base}/demand`, {
        query: query as Query,
        signal,
      }),
    list: (query: StockAlertQuery = {}, signal?: AbortSignal) =>
      request<CursorResult<StockAlert>>(base, {
        query: query as Query,
        signal,
      }),
    count: (query: StockAlertQuery = {}, signal?: AbortSignal) =>
      request<CountResult>(`${base}/count`, {
        query: query as Query,
        signal,
      }),
    /** `404 STOCK_ALERT_NOT_FOUND`. */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ alert: StockAlert }>(`${base}/${id}`, { signal }),
    /** Takes back a request that waits; any other stays as it is. */
    cancel: (id: Id, reason?: string) =>
      request<{ alert: StockAlert }>(`${base}/${id}/cancel`, {
        method: "POST",
        body: { reason },
      }),
    /** What the scheduled run does every five minutes, at once. */
    run: () =>
      request<{ run: StockAlertRun }>(`${base}/run`, { method: "POST" }),
    /**
     * Tells the customers who wait for one pack size now, also while the
     * emails do not go out by themselves. `409 STOCK_ALERT_NOT_IN_STOCK`,
     * `404 PRODUCT_VARIANT_NOT_FOUND`.
     */
    notify: (variantId: Id) =>
      request<StockAlertNotifyResult>(`${base}/variants/${variantId}/notify`, {
        method: "POST",
      }),
  };
}
