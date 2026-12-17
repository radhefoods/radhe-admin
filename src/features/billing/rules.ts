import { z } from "zod";
import { parseEuros } from "@/lib/format/money";
import type { BillingLanguage } from "./language";
import type { BillingText } from "./text";

// The pieces of the area's form rules. A form holds what the admin typed
// (text); a rule turns it into what the API wants (whole cents, numbers,
// days) and says what is wrong in the language of the interface. The
// limits are the API's own (`BILLING_LIMITS`); the API checks again.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An amount a person typed, as whole cents; `null` when it is not an amount. */
export function parseBillingCents(
  input: string,
  options: { negative?: boolean } = {},
): number | null {
  const text = input.trim().replace(/^[−–]/, "-");
  const negative = text.startsWith("-");
  if (negative && !options.negative) return null;
  const cents = parseEuros(negative ? text.slice(1) : text);
  if (cents === null) return null;
  return negative ? -cents : cents;
}

/**
 * A quantity a person typed, with up to `decimals` decimals. German writes
 * the decimals after a comma, English after a point; the other sign groups
 * thousands.
 */
export function parseBillingNumber(
  input: string,
  language: BillingLanguage,
  decimals = 3,
): number | null {
  const [decimal, thousands] = language === "de" ? [",", "."] : [".", ","];
  let text = input.trim().replace(/\s/g, "");
  if (text === "") return null;
  // A single sign of the other kind followed by one or two digits is a
  // decimal typed the other way ("1.5" in German): it is read as one.
  if (!text.includes(decimal) && text.split(thousands).length === 2) {
    const after = text.split(thousands)[1] ?? "";
    if (after.length !== 3) text = text.replace(thousands, decimal);
  }
  text = text.split(thousands).join("").replace(decimal, ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const fraction = text.split(".")[1] ?? "";
  if (fraction.length > decimals) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** A quantity as a field shows it: `1,5` in German, `1.5` in English. */
export function billingNumberInput(
  value: number | null | undefined,
  language: BillingLanguage,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "";
  }
  const text = String(Number(value.toFixed(3)));
  return language === "de" ? text.replace(".", ",") : text;
}

export interface BillingRules {
  /** Text that must not be empty. */
  text: (max: number) => z.ZodType<string, string>;
  /** Text that may be empty; an empty field is left out of the request. */
  optionalText: (max: number) => z.ZodType<string | undefined, string>;
  email: () => z.ZodType<string | undefined, string>;
  /** Whole cents. `negative` allows a minus; `nonZero` refuses 0. */
  cents: (options?: {
    negative?: boolean;
    nonZero?: boolean;
    max?: number;
  }) => z.ZodType<number, string>;
  /** Whole cents, or `undefined` for an empty field. */
  optionalCents: (options?: {
    negative?: boolean;
    max?: number;
  }) => z.ZodType<number | undefined, string>;
  /** A number with decimals between `min` and `max`. */
  number: (options: {
    min: number;
    max: number;
    decimals?: number;
  }) => z.ZodType<number, string>;
  optionalNumber: (options: {
    min: number;
    max: number;
    decimals?: number;
  }) => z.ZodType<number | undefined, string>;
  /** A whole number, or `undefined` for an empty field. */
  optionalInt: (options: {
    min: number;
    max: number;
  }) => z.ZodType<number | undefined, string>;
  int: (options: { min: number; max: number }) => z.ZodType<number, string>;
  /** `YYYY-MM-DD`, as a date field gives it. */
  day: () => z.ZodType<string, string>;
  optionalDay: () => z.ZodType<string | undefined, string>;
  /** Two letters, in capitals. */
  country: () => z.ZodType<string, string>;
}

/** The rules, saying what is wrong in one language. */
export function billingRules(
  t: BillingText,
  language: BillingLanguage,
): BillingRules {
  const c = t.common;

  const cents: BillingRules["cents"] = (options = {}) =>
    z.string().transform((value, context) => {
      const amount = parseBillingCents(value, options);
      if (
        amount === null ||
        Math.abs(amount) > (options.max ?? 10_000_000_000) ||
        (options.nonZero && amount === 0)
      ) {
        context.addIssue({ code: "custom", message: c.invalidAmount });
        return z.NEVER;
      }
      return amount;
    });

  const number: BillingRules["number"] = ({ min, max, decimals = 3 }) =>
    z.string().transform((value, context) => {
      const parsed = parseBillingNumber(value, language, decimals);
      if (parsed === null || parsed < min || parsed > max) {
        context.addIssue({ code: "custom", message: c.invalidNumber });
        return z.NEVER;
      }
      return parsed;
    });

  const int: BillingRules["int"] = ({ min, max }) =>
    z.string().transform((value, context) => {
      const text = value.trim();
      const parsed = /^\d+$/.test(text) ? Number(text) : null;
      if (parsed === null || parsed < min || parsed > max) {
        context.addIssue({
          code: "custom",
          message: c.numberBetween(min, max),
        });
        return z.NEVER;
      }
      return parsed;
    });

  /** The empty field is `undefined`; anything else goes through the rule. */
  function optional<T>(rule: z.ZodType<T, string>) {
    return z.string().transform((value, context) => {
      if (value.trim() === "") return undefined;
      const result = rule.safeParse(value);
      if (!result.success) {
        for (const issue of result.error.issues) {
          context.addIssue({ code: "custom", message: issue.message });
        }
        return z.NEVER;
      }
      return result.data;
    });
  }

  const day: BillingRules["day"] = () =>
    z.string().refine((value) => DAY.test(value), c.invalidDay);

  return {
    text: (max) =>
      z.string().trim().min(1, c.required).max(max, c.tooLong(max)),
    optionalText: (max) =>
      z
        .string()
        .trim()
        .max(max, c.tooLong(max))
        .transform((value) => (value === "" ? undefined : value)),
    email: () =>
      z
        .string()
        .trim()
        .max(254, c.tooLong(254))
        .refine(
          (value) => value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
          c.invalidEmail,
        )
        .transform((value) => (value === "" ? undefined : value)),
    cents,
    optionalCents: (options) => optional(cents(options)),
    number,
    optionalNumber: (options) => optional(number(options)),
    int,
    optionalInt: (options) => optional(int(options)),
    day,
    optionalDay: () =>
      z
        .string()
        .refine((value) => value === "" || DAY.test(value), c.invalidDay)
        .transform((value) => (value === "" ? undefined : value)),
    country: () =>
      z
        .string()
        .trim()
        .transform((value) => value.toUpperCase())
        .refine((value) => /^[A-Z]{2}$/.test(value), c.invalidCountry),
  };
}
