"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  BillingInvoiceCheckQuery,
  BillingShopOrderFilters,
  Id,
} from "@/lib/api/types";

// The webshop in the books (40; billing.md, section 7): the paid orders
// matched to their documents, the invoice check, and the cancellation
// invoice of an order that was cancelled before 2026-12-17.

export function useShopOrders(filters: BillingShopOrderFilters) {
  return useQuery({
    queryKey: queryKeys.billing.shopOrders(filters),
    queryFn: ({ signal }) => api.billing.shopOrders(filters, signal),
    placeholderData: keepPreviousData,
  });
}

/** The invoices of the shop against § 14 UStG. Asked only while its tab is open. */
export function useInvoiceCheck(
  query: BillingInvoiceCheckQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.billing.invoiceCheck(query),
    queryFn: ({ signal }) => api.billing.invoiceCheck(query, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Issues the Stornorechnung of a shop order: the area, the shop's invoices and the order follow. */
export function useIssueShopCancellationInvoice() {
  return useMutation({
    mutationFn: (orderId: Id) =>
      api.billing.issueShopCancellationInvoice(orderId),
    meta: { invalidates: invalidation.billingShop, silent: true },
  });
}
