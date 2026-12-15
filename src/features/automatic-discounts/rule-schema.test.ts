import { describe, expect, it } from "vitest";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type { AutomaticDiscount } from "@/lib/api/types";
import {
  ruleDefaults,
  ruleEditSchema,
  ruleErrorField,
  ruleSchema,
  toPreviewInput,
  toRuleInput,
  toRulePatch,
  type RuleFormValues,
} from "./rule-schema";
import {
  appliedText,
  percentText,
  pricesText,
  rulePeriodText,
  summaryText,
} from "./rules";

const values = (over: Partial<RuleFormValues> = {}): RuleFormValues => ({
  name: "Tea week",
  percent: "10",
  brands: ["Wagh Bakri"],
  categoryIds: [],
  excludedProducts: [],
  excludedVariants: [],
  startsAt: "",
  endsAt: "",
  isActive: true,
  ...over,
});

const issues = (over: Partial<RuleFormValues>, schema = ruleSchema) => {
  const result = schema.safeParse(values(over));
  return result.success
    ? []
    : result.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      );
};

const rule: AutomaticDiscount = {
  id: "r1",
  name: "Tea week",
  percent: 10,
  scope: {
    kind: "categories_and_brands",
    categories: [
      { id: "c1", name: { en: "Tea", de: "Tee" } },
      { id: "c2", name: null },
    ],
    brands: ["Wagh Bakri"],
  },
  exclusions: {
    products: [
      { id: "p1", name: { en: "Masala Chai", de: "Masala Chai" }, brand: null },
      { id: "p2", name: null, brand: null },
    ],
    variants: [
      {
        id: "v1",
        productId: "p3",
        name: { en: "Leaf Tea", de: "Blatt-Tee" },
        sku: "TEA-500",
        packSize: { value: 500, unit: "g", label: "500 g" },
      },
      { id: "v2", productId: null, name: null, sku: null, packSize: null },
    ],
  },
  startsAt: "2026-12-01T09:00:00.000Z",
  endsAt: "2026-12-24T22:59:00.000Z",
  isActive: true,
  state: "active",
  applied: { products: 2, variants: 3 },
  createdBy: null,
  createdAt: "2026-11-30T09:00:00.000Z",
  updatedAt: "2026-11-30T09:00:00.000Z",
};

describe("the rules of an automatic discount", () => {
  it("takes a name and a whole percent between 1 and 95", () => {
    expect(issues({})).toEqual([]);
    expect(issues({ name: " " })).toHaveLength(1);
    expect(issues({ name: "x".repeat(121) })).toHaveLength(1);
    expect(issues({ percent: "" })).toEqual(["percent: Enter the percentage."]);
    expect(issues({ percent: "0" })).toEqual([
      "percent: Between 1 and 95 percent.",
    ]);
    expect(issues({ percent: "96" })).toEqual([
      "percent: Between 1 and 95 percent.",
    ]);
    expect(issues({ percent: "7.5" })).toEqual([
      "percent: Enter a whole percentage. Example: 10",
    ]);
    expect(issues({ percent: "95" })).toEqual([]);
  });

  it("wants the end after the start, and a start on a rule that exists", () => {
    expect(
      issues({ startsAt: "2026-12-10T10:00", endsAt: "2026-12-10T09:00" }),
    ).toEqual(["endsAt: The end must be after the start."]);
    expect(
      issues({ startsAt: "2026-12-10T10:00", endsAt: "2026-12-11T10:00" }),
    ).toEqual([]);
    // A new rule may leave the start empty (now); the API keeps the start
    // of an existing one, so the form does not let it look empty.
    expect(issues({ startsAt: "" })).toEqual([]);
    expect(issues({ startsAt: "" }, ruleEditSchema)).toEqual([
      "startsAt: Enter the start: the rule has one already.",
    ]);
  });

  it("sends the API a number, instants and ids, leaving out what is empty", () => {
    expect(toRuleInput(values())).toEqual({
      name: "Tea week",
      percent: 10,
      isActive: true,
      brands: ["Wagh Bakri"],
    });
    expect(
      toRuleInput(
        values({
          name: "  Tea week ",
          categoryIds: ["c1"],
          excludedProducts: [{ id: "p1", name: "Masala Chai" }],
          excludedVariants: [
            { id: "v1", productId: "p3", name: "Leaf Tea", label: "500 g" },
          ],
          // German time, winter: sent with its offset to UTC.
          startsAt: "2026-12-01T10:00",
          endsAt: "2026-12-24T23:59",
          isActive: false,
        }),
      ),
    ).toEqual({
      name: "Tea week",
      percent: 10,
      isActive: false,
      categoryIds: ["c1"],
      brands: ["Wagh Bakri"],
      excludedProductIds: ["p1"],
      excludedVariantIds: ["v1"],
      startsAt: "2026-12-01T10:00:00+01:00",
      endsAt: "2026-12-24T23:59:00+01:00",
    });
  });

  it("fills the form from the rule, naming what was deleted since", () => {
    expect(ruleDefaults(rule)).toEqual({
      name: "Tea week",
      percent: "10",
      brands: ["Wagh Bakri"],
      categoryIds: ["c1", "c2"],
      excludedProducts: [
        { id: "p1", name: "Masala Chai" },
        { id: "p2", name: "Deleted product" },
      ],
      excludedVariants: [
        { id: "v1", productId: "p3", name: "Leaf Tea", label: "500 g" },
        {
          id: "v2",
          productId: null,
          name: "Deleted product",
          label: "Deleted pack size",
        },
      ],
      startsAt: "2026-12-01T10:00",
      endsAt: "2026-12-24T23:59",
      isActive: true,
    });
  });

  it("patches only what changed, a changed list whole, and clears the end with null", () => {
    const form = ruleDefaults(rule);
    expect(toRulePatch(form, rule)).toEqual({});
    expect(toRulePatch({ ...form, percent: "15", endsAt: "" }, rule)).toEqual({
      percent: 15,
      endsAt: null,
    });
    expect(
      toRulePatch(
        {
          ...form,
          brands: [],
          excludedProducts: form.excludedProducts.slice(0, 1),
          excludedVariants: [],
          isActive: false,
        },
        rule,
      ),
    ).toEqual({
      brands: [],
      excludedProductIds: ["p1"],
      excludedVariantIds: [],
      isActive: false,
    });
    // The order of a list is not a change.
    expect(toRulePatch({ ...form, categoryIds: ["c2", "c1"] }, rule)).toEqual(
      {},
    );
  });

  it("previews only what has a brand or category and a valid percentage", () => {
    expect(toPreviewInput(values({ brands: [] }))).toBeNull();
    expect(toPreviewInput(values({ percent: "" }))).toBeNull();
    expect(toPreviewInput(values({ percent: "120" }))).toBeNull();
    expect(
      toPreviewInput(
        values({ excludedProducts: [{ id: "p1", name: "Masala Chai" }] }),
        "r1",
      ),
    ).toEqual({
      percent: 10,
      categoryIds: [],
      brands: ["Wagh Bakri"],
      excludedProductIds: ["p1"],
      excludedVariantIds: [],
      ruleId: "r1",
    });
    expect(toPreviewInput(values())).not.toHaveProperty("ruleId");
  });

  it("says what a rule takes off, when it runs and what it reaches", () => {
    expect(percentText(10)).toBe("−10 %");
    expect(appliedText({ products: 2, variants: 3 })).toBe(
      "Applied to 3 pack sizes of 2 products",
    );
    expect(appliedText({ products: 1, variants: 1 })).toBe(
      "Applied to 1 pack size of 1 product",
    );
    expect(pricesText({ products: 1, variants: 1 })).toBe("1 price updated.");
    expect(pricesText({ products: 4, variants: 12 })).toBe(
      "12 prices updated.",
    );
    const text = (value: string) => `<${value.slice(0, 10)}>`;
    expect(rulePeriodText(rule, text)).toBe(
      "From <2026-12-01> until <2026-12-24>",
    );
    expect(rulePeriodText({ ...rule, endsAt: null }, text)).toBe(
      "From <2026-12-01>, without end",
    );
    expect(
      summaryText({
        products: 9,
        variants: 14,
        discounted: 1,
        excluded: 2,
        salePriceLower: 1,
        otherRule: 1,
      }),
    ).toBe(
      "1 pack size gets the discount · 2 excluded · 1 keeps a lower sale price · 1 has a higher automatic discount",
    );
  });
});

describe("a rule the API refuses", () => {
  const refused = (details: unknown) =>
    new ApiError({
      status: 400,
      code: "AUTOMATIC_DISCOUNT_INVALID",
      message: "",
      details,
    });

  it("is put on the field the API names, in the words of the brief", () => {
    const cases: [unknown, string | null, string][] = [
      [{ field: "scope" }, "brands", "Choose at least one brand or category."],
      [
        { field: "categoryIds", ids: ["c2"] },
        "categoryIds",
        "A selected entry no longer exists.",
      ],
      [
        { field: "excludedProductIds", ids: ["p2"] },
        "excludedProducts",
        "A selected entry no longer exists.",
      ],
      [
        { field: "excludedVariantIds", ids: ["v2"] },
        "excludedVariants",
        "A selected entry no longer exists.",
      ],
      [{ field: "endsAt" }, "endsAt", "The end must be after the start."],
    ];
    for (const [details, field, text] of cases) {
      expect(ruleErrorField(refused(details))).toBe(field);
      expect(errorMessage(refused(details))).toBe(text);
    }
    // Any other refusal has no field of this form.
    expect(
      ruleErrorField(
        new ApiError({ status: 400, code: "VALIDATION_FAILED", message: "" }),
      ),
    ).toBeNull();
  });
});
