// Section 41: the newsletter for visitors of the shop.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CountResult,
  CursorResult,
  Id,
  NewsletterSettings,
  NewsletterSubscriber,
  NewsletterSubscriberFilters,
  NewsletterSubscriberQuery,
  NewsletterSummary,
} from "../types";

export function newsletterApi({ request }: SessionTransport) {
  const base = "/v1/admin/newsletter";
  return {
    getSettings: (signal?: AbortSignal) =>
      request<{ settings: NewsletterSettings }>(`${base}/settings`, {
        signal,
      }),
    /** The whole setting, every time. */
    putSettings: (settings: NewsletterSettings) =>
      request<{ settings: NewsletterSettings }>(`${base}/settings`, {
        method: "PUT",
        body: settings,
      }),
    summary: (signal?: AbortSignal) =>
      request<NewsletterSummary>(`${base}/summary`, { signal }),
    /** The addresses without an account, newest first unless sorted. */
    subscribers: (
      query: NewsletterSubscriberQuery = {},
      signal?: AbortSignal,
    ) =>
      request<CursorResult<NewsletterSubscriber>>(`${base}/subscribers`, {
        query: query as Query,
        signal,
      }),
    count: (query: NewsletterSubscriberFilters = {}, signal?: AbortSignal) =>
      request<CountResult>(`${base}/subscribers/count`, {
        query: query as Query,
        signal,
      }),
    /** `404 NEWSLETTER_SUBSCRIBER_NOT_FOUND`. */
    subscriber: (id: Id, signal?: AbortSignal) =>
      request<{ subscriber: NewsletterSubscriber }>(
        `${base}/subscribers/${id}`,
        { signal },
      ),
    /** An address that is unsubscribed already stays as it is. */
    unsubscribe: (id: Id) =>
      request<{ subscriber: NewsletterSubscriber }>(
        `${base}/subscribers/${id}/unsubscribe`,
        { method: "POST" },
      ),
    /** `204`: the record and its consent are gone for good. */
    remove: (id: Id) =>
      request<void>(`${base}/subscribers/${id}`, { method: "DELETE" }),
  };
}
