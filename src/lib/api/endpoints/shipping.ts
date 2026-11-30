// Section 34: box-based shipping. The rules themselves are a group of the
// shop settings (`PUT /settings/shipping`, endpoints/shop.ts).

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  ShippingPreview,
  ShippingPreviewInput,
  ShippingWeightInput,
  ShippingWeightList,
  ShippingWeightQuery,
} from "../types";

export function shippingApi({ request }: SessionTransport) {
  const base = "/v1/admin/shipping";
  return {
    /** One row per pack size with its weight, and the counts. Needs `catalog.read`. */
    weights: (query: ShippingWeightQuery = {}, signal?: AbortSignal) =>
      request<ShippingWeightList>(`${base}/weights`, {
        query: query as Query,
        signal,
      }),
    /** 1 to 500 pack sizes, each once; all are written, or none. Needs `catalog.manage`. */
    setWeights: (items: ShippingWeightInput[]) =>
      request<{ updated: number }>(`${base}/weights`, {
        method: "PUT",
        body: { items },
      }),
    /** The delivery of an order made up, under the saved rules or the ones sent. Needs `settings.read`. */
    preview: (input: ShippingPreviewInput, signal?: AbortSignal) =>
      request<ShippingPreview>(`${base}/preview`, {
        method: "POST",
        body: input,
        signal,
      }),
  };
}
