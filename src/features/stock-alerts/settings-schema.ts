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
  minStock: zInt({
    min: STOCK_ALERT_RULES.minStockMin,
    max: STOCK_ALERT_RULES.minStockMax,
  }),
  perUnit: zInt({ min: 0, max: STOCK_ALERT_RULES.perUnitMax }),
  expireAfterDays: zInt({
    min: STOCK_ALERT_RULES.expireAfterDaysMin,
    max: STOCK_ALERT_RULES.expireAfterDaysMax,
  }),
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
    minStock: String(saved.minStock),
    perUnit: String(saved.perUnit),
    expireAfterDays: String(expiryDays(saved.expireAfterDays)),
  };
}

/**
 * The days as the API reads them since 2026-12-26: a stored `0` ("never")
 * or more than 365 counts as 365.
 */
export function expiryDays(saved: number): number {
  const { expireAfterDaysMin: min, expireAfterDaysMax: max } =
    STOCK_ALERT_RULES;
  return saved < min || saved > max ? max : saved;
}

/**
 * All six fields for `PUT /stock-alerts/settings`. `guestConfirmation` is
 * always on since 2026-12-26: it is sent as the API answers it.
 */
export function toSettings(values: StockAlertFormOutput): StockAlertSettings {
  return {
    enabled: values.enabled,
    automatic: values.automatic,
    guestConfirmation: true,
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

/** When a request is deleted (35, "When a request is deleted"): the note of the field. */
export const DELETION_NOTE =
  "A request is deleted as soon as its email was sent, when the customer unsubscribes, and after this many days at the latest.";
