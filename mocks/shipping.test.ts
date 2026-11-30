import { describe, expect, it } from "vitest";
import type { ShippingSettings } from "../src/lib/api/types/index.ts";
import { HttpError } from "./http.ts";
import {
  DEFAULT_SHIPPING,
  estimatedWeightOf,
  feeTiersProblem,
  orderShippingOf,
  packBoxes,
  packWeightOf,
  shippingOf,
  shippingSettingsFrom,
} from "./shipping.ts";

// The mock answers what the API's calculator answers (34): these are the
// figures of doc/BOX_BASED_SHIPPING.md, which the API tests itself against.

const RULES: ShippingSettings = { ...DEFAULT_SHIPPING, enabled: true };

/** So many packs of one kilogram. */
const packs = (kilograms: number) => [
  { quantity: kilograms, unitWeight: 1000 },
];
const quote = (euros: number, kilograms: number, rules = RULES) =>
  shippingOf({ lines: packs(kilograms), orderValue: euros * 100 }, rules);

describe("the owner's table of examples", () => {
  it.each([
    [20, 10, 1, 0, 1, 699],
    [30, 20, 1, 0, 1, 499],
    [39, 20, 1, 1, 0, 0],
    [39, 30, 2, 1, 1, 499],
    [58, 30, 2, 1, 1, 499],
    [59, 40, 2, 1, 1, 499],
    [62, 45, 2, 1, 1, 499],
    [78, 45, 2, 2, 0, 0],
    [100, 60, 3, 2, 1, 499],
    [117, 60, 3, 3, 0, 0],
  ])(
    "%s euros of goods weighing %s kg: %s box(es), %s free, %s paid, %s cents",
    (euros, kilograms, required, free, paid, fee) => {
      expect(quote(euros, kilograms)).toMatchObject({
        requiredBoxes: required,
        freeBoxes: free,
        paidBoxes: paid,
        fee,
      });
    },
  );

  it("includes the upper value of a tier: 20.00 pays the first fee, 20.01 the next", () => {
    expect(quote(20, 10).feePerPaidBox).toBe(699);
    expect(quote(20.01, 10).feePerPaidBox).toBe(499);
  });

  it("says what is missing for the next free box and for a free delivery", () => {
    expect(quote(59, 40)).toMatchObject({
      unlockedFreeBoxes: 1,
      missingForNextFreeBox: 1900,
      missingForFreeDelivery: 1900,
      weight: { goods: 40000, packaging: 0, total: 40000, estimated: false },
      currentBox: { number: 2, weight: 15000, remaining: 10000 },
    });
    expect(quote(59, 40).boxes).toEqual([
      {
        number: 1,
        weight: 25000,
        remaining: 0,
        utilization: 100,
        separate: false,
        overweight: false,
        free: true,
        fee: 0,
      },
      {
        number: 2,
        weight: 15000,
        remaining: 10000,
        utilization: 60,
        separate: false,
        overweight: false,
        free: false,
        fee: 499,
      },
    ]);
  });
});

describe("the boxes of an order", () => {
  it("never divides a pack: three packs of 13 kg need three boxes of 25 kg", () => {
    expect(packBoxes([{ quantity: 3, unitWeight: 13000 }], RULES)).toHaveLength(
      3,
    );
  });

  it("fills the gaps of heavy packs with light ones", () => {
    const boxes = packBoxes(
      [
        { quantity: 2, unitWeight: 20000 },
        { quantity: 10, unitWeight: 1000 },
      ],
      RULES,
    );
    expect(boxes.map((box) => box.contents)).toEqual([25000, 25000]);
  });

  it("takes the empty box off what a box holds, and adds it to what it weighs", () => {
    const result = shippingOf(
      { lines: packs(25), orderValue: 1000 },
      { ...RULES, boxTareWeight: 500 },
    );
    expect(result.box).toEqual({
      maxWeight: 25000,
      tareWeight: 500,
      capacity: 24500,
    });
    expect(result.requiredBoxes).toBe(2);
    expect(result.boxes.map((box) => box.weight)).toEqual([24500, 1500]);
    expect(result.weight).toMatchObject({ goods: 25000, packaging: 1000 });
  });

  it("sends a marked pack and a pack too heavy for a box as parcels of their own", () => {
    const result = shippingOf(
      {
        lines: [
          { quantity: 2, unitWeight: 3000, separate: true },
          { quantity: 1, unitWeight: 30000 },
          { quantity: 4, unitWeight: 1000 },
        ],
        orderValue: 500,
      },
      RULES,
    );
    // The shared box first, then the parcels, the heaviest first.
    expect(
      result.boxes.map((box) => [box.weight, box.separate, box.overweight]),
    ).toEqual([
      [4000, false, false],
      [30000, true, true],
      [3000, true, false],
      [3000, true, false],
    ]);
    expect(result.requiredBoxes).toBe(4);
  });

  it("makes every box free with a free-delivery code, and says what it saved", () => {
    const result = shippingOf(
      { lines: packs(40), orderValue: 1000, freeByCode: true },
      RULES,
    );
    expect(result).toMatchObject({
      requiredBoxes: 2,
      freeBoxes: 2,
      paidBoxes: 0,
      fee: 0,
      regularFee: 1398,
      freeByCode: true,
      missingForFreeDelivery: 0,
    });
  });

  it("frees no box by value without a threshold", () => {
    expect(
      quote(500, 30, { ...RULES, freeThresholdPerBox: null }),
    ).toMatchObject({
      freeBoxes: 0,
      paidBoxes: 2,
      fee: 998,
      missingForNextFreeBox: null,
      missingForFreeDelivery: null,
    });
  });

  it("lists the first fifty boxes and counts all of them", () => {
    const result = shippingOf(
      { lines: [{ quantity: 80, unitWeight: 25000 }], orderValue: 0 },
      RULES,
    );
    expect(result.requiredBoxes).toBe(80);
    expect(result.boxes).toHaveLength(50);
    expect(result.fee).toBe(80 * 699);
  });
});

describe("the weight of a pack", () => {
  const estimate = DEFAULT_SHIPPING.estimate;

  it("estimates a pack size without a weight on the heavy side", () => {
    expect(estimatedWeightOf({ value: 1, unit: "kg" }, estimate)).toBe(1050);
    expect(estimatedWeightOf({ value: 5, unit: "kg" }, estimate)).toBe(5250);
    expect(estimatedWeightOf({ value: 250, unit: "ml" }, estimate)).toBe(263);
    expect(estimatedWeightOf({ value: 20, unit: "pcs" }, estimate)).toBe(500);
  });

  it("believes a weight on record, and only one that can be a weight", () => {
    const pack = { packSize: { value: 5, unit: "kg" as const } };
    expect(packWeightOf({ ...pack, shippingWeight: 5100 }, estimate)).toEqual({
      weight: 5100,
      estimated: false,
    });
    for (const shippingWeight of [null, undefined, 0, -5, 2_000_000]) {
      expect(packWeightOf({ ...pack, shippingWeight }, estimate)).toEqual({
        weight: 5250,
        estimated: true,
      });
    }
  });
});

describe("the rules as a whole", () => {
  const input = {
    enabled: true,
    freeThresholdPerBox: 3900,
    maxBoxWeight: 25000,
    feeTiers: [
      { upTo: null, fee: 499 },
      { upTo: 2000, fee: 699 },
    ],
  };

  it("completes what was left out with the current values and sorts the tiers", () => {
    expect(
      shippingSettingsFrom(input, { ...DEFAULT_SHIPPING, boxTareWeight: 400 }),
    ).toEqual({
      ...DEFAULT_SHIPPING,
      enabled: true,
      boxTareWeight: 400,
    });
  });

  it("names why tiers cannot be used", () => {
    expect(feeTiersProblem([{ upTo: 2000, fee: 699 }])).toMatch(
      /Exactly one tier must have no upper limit/,
    );
    expect(
      feeTiersProblem([
        { upTo: 2000, fee: 699 },
        { upTo: 2000, fee: 599 },
        { upTo: null, fee: 499 },
      ]),
    ).toBe("No two tiers may end at the same value.");
    expect(feeTiersProblem(input.feeTiers)).toBeNull();
  });

  it("refuses them with the field in a text, as the API does", () => {
    const refusal = (run: () => unknown) => {
      try {
        run();
      } catch (error) {
        if (error instanceof HttpError) return error;
      }
      throw new Error("Nothing was refused.");
    };
    const tiers = refusal(() =>
      shippingSettingsFrom(
        { ...input, feeTiers: [{ upTo: 2000, fee: 699 }] },
        DEFAULT_SHIPPING,
      ),
    );
    expect(tiers.code).toBe("VALIDATION_FAILED");
    expect(tiers.details).toEqual([
      "feeTiers: Exactly one tier must have no upper limit (upTo: null): the fee for every value above the others.",
    ]);
    const box = refusal(() =>
      shippingSettingsFrom(
        { ...input, boxTareWeight: 25000 },
        DEFAULT_SHIPPING,
      ),
    );
    expect(box.details).toEqual([
      "boxTareWeight: The empty box must weigh less than a box may weigh.",
    ]);
  });
});

describe("what an order keeps", () => {
  it("records the boxes, the fee and the rules it was placed with", () => {
    const record = orderShippingOf(quote(64, 41), RULES);
    expect(record).toMatchObject({
      orderValue: 6400,
      requiredBoxes: 2,
      freeBoxes: 1,
      paidBoxes: 1,
      feePerPaidBox: 499,
      fee: 499,
      regularFee: 499,
      freeByCode: false,
      rules: {
        freeThresholdPerBox: 3900,
        maxBoxWeight: 25000,
        boxTareWeight: 0,
        overweight: "own_parcel",
      },
    });
    // A box of the record has no "remaining" and no "utilization".
    expect(record.boxes[0]).toEqual({
      number: 1,
      weight: 25000,
      separate: false,
      overweight: false,
      free: true,
      fee: 0,
    });
  });
});
