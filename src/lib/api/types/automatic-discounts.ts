// Section 39: automatic discounts of the retail shop. Rules that reduce
// the prices of brands and categories for a period, without a code.
// docs/reference/backend/automatic-discounts.md has the rules of the shop
// and the full objects. The wholesale site is not involved.

import type {
  AdminRef,
  Cents,
  Id,
  IsoDateTime,
  PageQuery,
  PageResult,
  Translated,
} from "./common";
import type { PackSize, ProductStatus } from "./catalog";
import type { DiscountScope } from "./discounts";

/**
 * Derived by the API, in this order: switched off, before its start,
 * after its end, else active. The panel never works it out.
 */
export type AutomaticDiscountState =
  "active" | "inactive" | "scheduled" | "expired";
export const AUTOMATIC_DISCOUNT_STATES: readonly AutomaticDiscountState[] = [
  "active",
  "scheduled",
  "expired",
  "inactive",
];

/** The limits of the API (40; automatic-discounts.md, section 8). */
export const AUTOMATIC_DISCOUNT_RULES = {
  nameMaxLength: 120,
  percentMin: 1,
  percentMax: 95,
  /** The most categories or brands one rule can name. */
  scopeMax: 200,
  /** The most products or pack sizes one rule can leave out. */
  exclusionsMax: 2000,
  /** `limit` default of the list and of the preview. */
  pageLimit: 24,
} as const;

/** A product a rule leaves out with every pack size. `name` is `null` for one deleted since. */
export interface ExcludedProduct {
  id: Id;
  name: Translated | null;
  brand: string | null;
}

/** A single pack size a rule leaves out. Everything but `id` is `null` for one deleted since. */
export interface ExcludedVariant {
  id: Id;
  productId: Id | null;
  name: Translated | null;
  sku: string | null;
  packSize: PackSize | null;
}

export interface AutomaticDiscount {
  id: Id;
  /** For the admin's list; customers never see it. */
  name: string;
  /** Whole percent off the regular price, 1 to 95. */
  percent: number;
  /** What the rule is for. Never `all`: a rule names a category or a brand. */
  scope: DiscountScope;
  /** What the rule leaves out. An exclusion always wins. */
  exclusions: { products: ExcludedProduct[]; variants: ExcludedVariant[] };
  startsAt: IsoDateTime;
  /** `null`: until it is switched off or deleted. */
  endsAt: IsoDateTime | null;
  isActive: boolean;
  state: AutomaticDiscountState;
  /** The products and pack sizes this rule gives the price of at this moment. */
  applied: { products: number; variants: number };
  createdBy: AdminRef | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** What a rule reduces and what it leaves out: the part the preview takes too. */
export interface AutomaticDiscountTerms {
  percent: number;
  categoryIds?: Id[];
  brands?: string[];
  excludedProductIds?: Id[];
  excludedVariantIds?: Id[];
}

/** `POST /automatic-discounts`: at least one category or brand. */
export interface AutomaticDiscountInput extends AutomaticDiscountTerms {
  name: string;
  /** Left out: now. */
  startsAt?: IsoDateTime;
  endsAt?: IsoDateTime;
  /** Default `true`. */
  isActive?: boolean;
}

/**
 * `PATCH /automatic-discounts/{id}`: a field left out stays as it is; a
 * list that is sent replaces the list that was there; `endsAt: null`
 * removes the end.
 */
export interface AutomaticDiscountPatch {
  name?: string;
  percent?: number;
  categoryIds?: Id[];
  brands?: string[];
  excludedProductIds?: Id[];
  excludedVariantIds?: Id[];
  startsAt?: IsoDateTime;
  endsAt?: IsoDateTime | null;
  isActive?: boolean;
}

/** How many prices of the shop changed with a request. */
export interface PriceRun {
  products: number;
  variants: number;
}

/** The answer of create and change. `GET` answers the rule alone. */
export interface AutomaticDiscountSaved {
  automaticDiscount: AutomaticDiscount;
  prices: PriceRun;
}

export interface AutomaticDiscountQuery extends PageQuery {
  /** Searches the name. */
  q?: string;
  status?: AutomaticDiscountState;
}

/** A brand of the catalogue with its number of products. */
export interface BrandChoice {
  name: string;
  productCount: number;
}

/** What a pack size gets from the rule that is previewed. */
export type PreviewOutcome =
  | "discounted"
  | "excluded_product"
  | "excluded_variant"
  | "sale_price_lower"
  | "other_rule";
export const PREVIEW_OUTCOMES: readonly PreviewOutcome[] = [
  "discounted",
  "excluded_product",
  "excluded_variant",
  "sale_price_lower",
  "other_rule",
];

export interface PreviewVariant {
  id: Id;
  sku: string;
  packSize: PackSize;
  isEnabled: boolean;
  regularPrice: Cents;
  /** The sale price typed on the pack size, or `null`. */
  salePrice: Cents | null;
  /** What the pack size costs in the shop now. */
  currentPrice: Cents;
  /** What it would cost with the rule. */
  price: Cents;
  /** Whole percent off the regular price it would then show; 0 when nothing is. */
  discountPercent: number;
  outcome: PreviewOutcome;
  /** The rule that keeps the pack size, for `other_rule`. */
  otherRuleId: Id | null;
}

/** A product in the scope of the rule, with every pack size. */
export interface PreviewProduct {
  id: Id;
  name: Translated;
  brand: string | null;
  category: { id: Id; name: Translated | null };
  status: ProductStatus;
  variants: PreviewVariant[];
}

/** Counts the whole scope, whatever the page. */
export interface PreviewSummary {
  products: number;
  variants: number;
  discounted: number;
  excluded: number;
  salePriceLower: number;
  otherRule: number;
}

export interface AutomaticDiscountPreview extends PageResult<PreviewProduct> {
  summary: PreviewSummary;
}

/** `POST /automatic-discounts/preview`: nothing is saved, no price changes. */
export interface PreviewInput extends AutomaticDiscountTerms {
  /** The rule that is being edited: its saved form is left out of the comparison. */
  ruleId?: Id;
}

export interface PreviewQuery extends PageQuery {
  /** Only products with a pack size of this outcome. */
  outcome?: PreviewOutcome;
}
