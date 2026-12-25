"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  ComposedEmail,
  ComposedEmailInput,
  EmailComposerSettingsInput,
  EmailFilters,
  EmailImage,
  EmailQuery,
  Id,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/** How many emails one request brings (the API's default; it allows 1 to 100). */
const PAGE_SIZE = 25;
/** The card of a customer shows the newest few; the list has the rest. */
export const CUSTOMER_EMAILS = 5;
/** How many customers a search for a recipient offers. */
const SEARCH_ROWS = 8;

/**
 * The senders, the signature and the limits (`GET /emails/settings`). The
 * API asks for `notifications.read`, also from the settings page.
 */
export function useEmailSettings() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.emails.settings,
    queryFn: async ({ signal }) => (await api.emails.settings(signal)).settings,
    enabled: can("notifications.read"),
  });
}

/** Saves the senders and the signature as a whole (`PUT /emails/settings`). */
export function useSaveEmailSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: EmailComposerSettingsInput) =>
      (await api.emails.putSettings(input)).settings,
    onSuccess: (settings) => {
      client.setQueryData(queryKeys.emails.settings, settings);
    },
    // A draft names its sender and shows the signature of the settings.
    meta: { invalidates: [queryKeys.emails.all], silent: true },
  });
}

/** Drafts or sent emails, by cursor: "load more". */
export function useEmails(filters: EmailFilters, sort: EmailQuery["sort"]) {
  const query: EmailQuery = { ...filters, sort, limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: [...queryKeys.emails.list(query), "pages"] as const,
    queryFn: ({ pageParam, signal }) =>
      api.emails.list({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/** How many emails the filters match (`GET /emails/count`). */
export function useEmailCount(filters: EmailFilters) {
  return useQuery({
    queryKey: queryKeys.emails.count(filters),
    queryFn: ({ signal }) => api.emails.count(filters, signal),
    placeholderData: keepPreviousData,
  });
}

/** The newest emails that were sent to one customer, for the profile. */
export function useCustomerEmails(customerId: Id, enabled = true) {
  const query: EmailQuery = {
    customerId,
    status: "sent",
    sort: "sentAt:desc",
    limit: CUSTOMER_EMAILS,
  };
  return useQuery({
    queryKey: queryKeys.emails.list(query),
    queryFn: ({ signal }) => api.emails.list(query, signal),
    enabled,
  });
}

export function useEmail(id: Id) {
  return useQuery({
    queryKey: queryKeys.emails.detail(id),
    queryFn: async ({ signal }) => (await api.emails.get(id, signal)).email,
  });
}

/** Starts a draft (`POST /emails`), empty or to the recipients given. */
export function useCreateEmail() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: ComposedEmailInput = {}) =>
      (await api.emails.create(input)).email,
    onSuccess: (email) => {
      client.setQueryData(queryKeys.emails.detail(email.id), email);
    },
    meta: { invalidates: invalidation.email, silent: true },
  });
}

/**
 * What every change of a draft shares: the answer is the draft as it is
 * now and the page takes it over; an email that is no draft any more, or
 * is gone, is read again.
 */
function useDraftChange<V>(
  id: Id,
  change: (input: V) => Promise<ComposedEmail>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (email) => {
      client.setQueryData(queryKeys.emails.detail(id), email);
    },
    onError: (error) => {
      if (hasErrorCode(error, "EMAIL_NOT_DRAFT", "EMAIL_NOT_FOUND")) {
        void client.invalidateQueries({ queryKey: queryKeys.emails.all });
      }
    },
    meta: { invalidates: invalidation.email, silent: true },
  });
}

/** Saves a draft (`PATCH /emails/{id}`). */
export function useSaveEmail(id: Id) {
  return useDraftChange(
    id,
    async (input: ComposedEmailInput) =>
      (await api.emails.update(id, input)).email,
  );
}

/** Attaches files to a draft; `onProgress` hears how far the upload is. */
export function useAttachFiles(id: Id) {
  return useDraftChange(
    id,
    async ({
      files,
      onProgress,
    }: {
      files: readonly File[];
      onProgress?: (fraction: number) => void;
    }) => (await api.emails.attach(id, files, onProgress)).email,
  );
}

export function useDetachFile(id: Id) {
  return useDraftChange(
    id,
    async (attachmentId: Id) =>
      (await api.emails.detach(id, attachmentId)).email,
  );
}

/**
 * Stores a picture for the text of a draft. The draft the page holds
 * learns of it, so that the editor may show the address.
 */
export function useAddEmailImage(id: Id) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<EmailImage> =>
      (await api.emails.addImage(id, file)).image,
    onSuccess: (image) => {
      client.setQueryData(
        queryKeys.emails.detail(id),
        (email: ComposedEmail | undefined) =>
          email && !email.images.some((entry) => entry.id === image.id)
            ? { ...email, images: [...email.images, image] }
            : email,
      );
    },
    meta: { silent: true },
  });
}

/** The finished email as its readers get it; asked for anew every time. */
export function useLoadEmailPreview(id: Id) {
  return useMutation({
    mutationFn: async () => (await api.emails.preview(id)).preview,
    meta: { silent: true },
  });
}

/** The same for a sent email, whose text is fixed. */
export function useEmailPreview(id: Id) {
  return useQuery({
    queryKey: queryKeys.emails.preview(id),
    queryFn: async ({ signal }) =>
      (await api.emails.preview(id, signal)).preview,
  });
}

/** Sends the email to one address at once, outside the queue. */
export function useTestEmail(id: Id) {
  return useMutation({
    mutationFn: async (to?: string) => (await api.emails.test(id, to)).test,
    meta: { silent: true },
  });
}

/** Fixes the email and queues its messages (`POST /emails/{id}/send`). */
export function useSendEmail(id: Id) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.emails.send(id)).email,
    onSuccess: (email) => {
      client.setQueryData(queryKeys.emails.detail(id), email);
      client.removeQueries({ queryKey: queryKeys.emails.preview(id) });
    },
    onError: (error) => {
      // Not what the page showed: read again what the API has.
      if (
        hasErrorCode(
          error,
          "EMAIL_NOT_DRAFT",
          "EMAIL_NOT_FOUND",
          "EMAIL_NOT_READY",
          "EMAIL_MARKETING_CONSENT_MISSING",
          "CONFLICT",
        )
      ) {
        void client.invalidateQueries({
          queryKey: queryKeys.emails.detail(id),
        });
      }
    },
    meta: { invalidates: invalidation.emailSent, silent: true },
  });
}

/** Discards a draft with its files (`DELETE /emails/{id}`). */
export function useDiscardEmail(id: Id) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.emails.discard(id),
    onSuccess: () => {
      client.removeQueries({ queryKey: queryKeys.emails.detail(id) });
    },
    meta: { invalidates: invalidation.email, silent: true },
  });
}

/**
 * Customers whose name, address or phone begins with the words typed
 * (`GET /customers?q=`), for the recipients of an email.
 */
export function useCustomerSearch(q: string) {
  const can = useCan();
  const words = q.trim();
  return useQuery({
    queryKey: [...queryKeys.customers.all, "recipient-search", words] as const,
    queryFn: async ({ signal }) =>
      (await api.customers.list({ q: words, limit: SEARCH_ROWS }, signal))
        .items,
    enabled: can("customers.read") && words.length >= 2 && words.length <= 100,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}
