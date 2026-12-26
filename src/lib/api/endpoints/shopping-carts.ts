// Section 47: Shopping Carts. One list for every view, one cart in full,
// the figures of a period, and the periods of the module.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CartAnalytics,
  CartAnalyticsQuery,
  CartListResult,
  CartQuery,
  Id,
  ShoppingCartDetail,
  ShoppingCartSettings,
} from "../types";

export function shoppingCartsApi({ request }: SessionTransport) {
  const base = "/v1/admin/shopping-carts";
  return {
    /**
     * The recorded carts, the last changed first. `status` narrows to what
     * a cart counts as now; left out, all carts. `counts` comes with the
     * first page. `400 ANALYTICS_RANGE_INVALID` for `from` without `to`.
     */
    list: (query: CartQuery = {}, signal?: AbortSignal) =>
      request<CartListResult>(base, { query: query as Query, signal }),
    /** `404 SHOPPING_CART_NOT_FOUND`: not recorded, or deleted when its time was up. */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ cart: ShoppingCartDetail }>(`${base}/${id}`, { signal }),
    /** The carts created in a period, by what they count as now. */
    analytics: (query: CartAnalyticsQuery = {}, signal?: AbortSignal) =>
      request<CartAnalytics>(`${base}/analytics`, {
        query: query as Query,
        signal,
      }),
    /** Needs `carts.read`. */
    settings: (signal?: AbortSignal) =>
      request<{ shoppingCarts: ShoppingCartSettings }>(`${base}/settings`, {
        signal,
      }),
    /**
     * Any part; what is left out stays. Needs `settings.manage`.
     * `400 VALIDATION_FAILED` when the periods contradict each other.
     */
    putSettings: (input: Partial<ShoppingCartSettings>) =>
      request<{ shoppingCarts: ShoppingCartSettings }>(`${base}/settings`, {
        method: "PUT",
        body: input,
      }),
  };
}
