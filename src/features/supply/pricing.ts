import { z } from "zod";
import {
  PRICE_RULE_FIELDS,
  PRICE_RULE_LIMITS,
  type Category,
  type Cents,
  type FineCents,
  type Id,
  type PriceCalculation,
  type PriceRule,
  type PriceRuleField,
  type PricingOverride,
  type RuleSource,
  type VatRate,
} from "@/lib/api/types";

// The price rule (documentation, 31; docs/reference/backend/supplier-import.md):
// how a selling price comes from a buying price, who sets each value of
// the rule, and how its values are typed. The API calculates every price
// that counts; what is calculated here is shown before a save ("about
// €2.73") and sent as the price of a new pack size, which the API then
// calculates over.

// --- The calculation -----------------------------------------------------------

/** Four decimals of a cent: a buying price keeps the decimals of the supplier's file. */
export function fineCents(amount: number): FineCents {
  const fine = Number(amount.toFixed(4));
  return fine === 0 ? 0 : fine;
}

/** To the nearest cent, halves up, free of the noise of binary fractions. */
function roundCents(amount: number): Cents {
  return Math.round(Number(amount.toFixed(6)));
}

/** Two decimals of a percentage, as the admin types it and the API stores it. */
export function roundPercent(percent: number): number {
  return Number(percent.toFixed(2));
}

/**
 * The whole of which `amount` is what remains when `percent` of the whole
 * is taken away: 100 at 10 % is 111.11. Not rounded.
 */
function grossedUp(amount: number, percent: number): number {
  const share = Math.min(Math.max(percent, 0), PRICE_RULE_LIMITS.percent);
  return (amount * 100) / (100 - share);
}

/**
 * The selling price of a buying price, as the API works it out
 * (`cost-pricing.ts`). Fulfilment and margin are shares of the result:
 * price without VAT = buying price ÷ (1 − fulfilment) ÷ (1 − margin).
 * Every step is rounded to the cent, and the buying cost is never below
 * the buying price. With 10 % and 40 % at 7 % VAT, 100.00 gives 111.11,
 * then 185.18, then 198.14.
 * @param supplierVatRate the rate the supplier charges, when it is another one
 */
export function priceFromCost(
  cost: FineCents,
  rule: PriceRule,
  vatRate: VatRate,
  supplierVatRate: VatRate = vatRate,
): PriceCalculation {
  const buyingTotal = Math.max(
    roundCents(grossedUp(cost, rule.fulfilmentPercent)),
    fineCents(cost),
  );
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

// --- Who sets a value ------------------------------------------------------------

export interface ResolvedRule {
  rule: PriceRule;
  sources: Record<PriceRuleField, RuleSource>;
}

const isSet = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * The rule of a pack size: its own values first, then those of its
 * product, then those of the category (the nearest one that says
 * anything), then those of the shop. Value by value, so a pack size can
 * set its margin and still follow the shop's fulfilment charge. Without
 * `variant` it is the rule of the product: what its pack sizes follow
 * where they set nothing themselves.
 * @param categories the overrides of the categories of the product, top first
 */
export function resolveRule(
  shop: PriceRule,
  categories: readonly (PricingOverride | null | undefined)[],
  product?: PricingOverride | null,
  variant?: PricingOverride | null,
): ResolvedRule {
  const rule = { ...shop };
  const sources = Object.fromEntries(
    PRICE_RULE_FIELDS.map((field) => [field, "shop"]),
  ) as Record<PriceRuleField, RuleSource>;
  const take = (
    override: PricingOverride | null | undefined,
    source: RuleSource,
  ) => {
    for (const field of PRICE_RULE_FIELDS) {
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
 * The overrides of a category and of the categories above it, top first:
 * what `resolveRule` takes. Empty for a category that is not in the list.
 */
export function categoryOverrides(
  categories: readonly Pick<Category, "id" | "parentId" | "pricing">[],
  categoryId: Id | null | undefined,
): (PricingOverride | null)[] {
  const byId = new Map(categories.map((entry) => [entry.id, entry]));
  const chain: (PricingOverride | null)[] = [];
  let current = categoryId ? byId.get(categoryId) : undefined;
  // A tree has three levels; the guard keeps a broken list from looping.
  for (let level = 0; current && level < 10; level += 1) {
    chain.unshift(current.pricing);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

// --- Typing the values -------------------------------------------------------------

/**
 * A value of the rule as typed, or `null` when it is not one: 0 to 99.99
 * with at most two decimals. `40`, `12,5`, `7.25 %`.
 */
export function parseRulePercent(input: string): number | null {
  const text = input.replace(/[\s%]/g, "").replace(",", ".");
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  return Number(`${match[1]}${(match[2] ?? "").padEnd(2, "0")}`) / 100;
}

/** Why a typed value is refused; 100 and more has an answer of its own. */
function percentProblem(input: string): string {
  const text = input.replace(/[\s%]/g, "").replace(",", ".");
  return /^\d{3,}(?:\.\d*)?$/.test(text)
    ? "A margin must be below 100 %."
    : "A percentage from 0 to 99.99 with at most two decimals. Example: 40";
}

/** The value of a percent field, two decimals at most: `40` becomes `40`, `28.571428` becomes `28.57`. */
export function percentToInput(value: number | null | undefined): string {
  if (!isSet(value)) return "";
  return value.toFixed(2).replace(/\.?0+$/, "");
}

/**
 * A buying price as typed in euros, as cents with up to four decimals, or
 * `null` when it is not one. The supplier's price is an average such as
 * 0.662258 euros: up to six decimals of a euro are taken as they are.
 */
export function parseCost(input: string): FineCents | null {
  const text = input.replace(/[\s€]/g, "").replace(",", ".");
  const match = /^(\d{1,6})(?:\.(\d{1,6}))?$/.exec(text);
  if (!match) return null;
  // Millionths of a euro, as an integer: nothing goes through a float.
  const millionths = Number(`${match[1]}${(match[2] ?? "").padEnd(6, "0")}`);
  const cents = millionths / 10_000;
  return cents <= PRICE_RULE_LIMITS.cost ? cents : null;
}

/** The value of a buying-price field: `138` becomes `1.38`, `66.2258` becomes `0.662258`. */
export function costToInput(cents: FineCents | null | undefined): string {
  if (!isSet(cents) || cents < 0) return "";
  const millionths = Math.round(cents * 10_000);
  const digits = millionths.toString().padStart(7, "0");
  const fraction = digits.slice(-6).replace(/0{1,4}$/, "");
  return `${digits.slice(0, -6)}.${fraction}`;
}

const percentField = (label: string) =>
  z.string().superRefine((value, context) => {
    if (parseRulePercent(value) === null) {
      context.addIssue({
        code: "custom",
        message:
          value.trim() === "" ? `Enter the ${label}.` : percentProblem(value),
      });
    }
  });

/** The two values of the rule of the shop: both are required. */
export const priceRuleFields = {
  fulfilmentPercent: percentField("fulfilment"),
  marginPercent: percentField("margin"),
};

export type PriceRuleValues = Record<PriceRuleField, string>;

export function priceRuleDefaults(rule: PriceRule): PriceRuleValues {
  return {
    fulfilmentPercent: percentToInput(rule.fulfilmentPercent),
    marginPercent: percentToInput(rule.marginPercent),
  };
}

/** The rule as typed, or `null` while a field is not a value the API takes. */
export function typedRule(values: Partial<PriceRuleValues>): PriceRule | null {
  const fulfilmentPercent = parseRulePercent(values.fulfilmentPercent ?? "");
  const marginPercent = parseRulePercent(values.marginPercent ?? "");
  if (fulfilmentPercent === null || marginPercent === null) return null;
  return { fulfilmentPercent, marginPercent };
}

/**
 * Whether two values of a rule are the same as the admin sees them: to
 * two decimals. A rule the API still answers with more decimals is not
 * taken for changed because the field shows it shorter.
 */
const sameValue = (a: number, b: number) => roundPercent(a) === roundPercent(b);

/** Whether two rules say the same. */
export function sameRule(a: PriceRule, b: PriceRule): boolean {
  return PRICE_RULE_FIELDS.every((field) => sameValue(a[field], b[field]));
}

// --- An override: the values a category, a product or a pack size sets itself ------

const optionalPercent = z.string().superRefine((value, context) => {
  if (value.trim() !== "" && parseRulePercent(value) === null) {
    context.addIssue({ code: "custom", message: percentProblem(value) });
  }
});

/** The two values of an override: each may be left empty. */
export const overrideFields = z.object({
  fulfilmentPercent: optionalPercent,
  marginPercent: optionalPercent,
});

export function overrideDefaults(
  override: PricingOverride | null | undefined,
): PriceRuleValues {
  return {
    fulfilmentPercent: percentToInput(override?.fulfilmentPercent),
    marginPercent: percentToInput(override?.marginPercent),
  };
}

/**
 * What the API gets for an override as typed: the values that are set, or
 * `null` when none is, which removes the override. The API replaces the
 * whole object on every write.
 */
export function toOverride(values: PriceRuleValues): PricingOverride | null {
  const override: PricingOverride = {};
  for (const field of PRICE_RULE_FIELDS) {
    const value = parseRulePercent(values[field].trim());
    if (value !== null) override[field] = value;
  }
  return Object.keys(override).length > 0 ? override : null;
}

/** Whether two overrides set the same values, to two decimals. */
export function sameOverride(
  a: PricingOverride | null | undefined,
  b: PricingOverride | null | undefined,
): boolean {
  return PRICE_RULE_FIELDS.every((field) => {
    const first = a?.[field];
    const second = b?.[field];
    return isSet(first) && isSet(second)
      ? sameValue(first, second)
      : isSet(first) === isSet(second);
  });
}

/** Whether a typed value only repeats what the level above gives. */
export function repeatsAbove(
  value: number | null | undefined,
  above: number | null | undefined,
): boolean {
  return isSet(value) && isSet(above) && sameValue(value, above);
}

/**
 * An override without the values that only repeat the level above, or
 * `null` when nothing of its own is left. A stored copy of the rule above
 * would cut a product or a pack size off from later changes of that rule.
 * Without `above` (not known yet) the override stays as it is.
 */
export function withoutRepeats(
  override: PricingOverride | null | undefined,
  above: PriceRule | null | undefined,
): PricingOverride | null {
  const own: PricingOverride = {};
  for (const field of PRICE_RULE_FIELDS) {
    const value = override?.[field];
    if (isSet(value) && !repeatsAbove(value, above?.[field])) {
      own[field] = value;
    }
  }
  return Object.keys(own).length > 0 ? own : null;
}

/**
 * What a product or a pack size sends for its rule as typed, against the
 * one it has: `undefined` when nothing is to be sent. A form nobody
 * touched sends nothing, whatever is stored; a changed one sends its own
 * values without those that repeat the level above, and `null` when none
 * is left.
 */
export function overrideChange(
  typed: PricingOverride | null,
  stored: PricingOverride | null | undefined,
  above: PriceRule | null | undefined,
): PricingOverride | null | undefined {
  if (sameOverride(typed, stored)) return undefined;
  const own = withoutRepeats(typed, above);
  return sameOverride(own, stored) ? undefined : own;
}

// --- Words ------------------------------------------------------------------------

export const RULE_FIELD_LABEL: Record<PriceRuleField, string> = {
  fulfilmentPercent: "Fulfilment",
  marginPercent: "Margin",
};

export const RULE_SOURCE_LABEL: Record<RuleSource, string> = {
  shop: "the shop",
  category: "the category",
  product: "this product",
  variant: "this pack size",
};

/** A value of the rule in words: "40 %". */
export function ruleValueText(value: number): string {
  return `${percentToInput(value)} %`;
}

/** The rule in one sentence, wherever the panel explains it. */
export const RULE_EXPLANATION =
  "Fulfilment and margin are shares of the result: price without VAT = buying price ÷ (1 − fulfilment) ÷ (1 − margin).";

/** The owner's example of the rule, for the same places. */
export const RULE_EXAMPLE =
  "€100.00 at 10 % and 40 % with 7 % VAT: 100.00 → 111.11 → 185.18 → 198.14.";
