// Section 43: declarations of withdrawal. A customer declares in the shop
// ("Vertrag widerrufen"), without signing in, to withdraw from a contract.
// The API keeps the declaration as written and links it to an order when
// the order number and the email address are those of one order. The panel
// reads the declarations and links the others by hand. Nothing about an
// order changes with any of it.

import type { AdminRef, CursorQuery, Id, IsoDateTime, Locale } from "./common";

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
}

export interface WithdrawalFilters {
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
