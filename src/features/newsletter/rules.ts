import type { FilterOption, SortOption } from "@/components/data/filter-bar";
import type {
  Locale,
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

/** Where the yes was given. */
export const SOURCE_LABEL: Record<NewsletterSource, string> = {
  footer: "Footer",
  profile: "Profile",
};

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
  { value: "status:asc", label: "Subscribed first" },
  { value: "status:desc", label: "Unsubscribed first" },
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
