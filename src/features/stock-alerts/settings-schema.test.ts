import { describe, expect, it } from "vitest";
import type { StockAlertSettings } from "@/lib/api/types";
import {
  DELETION_NOTE,
  expiryDays,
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
    // The confirmation of a visitor is no field any more: always on.
    expect(form).toEqual({
      enabled: false,
      automatic: true,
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
      expireAfterDays: "365",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(toSettings(result.data)).toMatchObject({
        minStock: 10_000,
        perUnit: 1000,
        expireAfterDays: 365,
      });
    }
    expect(parse({ expireAfterDays: "1" }).success).toBe(true);
  });

  it("always sends the confirmation of a visitor as on", () => {
    const result = stockAlertSettingsSchema.safeParse(
      settingsDefaults({ ...DEFAULTS, guestConfirmation: false }),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(toSettings(result.data).guestConfirmation).toBe(true);
    }
  });

  it("reads a stored never, or more than a year, as 365 days", () => {
    expect(expiryDays(0)).toBe(365);
    expect(expiryDays(3650)).toBe(365);
    expect(expiryDays(180)).toBe(180);
    expect(
      settingsDefaults({ ...DEFAULTS, expireAfterDays: 0 }).expireAfterDays,
    ).toBe("365");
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
    expect(problem({ expireAfterDays: "366" }, "expireAfterDays")).toBe(
      "Between 1 and 365.",
    );
    // "Never" is no longer a choice: a request waits twelve months at most.
    expect(problem({ expireAfterDays: "0" }, "expireAfterDays")).toBe(
      "Between 1 and 365.",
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

  it("says when a request is deleted", () => {
    expect(DELETION_NOTE).toBe(
      "A request is deleted as soon as its email was sent, when the customer unsubscribes, and after this many days at the latest.",
    );
  });

  it("says nothing while the field holds no number", () => {
    expect(perUnitMeaning("")).toBeNull();
  });
});
