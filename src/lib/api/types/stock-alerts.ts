// Section 35: back-in-stock emails ("Notify me"). The long version is
// docs/reference/backend/stock-alerts.md.

import type { ProductStatus } from "./catalog";
import type {
  AdminRef,
  CursorQuery,
  CustomerRef,
  Id,
  IsoDateTime,
  Locale,
  PageQuery,
  SortParam,
  Translated,
} from "./common";
import type {
  NotificationCounts,
  NotificationDelivery,
  NotificationStatus,
} from "./notifications";

/** What the API accepts for the rules (35). */
export const STOCK_ALERT_RULES = {
  minStockMin: 1,
  minStockMax: 10_000,
  perUnitMax: 1000,
  /** 1 to 365 since 2026-12-26: a request waits twelve months at most. */
  expireAfterDaysMin: 1,
  expireAfterDaysMax: 365,
  reasonMax: 200,
  /** `q` of the list: the beginning of the address or of the SKU. */
  searchMin: 2,
  searchMax: 100,
} as const;

/** The rules, replaced as a whole. Off until an admin sets `enabled`. */
export interface StockAlertSettings {
  /** Whether customers can ask, and whether anything is sent. */
  enabled: boolean;
  /** Whether the emails go out by themselves when a pack size is back. */
  automatic: boolean;
  /**
   * A visitor confirms the address by a link first. Always `true` since
   * 2026-12-26, whatever is sent: a fixed fact, not a switch.
   */
  guestConfirmation: boolean;
  /** Units a pack size must have before anybody is told (1 to 10,000). */
  minStock: number;
  /** Emails per unit in stock and run; 0: everybody at once (0 to 1000). */
  perUnit: number;
  /**
   * Days after which a request that got no email is deleted: 1 to 365
   * since 2026-12-26. A stored `0` or more than 365 is read as 365.
   */
  expireAfterDays: number;
}

export const STOCK_ALERT_STATUSES = [
  "unconfirmed",
  "active",
  "notified",
  "cancelled",
  "expired",
] as const;
export type StockAlertStatus = (typeof STOCK_ALERT_STATUSES)[number];

/**
 * The statuses on record since 2026-12-26: a request is kept only while
 * it waits, and deleted when its email was sent, when it is taken back
 * and when it waited too long. `notified`, `cancelled` and `expired` are
 * ends of requests of before, gone with the first run; `cancelled` is
 * also what the answer of a cancellation says.
 */
export const STOCK_ALERT_WAITING_STATUSES = [
  "unconfirmed",
  "active",
] as const satisfies readonly StockAlertStatus[];
export type StockAlertWaitingStatus =
  (typeof STOCK_ALERT_WAITING_STATUSES)[number];

export const STOCK_ALERT_SOURCES = ["account", "guest"] as const;
export type StockAlertSource = (typeof STOCK_ALERT_SOURCES)[number];

export type StockAlertTrigger = "automatic" | "manual";
export type StockAlertCloser = "customer" | "admin" | "system";

/** `GET /stock-alerts/summary`. */
export interface StockAlertSummary {
  enabled: boolean;
  automatic: boolean;
  /** Customers who wait now; repeats `alerts.active`. */
  waiting: number;
  /** `notified`, `cancelled` and `expired` are 0 once the old records are gone. */
  alerts: Record<StockAlertStatus, number>;
  /** The `back_in_stock` emails by status. How many customers were told is `sent`. */
  emails: NotificationCounts;
  /** The emails that ask a visitor to confirm, by status. */
  confirmations: NotificationCounts;
}

/**
 * The pack size of a request: as the catalogue has it now, or, once it left
 * the catalogue (`inCatalogue: false`), only what the request remembers.
 */
export interface StockAlertProduct {
  productId: Id;
  variantId: Id;
  sku: string;
  name: Translated | null;
  displayName: string | null;
  packSize: { value: number; unit: string; label: string } | null;
  brand: string | null;
  inCatalogue: boolean;
}

/** One row of the demand: a pack size and who waits for it. */
export interface StockAlertDemandRow extends StockAlertProduct {
  /** Customers who wait now. */
  waiting: number;
  /** Visitors who have not confirmed their address yet. */
  unconfirmed: number;
  /** Customers who were told. */
  notified: number;
  /** Every request there ever was for this pack size. */
  total: number;
  firstRequestedAt: IsoDateTime;
  lastRequestedAt: IsoDateTime;
  /** `null` once the pack size left the catalogue. */
  stock: number | null;
  productStatus: ProductStatus | null;
  isAvailable: boolean | null;
  isEnabled: boolean | null;
  canOrder: boolean;
  /** The emails would go out now: it can be ordered and has the units asked for. */
  isBack: boolean;
}

export interface StockAlertDemandQuery extends PageQuery {
  productId?: Id;
  /** Default `true`; `false` adds the pack sizes nobody waits for any more. */
  waitingOnly?: boolean;
}

/** A request, for the admin. */
export interface StockAlert {
  id: Id;
  status: StockAlertStatus;
  email: string;
  source: StockAlertSource;
  customerId: Id | null;
  customer: CustomerRef | null;
  locale: Locale;
  product: StockAlertProduct;
  requestedAt: IsoDateTime;
  /** How often this address asked for this pack size. */
  requests: number;
  consent: {
    at: IsoDateTime;
    confirmedAt: IsoDateTime | null;
    ip: string | null;
  };
  notifiedAt: IsoDateTime | null;
  trigger: StockAlertTrigger | null;
  /** The admin who told the customers by hand. */
  notifiedBy: AdminRef | null;
  /**
   * The email of this request, as the notifications have it, from the
   * moment it is queued. The request is `notified` only once the provider
   * has taken it; a failed one leaves the request `active`.
   */
  notification: {
    id: Id;
    status: NotificationStatus;
    sentAt: IsoDateTime | null;
    /** What became of the email afterwards, where the provider reports it (13.2). */
    delivery: NotificationDelivery | null;
    attempts: number;
    lastError: string | null;
  } | null;
  closedAt: IsoDateTime | null;
  closedBy: StockAlertCloser | null;
  closedByAdmin: AdminRef | null;
  closeReason: string | null;
  /** Set while unconfirmed: when the request deletes itself. */
  expiresAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

export const STOCK_ALERT_SORT_FIELDS = [
  "createdAt",
  "requestedAt",
  "status",
] as const;
export type StockAlertSortField = (typeof STOCK_ALERT_SORT_FIELDS)[number];

export interface StockAlertQuery extends CursorQuery {
  status?: StockAlertStatus;
  variantId?: Id;
  productId?: Id;
  customerId?: Id;
  source?: StockAlertSource;
  /** The beginning of the address or of the SKU, 2 to 100 characters. */
  q?: string;
  /** Default `createdAt:desc`. */
  sort?: SortParam<StockAlertSortField>;
}

/** Why a run looked at no pack size: the feature is off, or the emails only go out by hand. */
export type StockAlertRunSkipped = "disabled" | "automatic_off";

/** What one run did (`POST /stock-alerts/run`). */
export interface StockAlertRun {
  /** Pack sizes somebody waits for that were looked at. */
  checked: number;
  /** Of those, the ones that are back. */
  back: number;
  /** Emails queued. */
  queued: number;
  /** Requests deleted because they waited too long. */
  expired: number;
  /** Requests deleted because their pack size left the catalogue. */
  removed: number;
  /** Old ended requests deleted (since 2026-12-26). */
  purged?: number;
  /** Only when no pack size was looked at: why. */
  skipped?: StockAlertRunSkipped;
}

/** `POST /stock-alerts/variants/{variantId}/notify`. */
export interface StockAlertNotifyResult {
  /** How many requests waited. */
  waiting: number;
  /** How many emails this call queued. */
  queued: number;
  /** Emails that had failed before and were queued again by this call. */
  retried: number;
  /** Emails of an earlier call that are still on their way. */
  pending: number;
}
