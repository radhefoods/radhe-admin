// Section 47: Shopping Carts. Every cart of the shop is recorded once, from
// its first product to its paid order: of signed-in customers always, of
// visitors when they allow analytics. The panel reads the records; nothing
// here can be changed but the periods. docs/features/shopping-carts.md.

import type { AnalyticsQuery, AnalyticsRange } from "./analytics";
import type { AdminImage, PackUnit } from "./catalog";
import type {
  Cents,
  CursorQuery,
  CursorResult,
  Id,
  IsoDateTime,
  SortParam,
  Translated,
} from "./common";

/**
 * What a cart counts as. It is not stored: the API works it out when asked,
 * from the last change of the cart and the periods of the settings.
 */
export const CART_STATUSES = [
  "active",
  "inactive",
  "abandoned",
  "converted",
] as const;
export type CartStatus = (typeof CART_STATUSES)[number];

/** What the list can be filtered by: the four statuses, and the recovered carts. */
export const CART_STATUS_FILTERS = [...CART_STATUSES, "recovered"] as const;
export type CartStatusFilter = (typeof CART_STATUS_FILTERS)[number];

export const CART_CUSTOMER_TYPES = ["registered", "guest"] as const;
export type CartCustomerType = (typeof CART_CUSTOMER_TYPES)[number];

/** `started`: the order waits for its payment. `given_up`: it was cancelled unpaid. */
export const CART_CHECKOUT_STATUSES = [
  "not_started",
  "started",
  "paid",
  "given_up",
] as const;
export type CartCheckoutStatus = (typeof CART_CHECKOUT_STATUSES)[number];

export const CART_EVENT_TYPES = [
  "created",
  "added",
  "removed",
  "quantity_changed",
  "reactivated",
  "linked",
  "merged",
  "checkout_started",
  "converted",
] as const;
export type CartEventType = (typeof CART_EVENT_TYPES)[number];

export type CartSortField = "lastActivityAt" | "createdAt" | "value";

/** How many carts there are by what they count as now; `recovered` is part of `converted`. */
export type CartFigures = Record<CartStatus | "total" | "recovered", number>;

/** The bill when the cart last changed: cents, VAT included. */
export interface CartTotals {
  subtotal: Cents;
  /** What a code and coins took off. */
  discount: Cents;
  deliveryFee: Cents;
  total: Cents;
}

export interface CartCheckout {
  status: CartCheckoutStatus | (string & {});
  startedAt: IsoDateTime | null;
  orderId: Id | null;
  orderNumber: string | null;
  /** As the order says now; `null` without an order, or when the order is gone. */
  orderStatus: string | null;
  paymentStatus: string | null;
}

/** One row of `GET /shopping-carts`. */
export interface ShoppingCart {
  id: Id;
  /** For people: `CRT-7K3M9QX2`. */
  cartId: string;
  status: CartStatus | (string & {});
  /** Converted after it had been abandoned. */
  recovered: boolean;
  customerType: CartCustomerType | (string & {});
  /**
   * The account, or the guest as the order names them (`id: null`).
   * `null` for a visitor who has not reached the checkout.
   */
  customer: { id: Id | null; name: string | null; email: string } | null;
  /**
   * The switch of the account, for a guest whether the address is
   * subscribed to the newsletter; `null` while nobody is known.
   */
  marketingConsent: boolean | null;
  /** Different pack sizes. */
  lines: number;
  /** Packs. */
  units: number;
  totals: CartTotals;
  createdAt: IsoDateTime;
  lastActivityAt: IsoDateTime;
  /** Set once the cart was found abandoned at a later change, checkout or payment. */
  abandonedAt: IsoDateTime | null;
  convertedAt: IsoDateTime | null;
  /** What was paid for the order of a converted cart. */
  convertedTotal: Cents | null;
  checkout: CartCheckout;
}

/** A product of a cart as the catalogue has it today; the names are `null` once it was deleted. */
export interface CartProduct {
  productId: Id;
  name: Translated | null;
  brand: string | null;
  image: AdminImage | null;
  variantId: Id;
  sku: string | null;
  packSize: { value: number; unit: PackUnit } | null;
}

/** A pack size in the cart, at the price of the last change. */
export interface CartItem extends CartProduct {
  quantity: number;
  unitPrice: Cents;
  lineTotal: Cents;
}

/** One entry of the history; the oldest first. */
export interface CartEvent {
  at: IsoDateTime;
  type: CartEventType | (string & {});
  /** With `added`, `removed` and `quantity_changed`. */
  product?: CartProduct;
  quantity?: number;
  previousQuantity?: number | null;
  /** With `checkout_started` and `converted`. */
  orderNumber?: string;
}

export type CartReminderReason =
  "not_abandoned" | "no_email" | "no_marketing_consent";

/** Whether a reminder email would be allowed. The API sends none. */
export interface CartReminder {
  allowed: boolean;
  reason: CartReminderReason | (string & {}) | null;
}

/** `GET /shopping-carts/{id}`. */
export interface ShoppingCartDetail extends ShoppingCart {
  items: CartItem[];
  history: CartEvent[];
  reminder: CartReminder;
}

export interface CartFilters {
  status?: CartStatusFilter;
  customerType?: CartCustomerType;
  /** The days the carts were created, `YYYY-MM-DD`: both or neither. */
  from?: string;
  to?: string;
  productId?: Id;
  /** With the categories below it. */
  categoryId?: Id;
  brand?: string;
  /** Cents of the total of the cart. */
  minValue?: Cents;
  maxValue?: Cents;
  /** A Cart ID or its beginning, an order number, or words of a name or an email address. */
  search?: string;
}

export interface CartQuery extends CartFilters, CursorQuery {
  /** `lastActivityAt:desc` when left out. */
  sort?: SortParam<CartSortField>;
}

/** `counts` comes with the first page only: the numbers of the tabs. */
export interface CartListResult extends CursorResult<ShoppingCart> {
  counts?: CartFigures;
}

// --- The figures --------------------------------------------------------------

/** The carts of a period, or of one kind of customer in it. */
export interface CartAnalyticsFigures {
  counts: CartFigures;
  /** Cents: the bill of an open cart, what was paid for a converted one. */
  value: CartFigures;
  /** Converted carts in percent of all carts, one decimal. */
  conversionRate: number;
  /** Carts that are abandoned now, in percent of all carts. */
  abandonmentRate: number;
  averageCartValue: Cents;
  /** What was paid for carts that had been abandoned before. */
  recoveredRevenue: Cents;
}

export interface CartProductRank {
  productId: Id;
  /** `null` when the product was deleted. */
  name: Translated | null;
  brand: string | null;
  image: AdminImage | null;
  /** Packs. */
  units: number;
  /** Different carts. */
  carts: number;
  /** How often: with `added` and `removed` only. */
  times?: number;
}

export interface CartAnalyticsQuery extends Pick<
  AnalyticsQuery,
  "range" | "from" | "to"
> {
  customerType?: CartCustomerType;
  /** The length of the product rankings; 10 when left out. */
  limit?: number;
}

/** `GET /shopping-carts/analytics`: the carts created in the period, by what they count as now. */
export interface CartAnalytics extends CartAnalyticsFigures {
  range: AnalyticsRange;
  /** The settings the figures were counted with. */
  periods: Omit<ShoppingCartSettings, "enabled">;
  customerTypes: Record<CartCustomerType, CartAnalyticsFigures>;
  products: {
    added: CartProductRank[];
    removed: CartProductRank[];
    abandoned: CartProductRank[];
    purchased: CartProductRank[];
  };
}

// --- The periods --------------------------------------------------------------

/** `GET` and `PUT /shopping-carts/settings`. */
export interface ShoppingCartSettings {
  /** Off: no cart is recorded any more. What is recorded stays until its time is up. */
  enabled: boolean;
  /** 5 to 1440. */
  inactiveAfterMinutes: number;
  /** 1 to 720. */
  abandonedAfterHours: number;
  /** 7 to 730: a record is deleted this many days after its last change. */
  retentionDays: number;
}
