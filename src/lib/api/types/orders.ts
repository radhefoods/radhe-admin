// Section 9: orders.

import type {
  AdminRef,
  Cents,
  CursorQuery,
  Id,
  IsoDateTime,
  Locale,
  SortParam,
  Translated,
  VatRate,
} from "./common";
import type { PackSize } from "./catalog";
import type { OrderDiscount } from "./discounts";
import type { OrderRewards } from "./rewards";
import type { LegalType } from "./legal";
import type { PaymentBlock, PaymentStatus } from "./payments";
import type { Grams, OrderShipping } from "./shipping";

export const ORDER_STATUSES = [
  "pending_payment",
  "confirmed",
  "processing",
  "dispatched",
  "delivered",
  "cancelled",
  "returned",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * The statuses `POST /orders/{id}/status` accepts: the forward steps and
 * `confirmed` as the step back from `processing`. A pending order is
 * confirmed by its payment, never by hand.
 */
export type SettableOrderStatus =
  "confirmed" | "processing" | "dispatched" | "delivered";

export const DELIVERY_METHODS = ["radhe_delivery", "dhl", "hermes"] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];

export const ADMIN_CANCELLATION_REASONS = [
  "customer_request",
  "product_unavailable",
  "duplicate_order",
  "suspected_misuse",
  "other",
] as const;
export type AdminCancellationReason =
  (typeof ADMIN_CANCELLATION_REASONS)[number];

export type CustomerCancellationReason =
  | "changed_mind"
  | "ordered_by_mistake"
  | "wrong_items"
  | "delivery_too_late"
  | "other";

/** The shop gave the order up: the page expired, or an item sold out. */
export type SystemCancellationReason = "payment_not_completed" | "sold_out";

export type CancellationReason =
  | AdminCancellationReason
  | CustomerCancellationReason
  | SystemCancellationReason;

export const ADJUSTMENT_REASONS = [
  "missing",
  "damaged",
  "wrong_item",
  "customer_complaint",
  "other",
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

/**
 * The customer of an order. Once the account is closed (4), `deleted` is
 * `true`, `name` is "Deleted account" and `email` is `null`.
 */
export interface OrderCustomer {
  id: Id;
  email: string | null;
  firstName?: string;
  lastName?: string;
  phone?: string;
  /** On a summary: the full name, or `null` when none was given (0.9). */
  name?: string | null;
  deleted?: boolean;
}

export interface OrderDelivery {
  method: DeliveryMethod;
  trackingNumber: string | null;
  /** The carrier's page for DHL and Hermes, `null` for Radhe delivery. */
  trackingUrl: string | null;
  dispatchedAt: IsoDateTime | null;
  deliveredAt: IsoDateTime | null;
}

/** 9.2: lists and the attention overview. */
export interface OrderSummary {
  id: Id;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  placedAt: IsoDateTime;
  customer: OrderCustomer;
  /** Ordered without an account, with an email and a token (4). */
  isGuest: boolean;
  /** The discount code the order was made with (26), else `null`. */
  discountCode: string | null;
  /** The agreed bill. */
  total: Cents;
  /** After corrections and returns: the invoiced amount minus credit notes. */
  finalTotal: Cents;
  /** What was captured. */
  paidAmount: Cents;
  currency: "EUR";
  lineCount: number;
  itemCount: number;
  city: string;
  postalCode: string;
  delivery: OrderDelivery;
}

/** One line per pack size that was bought: `variantId` is the key of corrections and return decisions. */
export interface OrderItem {
  productId: Id;
  variantId: Id;
  sku: string;
  name: Translated;
  /** "Chakki Atta (5 kg)", English, as the order has it. */
  displayName: string;
  packSize: PackSize;
  imageUrl: string | null;
  quantity: number;
  /**
   * Grams of one pack when the order was placed (34); `null` on an order
   * that paid the flat delivery fee.
   */
  unitWeight?: Grams | null;
  /**
   * The pack is sold by the piece: its pack size states no weight, so the
   * weight of the rules was counted. On an order from before 2026-12-08:
   * the pack size had no shipping weight on record.
   */
  weightEstimated?: boolean;
  unitPrice: Cents;
  /** The crossed-out price when the unit price was reduced, else `null`. */
  regularUnitPrice: Cents | null;
  lineTotal: Cents;
  vatRate: VatRate;
  vatPercent: number;
  vatAmount: Cents;
  /** Cents the discount code took off this line (26); 0 without one. */
  discountAmount: Cents;
  /** Cents the redeemed coins took off this line (30); absent on orders from before the program. */
  rewardAmount?: Cents;
  deliveredQuantity: number;
  returnedQuantity: number;
  finalLineTotal: Cents;
}

export interface VatLine {
  vatRate: VatRate;
  gross: Cents;
  net: Cents;
  vat: Cents;
}

export interface Totals {
  currency: "EUR";
  /**
   * The goods at their regular prices, before any reduction (since
   * 2026-12-26; an API from before answers none). The bill begins with it.
   */
  regularSubtotal?: Cents;
  /**
   * What reduced prices took off the regular prices, with
   * `regularSubtotal − productDiscount = subtotal`. Worked out by the API;
   * the panel takes nothing off twice.
   */
  productDiscount?: Cents;
  /** The goods at the prices they were sold at, before the discount code. */
  subtotal: Cents;
  /** What the discount code took off the goods (26); 0 without one. */
  discount: Cents;
  /** What the redeemed coins took off the goods (30); 0 without any. */
  rewards: Cents;
  deliveryFee: Cents;
  total: Cents;
  netTotal: Cents;
  vatTotal: Cents;
  vat: VatLine[];
}

export interface OrderAdjustment {
  productId: Id;
  variantId: Id;
  sku: string;
  from: number;
  to: number;
  reason: AdjustmentReason;
  note: string | null;
  adminId: Id;
  admin?: AdminRef | null;
  at: IsoDateTime;
}

/** `company`, `additionalLine` and `phone` are absent when unset. */
export interface DeliveryAddress {
  firstName: string;
  lastName: string;
  company?: string;
  street: string;
  houseNumber: string;
  additionalLine?: string;
  postalCode: string;
  city: string;
  countryCode: string;
  phone?: string;
}

/**
 * Who the invoice of an order is made out to (45). The address the customer
 * typed at the checkout has the keys of a delivery address without `phone`;
 * where the customer gave no other, it is the delivery address itself.
 */
export type BillingAddress = DeliveryAddress;

export type Actor = "customer" | "admin" | "system";

export interface OrderCancellation {
  reason: CancellationReason;
  text: string | null;
  by: Actor;
  adminId: Id | null;
  admin?: AdminRef | null;
  at: IsoDateTime;
}

/** One version of a legal text, as an order points to it. */
export interface OrderLegalVersion {
  type: LegalType;
  version: number;
  documentId: Id;
}

export interface OrderConsent {
  acceptedAt: IsoDateTime;
  /** The two texts the customer accepted at checkout: terms and privacy policy. */
  documents: OrderLegalVersion[];
  /**
   * The version of every other legal page that was in force at that moment
   * (since 2026-12-26). An order of before that day has none.
   */
  applicable?: OrderLegalVersion[];
  ip: string | null;
  userAgent: string | null;
}

/**
 * `field: "payment"` entries use `to` values `authorized`, `paid`, `failed`,
 * `credited` (a credit note was issued; `note` names it) and `refunded` (a
 * refund completed; `note` names it). `field: "delivery"`: the method
 * changed, `from` and `to` are methods.
 */
export interface OrderHistoryEntry {
  field: "order" | "payment" | "delivery";
  from: string | null;
  to: string;
  at: IsoDateTime;
  by: Actor;
  adminId: Id | null;
  admin?: AdminRef | null;
  note: string | null;
}

export interface OrderDetail extends OrderSummary {
  language: Locale;
  items: OrderItem[];
  totals: Totals;
  finalTotals: Totals;
  /** The discount code the order was made with (26), else `null`. */
  discount: OrderDiscount | null;
  /** The coins redeemed on the order (30); absent or `null` without any. */
  rewards?: OrderRewards | null;
  /**
   * The boxes of the order and the rules it was placed with (34); `null`
   * for an order that paid the flat delivery fee: every order from before,
   * and every order placed while the box rules were off.
   */
  shipping?: OrderShipping | null;
  adjustments: OrderAdjustment[];
  /** Where the goods go. */
  deliveryAddress: DeliveryAddress;
  /** Always an address (45): the customer's own, or the delivery address. */
  billingAddress: BillingAddress;
  /** `true`: the order has one address, as every order from before 2026-12-25. */
  billingSameAsDelivery: boolean;
  /** The customer's note at checkout. */
  note: string | null;
  payment: PaymentBlock;
  canCancel: boolean;
  /** Authoritative: the statuses the API allows from here; `[]` for a pending order. */
  allowedStatuses: SettableOrderStatus[];
  cancellation: OrderCancellation | null;
  consent: OrderConsent;
  statusHistory: OrderHistoryEntry[];
  updatedAt: IsoDateTime;
}

export const ORDER_SORT_FIELDS = [
  "createdAt",
  "total",
  "status",
  "paymentStatus",
] as const;
export type OrderSortField = (typeof ORDER_SORT_FIELDS)[number];

export interface OrderQuery extends CursorQuery {
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  customerId?: Id;
  /** The customer's full email; an unknown one gives an empty list. */
  email?: string;
  /** `RF-1084` */
  orderNumber?: string;
  deliveryMethod?: DeliveryMethod;
  /** `true`: paid orders whose money waits for the admin (11). */
  needsRefund?: boolean;
  /** Words of the order number, the customer's name, email or phone (1–100). */
  q?: string;
  /** Default `createdAt:desc`; `total` is the final bill. */
  sort?: SortParam<OrderSortField>;
}

// --- Chosen orders at once (9: POST /orders/bulk/…) --------------------------

export type BulkChosenStatus = "processing" | "dispatched" | "delivered";

export interface BulkChosenStatusInput {
  /** 1 to 500. */
  orderIds: Id[];
  status: BulkChosenStatus;
  note?: string;
}

export interface BulkChosenMethodInput {
  /** 1 to 500. */
  orderIds: Id[];
  method: DeliveryMethod;
  note?: string;
}

/** Every order is answered: changed, or why not. */
export interface BulkOrderResult {
  orderId: Id;
  /** `null` when the order was not found. */
  orderNumber: string | null;
  changed: boolean;
  reason: string | null;
}

export interface BulkChosenStatusResult {
  status: BulkChosenStatus;
  changed: number;
  results: BulkOrderResult[];
}

export interface BulkChosenMethodResult {
  method: DeliveryMethod;
  changed: number;
  results: BulkOrderResult[];
}

export interface OrderStatusInput {
  status: SettableOrderStatus;
  /** `^[A-Za-z0-9-]{4,60}$`, handy when dispatching. */
  trackingNumber?: string;
  note?: string;
}

export interface OrderDeliveryInput {
  method?: DeliveryMethod;
  trackingNumber?: string | null;
  note?: string;
}

export interface OrderItemAdjustmentInput {
  deliveredQuantity: number;
  reason: AdjustmentReason;
  note?: string;
}

export interface OrderCancelInput {
  reason: AdminCancellationReason;
  text?: string;
}
