// The price rule (section 31, docs/reference/backend/supplier-import.md),
// as `cost-pricing.ts` of the API works it out: from a buying price to a
// selling price by two margins, value by value from the shop, the
// categories, the product and the pack size.

import type {
  MarkupRule,
  PriceCalculation,
  PriceProfit,
  PriceRule,
  PriceRuleField,
  PricingOverride,
  RuleSource,
} from "../src/lib/api/types/index.ts";
import type { Db, ProductRecord, VariantRecord } from "./db.ts";
import { vatOf } from "./domain.ts";

export const RULE_FIELDS: readonly PriceRuleField[] = [
  "fulfilmentPercent",
  "marginPercent",
];

/** A share of 100 % has no price: the highest value of a rule. */
export const MAX_RULE_PERCENT = 99.99;

/** Four decimals of a cent. */
export function fineCents(amount: number): number {
  const fine = Number(amount.toFixed(4));
  return fine === 0 ? 0 : fine;
}

/** To the nearest cent, halves up. */
export function roundCents(amount: number): number {
  return Math.round(Number(amount.toFixed(6)));
}

const isSet = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** The values of an override that are set, or `null` when none is. */
export function cleanOverride(
  input: PricingOverride | null | undefined,
): PricingOverride | null {
  const override: PricingOverride = {};
  for (const field of RULE_FIELDS) {
    const value = input?.[field];
    if (isSet(value)) override[field] = value;
  }
  return Object.keys(override).length > 0 ? override : null;
}

export function sameOverride(
  a: PricingOverride | null | undefined,
  b: PricingOverride | null | undefined,
): boolean {
  return RULE_FIELDS.every(
    (field) => (a?.[field] ?? null) === (b?.[field] ?? null),
  );
}

/**
 * The rule of a pack size: its own values, then those of its product, then
 * its categories (nearest first), then the shop. Without `variant` it is
 * the rule of the product.
 */
export function resolveRule(
  shop: PriceRule,
  /** Top first. */
  categories: (PricingOverride | null | undefined)[],
  product: PricingOverride | null | undefined,
  variant?: PricingOverride | null,
): { rule: PriceRule; sources: Record<PriceRuleField, RuleSource> } {
  const rule = { ...shop };
  const sources = Object.fromEntries(
    RULE_FIELDS.map((field) => [field, "shop"]),
  ) as Record<PriceRuleField, RuleSource>;
  const take = (
    override: PricingOverride | null | undefined,
    source: RuleSource,
  ) => {
    for (const field of RULE_FIELDS) {
      const value = override?.[field];
      if (isSet(value)) {
        rule[field] = value;
        sources[field] = source;
      }
    }
  };
  for (const category of categories) take(category, "category");
  take(product, "product");
  take(variant, "variant");
  return { rule, sources };
}

/**
 * The rule a pack size is priced by, as the shop, the categories, the
 * product and the pack size itself set it now. Without a pack size: the
 * rule of the product.
 */
export function ruleOf(
  db: Db,
  product: ProductRecord,
  variant?: Pick<VariantRecord, "priceRule">,
) {
  const chain: (PricingOverride | null)[] = [];
  let category = db.categories.find((entry) => entry.id === product.categoryId);
  for (let level = 0; category && level < 10; level += 1) {
    chain.unshift(category.pricing);
    const parentId: string | null = category.parentId;
    category = parentId
      ? db.categories.find((entry) => entry.id === parentId)
      : undefined;
  }
  return resolveRule(
    db.supplySettings.pricing,
    chain,
    product.pricing,
    variant?.priceRule,
  );
}

/**
 * The whole of which `amount` is what remains when `percent` of the whole
 * is taken away: 100 at 10 % is 111.11. Not rounded.
 */
function grossedUp(amount: number, percent: number): number {
  const share = Math.min(Math.max(percent, 0), MAX_RULE_PERCENT);
  return (amount * 100) / (100 - share);
}

/** What one pack costs the shop, to the cent; never less than the buying price. */
export function buyingCostOf(cost: number, fulfilmentPercent: number): number {
  return Math.max(
    roundCents(grossedUp(cost, fulfilmentPercent)),
    fineCents(cost),
  );
}

/** With 10 % fulfilment and 40 % margin at 7 % VAT, 10000 gives 19814. */
export function priceFromCost(
  cost: number,
  rule: PriceRule,
  vatRate: number,
  supplierVatRate: number = vatRate,
): PriceCalculation {
  const buyingTotal = buyingCostOf(cost, rule.fulfilmentPercent);
  const net = roundCents(grossedUp(buyingTotal, rule.marginPercent));
  const vat = roundCents((net * vatRate) / 10_000);
  const supplierVat = roundCents((buyingTotal * supplierVatRate) / 10_000);
  return {
    cost: fineCents(cost),
    fulfilment: fineCents(buyingTotal - cost),
    buyingTotal,
    supplierVat,
    supplierPayment: fineCents(buyingTotal + supplierVat),
    margin: fineCents(net - buyingTotal),
    net,
    vat,
    price: net + vat,
    netVat: vat - supplierVat,
  };
}

/** Two decimals of a percentage, as the admin types a margin. */
export function roundPercent(percent: number): number {
  return Number(percent.toFixed(2));
}

/**
 * The calculation read backwards, as `marginOfPrice` of the API does it:
 * the margin a pack size needs for a regular price, with the buying price,
 * the fulfilment charge and the VAT as they are. Not every price has one:
 * the VAT is rounded on its own and a margin has two decimals. The answer
 * then is the margin whose price comes nearest, the lower price of two that
 * are equally near; `null` for a price below what the pack costs.
 */
export function marginOfPrice(
  cost: number,
  fulfilmentPercent: number,
  vatRate: number,
  price: number,
): { marginPercent: number; price: number } | null {
  const priceAt = (marginPercent: number) =>
    priceFromCost(cost, { fulfilmentPercent, marginPercent }, vatRate).price;
  const lowest = priceAt(0);
  if (price < lowest) return null;

  const buyingTotal = buyingCostOf(cost, fulfilmentPercent);
  const net = price - vatOf(price, vatRate);
  let best: { marginPercent: number; price: number; off: number } | undefined;
  // The net price the VAT was taken out of, and its neighbours: the way
  // back rounds once more than the way there.
  for (const cents of [0, -1, 1, -2, 2]) {
    const candidate = net + cents;
    if (candidate <= 0) continue;
    const exact = ((candidate - buyingTotal) * 100) / candidate;
    for (const step of [0, -1, 1]) {
      const marginPercent = roundPercent(
        Math.min(Math.max(exact + step * 0.01, 0), MAX_RULE_PERCENT),
      );
      const found = priceAt(marginPercent);
      const off = Math.abs(found - price);
      if (!best || off < best.off || (off === best.off && found < best.price)) {
        best = { marginPercent, price: found, off };
      }
    }
  }
  return best
    ? { marginPercent: best.marginPercent, price: best.price }
    : { marginPercent: 0, price: lowest };
}

/** What a rule of before added to the buying price of one pack, the markup aside. */
export function markupChargesOf(cost: number, rule: MarkupRule): number {
  return (
    (cost * rule.fulfilmentPercent) / 100 +
    (cost * rule.extraPercent) / 100 +
    rule.extraAmount
  );
}

/**
 * The calculation of before 2026-12-07, for the orders placed then:
 * percentages on top of the buying price, rounded at the end only. The
 * other expenses of that time are part of `fulfilment`.
 */
export function priceFromMarkup(
  cost: number,
  rule: MarkupRule,
  vatRate: number,
  supplierVatRate: number = vatRate,
): PriceCalculation {
  const fulfilment = markupChargesOf(cost, rule);
  const buyingTotal = cost + fulfilment;
  const margin = (buyingTotal * rule.markupPercent) / 100;
  const net = buyingTotal + margin;
  const vat = (net * vatRate) / 10_000;
  const supplierVat = (buyingTotal * supplierVatRate) / 10_000;
  return {
    cost: fineCents(cost),
    fulfilment: fineCents(fulfilment),
    buyingTotal: fineCents(buyingTotal),
    supplierVat: fineCents(supplierVat),
    supplierPayment: fineCents(buyingTotal + supplierVat),
    margin: fineCents(margin),
    net: fineCents(net),
    vat: fineCents(vat),
    price: roundCents(net + vat),
    netVat: fineCents(vat - supplierVat),
  };
}

/** What a selling price earns, whoever set it. */
export function profitOf(
  price: number,
  vatRate: number,
  cost: number,
  rule: Pick<PriceRule, "fulfilmentPercent">,
  supplierVatRate: number = vatRate,
): PriceProfit {
  const vat = vatOf(price, vatRate);
  const net = price - vat;
  const costs = buyingCostOf(cost, rule.fulfilmentPercent);
  const profit = fineCents(net - costs);
  const supplierVat = roundCents((costs * supplierVatRate) / 10_000);
  return {
    net,
    costs,
    profit,
    marginPercent: net > 0 ? Number(((profit * 100) / net).toFixed(2)) : null,
    vat,
    supplierVat,
    netVat: vat - supplierVat,
  };
}
