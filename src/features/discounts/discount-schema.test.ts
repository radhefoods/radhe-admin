import { describe, expect, it } from "vitest";
import { errorMessage } from "@/lib/api/error-text";
import { ApiError } from "@/lib/api/errors";
import type { DiscountCode } from "@/lib/api/types";
import {
  discountDefaults,
  discountErrorField,
  discountSchema,
  toDiscountInput,
  toDiscountPatch,
  type DiscountFormValues,
} from "./discount-schema";
import { inUse, periodText, usesText, valueText } from "./rules";
import { scopeText } from "./scope-fields";

const values = (
  over: Partial<DiscountFormValues> = {},
): DiscountFormValues => ({
  code: "DIWALI10",
  generate: false,
  note: "",
  type: "percent",
  value: "10",
  appliesToSaleItems: true,
  scopeMode: "all",
  categoryIds: [],
  brands: [],
  minOrderValue: "",
  startsAt: "",
  expiresAt: "",
  maxUses: "",
  oncePerCustomer: false,
  isActive: true,
  ...over,
});

const issues = (over: Partial<DiscountFormValues>) => {
  const result = discountSchema.safeParse(values(over));
  return result.success
    ? []
    : result.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      );
};

const code: DiscountCode = {
  id: "c1",
  code: "DIWALI10",
  note: "Diwali newsletter",
  type: "percent",
  value: 10,
  appliesToSaleItems: true,
  scope: { kind: "all", categories: [], brands: [] },
  minOrderValue: null,
  startsAt: null,
  expiresAt: "2026-11-15T23:00:00.000Z",
  maxUses: 100,
  oncePerCustomer: true,
  isActive: true,
  usedCount: 12,
  reservedCount: 1,
  remainingUses: 87,
  state: "active",
  createdBy: { id: "a1", name: "Vrushabh" },
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
};

describe("the rules of a discount code", () => {
  it("checks the text of the code the way the API will, unless it is generated", () => {
    expect(issues({ code: "ABC" })).toEqual(["code: 4 to 20 characters."]);
    expect(issues({ code: "-DIWALI" })).toEqual([
      expect.stringContaining("code: Letters, digits and hyphens"),
    ]);
    expect(issues({ code: "DIW ALI" })).toHaveLength(1);
    expect(issues({ code: "diwali-10" })).toEqual([]);
    expect(issues({ code: "" })).toEqual([
      "code: Enter the code, or let the API generate one.",
    ]);
    expect(issues({ code: "", generate: true })).toEqual([]);
  });

  it("takes a whole percent between 1 and 100, or an amount up to €10,000.00", () => {
    expect(issues({ value: "" })).toEqual(["value: Enter the percentage."]);
    expect(issues({ value: "10.5" })).toEqual([
      "value: Enter a whole percentage. Example: 10",
    ]);
    expect(issues({ value: "101" })).toEqual([
      "value: Between 1 and 100 percent.",
    ]);
    expect(issues({ type: "fixed", value: "" })).toEqual([
      "value: Enter the amount.",
    ]);
    expect(issues({ type: "fixed", value: "5,00" })).toEqual([]);
    expect(issues({ type: "fixed", value: "10000.01" })).toEqual([
      "value: At most €10,000.00.",
    ]);
  });

  it("checks the minimum, the limit and the period", () => {
    expect(issues({ minOrderValue: "abc" })).toEqual([
      "minOrderValue: This is not an amount. Example: 25.00",
    ]);
    expect(issues({ maxUses: "0" })).toEqual([
      "maxUses: Between 1 and 1,000,000.",
    ]);
    expect(issues({ maxUses: "1.5" })).toEqual([
      "maxUses: Enter a whole number, or leave it empty.",
    ]);
    expect(
      issues({ startsAt: "2026-11-20T10:00", expiresAt: "2026-11-20T09:00" }),
    ).toEqual(["expiresAt: The end must come after the start."]);
  });

  it("sends the API cents, a percent, instants and numbers, leaving out what is empty", () => {
    expect(
      toDiscountInput(
        values({
          code: "summer-5",
          note: " Summer ",
          type: "fixed",
          value: "5,00",
          minOrderValue: "25",
          maxUses: "50",
          expiresAt: "2026-08-31T23:59",
          oncePerCustomer: true,
        }),
      ),
    ).toEqual({
      code: "SUMMER-5",
      note: "Summer",
      type: "fixed",
      value: 500,
      appliesToSaleItems: true,
      minOrderValue: 2500,
      maxUses: 50,
      expiresAt: "2026-08-31T23:59:00+02:00",
      oncePerCustomer: true,
      isActive: true,
    });
    // Generated: no code at all.
    expect(
      toDiscountInput(values({ code: "", generate: true })),
    ).not.toHaveProperty("code");
  });

  it("patches only what changed and clears an emptied optional field with null", () => {
    const before = discountDefaults(code);
    expect(toDiscountPatch(before, code)).toEqual({});
    expect(
      toDiscountPatch(
        { ...before, note: "Diwali", maxUses: "", expiresAt: "" },
        code,
      ),
    ).toEqual({ note: "Diwali", maxUses: null, expiresAt: null });
    // The kind and the value go together: cents mean nothing without the kind.
    expect(
      toDiscountPatch({ ...before, type: "fixed", value: "5" }, code),
    ).toEqual({
      type: "fixed",
      value: 500,
    });
    expect(toDiscountPatch({ ...before, isActive: false }, code)).toEqual({
      isActive: false,
    });
  });

  it("says what a code is worth, how often it was used, and when it runs", () => {
    expect(valueText(code)).toBe("10 %");
    expect(valueText({ type: "fixed", value: 500 })).toBe("€5.00");
    expect(usesText(code)).toBe("12 of 100 · 1 at checkout");
    expect(usesText({ usedCount: 3, maxUses: null, reservedCount: 2 })).toBe(
      "3 · unlimited · 2 at checkout",
    );
    expect(usesText({ usedCount: 12, maxUses: 100, reservedCount: 0 })).toBe(
      "12 of 100",
    );
    expect(usesText({ usedCount: 3, maxUses: null, reservedCount: 0 })).toBe(
      "3 · unlimited",
    );
    const format = (value: string) => value.slice(0, 10);
    expect(periodText(code, format)).toBe("Until 2026-11-15");
    expect(
      periodText({ startsAt: "2026-11-01", expiresAt: null }, format),
    ).toBe("From 2026-11-01");
    expect(periodText({ startsAt: null, expiresAt: null }, format)).toBe(
      "Always",
    );
    expect(inUse(code)).toBe(true);
    expect(inUse({ usedCount: 0, reservedCount: 0 })).toBe(false);
  });
});

describe("a free-delivery code", () => {
  const FREE: DiscountCode = {
    ...code,
    code: "FREESHIP",
    type: "free_delivery",
    value: 0,
  };

  it("has no value to check: whatever stands in the field does not count", () => {
    expect(issues({ type: "free_delivery", value: "" })).toEqual([]);
    expect(issues({ type: "free_delivery", value: "abc" })).toEqual([]);
    // The other rules of a code stay.
    expect(issues({ type: "free_delivery", value: "", maxUses: "0" })).toEqual([
      "maxUses: Between 1 and 1,000,000.",
    ]);
  });

  it("is created with the value 0, and without a word about products on sale", () => {
    expect(
      toDiscountInput(
        values({
          code: "freeship",
          type: "free_delivery",
          value: "10",
          appliesToSaleItems: false,
          minOrderValue: "25",
          maxUses: "500",
        }),
      ),
    ).toEqual({
      code: "FREESHIP",
      type: "free_delivery",
      value: 0,
      minOrderValue: 2500,
      maxUses: 500,
      oncePerCustomer: false,
      isActive: true,
    });
  });

  it("opens with an empty value field and changes nothing by itself", () => {
    const before = discountDefaults(FREE);
    expect(before.type).toBe("free_delivery");
    expect(before.value).toBe("");
    expect(toDiscountPatch(before, FREE)).toEqual({});
    expect(toDiscountPatch({ ...before, note: "Launch" }, FREE)).toEqual({
      note: "Launch",
    });
  });

  it("changes the kind together with its value, both ways", () => {
    // To free delivery: the value becomes 0.
    expect(
      toDiscountPatch(
        { ...discountDefaults(code), type: "free_delivery" },
        code,
      ),
    ).toEqual({ type: "free_delivery", value: 0 });
    // Back to a percentage: the value goes in the same request.
    expect(
      toDiscountPatch(
        { ...discountDefaults(FREE), type: "percent", value: "15" },
        FREE,
      ),
    ).toEqual({ type: "percent", value: 15 });
    // Without a value the way back is refused before the API is asked.
    expect(issues({ type: "percent", value: "" })).toEqual([
      "value: Enter the percentage.",
    ]);
  });

  it("is called what it is where the others show a percentage or an amount", () => {
    expect(valueText(FREE)).toBe("Free delivery");
    expect(valueText({ type: "free_delivery", value: 0 })).toBe(
      "Free delivery",
    );
  });
});

describe("a value the API refuses", () => {
  const refused = (message: string) =>
    new ApiError({
      status: 400,
      code: "DISCOUNT_VALUE_INVALID",
      message,
    });

  it("is said in the words of the API, which names the rule that was broken", () => {
    expect(
      errorMessage(refused("A percentage or an amount is at least 1.")),
    ).toBe("A percentage or an amount is at least 1.");
    expect(errorMessage(refused("A percentage is at most 100."))).toBe(
      "A percentage is at most 100.",
    );
    // Without a message there is still a sentence.
    expect(errorMessage(refused(""))).toBe(
      "This value is not possible: a percentage is 1 to 100, an amount at least €0.01.",
    );
  });
});

describe("a code for some categories and brands", () => {
  const scoped: DiscountCode = {
    ...code,
    scope: {
      kind: "categories_and_brands",
      categories: [
        { id: "c1", name: { en: "Rice", de: "Reis" } },
        { id: "c2", name: null },
      ],
      brands: ["Daawat"],
    },
  };

  it("needs a category or a brand once it is not for all products", () => {
    expect(issues({ scopeMode: "selected" })).toEqual([
      "categoryIds: Choose at least one category or brand, or let the code apply to all products.",
    ]);
    expect(issues({ scopeMode: "selected", brands: ["Daawat"] })).toEqual([]);
    expect(issues({ scopeMode: "selected", categoryIds: ["c1"] })).toEqual([]);
    // A free-delivery code has no scope to check.
    expect(issues({ type: "free_delivery", scopeMode: "selected" })).toEqual(
      [],
    );
  });

  it("is created with both lists, and without a word about them when it is for all products", () => {
    expect(
      toDiscountInput(values({ scopeMode: "selected", categoryIds: ["c1"] })),
    ).toMatchObject({ categoryIds: ["c1"], brands: [] });
    const all = toDiscountInput(
      // What was ticked before "All products" was chosen does not count.
      values({ scopeMode: "all", categoryIds: ["c1"], brands: ["Daawat"] }),
    );
    expect(all).not.toHaveProperty("categoryIds");
    expect(all).not.toHaveProperty("brands");
  });

  it("fills the form from the scope of the code and names it", () => {
    expect(discountDefaults(scoped)).toMatchObject({
      scopeMode: "selected",
      categoryIds: ["c1", "c2"],
      brands: ["Daawat"],
    });
    expect(discountDefaults(code)).toMatchObject({
      scopeMode: "all",
      categoryIds: [],
      brands: [],
    });
    expect(scopeText(scoped.scope)).toBe("Rice, Deleted category · Daawat");
    expect(scopeText(code.scope)).toBe("All products");
    expect(
      scopeText({ kind: "brands", categories: [], brands: ["Daawat", "TRS"] }),
    ).toBe("Daawat, TRS");
  });

  it("sends a changed list whole, and [] for a list that was emptied", () => {
    const form = discountDefaults(scoped);
    expect(toDiscountPatch(form, scoped)).toEqual({});
    expect(toDiscountPatch({ ...form, categoryIds: ["c1"] }, scoped)).toEqual({
      categoryIds: ["c1"],
    });
    expect(toDiscountPatch({ ...form, brands: [] }, scoped)).toEqual({
      brands: [],
    });
    // Back to all products: both lists are emptied.
    expect(toDiscountPatch({ ...form, scopeMode: "all" }, scoped)).toEqual({
      categoryIds: [],
      brands: [],
    });
    // A scoped code that becomes free delivery loses its scope in the same request.
    expect(
      toDiscountPatch({ ...form, type: "free_delivery" }, scoped),
    ).toMatchObject({ type: "free_delivery", categoryIds: [], brands: [] });
  });

  it("says which of the two rules the API named, on the scope", () => {
    const refused = (details?: unknown) =>
      new ApiError({
        status: 400,
        code: "DISCOUNT_SCOPE_INVALID",
        message: "",
        details,
      });
    expect(errorMessage(refused({ categoryIds: ["c2"] }))).toBe(
      "A selected category no longer exists.",
    );
    expect(errorMessage(refused())).toBe(
      "A free-delivery code cannot be limited to categories or brands.",
    );
    expect(discountErrorField(refused({ categoryIds: ["c2"] }))).toBe(
      "categoryIds",
    );
  });
});
