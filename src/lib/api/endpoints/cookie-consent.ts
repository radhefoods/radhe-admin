// Section 46: cookie consent. The settings of the cookie banner, how
// visitors decided, and the decisions recorded under one consent ID.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CookieConsentInput,
  CookieConsentRecord,
  CookieConsentSettings,
  CookieConsentStats,
  CookieStatsQuery,
} from "../types";

export function cookieConsentApi({ request }: SessionTransport) {
  const base = "/v1/admin/cookie-consent";
  return {
    /** Needs `settings.read`. */
    get: (signal?: AbortSignal) =>
      request<{ cookieConsent: CookieConsentSettings }>(base, { signal }),
    /**
     * Any part, and `askAgain: true`; what is left out stays. Needs
     * `settings.manage`. The version is raised when a kind that was off is
     * switched on, and with `askAgain`.
     */
    put: (input: CookieConsentInput) =>
      request<{ cookieConsent: CookieConsentSettings }>(base, {
        method: "PUT",
        body: input,
      }),
    /** Needs `analytics.read`. The ranges of the analytics tab. */
    stats: (query: CookieStatsQuery = {}, signal?: AbortSignal) =>
      request<CookieConsentStats>(`${base}/stats`, {
        query: query as Query,
        signal,
      }),
    /**
     * Every decision under one consent ID, the newest first. Needs
     * `settings.read`. `404 COOKIE_CONSENT_NOT_FOUND` when there is none;
     * `400 VALIDATION_FAILED` for an id that is no UUID.
     */
    records: (consentId: string, signal?: AbortSignal) =>
      request<{ items: CookieConsentRecord[] }>(`${base}/records`, {
        query: { consentId },
        signal,
      }),
  };
}
