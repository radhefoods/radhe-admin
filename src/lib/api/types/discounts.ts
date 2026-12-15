// Section 26: discount codes of the retail shop. doc/DISCOUNT_CODES.md has
// the rules, the arithmetic and the full objects. The wholesale site is
// not involved.

import type {
  AdminRef,
  Cents,
  Id,
  IsoDateTime,
  PageQuery,
  Translated,
} from "./common";

/**
 * A whole percent of the eligible goods, a fixed amount in cents, or
 * `free_delivery` (34): nothing off the goods, the delivery of the order is
 * free. Its `value` and the `amount` of its uses are always 0.
 */
export type DiscountType = "percent" | "fixed" | "free_delivery";
export const DISCOUNT_TYPES: readonly DiscountType[] = [
  "percent",
  "fixed",
  "free_delivery",
];

/**
 * Derived by the API, in this order of precedence: switched off, before
 * its start, after its end, used up, else active. The panel never works
 * it out.
 */
export type DiscountState =
  "active" | "inactive" | "scheduled" | "expired" | "exhausted";
export const DISCOUNT_STATES: readonly DiscountState[] = [
  "active",
  "inactive",
  "scheduled",
  "expired",
  "exhausted",
];

/**
 * A use of a code by an order: `reserved` while the customer is at the
 * payment page, `used` once the order is paid (only that uses a code),
 * `released` when the payment did not come.
 */
export type DiscountUseState = "reserved" | "used" | "released";

/**
 * Which products a discount is for (26, section 2.1; 40): `all`, some
 * categories (their sub-categories included), some brands, or both at
 * once. With both, a product must be in one of the categories and of one
 * of the brands. An automatic discount is never `all`.
 */
export type DiscountScopeKind =
  "all" | "categories" | "brands" | "categories_and_brands";

/** A category of a scope. `name` is `null` for one deleted since. */
export interface ScopeCategory {
  id: Id;
  name: Translated | null;
}

export interface DiscountScope {
  kind: DiscountScopeKind;
  categories: ScopeCategory[];
  /** The brands as the products name them. */
  brands: string[];
}

/** The limits of the API (sections 2 and 7). */
export const DISCOUNT_RULES = {
  codeMinLength: 4,
  codeMaxLength: 20,
  /** A generated code has this many characters. */
  generatedLength: 8,
  noteMaxLength: 200,
  percentMin: 1,
  percentMax: 100,
  /** A fixed amount in cents: at most 10,000 €. */
  fixedMin: 1,
  fixedMax: 1_000_000,
  minOrderValueMax: 10_000_000,
  maxUsesMin: 1,
  maxUsesMax: 1_000_000,
  /** The most categories or brands one code can name. */
  scopeMax: 200,
  /** `limit` default of the lists. */
  pageLimit: 24,
} as const;

export interface DiscountCode {
  id: Id;
  /** Upper case; letters, digits and hyphens. */
  code: string;
  /** Internal, never shown to customers. */
  note: string | null;
  type: DiscountType;
  /** A whole percent, or cents. */
  value: number;
  /** `false`: lines sold at a reduced price are left out. */
  appliesToSaleItems: boolean;
  /** Which products the code is for; `all` on every code made before 2026-12-14. */
  scope: DiscountScope;
  /** Cents the goods must be worth before the discount; `null`: none. */
  minOrderValue: Cents | null;
  startsAt: IsoDateTime | null;
  expiresAt: IsoDateTime | null;
  /** `null`: without limit. `usedCount + reservedCount` counts against it. */
  maxUses: number | null;
  oncePerCustomer: boolean;
  isActive: boolean;
  /** Orders paid with the code. */
  usedCount: number;
  /**
   * Uses held right now by orders at the payment page. No redemption: a
   * hold is released by itself when the payment does not come.
   */
  reservedCount: number;
  /** `null` when unlimited. */
  remainingUses: number | null;
  state: DiscountState;
  createdBy: AdminRef | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** `POST /discounts`: without `code` the API generates one. */
export interface DiscountInput {
  code?: string;
  note?: string;
  type: DiscountType;
  value: number;
  appliesToSaleItems?: boolean;
  /** Ids of categories, sub-categories included. Left out or empty: every category. Not for `free_delivery`. */
  categoryIds?: Id[];
  /** Brand names as the products carry them. Left out or empty: every brand. Not for `free_delivery`. */
  brands?: string[];
  minOrderValue?: Cents;
  startsAt?: IsoDateTime;
  expiresAt?: IsoDateTime;
  maxUses?: number;
  oncePerCustomer?: boolean;
  isActive?: boolean;
}

/** `PATCH /discounts/{id}`: any field; `null` removes the optional ones. */
export interface DiscountPatch {
  code?: string;
  note?: string;
  type?: DiscountType;
  value?: number;
  appliesToSaleItems?: boolean;
  /** Replaces the list that was there; `[]` opens the code to every category. */
  categoryIds?: Id[];
  /** Replaces the list that was there; `[]` opens the code to every brand. */
  brands?: string[];
  minOrderValue?: Cents | null;
  startsAt?: IsoDateTime | null;
  expiresAt?: IsoDateTime | null;
  maxUses?: number | null;
  oncePerCustomer?: boolean;
  isActive?: boolean;
}

export interface DiscountQuery extends PageQuery {
  /** Searches the code and the note. */
  q?: string;
  status?: DiscountState;
}

/** One order made with the code (`GET /discounts/{id}/uses`). */
export interface DiscountUse {
  id: Id;
  orderId: Id;
  orderNumber: string;
  customer: { id: Id; email: string };
  /** Cents taken off the order. */
  amount: Cents;
  state: DiscountUseState;
  /** When the order was made. */
  at: IsoDateTime;
  /** When the order was paid, or given up. */
  settledAt: IsoDateTime | null;
}

/** The code on an order, as the order carries it (section 26). */
export interface OrderDiscount {
  code: string;
  type: DiscountType;
  value: number;
  /** Cents taken off the goods of the order. */
  amount: Cents;
  state: DiscountUseState;
}
