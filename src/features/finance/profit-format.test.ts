import { describe, expect, it } from "vitest";
import type { ProfitLine } from "@/lib/api/types";
import {
  chargedNote,
  differs,
  formatCost,
  formatExact,
  formatFine,
  formatPercent,
  formatTenth,
  packOf,
  quantityText,
  ruleLabels,
} from "./profit-format";

describe("the figures of costs and profit", () => {
  it("prints an amount of the tables with two decimals", () => {
    expect(formatFine(409)).toBe("€4.09");
    expect(formatFine(27.6)).toBe("€0.28");
    expect(formatFine(410.75)).toBe("€4.11");
    expect(formatFine(-15.175)).toBe("−€0.15");
    expect(formatFine(123456.4)).toBe("€1,234.56");
    expect(formatFine(0)).toBe("€0.00");
    // A rounding that ends in nothing is nothing, not "minus nothing".
    expect(formatFine(-0.4)).toBe("€0.00");
    expect(formatFine(null)).toBe("–");
  });

  it("prints a cost as a negative amount, and no cost as zero", () => {
    expect(formatCost(450)).toBe("−€4.50");
    expect(formatCost(41.075)).toBe("−€0.41");
    expect(formatCost(0)).toBe("€0.00");
    expect(formatCost(null)).toBe("–");
  });

  it("prints a tenth of a cent with three decimals of a euro, always", () => {
    expect(formatTenth(16.4)).toBe("€0.164");
    // A closing zero stays: the lines of an order read alike.
    expect(formatTenth(35)).toBe("€0.350");
    expect(formatTenth(327.4)).toBe("€3.274");
    expect(formatTenth(0)).toBe("€0.000");
    expect(formatTenth(-14.6)).toBe("−€0.146");
    expect(formatTenth(123456.7)).toBe("€1,234.567");
    // What the supplier is paid may carry more: halves round up.
    expect(formatTenth(178.1222)).toBe("€1.781");
    expect(formatTenth(178.15)).toBe("€1.782");
    expect(formatTenth(-0.04)).toBe("€0.000");
    expect(formatTenth(null)).toBe("–");
    expect(formatTenth(undefined)).toBe("–");
  });

  it("prints a step of the calculation with up to four decimals of a euro", () => {
    expect(formatExact(138)).toBe("€1.38");
    expect(formatExact(13.8)).toBe("€0.138");
    expect(formatExact(53.13)).toBe("€0.5313");
    expect(formatExact(204.93)).toBe("€2.0493");
    expect(formatExact(14.3451)).toBe("€0.1435");
    expect(formatExact(0)).toBe("€0.00");
    expect(formatExact(151.8)).toBe("€1.518");
    expect(formatExact(123456)).toBe("€1,234.56");
    expect(formatExact(-13.8)).toBe("−€0.138");
    expect(formatExact(null)).toBe("–");
  });

  it("prints a percentage without needless zeros", () => {
    expect(formatPercent(25.77)).toBe("25.77 %");
    expect(formatPercent(35)).toBe("35 %");
    expect(formatPercent(1.4)).toBe("1.4 %");
    expect(formatPercent(-12.5)).toBe("−12.5 %");
    expect(formatPercent(0)).toBe("0 %");
    expect(formatPercent(null)).toBe("–");
    expect(formatPercent(undefined)).toBe("–");
  });

  it("tells whether the ordered figure reads differently from the final one", () => {
    expect(differs(409, 409)).toBe(false);
    expect(differs(27.6, 27.61)).toBe(false);
    expect(differs(409, 204.5)).toBe(true);
    expect(differs(105.4, null)).toBe(true);
    // To the cent the same, to a tenth of a cent not: a column of three
    // decimals shows the ordered figure.
    expect(differs(16, 16.4)).toBe(false);
    expect(differs(16, 16.4, formatTenth)).toBe(true);
    expect(differs(16.4, 16.4, formatTenth)).toBe(false);
    expect(differs(16.4, 16.44, formatTenth)).toBe(false);
  });
});

describe("a line of the products", () => {
  // The example of the documentation: 1.38 → 1.53 → 2.55 → 2.73 at 7 %.
  const unit: ProfitLine["unit"] = {
    cost: 138,
    basis: "margin",
    rule: { fulfilmentPercent: 10, marginPercent: 40 },
    supplierVatRate: 700,
    supplierVatPercent: 7,
    priceMode: "auto",
    calculation: {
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
    },
    price: 273,
    regularPrice: null,
  };
  /** The same pack on an order from before the margin formula. */
  const before: ProfitLine["unit"] = {
    ...unit,
    basis: "markup",
    rule: {
      fulfilmentPercent: 10,
      extraPercent: 0,
      extraAmount: 0,
      markupPercent: 35,
    },
    calculation: {
      cost: 138,
      fulfilment: 13.8,
      buyingTotal: 151.8,
      supplierVat: 10.626,
      supplierPayment: 162.426,
      margin: 53.13,
      net: 204.93,
      vat: 14.3451,
      price: 219,
      netVat: 3.7191,
    },
    price: 219,
  };

  it("names the percentages of a rule in the words of its time", () => {
    expect(ruleLabels(unit)).toEqual({
      fulfilment: "Fulfilment (10 %)",
      margin: "Margin (40 %)",
    });
    // An order from before 2026-12-07: percentages on top, shown as they are.
    expect(ruleLabels(before)).toEqual({
      fulfilment: "Fulfilment (on top, 10 %)",
      margin: "Markup (35 %)",
    });
    // The other expenses of that time are part of the fulfilment the API answers.
    expect(
      ruleLabels({
        ...before,
        rule: {
          fulfilmentPercent: 10,
          extraPercent: 2.5,
          extraAmount: 10,
          markupPercent: 35,
        },
      }).fulfilment,
    ).toBe("Fulfilment (on top, 10 % + other expenses 2.5 % + €0.10 per pack)");
    // Without a recorded rule there is no percentage to name.
    expect(ruleLabels({ ...unit, basis: null, rule: null })).toEqual({
      fulfilment: "Fulfilment",
      margin: "Margin",
    });
  });

  it("names the pack and the quantity", () => {
    expect(packOf({ packSize: { value: 100, unit: "g" } })).toBe("100 g");
    expect(packOf({ packSize: { value: 1.5, unit: "kg" } })).toBe("1.5 kg");
    const quantity = {
      ordered: 2,
      delivered: 2,
      returned: 0,
      restocked: 0,
      kept: 2,
    };
    expect(quantityText(quantity)).toBe("2");
    expect(quantityText({ ...quantity, returned: 1, kept: 1 })).toBe(
      "2 ordered, 1 kept",
    );
    expect(quantityText({ ...quantity, delivered: 0, kept: 0 })).toBe(
      "2 ordered, 0 kept",
    );
  });

  it("says why the price charged is not the calculated one", () => {
    expect(chargedNote(unit)).toBeNull();
    expect(chargedNote({ ...unit, price: 299, priceMode: "manual" })).toBe(
      "price set by hand",
    );
    expect(chargedNote({ ...unit, price: 199, regularPrice: 273 })).toBe(
      "reduced",
    );
    expect(
      chargedNote({
        ...unit,
        price: 199,
        priceMode: "manual",
        regularPrice: 249,
      }),
    ).toBe("price set by hand, reduced");
    // Another price without a reason the API names: shown, not explained.
    expect(chargedNote({ ...unit, price: 274 })).toBe("");
    // Without a buying price there is no calculation to compare with.
    expect(chargedNote({ ...unit, cost: null, calculation: null })).toBeNull();
  });
});
