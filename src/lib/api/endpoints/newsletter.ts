// Section 41: the newsletter for visitors of the shop.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CountResult,
  CursorResult,
  Id,
  NewsletterConsent,
  NewsletterConsentQuery,
  NewsletterSettings,
  NewsletterSubscriber,
  NewsletterSubscriberFilters,
  NewsletterSubscriberQuery,
  NewsletterSummary,
  PageResult,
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
    /**
     * Everybody who said yes, each once: the addresses without an account
     * and the customers. The latest yes first unless sorted.
     */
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
    /**
     * For a customer the news of the account are switched off. A pending
     * request is deleted (the answer still says `unsubscribed`). Who is
     * unsubscribed already stays as it is. News that wait in the queue for
     * the address are cancelled.
     */
    unsubscribe: (id: Id) =>
      request<{ subscriber: NewsletterSubscriber }>(
        `${base}/subscribers/${id}/unsubscribe`,
        { method: "POST" },
      ),
    /**
     * `204`: the address record is gone for good. Its consent record is
     * withdrawn (`admin`) and kept for its three years.
     * `409 NEWSLETTER_SUBSCRIBER_IS_CUSTOMER` for a customer entry.
     */
    remove: (id: Id) =>
      request<void>(`${base}/subscribers/${id}`, { method: "DELETE" }),
    /**
     * The proof of every yes to news, newest first, in pages. Read only.
     * `customerId` narrows it to one account.
     */
    consents: (query: NewsletterConsentQuery = {}, signal?: AbortSignal) =>
      request<PageResult<NewsletterConsent>>(`${base}/consents`, {
        query: query as Query,
        signal,
      }),
    /** `404 NEWSLETTER_SUBSCRIBER_NOT_FOUND`. */
    consent: (id: Id, signal?: AbortSignal) =>
      request<{ consent: NewsletterConsent }>(`${base}/consents/${id}`, {
        signal,
      }),
  };
}
