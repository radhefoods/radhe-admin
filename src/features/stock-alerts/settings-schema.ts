import { z } from "zod";
import { STOCK_ALERT_RULES, type StockAlertSettings } from "@/lib/api/types";
import { zInt } from "@/lib/validation";

// The rules of the back-in-stock emails (35). The form holds text; the
// schema says what is wrong in the admin's words and makes the numbers the
// API wants. The names of the fields are those of the API, so a
// `VALIDATION_FAILED` answer lands on its field.

export const stockAlertSettingsSchema = z.object({
  enabled: z.boolean(),
  automatic: z.boolean(),
  guestConfirmation: z.boolean(),
  minStock: zInt({
    min: STOCK_ALERT_RULES.minStockMin,
    max: STOCK_ALERT_RULES.minStockMax,
  }),
  perUnit: zInt({ min: 0, max: STOCK_ALERT_RULES.perUnitMax }),
  expireAfterDays: zInt({ min: 0, max: STOCK_ALERT_RULES.expireAfterDaysMax }),
});

export type StockAlertFormValues = z.input<typeof stockAlertSettingsSchema>;
export type StockAlertFormOutput = z.output<typeof stockAlertSettingsSchema>;

/** The saved rules as the form holds them: every number as text. */
export function settingsDefaults(
  saved: StockAlertSettings,
): StockAlertFormValues {
  return {
    enabled: saved.enabled,
    automatic: saved.automatic,
    guestConfirmation: saved.guestConfirmation,
    minStock: String(saved.minStock),
    perUnit: String(saved.perUnit),
    expireAfterDays: String(saved.expireAfterDays),
  };
}

/** All six fields for `PUT /stock-alerts/settings`. */
export function toSettings(values: StockAlertFormOutput): StockAlertSettings {
  return {
    enabled: values.enabled,
    automatic: values.automatic,
    guestConfirmation: values.guestConfirmation,
    minStock: values.minStock,
    perUnit: values.perUnit,
    expireAfterDays: values.expireAfterDays,
  };
}

/** What a number typed into "per unit" means, or `null` while it is no number. */
export function perUnitMeaning(text: string): string | null {
  const value = text.trim();
  if (!/^\d+$/.test(value)) return null;
  const perUnit = Number(value);
  if (perUnit === 0) return "Everybody who waits is told at once.";
  const example = (3 * perUnit).toLocaleString("en");
  return `With 3 units in stock one run tells ${example} customers, the ones who asked first. The rest follow while the pack size is still back.`;
}

/** What a number typed into "lapses after" means, or `null` while it is no number. */
export function expiryMeaning(text: string): string | null {
  const value = text.trim();
  if (!/^\d+$/.test(value)) return null;
  const days = Number(value);
  if (days === 0) return "Requests never lapse.";
  return `A request that waited ${days.toLocaleString("en")} ${days === 1 ? "day" : "days"} is closed as expired.`;
}
