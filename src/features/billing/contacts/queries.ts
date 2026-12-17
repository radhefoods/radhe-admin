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
  BillingContact,
  BillingContactFilters,
  BillingContactInput,
  BillingVatIdCheckInput,
  Id,
} from "@/lib/api/types";

// The contacts of billing (40; billing.md, section 3): every read and every
// change. A change answers the contact itself, so its page shows the answer
// at once; the lists of the area are loaded again.

const META = { invalidates: invalidation.billing, silent: true } as const;

export function useBillingContacts(filters: BillingContactFilters) {
  return useQuery({
    queryKey: queryKeys.billing.contacts(filters),
    queryFn: ({ signal }) => api.billing.contacts(filters, signal),
    placeholderData: keepPreviousData,
  });
}

export function useBillingContact(id: Id | undefined) {
  return useQuery({
    queryKey: queryKeys.billing.contact(id ?? ""),
    queryFn: ({ signal }) => api.billing.contact(id ?? "", signal),
    enabled: Boolean(id),
  });
}

/** Puts the contact a change answered where its page reads it. */
function useKeepContact() {
  const client = useQueryClient();
  return (contact: BillingContact) =>
    client.setQueryData(queryKeys.billing.contact(contact.id), contact);
}

export function useCreateBillingContact() {
  const keep = useKeepContact();
  return useMutation({
    mutationFn: (input: BillingContactInput) =>
      api.billing.createContact(input),
    onSuccess: keep,
    meta: META,
  });
}

export function useUpdateBillingContact() {
  const keep = useKeepContact();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: BillingContactInput }) =>
      api.billing.updateContact(id, input),
    onSuccess: keep,
    meta: META,
  });
}

export function useArchiveBillingContact() {
  const keep = useKeepContact();
  return useMutation({
    mutationFn: (id: Id) => api.billing.archiveContact(id),
    onSuccess: keep,
    meta: META,
  });
}

export function useRestoreBillingContact() {
  const keep = useKeepContact();
  return useMutation({
    mutationFn: (id: Id) => api.billing.restoreContact(id),
    onSuccess: keep,
    meta: META,
  });
}

/** Asks the EU about the VAT ID, or records a confirmation by hand. */
export function useCheckBillingVatId() {
  const keep = useKeepContact();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input?: BillingVatIdCheckInput }) =>
      api.billing.checkVatId(id, input),
    onSuccess: keep,
    meta: META,
  });
}
