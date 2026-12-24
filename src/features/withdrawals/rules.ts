import type { FilterOption } from "@/components/data/filter-bar";
import type { Withdrawal, WithdrawalOrder } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";

// The words of the declarations of withdrawal (43), and the small rules
// behind the list and its buttons.

/** The filter of the list: the declarations without an order, or the others. */
export const LINK_FILTERS = ["without", "with"] as const;
export type LinkFilter = (typeof LINK_FILTERS)[number];

export const LINK_FILTER_OPTIONS: readonly FilterOption<LinkFilter>[] = [
  { value: "without", label: "Without an order" },
  { value: "with", label: "With an order" },
];

/** `linked` of the API: `false` for the ones without an order, `true` for the others. */
export function linkedOf(filter: LinkFilter | undefined): boolean | undefined {
  return filter === undefined ? undefined : filter === "with";
}

/** Whether a text is a whole email address: the API takes nothing less (`email`). */
export function isEmailAddress(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) && text.length <= 254;
}

/** "Linked automatically", or "Linked by Nisha Patel on 24 Dec 2026, 14:05". */
export function linkedHow(order: WithdrawalOrder): string {
  if (order.how === "automatic") return "Linked automatically";
  return `Linked by ${order.linkedByAdmin?.name ?? "an admin"} on ${formatDateTime(order.linkedAt)}`;
}

/** What the order page says under the declarations: the card informs. */
export const NOTHING_CHANGED =
  "The customer was sent a confirmation of receipt. Nothing about this order was changed.";

/** Why a declaration has no order, in the list and in its details. */
export const NO_ORDER_FOUND =
  "No order has this order number together with this email address: a slip in the number, or the declaration came from another address.";

/** What a link does: said where a link is made, changed or removed. */
export const LINK_CHANGES_NOTHING =
  "A link only says which order the declaration belongs to. No email is sent, and nothing about an order changes.";

/** The name of a declaration in a toast or a question: who, and what they wrote. */
export function declarationOf(
  withdrawal: Pick<Withdrawal, "name" | "orderNumber">,
): string {
  return `${withdrawal.name} · ${withdrawal.orderNumber}`;
}

/** What a manual link can do next; an automatic one is fixed. */
export function linkActions(
  withdrawal: Pick<Withdrawal, "order">,
): "link" | "change" | "fixed" {
  if (!withdrawal.order) return "link";
  return withdrawal.order.how === "manual" ? "change" : "fixed";
}
