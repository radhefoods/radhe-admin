import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { PriceRule } from "@/lib/api/types";
import {
  categoryOverrides,
  costToInput,
  overrideChange,
  overrideDefaults,
  overrideFields,
  parseCost,
  parseRulePercent,
  percentToInput,
  priceFromCost,
  priceRuleDefaults,
  priceRuleFields,
  repeatsAbove,
  resolveRule,
  ruleValueText,
  sameOverride,
  sameRule,
  toOverride,
  typedRule,
  withoutRepeats,
} from "./pricing";

const SHOP: PriceRule = { fulfilmentPercent: 10, marginPercent: 40 };

describe("the price of a buying price", () => {
  it("gives the owner's example to the cent", () => {
    // 100.00 at 10 % and 40 %, 7 % VAT on both sides:
    // 100.00 → 111.11 → 185.18 → VAT 12.96 → 198.14.
    expect(priceFromCost(10_000, SHOP, 700)).toEqual({
      cost: 10_000,
      fulfilment: 1111,
      buyingTotal: 11_111,
      supplierVat: 778,
      supplierPayment: 11_889,
      margin: 7407,
      net: 18_518,
      vat: 1296,
      price: 19_814,
      netVat: 518,
    });
  });

  it("rounds every step to the cent", () => {
    // The example of the documentation: 1.38 → 1.53 → 2.55 → 2.73.
    expect(priceFromCost(138, SHOP, 700)).toEqual({
      cost: 138,
      fulfilment: 15,
      buyingTotal: 153,
      supplierVat: 11,
      supplierPayment: 164,
      margin: 102,
      net: 255,
      vat: 18,
      price: 273,
      netVat: 7,
    });
  });

  it("takes fulfilment and margin as shares of the result, not as percentages on top", () => {
    const steps = priceFromCost(10_000, SHOP, 0);
    // The fulfilment is 10 % of the buying cost, the margin 40 % of the price.
    expect(steps.fulfilment / steps.buyingTotal).toBeCloseTo(0.1, 3);
    expect(steps.margin / steps.net).toBeCloseTo(0.4, 3);
    // Nothing on top of nothing: the price is the buying price.
    expect(
      priceFromCost(10_000, { fulfilmentPercent: 0, marginPercent: 0 }, 0),
    ).toMatchObject({ fulfilment: 0, buyingTotal: 10_000, net: 10_000 });
  });

  it("uses the VAT rate of the supplier for what the supplier is paid, and changes no price by it", () => {
    const steps = priceFromCost(10_000, SHOP, 700, 1900);
    expect(steps.price).toBe(19_814);
    expect(steps.vat).toBe(1296);
    expect(steps.supplierVat).toBe(2111);
    expect(steps.supplierPayment).toBe(13_222);
    expect(steps.netVat).toBe(-815);
  });

  it("keeps the decimals of a buying price, and never lets the buying cost fall below it", () => {
    const steps = priceFromCost(66.2258, SHOP, 700);
    expect(steps.cost).toBe(66.2258);
    expect(steps.buyingTotal).toBe(74);
    expect(steps.fulfilment).toBe(7.7742);
    expect(steps.net).toBe(123);
    expect(steps.price).toBe(132);
    // Without fulfilment the cent would round the buying price down.
    const bare = priceFromCost(
      66.2258,
      { fulfilmentPercent: 0, marginPercent: 40 },
      700,
    );
    expect(bare.buyingTotal).toBe(66.2258);
    expect(bare.fulfilment).toBe(0);
    expect(bare.net).toBe(110);
    expect(bare.price).toBe(118);
  });
});

describe("who sets a value of the rule", () => {
  it("takes the nearest level that says anything, value by value", () => {
    expect(resolveRule(SHOP, [], null)).toEqual({
      rule: SHOP,
      sources: { fulfilmentPercent: "shop", marginPercent: "shop" },
    });
    const resolved = resolveRule(
      SHOP,
      [{ marginPercent: 30 }, { marginPercent: 25 }, null],
      { fulfilmentPercent: 12 },
    );
    expect(resolved.rule).toEqual({ fulfilmentPercent: 12, marginPercent: 25 });
    expect(resolved.sources).toEqual({
      fulfilmentPercent: "product",
      marginPercent: "category",
    });
  });

  it("lets a pack size set values of its own, below its product", () => {
    // The example of the documentation: a 10 kg bag with 12 % and 30 %.
    const resolved = resolveRule(
      SHOP,
      [{ fulfilmentPercent: 8 }],
      { marginPercent: 35 },
      { fulfilmentPercent: 12, marginPercent: 30 },
    );
    expect(resolved.rule).toEqual({ fulfilmentPercent: 12, marginPercent: 30 });
    expect(resolved.sources).toEqual({
      fulfilmentPercent: "variant",
      marginPercent: "variant",
    });
    // 15.00 → 17.05 → 24.36 → 26.07 at 7 % VAT; by the rule of the shop 29.72.
    const own = resolveRule(SHOP, [], null, {
      fulfilmentPercent: 12,
      marginPercent: 30,
    });
    expect(priceFromCost(1500, own.rule, 700).price).toBe(2607);
    expect(priceFromCost(1500, SHOP, 700).price).toBe(2972);
    // The 5 kg bag sets nothing: 8.00 → 8.89 → 14.82 → 15.86.
    expect(
      priceFromCost(800, resolveRule(SHOP, [], null, null).rule, 700).price,
    ).toBe(1586);
    // A pack size that sets nothing follows its product, value by value.
    expect(resolveRule(SHOP, [], { marginPercent: 30 }, null).sources).toEqual(
      resolveRule(SHOP, [], { marginPercent: 30 }).sources,
    );
    expect(
      resolveRule(SHOP, [], { marginPercent: 30 }, { marginPercent: null })
        .sources.marginPercent,
    ).toBe("product");
  });

  it("counts a zero as a value and a null as none", () => {
    const resolved = resolveRule(SHOP, [{ marginPercent: 0 }], {
      marginPercent: null,
      fulfilmentPercent: 0,
    });
    expect(resolved.rule.marginPercent).toBe(0);
    expect(resolved.sources.marginPercent).toBe("category");
    expect(resolved.rule.fulfilmentPercent).toBe(0);
    expect(resolved.sources.fulfilmentPercent).toBe("product");
  });

  it("collects the overrides of a category and of the ones above it, top first", () => {
    const categories = [
      { id: "a", parentId: null, pricing: { marginPercent: 30 } },
      { id: "b", parentId: "a", pricing: null },
      { id: "c", parentId: "b", pricing: { fulfilmentPercent: 8 } },
      { id: "d", parentId: null, pricing: null },
    ];
    expect(categoryOverrides(categories, "c")).toEqual([
      { marginPercent: 30 },
      null,
      { fulfilmentPercent: 8 },
    ]);
    expect(categoryOverrides(categories, "d")).toEqual([null]);
    expect(categoryOverrides(categories, "")).toEqual([]);
    expect(categoryOverrides(categories, "missing")).toEqual([]);
  });
});

describe("typing the values of the rule", () => {
  it("reads a value of 0 to 99.99 with two decimals", () => {
    expect(parseRulePercent("40")).toBe(40);
    expect(parseRulePercent("12,5")).toBe(12.5);
    expect(parseRulePercent("7.25 %")).toBe(7.25);
    expect(parseRulePercent("0")).toBe(0);
    expect(parseRulePercent("99.99")).toBe(99.99);
    // A share of 100 % has no price.
    expect(parseRulePercent("100")).toBeNull();
    expect(parseRulePercent("100.5")).toBeNull();
    expect(parseRulePercent("1000")).toBeNull();
    expect(parseRulePercent("1.234")).toBeNull();
    expect(parseRulePercent("-5")).toBeNull();
    expect(parseRulePercent("")).toBeNull();
    expect(parseRulePercent("abc")).toBeNull();
    expect(percentToInput(40)).toBe("40");
    expect(percentToInput(12.5)).toBe("12.5");
    expect(percentToInput(7.25)).toBe("7.25");
    expect(percentToInput(null)).toBe("");
    // A rule the API still answers with many decimals is shown with two.
    expect(percentToInput(28.571428)).toBe("28.57");
    expect(percentToInput(9.090909)).toBe("9.09");
  });

  it("says why a value is refused, with an answer of its own for 100 and more", () => {
    const message = (values: Record<string, string>) => {
      const result = z.object(priceRuleFields).safeParse({
        ...priceRuleDefaults(SHOP),
        ...values,
      });
      return result.success ? null : result.error.issues[0]?.message;
    };
    expect(message({})).toBeNull();
    expect(message({ marginPercent: "99.99" })).toBeNull();
    expect(message({ marginPercent: "100" })).toBe(
      "A margin must be below 100 %.",
    );
    expect(message({ fulfilmentPercent: "250,5" })).toBe(
      "A margin must be below 100 %.",
    );
    expect(message({ marginPercent: "1.234" })).toBe(
      "A percentage from 0 to 99.99 with at most two decimals. Example: 40",
    );
    expect(message({ marginPercent: "" })).toBe("Enter the margin.");
    expect(message({ fulfilmentPercent: " " })).toBe("Enter the fulfilment.");
  });

  it("reads a buying price in euros with up to six decimals, as cents", () => {
    expect(parseCost("1.38")).toBe(138);
    expect(parseCost("1,38")).toBe(138);
    expect(parseCost("€ 0.662258")).toBe(66.2258);
    expect(parseCost("12")).toBe(1200);
    expect(parseCost("0")).toBe(0);
    expect(parseCost("100000")).toBe(10_000_000);
    expect(parseCost("100000.01")).toBeNull();
    expect(parseCost("1.2345678")).toBeNull();
    expect(parseCost("")).toBeNull();
    expect(parseCost("-1")).toBeNull();
    expect(costToInput(138)).toBe("1.38");
    expect(costToInput(66.2258)).toBe("0.662258");
    expect(costToInput(1200)).toBe("12.00");
    expect(costToInput(0)).toBe("0.00");
    expect(costToInput(13.8)).toBe("0.138");
    expect(costToInput(null)).toBe("");
    // What is shown reads back as the same buying price.
    for (const cents of [138, 66.2258, 0.0001, 9_999_999.9999, 1200]) {
      expect(parseCost(costToInput(cents))).toBe(cents);
    }
  });

  it("makes a rule of the two fields of the shop", () => {
    expect(priceRuleDefaults(SHOP)).toEqual({
      fulfilmentPercent: "10",
      marginPercent: "40",
    });
    expect(typedRule(priceRuleDefaults(SHOP))).toEqual(SHOP);
    expect(
      typedRule({ fulfilmentPercent: "12,5", marginPercent: "35" }),
    ).toEqual({ fulfilmentPercent: 12.5, marginPercent: 35 });
    expect(
      typedRule({ ...priceRuleDefaults(SHOP), marginPercent: "" }),
    ).toBeNull();
    expect(
      typedRule({ ...priceRuleDefaults(SHOP), marginPercent: "100" }),
    ).toBeNull();
    expect(sameRule(SHOP, { ...SHOP })).toBe(true);
    expect(sameRule(SHOP, { ...SHOP, marginPercent: 41 })).toBe(false);
    // Compared as the admin sees them: to two decimals.
    expect(
      sameRule(
        { fulfilmentPercent: 9.090909, marginPercent: 28.571428 },
        { fulfilmentPercent: 9.09, marginPercent: 28.57 },
      ),
    ).toBe(true);
  });

  it("names a value of the rule", () => {
    expect(ruleValueText(40)).toBe("40 %");
    expect(ruleValueText(12.5)).toBe("12.5 %");
    expect(ruleValueText(28.571428)).toBe("28.57 %");
  });
});

describe("the values a category, a product or a pack size sets itself", () => {
  it("sends only what is set, and null when nothing is", () => {
    expect(overrideDefaults(null)).toEqual({
      fulfilmentPercent: "",
      marginPercent: "",
    });
    expect(toOverride(overrideDefaults(null))).toBeNull();
    expect(
      toOverride({ ...overrideDefaults(null), marginPercent: "50" }),
    ).toEqual({ marginPercent: 50 });
    expect(
      toOverride({ fulfilmentPercent: "0", marginPercent: "27,5" }),
    ).toEqual({ fulfilmentPercent: 0, marginPercent: 27.5 });
    // What the API answers reads back as the same override.
    const override = { marginPercent: 50 };
    expect(toOverride(overrideDefaults(override))).toEqual(override);
    // Nothing of the rule of before is ever sent.
    expect(
      Object.keys(
        toOverride({ fulfilmentPercent: "12", marginPercent: "30" }) ?? {},
      ),
    ).toEqual(["fulfilmentPercent", "marginPercent"]);
  });

  it("compares two overrides by what they set", () => {
    expect(sameOverride(null, {})).toBe(true);
    expect(sameOverride(null, { marginPercent: null })).toBe(true);
    expect(sameOverride({ marginPercent: 50 }, { marginPercent: 50 })).toBe(
      true,
    );
    expect(sameOverride({ marginPercent: 50 }, null)).toBe(false);
    expect(sameOverride({ marginPercent: 0 }, null)).toBe(false);
    // A value with many decimals is the one its field shows.
    expect(
      sameOverride({ marginPercent: 28.57 }, { marginPercent: 28.571428 }),
    ).toBe(true);
  });

  it("leaves out a value that only repeats the level above", () => {
    expect(repeatsAbove(40, 40)).toBe(true);
    expect(repeatsAbove(28.57, 28.571428)).toBe(true);
    expect(repeatsAbove(40, 41)).toBe(false);
    expect(repeatsAbove(null, 40)).toBe(false);
    expect(repeatsAbove(40, undefined)).toBe(false);
    expect(
      withoutRepeats({ fulfilmentPercent: 10, marginPercent: 30 }, SHOP),
    ).toEqual({ marginPercent: 30 });
    // A copy of the rule above is no rule of its own.
    expect(
      withoutRepeats({ fulfilmentPercent: 10, marginPercent: 40 }, SHOP),
    ).toBeNull();
    expect(withoutRepeats(null, SHOP)).toBeNull();
    // While the level above is not known, nothing is taken for a repeat.
    expect(
      withoutRepeats({ fulfilmentPercent: 10, marginPercent: 40 }, null),
    ).toEqual({ fulfilmentPercent: 10, marginPercent: 40 });
  });

  it("sends a rule only when the admin changed it, and then without the repeats", () => {
    // Nothing typed over what is stored: nothing is sent, whatever is stored.
    expect(
      overrideChange(
        { marginPercent: 28.57 },
        { marginPercent: 28.571428 },
        SHOP,
      ),
    ).toBeUndefined();
    expect(
      overrideChange(
        { fulfilmentPercent: 10, marginPercent: 40 },
        { fulfilmentPercent: 10, marginPercent: 40 },
        SHOP,
      ),
    ).toBeUndefined();
    // One value changed: the other one only repeats the shop and goes.
    expect(
      overrideChange(
        { fulfilmentPercent: 10, marginPercent: 35 },
        { fulfilmentPercent: 10, marginPercent: 40 },
        SHOP,
      ),
    ).toEqual({ marginPercent: 35 });
    // Typing what counts anyway stores nothing.
    expect(
      overrideChange({ fulfilmentPercent: 10 }, null, SHOP),
    ).toBeUndefined();
    expect(
      overrideChange(
        { fulfilmentPercent: 10, marginPercent: 30 },
        { marginPercent: 30 },
        SHOP,
      ),
    ).toBeUndefined();
    // Emptied, or brought back to the level above: the rule is removed.
    expect(overrideChange(null, { marginPercent: 30 }, SHOP)).toBeNull();
    expect(
      overrideChange({ marginPercent: 40 }, { marginPercent: 30 }, SHOP),
    ).toBeNull();
  });

  it("refuses a value the API would refuse, and takes an empty field", () => {
    const problems = (changed: Record<string, string>) => {
      const result = overrideFields.safeParse({
        ...overrideDefaults(null),
        ...changed,
      });
      return result.success
        ? []
        : result.error.issues.map((issue) => issue.path.join("."));
    };
    expect(problems({})).toEqual([]);
    expect(problems({ marginPercent: "99.99" })).toEqual([]);
    expect(problems({ marginPercent: "100" })).toEqual(["marginPercent"]);
    expect(problems({ fulfilmentPercent: "1.234" })).toEqual([
      "fulfilmentPercent",
    ]);
    expect(problems({ fulfilmentPercent: "abc" })).toEqual([
      "fulfilmentPercent",
    ]);
  });
});
