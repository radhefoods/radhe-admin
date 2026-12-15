// Section 40: automatic discounts of the retail shop.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  AutomaticDiscount,
  AutomaticDiscountInput,
  AutomaticDiscountPatch,
  AutomaticDiscountPreview,
  AutomaticDiscountQuery,
  AutomaticDiscountSaved,
  BrandChoice,
  Id,
  PageResult,
  PreviewInput,
  PreviewQuery,
} from "../types";

export function automaticDiscountsApi({ request }: SessionTransport) {
  const base = "/v1/admin/automatic-discounts";
  return {
    /** Newest first, by page; `q` searches the name. */
    list: (query: AutomaticDiscountQuery = {}, signal?: AbortSignal) =>
      request<PageResult<AutomaticDiscount>>(base, {
        query: query as Query,
        signal,
      }),
    get: (id: Id, signal?: AbortSignal) =>
      request<{ automaticDiscount: AutomaticDiscount }>(`${base}/${id}`, {
        signal,
      }),
    /** The prices of the shop follow at once: `prices` says how many changed. */
    create: (input: AutomaticDiscountInput) =>
      request<AutomaticDiscountSaved>(base, { method: "POST", body: input }),
    /** Any field; a list that is sent replaces the list that was there; `isActive` switches the rule. */
    update: (id: Id, input: AutomaticDiscountPatch) =>
      request<AutomaticDiscountSaved>(`${base}/${id}`, {
        method: "PATCH",
        body: input,
      }),
    /** Always possible: the prices go back, orders keep what was paid. */
    remove: (id: Id) => request<void>(`${base}/${id}`, { method: "DELETE" }),
    /** The brands of the catalogue, by name: the choices of a rule and of a discount code. */
    brands: (signal?: AbortSignal) =>
      request<{ items: BrandChoice[] }>(`${base}/brands`, { signal }),
    /** What a rule would do, before it is saved. Nothing is saved. */
    preview: (
      input: PreviewInput,
      query: PreviewQuery = {},
      signal?: AbortSignal,
    ) =>
      request<AutomaticDiscountPreview>(`${base}/preview`, {
        method: "POST",
        body: input,
        query: query as Query,
        signal,
      }),
    /** The same answer, for the rule as it is saved. */
    previewOf: (id: Id, query: PreviewQuery = {}, signal?: AbortSignal) =>
      request<AutomaticDiscountPreview>(`${base}/${id}/preview`, {
        query: query as Query,
        signal,
      }),
  };
}
