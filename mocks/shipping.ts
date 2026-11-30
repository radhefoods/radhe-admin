// Delivery by the box as the API works it out (34, doc/BOX_BASED_SHIPPING.md):
// what a pack weighs, how many boxes an order needs, how many of them are
// free and what the others cost. Ported from `shipping-rules.ts` and
// `shipping-settings.ts` of the API, so that the mock answers what the real
// calculator answers. Weights are whole grams, amounts whole cents.

import { z } from "zod";
import type {
  BoxFeeTier,
  BoxLimits,
  OrderShipping,
  PackUnit,
  QuotedBox,
  ShippingQuote,
  ShippingSettings,
  WeightEstimate,
} from "../src/lib/api/types/index.ts";
import { baseQuantity } from "./domain.ts";
import { fail, zCents } from "./http.ts";

/** A tonne: no pack of the shop weighs more. */
export const MAX_SHIPPING_WEIGHT = 1_000_000;
/** Boxes an answer lists one by one. The counts cover every box. */
export const MAX_LISTED_BOXES = 50;
/** Countries the shop can deliver to. */
export const DELIVERY_COUNTRIES = ["DE"] as const;

/**
 * The rules until an admin saves them: off, with the owner's first values
 * (a free box of 25 kg per 39 euros of goods, a paid box for 6.99 euros up
 * to 20 euros of goods and for 4.99 euros above).
 */
export const DEFAULT_SHIPPING: ShippingSettings = {
  enabled: false,
  freeThresholdPerBox: 3900,
  maxBoxWeight: 25_000,
  boxTareWeight: 0,
  feeTiers: [
    { upTo: 2000, fee: 699 },
    { upTo: null, fee: 499 },
  ],
  countries: ["DE"],
  estimate: { packagingPercent: 5, defaultWeight: 500 },
  overweight: "own_parcel",
};

// --- The request of the rules -------------------------------------------------

const zGrams = (min: number) =>
  z.number().int().min(min).max(MAX_SHIPPING_WEIGHT);

/** `PUT /settings/shipping`, and `rules` of the calculator. */
export const zShippingRules = z.strictObject({
  enabled: z.boolean(),
  freeThresholdPerBox: zCents(1).nullable(),
  maxBoxWeight: zGrams(100),
  feeTiers: z
    .array(z.strictObject({ upTo: zCents(0).nullable(), fee: zCents(0) }))
    .min(1)
    .max(10),
  boxTareWeight: zGrams(0).optional(),
  countries: z
    .array(z.enum(DELIVERY_COUNTRIES))
    .min(1)
    .refine((values) => new Set(values).size === values.length, {
      message: "All countries's elements must be unique",
    })
    .optional(),
  estimate: z
    .strictObject({
      packagingPercent: z
        .number()
        .min(0)
        .max(100)
        .refine(
          (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
          {
            message:
              "packagingPercent must be a number with at most 2 decimal places",
          },
        ),
      defaultWeight: zGrams(1),
    })
    .optional(),
  overweight: z.enum(["own_parcel", "not_orderable"]).optional(),
});

export type ShippingRulesInput = z.output<typeof zShippingRules>;

/** Why a list of fee tiers cannot be used, or `null` when it can. */
export function feeTiersProblem(tiers: readonly BoxFeeTier[]): string | null {
  if (tiers.length === 0) return "At least one fee tier is needed.";
  const open = tiers.filter((tier) => tier.upTo === null);
  if (open.length !== 1) {
    return "Exactly one tier must have no upper limit (upTo: null): the fee for every value above the others.";
  }
  const limits = tiers
    .filter((tier) => tier.upTo !== null)
    .map((tier) => tier.upTo as number);
  if (new Set(limits).size !== limits.length) {
    return "No two tiers may end at the same value.";
  }
  return null;
}

/** The tiers in rising order, the open one last. */
export function sortedFeeTiers(tiers: readonly BoxFeeTier[]): BoxFeeTier[] {
  return [...tiers].sort(
    (a, b) =>
      (a.upTo ?? Number.POSITIVE_INFINITY) -
      (b.upTo ?? Number.POSITIVE_INFINITY),
  );
}

/**
 * The rules an admin sent, checked as a whole and completed with the
 * current values of what was left out. The API answers these two checks
 * with `details` as texts ("field: message"), not as fields.
 */
export function shippingSettingsFrom(
  input: ShippingRulesInput,
  current: ShippingSettings,
): ShippingSettings {
  const invalid = (message: string, field: string) =>
    fail(400, "VALIDATION_FAILED", message, [`${field}: ${message}`]);

  const problem = feeTiersProblem(input.feeTiers);
  if (problem) throw invalid(problem, "feeTiers");

  const boxTareWeight = input.boxTareWeight ?? current.boxTareWeight;
  if (boxTareWeight >= input.maxBoxWeight) {
    throw invalid(
      "The empty box must weigh less than a box may weigh.",
      "boxTareWeight",
    );
  }
  return {
    enabled: input.enabled,
    freeThresholdPerBox: input.freeThresholdPerBox,
    maxBoxWeight: input.maxBoxWeight,
    boxTareWeight,
    feeTiers: sortedFeeTiers(input.feeTiers).map(({ upTo, fee }) => ({
      upTo,
      fee,
    })),
    countries: input.countries ?? current.countries,
    estimate: input.estimate
      ? {
          packagingPercent: input.estimate.packagingPercent,
          defaultWeight: input.estimate.defaultWeight,
        }
      : current.estimate,
    overweight: input.overweight ?? current.overweight,
  };
}

// --- The weight of a pack ------------------------------------------------------

/** Whether a number can be the shipping weight of a pack. */
export function isShippingWeight(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_SHIPPING_WEIGHT
  );
}

/**
 * What a pack size without a shipping weight is taken to weigh: its stated
 * quantity (a gram per millilitre) plus the allowance for its packaging,
 * rounded up to the gram. A pack sold by the piece gets the default.
 */
export function estimatedWeightOf(
  packSize: { value: number; unit: PackUnit },
  estimate: WeightEstimate,
): number {
  const nominal = packSize.unit === "pcs" ? 0 : baseQuantity(packSize);
  if (!(nominal > 0)) return Math.max(1, Math.ceil(estimate.defaultWeight));
  // In hundredths of a percent, so that 5.25 % is exact.
  const factor = 10_000 + Math.round(estimate.packagingPercent * 100);
  return Math.max(1, Math.ceil((nominal * factor) / 10_000 - 1e-9));
}

/** The weight of one pack: the one on record, else the estimate. */
export function packWeightOf(
  pack: {
    shippingWeight?: number | null;
    packSize: { value: number; unit: PackUnit };
  },
  estimate: WeightEstimate,
): { weight: number; estimated: boolean } {
  if (isShippingWeight(pack.shippingWeight)) {
    return { weight: Math.ceil(pack.shippingWeight), estimated: false };
  }
  return {
    weight: estimatedWeightOf(pack.packSize, estimate),
    estimated: true,
  };
}

// --- The boxes of an order -----------------------------------------------------

export interface ShippingLine {
  quantity: number;
  /** Grams of one pack. */
  unitWeight: number;
  /** Every pack travels as a parcel of its own. */
  separate?: boolean;
  estimated?: boolean;
}

interface PackedBox {
  contents: number;
  separate: boolean;
  overweight: boolean;
}

type BoxRules = Pick<ShippingSettings, "maxBoxWeight" | "boxTareWeight">;

/** Grams of goods a box holds: what it may weigh, less the box itself. */
export function boxCapacityOf(rules: BoxRules): number {
  return Math.max(1, rules.maxBoxWeight - rules.boxTareWeight);
}

export function boxLimitsOf(rules: BoxRules): BoxLimits {
  return {
    maxWeight: rules.maxBoxWeight,
    tareWeight: rules.boxTareWeight,
    capacity: boxCapacityOf(rules),
  };
}

/**
 * Puts the packs of an order into boxes: the heaviest first, each into the
 * first box that still has room ("first fit decreasing"). Packs are never
 * divided. A pack marked to travel alone, or one that does not fit into an
 * empty box, is a parcel of its own; the shared boxes come first.
 */
export function packBoxes(lines: ShippingLine[], rules: BoxRules): PackedBox[] {
  const capacity = boxCapacityOf(rules);
  const shared: number[] = [];
  const alone: PackedBox[] = [];
  const groups = lines
    .map((line, index) => ({ ...line, index }))
    .filter((line) => line.quantity > 0 && line.unitWeight > 0)
    .sort((a, b) => b.unitWeight - a.unitWeight || a.index - b.index);

  for (const group of groups) {
    if (group.separate || group.unitWeight > capacity) {
      for (let unit = 0; unit < group.quantity; unit += 1) {
        alone.push({
          contents: group.unitWeight,
          separate: true,
          overweight: group.unitWeight > rules.maxBoxWeight,
        });
      }
      continue;
    }
    let left = group.quantity;
    for (let box = 0; box < shared.length && left > 0; box += 1) {
      const fits = Math.min(
        left,
        Math.floor((capacity - (shared[box] ?? 0)) / group.unitWeight),
      );
      if (fits > 0) {
        shared[box] = (shared[box] ?? 0) + fits * group.unitWeight;
        left -= fits;
      }
    }
    const perBox = Math.floor(capacity / group.unitWeight);
    while (left > 0) {
      const packs = Math.min(left, perBox);
      shared.push(packs * group.unitWeight);
      left -= packs;
    }
  }
  return [
    ...shared.map((contents) => ({
      contents,
      separate: false,
      overweight: false,
    })),
    ...alone,
  ];
}

/** What one paid box costs for goods of a value: the first tier that reaches it. */
export function feePerBoxFor(
  orderValue: number,
  tiers: readonly BoxFeeTier[],
): number {
  const sorted = sortedFeeTiers(tiers);
  const tier =
    sorted.find((item) => item.upTo === null || orderValue <= item.upTo) ??
    sorted.at(-1);
  return tier?.fee ?? 0;
}

/**
 * The delivery of an order under the box rules:
 *
 *   required  = the boxes the packs need
 *   unlocked  = floor(value of the goods / threshold per box)
 *   free      = min(required, unlocked)
 *   paid      = required - free
 *   fee       = paid x fee of the tier the value falls in
 */
export function shippingOf(
  input: { lines: ShippingLine[]; orderValue: number; freeByCode?: boolean },
  rules: ShippingSettings,
): ShippingQuote {
  const orderValue = Math.max(0, input.orderValue);
  const capacity = boxCapacityOf(rules);
  const tare = rules.boxTareWeight;
  const packed = packBoxes(input.lines, rules);
  const required = packed.length;

  const threshold = rules.freeThresholdPerBox;
  const unlocked =
    threshold !== null && threshold > 0
      ? Math.floor(orderValue / threshold)
      : 0;
  const freeByValue = Math.min(required, unlocked);
  const freeByCode = Boolean(input.freeByCode) && required > 0;
  const free = freeByCode ? required : freeByValue;
  const feePerPaidBox = feePerBoxFor(orderValue, rules.feeTiers);

  const boxes: QuotedBox[] = packed.map((box, index) => {
    const weight = box.contents + (box.separate ? 0 : tare);
    const isFree = index < free;
    return {
      number: index + 1,
      weight,
      remaining: box.separate ? 0 : Math.max(0, capacity - box.contents),
      utilization: Math.min(
        100,
        Math.round((weight * 100) / rules.maxBoxWeight),
      ),
      separate: box.separate,
      overweight: box.overweight,
      free: isFree,
      fee: isFree ? 0 : feePerPaidBox,
    };
  });

  const goods = packed.reduce((sum, box) => sum + box.contents, 0);
  const packaging = packed.filter((box) => !box.separate).length * tare;
  const current = boxes
    .filter((box) => !box.separate)
    .reduce<QuotedBox | null>(
      (best, box) => (best && best.remaining > box.remaining ? best : box),
      null,
    );
  return {
    orderValue,
    weight: {
      goods,
      packaging,
      total: goods + packaging,
      estimated: input.lines.some(
        (line) => line.estimated && line.quantity > 0,
      ),
    },
    box: boxLimitsOf(rules),
    boxes: boxes.slice(0, MAX_LISTED_BOXES),
    requiredBoxes: required,
    unlockedFreeBoxes: unlocked,
    freeBoxes: free,
    paidBoxes: required - free,
    freeThresholdPerBox: threshold,
    missingForNextFreeBox:
      threshold !== null && threshold > 0
        ? threshold * (unlocked + 1) - orderValue
        : null,
    missingForFreeDelivery:
      threshold !== null && threshold > 0
        ? freeByCode
          ? 0
          : Math.max(0, threshold * required - orderValue)
        : freeByCode || required === 0
          ? 0
          : null,
    feePerPaidBox,
    regularFee: (required - freeByValue) * feePerPaidBox,
    fee: (required - free) * feePerPaidBox,
    freeByCode,
    currentBox: current
      ? {
          number: current.number,
          weight: current.weight,
          remaining: current.remaining,
          utilization: current.utilization,
        }
      : null,
  };
}

/**
 * What an order keeps of a quote (34): the boxes, the fee and the rules it
 * was placed with. A record: nothing recalculates it later.
 */
export function orderShippingOf(
  quote: ShippingQuote,
  rules: ShippingSettings,
): OrderShipping {
  return {
    orderValue: quote.orderValue,
    weight: { ...quote.weight },
    requiredBoxes: quote.requiredBoxes,
    unlockedFreeBoxes: quote.unlockedFreeBoxes,
    freeBoxes: quote.freeBoxes,
    paidBoxes: quote.paidBoxes,
    feePerPaidBox: quote.feePerPaidBox,
    regularFee: quote.regularFee,
    fee: quote.fee,
    freeByCode: quote.freeByCode,
    boxes: quote.boxes.map((box) => ({
      number: box.number,
      weight: box.weight,
      separate: box.separate,
      overweight: box.overweight,
      free: box.free,
      fee: box.fee,
    })),
    rules: {
      freeThresholdPerBox: rules.freeThresholdPerBox,
      maxBoxWeight: rules.maxBoxWeight,
      boxTareWeight: rules.boxTareWeight,
      feeTiers: rules.feeTiers.map(({ upTo, fee }) => ({ upTo, fee })),
      estimate: { ...rules.estimate },
      overweight: rules.overweight,
    },
  };
}
