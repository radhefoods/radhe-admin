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
  BillingCancelInput,
  BillingConvertInput,
  BillingCorrectInput,
  BillingCustomerType,
  BillingDocumentFilters,
  BillingDocumentInput,
  BillingDocumentResult,
  BillingIssueInput,
  BillingPaymentInput,
  BillingPreviewInput,
  BillingQuoteStatusInput,
  BillingReminderInput,
  BillingSendInput,
  Id,
  Locale,
} from "@/lib/api/types";

// Documents of billing (40): every read and every change. A change makes
// the whole area stale (a payment moves the dashboard, the VAT return and
// the register), and the answer of a call on one document is put where its
// page reads it, so the page shows the answer without asking again.

const META = { invalidates: invalidation.billing, silent: true } as const;

/** The settings of billing: the VAT rates and the defaults of the forms. */
export function useBillingSettings() {
  return useQuery({
    queryKey: queryKeys.billing.settings(),
    queryFn: ({ signal }) => api.billing.settings(signal),
    staleTime: 5 * 60_000,
  });
}

export function useBillingDocuments(filters: BillingDocumentFilters) {
  return useQuery({
    queryKey: queryKeys.billing.documents(filters),
    queryFn: ({ signal }) => api.billing.documents(filters, signal),
    placeholderData: keepPreviousData,
  });
}

/** One document with its payments, corrections, follow-ups and files. */
export function useBillingDocument(id: Id, enabled = true) {
  return useQuery({
    queryKey: queryKeys.billing.document(id),
    queryFn: ({ signal }) => api.billing.document(id, signal),
    enabled,
  });
}

/** Who a document is written to: contacts of billing, then customers of the webshop. */
export function useContactLookup(q: string, minLength = 2) {
  const text = q.trim();
  return useQuery({
    queryKey: queryKeys.billingLookup.contacts(text),
    queryFn: ({ signal }) => api.billing.lookupContacts(text, signal),
    enabled: text.length >= minLength,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

/** Lines to pick: the webshop at its price for the customer type, wholesale without a price. */
export function useProductLookup(
  q: string,
  customerType: BillingCustomerType,
  language: Locale,
  enabled: boolean,
) {
  const text = q.trim();
  return useQuery({
    queryKey: queryKeys.billingLookup.products(text, customerType, language),
    queryFn: ({ signal }) =>
      api.billing.lookupProducts({ q: text, customerType, language }, signal),
    enabled: enabled && text.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

/**
 * The bill of what the form holds, worked out by the API. `null`: nothing
 * to work out yet. The last bill stays on the screen while the next one is
 * on its way; `keys` are the form lines the answer's lines stand for, kept
 * with the answer so that a line total is never shown at another line.
 */
export function useBillingPreview(
  asked: { input: BillingPreviewInput; keys: string[] } | null,
) {
  return useQuery({
    queryKey: [
      ...queryKeys.billingLookup.preview(asked?.input ?? null),
      asked?.keys ?? [],
    ],
    queryFn: async ({ signal }) => {
      if (!asked) throw new Error("Nothing to preview");
      return {
        preview: await api.billing.preview(asked.input, signal),
        keys: asked.keys,
      };
    },
    enabled: asked !== null,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  });
}

/** Puts the answer of a call on one document where its page reads it. */
function useKeep() {
  const client = useQueryClient();
  return (result: BillingDocumentResult) => {
    client.setQueryData(queryKeys.billing.document(result.document.id), result);
  };
}

export function useCreateDocument() {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingDocumentInput) =>
      api.billing.createDocument(input),
    onSuccess: keep,
    meta: META,
  });
}

export function useUpdateDocument(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingDocumentInput) =>
      api.billing.updateDocument(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useRemoveDocument(id: Id) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.billing.removeDocument(id),
    onSuccess: () => {
      // The page of the draft is left: its record is not asked for again.
      client.removeQueries({ queryKey: queryKeys.billing.document(id) });
    },
    meta: META,
  });
}

export function useIssueDocument(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingIssueInput) =>
      api.billing.issueDocument(id, input),
    onSuccess: keep,
    meta: META,
  });
}

/** The answer is the new draft. */
export function useConvertDocument(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingConvertInput) =>
      api.billing.convertDocument(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useQuoteStatus(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingQuoteStatusInput) =>
      api.billing.setQuoteStatus(id, input),
    onSuccess: keep,
    meta: META,
  });
}

/** The answer is the cancellation invoice. */
export function useCancelDocument(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingCancelInput) =>
      api.billing.cancelDocument(id, input),
    onSuccess: keep,
    meta: META,
  });
}

/** The answer is the invoice correction. */
export function useCorrectDocument(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingCorrectInput) =>
      api.billing.correctDocument(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useRecordPayment(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingPaymentInput) =>
      api.billing.recordPayment(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useVoidPayment() {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: { paymentId: Id; reason: string }) =>
      api.billing.voidPayment(input.paymentId, { reason: input.reason }),
    onSuccess: keep,
    meta: META,
  });
}

export function useWriteReminder(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingReminderInput) =>
      api.billing.writeReminder(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useSendDocument(id: Id) {
  const keep = useKeep();
  return useMutation({
    mutationFn: (input: BillingSendInput) =>
      api.billing.sendDocument(id, input),
    onSuccess: keep,
    meta: META,
  });
}

/** After a refusal that says the document changed underneath: load it again. */
export function useReloadDocument(id: Id) {
  const client = useQueryClient();
  return () =>
    client.invalidateQueries({ queryKey: queryKeys.billing.document(id) });
}
