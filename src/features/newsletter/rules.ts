import type { FilterOption, SortOption } from "@/components/data/filter-bar";
import type {
  Locale,
  NewsletterConsent,
  NewsletterConsentPlace,
  NewsletterConsentProof,
  NewsletterSortField,
  NewsletterSource,
  NewsletterSubscriber,
  NewsletterSummary,
  SortParam,
  SubscriptionSource,
} from "@/lib/api/types";
import type { Tone } from "@/lib/status";
import { LOCALE_LABEL, plural } from "@/lib/format/names";

// The words of the newsletter page (41). Every number comes from the API;
// nothing is counted here.

/** Where the yes was given: the box in the footer, at checkout, at sign-up, or the switch of the profile. */
export const SOURCE_LABEL: Record<
  NewsletterSource | NewsletterConsentPlace,
  string
> = {
  footer: "Footer",
  checkout: "Checkout",
  registration: "Sign-up",
  profile: "Profile",
};

/** How the yes of a consent record was given. */
export const PROOF_LABEL: Record<NewsletterConsentProof, string> = {
  account: "Signed in",
  single_opt_in: "Subscribed without a confirmation link",
  double_opt_in: "Confirmed by email link",
  recorded_earlier: "Recorded before 26 Dec 2026",
};

/** What each proof means, for the details of a record. */
export const PROOF_MEANING: Record<NewsletterConsentProof, string> = {
  account:
    "The person was signed in to the account of the address, which was confirmed by a code when the account was made.",
  single_opt_in:
    "The person was not signed in and no confirmation link was sent. The address got a notice by email that it is subscribed, with an unsubscribe link.",
  double_opt_in:
    "The person used the link of the confirmation email that was sent to the address.",
  recorded_earlier:
    "A yes of before 26 Dec 2026, taken over as it was recorded then. No email confirmed the address.",
};

/**
 * How a yes ended: by the unsubscribe link of an email, the switch of the
 * profile, an admin, or with the account. `null` while it is in force.
 */
export function withdrawnHow(
  consent: Pick<NewsletterConsent, "withdrawnBy" | "withdrawnByAdmin">,
): string | null {
  switch (consent.withdrawnBy) {
    case "link":
      return "By the link in an email";
    case "profile":
      return "In the profile";
    case "admin":
      return consent.withdrawnByAdmin
        ? `By ${consent.withdrawnByAdmin.name}`
        : "By an admin";
    case "account_closed":
      return "The account was closed";
    default:
      return null;
  }
}

/**
 * What stands for "Confirmed on" where no link was used (`confirmedAt` is
 * `null`): a yes given signed in needs none; any other was never
 * confirmed by email, which is said as it is.
 */
export function unconfirmedText(
  subscriber: Pick<NewsletterSubscriber, "subscriptionSource" | "status">,
): string {
  if (subscriber.status === "pending") return "Not yet: the link was not used";
  return subscriber.subscriptionSource === "signed_in"
    ? "Not needed: given while signed in to the account"
    : "Not confirmed by email";
}

/**
 * How the yes was given (`subscriptionSource`), as a tag. `unknown` is a
 * yes from before the source was kept: quiet, with a hint.
 */
export const SUBSCRIPTION_SOURCE: Record<
  SubscriptionSource,
  { label: string; tone: Tone; hint: string; quiet?: boolean }
> = {
  signed_in: {
    label: "Signed in",
    tone: "moving",
    hint: "Subscribed while signed in to the account of this address",
  },
  guest: {
    label: "Guest",
    tone: "neutral",
    hint: "Subscribed without signing in",
  },
  unknown: {
    label: "Unknown",
    tone: "neutral",
    hint: "Subscribed before the source was recorded",
    quiet: true,
  },
};

/**
 * The filter "Subscription source". "All subscribers" sends no parameter
 * and is what the list shows while nothing is chosen.
 */
export const SUBSCRIPTION_SOURCE_FILTERS = ["signed_in", "guest"] as const;
export type SubscriptionSourceFilter =
  (typeof SUBSCRIPTION_SOURCE_FILTERS)[number];
export const ALL_SUBSCRIBERS = "all";
export const SUBSCRIPTION_SOURCE_OPTIONS: FilterOption<
  SubscriptionSourceFilter | typeof ALL_SUBSCRIBERS
>[] = [
  { value: ALL_SUBSCRIBERS, label: "All subscribers" },
  { value: "signed_in", label: "Signed-in subscribers" },
  { value: "guest", label: "Guest subscribers" },
];

export const LANGUAGE_OPTIONS: { value: Locale; label: string }[] = [
  { value: "en", label: LOCALE_LABEL.en },
  { value: "de", label: LOCALE_LABEL.de },
];

/** The orders of the list (41). Without one the API sorts newest first. */
export const SORTS: readonly SortOption<SortParam<NewsletterSortField>>[] = [
  { value: "subscribedAt:desc", label: "Date, newest first" },
  { value: "subscribedAt:asc", label: "Date, oldest first" },
  { value: "email:asc", label: "Address, A to Z" },
  { value: "email:desc", label: "Address, Z to A" },
  { value: "status:asc", label: "Status, waiting first" },
  { value: "status:desc", label: "Status, unsubscribed first" },
];
export const SORT_VALUES = SORTS.map((option) => option.value);

/**
 * The summary in one sentence, in two parts so that the page can set the
 * first one apart: who gets the announcements, and who they are.
 */
export function summaryText(summary: NewsletterSummary): {
  reach: string;
  parts: string;
} {
  const { recipients, subscribers, customers } = summary;
  return {
    reach: `${recipients === 1 ? "person gets" : "people get"} your announcements`,
    parts: `${plural(subscribers.subscribed, "newsletter subscriber")} and ${plural(customers, "customer")}.`,
  };
}

/**
 * How many addresses wait for their confirmation link, or `null` for an
 * answer without the count and while nobody waits.
 */
export function pendingText(summary: NewsletterSummary): string | null {
  const pending = summary.subscribers.pending ?? 0;
  if (pending === 0) return null;
  return `${plural(pending, "address", "addresses")} ${pending === 1 ? "waits" : "wait"} for ${pending === 1 ? "its" : "their"} confirmation and ${pending === 1 ? "gets" : "get"} nothing yet.`;
}

/**
 * The recipients by subscription source, as the API counts them: "12
 * signed in, 7 guests". `unknown` is left out while it is 0.
 */
export function sourcesText(sources: NewsletterSummary["sources"]): string {
  const parts = [
    `${sources.signed_in.toLocaleString("en")} signed in`,
    plural(sources.guest, "guest"),
  ];
  if (sources.unknown > 0) {
    parts.push(`${sources.unknown.toLocaleString("en")} unknown`);
  }
  return parts.join(", ");
}

/**
 * How somebody unsubscribed: by the link of an email, in the profile, or
 * by an admin. `null` where the API names no way: a customer who said no
 * before it was kept.
 */
export function unsubscribedHow(
  subscriber: Pick<
    NewsletterSubscriber,
    "unsubscribedBy" | "unsubscribedByAdmin"
  >,
): string | null {
  switch (subscriber.unsubscribedBy) {
    case "link":
      return "By the link in an email";
    case "profile":
      return "In the profile";
    case "admin":
      return subscriber.unsubscribedByAdmin
        ? `By ${subscriber.unsubscribedByAdmin.name}`
        : "By an admin";
    default:
      return null;
  }
}
