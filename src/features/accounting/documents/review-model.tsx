// The review screen of one document (38, Invoices & Documents): what its
// form holds, how that becomes the body of `PATCH documents/{id}`, and the
// words for its fields. Nothing here works an amount out: what a person
// types is read into whole cents, and the checks of the API say when net,
// VAT and gross do not agree.

import { get, type UseFormReturn } from "react-hook-form";
import { z } from "zod";
import {
  ACCOUNTING_DOCUMENT_CHANNELS,
  ACCOUNTING_DOCUMENT_KINDS,
  ACCOUNTING_DOCUMENT_RULES,
  ACCOUNTING_TREATMENTS,
  type AccountingDocumentChangeValue,
  type AccountingDocumentDetail,
  type AccountingDocumentLine,
  type AccountingDocumentLineInput,
  type AccountingDocumentUpdateInput,
  type Cents,
} from "@/lib/api/types";
import {
  centsToInput,
  parseEuros,
  parseVatRate,
  rateToInput,
} from "@/lib/format/money";
import { DASH, cents, day, rate, readable } from "../shared/format";

const RULES = ACCOUNTING_DOCUMENT_RULES;

// --- What a person types ------------------------------------------------------

/** An amount as a person types it, also below zero: `-12,50` is `-1250`. */
export function parseSignedEuros(input: string): Cents | null {
  const text = input.trim();
  const negative = /^[-−]/.test(text);
  const amount = parseEuros(negative ? text.slice(1) : text);
  if (amount === null || amount > RULES.centsMax) return null;
  return negative && amount !== 0 ? -amount : amount;
}

/** A quantity: `2`, `1.5`, `1,5`. */
function parseDecimal(input: string): number | null {
  const text = input.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** A share in percent, 0 to 100, two decimals at most. */
function parsePercent(input: string): number | null {
  const text = input.replace(/[\s%]/g, "").replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return value <= RULES.percentMax ? value : null;
}

/**
 * The price of one unit, typed in euros with as many decimals as the
 * invoice prints (`1.2345`), as cents that may carry decimals. Read digit
 * by digit: the decimal point moves two places.
 */
function parseUnitPrice(input: string): number | null {
  const text = input.replace(/[\s€]/g, "").replace(",", ".");
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = (match[3] ?? "").padEnd(2, "0");
  const value = Number(
    `${match[1] ?? ""}${match[2] ?? ""}${fraction.slice(0, 2)}.${fraction.slice(2) || "0"}`,
  );
  return Number.isFinite(value) ? value : null;
}

/** The price of one unit as its input shows it: `123.45` cents is `1.2345`. */
function unitPriceToInput(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "";
  if (Number.isSafeInteger(value)) return centsToInput(value);
  const [whole = "0", fraction = ""] = Math.abs(value).toFixed(6).split(".");
  const padded = whole.padStart(3, "0");
  const decimals = `${padded.slice(-2)}${fraction}`
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return `${value < 0 ? "-" : ""}${padded.slice(0, -2)}.${decimals}`;
}

function numberToInput(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "" : String(value);
}

// --- The rules of the form (the DTOs of the API) -------------------------------

const AMOUNT_WRONG = "This is not an amount. Example: 19.99";
const PERCENT_WRONG = "A share in percent, 0 to 100. Example: 50";

function atMost(max: number): string {
  return `At most ${max} characters.`;
}

/** A number that must be typed. */
function requiredNumber(
  parse: (text: string) => number | null,
  empty: string,
  wrong: string,
) {
  return z.string().transform((value, context) => {
    const parsed = value.trim() === "" ? null : parse(value);
    if (parsed === null) {
      context.addIssue({
        code: "custom",
        message: value.trim() === "" ? empty : wrong,
      });
      return z.NEVER;
    }
    return parsed;
  });
}

/** A number that may stay empty (`null`). */
function optionalNumber(parse: (text: string) => number | null, wrong: string) {
  return z.string().transform((value, context) => {
    if (value.trim() === "") return null;
    const parsed = parse(value);
    if (parsed === null) {
      context.addIssue({ code: "custom", message: wrong });
      return z.NEVER;
    }
    return parsed;
  });
}

/** A text that may stay empty; empty is `null`, which empties the field of the API. */
function nullableText(max: number) {
  return z
    .string()
    .trim()
    .max(max, atMost(max))
    .transform((value) => (value === "" ? null : value));
}

/** A calendar day of a date input; empty is `null`. */
const nullableDay = z.string().transform((value, context) => {
  if (value === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    context.addIssue({ code: "custom", message: "Choose a day." });
    return z.NEVER;
  }
  return value;
});

const lineSchema = z.object({
  /** The id of a line the document has; empty for a new line. */
  lineId: z.string(),
  description: z
    .string()
    .trim()
    .max(RULES.lineDescriptionMax, atMost(RULES.lineDescriptionMax)),
  quantity: optionalNumber(parseDecimal, "A number, such as 2 or 1.5."),
  unit: z.string().trim().max(RULES.lineUnitMax, atMost(RULES.lineUnitMax)),
  unitPrice: optionalNumber(
    parseUnitPrice,
    "A price in euros, such as 1.2345.",
  ),
  discount: optionalNumber(parseSignedEuros, AMOUNT_WRONG),
  net: requiredNumber(parseSignedEuros, "Enter the net amount.", AMOUNT_WRONG),
  vatRate: requiredNumber(
    parseVatRate,
    "Enter the VAT rate in percent.",
    "A rate in percent, 0 to 100. Example: 7",
  ),
  vat: optionalNumber(parseSignedEuros, AMOUNT_WRONG),
  gross: optionalNumber(parseSignedEuros, AMOUNT_WRONG),
  /** One of the treatments of the API; empty: as the category says. */
  treatment: z.string(),
  deductiblePercent: optionalNumber(parsePercent, PERCENT_WRONG),
  businessPercent: optionalNumber(parsePercent, PERCENT_WRONG),
});

const TOTAL_KEYS = ["net", "vat", "gross"] as const;
export type TotalKey = (typeof TOTAL_KEYS)[number];

export const reviewSchema = z
  .object({
    kind: z.string(),
    channel: z.string(),
    paidPrivately: z.boolean(),
    recurring: z.boolean(),
    /** Order numbers of the shop, separated by commas or spaces. */
    orderNumbers: z.string().transform((value, context) => {
      const numbers = value
        .split(/[\s,;]+/)
        .map((entry) => entry.trim())
        .filter((entry) => entry !== "");
      if (numbers.length > RULES.orderNumbersMax) {
        context.addIssue({
          code: "custom",
          message: `At most ${RULES.orderNumbersMax} order numbers.`,
        });
        return z.NEVER;
      }
      if (numbers.some((entry) => entry.length > RULES.orderNumberMax)) {
        context.addIssue({
          code: "custom",
          message: `An order number has at most ${RULES.orderNumberMax} characters.`,
        });
        return z.NEVER;
      }
      return numbers;
    }),
    note: z.string().trim().max(RULES.noteMax, atMost(RULES.noteMax)),
    party: z.object({
      name: nullableText(RULES.partyNameMax),
      /** One line of the address per line of the field. */
      addressLines: z.string().transform((value, context) => {
        const lines = value
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== "");
        if (lines.length > RULES.addressLinesMax) {
          context.addIssue({
            code: "custom",
            message: `At most ${RULES.addressLinesMax} lines.`,
          });
          return z.NEVER;
        }
        if (lines.some((line) => line.length > RULES.addressLineMax)) {
          context.addIssue({
            code: "custom",
            message: `A line has at most ${RULES.addressLineMax} characters.`,
          });
          return z.NEVER;
        }
        return lines.length === 0 ? null : lines;
      }),
      taxNumber: nullableText(RULES.taxNumberMax),
      vatId: nullableText(RULES.vatIdMax),
      iban: nullableText(RULES.ibanMax),
      bic: nullableText(RULES.bicMax),
      bankName: nullableText(RULES.bankNameMax),
    }),
    invoiceNumber: nullableText(RULES.invoiceNumberMax),
    invoiceDate: nullableDay,
    deliveryDate: nullableDay,
    serviceFrom: nullableDay,
    serviceTo: nullableDay,
    dueDate: nullableDay,
    paymentReference: nullableText(RULES.paymentReferenceMax),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/, "Three letters, such as EUR.")
      .transform((value) => value.toUpperCase()),
    lines: z
      .array(lineSchema)
      .max(RULES.linesMax, `At most ${RULES.linesMax} lines.`),
    /** As printed on the invoice: all three, or none (the API then takes the sums of the lines). */
    totals: z.object({
      net: optionalNumber(parseSignedEuros, AMOUNT_WRONG),
      vat: optionalNumber(parseSignedEuros, AMOUNT_WRONG),
      gross: optionalNumber(parseSignedEuros, AMOUNT_WRONG),
    }),
  })
  .superRefine((value, context) => {
    const empty = TOTAL_KEYS.filter((key) => value.totals[key] === null);
    if (empty.length === 0 || empty.length === TOTAL_KEYS.length) return;
    for (const key of empty) {
      context.addIssue({
        code: "custom",
        path: ["totals", key],
        message: "Type all three totals, or leave all three empty.",
      });
    }
  });

export type ReviewValues = z.input<typeof reviewSchema>;
export type ReviewOutput = z.output<typeof reviewSchema>;
export type ReviewLineValues = ReviewValues["lines"][number];
export type ReviewFormApi = UseFormReturn<ReviewValues, unknown, ReviewOutput>;

/** A new line: nothing in it until a person types. */
export const EMPTY_LINE: ReviewLineValues = {
  lineId: "",
  description: "",
  quantity: "",
  unit: "",
  unitPrice: "",
  discount: "",
  net: "",
  vatRate: "",
  vat: "",
  gross: "",
  treatment: "",
  deductiblePercent: "",
  businessPercent: "",
};

function lineDefaults(line: AccountingDocumentLine): ReviewLineValues {
  return {
    lineId: line.id,
    description: line.description,
    quantity: numberToInput(line.quantity),
    unit: line.unit ?? "",
    unitPrice: unitPriceToInput(line.unitPrice),
    discount: centsToInput(line.discount),
    net: centsToInput(line.net),
    vatRate: rateToInput(line.vatRate),
    vat: centsToInput(line.vat),
    gross: centsToInput(line.gross),
    treatment: line.treatment ?? "",
    deductiblePercent: numberToInput(line.deductiblePercent),
    businessPercent: numberToInput(line.businessPercent),
  };
}

/**
 * The form of a document as the API states it. A field the API left empty
 * stays empty. The API answers the totals of a document without lines as
 * 0 (nothing was read or typed yet): such a 0 is shown as an empty field,
 * so that nobody saves "0.00" as what the invoice prints.
 */
export function reviewDefaults(
  document: AccountingDocumentDetail,
): ReviewValues {
  const { data } = document;
  const noLines = data.lines.length === 0;
  const total = (key: TotalKey): string =>
    noLines && data.totals[key] === 0 ? "" : centsToInput(data.totals[key]);
  return {
    kind: document.kind,
    channel: document.channel ?? "",
    paidPrivately: document.paidPrivately,
    recurring: document.recurring,
    orderNumbers: document.orderNumbers.join(", "),
    note: "",
    party: {
      name: data.party.name ?? "",
      addressLines: data.party.addressLines.join("\n"),
      taxNumber: data.party.taxNumber ?? "",
      vatId: data.party.vatId ?? "",
      iban: data.party.iban ?? "",
      bic: data.party.bic ?? "",
      bankName: data.party.bankName ?? "",
    },
    invoiceNumber: data.invoiceNumber ?? "",
    invoiceDate: data.invoiceDate ?? "",
    deliveryDate: data.deliveryDate ?? "",
    serviceFrom: data.serviceFrom ?? "",
    serviceTo: data.serviceTo ?? "",
    dueDate: data.dueDate ?? "",
    paymentReference: data.paymentReference ?? "",
    currency: data.currency,
    lines: data.lines.map(lineDefaults),
    totals: { net: total("net"), vat: total("vat"), gross: total("gross") },
  };
}

/**
 * The body of `PATCH documents/{id}` for what the form holds. The list of
 * lines replaces all lines and a line is taken as it is sent, so every
 * field of a line goes along, and what the form does not show (its own
 * category, subcategory and campaign) is carried over from the document.
 * VAT and gross of a line are sent as typed and left out when empty: the
 * API works them out then, the panel never does.
 */
export function updateInput(
  values: ReviewOutput,
  document: AccountingDocumentDetail,
): AccountingDocumentUpdateInput {
  const stored = new Map(document.data.lines.map((line) => [line.id, line]));
  const lines: AccountingDocumentLineInput[] = values.lines.map((line) => {
    const before = line.lineId === "" ? undefined : stored.get(line.lineId);
    // A unit price nobody touched goes back exactly as the API gave it.
    const unitPrice =
      before &&
      before.unitPrice !== null &&
      parseUnitPrice(unitPriceToInput(before.unitPrice)) === line.unitPrice
        ? before.unitPrice
        : line.unitPrice;
    return {
      ...(before ? { id: before.id } : {}),
      ...(line.description !== "" ? { description: line.description } : {}),
      ...(line.quantity !== null ? { quantity: line.quantity } : {}),
      ...(line.unit !== "" ? { unit: line.unit } : {}),
      ...(unitPrice !== null ? { unitPrice } : {}),
      ...(line.discount !== null ? { discount: line.discount } : {}),
      net: line.net,
      vatRate: line.vatRate,
      ...(line.vat !== null ? { vat: line.vat } : {}),
      ...(line.gross !== null ? { gross: line.gross } : {}),
      treatment:
        ACCOUNTING_TREATMENTS.find((entry) => entry === line.treatment) ?? null,
      deductiblePercent: line.deductiblePercent,
      businessPercent: line.businessPercent,
      categoryId: before?.categoryId ?? null,
      subcategoryId: before?.subcategoryId ?? null,
      campaignId: before?.campaignId ?? null,
    };
  });

  const { net, vat, gross } = values.totals;
  const kind = ACCOUNTING_DOCUMENT_KINDS.find((entry) => entry === values.kind);
  const channel = ACCOUNTING_DOCUMENT_CHANNELS.find(
    (entry) => entry === values.channel,
  );

  return {
    ...(kind ? { kind } : {}),
    // Counts on an outgoing document only.
    ...(document.direction === "outgoing" && channel ? { channel } : {}),
    paidPrivately: values.paidPrivately,
    recurring: values.recurring,
    orderNumbers: values.orderNumbers,
    ...(values.note !== "" ? { note: values.note } : {}),
    data: {
      party: values.party,
      invoiceNumber: values.invoiceNumber,
      invoiceDate: values.invoiceDate,
      deliveryDate: values.deliveryDate,
      serviceFrom: values.serviceFrom,
      serviceTo: values.serviceTo,
      dueDate: values.dueDate,
      paymentReference: values.paymentReference,
      currency: values.currency,
      lines,
      // All three as printed on the invoice, or `null`: the sums of the lines.
      totals:
        net !== null && vat !== null && gross !== null
          ? { net, vat, gross }
          : null,
    },
  };
}

// --- What the reader was unsure of, and what it did not find --------------------

/** `uncertain`: read, but not for certain. `missing`: not found in the file. */
export type Mark = "uncertain" | "missing";

function isEmpty(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    value === 0 ||
    (Array.isArray(value) && value.length === 0)
  );
}

function same(one: unknown, other: unknown): boolean {
  return JSON.stringify(one ?? null) === JSON.stringify(other ?? null);
}

/**
 * The mark of a field by its path in `data` (`party.name`, `totals.gross`,
 * `lines.0.vat`, lines counted from 0 as the document holds them). A field
 * the reader did not find is marked while it is still empty; a field it
 * was not sure of is marked while it still says what the reader read.
 */
export function marksOf(
  document: AccountingDocumentDetail,
): (path: string) => Mark | null {
  const extraction = document.extraction;
  if (!extraction) return () => null;
  const missing = new Set(extraction.missing);
  const uncertain = new Set(extraction.uncertain);
  const { data } = document;
  return (path) => {
    if (missing.has(path)) {
      // The reader lists the VAT ID when it found neither it nor a tax number.
      const filled =
        path === "party.vatId"
          ? !isEmpty(data.party.vatId) || !isEmpty(data.party.taxNumber)
          : !isEmpty(get(data, path));
      if (!filled) return "missing";
    }
    if (uncertain.has(path)) {
      if (path === "lines" || extraction.values === null) return "uncertain";
      if (same(get(data, path), get(extraction.values, path))) {
        return "uncertain";
      }
    }
    return null;
  };
}

/** How the value of a field is printed. */
export type FieldKind = "text" | "day" | "money";

function printed(value: unknown, kind: FieldKind): string {
  if (Array.isArray(value)) return value.join(", ");
  if (kind === "money" && typeof value === "number") return cents(value);
  if (kind === "day" && typeof value === "string") return day(value);
  return String(value);
}

/**
 * What the reader read for a field, when the field says something else
 * now (`extraction.values` beside `data`); `null` when both agree or
 * nothing was read.
 */
export function asRead(
  document: AccountingDocumentDetail,
  path: string,
  kind: FieldKind = "text",
): string | null {
  const values = document.extraction?.values;
  if (!values) return null;
  const read: unknown = get(values, path);
  if (same(read, get(document.data, path))) return null;
  return isEmpty(read) && read !== 0 ? "nothing" : printed(read, kind);
}

// --- Words ---------------------------------------------------------------------

const FIELD_LABEL: Record<string, string> = {
  party: "Supplier or customer",
  "party.name": "Name",
  "party.addressLines": "Address",
  "party.taxNumber": "Tax number",
  "party.vatId": "VAT ID",
  "party.iban": "IBAN",
  "party.bic": "BIC",
  "party.bankName": "Bank",
  invoiceNumber: "Invoice number",
  invoiceDate: "Invoice date",
  deliveryDate: "Delivery date",
  serviceFrom: "Service from",
  serviceTo: "Service to",
  dueDate: "Due date",
  paymentReference: "Payment reference",
  currency: "Currency",
  lines: "Lines",
  lineCount: "Number of lines",
  totals: "Totals",
  "totals.net": "Total net",
  "totals.vat": "Total VAT",
  "totals.gross": "Total gross",
  kind: "Kind",
  channel: "Channel",
  paidPrivately: "Paid privately",
  recurring: "Recurring",
  orderNumbers: "Order numbers",
  categoryId: "Category",
  subcategoryId: "Subcategory",
  campaignId: "Campaign",
  vatRate: "VAT rate",
  vat: "VAT",
  unitPrice: "Unit price",
  deductiblePercent: "Deductible share",
  businessPercent: "Business share",
};

/**
 * A path of the API in words. The issues count lines from 0, the history
 * counts them from 1: `firstLine` says which, and the number is printed as
 * people count.
 */
export function fieldLabel(path: string, firstLine: 0 | 1): string {
  const known = FIELD_LABEL[path] ?? FIELD_LABEL[path.replace(/^data\./, "")];
  if (known) return known;
  const line = /^(?:data\.)?lines\.(\d+)(?:\.(.+))?$/.exec(path);
  if (line) {
    const position = Number(line[1]) + (firstLine === 0 ? 1 : 0);
    const field = line[2];
    return field
      ? `Line ${position}: ${(FIELD_LABEL[field] ?? readable(field)).toLowerCase()}`
      : `Line ${position}`;
  }
  return readable(path.split(".").pop());
}

const MONEY_FIELD = /(^|\.)(net|vat|gross|discount)$/;

/** A value of the history, printed by what its field holds. */
export function changeValue(
  field: string,
  value: AccountingDocumentChangeValue | undefined,
): string {
  if (value === null || value === undefined || value === "") return DASH;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (MONEY_FIELD.test(field) && Number.isSafeInteger(value)) {
      return cents(value);
    }
    if (/(^|\.)vatRate$/.test(field) && Number.isSafeInteger(value)) {
      return rate(value);
    }
    return String(value);
  }
  if (/Date$|^serviceFrom$|^serviceTo$/.test(field)) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? day(value) : value;
  }
  return value;
}
