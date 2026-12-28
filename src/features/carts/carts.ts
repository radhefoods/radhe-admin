// The words and the small rules of the Shopping Carts pages (47). Nothing
// here works out what a cart counts as, or whether a reminder email may
// go: the status, the counts, the rates, every amount and every answer
// about a reminder come from the API.

import type { Route } from "next";
import {
  CART_BROWSERS,
  CART_DEVICES,
  CART_LANGUAGES,
  CART_OPERATING_SYSTEMS,
  CART_SOURCES,
  CART_STEPS,
  type CartBrowser,
  type CartCustomerType,
  type CartDevice,
  type CartEvent,
  type CartFigures,
  type CartFilters,
  type CartLanguage,
  type CartOperatingSystem,
  type CartReminderKind,
  type CartReminderReason,
  type CartReminderStatus,
  type CartReminderSummary,
  type CartSortField,
  type CartSource,
  type CartStatusFilter,
  type CartStep,
  type CartTimeBand,
  type CartValueBand,
  type SentCartReminder,
  type ShoppingCart,
  type SortParam,
} from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";
import { formatMoney, parseEuros } from "@/lib/format/money";
import { LOCALE_LABEL, translated } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import type { Tone } from "@/lib/status";

/** One view of the list: a page of its own with a preset `status`. */
export interface CartTab {
  /** `undefined`: all carts. */
  status: CartStatusFilter | undefined;
  label: string;
  /** The title of the page. */
  title: string;
  href: Route;
  /** Which number of `counts` stands on the tab. */
  count: keyof CartFigures;
  description: string;
}

export const CART_TABS: readonly CartTab[] = [
  {
    status: undefined,
    label: "All",
    title: "All Carts",
    href: routes.carts,
    count: "total",
    description:
      "Every cart the shop has on record, from its first product to its paid order: of signed-in customers always, of visitors when they allow analytics.",
  },
  {
    status: "active",
    label: "Active",
    title: "Active Carts",
    href: routes.cartsActive,
    count: "active",
    description:
      "Carts that changed within the inactivity period: somebody is shopping in them now.",
  },
  {
    status: "inactive",
    label: "Inactive",
    title: "Inactive Carts",
    href: routes.cartsInactive,
    count: "inactive",
    description:
      "Carts that have been quiet for longer than the inactivity period and are not abandoned yet. An empty cart stays here.",
  },
  {
    status: "abandoned",
    label: "Abandoned",
    title: "Abandoned Carts",
    href: routes.cartsAbandoned,
    count: "abandoned",
    description:
      "Carts with something in them that did not change for the abandonment period and were never paid.",
  },
  {
    status: "converted",
    label: "Converted",
    title: "Converted Carts",
    href: routes.cartsConverted,
    count: "converted",
    description: "Carts whose order was paid.",
  },
  {
    status: "recovered",
    label: "Recovered",
    title: "Recovered Carts",
    href: routes.cartsRecovered,
    count: "recovered",
    description:
      "Converted carts that had been abandoned before: the customer came back and paid.",
  },
];

export function cartTab(status: CartStatusFilter | undefined): CartTab {
  return CART_TABS.find((tab) => tab.status === status) ?? CART_TABS[0]!;
}

export const CUSTOMER_TYPE_LABEL: Record<CartCustomerType, string> = {
  registered: "Registered",
  guest: "Guest",
};

export const CUSTOMER_TYPE_OPTIONS = (
  Object.keys(CUSTOMER_TYPE_LABEL) as CartCustomerType[]
).map((value) => ({ value, label: CUSTOMER_TYPE_LABEL[value] }));

export function customerTypeLabel(type: string): string {
  return CUSTOMER_TYPE_LABEL[type as CartCustomerType] ?? type;
}

// --- What is known of the visit (since 2026-12-27) ----------------------------
// The API keeps kinds only. A kind the panel does not know is shown as the
// API names it; `unknown` stands for the carts whose record does not say.

export const DEVICE_LABEL: Record<CartDevice, string> = {
  mobile: "Mobile",
  tablet: "Tablet",
  desktop: "Desktop",
  other: "Other",
};

export const OS_LABEL: Record<CartOperatingSystem, string> = {
  android: "Android",
  ios: "iOS",
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  chromeos: "ChromeOS",
  other: "Other",
};

export const BROWSER_LABEL: Record<CartBrowser, string> = {
  chrome: "Chrome",
  safari: "Safari",
  firefox: "Firefox",
  edge: "Edge",
  samsung: "Samsung Internet",
  opera: "Opera",
  other: "Other",
};

export const SOURCE_LABEL: Record<CartSource, string> = {
  direct: "Direct",
  search: "Search",
  social: "Social",
  email: "Email",
  ads: "Ads",
  referral: "Referral",
};

export const STEP_LABEL: Record<CartStep, string> = {
  cart: "Cart",
  checkout: "Checkout",
  payment: "Payment",
  paid: "Paid",
};

export const CART_LANGUAGE_LABEL: Record<CartLanguage, string> = LOCALE_LABEL;

/** New or returning accounts, and the visitors. */
export const CUSTOMER_KIND_LABEL: Record<string, string> = {
  new: "New",
  returning: "Returning",
  guest: "Guest",
};

export const FREE_DELIVERY_LABEL: Record<string, string> = {
  reached: "Reached",
  not_reached: "Not reached",
};

export const YES_NO_LABEL: Record<string, string> = { yes: "Yes", no: "No" };

export const DISCOUNT_OUTCOME_LABEL: Record<string, string> = {
  accepted: "Accepted",
  refused: "Refused",
  none: "None",
};

/** What stands for the carts whose record does not say. */
export const NOT_KNOWN = "Not known";

/**
 * The word for a kind: the panel's when it knows the kind, "Not known" for
 * `unknown`, and the API's own name for one that came later.
 */
export function kindLabel(labels: Record<string, string>, key: string): string {
  return labels[key] ?? (key === "unknown" ? NOT_KNOWN : key);
}

const optionsOf = <T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
) => values.map((value) => ({ value, label: labels[value] }));

export const DEVICE_OPTIONS = optionsOf(CART_DEVICES, DEVICE_LABEL);
export const OS_OPTIONS = optionsOf(CART_OPERATING_SYSTEMS, OS_LABEL);
export const BROWSER_OPTIONS = optionsOf(CART_BROWSERS, BROWSER_LABEL);
export const SOURCE_OPTIONS = optionsOf(CART_SOURCES, SOURCE_LABEL);
export const LANGUAGE_OPTIONS = optionsOf(CART_LANGUAGES, CART_LANGUAGE_LABEL);
export const STEP_OPTIONS = optionsOf(CART_STEPS, STEP_LABEL);

/**
 * Why the checkout refused a discount code, in the words of the panel. The
 * reasons are the ones of the checkout (docs/reference/backend/discount-codes.md);
 * one the panel does not know is shown as it is.
 */
const DISCOUNT_REASON_TEXT: Record<string, string> = {
  not_found: "the code does not exist",
  inactive: "the code is switched off",
  not_started: "the code is not valid yet",
  expired: "the code has expired",
  exhausted: "the code is used up",
  already_used: "the customer has used it already",
  below_minimum: "the goods are worth less than the code requires",
  nothing_eligible: "every product it is for is on sale already",
  no_matching_products: "the cart has none of the products the code is for",
  sign_in_required: "the code is for customers with an account",
  email_required:
    "the code is for certain email addresses, and none was given yet",
  email_verification_required: "the email address was not confirmed",
  email_not_eligible: "the code is not for this email address",
};

export function discountReasonText(reason: string): string {
  return DISCOUNT_REASON_TEXT[reason] ?? reason;
}

/** "€25" for whole euros, the full amount otherwise. */
function euroBorder(cents: number): string {
  const money = formatMoney(cents);
  return money.endsWith(".00") ? money.slice(0, -3) : money;
}

/** "Under €25", "€25 to €50", "€100 and more": the borders are the API's. */
export function valueBandLabel(
  band: Pick<CartValueBand, "key" | "from" | "to">,
): string {
  if (band.key === "unknown") return NOT_KNOWN;
  if (band.to === null) return `${euroBorder(band.from)} and more`;
  if (band.from === 0) return `Under ${euroBorder(band.to)}`;
  return `${euroBorder(band.from)} to ${euroBorder(band.to)}`;
}

const TIME_BAND_LABEL: Record<string, string> = {
  within_1_hour: "Within 1 hour",
  within_1_day: "Within 1 day",
  within_3_days: "Within 3 days",
  longer: "Longer",
};

export function timeBandLabel(band: Pick<CartTimeBand, "key">): string {
  return kindLabel(TIME_BAND_LABEL, band.key);
}

/** 1 is Monday, 7 Sunday. */
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function weekdayLabel(weekday: number): string {
  return WEEKDAYS[weekday - 1] ?? String(weekday);
}

/** "09:00" for the hour 9. */
export function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** The orders of the list. Nothing chosen: the last changed first, as the API sorts. */
export const CART_SORTS = [
  "lastActivityAt:asc",
  "createdAt:desc",
  "createdAt:asc",
  "value:desc",
  "value:asc",
] as const satisfies readonly SortParam<CartSortField>[];
export type CartSort = (typeof CART_SORTS)[number];

export const CART_SORT_OPTIONS: { value: CartSort; label: string }[] = [
  { value: "lastActivityAt:asc", label: "Last activity, oldest first" },
  { value: "createdAt:desc", label: "Created, newest first" },
  { value: "createdAt:asc", label: "Created, oldest first" },
  { value: "value:desc", label: "Value, highest first" },
  { value: "value:asc", label: "Value, lowest first" },
];

/** What the filters of the list hold, as the address has them. */
export interface CartFilterState {
  search: string;
  customerType: CartCustomerType | undefined;
  from: string;
  to: string;
  productId: string | undefined;
  categoryId: string | undefined;
  brand: string;
  /** Euros as typed. */
  min: string;
  max: string;
  // What is known of the visit: exactly the values the API lists.
  device: CartDevice | undefined;
  os: CartOperatingSystem | undefined;
  browser: CartBrowser | undefined;
  source: CartSource | undefined;
  language: CartLanguage | undefined;
  step: CartStep | undefined;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Why the filters cannot be sent as they stand, or `null`. The API takes
 * both days or neither, and whole cents.
 */
export function cartFilterProblem(state: CartFilterState): string | null {
  const { from, to } = state;
  if ((from && !DAY.test(from)) || (to && !DAY.test(to))) {
    return "Choose the days from the calendar.";
  }
  if (Boolean(from) !== Boolean(to)) {
    return "Choose both days: the first and the last day the carts were created.";
  }
  if (from && to && from > to) {
    return "The first day comes after the last day.";
  }
  const min = state.min ? parseEuros(state.min) : null;
  const max = state.max ? parseEuros(state.max) : null;
  if ((state.min && min === null) || (state.max && max === null)) {
    return "Write the cart value as an amount in euros, like 25 or 25.50.";
  }
  if (min !== null && max !== null && min > max) {
    return "The lowest cart value is above the highest.";
  }
  return null;
}

/** The filters as the API takes them. Only for a state without a problem. */
export function cartFiltersOf(
  state: CartFilterState,
  status: CartStatusFilter | undefined,
): CartFilters {
  return {
    status,
    customerType: state.customerType,
    from: state.from || undefined,
    to: state.to || undefined,
    productId: state.productId,
    categoryId: state.categoryId,
    brand: state.brand || undefined,
    minValue: state.min ? (parseEuros(state.min) ?? undefined) : undefined,
    maxValue: state.max ? (parseEuros(state.max) ?? undefined) : undefined,
    search: state.search || undefined,
    device: state.device,
    os: state.os,
    browser: state.browser,
    source: state.source,
    language: state.language,
    step: state.step,
  };
}

export function hasCartFilters(state: CartFilterState): boolean {
  return Boolean(
    state.search ||
    state.customerType ||
    state.from ||
    state.to ||
    state.productId ||
    state.categoryId ||
    state.brand ||
    state.min ||
    state.max ||
    state.device ||
    state.os ||
    state.browser ||
    state.source ||
    state.language ||
    state.step,
  );
}

/** "Anna Schmidt", the address when no name is known, "Visitor" when nobody is. */
export function cartCustomerName(cart: Pick<ShoppingCart, "customer">): string {
  if (!cart.customer) return "Visitor";
  return cart.customer.name?.trim() || cart.customer.email;
}

/** "Yes", "No", or "Not known" while the cart belongs to nobody the shop knows. */
export function consentLabel(consent: boolean | null): string {
  return consent === null ? "Not known" : consent ? "Yes" : "No";
}

/** "Basmati Rice · 5 kg", or what is left of a product that was deleted. */
export function cartProductName(
  product: Pick<CartEvent, "product">["product"],
): string {
  if (!product) return "A product";
  const name = translated(product.name) || "Deleted product";
  const size = product.packSize
    ? `${product.packSize.value.toLocaleString("en")} ${product.packSize.unit}`
    : null;
  return size ? `${name} · ${size}` : name;
}

/** One entry of the history in a sentence, and what to say below it. */
export function cartEventText(event: CartEvent): {
  title: string;
  note?: string;
} {
  const product = cartProductName(event.product);
  switch (event.type) {
    case "created":
      return { title: "Cart created" };
    case "added":
      return {
        title: `Added ${product}`,
        note:
          event.quantity !== undefined
            ? `Quantity ${event.quantity}`
            : undefined,
      };
    case "removed":
      return {
        title: `Removed ${product}`,
        note:
          typeof event.previousQuantity === "number"
            ? `Quantity before: ${event.previousQuantity}`
            : undefined,
      };
    case "quantity_changed":
      return {
        title: `Changed the quantity of ${product}`,
        note:
          typeof event.previousQuantity === "number"
            ? `From ${event.previousQuantity} to ${event.quantity ?? "—"}`
            : `To ${event.quantity ?? "—"}`,
      };
    case "reactivated":
      return {
        title: "Came back to the cart",
        note: "The cart had been abandoned.",
      };
    case "linked":
      return {
        title: "Linked to the account",
        note: "The visitor signed in.",
      };
    case "merged":
      return {
        title: "Merged with the cart of the account",
        note: "The visitor signed in to an account that had a cart.",
      };
    case "checkout_started":
      return {
        title: "Checkout started",
        note: event.orderNumber ? `Order ${event.orderNumber}` : undefined,
      };
    case "converted":
      return {
        title: "Order paid",
        note: event.orderNumber ? `Order ${event.orderNumber}` : undefined,
      };
    case "checkout_viewed":
      return { title: "Checkout page opened" };
    case "discount_accepted":
      return { title: `Discount code ${event.code ?? "—"} accepted` };
    case "discount_refused":
      return {
        title: event.reason
          ? `Discount code ${event.code ?? "—"} refused: ${discountReasonText(event.reason)}`
          : `Discount code ${event.code ?? "—"} refused`,
      };
    case "discount_removed":
      return { title: `Discount code ${event.code ?? "—"} removed` };
    case "out_of_stock":
      return { title: `${product} was sold out` };
    case "reminder_sent":
      return { title: "Reminder email sent" };
    default:
      // A newer API may name more: show its word, made readable.
      return {
        title:
          event.type.charAt(0).toUpperCase() +
          event.type.slice(1).replace(/_/g, " "),
      };
  }
}

// --- Reminder emails (since 2026-12-27) ---------------------------------------
// A reminder is marketing. The API decides who may get one and checks it
// again when the email leaves: the panel only puts its answer into words.

/** Why a reminder may not go, as the hint of the button. */
const REMINDER_HINT: Record<CartReminderReason, string> = {
  recording_off: "Cart recording is switched off",
  not_abandoned: "The cart is not abandoned",
  no_email: "No email address is known for this cart",
  email_not_verified: "The email address is not confirmed",
  no_marketing_consent: "The customer has not agreed to marketing emails",
  consent_without_reminders:
    "The customer agreed to news, but not to cart reminders",
  reminded_recently: "A reminder was sent in the last 24 hours",
  nothing_to_order: "No product of this cart can be ordered any more",
};

/**
 * The reason of the API as a hint. One the panel does not know is shown as
 * its plain name, never as an error.
 */
export function reminderHint(reason: string | null | undefined): string {
  if (!reason) return "The API gave no reason";
  return REMINDER_HINT[reason as CartReminderReason] ?? reason;
}

export const REMINDER_KIND_LABEL: Record<CartReminderKind, string> = {
  automatic: "Automatic",
  manual: "By hand",
};

export function reminderKindLabel(kind: string): string {
  return REMINDER_KIND_LABEL[kind as CartReminderKind] ?? kind;
}

const REMINDER_STATUS: Record<
  CartReminderStatus,
  { label: string; tone: Tone }
> = {
  queued: { label: "Waiting", tone: "moving" },
  sent: { label: "Sent", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  skipped: { label: "Not sent", tone: "attention" },
};

/** "Waiting", "Sent", "Failed", "Not sent"; a status that came later as the API names it. */
export function reminderStatus(status: string): { label: string; tone: Tone } {
  return (
    REMINDER_STATUS[status as CartReminderStatus] ?? {
      label: status,
      tone: "neutral",
    }
  );
}

/** "By hand, sent, 27 Dec 2026, 10:00": the last reminder of a cart, for the mark of the list. */
export function lastReminderText(
  last: NonNullable<CartReminderSummary["last"]>,
): string {
  return [
    reminderKindLabel(last.kind),
    reminderStatus(last.status).label.toLowerCase(),
    formatDateTime(last.sentAt ?? last.at),
  ].join(", ");
}

/** What to say after "Send reminder": the status of the answer. */
export function reminderOutcome(
  reminder: Pick<SentCartReminder, "status" | "reason">,
): { ok: boolean; title: string; text: string } {
  switch (reminder.status) {
    case "queued":
      return {
        ok: true,
        title: "Reminder queued",
        text: "The email waits for the mail provider.",
      };
    case "sent":
      return {
        ok: true,
        title: "Reminder sent",
        text: "The mail provider took the email.",
      };
    case "failed":
      return {
        ok: false,
        title: "The reminder could not be sent",
        text: reminder.reason ?? "The API gave no reason.",
      };
    case "skipped":
      return {
        ok: false,
        title: "The reminder was not sent",
        text: reminder.reason ?? "It was held back at the last moment.",
      };
    default:
      return {
        ok: true,
        title: `Reminder: ${reminder.status}`,
        text: reminder.reason ?? "",
      };
  }
}

/**
 * A length of time in the unit that reads best: "45 minutes",
 * "1 hour 35 minutes", "2 days 3 hours".
 */
export function durationText(minutes: number): string {
  const whole = Math.round(minutes);
  if (whole < 24 * 60) return minutesText(whole);
  const days = Math.floor(whole / (24 * 60));
  const hours = Math.round((whole - days * 24 * 60) / 60);
  // 23 hours and 40 minutes round up to the next day.
  const [d, h] = hours === 24 ? [days + 1, 0] : [days, hours];
  return [
    `${d} day${d === 1 ? "" : "s"}`,
    h > 0 ? `${h} hour${h === 1 ? "" : "s"}` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** "30 minutes", "1 hour", "2 hours 30 minutes". */
export function minutesText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [
    hours > 0 ? `${hours} hour${hours === 1 ? "" : "s"}` : null,
    rest > 0 || hours === 0 ? `${rest} minute${rest === 1 ? "" : "s"}` : null,
  ];
  return parts.filter(Boolean).join(" ");
}
