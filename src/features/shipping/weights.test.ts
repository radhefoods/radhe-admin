import { describe, expect, it } from "vitest";
import type { ShippingWeightRow } from "@/lib/api/types";
import {
  boxSplit,
  boxSummary,
  estimatedText,
  orderRulesText,
  overweightText,
} from "./words";
import {
  entryOf,
  readEdits,
  rowLabel,
  rulesText,
  stateCount,
  weightProblem,
  withEdit,
  withoutRows,
  type WeightEdits,
} from "./weights";

// The list of shipping weights (34): what was changed in it and is not
// saved yet, and how a delivery by the box is put into words.

const row = (over: Partial<ShippingWeightRow> = {}): ShippingWeightRow => ({
  productId: "66f100000000000000000001",
  variantId: "66f200000000000000000001",
  sku: "RF-00042",
  name: { en: "Basmati Rice", de: "Basmati-Reis" },
  brand: "TRS",
  status: "active",
  isEnabled: true,
  packSize: { value: 5, unit: "kg" },
  shippingWeight: 5100,
  estimatedWeight: 5250,
  weight: 5100,
  source: "recorded",
  shipsSeparately: false,
  overweight: false,
  ...over,
});

const MISSING = row({
  variantId: "66f200000000000000000002",
  sku: "RF-00077",
  name: { en: "Moong Dal" },
  packSize: { value: 1, unit: "kg" },
  shippingWeight: null,
  estimatedWeight: 1050,
  weight: 1050,
  source: "estimated",
});

describe("a typed weight", () => {
  it("is kilograms with up to three decimals, from a gram to a tonne", () => {
    for (const text of ["5.1", "5,1", "0.001", "1000", " 20.4 "]) {
      expect(weightProblem(text)).toBeNull();
    }
    expect(weightProblem("abc")).toBe(
      "Kilograms with at most three decimals. Example: 5.1",
    );
    expect(weightProblem("1.2345")).toBe(
      "Kilograms with at most three decimals. Example: 5.1",
    );
    expect(weightProblem("0")).toBe(
      "At least 0.001 kg. Leave the field empty for no weight.",
    );
    expect(weightProblem("1000.001")).toBe("At most 1,000 kg.");
  });

  it("may be empty: that removes the weight", () => {
    expect(weightProblem("")).toBeNull();
    expect(weightProblem("  ")).toBeNull();
  });
});

describe("the changes of the list", () => {
  it("sends only what differs from the row, in whole grams", () => {
    let edits: WeightEdits = {};
    edits = withEdit(edits, MISSING, { weight: "1,06" });
    edits = withEdit(edits, row(), { separate: true });
    expect(readEdits(edits)).toEqual({
      items: [
        { variantId: MISSING.variantId, shippingWeight: 1060 },
        { variantId: row().variantId, shipsSeparately: true },
      ],
      invalid: [],
    });
  });

  it("sends an emptied weight as null, and both fields when both changed", () => {
    const edits = withEdit(withEdit({}, row(), { weight: "" }), row(), {
      separate: true,
    });
    expect(readEdits(edits).items).toEqual([
      {
        variantId: row().variantId,
        shippingWeight: null,
        shipsSeparately: true,
      },
    ]);
  });

  it("does not count the same weight typed another way", () => {
    const edits = withEdit({}, row(), { weight: "5.10" });
    // The field keeps what was typed, so the cursor does not jump …
    expect(edits[row().variantId]?.weight).toBe("5.10");
    // … but there is nothing to save.
    expect(entryOf(row().variantId, edits[row().variantId]!)).toBeNull();
    expect(readEdits(edits)).toEqual({ items: [], invalid: [] });
  });

  it("forgets a row that is brought back to what is saved", () => {
    let edits = withEdit({}, row(), { weight: "6" });
    edits = withEdit(edits, row(), { separate: true });
    edits = withEdit(edits, row(), { weight: "5.1" });
    expect(edits[row().variantId]).toMatchObject({ separate: true });
    expect(edits[row().variantId]?.weight).toBeUndefined();
    edits = withEdit(edits, row(), { separate: false });
    expect(edits).toEqual({});
  });

  it("names the rows whose weight cannot be saved, and sends none of them", () => {
    let edits = withEdit({}, MISSING, { weight: "0" });
    edits = withEdit(edits, row(), { weight: "5.2" });
    expect(readEdits(edits)).toEqual({
      items: [{ variantId: row().variantId, shippingWeight: 5200 }],
      invalid: [MISSING.variantId],
    });
  });

  it("keeps the row as it was saved, whatever the list shows later", () => {
    const edits = withEdit({}, MISSING, { weight: "1.06" });
    // The list was read again and the row has a weight now: the change is
    // still measured against what the admin saw.
    const later = withEdit(
      edits,
      { ...MISSING, shippingWeight: 1060 },
      {
        weight: "1.07",
      },
    );
    expect(later[MISSING.variantId]?.saved).toEqual({
      shippingWeight: null,
      shipsSeparately: false,
    });
  });

  it("drops the pack sizes that no longer exist", () => {
    let edits = withEdit({}, MISSING, { weight: "1.06" });
    edits = withEdit(edits, row(), { weight: "5.2" });
    expect(Object.keys(withoutRows(edits, [MISSING.variantId]))).toEqual([
      row().variantId,
    ]);
  });
});

describe("the list in words", () => {
  it("names a row by its product and pack", () => {
    expect(rowLabel(row())).toBe("Basmati Rice 5 kg");
    expect(rowLabel(MISSING)).toBe("Moong Dal 1 kg");
  });

  it("reads the count of a state from the summary", () => {
    const summary = {
      total: 5,
      recorded: 3,
      estimated: 2,
      overweight: 1,
      separate: 0,
    };
    expect(
      (["all", "missing", "recorded", "overweight", "separate"] as const).map(
        (state) => stateCount(summary, state),
      ),
    ).toEqual([5, 2, 3, 1, 0]);
  });

  it("says the rules the figures were worked out with", () => {
    const estimate = { packagingPercent: 5, defaultWeight: 500 };
    expect(
      rulesText({
        box: { maxWeight: 25000, tareWeight: 0, capacity: 25000 },
        estimate,
      }),
    ).toBe(
      "A box may weigh 25 kg. A pack size without a weight counts with its pack size plus 5 %, or with 0.5 kg when it is sold by the piece.",
    );
    expect(
      rulesText({
        box: { maxWeight: 25000, tareWeight: 500, capacity: 24500 },
        estimate,
      }),
    ).toMatch(/^A box may weigh 25 kg and holds 24.5 kg of goods\./);
  });

  it("counts the pack sizes without a weight and the heavy ones", () => {
    expect(estimatedText(1)).toBe(
      "1 pack size has no shipping weight; its weight is estimated from the pack size.",
    );
    expect(estimatedText(1204)).toBe(
      "1,204 pack sizes have no shipping weight; their weight is estimated from the pack size.",
    );
    expect(overweightText(1)).toBe("1 pack size is heavier than a box.");
    expect(overweightText(3)).toBe("3 pack sizes are heavier than a box.");
  });
});

describe("a delivery by the box in words", () => {
  const figures = {
    requiredBoxes: 2,
    freeBoxes: 1,
    paidBoxes: 1,
    feePerPaidBox: 499,
    fee: 499,
    regularFee: 499,
    freeByCode: false,
    weight: { total: 41050, estimated: true },
  };

  it("sums an order up in one line", () => {
    expect(boxSummary(figures)).toBe(
      "2 boxes · 41.05 kg · 1 free, 1 paid at €4.99",
    );
    expect(
      boxSummary({ ...figures, requiredBoxes: 1, freeBoxes: 0, fee: 699 }),
    ).toBe("1 box · 41.05 kg · 1 paid at €4.99");
    expect(
      boxSummary({ ...figures, requiredBoxes: 0, freeBoxes: 0, paidBoxes: 0 }),
    ).toBe("No box: nothing to deliver");
  });

  it("says which boxes are free, and when a code made them so", () => {
    expect(boxSplit({ ...figures, freeBoxes: 2, paidBoxes: 0 })).toBe("2 free");
    expect(
      boxSplit({ ...figures, freeBoxes: 2, paidBoxes: 0, freeByCode: true }),
    ).toBe("2 free by code");
    expect(boxSplit({ ...figures, freeBoxes: 0, paidBoxes: 3 })).toBe(
      "3 paid at €4.99",
    );
  });

  it("states the rules an order was placed with", () => {
    expect(
      orderRulesText({
        freeThresholdPerBox: 3900,
        maxBoxWeight: 25000,
        boxTareWeight: 0,
        feeTiers: [
          { upTo: 2000, fee: 699 },
          { upTo: null, fee: 499 },
        ],
        estimate: { packagingPercent: 5, defaultWeight: 500 },
        overweight: "own_parcel",
      }),
    ).toBe(
      "One box free per €39.00 of goods; a box up to 25 kg. Goods up to €20.00: €6.99 per paid box. Goods above €20.00: €4.99 per paid box.",
    );
    expect(
      orderRulesText({
        freeThresholdPerBox: null,
        maxBoxWeight: 30000,
        boxTareWeight: 500,
        feeTiers: [{ upTo: null, fee: 599 }],
        estimate: { packagingPercent: 5, defaultWeight: 500 },
        overweight: "not_orderable",
      }),
    ).toBe(
      "No box free by the value of the goods; a box up to 30 kg, 0.5 kg of it the box itself. Every paid box costs €5.99, whatever the goods are worth.",
    );
  });
});
