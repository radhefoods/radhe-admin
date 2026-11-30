import { describe, expect, it } from "vitest";
import type { StockAlertSettings } from "@/lib/api/types";
import {
  expiryMeaning,
  perUnitMeaning,
  settingsDefaults,
  stockAlertSettingsSchema,
  toSettings,
} from "./settings-schema";

const DEFAULTS: StockAlertSettings = {
  enabled: false,
  automatic: true,
  guestConfirmation: true,
  minStock: 1,
  perUnit: 0,
  expireAfterDays: 180,
};

function parse(changes: Record<string, unknown>) {
  return stockAlertSettingsSchema.safeParse({
    ...settingsDefaults(DEFAULTS),
    ...changes,
  });
}

function problem(changes: Record<string, unknown>, field: string) {
  const result = parse(changes);
  if (result.success) return null;
  return (
    result.error.issues.find((issue) => issue.path.join(".") === field)
      ?.message ?? null
  );
}

describe("the rules of the back-in-stock emails", () => {
  it("holds the saved rules as text and sends all six back as numbers", () => {
    const form = settingsDefaults(DEFAULTS);
    expect(form).toEqual({
      enabled: false,
      automatic: true,
      guestConfirmation: true,
      minStock: "1",
      perUnit: "0",
      expireAfterDays: "180",
    });
    const result = stockAlertSettingsSchema.safeParse(form);
    expect(result.success).toBe(true);
    if (result.success) expect(toSettings(result.data)).toEqual(DEFAULTS);
  });

  it("takes what the API takes at its edges", () => {
    const result = parse({
      minStock: "10000",
      perUnit: "1000",
      expireAfterDays: "3650",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(toSettings(result.data)).toMatchObject({
        minStock: 10_000,
        perUnit: 1000,
        expireAfterDays: 3650,
      });
    }
  });

  it("refuses a stock below one unit", () => {
    expect(problem({ minStock: "0" }, "minStock")).toBe(
      "Between 1 and 10,000.",
    );
    expect(problem({ minStock: "10001" }, "minStock")).toBe(
      "Between 1 and 10,000.",
    );
  });

  it("refuses more than the API allows per unit and for the days", () => {
    expect(problem({ perUnit: "1001" }, "perUnit")).toBe(
      "Between 0 and 1,000.",
    );
    expect(problem({ expireAfterDays: "3651" }, "expireAfterDays")).toBe(
      "Between 0 and 3,650.",
    );
  });

  it("refuses what is not a whole number", () => {
    expect(problem({ perUnit: "" }, "perUnit")).toBe("Enter a number.");
    expect(problem({ perUnit: "1.5" }, "perUnit")).toBe(
      "Enter a whole number.",
    );
  });
});

describe("what the numbers mean", () => {
  it("reads 0 per unit as everybody at once", () => {
    expect(perUnitMeaning("0")).toBe("Everybody who waits is told at once.");
  });

  it("gives the example of the rules: 3 units and 5 per unit tell 15", () => {
    expect(perUnitMeaning("5")).toMatch(/one run tells 15 customers/);
  });

  it("reads 0 days as never", () => {
    expect(expiryMeaning("0")).toBe("Requests never lapse.");
    expect(expiryMeaning("180")).toMatch(/180 days/);
    expect(expiryMeaning("1")).toMatch(/1 day /);
  });

  it("says nothing while the field holds no number", () => {
    expect(perUnitMeaning("")).toBeNull();
    expect(expiryMeaning("soon")).toBeNull();
  });
});
