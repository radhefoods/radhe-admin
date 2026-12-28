// Section 41: the newsletter. The long version is
// `docs/features/newsletter.md` of the API. Since 2026-12-28 a yes counts
// at once in every place: an address signed up without a sign-in is
// subscribed from that moment and gets one notice by email. (From
// 2026-12-26 until then it got a link and was `pending` until the link
// was used.) The list holds everybody who said yes, each
// once: the addresses without an account, and the customers whose news
// are on or were switched off again (4). Every yes leaves a proof record
// (`…/consents`), which nothing can change.

import type {
  AdminRef,
  CursorQuery,
  Id,
  IsoDateTime,
  Locale,
  PageQuery,
  SortParam,
} from "./common";

/** What the API accepts for `q` of the list: the beginning of the address. */
export const NEWSLETTER_RULES = {
  searchMin: 2,
  searchMax: 100,
  /** `q` of the consent records: the beginning of the address. */
  consentSearchMax: 254,
  /** How long a `pending` request waits before it deletes itself. */
  pendingDays: 7,
} as const;

/** The setting, replaced as a whole. On from the start. */
export interface NewsletterSettings {
  /** Whether the shop takes sign-ups. Off: who is subscribed stays subscribed. */
  enabled: boolean;
}

/**
 * `pending`: the address waits for its confirmation link. Only a request
 * of 2026-12-26 to 2026-12-28 that still waits: no sign-up makes one any
 * more. Addresses only: a customer is never pending. It gets nothing and
 * deletes itself after 7 days.
 */
export const NEWSLETTER_STATUSES = [
  "pending",
  "subscribed",
  "unsubscribed",
] as const;
export type NewsletterStatus = (typeof NEWSLETTER_STATUSES)[number];

/**
 * Where the yes was given: the footer of the shop, the profile of an
 * account, and since 2026-12-26 the box at checkout and at sign-up.
 */
export type NewsletterSource =
  "footer" | "profile" | "checkout" | "registration";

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
  /**
   * The addresses without an account, by status. `pending` since
   * 2026-12-26: they are not in `recipients`.
   */
  subscribers: Record<"subscribed" | "unsubscribed", number> & {
    pending?: number;
  };
  /** The customers who switched the news on in their account. */
  customers: number;
  /** How many an announcement by email reaches: both together. */
  recipients: number;
  /** The same recipients by subscription source. */
  sources: Record<SubscriptionSource, number>;
  /** The consent records by status (since 2026-12-26). */
  consents?: Record<NewsletterConsentStatus, number>;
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
   * What was recorded with the yes. `ip` and `userAgent` are `null` where
   * they were not kept. `confirmedAt`: when the link of a confirmation
   * email was used (only a yes of 2026-12-26 to 2026-12-28 given without
   * a sign-in); `null` for every other yes.
   */
  consent: {
    source: NewsletterSource;
    at: IsoDateTime;
    ip: string | null;
    userAgent: string | null;
    confirmedAt?: IsoDateTime | null;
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

// --- Consent records (since 2026-12-26) ---------------------------------------

/** `active`: the yes is in force. `withdrawn`: it was taken back. */
export const NEWSLETTER_CONSENT_STATUSES = ["active", "withdrawn"] as const;
export type NewsletterConsentStatus =
  (typeof NEWSLETTER_CONSENT_STATUSES)[number];

/** Where the box was ticked. */
export type NewsletterConsentPlace =
  "footer" | "checkout" | "registration" | "profile";

/**
 * How the yes was given: `account` (signed in to the account of the
 * address), `single_opt_in` (since 2026-12-28: without a sign-in and
 * without a confirmation link; the address got the notice),
 * `double_opt_in` (the link of a confirmation email, 2026-12-26 to
 * 2026-12-28), `recorded_earlier` (a yes of before 2026-12-26, taken over
 * as it was recorded then).
 */
export type NewsletterConsentProof =
  "account" | "single_opt_in" | "double_opt_in" | "recorded_earlier";

/** How a yes ended; `null` while it is in force. */
export type NewsletterConsentWithdrawnBy =
  "link" | "profile" | "admin" | "account_closed";

export interface NewsletterConsentWording {
  version: number;
  /**
   * The heading above the box, since version 3 of 2026-12-28; `null` on
   * older records, absent in the answer of an older API.
   */
  label?: string | null;
  text: string;
}

/** What a yes said before it was renewed to newer words. */
export interface NewsletterConsentEarlier {
  wording: NewsletterConsentWording | null;
  place: NewsletterConsentPlace;
  proof: NewsletterConsentProof;
  givenAt: IsoDateTime;
}

/**
 * The proof of one yes to news (`GET /newsletter/consents`). Read only:
 * nothing here can be changed, the records are the proof. Kept while the
 * yes is in force and three years after it ended, counted from the end of
 * that calendar year.
 */
export interface NewsletterConsent {
  id: Id;
  email: string;
  /** The account, when the address has one. */
  customerId: Id | null;
  status: NewsletterConsentStatus;
  place: NewsletterConsentPlace;
  proof: NewsletterConsentProof;
  /** Whether the person was signed in to the account of the address. */
  signedIn: boolean;
  locale: Locale;
  /**
   * The words beside the box in the language shown, their version and the
   * heading above the box; `null` on a yes of before 2026-12-26.
   */
  wording: NewsletterConsentWording | null;
  /**
   * Since 2026-12-28: `true` for every record that is in force, whichever
   * words it was given to. The panel shows nothing of it: it says nothing
   * new.
   */
  coversCartReminders: boolean;
  /**
   * Since 2026-12-27: what the yes said before the person agreed to newer
   * words, the oldest first. Empty on a yes that was never renewed.
   */
  earlier: NewsletterConsentEarlier[];
  givenAt: IsoDateTime;
  ip: string | null;
  userAgent: string | null;
  /** When and from where the link was used (`double_opt_in`). */
  confirmedAt: IsoDateTime | null;
  confirmedIp: string | null;
  confirmedUserAgent: string | null;
  withdrawnAt: IsoDateTime | null;
  withdrawnBy: NewsletterConsentWithdrawnBy | null;
  /** Set with `withdrawnBy: "admin"`. */
  withdrawnByAdmin: AdminRef | null;
  /**
   * When a withdrawn record deletes itself: 1 January, three years after
   * the end of the year of the withdrawal. `null` while active.
   */
  deleteAfter: IsoDateTime | null;
  createdAt: IsoDateTime;
}

/** The filters of the consent records. */
export interface NewsletterConsentFilters {
  status?: NewsletterConsentStatus;
  /** The beginning of the address; up to 254 characters. */
  q?: string;
  /** The records of one customer account. */
  customerId?: Id;
}

export interface NewsletterConsentQuery
  extends NewsletterConsentFilters, PageQuery {}
