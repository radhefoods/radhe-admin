import { z } from "zod";
import { hasErrorCode } from "@/lib/api/errors";
import {
  OVERWEIGHT_RULES,
  SHIPPING_LIMITS,
  type BoxFeeTier,
  type Cents,
  type Grams,
  type OverweightRule,
  type ShippingPreviewInput,
  type ShippingPreviewPack,
  type ShippingSettings,
} from "@/lib/api/types";
import { centsToInput, formatMoney, parseEuros } from "@/lib/format/money";
import {
  formatWeight,
  gramsToInput,
  parseKilograms,
} from "@/lib/format/weight";

// The rules of delivery by the box (documentation, 34) as the form holds
// them: typed in euros and kilograms, sent as whole cents and whole grams.
// The limits are the API's. One pack weighs what its pack size says, so
// the form has no weight of an empty box and no packaging allowance (both
// out of use since 2026-12-08, and never sent). Nothing here works out a
// delivery fee: the calculator of the API does (`POST /shipping/preview`).

// --- The form ------------------------------------------------------------------

const fields = z.object({
  enabled: z.boolean(),
  /** "No free delivery by order value": the threshold is sent as `null`. */
  noFreeDelivery: z.boolean(),
  /** Euros of goods that make one box free. */
  freeThreshold: z.string(),
  /** Kilograms. */
  maxBoxWeight: z.string(),
  /** The tiers "goods up to …"; the tier above them all is `aboveFee`. */
  tiers: z.array(z.object({ upTo: z.string(), fee: z.string() })),
  /** The fee of the last tier, which has no upper limit and cannot be removed. */
  aboveFee: z.string(),
  /** Kilograms of one pack sold by the piece. */
  defaultWeight: z.string(),
  overweight: z.enum(["own_parcel", "not_orderable"]),
});

export type ShippingFormValues = z.input<typeof fields>;

export interface RuleProblem {
  path: (string | number)[];
  message: string;
}

const NOT_AN_AMOUNT = "This is not an amount. Example: 19.99";
const NOT_A_WEIGHT =
  "This is not a weight: kilograms with at most three decimals. Example: 5.1";

/** An amount as cents, or the sentence that says what is wrong with it. */
function amountOf(text: string, min: Cents, empty: string): Cents | string {
  const cents = parseEuros(text);
  if (cents === null) return text.trim() === "" ? empty : NOT_AN_AMOUNT;
  if (cents < min) return `At least ${formatMoney(min)}.`;
  if (cents > SHIPPING_LIMITS.amountMax) {
    return `At most ${formatMoney(SHIPPING_LIMITS.amountMax)}.`;
  }
  return cents;
}

/** A weight as grams, or the sentence that says what is wrong with it. */
function weightOf(text: string, min: Grams, empty: string): Grams | string {
  const grams = parseKilograms(text);
  if (grams === null) return text.trim() === "" ? empty : NOT_A_WEIGHT;
  if (grams < min) return `At least ${formatWeight(min)}.`;
  if (grams > SHIPPING_LIMITS.weightMax) {
    return `At most ${formatWeight(SHIPPING_LIMITS.weightMax)}.`;
  }
  return grams;
}

/**
 * What the form holds, read: the rules as the API takes them, or `null`
 * with what is wrong while they are not complete. `countries` is not typed
 * (only Germany can be chosen today): it goes back as it came. The two
 * fields the API answers as `0` (`boxTareWeight`, `estimate.packagingPercent`)
 * are not part of what is sent.
 *
 * The tiers stay in the order of the form, the open one last, so that a
 * refusal of the API names a row by its place; the API sorts them.
 */
export function readRules(
  values: ShippingFormValues,
  countries: readonly string[],
): { rules: ShippingSettings | null; problems: RuleProblem[] } {
  const problems: RuleProblem[] = [];
  const read = <T extends number>(
    path: (string | number)[],
    result: T | string,
  ): T | null => {
    if (typeof result !== "string") return result;
    problems.push({ path, message: result });
    return null;
  };

  const threshold = values.noFreeDelivery
    ? null
    : read(
        ["freeThreshold"],
        amountOf(
          values.freeThreshold,
          SHIPPING_LIMITS.thresholdMin,
          "Enter the value of goods that makes one box free, or choose “No free delivery by order value”.",
        ),
      );

  const maxBoxWeight = read(
    ["maxBoxWeight"],
    weightOf(
      values.maxBoxWeight,
      SHIPPING_LIMITS.boxWeightMin,
      "Enter what one box may weigh.",
    ),
  );

  const feeTiers: (BoxFeeTier | null)[] = [];
  const endsAt = new Map<Cents, number>();
  values.tiers.forEach((row, index) => {
    let upTo = read(
      ["tiers", index, "upTo"],
      amountOf(row.upTo, 0, "Enter the value this tier goes up to."),
    );
    if (upTo !== null) {
      const earlier = endsAt.get(upTo);
      if (earlier !== undefined) {
        problems.push({
          path: ["tiers", index, "upTo"],
          message: `Tier ${earlier + 1} already ends at ${formatMoney(upTo)}. No two tiers end at the same value.`,
        });
        upTo = null;
      } else endsAt.set(upTo, index);
    }
    const fee = read(
      ["tiers", index, "fee"],
      amountOf(row.fee, 0, "Enter the fee, or 0 for free."),
    );
    feeTiers.push(upTo !== null && fee !== null ? { upTo, fee } : null);
  });
  const aboveFee = read(
    ["aboveFee"],
    amountOf(values.aboveFee, 0, "Enter the fee, or 0 for free."),
  );
  if (values.tiers.length + 1 > SHIPPING_LIMITS.tiersMax) {
    problems.push({
      path: ["tiers"],
      message: `At most ${SHIPPING_LIMITS.tiersMax} tiers, the last one included.`,
    });
  }

  const defaultWeight = read(
    ["defaultWeight"],
    weightOf(values.defaultWeight, 1, "Enter the weight of one pack."),
  );

  if (
    problems.length > 0 ||
    maxBoxWeight === null ||
    aboveFee === null ||
    defaultWeight === null ||
    feeTiers.some((tier) => tier === null)
  ) {
    return { rules: null, problems };
  }
  return {
    rules: {
      enabled: values.enabled,
      freeThresholdPerBox: threshold,
      maxBoxWeight,
      feeTiers: [
        ...feeTiers.filter((tier): tier is BoxFeeTier => tier !== null),
        { upTo: null, fee: aboveFee },
      ],
      countries: [...countries],
      estimate: { defaultWeight },
      overweight: values.overweight,
    },
    problems,
  };
}

/** The schema of the form: every problem lands on the field that has to change. */
export const shippingSchema = fields.superRefine((values, context) => {
  for (const problem of readRules(values, []).problems) {
    context.addIssue({
      code: "custom",
      path: problem.path,
      message: problem.message,
    });
  }
});

/** Lowest first, the tier without an upper limit last, as the API returns them. */
export function sortFeeTiers(tiers: readonly BoxFeeTier[]): BoxFeeTier[] {
  return [...tiers].sort(
    (a, b) =>
      (a.upTo ?? Number.POSITIVE_INFINITY) -
      (b.upTo ?? Number.POSITIVE_INFINITY),
  );
}

/** The form for the rules as the API has them. */
export function shippingDefaults(saved: ShippingSettings): ShippingFormValues {
  const tiers = sortFeeTiers(saved.feeTiers);
  const above = tiers.find((tier) => tier.upTo === null);
  return {
    enabled: saved.enabled,
    noFreeDelivery: saved.freeThresholdPerBox === null,
    freeThreshold: centsToInput(saved.freeThresholdPerBox),
    maxBoxWeight: gramsToInput(saved.maxBoxWeight),
    tiers: tiers
      .filter((tier) => tier.upTo !== null)
      .map((tier) => ({
        upTo: centsToInput(tier.upTo),
        fee: centsToInput(tier.fee),
      })),
    aboveFee: centsToInput(above?.fee ?? null),
    defaultWeight: gramsToInput(saved.estimate.defaultWeight),
    overweight: saved.overweight,
  };
}

// --- What the API refuses --------------------------------------------------------

/**
 * The fields of the API as the form names them. The tiers are sent in the
 * order of the form with the open one last, so `feeTiers.2` is the third
 * row, and the entry after the rows is the fee "above".
 */
export function shippingAliases(rows: number): Record<string, string> {
  const aliases: Record<string, string> = {
    freeThresholdPerBox: "freeThreshold",
    feeTiers: "tiers",
    "estimate.defaultWeight": "defaultWeight",
    [`feeTiers.${rows}.fee`]: "aboveFee",
    [`feeTiers.${rows}.upTo`]: "aboveFee",
  };
  for (let index = 0; index < rows; index += 1) {
    aliases[`feeTiers.${index}.upTo`] = `tiers.${index}.upTo`;
    aliases[`feeTiers.${index}.fee`] = `tiers.${index}.fee`;
  }
  return aliases;
}

/**
 * The problems of a `VALIDATION_FAILED` answer whose `details` are texts,
 * "field: message". The API answers the checks of the rules as a whole
 * this way (tiers without an open one, two tiers that end at the same
 * value), where every other refusal names its fields as objects.
 */
export function textFieldProblems(error: unknown): Record<string, string[]> {
  if (!hasErrorCode(error, "VALIDATION_FAILED")) return {};
  const details: unknown = error.details;
  if (!Array.isArray(details)) return {};
  const byField: Record<string, string[]> = {};
  for (const entry of details as unknown[]) {
    if (typeof entry !== "string") continue;
    const at = entry.indexOf(": ");
    if (at <= 0) continue;
    const field = entry.slice(0, at);
    if (!/^[A-Za-z][\w.]*$/.test(field)) continue;
    byField[field] = [...(byField[field] ?? []), entry.slice(at + 2)];
  }
  return byField;
}

// --- The rules in words ------------------------------------------------------------

/** "Every €39.00 of goods make one box free: €39.00 one box, €78.00 two, €117.00 three." */
export function thresholdText(threshold: Cents | null): string {
  if (threshold === null) {
    return "No box is free by the value of the goods: every box costs the fee of its tier.";
  }
  return `Every ${formatMoney(threshold)} of goods make the delivery of one more box free: ${formatMoney(threshold)} one box, ${formatMoney(threshold * 2)} two, ${formatMoney(threshold * 3)} three.`;
}

/**
 * What the tiers mean, one sentence per tier, lowest first:
 * "Goods up to €20.00: €6.99 per paid box." "Goods above €20.00: €4.99 per paid box."
 */
export function tierTexts(tiers: readonly BoxFeeTier[]): string[] {
  const sorted = sortFeeTiers(tiers);
  const fee = (cents: Cents) =>
    cents === 0 ? "free" : `${formatMoney(cents)} per paid box`;
  if (sorted.length === 1 && sorted[0]) {
    return [
      sorted[0].fee === 0
        ? "Every box is delivered free, whatever the goods are worth."
        : `Every paid box costs ${formatMoney(sorted[0].fee)}, whatever the goods are worth.`,
    ];
  }
  return sorted.map((tier, index) => {
    const before = sorted[index - 1]?.upTo ?? null;
    if (tier.upTo === null) {
      return `Goods above ${formatMoney(before ?? 0)}: ${fee(tier.fee)}.`;
    }
    return before === null
      ? `Goods up to ${formatMoney(tier.upTo)}: ${fee(tier.fee)}.`
      : `Goods above ${formatMoney(before)} up to ${formatMoney(tier.upTo)}: ${fee(tier.fee)}.`;
  });
}

export const OVERWEIGHT_LABEL: Record<OverweightRule, string> = {
  own_parcel: "Send it as a parcel of its own",
  not_orderable: "It cannot be ordered online",
};

export const OVERWEIGHT_MEANING: Record<OverweightRule, string> = {
  own_parcel:
    "The pack travels alone and counts as one box: free when the goods reach the threshold, else at the fee of a paid box.",
  not_orderable:
    "The cart says the pack is too heavy and cannot be ordered until it is taken out.",
};

export { OVERWEIGHT_RULES };

/** Countries by their ISO code, in the admin's words. Only Germany can be chosen today. */
export function countryName(code: string): string {
  return code === "DE" ? "Germany" : code;
}

// --- The calculator -----------------------------------------------------------------

/** One kind of pack of an order made up: so many packs of one weight. */
export interface TrialPack {
  quantity: string;
  /** Kilograms of one pack. */
  weight: string;
  separate: boolean;
}

/** The order of the "Try it" area, as it is typed. */
export interface TrialOrder {
  /** Euros of goods. */
  orderValue: string;
  packs: TrialPack[];
  freeByCode: boolean;
}

/** 59 euros of goods in 40 packs of a kilogram: two boxes, one of them free under the first rules. */
export const TRIAL_DEFAULT: TrialOrder = {
  orderValue: "59.00",
  packs: [{ quantity: "40", weight: "1", separate: false }],
  freeByCode: false,
};

export interface TrialProblems {
  orderValue: string | null;
  packs: { quantity: string | null; weight: string | null }[];
}

/**
 * The order of the calculator as the API takes it (`orderValue` in cents,
 * a weight in grams), or what is wrong with it.
 */
export function readTrial(order: TrialOrder): {
  input: Omit<ShippingPreviewInput, "rules"> | null;
  problems: TrialProblems;
} {
  const value = parseEuros(order.orderValue);
  const problems: TrialProblems = {
    orderValue:
      value === null
        ? order.orderValue.trim() === ""
          ? "Enter the value of the goods."
          : NOT_AN_AMOUNT
        : value > SHIPPING_LIMITS.amountMax
          ? `At most ${formatMoney(SHIPPING_LIMITS.amountMax)}.`
          : null,
    packs: [],
  };
  const packs: ShippingPreviewInput["packs"] = [];
  for (const pack of order.packs) {
    const text = pack.quantity.trim();
    const quantity = /^\d+$/.test(text) ? Number(text) : null;
    const quantityProblem =
      quantity === null
        ? text === ""
          ? "Enter the packs."
          : "A whole number."
        : quantity < 1 || quantity > SHIPPING_LIMITS.previewQuantityMax
          ? `Between 1 and ${SHIPPING_LIMITS.previewQuantityMax.toLocaleString("en")}.`
          : null;
    const weight = weightOf(pack.weight, 1, "Enter the weight of one pack.");
    problems.packs.push({
      quantity: quantityProblem,
      weight: typeof weight === "string" ? weight : null,
    });
    if (
      quantity !== null &&
      quantityProblem === null &&
      typeof weight !== "string"
    ) {
      packs.push({
        weight,
        quantity,
        ...(pack.separate ? { separate: true } : {}),
      });
    }
  }
  const complete =
    value !== null &&
    problems.orderValue === null &&
    packs.length === order.packs.length &&
    packs.length > 0;
  return {
    input: complete
      ? {
          orderValue: value,
          packs,
          ...(order.freeByCode ? { freeByCode: true } : {}),
        }
      : null,
    problems,
  };
}

/** An example order: the value of its goods and what they weigh. */
export interface ExampleOrder {
  goods: Cents;
  /** Stated, not summed: what the packs of the example weigh together. */
  kilograms: number;
  /** Its packs, where they are not so many packs of a kilogram. */
  packs?: readonly ShippingPreviewPack[];
}

/**
 * The owner's example orders (docs/reference/backend/box-based-shipping.md,
 * section 1): the value of the goods and what they weigh. The API works
 * each of them out under the rules in the form; a weight is so many packs
 * of a kilogram, as in the API's own tests of this table. The last one is
 * the owner's example of 2026-12-08 (integration guide, 3.5): 4 × 500 g,
 * 3 × 5 kg and 3 × 1 kg are 20 kg, one box of 25 kg with 5 kg of room.
 */
export const EXAMPLE_ORDERS: readonly ExampleOrder[] = [
  { goods: 2000, kilograms: 10 },
  { goods: 3000, kilograms: 20 },
  { goods: 3900, kilograms: 20 },
  { goods: 3900, kilograms: 30 },
  { goods: 5800, kilograms: 30 },
  { goods: 5900, kilograms: 40 },
  { goods: 6200, kilograms: 45 },
  { goods: 7800, kilograms: 45 },
  { goods: 10000, kilograms: 60 },
  { goods: 11700, kilograms: 60 },
  {
    goods: 4500,
    kilograms: 20,
    packs: [
      { weight: 500, quantity: 4 },
      { weight: 5000, quantity: 3 },
      { weight: 1000, quantity: 3 },
    ],
  },
];

/** An example order as the calculator takes it. */
export function exampleInput(
  example: ExampleOrder,
): Omit<ShippingPreviewInput, "rules"> {
  return {
    orderValue: example.goods,
    packs: example.packs
      ? example.packs.map((pack) => ({ ...pack }))
      : [{ weight: 1000, quantity: example.kilograms }],
  };
}
