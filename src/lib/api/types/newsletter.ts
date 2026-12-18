// Section 41: the newsletter for visitors. The long version is
// `docs/features/newsletter.md` of the API. A visitor signs up in the
// footer of the shop with an email address and is subscribed at once: no
// account, no confirmation email. These are the addresses without an
// account; a customer who switched the news on is a customer (4).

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

/** Where an address signed up. */
export type NewsletterSource = "footer";

/** `link`: the unsubscribe link of an email. `admin`: an admin. */
export type NewsletterUnsubscribedBy = "link" | "admin";

/** `GET /newsletter/summary`. */
export interface NewsletterSummary {
  enabled: boolean;
  /** The addresses without an account, by status. */
  subscribers: Record<NewsletterStatus, number>;
  /** The customers who switched the news on in their account. */
  customers: number;
  /** How many an announcement by email reaches: both together. */
  recipients: number;
}

/** An address that gets the news without an account, for the admin. */
export interface NewsletterSubscriber {
  id: Id;
  /** Trimmed and in lower case. */
  email: string;
  /** The language of the emails. */
  locale: Locale;
  status: NewsletterStatus;
  source: NewsletterSource;
  /** The sign-up in force. */
  subscribedAt: IsoDateTime;
  /** All there is to show for the yes: no email confirmed the address. */
  consent: {
    source: NewsletterSource;
    at: IsoDateTime;
    ip: string | null;
    userAgent: string | null;
  };
  unsubscribedAt: IsoDateTime | null;
  unsubscribedBy: NewsletterUnsubscribedBy | null;
  unsubscribedByAdmin: AdminRef | null;
  /** The first sign-up of the address. */
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export type NewsletterSortField =
  "createdAt" | "subscribedAt" | "email" | "status";

/** The filters of the list and of its count. */
export interface NewsletterSubscriberFilters {
  status?: NewsletterStatus;
  locale?: Locale;
  /** The beginning of the address, at least 2 characters. */
  q?: string;
}

export interface NewsletterSubscriberQuery
  extends NewsletterSubscriberFilters, CursorQuery {
  /** Newest first without it. */
  sort?: SortParam<NewsletterSortField>;
}
