// Sections 31, 51 and 52: the supplier's file (upload, preview, history,
// the lines that wait, the supplier price changes, the lists of an upload),
// the price rule and the pricing of a product
// (docs/reference/backend/supplier-import.md).
// Reading needs `catalog.read`, writing `catalog.manage`.

import type { SessionTransport } from "../session";
import type {
  Id,
  ProductPricing,
  SupplierItem,
  SupplierItemCounts,
  SupplierItemPatch,
  SupplierItemQuery,
  SupplierItemResolution,
  SupplierPriceChange,
  SupplierPriceChangePage,
  SupplierPriceChangeQuery,
  SupplierPriceChangeStatus,
  SupplyImport,
  SupplyImportInput,
  SupplyReport,
  SupplyRevertResult,
  SupplySettings,
  SupplyTask,
  SupplyTaskPage,
  SupplyTaskQuery,
  SupplySettingsInput,
  SupplySettingsResult,
} from "../types";

export function supplyApi({ request }: SessionTransport) {
  const base = "/v1/admin/supply";
  return {
    /** The price rule of the shop, the safety buffer, the brand list, the check before activation. */
    getSettings: (signal?: AbortSignal) =>
      request<{ settings: SupplySettings }>(`${base}/settings`, { signal }),
    /**
     * `safetyUnits` and `pricing` every time; `brands` and `publishCheck`
     * left out stay as they are. The calculated prices are calculated again
     * only when a value of `pricing` changed: `repriced` says how many
     * changed, and is 0 otherwise.
     */
    putSettings: (input: SupplySettingsInput) =>
      request<SupplySettingsResult>(`${base}/settings`, {
        method: "PUT",
        body: input,
      }),
    /** How the price of each pack size of a product comes about. */
    productPricing: (productId: Id, signal?: AbortSignal) =>
      request<ProductPricing>(`${base}/products/${productId}/pricing`, {
        signal,
      }),

    /**
     * What an upload of the supplier's file would do. Writes nothing. It can
     * take a while for a few thousand rows: the request has no time limit
     * and is never sent again by itself.
     */
    previewImport: (input: SupplyImportInput, signal?: AbortSignal) =>
      request<SupplyReport>(`${base}/import/preview`, {
        method: "POST",
        body: input,
        signal,
      }),
    /** The upload itself, with the same body: the report with `applied: true`. */
    runImport: (input: SupplyImportInput) =>
      request<SupplyReport>(`${base}/import`, { method: "POST", body: input }),
    /** The last 60 uploads, newest first. */
    imports: (signal?: AbortSignal) =>
      request<{ items: SupplyImport[] }>(`${base}/imports`, { signal }),
    /** Takes the newest upload back, once. No body. */
    revertImport: (id: Id) =>
      request<SupplyRevertResult>(`${base}/imports/${id}/revert`, {
        method: "POST",
      }),

    /** The supplier price changes, newest first, with the totals of both statuses. */
    priceChanges: (
      query: SupplierPriceChangeQuery = {},
      signal?: AbortSignal,
    ) =>
      request<SupplierPriceChangePage>(`${base}/price-changes`, {
        query: { ...query },
        signal,
      }),
    /** Sets the status of one entry and nothing else; answers the entry. */
    setPriceChangeStatus: (id: Id, status: SupplierPriceChangeStatus) =>
      request<SupplierPriceChange>(`${base}/price-changes/${id}`, {
        method: "PATCH",
        body: { status },
      }),

    /**
     * The lists of an upload (52): its new products, the products back in
     * stock, the missing products and the missing buying prices, newest
     * first, with the counts of the kind and the upload asked for.
     */
    tasks: (query: SupplyTaskQuery = {}, signal?: AbortSignal) =>
      request<SupplyTaskPage>(`${base}/tasks`, {
        query: { ...query },
        signal,
      }),
    /** Sets the status of one entry and nothing else; answers the entry. */
    setTaskStatus: (id: Id, status: SupplierPriceChangeStatus) =>
      request<SupplyTask>(`${base}/tasks/${id}`, {
        method: "PATCH",
        body: { status },
      }),

    /** How many lines wait, and why. */
    itemCounts: (signal?: AbortSignal) =>
      request<SupplierItemCounts>(`${base}/items/counts`, { signal }),
    /** The lines of the supplier's file, newest first. */
    items: (query: SupplierItemQuery = {}, signal?: AbortSignal) =>
      request<{ items: SupplierItem[]; nextCursor: string | null }>(
        `${base}/items`,
        { query: { ...query }, signal },
      ),
    /** Fills in what a line does not say; `null` removes a value. Answers the line. */
    updateItem: (id: Id, patch: SupplierItemPatch) =>
      request<SupplierItem>(`${base}/items/${id}`, {
        method: "PATCH",
        body: patch,
      }),
    /** Decides what a waiting line is: a new draft, or a pack size the shop has. */
    resolveItem: (id: Id, resolution: SupplierItemResolution) =>
      request<SupplierItem>(`${base}/items/${id}/resolve`, {
        method: "POST",
        body: resolution,
      }),
  };
}
