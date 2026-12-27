import type { Route } from "next";
import type { FilterOption } from "@/components/data/filter-bar";
import type {
  Id,
  Withdrawal,
  WithdrawalAssessment,
  WithdrawalDetail,
  WithdrawalOrder,
  WithdrawalRejectionReason,
  WithdrawalSettlement,
  WithdrawalStatus,
} from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";
import { routes, withQuery } from "@/lib/routes";

// The words of the declarations of withdrawal (43), and the small rules
// behind the list and its buttons.

/** Where a declaration is: `received` for a record of before 2026-12-26. */
export function statusOf(
  withdrawal: Pick<Withdrawal, "status">,
): WithdrawalStatus {
  return withdrawal.status ?? "received";
}

/** The list with the details of one declaration open: the link of a card or a tag. */
export function withdrawalRoute(id: Id): Route {
  return withQuery(routes.withdrawals, { withdrawal: id });
}

/** The three ways to settle an accepted withdrawal, as the dialog names them. */
export const SETTLEMENT_LABEL: Record<WithdrawalSettlement, string> = {
  order_cancelled: "Cancel the order",
  return: "Open a return",
  manual: "Settle by hand",
};

/** What each way does, under its name. */
export const SETTLEMENT_TEXT: Record<WithdrawalSettlement, string> = {
  order_cancelled:
    "The order is cancelled as with the button of the order page: the units go back to the stock, and what was paid waits for the refund you decide there. The withdrawal completes itself when nothing paid is left on the order.",
  return:
    "A return is opened for the goods, approved from the start and not bound to the return window. The customer gets the email of an approved return as well. The withdrawal completes itself when that return is completed.",
  manual:
    "Nothing else changes, for example for a parcel that was refused at the door. You mark the withdrawal as completed yourself.",
};

/** How an accepted withdrawal was settled, in the details. */
export const SETTLED_BY: Record<WithdrawalSettlement, string> = {
  order_cancelled: "The order was cancelled",
  return: "A return was opened",
  manual: "By hand",
};

/** Why there is no right of withdrawal. */
export const REJECTION_REASON_LABEL: Record<WithdrawalRejectionReason, string> =
  {
    period_expired: "Period expired",
    excluded_goods: "Goods excluded from withdrawal",
    order_not_found: "Order not found",
    not_a_consumer_contract: "Not a consumer contract",
    other: "Other",
  };

/** What the customer reads for each reason, said under the choice. */
export const REJECTION_REASON_TEXT: Record<WithdrawalRejectionReason, string> =
  {
    period_expired:
      "The customer reads that the 14 days had ended when the declaration arrived.",
    excluded_goods:
      "The customer reads that the law provides no right of withdrawal for these goods (§ 312g (2) BGB).",
    order_not_found:
      "The customer reads that no order belongs to what was written.",
    not_a_consumer_contract:
      "The customer reads that the order was not placed as a consumer.",
    other: "The customer reads only your note: write why.",
  };

/** What stands under the dates: they are an aid, never the decision. */
export const ASSESSMENT_NOTE =
  "Public holidays and excluded goods are not checked: the decision is yours.";

/**
 * "In time", in words and with a tone, so that it is never told by the
 * colour alone. `null`: without an order nothing can be said.
 */
export function inTimeOf(assessment: Pick<WithdrawalAssessment, "inTime">): {
  label: string;
  tone: "success" | "danger" | "neutral";
  text: string;
} {
  if (assessment.inTime === true) {
    return {
      label: "Yes",
      tone: "success",
      text: "The declaration arrived within the 14 days, or before the delivery.",
    };
  }
  if (assessment.inTime === false) {
    return {
      label: "No",
      tone: "danger",
      text: "The declaration arrived after the 14 days.",
    };
  }
  return {
    label: "Unknown",
    tone: "neutral",
    text: "No order is linked, so the period cannot be told.",
  };
}

/**
 * What an accepted withdrawal waits for: a return or the refund of the
 * cancelled order completes it by itself; one settled by hand is
 * completed with the button.
 */
export function waitsFor(
  withdrawal: Pick<WithdrawalDetail, "decision" | "returnState" | "order">,
): string | null {
  const settlement = withdrawal.decision?.settlement;
  if (settlement === "return") {
    const number =
      withdrawal.returnState?.returnNumber ??
      withdrawal.decision?.return?.returnNumber;
    return `Completes by itself when ${number ? `return ${number}` : "the return"} is completed.`;
  }
  if (settlement === "order_cancelled") {
    return `Completes by itself when nothing paid is left on the cancelled order${withdrawal.order ? ` ${withdrawal.order.orderNumber}` : ""}: refund it on the page of the order.`;
  }
  if (settlement === "manual") {
    return "Settled by hand: mark it as completed when the goods are back or never left, and the money went back.";
  }
  return null;
}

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
  "The customer was sent a confirmation of receipt. Receiving a declaration changes nothing about this order; only accepting it does, in the way you choose.";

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

/**
 * What a manual link can do next. An automatic one is fixed, and so is
 * every link once the declaration is decided.
 */
export function linkActions(
  withdrawal: Pick<Withdrawal, "order" | "status">,
): "link" | "change" | "fixed" {
  if (statusOf(withdrawal) !== "received") return "fixed";
  if (!withdrawal.order) return "link";
  return withdrawal.order.how === "manual" ? "change" : "fixed";
}
