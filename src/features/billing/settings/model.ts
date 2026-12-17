import { z } from "zod";
import {
  BILLING_PAYMENT_FEE_TREATMENTS,
  BILLING_TEXT_KEYS,
  BILLING_VAT_INTERVALS,
  type BillingEntryType,
  type BillingPaymentFeeTreatment,
  type BillingSettings,
  type BillingTextKey,
  type BillingVatInterval,
} from "@/lib/api/types";
import { billingMoneyInput } from "../format";
import type { BillingLanguage } from "../language";
import {
  billingNumberInput,
  parseBillingNumber,
  type BillingRules,
} from "../rules";
import type { BillingText } from "../text";

// The settings of billing as a form (40; billing.md, section 2). The form
// holds what the admin typed: an amount in euros, a rate in percent, a day,
// a list of rows. The rule turns it into the settings object of the API
// (cents, hundredths of a percent, records by rate) and mirrors the limits
// of `billingSettingsSchema`; the API checks again and answers the path of
// a wrong field.

/** The settings take amounts up to a billion euros (the schema's own limit). */
const SETTINGS_AMOUNT_MAX = 100_000_000_000;

export const SETTINGS_LIMITS = {
  vatRatesMax: 8,
  remindersMax: 5,
  ossRatesMax: 26,
  categoriesMax: 80,
  textMaxLength: 2000,
} as const;

interface Translated {
  de: string;
  en: string;
}

/** A value by VAT rate (`datev.revenue`), as a row of the form. */
export interface RateRow {
  /** In percent, as typed. */
  rate: string;
  value: string;
}

export interface SettingsFields {
  vatRates: { rate: string }[];
  /** In percent, one of `vatRates`. */
  defaultVatRate: string;
  cashAccounting: { since: string; until: string };
  cashAccountingNote: { from: string; text: Translated };
  inputVatOnPaymentFrom: string;
  smallInvoiceLimit: string;
  paymentTermDays: string;
  bank: { accountHolder: string; iban: string; bic: string; bankName: string };
  texts: Record<BillingTextKey, Translated>;
  reminders: {
    afterDays: string;
    fee: string;
    payWithinDays: string;
    title: Translated;
    text: Translated;
  }[];
  vatReturn: {
    interval: BillingVatInterval;
    dueDay: string;
    extensionMonths: string;
    /** The numbers of days, separated by commas. */
    remindDaysBefore: string;
    reminderEmail: string;
    state: string;
  };
  thresholds: {
    turnover: string;
    turnoverWarnPercent: string;
    oss: string;
    ossWarnPercent: string;
  };
  oss: {
    active: boolean;
    since: string;
    rates: { country: string; standard: string; reduced: string }[];
  };
  paymentFees: { treatment: BillingPaymentFeeTreatment; vatRate: string };
  datev: {
    consultantNumber: string;
    clientNumber: string;
    accountLength: string;
    revenue: RateRow[];
    intraCommunity: string;
    export: string;
    oss: string;
    bank: string;
    cash: string;
    shopClearing: string;
    paymentFees: string;
    inputTaxKeys: RateRow[];
    acquisitionTaxKeys: RateRow[];
    reverseChargeTaxKey: string;
  };
  retention: { documentsYears: string; recordsYears: string };
  categories: {
    key: string;
    type: BillingEntryType;
    name: Translated;
    account: string;
    deductiblePercent: string;
    active: boolean;
    /** Added on this page and not saved yet: its key and type can still be typed. */
    fresh: boolean;
  }[];
}

/** The plain accounts of `datev`, in the order the page shows them. */
export const DATEV_ACCOUNTS = [
  "intraCommunity",
  "export",
  "oss",
  "bank",
  "cash",
  "shopClearing",
  "paymentFees",
] as const;

/** The three values of `datev` that are kept by VAT rate. */
export const DATEV_RATE_RECORDS = [
  "revenue",
  "inputTaxKeys",
  "acquisitionTaxKeys",
] as const;

// --- From the settings to the form -----------------------------------------------

/** A rate of the API (700) as a field shows it (7). */
function rateInput(rate: number, language: BillingLanguage): string {
  return billingNumberInput(rate / 100, language);
}

/** The rows of a record by rate, lowest rate first. */
function rateRows(
  record: Record<string, string>,
  language: BillingLanguage,
): RateRow[] {
  return Object.entries(record)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([rate, value]) => ({
      rate: rateInput(Number(rate), language),
      value,
    }));
}

export function settingsFields(
  settings: BillingSettings,
  language: BillingLanguage,
): SettingsFields {
  const money = (cents: number) => billingMoneyInput(cents, language);
  return {
    vatRates: settings.vatRates.map((rate) => ({
      rate: rateInput(rate, language),
    })),
    defaultVatRate: rateInput(settings.defaultVatRate, language),
    cashAccounting: {
      since: settings.cashAccounting.since ?? "",
      until: settings.cashAccounting.until ?? "",
    },
    cashAccountingNote: {
      from: settings.cashAccountingNote.from,
      text: { ...settings.cashAccountingNote.text },
    },
    inputVatOnPaymentFrom: settings.inputVatOnPaymentFrom,
    smallInvoiceLimit: money(settings.smallInvoiceLimit),
    paymentTermDays: String(settings.paymentTermDays),
    bank: { ...settings.bank },
    texts: Object.fromEntries(
      BILLING_TEXT_KEYS.map((key) => [key, { ...settings.texts[key] }]),
    ) as Record<BillingTextKey, Translated>,
    reminders: settings.reminders.map((level) => ({
      afterDays: String(level.afterDays),
      fee: money(level.fee),
      payWithinDays: String(level.payWithinDays),
      title: { ...level.title },
      text: { ...level.text },
    })),
    vatReturn: {
      interval: settings.vatReturn.interval,
      dueDay: String(settings.vatReturn.dueDay),
      extensionMonths: String(settings.vatReturn.extensionMonths),
      remindDaysBefore: settings.vatReturn.remindDaysBefore.join(", "),
      reminderEmail: settings.vatReturn.reminderEmail ?? "",
      state: settings.vatReturn.state,
    },
    thresholds: {
      turnover: money(settings.thresholds.turnover),
      turnoverWarnPercent: String(settings.thresholds.turnoverWarnPercent),
      oss: money(settings.thresholds.oss),
      ossWarnPercent: String(settings.thresholds.ossWarnPercent),
    },
    oss: {
      active: settings.oss.active,
      since: settings.oss.since ?? "",
      rates: settings.oss.rates.map((row) => ({
        country: row.country,
        standard: rateInput(row.standard, language),
        reduced: row.reduced === null ? "" : rateInput(row.reduced, language),
      })),
    },
    paymentFees: {
      treatment: settings.paymentFees.treatment,
      vatRate: rateInput(settings.paymentFees.vatRate, language),
    },
    datev: {
      consultantNumber: settings.datev.consultantNumber,
      clientNumber: settings.datev.clientNumber,
      accountLength: String(settings.datev.accountLength),
      revenue: rateRows(settings.datev.revenue, language),
      intraCommunity: settings.datev.intraCommunity,
      export: settings.datev.export,
      oss: settings.datev.oss,
      bank: settings.datev.bank,
      cash: settings.datev.cash,
      shopClearing: settings.datev.shopClearing,
      paymentFees: settings.datev.paymentFees,
      inputTaxKeys: rateRows(settings.datev.inputTaxKeys, language),
      acquisitionTaxKeys: rateRows(settings.datev.acquisitionTaxKeys, language),
      reverseChargeTaxKey: settings.datev.reverseChargeTaxKey,
    },
    retention: {
      documentsYears: String(settings.retention.documentsYears),
      recordsYears: String(settings.retention.recordsYears),
    },
    categories: settings.categories.map((category) => ({
      key: category.key,
      type: category.type,
      name: { ...category.name },
      account: category.account,
      deductiblePercent: String(category.deductiblePercent),
      active: category.active,
      fresh: false,
    })),
  };
}

/** A category the admin adds: an expense that lowers the profit in full. */
export function newCategoryFields(): SettingsFields["categories"][number] {
  return {
    key: "",
    type: "expense",
    name: { de: "", en: "" },
    account: "",
    deductiblePercent: "100",
    active: true,
    fresh: true,
  };
}

/** A reminder level the admin adds: everything is still to be typed. */
export function newReminderFields(): SettingsFields["reminders"][number] {
  return {
    afterDays: "",
    fee: "",
    payWithinDays: "",
    title: { de: "", en: "" },
    text: { de: "", en: "" },
  };
}

// --- From the form to the settings -----------------------------------------------

const KEY = /^[a-z][a-z0-9_]{1,39}$/;
const ACCOUNT = /^\d{0,9}$/;
const STATE = /^[A-Z]{2}$/;

export function settingsSchema(rules: BillingRules, t: BillingText) {
  const c = t.common;
  const s = t.settings;

  /** Text that may be empty. */
  const free = (max: number) => z.string().trim().max(max, c.tooLong(max));
  const translated = z.object({
    de: free(SETTINGS_LIMITS.textMaxLength),
    en: free(SETTINGS_LIMITS.textMaxLength),
  });
  /** Percent as typed, to hundredths of a percent: 7 is 700. */
  const rate = rules
    .number({ min: 0, max: 100, decimals: 2 })
    .transform((value) => Math.round(value * 100));
  const optionalRate = rules
    .optionalNumber({ min: 0, max: 100, decimals: 2 })
    .transform((value) =>
      value === undefined ? null : Math.round(value * 100),
    );
  const amount = rules.cents({ max: SETTINGS_AMOUNT_MAX });
  const optionalDay = rules.optionalDay().transform((value) => value ?? null);
  const account = z.string().trim().regex(ACCOUNT, s.accountInvalid);

  /** Rows by rate to the record of the API; a rate named twice is said at its row. */
  const byRate = (value: z.ZodType<string, string>) =>
    z
      .array(z.object({ rate, value }))
      .superRefine((rows, context) => {
        const seen = new Set<number>();
        rows.forEach((row, index) => {
          if (seen.has(row.rate)) {
            context.addIssue({
              code: "custom",
              message: s.duplicateRate,
              path: [index, "rate"],
            });
          }
          seen.add(row.rate);
        });
      })
      .transform((rows) =>
        Object.fromEntries(rows.map((row) => [String(row.rate), row.value])),
      );

  const remindDays = z.string().transform((value, context) => {
    const parts = value.split(/[\s,;]+/).filter((part) => part !== "");
    const days = parts.map((part) => (/^\d+$/.test(part) ? Number(part) : -1));
    if (days.length > 5 || days.some((day) => day < 0 || day > 60)) {
      context.addIssue({ code: "custom", message: s.remindDaysInvalid });
      return z.NEVER;
    }
    return days;
  });

  return z
    .object({
      vatRates: z
        .array(z.object({ rate }))
        .transform((rows) => rows.map((row) => row.rate)),
      defaultVatRate: rate,
      cashAccounting: z.object({ since: optionalDay, until: optionalDay }),
      cashAccountingNote: z.object({ from: rules.day(), text: translated }),
      inputVatOnPaymentFrom: rules.day(),
      smallInvoiceLimit: amount,
      paymentTermDays: rules.int({ min: 0, max: 365 }),
      bank: z.object({
        accountHolder: free(140),
        iban: free(42),
        bic: free(11),
        bankName: free(140),
      }),
      texts: z.object(
        Object.fromEntries(
          BILLING_TEXT_KEYS.map((key) => [key, translated]),
        ) as Record<BillingTextKey, typeof translated>,
      ),
      reminders: z.array(
        z.object({
          afterDays: rules.int({ min: 0, max: 365 }),
          fee: amount,
          payWithinDays: rules.int({ min: 1, max: 90 }),
          title: translated,
          text: translated,
        }),
      ),
      vatReturn: z.object({
        interval: z.enum(BILLING_VAT_INTERVALS),
        dueDay: rules.int({ min: 1, max: 28 }),
        extensionMonths: rules.int({ min: 0, max: 1 }),
        remindDaysBefore: remindDays,
        reminderEmail: rules.email().transform((value) => value ?? null),
        state: z
          .string()
          .trim()
          .transform((value) => value.toUpperCase())
          .refine((value) => STATE.test(value), s.stateInvalid),
      }),
      thresholds: z.object({
        turnover: amount,
        turnoverWarnPercent: rules.int({ min: 1, max: 100 }),
        oss: amount,
        ossWarnPercent: rules.int({ min: 1, max: 100 }),
      }),
      oss: z.object({
        active: z.boolean(),
        since: optionalDay,
        rates: z.array(
          z.object({
            country: rules.country(),
            standard: rate,
            reduced: optionalRate,
          }),
        ),
      }),
      paymentFees: z.object({
        treatment: z.enum(BILLING_PAYMENT_FEE_TREATMENTS),
        vatRate: rate,
      }),
      datev: z.object({
        consultantNumber: free(7),
        clientNumber: free(5),
        accountLength: rules.int({ min: 4, max: 8 }),
        revenue: byRate(account),
        intraCommunity: account,
        export: account,
        oss: account,
        bank: account,
        cash: account,
        shopClearing: account,
        paymentFees: account,
        inputTaxKeys: byRate(free(4)),
        acquisitionTaxKeys: byRate(free(4)),
        reverseChargeTaxKey: free(4),
      }),
      retention: z.object({
        documentsYears: rules.int({ min: 1, max: 30 }),
        recordsYears: rules.int({ min: 1, max: 30 }),
      }),
      categories: z
        .array(
          z.object({
            key: z.string().regex(KEY, s.keyInvalid),
            type: z.enum(["expense", "income"]),
            name: translated,
            account,
            deductiblePercent: rules.int({ min: 0, max: 100 }),
            active: z.boolean(),
            fresh: z.boolean(),
          }),
        )
        .superRefine((rows, context) => {
          const seen = new Set<string>();
          rows.forEach((row, index) => {
            if (seen.has(row.key)) {
              context.addIssue({
                code: "custom",
                message: s.keyTaken,
                path: [index, "key"],
              });
            }
            seen.add(row.key);
          });
        })
        // `fresh` is the page's own: the API does not know it.
        .transform((rows) => rows.map(({ fresh: _fresh, ...row }) => row)),
    })
    .superRefine((settings, context) => {
      if (!settings.vatRates.includes(settings.defaultVatRate)) {
        context.addIssue({
          code: "custom",
          message: s.defaultNotARate,
          path: ["defaultVatRate"],
        });
      }
    });
}

type SettingsSchema = ReturnType<typeof settingsSchema>;
/** What the form holds: the shape of `SettingsFields`. */
export type SettingsInput = z.input<SettingsSchema>;
/** What the rule makes of it: the settings object of the API. */
export type SettingsOutput = z.output<SettingsSchema>;

/**
 * Where the form shows a field the API names by another path: a rate of a
 * list is a row with one field, a value by rate is the row of that rate,
 * and the days of the reminders are one field.
 */
export function settingsAliases(
  values: SettingsFields,
  language: BillingLanguage,
): Record<string, string> {
  const aliases: Record<string, string> = {};
  values.vatRates.forEach((_, index) => {
    aliases[`vatRates.${index}`] = `vatRates.${index}.rate`;
  });
  for (let index = 0; index < 5; index += 1) {
    aliases[`vatReturn.remindDaysBefore.${index}`] =
      "vatReturn.remindDaysBefore";
  }
  for (const record of DATEV_RATE_RECORDS) {
    values.datev[record].forEach((row, index) => {
      const percent = parseBillingNumber(row.rate, language, 2);
      if (percent === null) return;
      aliases[`datev.${record}.${Math.round(percent * 100)}`] =
        `datev.${record}.${index}.value`;
    });
  }
  return aliases;
}
