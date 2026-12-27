// Section 47: Shopping Carts. Every cart of the shop is recorded once, from
// its first product to its paid order. What a cart counts as (active,
// inactive, abandoned, converted) is not stored: it follows, when asked,
// from the last change of the cart and the periods of the settings.
// "Recovered" is a mark on a converted cart that had been abandoned.

import { z } from "zod";
import type {
  CartAnalytics,
  CartAnalyticsFigures,
  CartBrowser,
  CartCustomerType,
  CartDevice,
  CartEventType,
  CartFigures,
  CartInsightRow,
  CartInsights,
  CartLanguage,
  CartOperatingSystem,
  CartProduct,
  CartProductRank,
  CartReminder,
  CartSource,
  CartStatus,
  CartStatusFilter,
  CartStep,
  ShoppingCart,
  ShoppingCartDetail,
  ShoppingCartSettings,
} from "../../src/lib/api/types/index.ts";
import type { Db, OrderRecord, ProductRecord } from "../db.ts";
import { productGallery, variantImages } from "../domain.ts";
import {
  enumParam,
  fail,
  idParam,
  intParam,
  json,
  newId,
  sortedCursorPage,
  wordsMatch,
} from "../http.ts";
import type { Router } from "../router.ts";
import { berlinDay, DAY, HOUR, iso } from "../time.ts";
import { resolveRange } from "./analytics.ts";

const MINUTE = 60_000;

const STATUSES: readonly CartStatus[] = [
  "active",
  "inactive",
  "abandoned",
  "converted",
];
const STATUS_FILTERS: readonly CartStatusFilter[] = [...STATUSES, "recovered"];
const CUSTOMER_TYPES: readonly CartCustomerType[] = ["registered", "guest"];
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

// What is known of the visit (since 2026-12-27): kinds only.
const DEVICES: readonly CartDevice[] = ["mobile", "tablet", "desktop", "other"];
const OPERATING_SYSTEMS: readonly CartOperatingSystem[] = [
  "android",
  "ios",
  "windows",
  "macos",
  "linux",
  "chromeos",
  "other",
];
const BROWSERS: readonly CartBrowser[] = [
  "chrome",
  "safari",
  "firefox",
  "edge",
  "samsung",
  "opera",
  "other",
];
const SOURCES: readonly CartSource[] = [
  "direct",
  "search",
  "social",
  "email",
  "ads",
  "referral",
];
const LANGUAGES: readonly CartLanguage[] = ["en", "de"];
const FUNNEL_STEPS: readonly CartStep[] = [
  "cart",
  "checkout",
  "payment",
  "paid",
];
/** Cents: `from` included, `to` excluded. */
const VALUE_BANDS = [
  { key: "under_25", from: 0, to: 2500 },
  { key: "25_to_50", from: 2500, to: 5000 },
  { key: "50_to_75", from: 5000, to: 7500 },
  { key: "75_to_100", from: 7500, to: 10_000 },
  { key: "over_100", from: 10_000, to: null },
] as const;
/** Minutes: `from` included, `to` excluded. */
const TIME_TO_BUY_BANDS = [
  { key: "within_1_hour", from: 0, to: 60 },
  { key: "within_1_day", from: 60, to: 1440 },
  { key: "within_3_days", from: 1440, to: 4320 },
  { key: "longer", from: 4320, to: null },
] as const;

/** One pack size in the cart, as it was when the cart last changed. */
interface CartLine {
  productId: string;
  variantId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface CartEventRecord {
  at: string;
  type: CartEventType;
  productId?: string;
  variantId?: string;
  quantity?: number;
  previousQuantity?: number | null;
  orderNumber?: string;
  /** With the three entries of a discount code. */
  code?: string;
  /** With `discount_refused`. */
  reason?: string;
}

/**
 * What a record knows of the visit it came from. Each is set once, and
 * absent where the record does not say: a cart from before 2026-12-27, a
 * source without a yes to analytics.
 */
export interface CartVisitRecord {
  client?: {
    device: CartDevice;
    os: CartOperatingSystem;
    browser: CartBrowser;
  };
  locale?: CartLanguage;
  source?: CartSource;
  campaign?: { source?: string; medium?: string; name?: string };
  customerKind?: "new" | "returning";
  checkoutViewedAt?: string;
  freeDelivery?: boolean;
  stockIssueAt?: string;
  discount?: { code: string; outcome: "accepted" | "refused"; reason?: string };
}

/** A cart as recorded: nothing about a person is copied into it. */
export interface ShoppingCartRecord extends CartVisitRecord {
  id: string;
  cartId: string;
  /** False once the order of the cart was paid. */
  open: boolean;
  customerType: CartCustomerType;
  /** The account; `null` for a visitor and a guest. */
  customerId: string | null;
  items: CartLine[];
  units: number;
  totals: ShoppingCart["totals"];
  createdAt: string;
  lastActivityAt: string;
  abandonedAt: string | null;
  recovered: boolean;
  convertedAt: string | null;
  convertedTotal: number | null;
  order: { orderId: string; orderNumber: string; startedAt: string } | null;
  events: CartEventRecord[];
}

export const DEFAULT_CART_SETTINGS: ShoppingCartSettings = {
  enabled: true,
  inactiveAfterMinutes: 30,
  abandonedAfterHours: 24,
  retentionDays: 90,
};

/** What a cart counts as at this moment. An empty cart is never abandoned. */
export function cartStatusOf(
  cart: Pick<ShoppingCartRecord, "open" | "units" | "lastActivityAt">,
  settings: ShoppingCartSettings,
  now: number,
): CartStatus {
  if (!cart.open) return "converted";
  const quiet = now - Date.parse(cart.lastActivityAt);
  if (quiet <= settings.inactiveAfterMinutes * MINUTE) return "active";
  if (cart.units > 0 && quiet > settings.abandonedAfterHours * HOUR) {
    return "abandoned";
  }
  return "inactive";
}

/** How far a cart came: not stored, like the status. */
export function cartStepOf(
  cart: Pick<ShoppingCartRecord, "open" | "order" | "checkoutViewedAt">,
): CartStep {
  if (!cart.open) return "paid";
  if (cart.order) return "payment";
  if (cart.checkoutViewedAt) return "checkout";
  return "cart";
}

const emptyFigures = (): CartFigures => ({
  total: 0,
  active: 0,
  inactive: 0,
  abandoned: 0,
  converted: 0,
  recovered: 0,
});

const round1 = (value: number) => Math.round(value * 10) / 10;
const percent = (part: number, whole: number) =>
  whole === 0 ? 0 : round1((part / whole) * 100);

// --- Views --------------------------------------------------------------------

function rowView(db: Db, cart: ShoppingCartRecord, now: number): ShoppingCart {
  const account = cart.customerId
    ? db.customers.find((customer) => customer.id === cart.customerId)
    : undefined;
  const order = cart.order
    ? db.orders.find((found) => found.id === cart.order?.orderId)
    : undefined;
  const person = account ?? (cart.customerId ? undefined : order?.customer);
  const email = person?.email ?? null;
  const name =
    [person?.firstName, person?.lastName].filter(Boolean).join(" ") || null;
  return {
    id: cart.id,
    cartId: cart.cartId,
    status: cartStatusOf(cart, db.shoppingCartSettings, now),
    recovered: cart.recovered,
    customerType: cart.customerType,
    customer:
      person && email ? { id: account ? account.id : null, name, email } : null,
    marketingConsent: account
      ? account.communication.marketingOptIn === true
      : person && email
        ? db.newsletterSubscribers.some(
            (entry) => entry.email === email && entry.status === "subscribed",
          )
        : null,
    lines: cart.items.length,
    units: cart.units,
    totals: { ...cart.totals },
    createdAt: cart.createdAt,
    lastActivityAt: cart.lastActivityAt,
    abandonedAt: cart.abandonedAt,
    convertedAt: cart.convertedAt,
    convertedTotal: cart.convertedTotal,
    step: cartStepOf(cart),
    client: cart.client ? { ...cart.client } : null,
    language: cart.locale ?? null,
    source: cart.source ?? null,
    campaign: cart.campaign
      ? {
          source: cart.campaign.source ?? null,
          medium: cart.campaign.medium ?? null,
          name: cart.campaign.name ?? null,
        }
      : null,
    customerKind: cart.customerKind ?? null,
    discount: cart.discount
      ? {
          code: cart.discount.code,
          outcome: cart.discount.outcome,
          reason: cart.discount.reason ?? null,
        }
      : null,
    freeDelivery: cart.freeDelivery ?? null,
    stockIssueAt: cart.stockIssueAt ?? null,
    checkout: {
      viewedAt: cart.checkoutViewedAt ?? null,
      status: !cart.order
        ? "not_started"
        : !cart.open
          ? "paid"
          : order?.status === "cancelled"
            ? "given_up"
            : "started",
      startedAt: cart.order?.startedAt ?? null,
      orderId: cart.order?.orderId ?? null,
      orderNumber: cart.order?.orderNumber ?? null,
      orderStatus: order?.status ?? null,
      paymentStatus: order?.paymentStatus ?? null,
    },
  };
}

/** The product as the catalogue has it today; the names are gone with it. */
function productName(
  db: Db,
  productId: string,
): Pick<CartProduct, "productId" | "name" | "brand" | "image"> {
  const product = db.products.find((found) => found.id === productId);
  return {
    productId,
    name: product?.name ?? null,
    brand: product?.brand ?? null,
    image: product ? (productGallery(product)[0] ?? null) : null,
  };
}

function productView(
  db: Db,
  productId: string,
  variantId: string,
): CartProduct {
  const product = db.products.find((found) => found.id === productId);
  const variant = product?.variants.find((size) => size.id === variantId);
  const named = productName(db, productId);
  return {
    ...named,
    variantId,
    sku: variant?.sku ?? null,
    packSize: variant
      ? { value: variant.packSize.value, unit: variant.packSize.unit }
      : null,
    image: (variant && variantImages(variant)[0]) ?? named.image,
  };
}

function reminderOf(row: ShoppingCart): CartReminder {
  const reason =
    row.status !== "abandoned"
      ? "not_abandoned"
      : !row.customer
        ? "no_email"
        : row.marketingConsent !== true
          ? "no_marketing_consent"
          : null;
  return { allowed: reason === null, reason };
}

function detailView(
  db: Db,
  cart: ShoppingCartRecord,
  now: number,
): ShoppingCartDetail {
  const row = rowView(db, cart, now);
  return {
    ...row,
    items: cart.items.map((item) => ({
      ...productView(db, item.productId, item.variantId),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
    })),
    history: cart.events.map((event) => ({
      at: event.at,
      type: event.type,
      ...(event.productId && event.variantId
        ? {
            product: productView(db, event.productId, event.variantId),
            quantity: event.quantity ?? 0,
            previousQuantity: event.previousQuantity ?? null,
          }
        : {}),
      ...(event.orderNumber ? { orderNumber: event.orderNumber } : {}),
      ...(event.code ? { code: event.code } : {}),
      ...(event.reason ? { reason: event.reason } : {}),
    })),
    reminder: reminderOf(row),
  };
}

// --- The list -----------------------------------------------------------------

function centsParam(query: URLSearchParams, name: string): number | undefined {
  const raw = query.get(name);
  if (raw === null || raw === "") return undefined;
  return intParam(query, name, 0, 0, Number.MAX_SAFE_INTEGER);
}

/** `from` and `to`: the days the carts were created, both or neither. */
function daysOf(query: URLSearchParams): { from: string; to: string } | null {
  const from = query.get("from") ?? "";
  const to = query.get("to") ?? "";
  if (!from && !to) return null;
  for (const [name, raw] of [
    ["from", from],
    ["to", to],
  ] as const) {
    if (raw && !DAY_SHAPE.test(raw)) {
      throw fail(
        400,
        "VALIDATION_FAILED",
        "The request contains invalid data.",
        [{ field: name, problems: [`${name} must be YYYY-MM-DD`] }],
      );
    }
  }
  if (!from || !to) {
    throw fail(
      400,
      "ANALYTICS_RANGE_INVALID",
      "A custom range needs from and to.",
    );
  }
  if (from > to) {
    throw fail(400, "ANALYTICS_RANGE_INVALID", "from must not be after to.");
  }
  return { from, to };
}

/** Every filter but the status, which depends on the time of asking. */
function filtered(db: Db, query: URLSearchParams): ShoppingCartRecord[] {
  const customerType = enumParam(query, "customerType", CUSTOMER_TYPES);
  const days = daysOf(query);
  const productId = idParam(query, "productId");
  const categoryId = idParam(query, "categoryId");
  const brand = query.get("brand")?.trim().toLowerCase() || undefined;
  const minValue = centsParam(query, "minValue");
  const maxValue = centsParam(query, "maxValue");
  const search = query.get("search")?.trim() || undefined;
  // A value the API does not know is answered with `400`.
  const device = enumParam(query, "device", DEVICES);
  const os = enumParam(query, "os", OPERATING_SYSTEMS);
  const browser = enumParam(query, "browser", BROWSERS);
  const source = enumParam(query, "source", SOURCES);
  const language = enumParam(query, "language", LANGUAGES);
  const step = enumParam(query, "step", FUNNEL_STEPS);

  let productIds: Set<string> | null = null;
  if (categoryId || brand) {
    const categories = categoryId
      ? new Set([
          categoryId,
          ...db.categories
            .filter((category) => category.parentId === categoryId)
            .map((category) => category.id),
        ])
      : null;
    productIds = new Set(
      db.products
        .filter(
          (product) =>
            (!categories || categories.has(product.categoryId)) &&
            (!brand || (product.brand ?? "").toLowerCase() === brand),
        )
        .map((product) => product.id),
    );
  }

  const searched = (cart: ShoppingCartRecord): boolean => {
    if (!search) return true;
    const upper = search.toUpperCase();
    if (upper.startsWith("CRT")) return cart.cartId.startsWith(upper);
    if (cart.order?.orderNumber === upper) return true;
    const account = cart.customerId
      ? db.customers.find((customer) => customer.id === cart.customerId)
      : undefined;
    const order = cart.order
      ? db.orders.find((found) => found.id === cart.order?.orderId)
      : undefined;
    const person = account ?? order?.customer;
    return person
      ? wordsMatch(search, [person.firstName, person.lastName, person.email])
      : false;
  };

  return db.shoppingCarts.filter((cart) => {
    if (customerType && cart.customerType !== customerType) return false;
    if (days) {
      const day = berlinDay(Date.parse(cart.createdAt));
      if (day < days.from || day > days.to) return false;
    }
    if (productId && !cart.items.some((item) => item.productId === productId)) {
      return false;
    }
    if (
      productIds &&
      !cart.items.some((item) => productIds?.has(item.productId))
    ) {
      return false;
    }
    if (minValue !== undefined && cart.totals.total < minValue) return false;
    if (maxValue !== undefined && cart.totals.total > maxValue) return false;
    if (device && cart.client?.device !== device) return false;
    if (os && cart.client?.os !== os) return false;
    if (browser && cart.client?.browser !== browser) return false;
    if (source && cart.source !== source) return false;
    if (language && cart.locale !== language) return false;
    if (step && cartStepOf(cart) !== step) return false;
    return searched(cart);
  });
}

function countsOf(db: Db, carts: ShoppingCartRecord[], now: number) {
  const counts = emptyFigures();
  for (const cart of carts) {
    counts[cartStatusOf(cart, db.shoppingCartSettings, now)] += 1;
    counts.total += 1;
    if (cart.recovered) counts.recovered += 1;
  }
  return counts;
}

// --- The figures --------------------------------------------------------------

const BERLIN_CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin",
  weekday: "short",
  hour: "2-digit",
  hourCycle: "h23",
});
const WEEKDAY_NUMBER: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/** The weekday (1 is Monday) and the hour of a moment in the time of the shop. */
function berlinClock(at: string): { weekday: number; hour: number } {
  const parts = BERLIN_CLOCK.formatToParts(new Date(at));
  const of = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    weekday: WEEKDAY_NUMBER[of("weekday")] ?? 1,
    hour: Number(of("hour")) % 24,
  };
}

/** Which band a number falls into: `from` included, `to` excluded. */
function bandOf<K extends string>(
  value: number,
  bands: readonly { key: K; from: number; to: number | null }[],
): K {
  const found = bands.find((band) => band.to === null || value < band.to);
  return (found ?? bands[bands.length - 1]!).key;
}

/**
 * The same carts by what is known of their visit. A kind the record does
 * not know is `unknown`.
 */
function insightsOf(
  carts: ShoppingCartRecord[],
  settings: ShoppingCartSettings,
  now: number,
  limit: number,
): CartInsights {
  const worthOf = (cart: ShoppingCartRecord) =>
    cart.convertedTotal ?? cart.totals.total;

  /** One row per kind, the most carts first, or in the order given. */
  const rows = (
    keyOf: (cart: ShoppingCartRecord) => string | null,
    order?: readonly string[],
  ): CartInsightRow[] => {
    const kinds = new Map<
      string,
      { carts: number; converted: number; abandoned: number; value: number }
    >();
    for (const key of order ?? []) {
      kinds.set(key, { carts: 0, converted: 0, abandoned: 0, value: 0 });
    }
    for (const cart of carts) {
      const key = keyOf(cart);
      if (key === null) continue;
      const kind = kinds.get(key) ?? {
        carts: 0,
        converted: 0,
        abandoned: 0,
        value: 0,
      };
      const status = cartStatusOf(cart, settings, now);
      kind.carts += 1;
      kind.value += worthOf(cart);
      if (status === "converted") kind.converted += 1;
      if (status === "abandoned") kind.abandoned += 1;
      kinds.set(key, kind);
    }
    const list = [...kinds.entries()].map(([key, kind]) => ({
      key,
      ...kind,
      conversionRate: percent(kind.converted, kind.carts),
      abandonmentRate: percent(kind.abandoned, kind.carts),
    }));
    return order
      ? list
      : list.sort(
          (a, b) => b.carts - a.carts || a.key.localeCompare(b.key, "en"),
        );
  };

  // A cart that came further came through the steps before.
  const at = new Map<CartStep, number>();
  for (const cart of carts) {
    const step = cartStepOf(cart);
    at.set(step, (at.get(step) ?? 0) + 1);
  }
  const reached = FUNNEL_STEPS.map((_, index) =>
    FUNNEL_STEPS.slice(index).reduce(
      (sum, step) => sum + (at.get(step) ?? 0),
      0,
    ),
  );

  const codes = new Map<
    string,
    { carts: number; accepted: number; refused: number; converted: number }
  >();
  for (const cart of carts) {
    if (!cart.discount) continue;
    const row = codes.get(cart.discount.code) ?? {
      carts: 0,
      accepted: 0,
      refused: 0,
      converted: 0,
    };
    row.carts += 1;
    row[cart.discount.outcome] += 1;
    if (!cart.open) row.converted += 1;
    codes.set(cart.discount.code, row);
  }

  const weekdays = Array.from({ length: 7 }, (_, index) => ({
    weekday: index + 1,
    carts: 0,
    converted: 0,
  }));
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    carts: 0,
    converted: 0,
  }));
  for (const cart of carts) {
    const clock = berlinClock(cart.createdAt);
    const paid = cart.open ? 0 : 1;
    const day = weekdays[clock.weekday - 1]!;
    day.carts += 1;
    day.converted += paid;
    const hour = hours[clock.hour]!;
    hour.carts += 1;
    hour.converted += paid;
  }

  const bought = carts
    .filter((cart) => !cart.open && cart.convertedAt)
    .map(
      (cart) =>
        (Date.parse(cart.convertedAt as string) - Date.parse(cart.createdAt)) /
        MINUTE,
    );

  return {
    funnel: FUNNEL_STEPS.map((step, index) => ({
      step,
      carts: reached[index] ?? 0,
      share: percent(reached[index] ?? 0, carts.length),
      fromPrevious:
        index === 0
          ? null
          : percent(reached[index] ?? 0, reached[index - 1] ?? 0),
    })),
    devices: rows((cart) => cart.client?.device ?? "unknown"),
    operatingSystems: rows((cart) => cart.client?.os ?? "unknown"),
    browsers: rows((cart) => cart.client?.browser ?? "unknown"),
    languages: rows((cart) => cart.locale ?? "unknown"),
    sources: rows((cart) => cart.source ?? "unknown"),
    // Only the carts of a tagged link.
    campaigns: rows((cart) => cart.campaign?.name ?? null).slice(0, limit),
    customers: rows((cart) =>
      cart.customerType === "guest"
        ? "guest"
        : (cart.customerKind ?? "unknown"),
    ),
    valueBands: rows(
      (cart) => bandOf(worthOf(cart), VALUE_BANDS),
      VALUE_BANDS.map((band) => band.key),
    ).map((row, index) => ({
      ...row,
      from: VALUE_BANDS[index]?.from ?? 0,
      to: VALUE_BANDS[index]?.to ?? null,
    })),
    freeDelivery: rows(
      (cart) =>
        cart.freeDelivery === true
          ? "reached"
          : cart.freeDelivery === false
            ? "not_reached"
            : "unknown",
      ["reached", "not_reached", "unknown"],
    ),
    stockIssue: rows(
      (cart) => (cart.stockIssueAt ? "yes" : "no"),
      ["yes", "no"],
    ),
    discounts: rows(
      (cart) => cart.discount?.outcome ?? "none",
      ["accepted", "refused", "none"],
    ),
    discountCodes: [...codes.entries()]
      .map(([code, row]) => ({ code, ...row }))
      .sort((a, b) => b.carts - a.carts || (a.code < b.code ? -1 : 1))
      .slice(0, limit),
    weekdays,
    hours,
    timeToBuy: {
      carts: bought.length,
      averageMinutes:
        bought.length === 0
          ? 0
          : Math.round(
              bought.reduce((sum, minutes) => sum + minutes, 0) / bought.length,
            ),
      bands: TIME_TO_BUY_BANDS.map((band) => ({
        key: band.key,
        from: band.from,
        to: band.to,
        carts: bought.filter(
          (minutes) => bandOf(minutes, TIME_TO_BUY_BANDS) === band.key,
        ).length,
      })),
    },
  };
}

function analyticsOf(
  db: Db,
  query: URLSearchParams,
  now: number,
): CartAnalytics {
  const range = resolveRange(query, now);
  const customerType = enumParam(query, "customerType", CUSTOMER_TYPES);
  const limit = intParam(query, "limit", 10, 1, 50);
  const settings = db.shoppingCartSettings;
  const carts = db.shoppingCarts.filter((cart) => {
    const day = berlinDay(Date.parse(cart.createdAt));
    return (
      day >= range.from &&
      day <= range.to &&
      (!customerType || cart.customerType === customerType)
    );
  });

  const of = (type?: CartCustomerType): CartAnalyticsFigures => {
    const counts = emptyFigures();
    const value = emptyFigures();
    for (const cart of carts) {
      if (type && cart.customerType !== type) continue;
      const status = cartStatusOf(cart, settings, now);
      // A converted cart is worth what was paid for its order.
      const worth = cart.convertedTotal ?? cart.totals.total;
      counts[status] += 1;
      counts.total += 1;
      value[status] += worth;
      value.total += worth;
      if (cart.recovered) {
        counts.recovered += 1;
        value.recovered += cart.convertedTotal ?? 0;
      }
    }
    return {
      counts,
      value,
      conversionRate: percent(counts.converted, counts.total),
      abandonmentRate: percent(counts.abandoned, counts.total),
      averageCartValue:
        counts.total === 0 ? 0 : Math.round(value.total / counts.total),
      recoveredRevenue: value.recovered,
    };
  };

  type Tally = { units: number; carts: Set<string>; times: number };
  const rank = (
    entries: { productId: string; cartId: string; units: number }[],
    withTimes: boolean,
  ): CartProductRank[] => {
    const tallies = new Map<string, Tally>();
    for (const entry of entries) {
      const tally = tallies.get(entry.productId) ?? {
        units: 0,
        carts: new Set<string>(),
        times: 0,
      };
      tally.units += entry.units;
      tally.carts.add(entry.cartId);
      tally.times += 1;
      tallies.set(entry.productId, tally);
    }
    return [...tallies]
      .sort(
        ([idA, a], [idB, b]) =>
          b.units - a.units ||
          b.carts.size - a.carts.size ||
          (idA < idB ? -1 : 1),
      )
      .slice(0, limit)
      .map(([productId, tally]) => ({
        ...productName(db, productId),
        units: tally.units,
        carts: tally.carts.size,
        ...(withTimes ? { times: tally.times } : {}),
      }));
  };
  const happened = (type: "added" | "removed") =>
    carts.flatMap((cart) =>
      cart.events
        .filter((event) => event.type === type && event.productId)
        .map((event) => ({
          productId: event.productId as string,
          cartId: cart.id,
          units:
            type === "added"
              ? (event.quantity ?? 0)
              : (event.previousQuantity ?? 0),
        })),
    );
  const held = (wanted: CartStatus) =>
    carts
      .filter((cart) => cartStatusOf(cart, settings, now) === wanted)
      .flatMap((cart) =>
        cart.items.map((item) => ({
          productId: item.productId,
          cartId: cart.id,
          units: item.quantity,
        })),
      );

  return {
    range,
    periods: {
      inactiveAfterMinutes: settings.inactiveAfterMinutes,
      abandonedAfterHours: settings.abandonedAfterHours,
      retentionDays: settings.retentionDays,
    },
    ...of(),
    customerTypes: { registered: of("registered"), guest: of("guest") },
    products: {
      added: rank(happened("added"), true),
      removed: rank(happened("removed"), true),
      abandoned: rank(held("abandoned"), false),
      purchased: rank(held("converted"), false),
    },
    insights: insightsOf(carts, settings, now, limit),
  };
}

// --- Routes -------------------------------------------------------------------

const settingsBody = z.strictObject({
  enabled: z.boolean().optional(),
  inactiveAfterMinutes: z.number().int().min(5).max(1440).optional(),
  abandonedAfterHours: z.number().int().min(1).max(720).optional(),
  retentionDays: z.number().int().min(7).max(730).optional(),
});

export function registerShoppingCarts(router: Router): void {
  const base = "/v1/admin/shopping-carts";
  const read = { permission: "carts.read" };

  router.get(base, read, (ctx) => {
    const status = enumParam(ctx.query, "status", STATUS_FILTERS);
    const matching = filtered(ctx.db, ctx.query);
    const wanted = status
      ? matching.filter((cart) =>
          status === "recovered"
            ? cart.recovered
            : cartStatusOf(cart, ctx.db.shoppingCartSettings, ctx.now) ===
              status,
        )
      : matching;
    // The last changed first, unless the request sorts otherwise.
    const query = new URLSearchParams(ctx.query);
    if (!query.get("sort")) query.set("sort", "lastActivityAt:desc");
    const page = sortedCursorPage(wanted, query, {
      lastActivityAt: (cart) => cart.lastActivityAt,
      createdAt: (cart) => cart.createdAt,
      value: (cart) => cart.totals.total,
    });
    return json({
      items: page.items.map((cart) => rowView(ctx.db, cart, ctx.now)),
      nextCursor: page.nextCursor,
      // The numbers of the tabs, whatever `status` asks for: first page only.
      ...(ctx.query.get("cursor")
        ? {}
        : { counts: countsOf(ctx.db, matching, ctx.now) }),
    });
  });

  router.get(`${base}/analytics`, read, (ctx) =>
    json(analyticsOf(ctx.db, ctx.query, ctx.now)),
  );

  router.get(`${base}/settings`, read, (ctx) =>
    json({ shoppingCarts: ctx.db.shoppingCartSettings }),
  );

  router.put(
    `${base}/settings`,
    { permission: "settings.manage" },
    async (ctx) => {
      const input = await ctx.body(settingsBody);
      const before = ctx.db.shoppingCartSettings;
      const next: ShoppingCartSettings = {
        enabled: input.enabled ?? before.enabled,
        inactiveAfterMinutes:
          input.inactiveAfterMinutes ?? before.inactiveAfterMinutes,
        abandonedAfterHours:
          input.abandonedAfterHours ?? before.abandonedAfterHours,
        retentionDays: input.retentionDays ?? before.retentionDays,
      };
      // The API names which rule was broken; `details` is a list of sentences.
      if (next.inactiveAfterMinutes >= next.abandonedAfterHours * 60) {
        throw fail(
          400,
          "VALIDATION_FAILED",
          "A cart must become inactive before it is abandoned.",
          ["inactiveAfterMinutes must be shorter than abandonedAfterHours"],
        );
      }
      if (next.retentionDays * 24 <= next.abandonedAfterHours) {
        throw fail(
          400,
          "VALIDATION_FAILED",
          "A cart must be kept longer than it takes to be abandoned.",
          ["retentionDays must be longer than abandonedAfterHours"],
        );
      }
      ctx.db.shoppingCartSettings = next;
      return json({ shoppingCarts: next });
    },
  );

  router.get(`${base}/:id`, read, (ctx) => {
    const cart = ctx.db.shoppingCarts.find(
      (record) => record.id === ctx.params.id,
    );
    if (!cart) {
      throw fail(
        404,
        "SHOPPING_CART_NOT_FOUND",
        "This cart is not recorded, or its record was deleted.",
      );
    }
    return json({ cart: detailView(ctx.db, cart, ctx.now) });
  });
}

// --- Demo data ----------------------------------------------------------------

/** `CRT-` and eight letters and digits without 0, O, 1, I and L. */
const CART_ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function demoCartId(index: number): string {
  let state = (index + 1) * 2654435761;
  let code = "";
  for (let at = 0; at < 8; at += 1) {
    state = (state * 1103515245 + 12345) >>> 0;
    code += CART_ID_ALPHABET[state % CART_ID_ALPHABET.length];
  }
  return `CRT-${code}`;
}

const lineOf = (
  product: ProductRecord,
  variantIndex: number,
  quantity: number,
): CartLine => {
  const variant =
    product.variants[variantIndex % product.variants.length] ??
    product.variants[0]!;
  const unitPrice = variant.salePrice ?? variant.regularPrice;
  return {
    productId: product.id,
    variantId: variant.id,
    quantity,
    unitPrice,
    lineTotal: unitPrice * quantity,
  };
};

/**
 * Twelve carts in every state the module knows: carts of customers and of
 * visitors that are shopped in now, quiet ones, an empty one, abandoned
 * ones with and without a yes to marketing emails, a checkout that waits
 * for its payment, and converted ones, one of them recovered.
 */
export function seedShoppingCarts(db: Db, now: number): void {
  const products = db.products.filter(
    (product) => product.status === "active" && product.variants.length > 0,
  );
  if (products.length === 0) return;
  const pick = (index: number) => products[index % products.length]!;
  const accounts = db.customers.filter(
    (customer) => customer.status === "active" && customer.kind !== "guest",
  );
  const consenting = accounts.find(
    (customer) => customer.communication.marketingOptIn,
  );
  const refusing = accounts.find(
    (customer) => !customer.communication.marketingOptIn,
  );
  const others = accounts.filter(
    (customer) => customer !== consenting && customer !== refusing,
  );
  let made = 0;
  // Codes of the demo data, so a code of a cart can be found in the list of codes.
  const codeA = db.discountCodes[0]?.code ?? "WELCOME10";
  const codeB = db.discountCodes[1]?.code ?? "SPRING5";
  const newsletter = {
    source: "newsletter",
    medium: "email",
    name: "diwali 2026",
  };

  const record = (input: {
    createdAt: number;
    lastActivityAt: number;
    customerId: string | null;
    customerType: CartCustomerType;
    items: CartLine[];
    /** What happened between the first product and the last change. */
    events?: CartEventRecord[];
    deliveryFee?: number;
    abandonedAt?: number;
    order?: OrderRecord;
    checkoutAt?: number;
    paidAt?: number;
    /** What the record knows of the visit; left out for a cart from before 2026-12-27. */
    visit?: CartVisitRecord;
    /** Entries of the visit: the checkout page, a discount code, a sold-out pack size. */
    visitEvents?: CartEventRecord[];
  }): void => {
    const subtotal = input.items.reduce((sum, item) => sum + item.lineTotal, 0);
    const deliveryFee = subtotal === 0 ? 0 : (input.deliveryFee ?? 499);
    const events: CartEventRecord[] = [
      { at: iso(input.createdAt), type: "created" },
      ...(input.events ??
        input.items.map((item, index) => ({
          at: iso(input.createdAt + index * 2 * MINUTE),
          type: "added" as const,
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
          previousQuantity: null,
        }))),
    ];
    const paid = input.paidAt !== undefined && input.order !== undefined;
    if (input.abandonedAt !== undefined) {
      events.push({
        at: iso(input.checkoutAt ?? input.lastActivityAt),
        type: "reactivated",
      });
    }
    if (input.order && input.checkoutAt !== undefined) {
      events.push({
        at: iso(input.checkoutAt),
        type: "checkout_started",
        orderNumber: input.order.orderNumber,
      });
    }
    if (paid) {
      events.push({
        at: iso(input.paidAt as number),
        type: "converted",
        orderNumber: input.order?.orderNumber,
      });
    }
    events.push(...(input.visitEvents ?? []));
    // The oldest first; entries of one moment keep their order.
    events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    db.shoppingCarts.push({
      ...input.visit,
      id: newId(input.createdAt),
      cartId: demoCartId(made),
      open: !paid,
      customerType: input.customerType,
      customerId: input.customerId,
      items: input.items,
      units: input.items.reduce((sum, item) => sum + item.quantity, 0),
      totals: input.order
        ? {
            subtotal: input.order.totals.subtotal,
            discount: input.order.totals.discount + input.order.totals.rewards,
            deliveryFee: input.order.totals.deliveryFee,
            total: input.order.totals.total,
          }
        : { subtotal, discount: 0, deliveryFee, total: subtotal + deliveryFee },
      createdAt: iso(input.createdAt),
      lastActivityAt: iso(input.lastActivityAt),
      abandonedAt:
        input.abandonedAt !== undefined ? iso(input.abandonedAt) : null,
      recovered: paid && input.abandonedAt !== undefined,
      convertedAt: paid ? iso(input.paidAt as number) : null,
      convertedTotal: paid ? (input.order?.payment.paidAmount ?? null) : null,
      order:
        input.order && input.checkoutAt !== undefined
          ? {
              orderId: input.order.id,
              orderNumber: input.order.orderNumber,
              startedAt: iso(input.checkoutAt),
            }
          : null,
      events,
    });
    made += 1;
  };

  const linesOfOrder = (order: OrderRecord): CartLine[] =>
    order.items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
    }));

  // --- Open carts --------------------------------------------------------------
  // Shopped in now, by a customer: a quantity was raised a moment ago.
  {
    const rice = lineOf(pick(0), 0, 3);
    const dal = lineOf(pick(1), 0, 1);
    const at = now - 50 * MINUTE;
    record({
      createdAt: at,
      lastActivityAt: now - 4 * MINUTE,
      customerId: (others[0] ?? consenting ?? refusing)?.id ?? null,
      customerType: "registered",
      items: [rice, dal],
      visit: {
        client: { device: "mobile", os: "android", browser: "chrome" },
        locale: "de",
        source: "email",
        campaign: newsletter,
        customerKind: "returning",
        freeDelivery: false,
        checkoutViewedAt: iso(now - 6 * MINUTE),
        discount: { code: codeA, outcome: "accepted" },
      },
      visitEvents: [
        { at: iso(now - 6 * MINUTE), type: "checkout_viewed" },
        { at: iso(now - 5 * MINUTE), type: "discount_accepted", code: codeA },
      ],
      events: [
        {
          at: iso(at),
          type: "added",
          productId: rice.productId,
          variantId: rice.variantId,
          quantity: 2,
          previousQuantity: null,
        },
        {
          at: iso(at + 3 * MINUTE),
          type: "added",
          productId: dal.productId,
          variantId: dal.variantId,
          quantity: 1,
          previousQuantity: null,
        },
        {
          at: iso(now - 4 * MINUTE),
          type: "quantity_changed",
          productId: rice.productId,
          variantId: rice.variantId,
          quantity: 3,
          previousQuantity: 2,
        },
      ],
    });
  }
  // Shopped in now, by a visitor who allows analytics: nobody is known.
  record({
    createdAt: now - 12 * MINUTE,
    lastActivityAt: now - 9 * MINUTE,
    customerId: null,
    customerType: "guest",
    items: [lineOf(pick(2), 0, 1)],
    visit: {
      client: { device: "desktop", os: "windows", browser: "edge" },
      locale: "en",
      source: "search",
      freeDelivery: false,
    },
  });
  // Quiet for three hours: inactive.
  record({
    createdAt: now - 4 * HOUR,
    lastActivityAt: now - 3 * HOUR,
    customerId: (others[1] ?? refusing ?? consenting)?.id ?? null,
    customerType: "registered",
    items: [lineOf(pick(3), 0, 2), lineOf(pick(4), 0, 1)],
    // The customer did not allow analytics: the device is known, the source is not.
    visit: {
      client: { device: "tablet", os: "ios", browser: "safari" },
      locale: "de",
      customerKind: "new",
      freeDelivery: true,
      discount: { code: codeB, outcome: "refused", reason: "below_minimum" },
    },
    visitEvents: [
      {
        at: iso(now - 3 * HOUR),
        type: "discount_refused",
        code: codeB,
        reason: "below_minimum",
      },
    ],
  });
  // Emptied two days ago: an empty cart stays inactive however long.
  {
    const gone = lineOf(pick(5), 0, 2);
    const at = now - 2 * DAY - 2 * HOUR;
    record({
      createdAt: at,
      lastActivityAt: at + 20 * MINUTE,
      customerId: (others[2] ?? consenting ?? refusing)?.id ?? null,
      customerType: "registered",
      items: [],
      visit: {
        client: { device: "mobile", os: "ios", browser: "safari" },
        locale: "en",
        source: "direct",
        customerKind: "returning",
        freeDelivery: false,
        stockIssueAt: iso(at + 10 * MINUTE),
      },
      visitEvents: [
        {
          at: iso(at + 10 * MINUTE),
          type: "out_of_stock",
          productId: gone.productId,
          variantId: gone.variantId,
          quantity: 2,
        },
      ],
      events: [
        {
          at: iso(at),
          type: "added",
          productId: gone.productId,
          variantId: gone.variantId,
          quantity: 2,
          previousQuantity: null,
        },
        {
          at: iso(at + 20 * MINUTE),
          type: "removed",
          productId: gone.productId,
          variantId: gone.variantId,
          quantity: 0,
          previousQuantity: 2,
        },
      ],
    });
  }
  // Abandoned, the customer agreed to marketing emails: a reminder would be allowed.
  record({
    createdAt: now - 31 * HOUR,
    lastActivityAt: now - 30 * HOUR,
    customerId: consenting?.id ?? null,
    customerType: "registered",
    items: [lineOf(pick(0), 1, 2), lineOf(pick(6), 0, 1)],
    visit: {
      client: { device: "desktop", os: "macos", browser: "safari" },
      locale: "de",
      source: "social",
      campaign: { source: "instagram", medium: "social", name: "winter sale" },
      customerKind: "returning",
      freeDelivery: false,
      checkoutViewedAt: iso(now - 30 * HOUR),
    },
    visitEvents: [{ at: iso(now - 30 * HOUR), type: "checkout_viewed" }],
  });
  // Abandoned, no yes to marketing emails. A record from before the visit was
  // kept: it says nothing about its device or its source.
  record({
    createdAt: now - 3 * DAY - HOUR,
    lastActivityAt: now - 3 * DAY,
    customerId: refusing?.id ?? null,
    customerType: "registered",
    items: [lineOf(pick(1), 0, 4)],
  });
  // Abandoned by a visitor: no address is known.
  record({
    createdAt: now - 2 * DAY - 3 * HOUR,
    lastActivityAt: now - 2 * DAY,
    customerId: null,
    customerType: "guest",
    items: [lineOf(pick(7), 0, 1), lineOf(pick(2), 0, 2)],
    visit: {
      client: { device: "mobile", os: "android", browser: "samsung" },
      locale: "de",
      source: "ads",
      campaign: { source: "google", medium: "cpc", name: "basmati" },
      freeDelivery: false,
      discount: { code: "OLD5", outcome: "refused", reason: "expired" },
    },
    visitEvents: [
      {
        at: iso(now - 2 * DAY),
        type: "discount_refused",
        code: "OLD5",
        reason: "expired",
      },
    ],
  });

  // --- Carts that reached the checkout --------------------------------------------
  const waiting = db.orders.find(
    (order) => order.status === "pending_payment" && !order.isGuest,
  );
  if (waiting) {
    const at = Date.parse(waiting.placedAt);
    record({
      createdAt: at - 25 * MINUTE,
      lastActivityAt: at,
      customerId: waiting.customer.id,
      customerType: "registered",
      items: linesOfOrder(waiting),
      order: waiting,
      checkoutAt: at,
      visit: {
        client: { device: "desktop", os: "windows", browser: "chrome" },
        locale: "en",
        source: "direct",
        customerKind: "returning",
        freeDelivery: true,
        checkoutViewedAt: iso(at - 3 * MINUTE),
      },
      visitEvents: [{ at: iso(at - 3 * MINUTE), type: "checkout_viewed" }],
    });
  }
  const givenUp = db.orders.find(
    (order) => order.status === "cancelled" && !order.payment.paidAt,
  );
  if (givenUp) {
    const at = Date.parse(givenUp.placedAt);
    record({
      createdAt: at - 40 * MINUTE,
      lastActivityAt: at,
      customerId: givenUp.isGuest ? null : givenUp.customer.id,
      customerType: givenUp.isGuest ? "guest" : "registered",
      items: linesOfOrder(givenUp),
      order: givenUp,
      checkoutAt: at,
      visit: {
        client: { device: "mobile", os: "android", browser: "chrome" },
        locale: "de",
        source: "referral",
        ...(givenUp.isGuest ? {} : { customerKind: "new" as const }),
        freeDelivery: false,
        checkoutViewedAt: iso(at - 2 * MINUTE),
      },
      visitEvents: [{ at: iso(at - 2 * MINUTE), type: "checkout_viewed" }],
    });
  }
  const paidOrders = db.orders
    .filter((order) => order.payment.paidAt)
    .sort((a, b) => (a.placedAt < b.placedAt ? 1 : -1));
  const ofAccount = paidOrders.filter((order) => !order.isGuest);
  const ofGuest = paidOrders.filter((order) => order.isGuest);
  const convert = (
    order: OrderRecord | undefined,
    recovered: boolean,
    visit: CartVisitRecord,
  ) => {
    if (!order) return;
    const checkoutAt = Date.parse(order.placedAt);
    const paidAt = Date.parse(order.payment.paidAt as string);
    record({
      createdAt: checkoutAt - (recovered ? 2 * DAY : 35 * MINUTE),
      lastActivityAt: paidAt,
      customerId: order.isGuest ? null : order.customer.id,
      customerType: order.isGuest ? "guest" : "registered",
      items: linesOfOrder(order),
      order,
      checkoutAt,
      paidAt,
      abandonedAt: recovered ? checkoutAt - 20 * HOUR : undefined,
      visit: {
        ...visit,
        ...(order.isGuest ? {} : { customerKind: "returning" as const }),
        checkoutViewedAt: iso(checkoutAt - 2 * MINUTE),
      },
      visitEvents: [
        { at: iso(checkoutAt - 2 * MINUTE), type: "checkout_viewed" },
      ],
    });
  };
  convert(ofAccount[0], false, {
    client: { device: "desktop", os: "linux", browser: "firefox" },
    locale: "en",
    source: "search",
    freeDelivery: true,
  });
  // Left for two days, then paid: recovered.
  convert(ofAccount[1], true, {
    client: { device: "mobile", os: "ios", browser: "safari" },
    locale: "de",
    source: "email",
    campaign: newsletter,
    freeDelivery: true,
  });
  convert(ofGuest[0], false, {
    client: { device: "tablet", os: "android", browser: "chrome" },
    locale: "en",
    source: "social",
    freeDelivery: false,
  });
}
