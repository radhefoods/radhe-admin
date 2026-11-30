import type { Cents, Grams, OrderShippingRules } from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import { formatWeight } from "@/lib/format/weight";
import { tierTexts } from "./rules";

// How the panel says what the API worked out for a delivery by the box
// (documentation, 34): the answer of the calculator on the settings page
// and the record of an order. The figures are the API's; nothing is
// calculated here.

/** The figures both a quote of the calculator and the record of an order have. */
export interface BoxFigures {
  requiredBoxes: number;
  freeBoxes: number;
  paidBoxes: number;
  feePerPaidBox: Cents;
  fee: Cents;
  regularFee: Cents;
  freeByCode: boolean;
  weight: { total: Grams; estimated: boolean };
}

/** `1 box`, `3 boxes`. */
export function boxCount(count: number): string {
  return plural(count, "box", "boxes");
}

/** "1 free, 1 paid at €4.99", "2 free", "1 paid at €6.99", "2 free by code". */
export function boxSplit(
  figures: Pick<
    BoxFigures,
    "freeBoxes" | "paidBoxes" | "feePerPaidBox" | "freeByCode"
  >,
): string {
  const { freeBoxes, paidBoxes, feePerPaidBox, freeByCode } = figures;
  const parts: string[] = [];
  if (freeBoxes > 0) {
    parts.push(`${freeBoxes} free${freeByCode ? " by code" : ""}`);
  }
  if (paidBoxes > 0) {
    parts.push(`${paidBoxes} paid at ${formatMoney(feePerPaidBox)}`);
  }
  return parts.join(", ");
}

/** "2 boxes · 41.05 kg · 1 free, 1 paid at €4.99". */
export function boxSummary(figures: BoxFigures): string {
  if (figures.requiredBoxes === 0) return "No box: nothing to deliver";
  return [
    boxCount(figures.requiredBoxes),
    formatWeight(figures.weight.total),
    boxSplit(figures),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "€4.99", or "Free". */
export function deliveryFeeText(fee: Cents): string {
  return fee === 0 ? "Free" : formatMoney(fee);
}

/** "12 pack sizes have no shipping weight; their weight is estimated from the pack size." */
export function estimatedText(count: number): string {
  return count === 1
    ? "1 pack size has no shipping weight; its weight is estimated from the pack size."
    : `${count.toLocaleString("en")} pack sizes have no shipping weight; their weight is estimated from the pack size.`;
}

/** "3 pack sizes are heavier than a box." */
export function overweightText(count: number): string {
  return count === 1
    ? "1 pack size is heavier than a box."
    : `${count.toLocaleString("en")} pack sizes are heavier than a box.`;
}

/**
 * The rules an order was placed with, in a sentence or two: "One box free
 * per €39.00 of goods; a box up to 25 kg. Goods up to €20.00: €6.99 per
 * paid box. Goods above €20.00: €4.99 per paid box."
 */
export function orderRulesText(rules: OrderShippingRules): string {
  const free =
    rules.freeThresholdPerBox === null
      ? "No box free by the value of the goods"
      : `One box free per ${formatMoney(rules.freeThresholdPerBox)} of goods`;
  const box =
    rules.boxTareWeight > 0
      ? `a box up to ${formatWeight(rules.maxBoxWeight)}, ${formatWeight(rules.boxTareWeight)} of it the box itself`
      : `a box up to ${formatWeight(rules.maxBoxWeight)}`;
  return `${free}; ${box}. ${tierTexts(rules.feeTiers).join(" ")}`;
}

/** What one box is: "Box 2", or "Parcel 3" for a pack that travels alone. */
export function boxName(box: { number: number; separate: boolean }): string {
  return `${box.separate ? "Parcel" : "Box"} ${box.number}`;
}
