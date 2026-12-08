import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import type { ShippingSettings } from "@/lib/api/types";
import {
  EXAMPLE_ORDERS,
  TRIAL_DEFAULT,
  exampleInput,
  readRules,
  readTrial,
  shippingAliases,
  shippingDefaults,
  shippingSchema,
  textFieldProblems,
  thresholdText,
  tierTexts,
  type ShippingFormValues,
} from "./rules";

// The rules of delivery by the box as the form holds them (34): euros and
// kilograms in, whole cents and whole grams out. The weight of an empty
// box and the packaging allowance are out of use since 2026-12-08: the API
// answers both as 0, and the form neither shows nor sends them.

/** The rules as the API answers them, the two fields out of use included. */
const SAVED: ShippingSettings = {
  enabled: false,
  freeThresholdPerBox: 3900,
  maxBoxWeight: 25000,
  boxTareWeight: 0,
  feeTiers: [
    { upTo: 2000, fee: 699 },
    { upTo: null, fee: 499 },
  ],
  countries: ["DE"],
  estimate: { packagingPercent: 0, defaultWeight: 500 },
  overweight: "own_parcel",
};

/** The same rules as the form sends them. */
const SENT: ShippingSettings = {
  enabled: false,
  freeThresholdPerBox: 3900,
  maxBoxWeight: 25000,
  feeTiers: [
    { upTo: 2000, fee: 699 },
    { upTo: null, fee: 499 },
  ],
  countries: ["DE"],
  estimate: { defaultWeight: 500 },
  overweight: "own_parcel",
};

const values = (
  over: Partial<ShippingFormValues> = {},
): ShippingFormValues => ({
  ...shippingDefaults(SAVED),
  ...over,
});

const problems = (over: Partial<ShippingFormValues>) =>
  readRules(values(over), ["DE"]).problems.map(
    (problem) => `${problem.path.join(".")}: ${problem.message}`,
  );

describe("the form of the rules", () => {
  it("starts with what the API has, in euros and kilograms", () => {
    expect(shippingDefaults(SAVED)).toEqual({
      enabled: false,
      noFreeDelivery: false,
      freeThreshold: "39.00",
      maxBoxWeight: "25",
      tiers: [{ upTo: "20.00", fee: "6.99" }],
      aboveFee: "4.99",
      defaultWeight: "0.5",
      overweight: "own_parcel",
    });
  });

  it("has no field for what is out of use, whatever an old answer carries", () => {
    const defaults = shippingDefaults({
      ...SAVED,
      boxTareWeight: 450,
      estimate: { packagingPercent: 5, defaultWeight: 500 },
    });
    expect(defaults).toEqual(shippingDefaults(SAVED));
    expect(Object.keys(defaults)).not.toContain("boxTareWeight");
    expect(Object.keys(defaults)).not.toContain("packagingPercent");
    // An API that answers neither field is read the same way.
    expect(shippingDefaults(SENT)).toEqual(defaults);
  });

  it("sorts the tiers, whatever order they came in, and keeps the open one apart", () => {
    const defaults = shippingDefaults({
      ...SAVED,
      freeThresholdPerBox: null,
      feeTiers: [
        { upTo: null, fee: 399 },
        { upTo: 5000, fee: 599 },
        { upTo: 2000, fee: 799 },
      ],
    });
    expect(defaults.tiers).toEqual([
      { upTo: "20.00", fee: "7.99" },
      { upTo: "50.00", fee: "5.99" },
    ]);
    expect(defaults.aboveFee).toBe("3.99");
    expect(defaults.noFreeDelivery).toBe(true);
    expect(defaults.freeThreshold).toBe("");
  });

  it("reads back the document the API takes: whole cents, whole grams", () => {
    const read = readRules(values(), SAVED.countries);
    expect(read).toEqual({ rules: SENT, problems: [] });
    // Neither field out of use is sent, not even as `undefined`.
    expect(Object.keys(read.rules ?? {})).not.toContain("boxTareWeight");
    expect(read.rules?.estimate).toEqual({ defaultWeight: 500 });
    expect(JSON.stringify(read.rules)).not.toMatch(
      /boxTareWeight|packagingPercent/,
    );
    expect(
      readRules(
        values({
          enabled: true,
          freeThreshold: "49,50",
          maxBoxWeight: "31,5",
          tiers: [
            { upTo: "50", fee: "5.49" },
            { upTo: "20", fee: "6,99" },
          ],
          aboveFee: "0",
          defaultWeight: "0,75",
          overweight: "not_orderable",
        }),
        ["DE"],
      ).rules,
    ).toEqual({
      enabled: true,
      freeThresholdPerBox: 4950,
      maxBoxWeight: 31500,
      // In the order of the form, the open tier last: the API sorts them.
      feeTiers: [
        { upTo: 5000, fee: 549 },
        { upTo: 2000, fee: 699 },
        { upTo: null, fee: 0 },
      ],
      countries: ["DE"],
      estimate: { defaultWeight: 750 },
      overweight: "not_orderable",
    });
  });

  it("sends no threshold when no box is free by value", () => {
    const { rules } = readRules(
      values({ noFreeDelivery: true, freeThreshold: "" }),
      ["DE"],
    );
    expect(rules?.freeThresholdPerBox).toBeNull();
  });

  it("is one tier for every order when the list is the last row alone", () => {
    expect(readRules(values({ tiers: [] }), ["DE"]).rules?.feeTiers).toEqual([
      { upTo: null, fee: 499 },
    ]);
  });

  it("says what is wrong at the field that has to change", () => {
    expect(problems({ freeThreshold: "" })).toEqual([
      "freeThreshold: Enter the value of goods that makes one box free, or choose “No free delivery by order value”.",
    ]);
    expect(problems({ freeThreshold: "0" })).toEqual([
      "freeThreshold: At least €0.01.",
    ]);
    expect(problems({ maxBoxWeight: "0.05" })).toEqual([
      "maxBoxWeight: At least 0.1 kg.",
    ]);
    expect(problems({ maxBoxWeight: "1000.001" })).toEqual([
      "maxBoxWeight: At most 1,000 kg.",
    ]);
    expect(problems({ aboveFee: "" })).toEqual([
      "aboveFee: Enter the fee, or 0 for free.",
    ]);
    expect(problems({ defaultWeight: "0" })).toEqual([
      "defaultWeight: At least 0.001 kg.",
    ]);
    expect(problems({ maxBoxWeight: "heavy" })).toEqual([
      "maxBoxWeight: This is not a weight: kilograms with at most three decimals. Example: 5.1",
    ]);
  });

  it("refuses two tiers that end at the same value, at the second of them", () => {
    expect(
      problems({
        tiers: [
          { upTo: "20", fee: "6.99" },
          { upTo: "20.00", fee: "5.99" },
        ],
      }),
    ).toEqual([
      "tiers.1.upTo: Tier 1 already ends at €20.00. No two tiers end at the same value.",
    ]);
  });

  it("holds ten tiers at most, the last one included", () => {
    const tiers = Array.from({ length: 10 }, (_, index) => ({
      upTo: String(index + 1),
      fee: "1",
    }));
    expect(problems({ tiers })).toEqual([
      "tiers: At most 10 tiers, the last one included.",
    ]);
    expect(problems({ tiers: tiers.slice(0, 9) })).toEqual([]);
  });

  it("is the schema of the form: the same problems, at the same fields", () => {
    const result = shippingSchema.safeParse(
      values({ defaultWeight: "", tiers: [{ upTo: "", fee: "x" }] }),
    );
    expect(result.success).toBe(false);
    expect(
      result.success
        ? []
        : result.error.issues.map((issue) => issue.path.join(".")),
    ).toEqual(["tiers.0.upTo", "tiers.0.fee", "defaultWeight"]);
    expect(shippingSchema.safeParse(values()).success).toBe(true);
  });
});

describe("what the API refuses", () => {
  it("maps the fields of the API to the rows of the form", () => {
    expect(shippingAliases(2)).toEqual({
      freeThresholdPerBox: "freeThreshold",
      feeTiers: "tiers",
      "estimate.defaultWeight": "defaultWeight",
      "feeTiers.0.upTo": "tiers.0.upTo",
      "feeTiers.0.fee": "tiers.0.fee",
      "feeTiers.1.upTo": "tiers.1.upTo",
      "feeTiers.1.fee": "tiers.1.fee",
      // The entry after the rows is the tier without an upper limit.
      "feeTiers.2.fee": "aboveFee",
      "feeTiers.2.upTo": "aboveFee",
    });
  });

  it("reads the problems the API gives as texts, field first", () => {
    const refused = (details: unknown) =>
      new ApiError({
        status: 400,
        code: "VALIDATION_FAILED",
        message: "The request contains invalid data.",
        details,
      });
    expect(
      textFieldProblems(
        refused([
          "feeTiers: No two tiers may end at the same value.",
          "feeTiers: Exactly one tier must have no upper limit.",
          "maxBoxWeight: Too heavy.",
        ]),
      ),
    ).toEqual({
      feeTiers: [
        "No two tiers may end at the same value.",
        "Exactly one tier must have no upper limit.",
      ],
      maxBoxWeight: ["Too heavy."],
    });
    // The other form of `details`, and other errors, are not its matter.
    expect(
      textFieldProblems(refused([{ field: "maxBoxWeight", problems: ["x"] }])),
    ).toEqual({});
    expect(textFieldProblems(refused("feeTiers: no"))).toEqual({});
    expect(textFieldProblems(new Error("feeTiers: no"))).toEqual({});
  });
});

describe("the rules in words", () => {
  it("explains the threshold with its multiples", () => {
    expect(thresholdText(3900)).toBe(
      "Every €39.00 of goods make the delivery of one more box free: €39.00 one box, €78.00 two, €117.00 three.",
    );
    expect(thresholdText(null)).toBe(
      "No box is free by the value of the goods: every box costs the fee of its tier.",
    );
  });

  it("says each tier in a sentence, lowest first", () => {
    expect(tierTexts(SAVED.feeTiers)).toEqual([
      "Goods up to €20.00: €6.99 per paid box.",
      "Goods above €20.00: €4.99 per paid box.",
    ]);
    expect(
      tierTexts([
        { upTo: null, fee: 0 },
        { upTo: 5000, fee: 499 },
        { upTo: 2000, fee: 699 },
      ]),
    ).toEqual([
      "Goods up to €20.00: €6.99 per paid box.",
      "Goods above €20.00 up to €50.00: €4.99 per paid box.",
      "Goods above €50.00: free.",
    ]);
    expect(tierTexts([{ upTo: null, fee: 499 }])).toEqual([
      "Every paid box costs €4.99, whatever the goods are worth.",
    ]);
  });
});

describe("the order of the calculator", () => {
  it("starts with 59 euros in 40 packs of a kilogram", () => {
    expect(readTrial(TRIAL_DEFAULT).input).toEqual({
      orderValue: 5900,
      packs: [{ weight: 1000, quantity: 40 }],
    });
  });

  it("sends a parcel of its own and a free-delivery code only when they are chosen", () => {
    expect(
      readTrial({
        orderValue: "78",
        packs: [
          { quantity: "2", weight: "20,4", separate: true },
          { quantity: "5", weight: "0.5", separate: false },
        ],
        freeByCode: true,
      }).input,
    ).toEqual({
      orderValue: 7800,
      packs: [
        { weight: 20400, quantity: 2, separate: true },
        { weight: 500, quantity: 5 },
      ],
      freeByCode: true,
    });
  });

  it("asks nothing while the order is not complete, and says why", () => {
    const { input, problems: found } = readTrial({
      orderValue: "",
      packs: [
        { quantity: "0", weight: "", separate: false },
        { quantity: "1.5", weight: "abc", separate: false },
      ],
      freeByCode: false,
    });
    expect(input).toBeNull();
    expect(found).toEqual({
      orderValue: "Enter the value of the goods.",
      packs: [
        {
          quantity: "Between 1 and 10,000.",
          weight: "Enter the weight of one pack.",
        },
        {
          quantity: "A whole number.",
          weight:
            "This is not a weight: kilograms with at most three decimals. Example: 5.1",
        },
      ],
    });
  });

  it("has the owner's ten examples as packs of a kilogram", () => {
    expect(EXAMPLE_ORDERS).toHaveLength(11);
    expect(exampleInput(EXAMPLE_ORDERS[5]!)).toEqual({
      orderValue: 5900,
      packs: [{ weight: 1000, quantity: 40 }],
    });
    for (const example of EXAMPLE_ORDERS.slice(0, 10)) {
      expect(exampleInput(example).packs).toEqual([
        { weight: 1000, quantity: example.kilograms },
      ]);
    }
  });

  it("ends with the owner's example of mixed pack sizes: 20 kg in one box", () => {
    // 4 × 500 g, 3 × 5 kg and 3 × 1 kg: every pack with its pack size.
    expect(EXAMPLE_ORDERS[10]).toMatchObject({ goods: 4500, kilograms: 20 });
    expect(exampleInput(EXAMPLE_ORDERS[10]!)).toEqual({
      orderValue: 4500,
      packs: [
        { weight: 500, quantity: 4 },
        { weight: 5000, quantity: 3 },
        { weight: 1000, quantity: 3 },
      ],
    });
  });
});
