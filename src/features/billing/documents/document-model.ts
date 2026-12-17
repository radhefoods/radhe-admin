import { fieldProblems, hasErrorCode } from "@/lib/api/errors";
import {
  BILLING_LIMITS,
  type BillingContactLookupRow,
  type BillingCustomerType,
  type BillingDocument,
  type BillingDocumentInput,
  type BillingLineInput,
  type BillingPreviewInput,
  type BillingProductRow,
  type BillingSettings,
  type BillingTaxTreatment,
  type BillingWritableKind,
  type Id,
  type Locale,
} from "@/lib/api/types";
import { billingErrorMessage, billingMissingText } from "../error-text";
import { BILLING_FORMATS } from "../format";
import type { BillingLanguage } from "../language";
import {
  billingNumberInput,
  parseBillingCents,
  parseBillingNumber,
} from "../rules";
import type { BillingText } from "../text";

// What the document form holds and how it becomes a request. The form
// keeps what the admin typed, as text; this file turns it into the body of
// the API (whole cents, numbers, days) and sorts what the API refuses to
// the fields. No amount is worked out here: the bill is the answer of the
// preview.

export interface LineDraft {
  /** The line's own key in the form; never sent. */
  key: string;
  description: string;
  sku: string;
  productId: Id | null;
  variantId: Id | null;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  vatRate: number;
}

export interface BuyerDraft {
  name: string;
  contactPerson: string;
  street: string;
  additionalLine: string;
  postalCode: string;
  city: string;
  countryCode: string;
  email: string;
  vatId: string;
  buyerReference: string;
}

/** The contact or webshop customer the document is written to. */
export interface PickedParty {
  source: "contact" | "customer";
  id: Id;
  name: string;
  contactPerson: string | null;
  addressLines: string[];
  countryCode: string;
  email: string | null;
  vatId: string | null;
  paymentTermDays: number | null;
}

export interface DocumentDraft {
  kind: BillingWritableKind;
  customerType: BillingCustomerType;
  taxTreatment: BillingTaxTreatment;
  picked: PickedParty | null;
  /** The `buyer` fields are open: a new customer, or another address for this document. */
  buyerOpen: boolean;
  buyer: BuyerDraft;
  lines: LineDraft[];
  shipping: string;
  language: Locale;
  serviceDate: string;
  serviceTo: string;
  paymentTermDays: string;
  validUntil: string;
  reference: string;
  intro: string;
  closing: string;
  notes: string;
  vatIdConfirmation: string;
}

/** Where a problem is shown: a field of the form, by its key. */
export type FieldErrors = Record<string, string>;

export const lineField = (key: string, field: string) => `line:${key}:${field}`;

let lineCounter = 0;
/** A key for a new line. Only ever compared with other keys of the same form. */
export function newLineKey(): string {
  lineCounter += 1;
  return `l${lineCounter}`;
}

export function emptyLine(vatRate: number): LineDraft {
  return {
    key: newLineKey(),
    description: "",
    sku: "",
    productId: null,
    variantId: null,
    unit: "",
    quantity: "1",
    unitPrice: "",
    discountPercent: "",
    vatRate,
  };
}

export const EMPTY_BUYER: BuyerDraft = {
  name: "",
  contactPerson: "",
  street: "",
  additionalLine: "",
  postalCode: "",
  city: "",
  countryCode: "DE",
  email: "",
  vatId: "",
  buyerReference: "",
};

/**
 * A new document with the defaults of billing.md, section 17: an invoice in
 * German, delivered today, the payment term and the texts left to the
 * contact and the settings.
 */
export function newDraft(
  kind: BillingWritableKind,
  settings: BillingSettings,
  today: string,
): DocumentDraft {
  return {
    kind,
    customerType: "b2b",
    taxTreatment: "domestic",
    picked: null,
    buyerOpen: false,
    buyer: { ...EMPTY_BUYER },
    lines: [emptyLine(settings.defaultVatRate)],
    shipping: "",
    language: "de",
    serviceDate: kind === "quote" ? "" : today,
    serviceTo: "",
    paymentTermDays: "",
    validUntil: "",
    reference: "",
    intro: "",
    closing: "",
    notes: "",
    vatIdConfirmation: "",
  };
}

/** A stored draft, as the form shows it. */
export function draftOfDocument(
  document: BillingDocument,
  language: BillingLanguage,
  settings: BillingSettings,
): DocumentDraft {
  const f = BILLING_FORMATS[language];
  const { buyer } = document;
  const kind: BillingWritableKind =
    document.kind === "quote" || document.kind === "delivery_note"
      ? document.kind
      : "invoice";
  const picked: PickedParty | null =
    document.contactId !== null || document.customerId !== null
      ? {
          source: document.contactId !== null ? "contact" : "customer",
          id: (document.contactId ?? document.customerId) as Id,
          name: buyer.name,
          contactPerson: buyer.contactPerson,
          addressLines: [],
          countryCode: buyer.countryCode,
          email: buyer.email,
          vatId: buyer.vatId,
          paymentTermDays: null,
        }
      : null;
  return {
    kind,
    customerType: document.customerType,
    taxTreatment: document.taxTreatment,
    picked,
    // The draft has its own copy of the buyer: it is shown and sent back.
    buyerOpen: true,
    buyer: {
      name: buyer.name,
      contactPerson: buyer.contactPerson ?? "",
      street: buyer.street ?? "",
      additionalLine: buyer.additionalLine ?? "",
      postalCode: buyer.postalCode ?? "",
      city: buyer.city ?? "",
      countryCode: buyer.countryCode,
      email: buyer.email ?? "",
      vatId: buyer.vatId ?? "",
      buyerReference: buyer.buyerReference ?? "",
    },
    lines:
      document.lines.length > 0
        ? document.lines.map((line) => ({
            key: newLineKey(),
            description: line.description,
            sku: line.sku ?? "",
            productId: line.productId,
            variantId: line.variantId,
            unit: line.unit,
            quantity: billingNumberInput(line.quantity, language),
            unitPrice: f.moneyInput(line.unitPrice),
            discountPercent:
              line.discountPercent === null
                ? ""
                : billingNumberInput(line.discountPercent, language),
            vatRate: line.vatRate,
          }))
        : [emptyLine(settings.defaultVatRate)],
    shipping: document.shipping === 0 ? "" : f.moneyInput(document.shipping),
    language: document.language,
    serviceDate: document.serviceDate ?? "",
    serviceTo: document.serviceTo ?? "",
    paymentTermDays:
      document.paymentTermDays === null ? "" : String(document.paymentTermDays),
    validUntil: document.validUntil ?? "",
    reference: document.reference ?? "",
    intro: document.intro ?? "",
    closing: document.closing ?? "",
    notes: document.notes ?? "",
    vatIdConfirmation: "",
  };
}

/** A row of the customer lookup, as the form keeps it. */
export function pickedOf(row: BillingContactLookupRow): PickedParty {
  return {
    source: row.source,
    id: row.id,
    name: row.name,
    contactPerson: row.contactPerson,
    addressLines: row.addressLines,
    countryCode: row.countryCode,
    email: row.email,
    vatId: row.vatId,
    paymentTermDays: row.paymentTermDays,
  };
}

/** A row of the product lookup, filled into a line. The price is the API's. */
export function lineOfProduct(
  line: LineDraft,
  row: BillingProductRow,
  language: BillingLanguage,
): LineDraft {
  return {
    ...line,
    description: row.description,
    sku: row.sku,
    productId: row.productId,
    variantId: row.variantId,
    unit: row.unit,
    vatRate: row.vatRate,
    // A wholesale article has no fixed price: the field stays for the admin.
    unitPrice:
      row.unitPrice === null
        ? ""
        : BILLING_FORMATS[language].moneyInput(row.unitPrice),
  };
}

/** The tax treatments a customer type can have (billing.md, rule 7). */
export function taxTreatmentsOf(
  customerType: BillingCustomerType,
): BillingTaxTreatment[] {
  return customerType === "b2b"
    ? ["domestic", "intra_community", "export"]
    : ["domestic", "export", "oss"];
}

/** Nothing was typed into the line: it is not part of the document. */
export function isBlankLine(line: LineDraft): boolean {
  return (
    line.description.trim() === "" &&
    line.unitPrice.trim() === "" &&
    line.discountPercent.trim() === ""
  );
}

const QUANTITY = BILLING_LIMITS.document;

function quantityOf(text: string, language: BillingLanguage): number | null {
  const value = parseBillingNumber(text, language, QUANTITY.quantityDecimals);
  if (value === null) return null;
  return value >= QUANTITY.quantityMin && value <= QUANTITY.quantityMax
    ? value
    : null;
}

function discountOf(
  text: string,
  language: BillingLanguage,
): number | null | undefined {
  if (text.trim() === "") return undefined;
  const value = parseBillingNumber(
    text,
    language,
    QUANTITY.discountPercentDecimals,
  );
  if (value === null || value < 0 || value > QUANTITY.discountPercentMax) {
    return null;
  }
  return value;
}

function shippingOf(text: string): number | null | undefined {
  if (text.trim() === "") return undefined;
  const cents = parseBillingCents(text);
  return cents === null || cents > BILLING_LIMITS.amountMax ? null : cents;
}

function lineInputOf(
  line: LineDraft,
  language: BillingLanguage,
): {
  quantity: number | null;
  unitPrice: number | null;
  discountPercent: number | null | undefined;
} {
  return {
    quantity: quantityOf(line.quantity, language),
    unitPrice: parseBillingCents(line.unitPrice, { negative: true }),
    discountPercent: discountOf(line.discountPercent, language),
  };
}

/**
 * What the preview is asked: the lines that have a quantity and a price,
 * with the keys of the form lines they stand for. `null` while no line is
 * that far. A line without a description is sent with a placeholder: the
 * preview stores nothing and prints nothing.
 */
export function previewOf(
  draft: DocumentDraft,
  language: BillingLanguage,
): { input: BillingPreviewInput; keys: string[] } | null {
  const lines: BillingLineInput[] = [];
  const keys: string[] = [];
  for (const line of draft.lines) {
    const parsed = lineInputOf(line, language);
    if (
      parsed.quantity === null ||
      parsed.unitPrice === null ||
      parsed.discountPercent === null
    ) {
      continue;
    }
    lines.push({
      description: line.description.trim() || "-",
      quantity: parsed.quantity,
      unitPrice: parsed.unitPrice,
      vatRate: line.vatRate,
      ...(parsed.discountPercent !== undefined && {
        discountPercent: parsed.discountPercent,
      }),
    });
    keys.push(line.key);
  }
  if (lines.length === 0) return null;
  const shipping = shippingOf(draft.shipping);
  return {
    input: {
      customerType: draft.customerType,
      taxTreatment: draft.taxTreatment,
      lines,
      ...(typeof shipping === "number" && { shipping }),
    },
    keys,
  };
}

const text = (value: string): string | undefined => value.trim() || undefined;

export interface BuiltDocument {
  /** The body, when nothing stands in its way. */
  input: BillingDocumentInput | null;
  errors: FieldErrors;
  /** The keys of the form lines, in the order they are sent. */
  keys: string[];
}

/**
 * The body of `POST /documents` and `PUT /documents/{id}` from what the
 * form holds. Only what a person can get wrong while typing is checked
 * here (a number that is none, a missing description); every rule of the
 * document itself is the API's.
 */
export function buildDocument(
  draft: DocumentDraft,
  language: BillingLanguage,
  t: BillingText,
): BuiltDocument {
  const d = t.documents;
  const errors: FieldErrors = {};
  const limits = BILLING_LIMITS.document;

  if (draft.picked === null && !draft.buyerOpen) {
    errors.party = d.customerRequired;
  }
  if (draft.buyerOpen && draft.buyer.name.trim() === "") {
    errors["buyer.name"] = t.common.required;
  }
  if (
    draft.buyerOpen &&
    !/^[A-Za-z]{2}$/.test(draft.buyer.countryCode.trim())
  ) {
    errors["buyer.countryCode"] = t.common.invalidCountry;
  }

  const lines: BillingLineInput[] = [];
  const keys: string[] = [];
  for (const line of draft.lines) {
    if (isBlankLine(line)) continue;
    const parsed = lineInputOf(line, language);
    if (line.description.trim() === "") {
      errors[lineField(line.key, "description")] = d.lineDescriptionRequired;
    }
    if (parsed.quantity === null) {
      errors[lineField(line.key, "quantity")] = d.lineQuantityInvalid;
    }
    if (parsed.unitPrice === null) {
      errors[lineField(line.key, "unitPrice")] = d.linePriceInvalid;
    }
    if (parsed.discountPercent === null) {
      errors[lineField(line.key, "discountPercent")] = d.lineDiscountInvalid;
    }
    if (
      parsed.quantity === null ||
      parsed.unitPrice === null ||
      parsed.discountPercent === null
    ) {
      continue;
    }
    lines.push({
      description: line.description.trim(),
      quantity: parsed.quantity,
      unitPrice: parsed.unitPrice,
      vatRate: line.vatRate,
      ...(text(line.unit) && { unit: text(line.unit) }),
      ...(parsed.discountPercent !== undefined && {
        discountPercent: parsed.discountPercent,
      }),
      ...(text(line.sku) && { sku: text(line.sku) }),
      ...(line.productId && { productId: line.productId }),
      ...(line.variantId && { variantId: line.variantId }),
    });
    keys.push(line.key);
  }
  if (draft.lines.every(isBlankLine)) errors.lines = d.linesRequired;

  const shipping = shippingOf(draft.shipping);
  if (shipping === null) errors.shipping = t.common.invalidAmount;

  let paymentTermDays: number | undefined;
  if (draft.paymentTermDays.trim() !== "") {
    const days = /^\d+$/.test(draft.paymentTermDays.trim())
      ? Number(draft.paymentTermDays.trim())
      : null;
    if (days === null || days > limits.paymentTermDaysMax) {
      errors.paymentTermDays = t.common.numberBetween(
        0,
        limits.paymentTermDaysMax,
      );
    } else {
      paymentTermDays = days;
    }
  }

  if (Object.keys(errors).length > 0) return { input: null, errors, keys };

  const { buyer } = draft;
  const input: BillingDocumentInput = {
    kind: draft.kind,
    customerType: draft.customerType,
    taxTreatment: draft.taxTreatment,
    ...(draft.picked?.source === "contact" && { contactId: draft.picked.id }),
    ...(draft.picked?.source === "customer" && {
      customerId: draft.picked.id,
    }),
    ...(draft.buyerOpen && {
      buyer: {
        name: buyer.name.trim(),
        countryCode: buyer.countryCode.trim().toUpperCase(),
        ...(text(buyer.contactPerson) && {
          contactPerson: text(buyer.contactPerson),
        }),
        ...(text(buyer.street) && { street: text(buyer.street) }),
        ...(text(buyer.additionalLine) && {
          additionalLine: text(buyer.additionalLine),
        }),
        ...(text(buyer.postalCode) && { postalCode: text(buyer.postalCode) }),
        ...(text(buyer.city) && { city: text(buyer.city) }),
        ...(text(buyer.email) && { email: text(buyer.email) }),
        ...(text(buyer.vatId) && { vatId: text(buyer.vatId) }),
        ...(text(buyer.buyerReference) && {
          buyerReference: text(buyer.buyerReference),
        }),
      },
    }),
    lines,
    ...(typeof shipping === "number" && { shipping }),
    language: draft.language,
    ...(draft.serviceDate && { serviceDate: draft.serviceDate }),
    ...(draft.serviceTo && { serviceTo: draft.serviceTo }),
    // The API keeps a payment term on an invoice and a validity on a quotation only.
    ...(draft.kind === "invoice" &&
      paymentTermDays !== undefined && { paymentTermDays }),
    ...(draft.kind === "quote" &&
      draft.validUntil && { validUntil: draft.validUntil }),
    ...(text(draft.reference) && { reference: text(draft.reference) }),
    ...(text(draft.intro) && { intro: text(draft.intro) }),
    ...(text(draft.closing) && { closing: text(draft.closing) }),
    ...(text(draft.notes) && { notes: text(draft.notes) }),
  };
  return { input, errors, keys };
}

/** The field of the form a missing detail of § 14 UStG belongs to. */
const MISSING_FIELD: Partial<Record<string, string>> = {
  buyer_name: "buyer.name",
  buyer_address: "buyer.street",
  buyer_vat_id: "buyer.vatId",
  service_date: "serviceDate",
  line_description: "lines",
  line_quantity: "lines",
};

/** The details the company settings hold; the form cannot fill them in. */
const SELLER_DETAILS = new Set([
  "seller_name",
  "seller_address",
  "seller_tax_id",
  "seller_vat_id",
]);

/** The field of the form a field of the API belongs to. */
function formField(apiField: string, keys: string[]): string {
  const line = /^lines\.(\d+)(?:\.(\w+))?$/.exec(apiField);
  if (line) {
    const key = keys[Number(line[1])];
    if (key === undefined) return "lines";
    const field = line[2] ?? "description";
    return lineField(
      key,
      ["quantity", "unitPrice", "discountPercent", "vatRate", "unit"].includes(
        field,
      )
        ? field
        : "description",
    );
  }
  if (
    apiField === "buyer" ||
    apiField === "contactId" ||
    apiField === "customerId"
  ) {
    return "party";
  }
  return apiField;
}

export interface SortedProblems {
  /** Problems that belong to a field of the form. */
  fields: FieldErrors;
  /** Sentences that belong to no field: shown above the buttons. */
  general: string[];
  /** A detail of the company is missing: the company settings fix it. */
  seller: boolean;
  /** The buyer fields must be open for a problem to be seen. */
  openBuyer: boolean;
}

/**
 * Sorts what the API refused to the fields of the form (billing.md,
 * section 17, "What is missing is said at the field"). The API's own words
 * for a wrong field are English; in German the field says that the value is
 * not accepted and adds them.
 */
export function sortProblems(
  error: unknown,
  keys: string[],
  language: BillingLanguage,
  t: BillingText,
): SortedProblems {
  const sorted: SortedProblems = {
    fields: {},
    general: [],
    seller: false,
    openBuyer: false,
  };
  const place = (field: string, message: string) => {
    sorted.fields[field] = sorted.fields[field]
      ? `${sorted.fields[field]} ${message}`
      : message;
    if (field.startsWith("buyer.")) sorted.openBuyer = true;
  };

  if (hasErrorCode(error, "VALIDATION_FAILED")) {
    const problems = fieldProblems(error);
    const fields = Object.entries(problems);
    if (fields.length === 0) {
      sorted.general.push(billingErrorMessage(error, language));
      return sorted;
    }
    for (const [apiField, list] of fields) {
      const said = list.join(". ");
      const sentence = said.charAt(0).toUpperCase() + said.slice(1);
      place(
        formField(apiField, keys),
        language === "en"
          ? `${sentence}.`
          : `${t.documents.fieldInvalid} (${sentence})`,
      );
    }
    return sorted;
  }

  if (hasErrorCode(error, "BILLING_DOCUMENT_INCOMPLETE")) {
    const missing = error.details?.missing ?? [];
    for (const detail of missing) {
      const message = billingMissingText(detail, language);
      if (SELLER_DETAILS.has(detail)) {
        sorted.seller = true;
        if (!sorted.general.includes(message)) sorted.general.push(message);
        continue;
      }
      const field = MISSING_FIELD[detail];
      if (field) place(field, `${message}.`);
      else if (!sorted.general.includes(message)) sorted.general.push(message);
    }
    if (missing.length === 0) {
      sorted.general.push(billingErrorMessage(error, language));
    }
    return sorted;
  }

  if (
    hasErrorCode(
      error,
      "BILLING_VAT_ID_INVALID",
      "BILLING_VAT_ID_CHECK_UNAVAILABLE",
    )
  ) {
    place("vatIdConfirmation", billingErrorMessage(error, language));
    return sorted;
  }
  if (hasErrorCode(error, "BILLING_OSS_RATE_MISSING")) {
    place("taxTreatment", billingErrorMessage(error, language));
    return sorted;
  }
  if (
    hasErrorCode(error, "BILLING_DOCUMENT_STATE") &&
    typeof error.details?.orderNumber === "string"
  ) {
    place("reference", billingErrorMessage(error, language));
    return sorted;
  }

  sorted.general.push(billingErrorMessage(error, language));
  return sorted;
}
