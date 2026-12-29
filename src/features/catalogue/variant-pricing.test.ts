import { describe, expect, it } from "vitest";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type { ProductVariant } from "@/lib/api/types";
import {
  emptyVariantRow,
  priceCalculationInput,
  productErrorField,
  productSchema,
  productDefaults,
  toVariantInput,
  toVariantPatch,
  variantRow,
} from "./product-schema";

// The buying price and the price mode of a pack size (documentation, 31):
// what the form sends, and what it leaves to the API.

function variant(overrides: Partial<ProductVariant> = {}): ProductVariant {
  return {
    id: "66f200000000000000000042",
    sku: "RF-00042",
    gtin: null,
    packSize: { value: 100, unit: "g", label: "100 g" },
    slug: { en: "black-pepper-100g", de: null },
    displayName: { en: "Black Pepper (100 g)", de: null },
    pricing: {
      currency: "EUR",
      price: 219,
      regularPrice: 219,
      salePrice: null,
      onSale: false,
      discountPercent: null,
      discountAmount: null,
      automaticDiscount: null,
      lowestPriorPrice: null,
      vatIncluded: true,
      vatRate: 700,
      vatPercent: 7,
      vatAmount: 14,
      basePrice: { amount: 2190, per: "kg" },
    },
    cost: 138,
    costVatRate: null,
    priceMode: "auto",
    priceRule: null,
    isEnabled: true,
    isDefault: true,
    stock: { quantity: 8, lowStockThreshold: null, isLow: false },
    shipsSeparately: false,
    images: [],
    createdAt: "2026-11-10T08:00:00.000Z",
    ...overrides,
  };
}

describe("the row of a pack size", () => {
  it("shows the buying price in euros and whether the price follows it", () => {
    const row = variantRow(variant());
    expect(row.cost).toBe("1.38");
    expect(row.auto).toBe(true);
    const byHand = variantRow(variant({ cost: 66.2258, priceMode: "manual" }));
    expect(byHand.cost).toBe("0.662258");
    expect(byHand.auto).toBe(false);
    expect(variantRow(variant({ cost: null })).cost).toBe("");
    // A new row: no buying price, and the price is the admin's.
    expect(emptyVariantRow().cost).toBe("");
    expect(emptyVariantRow().auto).toBe(false);
  });

  it("shows the values of the price rule the pack size sets itself", () => {
    const empty = { fulfilmentPercent: "", marginPercent: "" };
    expect(variantRow(variant()).priceRule).toEqual(empty);
    expect(emptyVariantRow().priceRule).toEqual(empty);
    expect(
      variantRow(
        variant({
          priceRule: { fulfilmentPercent: 12, marginPercent: 30 },
        }),
      ).priceRule,
    ).toEqual({ fulfilmentPercent: "12", marginPercent: "30" });
    // A value the API still answers with many decimals is shown with two.
    expect(
      variantRow(variant({ priceRule: { marginPercent: 28.571428 } }))
        .priceRule,
    ).toEqual({ fulfilmentPercent: "", marginPercent: "28.57" });
  });

  it("refuses a value of the rule the API would refuse", () => {
    const schema = productSchema({ creating: true });
    const problems = (priceRule: Record<string, string>) => {
      const values = productDefaults();
      values.name.en = "Black Pepper";
      values.categoryId = "66f000000000000000000001";
      values.vatRate = "7";
      const row = emptyVariantRow();
      values.variants = [
        {
          ...row,
          packSize: { value: "100", unit: "g" },
          regularPrice: "2.19",
          priceRule: { ...row.priceRule, ...priceRule },
        },
      ];
      const result = schema.safeParse(values);
      return result.success
        ? []
        : result.error.issues.map((issue) => issue.path.join("."));
    };
    expect(problems({})).toEqual([]);
    expect(
      problems({ marginPercent: "40", fulfilmentPercent: "12,5" }),
    ).toEqual([]);
    expect(problems({ marginPercent: "99.99" })).toEqual([]);
    // A share of 100 % has no price.
    expect(problems({ marginPercent: "100" })).toEqual([
      "variants.0.priceRule.marginPercent",
    ]);
    expect(problems({ fulfilmentPercent: "1.234" })).toEqual([
      "variants.0.priceRule.fulfilmentPercent",
    ]);
  });

  it("refuses a buying price the API would refuse", () => {
    const schema = productSchema({ creating: true });
    const problems = (cost: string) => {
      const values = productDefaults();
      values.name.en = "Black Pepper";
      values.categoryId = "66f000000000000000000001";
      values.vatRate = "7";
      values.variants = [
        {
          ...emptyVariantRow(),
          packSize: { value: "100", unit: "g" },
          regularPrice: "2.19",
          cost,
        },
      ];
      const result = schema.safeParse(values);
      return result.success
        ? []
        : result.error.issues.map((issue) => issue.path.join("."));
    };
    expect(problems("")).toEqual([]);
    expect(problems("1.38")).toEqual([]);
    expect(problems("0,662258")).toEqual([]);
    expect(problems("abc")).toEqual(["variants.0.cost"]);
    expect(problems("1.2345678")).toEqual(["variants.0.cost"]);
    expect(problems("100000.01")).toEqual(["variants.0.cost"]);
  });
});

describe("a new pack size", () => {
  const typed = {
    ...emptyVariantRow(),
    packSize: { value: "100", unit: "g" as const },
    regularPrice: "2.19",
  };

  it("sends the buying price and the mode along with the price", () => {
    expect(toVariantInput({ ...typed, cost: "1.38", auto: true })).toEqual({
      packSize: { value: 100, unit: "g" },
      regularPrice: 219,
      cost: 138,
      priceMode: "auto",
    });
  });

  it("leaves out what is not set: the API takes the price as the admin's", () => {
    expect(toVariantInput(typed)).toEqual({
      packSize: { value: 100, unit: "g" },
      regularPrice: 219,
    });
    expect(toVariantInput({ ...typed, cost: "1.38" })).toEqual({
      packSize: { value: 100, unit: "g" },
      regularPrice: 219,
      cost: 138,
    });
  });

  it("sends the values of the rule it sets itself, and nothing when it sets none", () => {
    expect(
      toVariantInput({
        ...typed,
        priceRule: { fulfilmentPercent: "12", marginPercent: "30" },
      }),
    ).toEqual({
      packSize: { value: 100, unit: "g" },
      regularPrice: 219,
      priceRule: { fulfilmentPercent: 12, marginPercent: 30 },
    });
    expect(toVariantInput(typed)).not.toHaveProperty("priceRule");
  });

  it("does not store a value that only repeats its product", () => {
    const product = { fulfilmentPercent: 10, marginPercent: 40 };
    expect(
      toVariantInput(
        {
          ...typed,
          priceRule: { fulfilmentPercent: "10", marginPercent: "30" },
        },
        product,
      ).priceRule,
    ).toEqual({ marginPercent: 30 });
    // A copy of the rule of the product is no rule of its own.
    expect(
      toVariantInput(
        {
          ...typed,
          priceRule: { fulfilmentPercent: "10", marginPercent: "40" },
        },
        product,
      ),
    ).not.toHaveProperty("priceRule");
  });

  it("sends the VAT rate of the supplier in hundredths of a percent, when one is typed", () => {
    expect(toVariantInput({ ...typed, costVatRate: "7" }).costVatRate).toBe(
      700,
    );
    expect(toVariantInput({ ...typed, costVatRate: "19 %" }).costVatRate).toBe(
      1900,
    );
    expect(toVariantInput({ ...typed, costVatRate: "0" }).costVatRate).toBe(0);
    expect(toVariantInput(typed)).not.toHaveProperty("costVatRate");
  });
});

describe("a change of a pack size", () => {
  it("sends nothing when nothing was changed", () => {
    expect(toVariantPatch(variantRow(variant()), variant())).toEqual({});
    const byHand = variant({ priceMode: "manual", cost: null });
    expect(toVariantPatch(variantRow(byHand), byHand)).toEqual({});
  });

  it("sends a new buying price alone: the price is the API's to calculate", () => {
    const row = { ...variantRow(variant()), cost: "1.50" };
    expect(toVariantPatch(row, variant())).toEqual({ cost: 150 });
    // Whatever the price field shows meanwhile is not sent for a price in auto.
    expect(toVariantPatch({ ...row, regularPrice: "2.38" }, variant())).toEqual(
      { cost: 150 },
    );
  });

  it("sends the VAT rate of the supplier when it changed, and null to remove it", () => {
    // None on record: the field is empty and nothing is sent.
    expect(variantRow(variant()).costVatRate).toBe("");
    expect(toVariantPatch(variantRow(variant()), variant())).toEqual({});
    expect(
      toVariantPatch(
        { ...variantRow(variant()), costVatRate: "19" },
        variant(),
      ),
    ).toEqual({ costVatRate: 1900 });
    const known = variant({ costVatRate: 700 });
    expect(variantRow(known).costVatRate).toBe("7");
    expect(toVariantPatch(variantRow(known), known)).toEqual({});
    expect(
      toVariantPatch({ ...variantRow(known), costVatRate: "" }, known),
    ).toEqual({ costVatRate: null });
    expect(
      toVariantPatch({ ...variantRow(known), costVatRate: "0" }, known),
    ).toEqual({ costVatRate: 0 });
  });

  it("refuses a VAT rate of the supplier the API would refuse", () => {
    const schema = productSchema({ creating: true });
    const problems = (costVatRate: string) => {
      const values = productDefaults();
      values.name.en = "Black Pepper";
      values.categoryId = "66f000000000000000000001";
      values.vatRate = "7";
      values.variants = [
        {
          ...emptyVariantRow(),
          packSize: { value: "100", unit: "g" },
          regularPrice: "2.19",
          costVatRate,
        },
      ];
      const result = schema.safeParse(values);
      return result.success
        ? []
        : result.error.issues.map((issue) => issue.path.join("."));
    };
    expect(problems("")).toEqual([]);
    expect(problems("7")).toEqual([]);
    expect(problems("100")).toEqual([]);
    expect(problems("101")).toEqual(["variants.0.costVatRate"]);
    expect(problems("7.123")).toEqual(["variants.0.costVatRate"]);
    expect(problems("abc")).toEqual(["variants.0.costVatRate"]);
  });

  it("removes a buying price with null", () => {
    expect(
      toVariantPatch({ ...variantRow(variant()), cost: "" }, variant()),
    ).toEqual({ cost: null });
  });

  it("hands the price to the calculation without sending one", () => {
    const byHand = variant({ priceMode: "manual" });
    expect(
      toVariantPatch({ ...variantRow(byHand), auto: true }, byHand),
    ).toEqual({ priceMode: "auto" });
  });

  it("takes the price back with the mode, and the price when it was typed", () => {
    expect(
      toVariantPatch({ ...variantRow(variant()), auto: false }, variant()),
    ).toEqual({ priceMode: "manual" });
    expect(
      toVariantPatch(
        { ...variantRow(variant()), auto: false, regularPrice: "2.49" },
        variant(),
      ),
    ).toEqual({ priceMode: "manual", regularPrice: 249 });
  });

  it("sends the rule of the pack size as a whole when a value changed", () => {
    const row = variantRow(variant());
    // Set for the first time.
    expect(
      toVariantPatch(
        {
          ...row,
          priceRule: {
            ...row.priceRule,
            fulfilmentPercent: "12",
            marginPercent: "40",
          },
        },
        variant(),
      ),
    ).toEqual({ priceRule: { fulfilmentPercent: 12, marginPercent: 40 } });

    // One value changed: every value the pack size keeps is sent along.
    const own = variant({
      priceRule: { fulfilmentPercent: 12, marginPercent: 40 },
    });
    const ownRow = variantRow(own);
    expect(toVariantPatch(ownRow, own)).toEqual({});
    expect(
      toVariantPatch(
        { ...ownRow, priceRule: { ...ownRow.priceRule, marginPercent: "45" } },
        own,
      ),
    ).toEqual({ priceRule: { fulfilmentPercent: 12, marginPercent: 45 } });
    // One value emptied: it follows the product again, the other stays.
    expect(
      toVariantPatch(
        { ...ownRow, priceRule: { ...ownRow.priceRule, marginPercent: "" } },
        own,
      ),
    ).toEqual({ priceRule: { fulfilmentPercent: 12 } });
    // A zero is a value.
    expect(
      toVariantPatch(
        {
          ...ownRow,
          priceRule: { ...ownRow.priceRule, fulfilmentPercent: "0" },
        },
        own,
      ),
    ).toEqual({ priceRule: { fulfilmentPercent: 0, marginPercent: 40 } });
  });

  it("does not send a stored rule nobody touched, and drops what repeats the product", () => {
    const product = { fulfilmentPercent: 10, marginPercent: 40 };
    // A copy of the rule above, stored before: opening and saving the
    // product sends nothing for it.
    const copy = variant({
      priceRule: { fulfilmentPercent: 10, marginPercent: 40 },
    });
    expect(toVariantPatch(variantRow(copy), copy, product)).toEqual({});
    // A value with many decimals is not sent back because it is shown shorter.
    const long = variant({ priceRule: { marginPercent: 28.571428 } });
    expect(toVariantPatch(variantRow(long), long, product)).toEqual({});
    // Changed: the value that only repeats the product goes.
    const copyRow = variantRow(copy);
    expect(
      toVariantPatch(
        {
          ...copyRow,
          priceRule: { ...copyRow.priceRule, marginPercent: "35" },
        },
        copy,
        product,
      ),
    ).toEqual({ priceRule: { marginPercent: 35 } });
    // Typing what the product gives anyway stores nothing.
    const row = variantRow(variant());
    expect(
      toVariantPatch(
        { ...row, priceRule: { ...row.priceRule, marginPercent: "40" } },
        variant(),
        product,
      ),
    ).toEqual({});
    // Brought back to the value of the product: the rule is removed.
    const own = variant({ priceRule: { marginPercent: 30 } });
    const ownRow = variantRow(own);
    expect(
      toVariantPatch(
        { ...ownRow, priceRule: { ...ownRow.priceRule, marginPercent: "40" } },
        own,
        product,
      ),
    ).toEqual({ priceRule: null });
  });

  it("removes the rule of the pack size with null", () => {
    const own = variant({
      priceRule: { fulfilmentPercent: 12, marginPercent: 40 },
    });
    expect(
      toVariantPatch(
        { ...variantRow(own), priceRule: emptyVariantRow().priceRule },
        own,
      ),
    ).toEqual({ priceRule: null });
  });

  it("never sends a regular price with a rule for a price in auto", () => {
    const row = variantRow(variant());
    expect(
      toVariantPatch(
        {
          ...row,
          regularPrice: "2.38",
          priceRule: { ...row.priceRule, marginPercent: "40" },
        },
        variant(),
      ),
    ).toEqual({ priceRule: { marginPercent: 40 } });
  });

  it("sends a price typed for a pack size that was the admin's already", () => {
    const byHand = variant({ priceMode: "manual" });
    expect(
      toVariantPatch({ ...variantRow(byHand), regularPrice: "2.49" }, byHand),
    ).toEqual({ regularPrice: 249 });
  });
});

describe("regular price and margin of a price that follows the buying price", () => {
  const product = { fulfilmentPercent: 10, marginPercent: 40 };
  const own = () =>
    variant({ priceRule: { fulfilmentPercent: 12, marginPercent: 30 } });

  it("starts with neither field changed last", () => {
    expect(variantRow(variant()).priceLead).toBe("");
    expect(emptyVariantRow().priceLead).toBe("");
  });

  it("sends a regular price typed last together with the mode auto, and nothing else", () => {
    const row = { ...variantRow(variant()), regularPrice: "2.38" };
    expect(
      toVariantPatch({ ...row, priceLead: "price" }, variant(), product),
    ).toEqual({ priceMode: "auto", regularPrice: 238 });
    // The price the pack size has already is not a change.
    expect(
      toVariantPatch(
        { ...variantRow(variant()), priceLead: "price" },
        variant(),
        product,
      ),
    ).toEqual({});
  });

  it("never sends the margin of the field with a regular price typed last", () => {
    const row = variantRow(variant());
    // The margin the calculation answered, or one typed before the price.
    expect(
      toVariantPatch(
        {
          ...row,
          priceLead: "price",
          regularPrice: "2.38",
          priceRule: { ...row.priceRule, marginPercent: "45" },
        },
        variant(),
        product,
      ),
    ).toEqual({ priceMode: "auto", regularPrice: 238 });
    // A pack size with a rule of its own: the rule is not sent either.
    const ownRow = variantRow(own());
    expect(
      toVariantPatch(
        {
          ...ownRow,
          priceLead: "price",
          regularPrice: "2.38",
          priceRule: { ...ownRow.priceRule, marginPercent: "33.64" },
        },
        own(),
        product,
      ),
    ).toEqual({ priceMode: "auto", regularPrice: 238 });
  });

  it("sends a changed fulfilment next to the price, with the margin as it was loaded", () => {
    const ownRow = variantRow(own());
    expect(
      toVariantPatch(
        {
          ...ownRow,
          priceLead: "price",
          regularPrice: "2.38",
          priceRule: { fulfilmentPercent: "15", marginPercent: "35.1" },
        },
        own(),
        product,
      ),
    ).toEqual({
      priceMode: "auto",
      regularPrice: 238,
      priceRule: { fulfilmentPercent: 15, marginPercent: 30 },
    });
    // No margin of its own before: the fulfilment alone.
    const row = variantRow(variant());
    expect(
      toVariantPatch(
        {
          ...row,
          priceLead: "price",
          regularPrice: "2.38",
          priceRule: { fulfilmentPercent: "15", marginPercent: "35.1" },
        },
        variant(),
        product,
      ),
    ).toEqual({
      priceMode: "auto",
      regularPrice: 238,
      priceRule: { fulfilmentPercent: 15 },
    });
  });

  it("sends the rule and no regular price for a margin typed last", () => {
    const row = variantRow(variant());
    expect(
      toVariantPatch(
        {
          ...row,
          priceLead: "margin",
          // The price of the answer stands in the field: it is not sent.
          regularPrice: "2.38",
          priceRule: { ...row.priceRule, marginPercent: "45" },
        },
        variant(),
        product,
      ),
    ).toEqual({ priceRule: { marginPercent: 45 } });
  });

  it("leaves a price by hand as it was while the switch is off", () => {
    expect(
      toVariantPatch(
        {
          ...variantRow(variant()),
          auto: false,
          priceLead: "price",
          regularPrice: "2.49",
        },
        variant(),
      ),
    ).toEqual({ priceMode: "manual", regularPrice: 249 });
  });

  it("asks the calculation what a save would send of the price", () => {
    const row = variantRow(variant());
    // Nothing to ask: neither field was changed, or the switch is off.
    expect(priceCalculationInput(row, variant(), product)).toBeNull();
    expect(
      priceCalculationInput(
        { ...row, auto: false, priceLead: "price", regularPrice: "2.38" },
        variant(),
        product,
      ),
    ).toBeNull();

    // A price: the price alone, and never a margin.
    const priced = {
      ...row,
      priceLead: "price" as const,
      regularPrice: "2.38",
      priceRule: { ...row.priceRule, marginPercent: "45" },
    };
    expect(priceCalculationInput(priced, variant(), product)).toEqual({
      regularPrice: 238,
    });
    // A buying price and a VAT rate that are not saved yet go along.
    expect(
      priceCalculationInput(
        { ...priced, cost: "1.50", costVatRate: "19" },
        variant(),
        product,
      ),
    ).toEqual({ regularPrice: 238, cost: 150, costVatRate: 1900 });
    // A fulfilment of its own that is not saved yet goes along, too.
    expect(
      priceCalculationInput(
        {
          ...priced,
          priceRule: { fulfilmentPercent: "12", marginPercent: "" },
        },
        variant(),
        product,
      ),
    ).toEqual({ regularPrice: 238, priceRule: { fulfilmentPercent: 12 } });

    // A margin: the rule of the pack size, and no price.
    const margined = {
      ...row,
      priceLead: "margin" as const,
      regularPrice: "2.38",
      priceRule: { ...row.priceRule, marginPercent: "45" },
    };
    expect(priceCalculationInput(margined, variant(), product)).toEqual({
      priceRule: { marginPercent: 45 },
    });
    const ownRow = variantRow(own());
    expect(
      priceCalculationInput(
        {
          ...ownRow,
          priceLead: "margin",
          priceRule: { ...ownRow.priceRule, marginPercent: "45" },
        },
        own(),
        product,
      ),
    ).toEqual({ priceRule: { fulfilmentPercent: 12, marginPercent: 45 } });
    // The margin emptied: the pack size follows its product again.
    expect(
      priceCalculationInput(
        {
          ...variantRow(variant({ priceRule: { marginPercent: 30 } })),
          priceLead: "margin",
          priceRule: { fulfilmentPercent: "", marginPercent: "" },
        },
        variant({ priceRule: { marginPercent: 30 } }),
        product,
      ),
    ).toEqual({ priceRule: null });
  });

  it("asks nothing while a field of the calculation is not a value", () => {
    const row = { ...variantRow(variant()), priceLead: "price" as const };
    for (const regularPrice of ["", "abc", "0"]) {
      expect(
        priceCalculationInput({ ...row, regularPrice }, variant(), product),
      ).toBeNull();
    }
    expect(
      priceCalculationInput(
        { ...row, regularPrice: "2.38", cost: "abc" },
        variant(),
        product,
      ),
    ).toBeNull();
    expect(
      priceCalculationInput(
        {
          ...row,
          priceLead: "margin",
          priceRule: { fulfilmentPercent: "", marginPercent: "100" },
        },
        variant(),
        product,
      ),
    ).toBeNull();
  });

  it("puts a price below what the pack costs at the regular price, whatever the sale", () => {
    const refused = new ApiError({
      status: 400,
      code: "PRODUCT_PRICE_INVALID",
      message: "refused",
      details: { regularPrice: 100, lowestPrice: 164 },
    });
    for (const sale of ["none", "price", "percent"] as const) {
      expect(productErrorField(refused, sale)).toBe("regularPrice");
    }
    expect(errorMessage(refused)).toBe(
      "This price is below what the pack costs. The lowest price is €1.64. To sell for less, switch off 'Price follows the buying price'.",
    );
  });
});
