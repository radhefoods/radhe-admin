// Section 41: the newsletter. The long version is
// `docs/features/newsletter.md` of the API. A visitor signs up in the
// footer of the shop with an email address and is subscribed at once: no
// account, no confirmation email. The list holds everybody who said yes,
// each once: these addresses, and the customers whose news are on or were
// switched off again (4).

import type {
  AdminRef,
  CursorQuery,
  Id,
  IsoDateTime,
  Locale,
  SortParam,
} from "./common";

/** What the API accepts for `q` of the list: the beginning of the address. */
export const NEWSLETTER_RULES = {
  searchMin: 2,
  searchMax: 100,
} as const;

/** The setting, replaced as a whole. On from the start. */
export interface NewsletterSettings {
  /** Whether the shop takes sign-ups. Off: who is subscribed stays subscribed. */
  enabled: boolean;
}

export const NEWSLETTER_STATUSES = ["subscribed", "unsubscribed"] as const;
export type NewsletterStatus = (typeof NEWSLETTER_STATUSES)[number];

/** Where the yes was given: the footer of the shop, or the profile of an account. */
export type NewsletterSource = "footer" | "profile";

/**
 * How the yes was given, recorded with it. `signed_in`: by a customer who
 * was signed in to the account of the address. `guest`: without a sign-in.
 * `unknown`: a yes from before 2026-12-20 where it cannot be told any more.
 */
export const SUBSCRIPTION_SOURCES = ["signed_in", "guest", "unknown"] as const;
export type SubscriptionSource = (typeof SUBSCRIPTION_SOURCES)[number];

/**
 * `link`: the unsubscribe link of an email. `admin`: an admin. `profile`:
 * the customer, in the profile.
 */
export type NewsletterUnsubscribedBy = "link" | "admin" | "profile";

/** `GET /newsletter/summary`. */
export interface NewsletterSummary {
  enabled: boolean;
  /** The addresses without an account, by status. */
  subscribers: Record<NewsletterStatus, number>;
  /** The customers who switched the news on in their account. */
  customers: number;
  /** How many an announcement by email reaches: both together. */
  recipients: number;
  /** The same recipients by subscription source. */
  sources: Record<SubscriptionSource, number>;
}

/**
 * An entry of the list, for the admin: an address without an account, or a
 * customer whose news are on or were switched off again.
 */
export interface NewsletterSubscriber {
  /** Of the address record; for a customer, the id of the customer. */
  id: Id;
  /** Trimmed and in lower case. */
  email: string;
  /** The language of the emails. */
  locale: Locale;
  status: NewsletterStatus;
  subscriptionSource: SubscriptionSource;
  /**
   * Set when the entry is a customer account, for a link to the customer;
   * `null` for an address without an account.
   */
  customer: { id: Id; name: string | null } | null;
  source: NewsletterSource;
  /** The yes in force, or the last one. */
  subscribedAt: IsoDateTime;
  /**
   * All there is to show for the yes. `ip` and `userAgent` are `null`
   * where they were not kept.
   */
  consent: {
    source: NewsletterSource;
    at: IsoDateTime;
    ip: string | null;
    userAgent: string | null;
  };
  unsubscribedAt: IsoDateTime | null;
  /** `null` while subscribed, and for a customer who said no before 2026-12-20. */
  unsubscribedBy: NewsletterUnsubscribedBy | null;
  unsubscribedByAdmin: AdminRef | null;
  /** For an address its first sign-up; for a customer the account. */
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export type NewsletterSortField =
  "createdAt" | "subscribedAt" | "email" | "status";

/** The filters of the list and of its count. */
export interface NewsletterSubscriberFilters {
  status?: NewsletterStatus;
  /** Without it: all. */
  subscriptionSource?: SubscriptionSource;
  locale?: Locale;
  /** The beginning of the address, at least 2 characters. */
  q?: string;
}

export interface NewsletterSubscriberQuery
  extends NewsletterSubscriberFilters, CursorQuery {
  /** The latest yes first (`subscribedAt:desc`) without it. */
  sort?: SortParam<NewsletterSortField>;
}
