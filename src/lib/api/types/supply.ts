// Section 31: the supplier's file, stock and calculated prices
// (docs/reference/backend/supplier-import.md). Admin only: no customer
// endpoint answers a buying price, a margin or a supplier's line.
//
// Money is cents; a buying price may have up to four decimals, and every
// step of a calculation is rounded to the cent. Percentages of the price
// rule are plain numbers with up to two decimals (40 is 40 %); VAT is
// hundredths of a percent (700 is 7 %).

import type { Cents, Id, IsoDateTime, VatRate } from "./common";
import type { PackUnit } from "./catalog";

/** An amount of cents that may have up to four decimals. */
export type FineCents = number;

// --- The price rule ----------------------------------------------------------------

/**
 * How a selling price comes from a buying price, since 2026-12-07: two
 * margins, each a share of the result and not a percentage on top.
 * Buying price ÷ (1 − `fulfilmentPercent` / 100) is what the pack costs;
 * that ÷ (1 − `marginPercent` / 100) is the price without VAT; plus the
 * VAT of the product. Every step is rounded to the cent.
 */
export interface PriceRule {
  /** The fulfilment charge, in percent of the buying cost it leads to. */
  fulfilmentPercent: number;
  /** The profit, in percent of the price without VAT. A margin, not a markup. */
  marginPercent: number;
}

export const PRICE_RULE_FIELDS = [
  "fulfilmentPercent",
  "marginPercent",
] as const;
export type PriceRuleField = (typeof PRICE_RULE_FIELDS)[number];

/**
 * The rule of before 2026-12-07: percentages added on top of the buying
 * price. Only an order placed then still answers one (32); no request
 * takes it any more.
 */
export interface MarkupRule {
  fulfilmentPercent: number;
  extraPercent: number;
  /** A fixed amount per pack, cents. */
  extraAmount: Cents;
  markupPercent: number;
}

/** The limits of the API: both values of the rule from 0 to 99.99 with two decimals. */
export const PRICE_RULE_LIMITS = {
  /** A share of 100 % has no price. */
  percent: 99.99,
  safetyUnits: 1000,
  brands: 2000,
  brandPrefix: 60,
  brandName: 80,
  /** A buying price: 0 to 10,000,000 cents, four decimals. */
  cost: 10_000_000,
  /** The VAT rate of the supplier: hundredths of a percent, whole. */
  costVatRate: 10_000,
} as const;

/**
 * The values of the rule a category, a product or a pack size sets
 * differently (`pricing` on a category and on a product, `priceRule` on a
 * pack size). As the API answers it, only the values that are set are
 * there; `null` in a request removes one. The whole object is replaced on
 * every write, and `null` (or nothing set) removes the override.
 */
export type PricingOverride = Partial<Record<PriceRuleField, number | null>>;

/**
 * Where a value of a rule is set. The nearest level that sets a value wins
 * for that value: the pack size itself (`variant`), then its product, then
 * the category, then the shop.
 */
export type RuleSource = "shop" | "category" | "product" | "variant";

/** `auto`: the regular price follows the calculation. `manual`: only the admin changes it. */
export type PriceMode = "auto" | "manual";

/** From the buying price to the price the rule gives, step by step. */
export interface PriceCalculation {
  /** The buying price, as the supplier's file states it. */
  cost: FineCents;
  /** The fulfilment charge: what the buying cost has more than the buying price. */
  fulfilment: FineCents;
  /** Buying price and fulfilment: what the pack costs, without VAT. */
  buyingTotal: FineCents;
  /** The VAT the supplier adds to the buying cost (Vorsteuer). */
  supplierVat: FineCents;
  /** What the supplier is paid: the buying cost and its VAT. */
  supplierPayment: FineCents;
  /** The profit: what the price without VAT has more than the buying cost. */
  margin: FineCents;
  /** The price before VAT. */
  net: FineCents;
  /** The VAT of the customer (Umsatzsteuer). */
  vat: FineCents;
  /** What the rule gives: whole cents, VAT included. */
  price: Cents;
  /** The VAT left to pay (Zahllast): `vat` less `supplierVat`. */
  netVat: FineCents;
}

// --- Settings ------------------------------------------------------------------------

/** A prefix of the supplier's names and the brand it stands for; an empty name says "not a brand". */
export interface SupplierBrand {
  /** The text before the colon in the supplier's names: 1 to 60 characters. */
  prefix: string;
  /** At most 80 characters; empty: the prefix is not a brand. */
  name: string;
}

/**
 * `GET` / `PUT /supply/settings`. The `PUT` needs `safetyUnits` and
 * `pricing`; `brands` and `publishCheck` left out stay as they are. Every
 * calculated price is calculated again at once.
 */
export interface SupplySettings {
  /** Units of the supplier's stock that are never offered: 0 to 1000. Applies from the next upload. */
  safetyUnits: number;
  pricing: PriceRule;
  /** Up to 2000 rows. */
  brands: SupplierBrand[];
  /** Whether a product must be complete before it can be activated. */
  publishCheck: boolean;
}

export interface SupplySettingsInput {
  safetyUnits: number;
  pricing: PriceRule;
  brands?: SupplierBrand[];
  publishCheck?: boolean;
}

export interface SupplySettingsResult {
  settings: SupplySettings;
  /** How many calculated prices changed. */
  repriced: number;
}

// --- The pricing of a product ------------------------------------------------------------

/** What a selling price earns, whoever set it. */
export interface PriceProfit {
  /** The selling price without its VAT. */
  net: Cents;
  /** The buying cost: buying price and fulfilment. */
  costs: FineCents;
  /** What is left of the net price after the costs. Negative for a loss. */
  profit: FineCents;
  /** The profit in percent of the net price: the margin really made. */
  marginPercent: number | null;
  /** The VAT in the selling price. */
  vat: Cents;
  /** The VAT the supplier adds to the costs. */
  supplierVat: Cents;
  /** The VAT left to pay: the one less the other. */
  netVat: Cents;
}

/** The line of the supplier's file a pack size follows. */
export interface PricingSupplierLine {
  itemId: Id;
  /** The supplier's name of the line: "AB: 100g Black Pepper Powder". */
  name: string;
  quantity: number;
  cost: FineCents | null;
  vatRate: VatRate | null;
  hints: string[];
  lastSeenAt: IsoDateTime;
  /** Set while the line is not in the supplier's file any more. */
  missingSince: IsoDateTime | null;
}

export interface VariantPricing {
  variantId: Id;
  sku: string;
  /** Without a label. */
  packSize: { value: number; unit: PackUnit };
  priceMode: PriceMode;
  /** `null`: no buying price. */
  cost: FineCents | null;
  /**
   * The VAT rate of the supplier for this pack size; `null`: none on
   * record, and the rate of the product is used.
   */
  costVatRate: VatRate | null;
  /** The rule this pack size is calculated by: its own values, and those of the product where it has none. */
  rule: PriceRule;
  /** Where each value of `rule` is set; `variant` for one the pack size sets itself. */
  sources: Record<PriceRuleField, RuleSource>;
  /** The values the pack size itself sets (its `priceRule`); `null` when it sets none. */
  override: PricingOverride | null;
  /** What the rule of the pack size gives, whatever the price mode; `null` without a buying price. */
  calculated: PriceCalculation | null;
  regularPrice: Cents;
  salePrice: Cents | null;
  /** What customers pay now. */
  price: Cents;
  /** What `price` earns; `null` without a buying price. */
  profit: PriceProfit | null;
  stock: number;
  supplier: PricingSupplierLine | null;
}

/** `GET /supply/products/{id}/pricing`: how the price of each pack size comes about. */
export interface ProductPricing {
  productId: Id;
  vatRate: VatRate;
  vatPercent: number;
  /**
   * The rule of the product, every value resolved: what its pack sizes
   * follow where they set nothing themselves.
   */
  rule: PriceRule;
  /** Where each value of `rule` is set: `shop`, `category` or `product`. */
  sources: Record<PriceRuleField, RuleSource>;
  /** The values the product itself sets; `null` when it sets none. */
  override: PricingOverride | null;
  variants: VariantPricing[];
}
