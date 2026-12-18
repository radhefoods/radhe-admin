import type { SortOption } from "@/components/data/filter-bar";
import type {
  Locale,
  NewsletterSortField,
  NewsletterSource,
  NewsletterSubscriber,
  NewsletterSummary,
  SortParam,
} from "@/lib/api/types";
import { LOCALE_LABEL, plural } from "@/lib/format/names";

// The words of the newsletter page (41). Every number comes from the API;
// nothing is counted here.

/** Where an address signed up. */
export const SOURCE_LABEL: Record<NewsletterSource, string> = {
  footer: "Footer",
};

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
 * How an address unsubscribed: by the link of an email, or by an admin.
 * `null` where the API names no way.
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
    case "admin":
      return subscriber.unsubscribedByAdmin
        ? `By ${subscriber.unsubscribedByAdmin.name}`
        : "By an admin";
    default:
      return null;
  }
}
