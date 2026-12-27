"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  CursorResult,
  Id,
  NewsletterConsent,
  NewsletterConsentQuery,
  NewsletterSettings,
  NewsletterSubscriber,
  NewsletterSubscriberFilters,
  NewsletterSubscriberQuery,
} from "@/lib/api/types";

/** How many addresses one request brings (the API's default; it allows 1 to 100). */
const PAGE_SIZE = 25;

type Pages = InfiniteData<CursorResult<NewsletterSubscriber>>;

export function useNewsletterSettings() {
  return useQuery({
    queryKey: queryKeys.newsletter.settings,
    queryFn: async ({ signal }) =>
      (await api.newsletter.getSettings(signal)).settings,
  });
}

/**
 * `PUT` replaces the whole setting; the answer is what the API keeps. The
 * summary repeats `enabled`.
 */
export function useSaveNewsletterSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (settings: NewsletterSettings) =>
      (await api.newsletter.putSettings(settings)).settings,
    onSuccess: (settings) => {
      client.setQueryData(queryKeys.newsletter.settings, settings);
    },
    meta: { invalidates: [queryKeys.newsletter.summary], silent: true },
  });
}

/** How many get the news (`GET /newsletter/summary`). */
export function useNewsletterSummary() {
  return useQuery({
    queryKey: queryKeys.newsletter.summary,
    queryFn: ({ signal }) => api.newsletter.summary(signal),
  });
}

export type SubscriberListQuery = Omit<
  NewsletterSubscriberQuery,
  "limit" | "cursor"
>;

/** The addresses, newest first unless sorted, by cursor: "load more". */
export function useSubscribers(filters: SubscriberListQuery) {
  const query: NewsletterSubscriberQuery = { ...filters, limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: queryKeys.newsletter.list(query),
    queryFn: ({ pageParam, signal }) =>
      api.newsletter.subscribers({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/** How many addresses the filters match (`GET /newsletter/subscribers/count`). */
export function useSubscriberCount(filters: NewsletterSubscriberFilters) {
  return useQuery({
    queryKey: queryKeys.newsletter.count(filters),
    queryFn: ({ signal }) => api.newsletter.count(filters, signal),
    placeholderData: keepPreviousData,
  });
}

/** One address; `row` is what the list already has of it. */
export function useSubscriber(id: Id | undefined, row?: NewsletterSubscriber) {
  return useQuery({
    queryKey: queryKeys.newsletter.detail(id ?? ""),
    queryFn: async ({ signal }) =>
      (await api.newsletter.subscriber(id as Id, signal)).subscriber,
    enabled: Boolean(id),
    placeholderData: row,
  });
}

/** Rewrites the rows of every list in the cache, page by page. */
function changeRows(
  client: QueryClient,
  change: (rows: NewsletterSubscriber[]) => NewsletterSubscriber[],
) {
  client.setQueriesData<Pages>(
    { queryKey: queryKeys.newsletter.lists },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: change(page.items),
        })),
      },
  );
}

/**
 * The record is gone (`404 NEWSLETTER_SUBSCRIBER_NOT_FOUND`): the address
 * got an account or somebody deleted it. The lists and the counts are read
 * again.
 */
export function reloadIfGone(client: QueryClient, error: unknown): void {
  if (!hasErrorCode(error, "NEWSLETTER_SUBSCRIBER_NOT_FOUND")) return;
  for (const queryKey of invalidation.newsletterSubscriber) {
    void client.invalidateQueries({ queryKey });
  }
}

/**
 * Unsubscribes an address. The answer is the address as it is now, and the
 * row of the list takes it over at once; an address that was unsubscribed
 * already stays as it is. A request that waited for its confirmation
 * (`pending`) is deleted by the same call: its row leaves the list.
 */
export function useUnsubscribe() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: Id; pending: boolean }) => ({
      subscriber: (await api.newsletter.unsubscribe(input.id)).subscriber,
      pending: input.pending,
    }),
    onSuccess: ({ subscriber, pending }) => {
      if (pending) {
        // Nothing was subscribed yet: the request is gone for good.
        changeRows(client, (rows) =>
          rows.filter((row) => row.id !== subscriber.id),
        );
        client.removeQueries({
          queryKey: queryKeys.newsletter.detail(subscriber.id),
        });
        return;
      }
      client.setQueryData(
        queryKeys.newsletter.detail(subscriber.id),
        subscriber,
      );
      changeRows(client, (rows) =>
        rows.map((row) => (row.id === subscriber.id ? subscriber : row)),
      );
    },
    onError: (error) => reloadIfGone(client, error),
    meta: { invalidates: invalidation.newsletterSubscriber, silent: true },
  });
}

/**
 * Deletes an address for good. Its row leaves the list at once, and the
 * counts and the summary are read again.
 */
export function useDeleteSubscriber() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: Id) => api.newsletter.remove(id),
    onSuccess: (_nothing, id) => {
      changeRows(client, (rows) => rows.filter((row) => row.id !== id));
      client.removeQueries({ queryKey: queryKeys.newsletter.detail(id) });
    },
    onError: (error) => reloadIfGone(client, error),
    meta: { invalidates: invalidation.newsletterSubscriber, silent: true },
  });
}

// --- Consent records (read only) -------------------------------------------------

/** How many records one page of the consent records shows. */
export const CONSENT_PAGE_SIZE = 25;

/**
 * The proof of every yes to news (`GET /newsletter/consents`), newest
 * first, in pages. With `customerId`: the records of one account. There
 * is no call that changes a record.
 */
export function useNewsletterConsents(
  query: NewsletterConsentQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.newsletter.consents(query),
    queryFn: ({ signal }) => api.newsletter.consents(query, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** One record with everything of it; `row` is what the list already has. */
export function useNewsletterConsent(
  id: Id | undefined,
  row?: NewsletterConsent,
) {
  return useQuery({
    queryKey: queryKeys.newsletter.consent(id ?? ""),
    queryFn: async ({ signal }) =>
      (await api.newsletter.consent(id as Id, signal)).consent,
    enabled: Boolean(id),
    placeholderData: row,
  });
}
