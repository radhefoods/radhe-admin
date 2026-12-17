// The settings of billing (40, section 2): the defaults the API has in its
// code, and the strict check of `PUT /billing/settings`.

import { z } from "zod";
import type {
  BillingCategory,
  BillingSettings,
} from "../../src/lib/api/types/index.ts";
import { validationFailed } from "../http.ts";

/** The member states of the EU, by their two-letter code. */
export const EU_COUNTRIES = [
  "AT",
  "BE",
  "BG",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "HU",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
] as const;

export const isEuCountry = (code: string) =>
  (EU_COUNTRIES as readonly string[]).includes(code);

/** The categories that the reports count by themselves: they stay active. */
export const SYSTEM_CATEGORIES = ["payment_fees", "vat_payment", "vat_refund"];

const category = (
  key: string,
  type: "income" | "expense",
  de: string,
  en: string,
  account: string,
  deductiblePercent = 100,
): BillingCategory => ({
  key,
  type,
  name: { de, en },
  account,
  deductiblePercent,
  active: true,
});

/** A fresh copy of the defaults: every database gets its own. */
export function defaultBillingSettings(): BillingSettings {
  return {
    vatRates: [700, 1900, 0],
    defaultVatRate: 700,
    cashAccounting: { since: "2026-10-01", until: null },
    cashAccountingNote: {
      from: "2028-01-01",
      text: {
        de: "Versteuerung nach vereinnahmten Entgelten",
        en: "Versteuerung nach vereinnahmten Entgelten (VAT accounted for on payments received)",
      },
    },
    inputVatOnPaymentFrom: "2028-01-01",
    smallInvoiceLimit: 25_000,
    paymentTermDays: 14,
    bank: { accountHolder: "", iban: "", bic: "", bankName: "" },
    texts: {
      invoiceIntro: {
        de: "Vielen Dank für Ihren Auftrag. Wir berechnen Ihnen wie folgt:",
        en: "Thank you for your order. We invoice you as follows:",
      },
      invoiceClosing: { de: "", en: "" },
      quoteIntro: {
        de: "Vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen an:",
        en: "Thank you for your enquiry. We are pleased to offer:",
      },
      quoteClosing: {
        de: "Dieses Angebot ist gültig bis {validUntil}.",
        en: "This quotation is valid until {validUntil}.",
      },
      deliveryNoteClosing: {
        de: "Bitte prüfen Sie die Ware bei Erhalt.",
        en: "Please check the goods on receipt.",
      },
      paymentTerms: {
        de: "Zahlbar ohne Abzug bis zum {dueDate}.",
        en: "Payable without deduction by {dueDate}.",
      },
      intraCommunity: {
        de: "Steuerfreie innergemeinschaftliche Lieferung gemäß § 4 Nr. 1 Buchst. b in Verbindung mit § 6a UStG.",
        en: "Tax-free intra-Community supply (§ 4 no. 1 b and § 6a of the German VAT Act).",
      },
      export: {
        de: "Steuerfreie Ausfuhrlieferung gemäß § 4 Nr. 1 Buchst. a in Verbindung mit § 6 UStG.",
        en: "Tax-free export delivery (§ 4 no. 1 a and § 6 of the German VAT Act).",
      },
      oss: {
        de: "Die Lieferung unterliegt der Umsatzsteuer des Bestimmungslandes ({country}).",
        en: "This delivery is subject to the VAT of the country of destination ({country}).",
      },
      cancellation: {
        de: "Diese Stornorechnung hebt die Rechnung {number} vom {date} vollständig auf.",
        en: "This cancellation invoice cancels invoice {number} of {date} in full.",
      },
      correction: {
        de: "Diese Rechnungskorrektur berichtigt die Rechnung {number} vom {date}.",
        en: "This invoice correction amends invoice {number} of {date}.",
      },
    },
    reminders: [
      {
        afterDays: 7,
        fee: 0,
        payWithinDays: 7,
        title: { de: "Zahlungserinnerung", en: "Payment reminder" },
        text: {
          de: "Sicher haben Sie es nur übersehen: Die Rechnung {number} vom {date} ist noch offen. Bitte überweisen Sie den offenen Betrag bis zum {dueDate}.",
          en: "You have probably just overlooked it: invoice {number} of {date} is still open. Please pay the amount due by {dueDate}.",
        },
      },
      {
        afterDays: 21,
        fee: 0,
        payWithinDays: 7,
        title: { de: "1. Mahnung", en: "First reminder" },
        text: {
          de: "Leider haben wir zur Rechnung {number} vom {date} noch keine Zahlung erhalten. Bitte begleichen Sie den offenen Betrag bis zum {dueDate}.",
          en: "We have not yet received payment of invoice {number} of {date}. Please settle the amount due by {dueDate}.",
        },
      },
      {
        afterDays: 35,
        fee: 0,
        payWithinDays: 7,
        title: { de: "2. Mahnung", en: "Second reminder" },
        text: {
          de: "Die Rechnung {number} vom {date} ist trotz Mahnung noch offen. Bitte zahlen Sie den offenen Betrag bis spätestens {dueDate}.",
          en: "Invoice {number} of {date} is still open despite our reminder. Please pay the amount due by {dueDate} at the latest.",
        },
      },
    ],
    vatReturn: {
      interval: "quarter",
      dueDay: 10,
      extensionMonths: 0,
      remindDaysBefore: [10, 3],
      reminderEmail: null,
      state: "RP",
    },
    thresholds: {
      turnover: 80_000_000,
      turnoverWarnPercent: 90,
      oss: 1_000_000,
      ossWarnPercent: 80,
    },
    oss: { active: false, since: null, rates: [] },
    paymentFees: { treatment: "no_vat", vatRate: 1900 },
    datev: {
      consultantNumber: "",
      clientNumber: "",
      accountLength: 4,
      revenue: { "700": "8300", "1900": "8400", "0": "8200" },
      intraCommunity: "8125",
      export: "8120",
      oss: "8320",
      bank: "1200",
      cash: "1000",
      shopClearing: "1360",
      paymentFees: "4970",
      inputTaxKeys: { "700": "8", "1900": "9" },
      acquisitionTaxKeys: { "700": "18", "1900": "19" },
      reverseChargeTaxKey: "94",
    },
    retention: { documentsYears: 8, recordsYears: 10 },
    categories: [
      category("goods", "expense", "Wareneinkauf", "Goods purchased", "3200"),
      category("packaging", "expense", "Verpackung", "Packaging", "4710"),
      category(
        "shipping",
        "expense",
        "Versand und Fracht",
        "Shipping and freight",
        "4730",
      ),
      category(
        "payment_fees",
        "expense",
        "Gebühren Zahlungsanbieter",
        "Payment provider fees",
        "4970",
      ),
      category(
        "bank_fees",
        "expense",
        "Kontoführung und Bankgebühren",
        "Bank charges",
        "4970",
      ),
      category(
        "rent",
        "expense",
        "Miete und Lager",
        "Rent and storage",
        "4210",
      ),
      category(
        "utilities",
        "expense",
        "Strom, Gas, Wasser",
        "Electricity, gas, water",
        "4240",
      ),
      category("vehicle", "expense", "Fahrzeugkosten", "Vehicle costs", "4500"),
      category("marketing", "expense", "Werbung", "Advertising", "4600"),
      category(
        "software",
        "expense",
        "Software und IT",
        "Software and IT",
        "4806",
      ),
      category(
        "telecom",
        "expense",
        "Telefon und Internet",
        "Phone and internet",
        "4920",
      ),
      category("office", "expense", "Bürobedarf", "Office supplies", "4930"),
      category(
        "insurance",
        "expense",
        "Versicherungen und Beiträge",
        "Insurance and dues",
        "4360",
      ),
      category(
        "advice",
        "expense",
        "Steuerberatung und Buchführung",
        "Tax advice and bookkeeping",
        "4955",
      ),
      category("travel", "expense", "Reisekosten", "Travel", "4670"),
      category("meals", "expense", "Bewirtung", "Business meals", "4650", 70),
      category(
        "wages",
        "expense",
        "Löhne und Gehälter",
        "Wages and salaries",
        "4120",
      ),
      category(
        "customs",
        "expense",
        "Zölle und Einfuhrabgaben",
        "Customs and import duties",
        "3850",
      ),
      category(
        "vat_payment",
        "expense",
        "Umsatzsteuer-Zahlung an das Finanzamt",
        "VAT paid to the tax office",
        "1780",
      ),
      category(
        "other_expense",
        "expense",
        "Sonstige Ausgaben",
        "Other expenses",
        "4900",
      ),
      category(
        "vat_refund",
        "income",
        "Umsatzsteuer-Erstattung vom Finanzamt",
        "VAT refunded by the tax office",
        "1780",
      ),
      category(
        "interest",
        "income",
        "Zinserträge",
        "Interest received",
        "2650",
      ),
      category(
        "other_income",
        "income",
        "Sonstige Einnahmen",
        "Other income",
        "2700",
      ),
    ],
  };
}

// --- The check of a saved form -----------------------------------------------

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const day = z
  .string()
  .regex(DAY_PATTERN, { message: "must be a day, YYYY-MM-DD" });
const text = (max: number) => z.string().trim().max(max);
const translated = z.strictObject({ de: text(2000), en: text(2000) });
const rate = z.number().int().min(0).max(10_000);
const cents = z.number().int().min(0).max(100_000_000_000);
const account = z
  .string()
  .trim()
  .regex(/^\d{0,9}$/, { message: "must be an account number of digits" });

const categorySchema = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, {
    message: "must be a key like office_rent",
  }),
  type: z.enum(["income", "expense"]),
  name: translated,
  account: account.default(""),
  deductiblePercent: z.number().int().min(0).max(100).default(100),
  active: z.boolean().default(true),
});

const reminderLevelSchema = z.strictObject({
  afterDays: z.number().int().min(0).max(365),
  fee: cents,
  payWithinDays: z.number().int().min(1).max(90).default(7),
  title: translated,
  text: translated,
});

const ossRateSchema = z.strictObject({
  country: z.enum(EU_COUNTRIES).refine((code) => code !== "DE", {
    message: "Germany is not a country of destination",
  }),
  standard: rate,
  reduced: rate.nullable(),
});

const billingSettingsSchema = z.strictObject({
  vatRates: z.array(rate).min(1).max(8),
  defaultVatRate: rate,
  cashAccounting: z.strictObject({
    since: day.nullable(),
    until: day.nullable(),
  }),
  cashAccountingNote: z.strictObject({ from: day, text: translated }),
  inputVatOnPaymentFrom: day,
  smallInvoiceLimit: cents,
  paymentTermDays: z.number().int().min(0).max(365),
  bank: z.strictObject({
    accountHolder: text(140),
    iban: text(42),
    bic: text(11),
    bankName: text(140),
  }),
  texts: z.strictObject({
    invoiceIntro: translated,
    invoiceClosing: translated,
    quoteIntro: translated,
    quoteClosing: translated,
    deliveryNoteClosing: translated,
    paymentTerms: translated,
    intraCommunity: translated,
    export: translated,
    oss: translated,
    cancellation: translated,
    correction: translated,
  }),
  reminders: z.array(reminderLevelSchema).min(1).max(5),
  vatReturn: z.strictObject({
    interval: z.enum(["quarter", "month"]),
    dueDay: z.number().int().min(1).max(28),
    extensionMonths: z.number().int().min(0).max(1),
    remindDaysBefore: z.array(z.number().int().min(0).max(60)).max(5),
    reminderEmail: z.email().nullable(),
    state: z.string().regex(/^[A-Z]{2}$/),
  }),
  thresholds: z.strictObject({
    turnover: cents,
    turnoverWarnPercent: z.number().int().min(1).max(100),
    oss: cents,
    ossWarnPercent: z.number().int().min(1).max(100),
  }),
  oss: z.strictObject({
    active: z.boolean(),
    since: day.nullable(),
    rates: z.array(ossRateSchema).max(26),
  }),
  paymentFees: z.strictObject({
    treatment: z.enum(["no_vat", "reverse_charge"]),
    vatRate: rate,
  }),
  datev: z.strictObject({
    consultantNumber: text(7),
    clientNumber: text(5),
    accountLength: z.number().int().min(4).max(8),
    revenue: z.record(z.string().regex(/^\d+$/), account),
    intraCommunity: account,
    export: account,
    oss: account,
    bank: account,
    cash: account,
    shopClearing: account,
    paymentFees: account,
    inputTaxKeys: z.record(z.string().regex(/^\d+$/), text(4)),
    acquisitionTaxKeys: z.record(z.string().regex(/^\d+$/), text(4)),
    reverseChargeTaxKey: text(4),
  }),
  retention: z.strictObject({
    documentsYears: z.number().int().min(1).max(30),
    recordsYears: z.number().int().min(1).max(30),
  }),
  categories: z.array(categorySchema).min(1).max(80),
});

/**
 * Reads the whole form of the settings. An empty text is a value here (an
 * empty IBAN, an empty closing text), so the body is checked as it came,
 * not through the cleaning that drops empty strings elsewhere. A problem is
 * named by its dotted path: `bank.iban`, `reminders.0.afterDays`.
 */
export function parseBillingSettings(
  input: unknown,
  current: BillingSettings,
): BillingSettings {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw validationFailed([
      { field: "body", problems: ["The body must be an object."] },
    ]);
  }
  const result = billingSettingsSchema.safeParse(input);
  if (!result.success) {
    const byField = new Map<string, string[]>();
    for (const issue of result.error.issues) {
      if (issue.code === "unrecognized_keys") {
        for (const key of issue.keys) {
          const field = [...issue.path, key].join(".");
          byField.set(field, [`property ${key} should not exist`]);
        }
        continue;
      }
      const field = issue.path.join(".") || "body";
      byField.set(field, [...(byField.get(field) ?? []), issue.message]);
    }
    throw validationFailed(
      [...byField].map(([field, problems]) => ({ field, problems })),
    );
  }
  const next: BillingSettings = result.data;
  const refuse = (field: string, problem: string) =>
    validationFailed([{ field, problems: [problem] }]);

  if (!next.vatRates.includes(next.defaultVatRate)) {
    throw refuse("defaultVatRate", "must be one of vatRates");
  }
  const keys = next.categories.map((entry) => entry.key);
  if (new Set(keys).size !== keys.length) {
    throw refuse("categories", "every category needs a key of its own");
  }
  // Entries name their category by its key: a category is switched off,
  // never removed.
  for (const kept of current.categories) {
    if (!keys.includes(kept.key)) {
      throw refuse(
        "categories",
        `the category ${kept.key} cannot be removed: set it inactive instead`,
      );
    }
  }
  for (const key of SYSTEM_CATEGORIES) {
    const found = next.categories.find((entry) => entry.key === key);
    if (found && !found.active) {
      throw refuse("categories", `the category ${key} stays active`);
    }
  }
  const countries = next.oss.rates.map((entry) => entry.country);
  if (new Set(countries).size !== countries.length) {
    throw refuse("oss.rates", "one rate per country");
  }
  const { since, until } = next.cashAccounting;
  if (since && until && until < since) {
    throw refuse("cashAccounting.until", "until must not be before since");
  }
  return next;
}

/** The top-level keys whose value changed: what the audit log notes. */
export function changedKeys(
  before: BillingSettings,
  after: BillingSettings,
): string[] {
  return (Object.keys(after) as (keyof BillingSettings)[]).filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
}

/** Whether sales are taxed when they are paid (§ 20 UStG) on a day. */
export function isCashAccountingOn(
  settings: Pick<BillingSettings, "cashAccounting">,
  onDay: string,
): boolean {
  const { since, until } = settings.cashAccounting;
  if (!since || onDay < since) return false;
  return !until || onDay <= until;
}

export function needsCashAccountingNote(
  settings: Pick<BillingSettings, "cashAccounting" | "cashAccountingNote">,
  onDay: string,
): boolean {
  return (
    onDay >= settings.cashAccountingNote.from &&
    isCashAccountingOn(settings, onDay)
  );
}

/** Puts values into a text: `{dueDate}` becomes the day. */
export function fill(
  template: string,
  values: Record<string, string | undefined>,
): string {
  return template
    .replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole)
    .trim();
}
