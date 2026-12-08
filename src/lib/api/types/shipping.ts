// Section 34: box-based shipping. docs/reference/backend/box-based-shipping.md
// has the rule, the formulas and the limits;
// docs/reference/backend/box-based-shipping-admin-integration.md every call
// with a full answer. Amounts are whole cents with VAT included, weights
// whole grams. One pack weighs what its pack size says (since 2026-12-08):
// nothing is entered per product and no packaging is added. The panel never
// works out a delivery fee: the calculator of the API does.

import type { Cents } from "./common";

/** Whole grams. Never a float. */
export type Grams = number;

// --- The rules (5, 34) -----------------------------------------------------------

/** What one paid box costs, by the value of the goods. */
export interface BoxFeeTier {
  /**
   * The tier applies up to this value of the goods, the value itself
   * included. `null` on the last tier: every value above the others.
   */
  upTo: Cents | null;
  fee: Cents;
}

/** What happens to a pack heavier than a box may be. */
export type OverweightRule = "own_parcel" | "not_orderable";
export const OVERWEIGHT_RULES: readonly OverweightRule[] = [
  "own_parcel",
  "not_orderable",
];

/** For pack sizes sold by the piece: their pack size states no weight. */
export interface WeightEstimate {
  /**
   * Out of use since 2026-12-08: answered as `0`, never sent, never shown.
   * An order from before can have a value above 0 in its rules.
   */
  packagingPercent?: number;
  /** Grams of one pack that is sold by the piece, whatever the count. */
  defaultWeight: Grams;
}

/**
 * The rules of delivery by the box (`shipping` of `GET /settings`,
 * `PUT /settings/shipping`). Every time the goods reach the threshold
 * again, the delivery of one more box is free; every other box costs the
 * fee of its tier. While `enabled` is false the flat `deliveryFee` is
 * charged.
 */
export interface ShippingSettings {
  enabled: boolean;
  /** Cents of goods that make one box free; `null`: no box is free by value. */
  freeThresholdPerBox: Cents | null;
  /** Grams of goods one box may hold, counted from the pack sizes. */
  maxBoxWeight: Grams;
  /** Out of use since 2026-12-08: answered as `0`, never sent, never shown. */
  boxTareWeight?: Grams;
  /** In rising order; the last one has `upTo: null`. */
  feeTiers: BoxFeeTier[];
  /** Countries orders are delivered to. Only `DE` can be chosen today. */
  countries: string[];
  estimate: WeightEstimate;
  overweight: OverweightRule;
}

/** The limits of the API (integration guide, 3.2 and 3.5). */
export const SHIPPING_LIMITS = {
  /** Cents: a threshold, the end of a tier, a fee. */
  amountMax: 10_000_000,
  thresholdMin: 1,
  /** Grams: a box weighs at least this … */
  boxWeightMin: 100,
  /** … and a box or a pack at most this (a tonne). */
  weightMax: 1_000_000,
  tiersMin: 1,
  tiersMax: 10,
  /** The calculator: kinds of packs, and packs of one kind. */
  previewPacksMax: 100,
  previewQuantityMax: 10_000,
} as const;

// --- The calculator (34) -----------------------------------------------------------

/**
 * What a box may hold. `tareWeight` is always `0` and `capacity` equals
 * `maxWeight` since 2026-12-08: the box itself is not weighed.
 */
export interface BoxLimits {
  maxWeight: Grams;
  tareWeight?: Grams;
  capacity: Grams;
}

export interface ShippingPreviewPack {
  /** Grams of one pack. */
  weight: Grams;
  quantity: number;
  /** Every pack travels as a parcel of its own. */
  separate?: boolean;
}

/** An order made up to try the rules on. Nothing is saved. */
export interface ShippingPreviewInput {
  /** What is paid for the goods, VAT included. */
  orderValue: Cents;
  packs: ShippingPreviewPack[];
  /** As if a free-delivery code was applied. */
  freeByCode?: boolean;
  /** Rules to try instead of the saved ones. */
  rules?: ShippingSettings;
}

/** A box as the calculator answers it. */
export interface QuotedBox {
  number: number;
  /** The goods in it. */
  weight: Grams;
  /** Grams of goods that still fit; 0 for a parcel that travels alone. */
  remaining: Grams;
  /** How full it is, in whole percent of what a box may weigh. */
  utilization: number;
  separate: boolean;
  overweight: boolean;
  free: boolean;
  fee: Cents;
}

/** The delivery of an order under the box rules, exactly as a cart gets it. */
export interface ShippingQuote {
  orderValue: Cents;
  weight: {
    goods: Grams;
    /** Always `0` since 2026-12-08: packaging is not added. */
    packaging: Grams;
    /** Equals `goods`. */
    total: Grams;
    /** A pack sold by the piece is in it: the weight of the rules was counted. */
    estimated: boolean;
  };
  box: BoxLimits;
  /** The first 50 boxes; the counts cover all of them. */
  boxes: QuotedBox[];
  requiredBoxes: number;
  /** Boxes the value of the goods would make free. */
  unlockedFreeBoxes: number;
  freeBoxes: number;
  paidBoxes: number;
  freeThresholdPerBox: Cents | null;
  /** Cents of goods missing for one more free box; `null` without a threshold. */
  missingForNextFreeBox: Cents | null;
  /** Cents of goods missing until every box is free; 0 when it is. */
  missingForFreeDelivery: Cents | null;
  feePerPaidBox: Cents;
  /** What the delivery costs without a free-delivery code. */
  regularFee: Cents;
  fee: Cents;
  freeByCode: boolean;
  currentBox: Pick<
    QuotedBox,
    "number" | "weight" | "remaining" | "utilization"
  > | null;
}

export interface ShippingPreview {
  /** The rules the answer was worked out with. */
  rules: ShippingSettings;
  shipping: ShippingQuote;
}

// --- The boxes of an order (9, 34) -------------------------------------------------

export interface OrderBox {
  number: number;
  weight: Grams;
  separate: boolean;
  overweight: boolean;
  free: boolean;
  fee: Cents;
}

/**
 * The rules an order was placed with. They never follow today's settings:
 * an order from before 2026-12-08 can have a `boxTareWeight` and an
 * `estimate.packagingPercent` above 0.
 */
export interface OrderShippingRules {
  freeThresholdPerBox: Cents | null;
  maxBoxWeight: Grams;
  boxTareWeight?: Grams;
  feeTiers: BoxFeeTier[];
  estimate: WeightEstimate;
  overweight: OverweightRule;
}

/**
 * How the delivery fee of an order came about, as it was when the order
 * was placed: a record. It does not change when the rules or a weight
 * change, and the panel never recalculates it.
 */
export interface OrderShipping {
  /** The value of the goods the rules looked at. */
  orderValue: Cents;
  weight: {
    goods: Grams;
    /** Above 0 only on an order from before 2026-12-08. */
    packaging: Grams;
    total: Grams;
    /**
     * A pack sold by the piece is in the order. On an order from before
     * 2026-12-08: a pack size had no shipping weight on record.
     */
    estimated: boolean;
  };
  requiredBoxes: number;
  unlockedFreeBoxes: number;
  freeBoxes: number;
  paidBoxes: number;
  feePerPaidBox: Cents;
  /** What the delivery would have cost without a free-delivery code. */
  regularFee: Cents;
  fee: Cents;
  freeByCode: boolean;
  /** The first 50 boxes; `requiredBoxes` counts all of them. */
  boxes: OrderBox[];
  rules: OrderShippingRules;
}
