"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  BillingContactFilters,
  BillingContactRole,
  BillingEntryFilters,
  BillingEntryInput,
  BillingEntryPaymentInput,
  BillingEntryResult,
  Id,
} from "@/lib/api/types";

// Expenses and other income (40; billing.md, sections 5 and 6): every read
// and every change. A change makes the whole area stale (an entry moves
// the dashboard, the VAT return and the reports), and the answer of a call
// on one entry is put where its page reads it.

const META = { invalidates: invalidation.billing, silent: true } as const;

/** Nothing of the area changes with a file that belongs to no entry yet. */
const QUIET = { silent: true } as const;

export function useBillingEntries(filters: BillingEntryFilters) {
  return useQuery({
    queryKey: queryKeys.billing.entries(filters),
    queryFn: ({ signal }) => api.billing.entries(filters, signal),
    placeholderData: keepPreviousData,
  });
}

/** One entry with its receipts. */
export function useBillingEntry(id: Id | undefined) {
  return useQuery({
    queryKey: queryKeys.billing.entry(id ?? ""),
    queryFn: ({ signal }) => api.billing.entry(id ?? "", signal),
    enabled: Boolean(id),
  });
}

/**
 * The contacts that match what was typed: with `role`, those of that role
 * only. The lookup of the document form finds customers only, so the
 * supplier of an expense is asked from the list of contacts itself
 * (`GET contacts?role=supplier&q=`).
 */
export function usePartySearch(q: string, role?: BillingContactRole) {
  const text = q.trim();
  const filters: BillingContactFilters = { role, q: text, limit: 8 };
  return useQuery({
    queryKey: queryKeys.billing.contacts(filters),
    queryFn: ({ signal }) => api.billing.contacts(filters, signal),
    enabled: text.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

/** Puts the entry a change answered where its page reads it. */
function useKeepEntry() {
  const client = useQueryClient();
  return (result: BillingEntryResult) =>
    client.setQueryData(queryKeys.billing.entry(result.entry.id), result);
}

export function useCreateBillingEntry() {
  const keep = useKeepEntry();
  return useMutation({
    mutationFn: (input: BillingEntryInput) => api.billing.createEntry(input),
    onSuccess: keep,
    meta: META,
  });
}

export function useUpdateBillingEntry() {
  const keep = useKeepEntry();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: BillingEntryInput }) =>
      api.billing.updateEntry(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useVoidBillingEntry() {
  const keep = useKeepEntry();
  return useMutation({
    mutationFn: ({ id, reason }: { id: Id; reason: string }) =>
      api.billing.voidEntry(id, { reason }),
    onSuccess: keep,
    meta: META,
  });
}

export function useRecordEntryPayment() {
  const keep = useKeepEntry();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: BillingEntryPaymentInput }) =>
      api.billing.recordEntryPayment(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useVoidEntryPayment() {
  const keep = useKeepEntry();
  return useMutation({
    mutationFn: ({
      id,
      paymentId,
      reason,
    }: {
      id: Id;
      paymentId: Id;
      reason: string;
    }) => api.billing.voidEntryPayment(id, paymentId, { reason }),
    onSuccess: keep,
    meta: META,
  });
}

/** Stores a receipt in the archive; its id goes into `fileIds` of the entry. */
export function useUploadBillingFile() {
  return useMutation({
    mutationFn: (file: File) => api.billing.uploadFile(file),
    meta: QUIET,
  });
}

/** Takes away a receipt that was uploaded and belongs to no entry yet. */
export function useRemoveBillingFile() {
  return useMutation({
    mutationFn: (id: Id) => api.billing.removeFile(id),
    meta: QUIET,
  });
}

/** Reads an electronic invoice; the answer fills the form of an expense. */
export function useReadEInvoice() {
  return useMutation({
    mutationFn: (file: File) => api.billing.readEInvoice(file),
    meta: QUIET,
  });
}
