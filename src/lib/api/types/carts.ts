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
  Locale,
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
  // Since 2026-12-27.
  "checkout_viewed",
  "discount_accepted",
  "discount_refused",
  "discount_removed",
  "out_of_stock",
  // The mail provider took a reminder email.
  "reminder_sent",
] as const;
export type CartEventType = (typeof CART_EVENT_TYPES)[number];

// --- What is known of the visit (since 2026-12-27) ----------------------------
// Only kinds are kept: no `User-Agent` text, no IP address, no address of a
// page. Each is set once, by the request that began the record.

export const CART_DEVICES = ["mobile", "tablet", "desktop", "other"] as const;
export type CartDevice = (typeof CART_DEVICES)[number];

export const CART_OPERATING_SYSTEMS = [
  "android",
  "ios",
  "windows",
  "macos",
  "linux",
  "chromeos",
  "other",
] as const;
export type CartOperatingSystem = (typeof CART_OPERATING_SYSTEMS)[number];

export const CART_BROWSERS = [
  "chrome",
  "safari",
  "firefox",
  "edge",
  "samsung",
  "opera",
  "other",
] as const;
export type CartBrowser = (typeof CART_BROWSERS)[number];

/** Where the visit came from. Kept only with a yes to analytics. */
export const CART_SOURCES = [
  "direct",
  "search",
  "social",
  "email",
  "ads",
  "referral",
] as const;
export type CartSource = (typeof CART_SOURCES)[number];

/** The language of the shop the cart was begun in. */
export const CART_LANGUAGES = ["en", "de"] as const;
export type CartLanguage = (typeof CART_LANGUAGES)[number];

/**
 * How far a cart came. Not stored: `paid` for a converted cart, `payment`
 * once an order waits for its payment, `checkout` once the checkout page
 * was opened, else `cart`.
 */
export const CART_STEPS = ["cart", "checkout", "payment", "paid"] as const;
export type CartStep = (typeof CART_STEPS)[number];

/** Whether the account had paid for an order when the record began. */
export type CartCustomerKind = "new" | "returning";

export interface CartClient {
  device: CartDevice | (string & {});
  os: CartOperatingSystem | (string & {});
  browser: CartBrowser | (string & {});
}

/** The `utm_…` tags of the first address of the visit, cleaned. */
export interface CartCampaign {
  source: string | null;
  medium: string | null;
  name: string | null;
}

/** The discount code that applies, or the last one that was refused. */
export interface CartDiscount {
  code: string;
  outcome: "accepted" | "refused" | (string & {});
  /** Why a code was refused, as the checkout names it (`expired`, `below_minimum`, …). */
  reason: string | null;
}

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
  /** When the checkout page was first opened with the cart; `null` when the record does not say. */
  viewedAt: IsoDateTime | null;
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
  // What is known of the visit. Each is `null` where the record does not
  // say: a cart from before 2026-12-27, a source without a yes to
  // analytics, `customerKind` of a visitor.
  step: CartStep | (string & {}) | null;
  client: CartClient | null;
  language: CartLanguage | (string & {}) | null;
  source: CartSource | (string & {}) | null;
  campaign: CartCampaign | null;
  customerKind: CartCustomerKind | (string & {}) | null;
  discount: CartDiscount | null;
  /** Whether the goods reached the value from which delivery is free, at the last change. */
  freeDelivery: boolean | null;
  /** When a pack size of the cart was first found sold out. */
  stockIssueAt: IsoDateTime | null;
  /** The reminder emails of the cart (since 2026-12-27). */
  reminders: CartReminderSummary;
  /** Whether the button "Send reminder" works for the cart. The API decides. */
  reminder: CartReminder;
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
  /** With `added`, `removed`, `quantity_changed` and `out_of_stock`. */
  product?: CartProduct;
  quantity?: number;
  previousQuantity?: number | null;
  /** With `checkout_started` and `converted`. */
  orderNumber?: string;
  /** With `discount_accepted`, `discount_refused` and `discount_removed`. */
  code?: string;
  /** With `discount_refused`: why, as the checkout names it. */
  reason?: string;
}

// --- Reminder emails (since 2026-12-27) ---------------------------------------
// A reminder is a marketing email. The API decides who may get one and
// checks it again when the email leaves: the panel only shows the answer.

/**
 * Why a reminder may not go to a cart. `nothing_to_order` only as the
 * answer of sending: no product of the cart can be ordered any more.
 */
export const CART_REMINDER_REASONS = [
  "recording_off",
  "not_abandoned",
  "no_email",
  "email_not_verified",
  "no_marketing_consent",
  "reminded_recently",
  "nothing_to_order",
] as const;
export type CartReminderReason = (typeof CART_REMINDER_REASONS)[number];

/**
 * Whether the button "Send reminder" works: only for an abandoned cart of
 * a known address with a yes to marketing emails in force (since
 * 2026-12-28 whichever words it was given to). Else `reason` says why
 * not.
 */
export interface CartReminder {
  allowed: boolean;
  reason: CartReminderReason | (string & {}) | null;
}

/** By itself after a period without a change, or by an admin. */
export const CART_REMINDER_KINDS = ["automatic", "manual"] as const;
export type CartReminderKind = (typeof CART_REMINDER_KINDS)[number];

/**
 * `queued`: waits for the mail provider. `sent`: the provider took it.
 * `failed`: it could not be sent after every attempt. `skipped`: held
 * back at the last moment; `reason` says why.
 */
export const CART_REMINDER_STATUSES = [
  "queued",
  "sent",
  "failed",
  "skipped",
] as const;
export type CartReminderStatus = (typeof CART_REMINDER_STATUSES)[number];

/** On every row of the list and on the cart in full. */
export interface CartReminderSummary {
  count: number;
  last: {
    /** When it was queued. */
    at: IsoDateTime;
    kind: CartReminderKind | (string & {});
    status: CartReminderStatus | (string & {});
    /** When the mail provider took it. */
    sentAt: IsoDateTime | null;
  } | null;
  /** The payment of the cart is credited to a reminder. */
  recovered: boolean;
}

/** The answer of `POST /shopping-carts/{id}/reminder`. */
export interface SentCartReminder {
  id: Id;
  /** When it was queued. */
  at: IsoDateTime;
  kind: CartReminderKind | (string & {});
  status: CartReminderStatus | (string & {});
  sentAt: IsoDateTime | null;
  /** Why it was held back or failed. */
  reason: string | null;
  /** The language of the email: the one of the account, or of the order of a guest. */
  language: Locale | (string & {});
}

/** One reminder email of a cart (`reminders.items`, the oldest first). */
export interface CartReminderEntry extends SentCartReminder {
  /** The admin who sent it by hand. */
  adminId: Id | null;
}

/** `GET /shopping-carts/{id}`. */
export interface ShoppingCartDetail extends ShoppingCart {
  items: CartItem[];
  history: CartEvent[];
  /** The record keeps the newest 20 reminders of a cart. */
  reminders: CartReminderSummary & { items: CartReminderEntry[] };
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
  /** The kind of device the cart was begun on. A value the API does not know answers `400`. */
  device?: CartDevice;
  os?: CartOperatingSystem;
  browser?: CartBrowser;
  source?: CartSource;
  language?: CartLanguage;
  step?: CartStep;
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
  periods: Omit<ShoppingCartPeriods, "enabled">;
  customerTypes: Record<CartCustomerType, CartAnalyticsFigures>;
  products: {
    added: CartProductRank[];
    removed: CartProductRank[];
    abandoned: CartProductRank[];
    purchased: CartProductRank[];
  };
  /** The same carts by what is known of their visit (since 2026-12-27). */
  insights: CartInsights;
  /** The reminder emails that were queued in the period (since 2026-12-27). */
  reminders: CartReminderFigures;
}

/** The reminders of one kind: what the provider took, and what was paid after them. */
export interface CartReminderKindFigures {
  sent: number;
  recoveredCarts: number;
  /** Cents. */
  recoveredRevenue: Cents;
}

/**
 * The reminder emails queued in the period, whenever their carts were
 * created. A payment counts once, after it was confirmed, for the last
 * reminder sent within `attributionDays` days before it. This is not
 * `recoveredRevenue` of the carts, which counts every converted cart that
 * had been abandoned, reminded or not.
 */
export interface CartReminderFigures extends CartReminderKindFigures {
  queued: number;
  failed: number;
  skipped: number;
  /** Different carts a reminder was sent for. */
  cartsReminded: number;
  /** `recoveredCarts` in percent of `cartsReminded`. */
  recoveryRate: number;
  byKind: Record<CartReminderKind, CartReminderKindFigures>;
  attributionDays: number;
}

/**
 * The carts of one kind. `key` is the kind, or `unknown` for the carts whose
 * record does not say. Rates are percent of the carts of that key, one decimal.
 */
export interface CartInsightRow {
  key: string;
  carts: number;
  converted: number;
  /** Abandoned now. */
  abandoned: number;
  /** Cents: the bill of an open cart, what was paid for a converted one. */
  value: Cents;
  conversionRate: number;
  abandonmentRate: number;
}

/** `from` included, `to` excluded, cents; `to` is `null` for the last band. */
export interface CartValueBand extends CartInsightRow {
  from: Cents;
  to: Cents | null;
}

/** Every step counts the carts that reached it: a paid cart is in all four. */
export interface CartFunnelStep {
  step: CartStep | (string & {});
  carts: number;
  /** In percent of all carts. */
  share: number;
  /** In percent of the step before; `null` for the first. */
  fromPrevious: number | null;
}

export interface CartDiscountCodeRow {
  code: string;
  carts: number;
  accepted: number;
  refused: number;
  converted: number;
}

/** Minutes: `from` included, `to` excluded; `to` is `null` for the last band. */
export interface CartTimeBand {
  key: string;
  from: number;
  to: number | null;
  carts: number;
}

export interface CartInsights {
  funnel: CartFunnelStep[];
  devices: CartInsightRow[];
  operatingSystems: CartInsightRow[];
  browsers: CartInsightRow[];
  languages: CartInsightRow[];
  sources: CartInsightRow[];
  /** By the name of the campaign; carts without one are not listed. */
  campaigns: CartInsightRow[];
  /** `new`, `returning` for accounts, `guest` for visitors. */
  customers: CartInsightRow[];
  valueBands: CartValueBand[];
  /** `reached`, `not_reached`, `unknown`. */
  freeDelivery: CartInsightRow[];
  /** `yes`, `no`. */
  stockIssue: CartInsightRow[];
  /** `accepted`, `refused`, `none`. */
  discounts: CartInsightRow[];
  /** The most carts first, `limit` of them. */
  discountCodes: CartDiscountCodeRow[];
  /** When the carts were begun, in the time of the shop: 1 is Monday, always seven. */
  weekdays: { weekday: number; carts: number; converted: number }[];
  /** 0 to 23, always twenty-four. */
  hours: { hour: number; carts: number; converted: number }[];
  /** Of the converted carts: the minutes from the first product to the payment. */
  timeToBuy: { carts: number; averageMinutes: number; bands: CartTimeBand[] };
}

// --- The periods --------------------------------------------------------------

/** What `PUT /shopping-carts/settings` takes: any part of it. */
export interface ShoppingCartPeriods {
  /** Off: no cart is recorded any more. What is recorded stays until its time is up. */
  enabled: boolean;
  /** 5 to 1440. */
  inactiveAfterMinutes: number;
  /** 1 to 720. */
  abandonedAfterHours: number;
  /** 7 to 730: a record is deleted this many days after its last change. */
  retentionDays: number;
}

/**
 * `GET` and `PUT /shopping-carts/settings`. `reminders` (since 2026-12-27)
 * is read here and changed with its own form: this `PUT` leaves it alone.
 */
export interface ShoppingCartSettings extends ShoppingCartPeriods {
  reminders: CartReminderTexts;
}

// --- The settings of the reminder emails ---------------------------------------

/** What an admin can change of the reminders. */
export interface CartReminderTexts {
  /** On: the reminder goes by itself. Off (the default): only by hand. */
  automatic: boolean;
  /** 1 to 720, shorter than the retention: hours without a change after which the automatic reminder goes. */
  afterHours: number;
  /** The subject and heading: 1 to 150 characters per language. */
  subject: Record<Locale, string>;
  /** The text above the products: plain, 1 to 2000 characters, line breaks kept. */
  message: Record<Locale, string>;
}

/** `GET` and `PUT /shopping-carts/reminders/settings`. `rules` and `consent` are fixed. */
export interface CartReminderSettings extends CartReminderTexts {
  rules: {
    /** An automatic reminder goes within this many hours after it became due, not later. */
    automaticWindowHours: number;
    /** By hand: not again within this many hours after the last reminder of a cart. */
    manualGapHours: number;
    /** The link of a reminder works for this many days. */
    linkDays: number;
    /** A payment within this many days after a reminder is credited to it. */
    attributionDays: number;
  };
  /**
   * The words a customer agrees to for marketing emails, with the heading
   * above the box (`label`, since 2026-12-28; absent in the answer of an
   * older API). `coversFromVersion` is 1 since then: a yes to any version
   * allows a reminder.
   */
  consent: {
    version: number;
    coversFromVersion: number;
    label?: Record<Locale, string>;
    text: Record<Locale, string>;
  };
}

/** Any part; what is left out stays, a single language included. */
export interface CartReminderSettingsInput {
  automatic?: boolean;
  afterHours?: number;
  subject?: Partial<Record<Locale, string>>;
  message?: Partial<Record<Locale, string>>;
}

/** `POST …/reminders/preview`: the texts of the form when sent, else the saved ones. */
export interface CartReminderDraft {
  locale: Locale;
  subject?: string;
  message?: string;
}

/** `POST …/reminders/test`. `to` left out: the address of the admin who asks. */
export interface CartReminderTestInput extends CartReminderDraft {
  to?: string;
}
