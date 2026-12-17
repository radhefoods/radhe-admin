import { berlinParts } from "@/lib/format/dates";
import type { BillingLanguage } from "./language";

// How the area prints what the API answers. Nothing is worked out here:
// cents become euros, a day becomes a date, a rate becomes a percentage,
// each written the way the language of the interface writes it.

const MINUS = "−";
const DASH = "—";

const MONTHS = {
  en: [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ],
  de: [
    "Jan.",
    "Feb.",
    "März",
    "Apr.",
    "Mai",
    "Juni",
    "Juli",
    "Aug.",
    "Sep.",
    "Okt.",
    "Nov.",
    "Dez.",
  ],
} as const;

const pad = (value: number) => String(value).padStart(2, "0");

function group(digits: string, separator: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

/** Whole cents, digit by digit: `€1,234.50` in English, `1.234,50 €` in German. */
export function billingMoney(
  cents: number | null | undefined,
  language: BillingLanguage,
): string {
  if (cents === null || cents === undefined || !Number.isSafeInteger(cents)) {
    return DASH;
  }
  const negative = cents < 0;
  const absolute = Math.abs(cents).toString().padStart(3, "0");
  const euros = absolute.slice(0, -2);
  const rest = absolute.slice(-2);
  const sign = negative ? MINUS : "";
  return language === "de"
    ? `${sign}${group(euros, ".")},${rest} €`
    : `${sign}€${group(euros, ",")}.${rest}`;
}

/** Whole euros as the tax form asks for them: `1.234 €`, `€1,234`. */
export function billingEuros(
  euros: number | null | undefined,
  language: BillingLanguage,
): string {
  if (euros === null || euros === undefined || !Number.isSafeInteger(euros)) {
    return DASH;
  }
  const sign = euros < 0 ? MINUS : "";
  const digits = Math.abs(euros).toString();
  return language === "de"
    ? `${sign}${group(digits, ".")} €`
    : `${sign}€${group(digits, ",")}`;
}

/** A number with up to three decimals (a quantity), without trailing zeros. */
export function billingNumber(
  value: number | null | undefined,
  language: BillingLanguage,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return DASH;
  }
  const [whole = "0", fraction = ""] = Math.abs(value)
    .toFixed(3)
    .replace(/0+$/, "")
    .replace(/\.$/, "")
    .split(".");
  const sign = value < 0 ? MINUS : "";
  const [thousands, decimal] = language === "de" ? [".", ","] : [",", "."];
  return `${sign}${group(whole, thousands)}${fraction ? `${decimal}${fraction}` : ""}`;
}

/** Hundredths of a percent: `700` is `7 %`, `1070` is `10.7 %` or `10,7 %`. */
export function billingRate(
  rate: number | null | undefined,
  language: BillingLanguage,
): string {
  if (rate === null || rate === undefined || !Number.isSafeInteger(rate)) {
    return DASH;
  }
  const text = Math.abs(rate).toString().padStart(3, "0");
  const fraction = text.slice(-2).replace(/0+$/, "");
  const decimal = language === "de" ? "," : ".";
  return `${text.slice(0, -2)}${fraction ? `${decimal}${fraction}` : ""} %`;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/** A day of the API (`2026-12-17`): `17 Dec 2026` or `17.12.2026`. */
export function billingDay(
  day: string | null | undefined,
  language: BillingLanguage,
): string {
  const match = day ? DAY.exec(day) : null;
  if (!match) return DASH;
  const [year, month, date] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  if (month < 1 || month > 12) return DASH;
  return language === "de"
    ? `${pad(date)}.${pad(month)}.${year}`
    : `${date} ${MONTHS.en[month - 1]} ${year}`;
}

/** A month of the API (`2026-11`): `Nov 2026`. */
export function billingMonth(
  month: string | null | undefined,
  language: BillingLanguage,
): string {
  const match = month ? /^(\d{4})-(\d{2})$/.exec(month) : null;
  if (!match) return month ?? DASH;
  const index = Number(match[2]) - 1;
  const name = MONTHS[language][index];
  return name ? `${name} ${match[1]}` : (month ?? DASH);
}

/** A moment of the API in German time: `17 Dec 2026, 14:05` or `17.12.2026, 14:05`. */
export function billingDateTime(
  value: string | null | undefined,
  language: BillingLanguage,
): string {
  if (!value || Number.isNaN(Date.parse(value))) return DASH;
  const p = berlinParts(value);
  const day = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  return `${billingDay(day, language)}, ${pad(p.hour)}:${pad(p.minute)}`;
}

/** The size of a file: `12 KB`, `1.4 MB`. */
export function billingFileSize(
  bytes: number | null | undefined,
  language: BillingLanguage,
): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return DASH;
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const megabytes = (bytes / (1024 * 1024)).toFixed(1);
  return `${language === "de" ? megabytes.replace(".", ",") : megabytes} MB`;
}

/** The value of a euro field for an amount: `19.90`, in German `19,90`. */
export function billingMoneyInput(
  cents: number | null | undefined,
  language: BillingLanguage,
): string {
  if (cents === null || cents === undefined || !Number.isSafeInteger(cents)) {
    return "";
  }
  const negative = cents < 0;
  const absolute = Math.abs(cents).toString().padStart(3, "0");
  const decimal = language === "de" ? "," : ".";
  return `${negative ? "-" : ""}${absolute.slice(0, -2)}${decimal}${absolute.slice(-2)}`;
}

/** Everything above, bound to one language. */
export interface BillingFormat {
  money: (cents: number | null | undefined) => string;
  euros: (euros: number | null | undefined) => string;
  number: (value: number | null | undefined) => string;
  rate: (rate: number | null | undefined) => string;
  day: (day: string | null | undefined) => string;
  month: (month: string | null | undefined) => string;
  dateTime: (value: string | null | undefined) => string;
  fileSize: (bytes: number | null | undefined) => string;
  moneyInput: (cents: number | null | undefined) => string;
}

export function billingFormat(language: BillingLanguage): BillingFormat {
  return {
    money: (cents) => billingMoney(cents, language),
    euros: (euros) => billingEuros(euros, language),
    number: (value) => billingNumber(value, language),
    rate: (rate) => billingRate(rate, language),
    day: (day) => billingDay(day, language),
    month: (month) => billingMonth(month, language),
    dateTime: (value) => billingDateTime(value, language),
    fileSize: (bytes) => billingFileSize(bytes, language),
    moneyInput: (cents) => billingMoneyInput(cents, language),
  };
}

export const BILLING_FORMATS: Record<BillingLanguage, BillingFormat> = {
  en: billingFormat("en"),
  de: billingFormat("de"),
};
