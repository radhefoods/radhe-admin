// Section 34: box-based shipping. doc/BOX_BASED_SHIPPING.md has the rule,
// the formulas and the limits; doc/BOX_BASED_SHIPPING_ADMIN_INTEGRATION.md
// every call with a full answer. Amounts are whole cents with VAT included,
// weights whole grams. The panel never works out a delivery fee: the
// calculator of the API does.

import type { Cents, Id, PageQuery, PageResult, Translated } from "./common";
import type { PackUnit, ProductStatus } from "./catalog";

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

/** For pack sizes without a shipping weight on record. */
export interface WeightEstimate {
  /** Percent added to the stated pack size, up to two decimals. */
  packagingPercent: number;
  /** Grams of one pack that is sold by the piece. */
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
  /** What one box may weigh, its packaging included. */
  maxBoxWeight: Grams;
  /** The empty box with its filling; a box holds `maxBoxWeight - boxTareWeight` of goods. */
  boxTareWeight: Grams;
  /** In rising order; the last one has `upTo: null`. */
  feeTiers: BoxFeeTier[];
  /** Countries orders are delivered to. Only `DE` can be chosen today. */
  countries: string[];
  estimate: WeightEstimate;
  overweight: OverweightRule;
}

/** The limits of the API (integration guide, 3.2, 3.5 and 4.3). */
export const SHIPPING_LIMITS = {
  /** Cents: a threshold, the end of a tier, a fee. */
  amountMax: 10_000_000,
  thresholdMin: 1,
  /** Grams: a box weighs at least this … */
  boxWeightMin: 100,
  /** … and a box, an empty box or a pack at most this (a tonne). */
  weightMax: 1_000_000,
  tiersMin: 1,
  tiersMax: 10,
  packagingPercentMax: 100,
  /** The calculator: kinds of packs, and packs of one kind. */
  previewPacksMax: 100,
  previewQuantityMax: 10_000,
  /** Pack sizes one `PUT /shipping/weights` takes. */
  weightsPerSave: 500,
  searchMin: 2,
  searchMax: 80,
} as const;

// --- The weights of the catalogue (34) ---------------------------------------------

export const WEIGHT_STATES = [
  "all",
  "missing",
  "recorded",
  "overweight",
  "separate",
] as const;
/** `missing`: no weight on record, the weight is estimated. */
export type WeightState = (typeof WEIGHT_STATES)[number];

export const WEIGHT_SORTS = [
  "name",
  "sku",
  "weight_desc",
  "weight_asc",
] as const;
/** `name` (the default): by product name, then pack size. */
export type WeightSort = (typeof WEIGHT_SORTS)[number];

/** One pack size with what it weighs for the delivery. */
export interface ShippingWeightRow {
  productId: Id;
  variantId: Id;
  sku: string;
  name: Translated;
  brand: string | null;
  /** Of the product. */
  status: ProductStatus;
  /** Whether the shop offers this pack size. */
  isEnabled: boolean;
  packSize: { value: number; unit: PackUnit };
  /** The weight on record, or `null`. */
  shippingWeight: Grams | null;
  /** What the pack size suggests under the current rules. */
  estimatedWeight: Grams;
  /** The weight the delivery is calculated with: the recorded one, else the estimate. */
  weight: Grams;
  source: "recorded" | "estimated";
  shipsSeparately: boolean;
  /** One pack is heavier than a box may be. */
  overweight: boolean;
}

/** Counts of the pack sizes under `status`, `q` and `brand`; `state` does not change them. */
export interface ShippingWeightSummary {
  total: number;
  recorded: number;
  estimated: number;
  overweight: number;
  separate: number;
}

/** What a box may weigh, what it weighs empty, and what it holds. */
export interface BoxLimits {
  maxWeight: Grams;
  tareWeight: Grams;
  capacity: Grams;
}

export interface ShippingWeightList extends PageResult<ShippingWeightRow> {
  summary: ShippingWeightSummary;
  /** The rules the figures were worked out with. */
  box: BoxLimits;
  estimate: WeightEstimate;
}

export interface ShippingWeightQuery extends PageQuery {
  state?: WeightState;
  status?: ProductStatus;
  /** Search words or the beginning of an article number, 2 to 80 characters. */
  q?: string;
  /** Any of these brands. */
  brand?: readonly string[];
  sort?: WeightSort;
}

/** One entry of `PUT /shipping/weights`: it needs one of the two fields. */
export interface ShippingWeightInput {
  variantId: Id;
  /** Whole grams from 1 to 1,000,000; `null` removes the weight. */
  shippingWeight?: Grams | null;
  shipsSeparately?: boolean;
}

// --- The calculator (34) -----------------------------------------------------------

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
  /** The goods and the box itself. */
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
    /** The boxes themselves. */
    packaging: Grams;
    total: Grams;
    /** A pack size without a weight on record was estimated. */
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

/** The rules an order was placed with. They never follow today's settings. */
export interface OrderShippingRules {
  freeThresholdPerBox: Cents | null;
  maxBoxWeight: Grams;
  boxTareWeight: Grams;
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
    packaging: Grams;
    total: Grams;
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
