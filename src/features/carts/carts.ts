// The words and the small rules of the Shopping Carts pages (47). Nothing
// here works out what a cart counts as: the status, the counts, the rates
// and every amount come from the API.

import type { Route } from "next";
import type {
  CartCustomerType,
  CartEvent,
  CartFigures,
  CartFilters,
  CartReminder,
  CartSortField,
  CartStatusFilter,
  ShoppingCart,
  SortParam,
} from "@/lib/api/types";
import { parseEuros } from "@/lib/format/money";
import { translated } from "@/lib/format/names";
import { routes } from "@/lib/routes";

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
    state.max,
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
    default:
      // A newer API may name more: show its word, made readable.
      return {
        title:
          event.type.charAt(0).toUpperCase() +
          event.type.slice(1).replace(/_/g, " "),
      };
  }
}

/** The note about a reminder email. The panel sends none: it only says what would be allowed. */
export function reminderText(reminder: CartReminder): {
  allowed: boolean;
  title: string;
  text: string;
} {
  if (reminder.allowed) {
    return {
      allowed: true,
      title: "Reminder email allowed",
      text: "The cart is abandoned, the email address is known, and the customer agreed to marketing emails. The panel sends no reminder.",
    };
  }
  const text =
    reminder.reason === "not_abandoned"
      ? "The cart is not abandoned."
      : reminder.reason === "no_email"
        ? "No email address is known for this cart."
        : reminder.reason === "no_marketing_consent"
          ? "The customer did not agree to marketing emails."
          : reminder.reason
            ? `The API says: ${reminder.reason}.`
            : "The API gave no reason.";
  return { allowed: false, title: "No reminder email allowed", text };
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
