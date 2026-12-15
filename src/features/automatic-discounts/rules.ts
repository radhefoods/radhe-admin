import type {
  AutomaticDiscount,
  PreviewOutcome,
  PreviewSummary,
  PriceRun,
} from "@/lib/api/types";
import { plural } from "@/lib/format/names";

// What the panel says about an automatic discount (40): its size, its
// period, what it reaches. The state and every number come from the API.

/** "−10 %". */
export function percentText(percent: number): string {
  return `−${percent} %`;
}

/** "From 14 Dec 2026, 10:00 until 24 Dec 2026, 10:00", "From …, without end". */
export function rulePeriodText(
  rule: Pick<AutomaticDiscount, "startsAt" | "endsAt">,
  format: (value: string) => string,
): string {
  return rule.endsAt
    ? `From ${format(rule.startsAt)} until ${format(rule.endsAt)}`
    : `From ${format(rule.startsAt)}, without end`;
}

/** "Applied to 3 pack sizes of 2 products": what the rule gives the price of at this moment. */
export function appliedText(applied: AutomaticDiscount["applied"]): string {
  return `Applied to ${plural(applied.variants, "pack size")} of ${plural(applied.products, "product")}`;
}

/** "Saved. 3 prices updated." */
export function pricesText(prices: PriceRun): string {
  return `${plural(prices.variants, "price")} updated.`;
}

/** The badge of a pack size in the preview. */
export const OUTCOME_LABEL: Record<PreviewOutcome, string> = {
  discounted: "Gets the discount",
  excluded_product: "Excluded",
  excluded_variant: "Excluded",
  sale_price_lower: "Sale price is lower",
  other_rule: "Higher discount applies",
};

/** The same, where the two kinds of exclusion have to be told apart: the filter. */
export const OUTCOME_FILTER_LABEL: Record<PreviewOutcome, string> = {
  discounted: "Gets the discount",
  excluded_product: "Excluded product",
  excluded_variant: "Excluded pack size",
  sale_price_lower: "Sale price is lower",
  other_rule: "Higher discount applies",
};

/** The sentence over the preview; it counts the whole scope, whatever the page. */
export function summaryText(summary: PreviewSummary): string {
  return [
    `${plural(summary.discounted, "pack size")} ${summary.discounted === 1 ? "gets" : "get"} the discount`,
    `${summary.excluded} excluded`,
    `${summary.salePriceLower} ${summary.salePriceLower === 1 ? "keeps" : "keep"} a lower sale price`,
    `${summary.otherRule} ${summary.otherRule === 1 ? "has" : "have"} a higher automatic discount`,
  ].join(" · ");
}
