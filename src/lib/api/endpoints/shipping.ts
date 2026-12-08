// Section 34: box-based shipping. The rules themselves are a group of the
// shop settings (`PUT /settings/shipping`, endpoints/shop.ts).

import type { SessionTransport } from "../session";
import type { ShippingPreview, ShippingPreviewInput } from "../types";

export function shippingApi({ request }: SessionTransport) {
  const base = "/v1/admin/shipping";
  return {
    /** The delivery of an order made up, under the saved rules or the ones sent. Needs `settings.read`. */
    preview: (input: ShippingPreviewInput, signal?: AbortSignal) =>
      request<ShippingPreview>(`${base}/preview`, {
        method: "POST",
        body: input,
        signal,
      }),
  };
}
