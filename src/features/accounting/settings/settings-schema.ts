import { z } from "zod";
import {
  ACCOUNTING_SETTINGS_RULES,
  type AccountingChart,
  type AccountingCostOfGoodsMethod,
  type AccountingDatevAccounts,
  type AccountingFederalState,
  type AccountingInventoryOwnership,
  type AccountingMethod,
  type AccountingPaymentFeeSource,
  type AccountingSettings,
  type AccountingSettingsChange,
  type AccountingVatFilingFrequency,
  type AccountingVatMethod,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { centsToInput, rateToInput } from "@/lib/format/money";
import { zEuros, zInt, zOptionalText, zVatRate } from "@/lib/validation";
import { cents, rate, readable, text } from "../shared/format";

// The form of the accounting settings (38, section 18). It holds what a
// person types; the schema says what is wrong and makes the numbers the
// API wants (cents, hundredths of a percent). The fields are named as the
// API names them, so that a `400 VALIDATION_FAILED` lands on its field.
// Only what differs from the settings as they are is sent.

const RULES = ACCOUNTING_SETTINGS_RULES;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The accounts of `datev.accounts`, in the order the form shows them. */
export const DATEV_ACCOUNT_KEYS = [
  "revenueStandard",
  "revenueReduced",
  "revenueExempt",
  "bank",
  "cash",
  "transit",
  "receivables",
  "payables",
  "privateContribution",
  "privateWithdrawal",
  "paymentFees",
  "otherExpenses",
  "vatPayments",
  "tradeTax",
] as const satisfies readonly (keyof AccountingDatevAccounts)[];

export const DATEV_ACCOUNT_LABEL: Record<
  keyof AccountingDatevAccounts,
  string
> = {
  revenueStandard: "Revenue at the standard rate",
  revenueReduced: "Revenue at the reduced rate",
  revenueExempt: "Revenue free of VAT",
  bank: "Bank",
  cash: "Cash",
  transit: "Money on its way (Stripe, PayPal)",
  receivables: "Receivables",
  payables: "Payables",
  privateContribution: "Private contribution",
  privateWithdrawal: "Private withdrawal",
  paymentFees: "Payment fees",
  otherExpenses: "Other expenses",
  vatPayments: "Umsatzsteuer payments",
  tradeTax: "Gewerbesteuer payments",
};

const zAccount = z.string().trim().regex(RULES.account, "3 to 10 digits.");

/** Digits that may be left empty; empty is `null`, which removes the value. */
function zOptionalDigits(pattern: RegExp, message: string) {
  return z
    .string()
    .trim()
    .refine((value) => value === "" || pattern.test(value), message)
    .transform((value) => (value === "" ? null : value));
}

const zChoice = z.string().min(1, "Choose one.");

export const settingsSchema = z.object({
  validFrom: z.string().regex(DAY, "Choose the day the change counts from."),
  note: zOptionalText(RULES.noteMax),
  financialYearStartMonth: zInt({ min: 1, max: 12 }),
  accountingMethod: zChoice,
  vatMethod: zChoice,
  vatFilingFrequency: zChoice,
  vatPermanentExtension: z.boolean(),
  vatRates: z.object({ standard: zVatRate, reduced: zVatRate }),
  chart: zChoice,
  tradeTax: z.object({
    allowance: zEuros({ min: 0, max: RULES.allowanceMax }),
    baseRate: zVatRate,
    multiplier: zInt({ min: 0, max: RULES.multiplierMax }),
    municipality: z
      .string()
      .trim()
      .max(
        RULES.municipalityMax,
        `At most ${RULES.municipalityMax} characters.`,
      )
      .transform((value) => (value === "" ? null : value)),
  }),
  costOfGoods: zChoice,
  inventoryOwnership: zChoice,
  paymentFees: zChoice,
  extraction: z.object({ enabled: z.boolean() }),
  /** Empty: no state chosen. */
  federalState: z.string(),
  annualReturnsDue: z.object({
    month: zInt({ min: 1, max: 12 }),
    day: zInt({ min: 1, max: 31 }),
  }),
  datev: z.object({
    consultantNumber: zOptionalDigits(RULES.consultantNumber, "4 to 7 digits."),
    clientNumber: zOptionalDigits(RULES.clientNumber, "1 to 5 digits."),
    accountLength: zInt({
      min: RULES.accountLengthMin,
      max: RULES.accountLengthMax,
    }),
    accounts: z.object({
      revenueStandard: zAccount,
      revenueReduced: zAccount,
      revenueExempt: zAccount,
      bank: zAccount,
      cash: zAccount,
      transit: zAccount,
      receivables: zAccount,
      payables: zAccount,
      privateContribution: zAccount,
      privateWithdrawal: zAccount,
      paymentFees: zAccount,
      otherExpenses: zAccount,
      vatPayments: zAccount,
      tradeTax: zAccount,
    }),
  }),
  notifications: z.object({
    email: z.boolean(),
    emailTo: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || EMAIL.test(value),
        "Enter an email address, or leave it empty.",
      )
      .transform((value) => (value === "" ? null : value)),
  }),
});

export type SettingsFormValues = z.input<typeof settingsSchema>;
export type SettingsFormOutput = z.output<typeof settingsSchema>;

/** The settings as the form holds them: every number as text. A change counts from today unless another day is chosen. */
export function settingsDefaults(
  saved: AccountingSettings,
): SettingsFormValues {
  return {
    validFrom: berlinDay(),
    note: "",
    financialYearStartMonth: String(saved.financialYearStartMonth),
    accountingMethod: saved.accountingMethod,
    vatMethod: saved.vatMethod,
    vatFilingFrequency: saved.vatFilingFrequency,
    vatPermanentExtension: saved.vatPermanentExtension,
    vatRates: {
      standard: rateToInput(saved.vatRates.standard),
      reduced: rateToInput(saved.vatRates.reduced),
    },
    chart: saved.chart,
    tradeTax: {
      allowance: centsToInput(saved.tradeTax.allowance),
      baseRate: rateToInput(saved.tradeTax.baseRate),
      multiplier: String(saved.tradeTax.multiplier),
      municipality: saved.tradeTax.municipality ?? "",
    },
    costOfGoods: saved.costOfGoods,
    inventoryOwnership: saved.inventoryOwnership,
    paymentFees: saved.paymentFees,
    extraction: { enabled: saved.extraction.enabled },
    federalState: saved.federalState ?? "",
    annualReturnsDue: {
      month: String(saved.annualReturnsDue.month),
      day: String(saved.annualReturnsDue.day),
    },
    datev: {
      consultantNumber: saved.datev.consultantNumber ?? "",
      clientNumber: saved.datev.clientNumber ?? "",
      accountLength: String(saved.datev.accountLength),
      accounts: { ...saved.datev.accounts },
    },
    notifications: {
      email: saved.notifications.email,
      emailTo: saved.notifications.emailTo ?? "",
    },
  };
}

/** What `PATCH settings` takes besides the day and the note. */
export type SettingsPatch = Omit<
  AccountingSettingsChange,
  "validFrom" | "note"
>;

/**
 * What differs from the settings as they are: only that is sent. The
 * selects offer what the API lists, so their values are the API's own.
 */
export function changeOf(
  values: SettingsFormOutput,
  saved: AccountingSettings,
): SettingsPatch {
  const change: SettingsPatch = {};

  if (values.financialYearStartMonth !== saved.financialYearStartMonth) {
    change.financialYearStartMonth = values.financialYearStartMonth;
  }
  if (values.accountingMethod !== saved.accountingMethod) {
    change.accountingMethod = values.accountingMethod as AccountingMethod;
  }
  if (values.vatMethod !== saved.vatMethod) {
    change.vatMethod = values.vatMethod as AccountingVatMethod;
  }
  if (values.vatFilingFrequency !== saved.vatFilingFrequency) {
    change.vatFilingFrequency =
      values.vatFilingFrequency as AccountingVatFilingFrequency;
  }
  if (values.vatPermanentExtension !== saved.vatPermanentExtension) {
    change.vatPermanentExtension = values.vatPermanentExtension;
  }

  const vatRates: NonNullable<SettingsPatch["vatRates"]> = {};
  if (values.vatRates.standard !== saved.vatRates.standard) {
    vatRates.standard = values.vatRates.standard;
  }
  if (values.vatRates.reduced !== saved.vatRates.reduced) {
    vatRates.reduced = values.vatRates.reduced;
  }
  if (Object.keys(vatRates).length > 0) change.vatRates = vatRates;

  const chartChanged = values.chart !== saved.chart;
  if (chartChanged) change.chart = values.chart as AccountingChart;

  const tradeTax: NonNullable<SettingsPatch["tradeTax"]> = {};
  if (values.tradeTax.allowance !== saved.tradeTax.allowance) {
    tradeTax.allowance = values.tradeTax.allowance;
  }
  if (values.tradeTax.baseRate !== saved.tradeTax.baseRate) {
    tradeTax.baseRate = values.tradeTax.baseRate;
  }
  if (values.tradeTax.multiplier !== saved.tradeTax.multiplier) {
    tradeTax.multiplier = values.tradeTax.multiplier;
  }
  if (values.tradeTax.municipality !== saved.tradeTax.municipality) {
    tradeTax.municipality = values.tradeTax.municipality;
  }
  if (Object.keys(tradeTax).length > 0) change.tradeTax = tradeTax;

  if (values.costOfGoods !== saved.costOfGoods) {
    change.costOfGoods = values.costOfGoods as AccountingCostOfGoodsMethod;
  }
  if (values.inventoryOwnership !== saved.inventoryOwnership) {
    change.inventoryOwnership =
      values.inventoryOwnership as AccountingInventoryOwnership;
  }
  if (values.paymentFees !== saved.paymentFees) {
    change.paymentFees = values.paymentFees as AccountingPaymentFeeSource;
  }
  if (values.extraction.enabled !== saved.extraction.enabled) {
    change.extraction = { enabled: values.extraction.enabled };
  }

  const federalState = values.federalState === "" ? null : values.federalState;
  if (federalState !== saved.federalState) {
    change.federalState = federalState as AccountingFederalState | null;
  }

  // Both together, as the API asks.
  if (
    values.annualReturnsDue.month !== saved.annualReturnsDue.month ||
    values.annualReturnsDue.day !== saved.annualReturnsDue.day
  ) {
    change.annualReturnsDue = {
      month: values.annualReturnsDue.month,
      day: values.annualReturnsDue.day,
    };
  }

  const datev: NonNullable<SettingsPatch["datev"]> = {};
  if (values.datev.consultantNumber !== saved.datev.consultantNumber) {
    datev.consultantNumber = values.datev.consultantNumber;
  }
  if (values.datev.clientNumber !== saved.datev.clientNumber) {
    datev.clientNumber = values.datev.clientNumber;
  }
  if (values.datev.accountLength !== saved.datev.accountLength) {
    datev.accountLength = values.datev.accountLength;
  }
  const accounts: Partial<AccountingDatevAccounts> = {};
  for (const key of DATEV_ACCOUNT_KEYS) {
    if (values.datev.accounts[key] !== saved.datev.accounts[key]) {
      accounts[key] = values.datev.accounts[key];
    }
  }
  if (Object.keys(accounts).length > 0) {
    // A new chart brings its own accounts unless accounts are sent with it:
    // with a new chart, all fourteen go as they stand in the form.
    datev.accounts = chartChanged ? { ...values.datev.accounts } : accounts;
  }
  if (Object.keys(datev).length > 0) change.datev = datev;

  const notifications: NonNullable<SettingsPatch["notifications"]> = {};
  if (values.notifications.email !== saved.notifications.email) {
    notifications.email = values.notifications.email;
  }
  if (values.notifications.emailTo !== saved.notifications.emailTo) {
    notifications.emailTo = values.notifications.emailTo;
  }
  if (Object.keys(notifications).length > 0) {
    change.notifications = notifications;
  }

  return change;
}

// --- The values in words --------------------------------------------------------

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** `1` is January; a number that is no month is printed as it is. */
export function monthName(month: number): string {
  return MONTHS[month - 1] ?? String(month);
}

export const METHOD_LABEL: Record<AccountingMethod, string> = {
  euer: "EÜR (Einnahmenüberschussrechnung)",
  bilanz: "Bilanz",
};

export const VAT_METHOD_LABEL: Record<AccountingVatMethod, string> = {
  ist: "Istversteuerung: when the customer paid",
  soll: "Sollversteuerung: when the invoice is issued",
};

export const FILING_LABEL: Record<AccountingVatFilingFrequency, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

export const CHART_LABEL: Record<AccountingChart, string> = {
  skr03: "SKR03",
  skr04: "SKR04",
};

export const COST_OF_GOODS_LABEL: Record<AccountingCostOfGoodsMethod, string> =
  {
    order_costs: "The buying price of the goods of the orders sold",
    inventory_change: "Opening stock plus purchases less closing stock",
  };

export const PAYMENT_FEES_LABEL: Record<AccountingPaymentFeeSource, string> = {
  from_orders: "From the orders: the fee of every payment",
  from_documents: "From the uploaded statements of the provider",
};

export const OWNERSHIP_LABEL: Record<AccountingInventoryOwnership, string> = {
  supplier: "The fulfilment supplier",
  own: "The business",
};

export const FEDERAL_STATE_LABEL: Record<AccountingFederalState, string> = {
  BW: "Baden-Württemberg",
  BY: "Bayern",
  BE: "Berlin",
  BB: "Brandenburg",
  HB: "Bremen",
  HH: "Hamburg",
  HE: "Hessen",
  MV: "Mecklenburg-Vorpommern",
  NI: "Niedersachsen",
  NW: "Nordrhein-Westfalen",
  RP: "Rheinland-Pfalz",
  SL: "Saarland",
  SN: "Sachsen",
  ST: "Sachsen-Anhalt",
  SH: "Schleswig-Holstein",
  TH: "Thüringen",
};

/** The label of a value of the API; one the panel does not know is made readable. */
export function labelOf(table: Record<string, string>, value: string): string {
  return (
    (table as Record<string, string | undefined>)[value] ?? readable(value)
  );
}

/** One version of the settings as rows of label and value, printed as the API gave them. */
export function settingsRows(
  settings: AccountingSettings,
): { label: string; value: string }[] {
  const yesNo = (value: boolean) => (value ? "Yes" : "No");
  return [
    { label: "Kind of business", value: readable(settings.businessType) },
    { label: "Currency", value: settings.currency },
    {
      label: "Financial year begins in",
      value: monthName(settings.financialYearStartMonth),
    },
    {
      label: "Accounting method",
      value: labelOf(METHOD_LABEL, settings.accountingMethod),
    },
    {
      label: "Umsatzsteuer counts",
      value: labelOf(VAT_METHOD_LABEL, settings.vatMethod),
    },
    {
      label: "Umsatzsteuer advance returns",
      value: labelOf(FILING_LABEL, settings.vatFilingFrequency),
    },
    {
      label: "Dauerfristverlängerung",
      value: yesNo(settings.vatPermanentExtension),
    },
    { label: "Standard VAT rate", value: rate(settings.vatRates.standard) },
    { label: "Reduced VAT rate", value: rate(settings.vatRates.reduced) },
    {
      label: "Annual returns due",
      value: `${settings.annualReturnsDue.day} ${monthName(settings.annualReturnsDue.month)} of the year after`,
    },
    {
      label: "State for public holidays",
      value: settings.federalState
        ? labelOf(FEDERAL_STATE_LABEL, settings.federalState)
        : text(settings.federalState),
    },
    {
      label: "Gewerbesteuer: Freibetrag",
      value: cents(settings.tradeTax.allowance),
    },
    {
      label: "Gewerbesteuer: Steuermesszahl",
      value: rate(settings.tradeTax.baseRate),
    },
    {
      label: "Gewerbesteuer: Hebesatz",
      value: `${settings.tradeTax.multiplier} %`,
    },
    {
      label: "Gewerbesteuer: municipality",
      value: text(settings.tradeTax.municipality),
    },
    {
      label: "Cost of goods",
      value: labelOf(COST_OF_GOODS_LABEL, settings.costOfGoods),
    },
    {
      label: "Payment fees",
      value: labelOf(PAYMENT_FEES_LABEL, settings.paymentFees),
    },
    {
      label: "The stock belongs to",
      value: labelOf(OWNERSHIP_LABEL, settings.inventoryOwnership),
    },
    {
      label: "Stock is valued at",
      value: readable(settings.inventoryValuation),
    },
    {
      label: "VAT of the delivery fee is split",
      value: readable(settings.deliveryVatAllocation),
    },
    {
      label: "Uploaded files are read",
      value: yesNo(settings.extraction.enabled),
    },
    { label: "Chart of accounts", value: labelOf(CHART_LABEL, settings.chart) },
    {
      label: "DATEV: Beraternummer",
      value: text(settings.datev.consultantNumber),
    },
    {
      label: "DATEV: Mandantennummer",
      value: text(settings.datev.clientNumber),
    },
    {
      label: "DATEV: digits of an account",
      value: String(settings.datev.accountLength),
    },
    ...DATEV_ACCOUNT_KEYS.map((key) => ({
      label: `Account: ${DATEV_ACCOUNT_LABEL[key]}`,
      value: text(settings.datev.accounts[key]),
    })),
    {
      label: "Email about deadlines",
      value: yesNo(settings.notifications.email),
    },
    {
      label: "Email address for deadlines",
      value: text(settings.notifications.emailTo),
    },
  ];
}
