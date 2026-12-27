// Section 43: declarations of withdrawal. A customer declares in the shop
// ("Vertrag widerrufen"), without signing in, to withdraw from a contract.
// The API keeps the declaration as written and links it to an order when
// the order number and the email address are those of one order. The panel
// reads the declarations and links the others by hand. Since 2026-12-26
// (43.1) the shop decides each one: it accepts the withdrawal and settles
// it by cancelling the order, by a return, or by hand; or it says why
// there is no right of withdrawal. Receiving and linking change nothing
// about an order; only an acceptance does, in the way the admin chooses.

import type { AdminRef, CursorQuery, Id, IsoDateTime, Locale } from "./common";
import type { OrderStatus } from "./orders";
import type { PaymentStatus } from "./payments";
import type { ReturnStatus } from "./returns";

/**
 * `received`: it arrived and the shop has not decided (a record of before
 * 2026-12-26 counts as this). `accepted`: recognised, the settlement is
 * under way. `rejected`: no right of withdrawal, with the reason.
 * `completed`: accepted and settled.
 */
export const WITHDRAWAL_STATUSES = [
  "received",
  "accepted",
  "rejected",
  "completed",
] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

/**
 * How an accepted withdrawal is settled. `order_cancelled`: the order is
 * cancelled as the button of the order view does it. `return`: a return
 * is opened for the goods, approved from the start. `manual`: nothing
 * else changes; the admin completes the declaration by hand.
 */
export const WITHDRAWAL_SETTLEMENTS = [
  "order_cancelled",
  "return",
  "manual",
] as const;
export type WithdrawalSettlement = (typeof WITHDRAWAL_SETTLEMENTS)[number];

/** Why there is no right of withdrawal; `other` needs a note to the customer. */
export const WITHDRAWAL_REJECTION_REASONS = [
  "period_expired",
  "excluded_goods",
  "order_not_found",
  "not_a_consumer_contract",
  "other",
] as const;
export type WithdrawalRejectionReason =
  (typeof WITHDRAWAL_REJECTION_REASONS)[number];

/** What the API accepts for the notes of a decision. */
export const WITHDRAWAL_RULES = { noteMax: 2000 } as const;

/** What the shop decided; `null` on the declaration while it waits. */
export interface WithdrawalDecision {
  outcome: "accepted" | "rejected";
  at: IsoDateTime;
  /** `null` when that admin is gone. */
  byAdmin: AdminRef | null;
  /** Rejected: why. */
  reason: WithdrawalRejectionReason | null;
  /** What the customer was told with it. */
  note: string | null;
  /** Accepted: how it is settled. */
  settlement: WithdrawalSettlement | null;
  /** The return that was opened for the goods (`settlement: "return"`). */
  return: { id: Id; returnNumber: string | null } | null;
}

/**
 * The dates the law attaches to a withdrawal, as days `YYYY-MM-DD` in the
 * calendar of the shop. An aid, not a verdict: public holidays and the
 * question of excepted goods are not checked.
 */
export interface WithdrawalAssessment {
  /** `null`: not delivered, or no order is linked. */
  deliveredOn: string | null;
  /** 14 days from delivery; `null` before delivery: the period has not begun. */
  periodEndsOn: string | null;
  /** 12 months and 14 days from delivery: the end without a proper instruction. */
  longStopOn: string | null;
  /** Arrived within the 14 days; `true` before delivery; `null` without an order. */
  inTime: boolean | null;
  receivedOn: string;
  /** Until when the customer sends the goods back. */
  returnDueOn: string;
  /** Until when the shop pays back. */
  refundDueOn: string;
}

/** `automatic`: by what the customer wrote. `manual`: by an admin. */
export const WITHDRAWAL_LINK_KINDS = ["automatic", "manual"] as const;
export type WithdrawalLinkKind = (typeof WITHDRAWAL_LINK_KINDS)[number];

/** The order a declaration belongs to. */
export interface WithdrawalOrder {
  /** The order, for the link to its page. */
  id: Id;
  /** `RF-1084` */
  orderNumber: string;
  how: WithdrawalLinkKind;
  /** Who linked it by hand; `null` for `automatic`, or when that admin is gone. */
  linkedByAdmin: AdminRef | null;
  /** When it was linked: for `automatic`, the time of receipt. */
  linkedAt: IsoDateTime;
}

export interface Withdrawal {
  id: Id;
  /** As the customer wrote it. */
  name: string;
  /** As the customer wrote it: it may name no order, or another one than `order`. */
  orderNumber: string;
  email: string;
  /** Which goods, in the customer's words, with their line breaks; `null`: not said. */
  items: string | null;
  /** The language of the confirmation of receipt. */
  locale: Locale;
  /** When the declaration reached the server. */
  receivedAt: IsoDateTime;
  /** `null`: no order was found and none was linked. */
  order: WithdrawalOrder | null;
  /**
   * Since 2026-12-26. An API from before answers none of the five: the
   * declaration then counts as `received`.
   */
  status?: WithdrawalStatus;
  /** `null` while the declaration waits. */
  decision?: WithdrawalDecision | null;
  completedAt?: IsoDateTime | null;
  /** Who completed it by hand; `null` when it completed itself. */
  completedByAdmin?: AdminRef | null;
  /** For the panel only: never reaches the customer. */
  internalNote?: string | null;
}

/** One declaration (`GET /withdrawals/{id}`, and the answer of every action). */
export interface WithdrawalDetail extends Withdrawal {
  /** How the linked order stands; `null` without an order. */
  orderState?: {
    orderStatus: OrderStatus;
    paymentStatus: PaymentStatus;
    deliveredAt: IsoDateTime | null;
  } | null;
  /** How the return of the withdrawal stands; `null` without one. */
  returnState?: {
    id: Id;
    returnNumber: string;
    status: ReturnStatus;
    completedAt: IsoDateTime | null;
  } | null;
  assessment?: WithdrawalAssessment;
  /** Which ways of settling an acceptance are open, as the order stands. */
  possible?: {
    /** Undecided, and the order can still be cancelled. */
    cancelOrder: boolean;
    /** Undecided, the order is delivered and units are left to take back. */
    openReturn: boolean;
  };
}

/** `POST /withdrawals/{id}/accept`. */
export interface WithdrawalAcceptInput {
  settlement: WithdrawalSettlement;
  /** Only with `return`; left out: every unit the customer still has. */
  items?: { variantId: Id; quantity: number }[];
  /** To the customer, in the email of the decision; up to 2000 characters. */
  note?: string;
  /** For the panel only; up to 2000 characters. */
  internalNote?: string;
}

/** `POST /withdrawals/{id}/reject`. `note` is required with `other`. */
export interface WithdrawalRejectInput {
  reason: WithdrawalRejectionReason;
  note?: string;
  internalNote?: string;
}

/** `POST /withdrawals/{id}/complete`. */
export interface WithdrawalCompleteInput {
  internalNote?: string;
}

export interface WithdrawalFilters {
  /** `received`: the ones that wait for a decision. */
  status?: WithdrawalStatus;
  /** The declarations of one order; `linked` is ignored with it. */
  orderId?: Id;
  /** `false`: the declarations without an order. `true`: the others. */
  linked?: boolean;
  /** The declarations that named this address: the whole address. */
  email?: string;
}

export interface WithdrawalQuery extends WithdrawalFilters, CursorQuery {}

/** `PUT /withdrawals/{id}/order`: the id of the order, or `null` to take a link made by hand away. */
export interface WithdrawalLinkInput {
  orderId: Id | null;
}
