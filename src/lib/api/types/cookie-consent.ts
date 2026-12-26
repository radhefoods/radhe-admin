// Section 46: cookie consent. The API holds what the cookie banner of the
// shop asks (four kinds, their names and texts), keeps every decision of a
// visitor as its proof, and counts them. docs/features/cookie-consent.md.

import type { AnalyticsQuery, AnalyticsRange } from "./analytics";
import type { IsoDateTime, Locale } from "./common";

/** The kinds a visitor can refuse. `required` is no choice: always on. */
export const COOKIE_CATEGORIES = [
  "personalization",
  "marketing",
  "analytics",
] as const;
export type CookieCategory = (typeof COOKIE_CATEGORIES)[number];

/** A text of the banner; the German one falls back to English. */
export interface CookieText {
  en: string;
  de?: string;
}

export interface CookieCategoryText {
  title: CookieText;
  description: CookieText;
}

export interface CookieCategorySettings extends CookieCategoryText {
  /** Off: the banner does not offer this kind, and it counts as refused. */
  enabled: boolean;
}

/** `GET` and `PUT /cookie-consent`. */
export interface CookieConsentSettings {
  /** Off: the shop shows no banner and uses required cookies only. */
  enabled: boolean;
  /** Raised when every visitor is asked again. It cannot be set. */
  version: number;
  /** 1 to 730. */
  renewAfterDays: number;
  /** 30 to 3650. */
  keepRecordsDays: number;
  required: CookieCategoryText;
  categories: Record<CookieCategory, CookieCategorySettings>;
}

/** What `PUT` takes: any part; an empty `de` removes the German text. */
export interface CookieConsentInput {
  enabled?: boolean;
  renewAfterDays?: number;
  keepRecordsDays?: number;
  required?: Partial<CookieCategoryText>;
  categories?: Partial<Record<CookieCategory, Partial<CookieCategorySettings>>>;
  /** Every visitor is asked again, whatever they chose before. */
  askAgain?: true;
}

export interface CookieShare {
  count: number;
  /** Percent of the visitors, one decimal. */
  share: number;
}

/** `GET /cookie-consent/stats`: how visitors decided in a period. */
export interface CookieConsentStats {
  range: AnalyticsRange;
  /** Browsers that decided in the period; one that decided twice counts once. */
  visitors: number;
  decisions: number;
  /** By the last button a visitor pressed. */
  actions: {
    acceptAll: CookieShare;
    declineAll: CookieShare;
    custom: CookieShare;
  };
  /** Visitors whose last decision allows the kind. */
  categories: Record<CookieCategory, CookieShare>;
}

export type CookieStatsQuery = Pick<AnalyticsQuery, "range" | "from" | "to">;

export type CookieAction = "accept_all" | "decline_all" | "custom";

/** One decision under a consent ID: the proof. */
export interface CookieConsentRecord {
  consentId: string;
  version: number;
  action: CookieAction | (string & {});
  choices: { required: true } & Record<CookieCategory, boolean>;
  decidedAt: IsoDateTime;
  /** When the choice is asked again by its age. */
  expiresAt: IsoDateTime;
  /** `false`: the shop asks again (another version, or too old). */
  valid: boolean;
  /** Where the button was. */
  source: "banner" | "preferences" | (string & {});
  locale: Locale | (string & {});
  /** The newest decision is the one that counts. */
  latest: boolean;
}
