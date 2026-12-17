// The documents of billing (40, sections 4 to 6): quotations, delivery
// notes, invoices and the documents that correct an invoice. What a draft
// needs before it can be issued, what an issued document shows, and every
// step that changes one.

import type {
  BillingBank,
  BillingBuyerInput,
  BillingCorrectable,
  BillingCustomerType,
  BillingDocument,
  BillingDocumentInput,
  BillingDocumentKind,
  BillingDocumentResult,
  BillingDocumentRow,
  BillingLineInput,
  BillingMissingDetail,
  BillingParty,
  BillingPaymentMethod,
  BillingPaymentState,
  BillingSettings,
  BillingTaxTreatment,
  BillingTotals,
  BillingVatIdCheck,
  Customer,
} from "../../src/lib/api/types/index.ts";
import type { Db } from "../db.ts";
import { fail, newId, validationFailed } from "../http.ts";
import { textPdf, type PdfLine } from "../pdf.ts";
import { addDays, iso } from "../time.ts";
import {
  assertOpen,
  audit,
  filesOf,
  storeFile,
  todayOf,
  type Scope,
} from "./common.ts";
import { printedDay } from "./dates.ts";
import { fill, isEuCountry, needsCashAccountingNote } from "./settings.ts";
import type { ContactRecord, DocumentRecord, LineRecord } from "./store.ts";
import {
  computeTotals,
  lineTotalOf,
  remainingOf,
  type Bill,
} from "./totals.ts";

const TAX_KINDS: BillingDocumentKind[] = [
  "invoice",
  "cancellation",
  "correction",
];

/** An invoice or a document that corrects one: what the VAT law calls an invoice. */
export const isTaxDocument = (kind: BillingDocumentKind) =>
  TAX_KINDS.includes(kind);

// --- Parties -----------------------------------------------------------------------

/** The company of the shop settings as the seller of a document. */
export function sellerPartyOf(
  company: Db["settings"]["company"],
): BillingParty {
  const lines = company.addressLines.map((line) => line.trim()).filter(Boolean);
  const townAt = lines.findIndex((line) => /^(\d{4,5})\s+(.+)$/.test(line));
  const town =
    townAt >= 0 ? /^(\d{4,5})\s+(.+)$/.exec(lines[townAt] ?? "") : null;
  const before = townAt >= 0 ? lines.slice(0, townAt) : lines;
  return {
    name: company.name,
    contactPerson: null,
    street: before[0] ?? null,
    additionalLine: before.slice(1).join(", ") || null,
    postalCode: town?.[1] ?? null,
    city: town?.[2] ?? null,
    countryCode: "DE",
    email: company.email || null,
    phone: company.phone || null,
    website: company.website || null,
    vatId: company.vatId || null,
    taxNumber: company.taxNumber || null,
    registration: company.registration || null,
    buyerReference: null,
  };
}

export function buyerOfInput(input: BillingBuyerInput): BillingParty {
  return {
    name: input.name,
    contactPerson: input.contactPerson ?? null,
    street: input.street ?? null,
    additionalLine: input.additionalLine ?? null,
    postalCode: input.postalCode ?? null,
    city: input.city ?? null,
    countryCode: input.countryCode,
    email: input.email ?? null,
    phone: null,
    website: null,
    vatId: input.vatId ? compactVatId(input.vatId) : null,
    taxNumber: null,
    registration: null,
    buyerReference: input.buyerReference ?? null,
  };
}

export function buyerOfContact(contact: ContactRecord): BillingParty {
  return {
    name: contact.name,
    contactPerson: contact.contactPerson,
    street: contact.address.street,
    additionalLine: contact.address.additionalLine,
    postalCode: contact.address.postalCode,
    city: contact.address.city,
    countryCode: contact.address.countryCode,
    email: contact.email,
    phone: contact.phone,
    website: null,
    vatId: contact.vatId,
    taxNumber: contact.taxNumber,
    registration: null,
    buyerReference: contact.buyerReference,
  };
}

/** A customer of the webshop as a buyer: the default address, or the first. */
export function buyerOfCustomer(customer: Customer): BillingParty {
  const address =
    customer.addresses.find((entry) => entry.isDefault) ??
    customer.addresses[0];
  const person = [customer.firstName, customer.lastName]
    .filter(Boolean)
    .join(" ");
  return {
    name: address?.company || person || customer.email,
    contactPerson: address?.company && person ? person : null,
    street: address ? `${address.street} ${address.houseNumber}`.trim() : null,
    additionalLine: address?.additionalLine ?? null,
    postalCode: address?.postalCode ?? null,
    city: address?.city ?? null,
    countryCode: address?.countryCode ?? "DE",
    email: customer.email,
    phone: customer.phone,
    website: null,
    vatId: null,
    taxNumber: null,
    registration: null,
    buyerReference: null,
  };
}

function countryName(code: string, language: "en" | "de"): string {
  try {
    return (
      new Intl.DisplayNames([language], { type: "region" }).of(code) ?? code
    );
  } catch {
    return code;
  }
}

// --- VAT ids --------------------------------------------------------------------------
//
// The API asks the EU's service (VIES) whether a VAT id is valid. The mock
// has no such service. Two markers stand in for its answers:
//
//   - a VAT id that starts with `XX` behaves as "the service is unavailable",
//   - a VAT id that ends with `000` is invalid,
//   - every other VAT id of the right form is valid.
//
// `XX` is no member state, so the form check lets that prefix through as if
// it were one. Examples: `XX123456789` (unavailable), `NL123456000` or
// `ATU12345000` (invalid), `NL123456789B01` (valid).

/** A VAT id as it is stored: no spaces, dots or dashes, in capitals. */
export const compactVatId = (value: string) =>
  value.replace(/[\s.\-]/g, "").toUpperCase();

/** The country and the id, or null when this is no VAT id of the EU. */
export function parseVatId(
  value: string | null | undefined,
): { country: string; vatId: string } | null {
  if (!value) return null;
  const vatId = compactVatId(value);
  const prefix = vatId.slice(0, 2);
  const body = vatId.slice(2);
  const country = prefix === "EL" ? "GR" : prefix;
  if (country !== "XX" && !isEuCountry(country)) return null;
  const fits =
    country === "DE" ? /^\d{9}$/.test(body) : /^[A-Z0-9+*]{2,12}$/.test(body);
  return fits ? { country, vatId } : null;
}

/** The answer of the stand-in for VIES. */
export function viesCheck(vatId: string, now: number): BillingVatIdCheck {
  const compact = compactVatId(vatId);
  const status = compact.startsWith("XX")
    ? "unavailable"
    : compact.endsWith("000")
      ? "invalid"
      : "valid";
  return {
    vatId: compact,
    status,
    checkedAt: iso(now),
    source: "vies",
    requestId: status === "valid" ? `WAPIAAAA${newId(now).slice(-10)}` : null,
    name: null,
    address: null,
    note:
      status === "unavailable"
        ? "The service of the EU did not answer."
        : status === "invalid"
          ? "The EU does not know this VAT id."
          : null,
  };
}

/** A check counts for 24 hours, for the number it was made for. */
export function currentCheck(
  contact: ContactRecord | undefined,
  vatId: string,
  now: number,
): BillingVatIdCheck | null {
  const check = contact?.vatIdCheck;
  if (!check || check.status !== "valid" || check.vatId !== vatId) return null;
  return now - Date.parse(check.checkedAt) < 24 * 3600_000 ? check : null;
}

// --- The lines and the bill -----------------------------------------------------------

/** What a tax treatment asks of the customer and the country. */
export function assertTreatment(
  taxTreatment: BillingTaxTreatment,
  customerType: BillingCustomerType,
  countryCode: string,
): void {
  const otherEu = isEuCountry(countryCode) && countryCode !== "DE";
  const refuse = (field: string, problem: string) =>
    validationFailed([{ field, problems: [problem] }]);
  if (taxTreatment === "intra_community") {
    if (customerType !== "b2b") {
      throw refuse(
        "taxTreatment",
        "intra_community is for a business customer",
      );
    }
    if (!otherEu) {
      throw refuse(
        "buyer.countryCode",
        "intra_community needs a buyer in another EU country",
      );
    }
  }
  if (taxTreatment === "export" && isEuCountry(countryCode)) {
    throw refuse("buyer.countryCode", "export needs a buyer outside the EU");
  }
  if (taxTreatment === "oss") {
    if (customerType !== "b2c") {
      throw refuse("taxTreatment", "oss is for a consumer");
    }
    if (!otherEu) {
      throw refuse(
        "buyer.countryCode",
        "oss needs a buyer in another EU country",
      );
    }
  }
}

/** The VAT rates a document may use. `country` is known once there is a buyer. */
export function allowedRates(
  settings: BillingSettings,
  taxTreatment: BillingTaxTreatment,
  country: string | null,
): number[] {
  if (taxTreatment === "intra_community" || taxTreatment === "export") {
    return [0];
  }
  if (taxTreatment === "oss" && country) {
    const rates = settings.oss.rates.find((entry) => entry.country === country);
    if (!rates) {
      throw fail(
        409,
        "BILLING_OSS_RATE_MISSING",
        `The settings have no VAT rates for ${country}. Add them under One-Stop-Shop first.`,
        { country },
      );
    }
    return [rates.standard, ...(rates.reduced === null ? [] : [rates.reduced])];
  }
  return settings.vatRates;
}

/** The lines as they are stored: a tax-free treatment makes every rate 0. */
export function linesOf(
  input: BillingLineInput[],
  taxTreatment: BillingTaxTreatment,
  rates: number[],
): LineRecord[] {
  const taxFree =
    taxTreatment === "intra_community" || taxTreatment === "export";
  return input.map((line, index) => {
    const vatRate = taxFree ? 0 : line.vatRate;
    if (!rates.includes(vatRate)) {
      throw validationFailed([
        {
          field: `lines.${index}.vatRate`,
          problems: [`vatRate must be one of ${rates.join(", ")}`],
        },
      ]);
    }
    const discountPercent = line.discountPercent || null;
    return {
      description: line.description,
      sku: line.sku ?? null,
      productId: line.productId ?? null,
      variantId: line.variantId ?? null,
      unit: line.unit ?? "Stk",
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent,
      vatRate,
      lineTotal: lineTotalOf({ ...line, discountPercent, vatRate }),
      originalLine: null,
    };
  });
}

/** The bill of the lines. A VAT rate may not come out below zero. */
export function totalsOf(
  lines: LineRecord[],
  shipping: number,
  pricesIncludeVat: boolean,
): BillingTotals {
  const totals = computeTotals(
    lines,
    shipping,
    pricesIncludeVat,
    lines[0]?.vatRate ?? 0,
  );
  if (totals.byRate.some((part) => part.net < 0 || part.gross < 0)) {
    throw validationFailed([
      {
        field: "lines",
        problems: [
          "the total of a VAT rate cannot be negative: a discount line needs goods of the same rate",
        ],
      },
    ]);
  }
  return totals;
}

// --- What is printed -------------------------------------------------------------------

interface PrintedFields {
  seller: BillingParty;
  serviceDate: string | null;
  legalNotes: string[];
  bank: BillingBank | null;
  dueDate: string | null;
  paymentTermDays: number | null;
  paymentTermsText: string | null;
  intro: string | null;
  closing: string | null;
}

function legalNotesOf(
  document: DocumentRecord,
  settings: BillingSettings,
  today: string,
): string[] {
  const language = document.language;
  const notes: string[] = [];
  if (document.kind !== "delivery_note") {
    if (document.taxTreatment === "intra_community") {
      notes.push(settings.texts.intraCommunity[language]);
    }
    if (document.taxTreatment === "export") {
      notes.push(settings.texts.export[language]);
    }
    if (document.taxTreatment === "oss") {
      notes.push(
        fill(settings.texts.oss[language], {
          country: countryName(document.buyer.countryCode, language),
        }),
      );
    }
  }
  if (document.original) {
    const text =
      document.kind === "cancellation"
        ? settings.texts.cancellation[language]
        : settings.texts.correction[language];
    notes.push(
      fill(text, {
        number: document.original.number,
        date: printedDay(document.original.issueDate, language),
      }),
    );
  }
  if (
    isTaxDocument(document.kind) &&
    needsCashAccountingNote(settings, today)
  ) {
    notes.push(settings.cashAccountingNote.text[language]);
  }
  return notes.filter(Boolean);
}

/** What the issue fixes on a document: the seller, the texts, the due day. */
export function printedFieldsOf(
  db: Db,
  document: DocumentRecord,
  today: string,
): PrintedFields {
  const settings = db.billing.settings;
  const language = document.language;
  const fields: PrintedFields = {
    seller: sellerPartyOf(db.settings.company),
    serviceDate: document.serviceDate,
    legalNotes: legalNotesOf(document, settings, today),
    bank: settings.bank.iban ? { ...settings.bank } : null,
    dueDate: null,
    paymentTermDays: document.paymentTermDays,
    paymentTermsText: null,
    intro: document.intro,
    closing: document.closing,
  };
  if (document.kind === "invoice") {
    const term = document.paymentTermDays ?? settings.paymentTermDays;
    const dueDate = addDays(today, term);
    return {
      ...fields,
      dueDate,
      serviceDate: document.serviceDate ?? today,
      paymentTermDays: term,
      paymentTermsText: fill(settings.texts.paymentTerms[language], {
        dueDate: printedDay(dueDate, language),
      }),
      intro: document.intro ?? (settings.texts.invoiceIntro[language] || null),
      closing:
        document.closing ?? (settings.texts.invoiceClosing[language] || null),
    };
  }
  if (document.kind === "quote") {
    return {
      ...fields,
      intro: document.intro ?? (settings.texts.quoteIntro[language] || null),
      closing:
        document.closing ??
        (document.validUntil
          ? fill(settings.texts.quoteClosing[language], {
              validUntil: printedDay(document.validUntil, language),
            })
          : null),
    };
  }
  if (document.kind === "delivery_note") {
    return {
      ...fields,
      closing:
        document.closing ??
        (settings.texts.deliveryNoteClosing[language] || null),
    };
  }
  return fields;
}

// --- What an invoice must state (§ 14 UStG) ----------------------------------------------

const hasPostalAddress = (party: BillingParty | null) =>
  Boolean(party?.street && party.postalCode && party.city);

/** What the check reads from a document, of billing or of the webshop. */
export interface ComplianceFacts {
  kind: "invoice" | "cancellation" | "correction";
  taxTreatment: BillingTaxTreatment;
  number: string | null;
  issueDate: string | null;
  seller: {
    name: string | null;
    hasAddress: boolean;
    vatId: string | null;
    taxNumber: string | null;
  };
  buyer: { name: string | null; hasAddress: boolean; vatId: string | null };
  lines: { description: string; quantity: number }[];
  statesServiceDate: boolean;
  statesNetAndTaxByRate: boolean;
  statesGrossAndRate: boolean;
  statesExemption: boolean;
  gross: number;
  originalNumber: string | null;
  needsCashAccountingNote: boolean;
  statesCashAccountingNote: boolean;
}

/** The details the law asks for that a document does not state. */
export function missingFromFacts(
  facts: ComplianceFacts,
  smallInvoiceLimit: number,
): BillingMissingDetail[] {
  const missing: BillingMissingDetail[] = [];
  const { seller, buyer } = facts;
  // An invoice of up to 250 euros needs less (§ 33 UStDV): no buyer, no
  // number, the gross amount with its rate.
  const small =
    facts.gross <= smallInvoiceLimit && facts.taxTreatment === "domestic";
  if (!seller.name) missing.push("seller_name");
  if (!seller.hasAddress) missing.push("seller_address");
  if (!small) {
    if (!seller.vatId && !seller.taxNumber) missing.push("seller_tax_id");
    if (!buyer.name) missing.push("buyer_name");
    if (!buyer.hasAddress) missing.push("buyer_address");
  }
  if (!facts.issueDate) missing.push("issue_date");
  if (!small && !facts.number) missing.push("number");
  if (
    facts.lines.length === 0 ||
    facts.lines.some((line) => !line.description.trim())
  ) {
    missing.push("line_description");
  }
  if (facts.lines.some((line) => !(line.quantity > 0))) {
    missing.push("line_quantity");
  }
  if (small) {
    if (!facts.statesGrossAndRate) missing.push("gross_and_rate");
  } else {
    if (!facts.statesServiceDate) missing.push("service_date");
    if (!facts.statesNetAndTaxByRate) missing.push("net_and_tax_by_rate");
  }
  if (facts.taxTreatment === "intra_community") {
    if (!facts.statesExemption) missing.push("exemption_note");
    if (!seller.vatId) missing.push("seller_vat_id");
    if (!buyer.vatId) missing.push("buyer_vat_id");
  }
  if (facts.taxTreatment === "export" && !facts.statesExemption) {
    missing.push("exemption_note");
  }
  if (facts.kind !== "invoice" && !facts.originalNumber) {
    missing.push("original_invoice");
  }
  if (facts.needsCashAccountingNote && !facts.statesCashAccountingNote) {
    missing.push("cash_accounting_note");
  }
  return missing;
}

function missingInvoiceDetails(
  document: DocumentRecord,
  settings: BillingSettings,
): BillingMissingDetail[] {
  const kind = document.kind;
  if (kind !== "invoice" && kind !== "cancellation" && kind !== "correction") {
    return [];
  }
  const seller = document.seller;
  const note = settings.cashAccountingNote.text;
  return missingFromFacts(
    {
      kind,
      taxTreatment: document.taxTreatment,
      number: document.number,
      issueDate: document.issueDate,
      seller: {
        name: seller?.name ?? null,
        hasAddress: hasPostalAddress(seller),
        vatId: seller?.vatId ?? null,
        taxNumber: seller?.taxNumber ?? null,
      },
      buyer: {
        name: document.buyer.name,
        hasAddress: hasPostalAddress(document.buyer),
        vatId: document.buyer.vatId,
      },
      lines: document.lines,
      statesServiceDate: Boolean(document.serviceDate),
      // The bill always states net and VAT per rate.
      statesNetAndTaxByRate: true,
      statesGrossAndRate: true,
      statesExemption:
        document.taxTreatment === "domestic" ||
        document.taxTreatment === "oss" ||
        document.legalNotes.length > 0,
      gross: document.totals.gross,
      originalNumber: document.original?.number ?? null,
      needsCashAccountingNote:
        document.issueDate !== null &&
        needsCashAccountingNote(settings, document.issueDate),
      statesCashAccountingNote: document.legalNotes.some(
        (line) => line === note.de || line === note.en,
      ),
    },
    settings.smallInvoiceLimit,
  );
}

/** A draft as it would be issued today: what its missing details are read from. */
function asIssuedToday(
  db: Db,
  document: DocumentRecord,
  today: string,
): DocumentRecord {
  return {
    ...document,
    ...printedFieldsOf(db, document, today),
    number: "pending",
    issueDate: today,
  };
}

export function missingDetailsOf(
  db: Db,
  document: DocumentRecord,
  today: string,
): BillingMissingDetail[] {
  return missingInvoiceDetails(
    document.status === "draft" ? asIssuedToday(db, document, today) : document,
    db.billing.settings,
  );
}

/** What the XRechnung asks for beyond the law. */
export function xrechnungMissing(document: DocumentRecord): string[] {
  const missing: string[] = [];
  const { seller, buyer } = document;
  if (!buyer.buyerReference && !document.reference) {
    missing.push("buyer_reference");
  }
  if (!seller?.phone) missing.push("seller_phone");
  if (!seller?.email) missing.push("seller_email");
  if (!seller?.postalCode || !seller.city) missing.push("seller_address");
  if (!buyer.email) missing.push("buyer_email");
  if (!buyer.postalCode || !buyer.city) missing.push("buyer_address");
  if (!document.bank?.iban) missing.push("iban");
  return missing;
}

/** Whether a document carries an electronic invoice: issued, for a business. */
export const carriesEInvoice = (document: DocumentRecord) =>
  document.status !== "draft" &&
  isTaxDocument(document.kind) &&
  !document.pricesIncludeVat;

// --- Views -----------------------------------------------------------------------------

export const outstandingOf = (document: DocumentRecord) =>
  document.totals.gross - document.creditedAmount - document.paidAmount;

export function paymentStateOf(document: DocumentRecord): BillingPaymentState {
  const outstanding = outstandingOf(document);
  if (document.cancelledAt && document.paidAmount === 0) return "cancelled";
  if (outstanding < 0) return "refund_due";
  if (outstanding === 0) return document.cancelledAt ? "cancelled" : "paid";
  return document.paidAmount > 0 ? "partial" : "open";
}

export const isIssuedInvoice = (document: DocumentRecord) =>
  document.kind === "invoice" && document.status !== "draft";

export function documentRow(
  document: DocumentRecord,
  today: string,
): BillingDocumentRow {
  const invoice = isIssuedInvoice(document);
  const outstanding = invoice ? outstandingOf(document) : 0;
  return {
    id: document.id,
    kind: document.kind,
    status: document.status,
    number: document.number,
    customerType: document.customerType,
    taxTreatment: document.taxTreatment,
    buyerName: document.buyer.name,
    contactId: document.contactId,
    customerId: document.customerId,
    issueDate: document.issueDate,
    dueDate: document.dueDate,
    validUntil: document.validUntil,
    pricesIncludeVat: document.pricesIncludeVat,
    net: document.totals.net,
    vat: document.totals.vat,
    gross: document.totals.gross,
    paidAmount: document.paidAmount,
    creditedAmount: document.creditedAmount,
    outstanding,
    payment: invoice ? paymentStateOf(document) : null,
    overdue:
      invoice &&
      outstanding > 0 &&
      document.dueDate !== null &&
      document.dueDate < today,
    originalNumber: document.original?.number ?? null,
    sentAt: document.sentAt,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export function documentView(
  db: Db,
  document: DocumentRecord,
  today: string,
): BillingDocument {
  const eInvoice = carriesEInvoice(document);
  return {
    ...documentRow(document, today),
    language: document.language,
    seller: document.seller,
    buyer: document.buyer,
    serviceDate: document.serviceDate,
    serviceTo: document.serviceTo,
    paymentTermDays: document.paymentTermDays,
    reference: document.reference,
    lines: document.lines.map((line, index) => ({ line: index, ...line })),
    shipping: document.shipping,
    totals: document.totals,
    intro: document.intro,
    closing: document.closing,
    legalNotes: document.legalNotes,
    paymentTermsText: document.paymentTermsText,
    bank: document.bank,
    notes: document.notes,
    original: document.original,
    correctionReason: document.correctionReason,
    sourceId: document.sourceId,
    sourceNumber: document.sourceNumber,
    quotationId: document.quotationId,
    vatIdCheck: document.vatIdCheck,
    cancelledAt: document.cancelledAt,
    settledAt: document.settledAt,
    issuedAt: document.issuedAt,
    sentTo: document.sentTo,
    reminders: document.reminders,
    locked: document.status !== "draft",
    // The API checks an issued document against its fingerprint. The mock
    // never changes one, so the answer is always true.
    intact: document.status === "draft" ? null : true,
    missingDetails: missingDetailsOf(db, document, today),
    eInvoice: {
      zugferd: eInvoice,
      xrechnung: eInvoice,
      xrechnungMissing: eInvoice ? xrechnungMissing(document) : [],
    },
  };
}

/** The documents that correct an invoice, the oldest first. */
export function correctionsOf(db: Db, invoiceId: string): DocumentRecord[] {
  return db.billing.documents.filter(
    (entry) => entry.original?.id === invoiceId,
  );
}

const billOf = (document: DocumentRecord): Bill => ({
  lines: document.lines,
  shipping: document.shipping,
  totals: document.totals,
});

/** What is left of an invoice after its corrections. */
export function remainingBill(db: Db, invoice: DocumentRecord): Bill {
  return remainingOf(
    billOf(invoice),
    correctionsOf(db, invoice.id).map(billOf),
  );
}

function correctableOf(
  db: Db,
  document: DocumentRecord,
): BillingCorrectable | null {
  if (
    document.kind !== "invoice" ||
    document.status !== "issued" ||
    document.cancelledAt
  ) {
    return null;
  }
  const remaining = remainingBill(db, document);
  return {
    lines: remaining.lines.map((line) => ({
      line: line.originalLine ?? 0,
      description: line.description,
      unit: line.unit,
      quantity: line.quantity,
      vatRate: line.vatRate,
      lineTotal: line.lineTotal,
    })),
    shipping: remaining.shipping,
    gross: remaining.totals.gross,
  };
}

/** A document with everything its page shows. */
export function documentResult(
  db: Db,
  document: DocumentRecord,
  now: number,
): BillingDocumentResult {
  const today = todayOf(now);
  return {
    document: documentView(db, document, today),
    payments: db.billing.payments.filter(
      (payment) => payment.documentId === document.id,
    ),
    corrections: correctionsOf(db, document.id).map((entry) =>
      documentRow(entry, today),
    ),
    followUps: db.billing.documents
      .filter((entry) => entry.sourceId === document.id)
      .map((entry) => documentRow(entry, today)),
    correctable: correctableOf(db, document),
    files: filesOf(db, "document", document.id),
  };
}

export function documentById(db: Db, id: string): DocumentRecord {
  const found = db.billing.documents.find((entry) => entry.id === id);
  if (!found) {
    throw fail(404, "BILLING_DOCUMENT_NOT_FOUND", "Document not found.");
  }
  return found;
}

// --- The issue --------------------------------------------------------------------------

/**
 * The next number of a series. Invoices (`INV-`) and correcting documents
 * (`CN-`) share their sequences with the webshop; quotations (`ANG-`) and
 * delivery notes (`LS-`) have their own.
 */
export function takeNumber(
  db: Db,
  kind: BillingDocumentKind,
  day: string,
): string {
  const year = day.slice(0, 4);
  const padded = (value: number, length: number) =>
    String(value).padStart(length, "0");
  if (kind === "invoice") {
    db.counters.invoice += 1;
    return `INV-${year}-${padded(db.counters.invoice, 6)}`;
  }
  if (kind === "cancellation" || kind === "correction") {
    db.counters.creditNote += 1;
    return `CN-${year}-${padded(db.counters.creditNote, 6)}`;
  }
  if (kind === "quote") {
    db.billing.counters.quote += 1;
    return `ANG-${year}-${padded(db.billing.counters.quote, 4)}`;
  }
  db.billing.counters.deliveryNote += 1;
  return `LS-${year}-${padded(db.billing.counters.deliveryNote, 4)}`;
}

const TITLES: Record<"de" | "en", Record<BillingDocumentKind, string>> = {
  de: {
    quote: "Angebot",
    delivery_note: "Lieferschein",
    invoice: "Rechnung",
    cancellation: "Stornorechnung",
    correction: "Rechnungskorrektur",
  },
  en: {
    quote: "Quotation",
    delivery_note: "Delivery note",
    invoice: "Invoice",
    cancellation: "Cancellation invoice",
    correction: "Invoice correction",
  },
};

export const titleOf = (document: DocumentRecord) =>
  TITLES[document.language][document.kind];

/** The file name of the PDF: `Rechnung-INV-2026-000031.pdf`, `Rechnung-Entwurf.pdf`. */
export const pdfNameOf = (document: DocumentRecord) =>
  `${titleOf(document)}-${document.number ?? "Entwurf"}.pdf`.replace(
    /\s+/g,
    "-",
  );

const euros = (cents: number) => {
  const absolute = String(Math.abs(cents)).padStart(3, "0");
  return `${cents < 0 ? "-" : ""}${absolute.slice(0, -2)},${absolute.slice(-2)} EUR`;
};

const addressOf = (party: BillingParty): string[] =>
  [
    party.contactPerson,
    party.street,
    party.additionalLine,
    [party.postalCode, party.city].filter(Boolean).join(" "),
    party.countryCode === "DE" ? null : party.countryCode,
  ].filter((line): line is string => Boolean(line));

/** A one-page stand-in for the PDF the API renders. */
export function documentPdf(db: Db, document: DocumentRecord): Uint8Array {
  const seller = document.seller ?? sellerPartyOf(db.settings.company);
  const lines: PdfLine[] = [
    { text: seller.name, size: 18, bold: true },
    ...addressOf(seller).map((text) => ({ text })),
    {
      text: `${titleOf(document)} ${document.number ?? "(Entwurf)"}`,
      size: 15,
      bold: true,
      gap: 26,
    },
    ...(document.issueDate
      ? [{ text: printedDay(document.issueDate, document.language) }]
      : []),
    { text: document.buyer.name, bold: true, gap: 22 },
    ...addressOf(document.buyer).map((text) => ({ text })),
    ...(document.intro ? [{ text: document.intro, gap: 18 }] : []),
    ...document.lines.map((line, index) => ({
      text: `${line.quantity} ${line.unit}  ${line.description}  ${euros(line.lineTotal)}`,
      gap: index === 0 ? 18 : 0,
    })),
    ...(document.shipping > 0
      ? [{ text: `Versand  ${euros(document.shipping)}` }]
      : []),
    { text: `Netto  ${euros(document.totals.net)}`, gap: 14 },
    ...document.totals.byRate.map((part) => ({
      text: `USt ${part.vatRate / 100} %  ${euros(part.vat)}`,
    })),
    { text: `Brutto  ${euros(document.totals.gross)}`, bold: true },
    ...(document.paymentTermsText
      ? [{ text: document.paymentTermsText, gap: 14 }]
      : []),
    ...document.legalNotes.map((text) => ({ text })),
    ...(document.closing ? [{ text: document.closing, gap: 10 }] : []),
  ];
  return textPdf(lines);
}

/** The PDF of a reminder: its title, its text, what is owed. */
export function reminderPdf(
  document: DocumentRecord,
  level: number,
): Uint8Array {
  const reminder = document.reminders.find((entry) => entry.level === level);
  return textPdf([
    { text: document.seller?.name ?? "", size: 18, bold: true },
    { text: reminder?.title ?? "", size: 15, bold: true, gap: 26 },
    { text: document.buyer.name, bold: true, gap: 22 },
    { text: reminder?.text ?? "", gap: 18 },
    { text: `${euros(reminder?.outstanding ?? 0)}`, bold: true, gap: 14 },
  ]);
}

const xmlText = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A small stand-in for the XRechnung: well-formed XML with the main figures. */
export function documentXml(document: DocumentRecord): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100">',
    `  <ID>${xmlText(document.number ?? "")}</ID>`,
    `  <IssueDate>${document.issueDate ?? ""}</IssueDate>`,
    `  <Seller>${xmlText(document.seller?.name ?? "")}</Seller>`,
    `  <Buyer>${xmlText(document.buyer.name)}</Buyer>`,
    `  <TaxBasisTotalAmount>${(document.totals.net / 100).toFixed(2)}</TaxBasisTotalAmount>`,
    `  <TaxTotalAmount currencyID="EUR">${(document.totals.vat / 100).toFixed(2)}</TaxTotalAmount>`,
    `  <GrandTotalAmount>${(document.totals.gross / 100).toFixed(2)}</GrandTotalAmount>`,
    "</rsm:CrossIndustryInvoice>",
    "",
  ].join("\n");
}

/** Keeps the PDF of an issued invoice or correcting document in the archive. */
function archivePdf(scope: Scope, document: DocumentRecord): void {
  if (!isTaxDocument(document.kind)) return;
  storeFile(
    scope.db,
    scope.now,
    {
      bytes: documentPdf(scope.db, document),
      name: pdfNameOf(document),
      contentType: "application/pdf",
    },
    "issued_pdf",
    scope.db.billing.settings.retention.documentsYears,
    { type: "document", id: document.id },
  );
}

/** A webshop order that has its invoice already must not get a second one here. */
function assertNotInvoicedByShop(db: Db, document: DocumentRecord): void {
  if (!document.reference) return;
  const order = db.orders.find(
    (entry) => entry.orderNumber === document.reference,
  );
  if (!order?.payment.invoiceNumber) return;
  throw fail(
    409,
    "BILLING_DOCUMENT_STATE",
    `The order ${order.orderNumber} has its invoice already: ${order.payment.invoiceNumber}.`,
    {
      orderNumber: order.orderNumber,
      duplicateOf: order.payment.invoiceNumber,
    },
  );
}

/**
 * The proof that the buyer's VAT id is valid, which a tax-free delivery
 * within the EU needs: a check of the contact that is not older than a
 * day, a fresh check, or, while the service is down, the admin's own
 * confirmation.
 */
function proofOfVatId(
  scope: Scope,
  document: DocumentRecord,
  confirmation: string | undefined,
): BillingVatIdCheck {
  const parsed = parseVatId(document.buyer.vatId);
  if (!parsed || parsed.country === "DE") {
    throw fail(
      400,
      "BILLING_VAT_ID_INVALID",
      "A tax-free delivery within the EU needs the VAT id of the buyer in another member state.",
      { field: "buyer.vatId" },
    );
  }
  const contact = scope.db.billing.contacts.find(
    (entry) => entry.id === document.contactId,
  );
  const kept = currentCheck(contact, parsed.vatId, scope.now);
  if (kept) return kept;
  const check = viesCheck(parsed.vatId, scope.now);
  if (check.status === "valid") {
    if (contact && contact.vatId === parsed.vatId) contact.vatIdCheck = check;
    return check;
  }
  if (check.status === "invalid") {
    throw fail(
      409,
      "BILLING_VAT_ID_INVALID",
      "The EU does not know this VAT id: the delivery cannot be tax-free.",
      { field: "buyer.vatId", vatId: parsed.vatId },
    );
  }
  if (!confirmation) {
    throw fail(
      503,
      "BILLING_VAT_ID_CHECK_UNAVAILABLE",
      "The service of the EU does not answer. Try again later, or confirm that you checked the VAT id yourself.",
      { vatId: parsed.vatId },
    );
  }
  return {
    vatId: parsed.vatId,
    status: "valid",
    checkedAt: iso(scope.now),
    source: "manual",
    requestId: null,
    name: null,
    address: null,
    note: confirmation,
  };
}

/**
 * Issues a draft: fixes the seller and the texts, gives it its number and
 * locks it. Every check comes before the first change, so a refused issue
 * leaves the draft as it was.
 */
export function issueDocument(
  scope: Scope,
  document: DocumentRecord,
  vatIdConfirmation?: string,
): void {
  const { db, now } = scope;
  if (document.status !== "draft") throw lockedError();
  const today = todayOf(now);
  assertTreatment(
    document.taxTreatment,
    document.customerType,
    document.buyer.countryCode,
  );
  const rates = allowedRates(
    db.billing.settings,
    document.taxTreatment,
    document.buyer.countryCode,
  );
  document.lines.forEach((line, index) => {
    if (!rates.includes(line.vatRate)) {
      throw validationFailed([
        {
          field: `lines.${index}.vatRate`,
          problems: [`vatRate must be one of ${rates.join(", ")}`],
        },
      ]);
    }
  });
  const tax = isTaxDocument(document.kind);
  if (tax) assertOpen(db, today, "issueDate");
  if (document.kind === "invoice") assertNotInvoicedByShop(db, document);
  const vatIdCheck =
    tax && document.taxTreatment === "intra_community"
      ? proofOfVatId(scope, document, vatIdConfirmation)
      : document.vatIdCheck;
  const fixed = {
    ...printedFieldsOf(db, document, today),
    status: "issued" as const,
    issueDate: today,
    issuedAt: iso(now),
    vatIdCheck,
  };
  const missing = missingInvoiceDetails(
    { ...document, ...fixed, number: "pending" },
    db.billing.settings,
  );
  if (missing.length > 0) {
    throw fail(
      409,
      "BILLING_DOCUMENT_INCOMPLETE",
      "This document lacks details an invoice must state. Add them and issue it again.",
      { missing },
    );
  }
  Object.assign(document, fixed, {
    number: takeNumber(db, document.kind, today),
    updatedAt: iso(now),
  });
  audit(scope, "document.issue", {
    type: "document",
    id: document.id,
    label: document.number,
    details: { kind: document.kind, gross: document.totals.gross },
  });
  archivePdf(scope, document);
}

export const lockedError = () =>
  fail(
    409,
    "BILLING_DOCUMENT_LOCKED",
    "An issued document cannot be changed or deleted. Correct an invoice with a cancellation invoice or an invoice correction.",
  );

/** A new document with nothing on it but what every document has. */
export function blankDocument(
  now: number,
  fields: Pick<
    DocumentRecord,
    | "kind"
    | "customerType"
    | "taxTreatment"
    | "buyer"
    | "language"
    | "lines"
    | "shipping"
    | "totals"
  > &
    Partial<DocumentRecord>,
): DocumentRecord {
  return {
    id: newId(now),
    status: "draft",
    number: null,
    pricesIncludeVat: fields.customerType === "b2c",
    contactId: null,
    customerId: null,
    seller: null,
    issueDate: null,
    issuedAt: null,
    dueDate: null,
    validUntil: null,
    serviceDate: null,
    serviceTo: null,
    paymentTermDays: null,
    reference: null,
    intro: null,
    closing: null,
    legalNotes: [],
    paymentTermsText: null,
    bank: null,
    notes: null,
    original: null,
    correctionReason: null,
    sourceId: null,
    sourceNumber: null,
    quotationId: null,
    vatIdCheck: null,
    paidAmount: 0,
    creditedAmount: 0,
    cancelledAt: null,
    settledAt: null,
    sentAt: null,
    sentTo: null,
    reminders: [],
    idempotencyKey: null,
    createdAt: iso(now),
    updatedAt: iso(now),
    ...fields,
  };
}

/**
 * Issues a cancellation invoice or an invoice correction for an invoice:
 * the new document carries the amounts as positive numbers and names the
 * invoice; the invoice is credited with them.
 */
export function issueCorrecting(
  scope: Scope,
  invoice: DocumentRecord,
  kind: "cancellation" | "correction",
  bill: Bill,
  reason: string,
): DocumentRecord {
  const { db, now } = scope;
  const today = todayOf(now);
  assertOpen(db, today, "issueDate");
  const draft = blankDocument(now, {
    kind,
    customerType: invoice.customerType,
    pricesIncludeVat: invoice.pricesIncludeVat,
    taxTreatment: invoice.taxTreatment,
    contactId: invoice.contactId,
    customerId: invoice.customerId,
    buyer: invoice.buyer,
    language: invoice.language,
    serviceDate: invoice.serviceDate,
    serviceTo: invoice.serviceTo,
    reference: invoice.reference,
    lines: bill.lines,
    shipping: bill.shipping,
    totals: bill.totals,
    original: {
      id: invoice.id,
      number: invoice.number ?? "",
      issueDate: invoice.issueDate ?? today,
    },
    correctionReason: reason,
    vatIdCheck: invoice.vatIdCheck,
  });
  const printed = printedFieldsOf(db, draft, today);
  const created: DocumentRecord = {
    ...draft,
    seller: printed.seller,
    legalNotes: printed.legalNotes,
    bank: printed.bank,
    status: "issued",
    issueDate: today,
    issuedAt: iso(now),
    number: takeNumber(db, kind, today),
  };
  db.billing.documents.push(created);
  invoice.creditedAmount += bill.totals.gross;
  if (kind === "cancellation") invoice.cancelledAt = iso(now);
  if (outstandingOf(invoice) === 0) invoice.settledAt = iso(now);
  invoice.updatedAt = iso(now);
  audit(
    scope,
    kind === "cancellation" ? "document.cancel" : "document.correct",
    {
      type: "document",
      id: created.id,
      label: created.number,
      details: { invoice: invoice.number, gross: bill.totals.gross, reason },
    },
  );
  archivePdf(scope, created);
  return created;
}

// --- A draft from the form ----------------------------------------------------------------

/** The form of a document, as `POST /billing/documents` takes it. */
export type DocumentInput = Omit<
  BillingDocumentInput,
  "issue" | "vatIdConfirmation" | "idempotencyKey"
>;

/**
 * A draft with the fields of the form: the buyer from the form, the contact
 * or the customer; the lines with their totals; what only one kind of
 * document keeps (the payment term of an invoice, the validity of a
 * quotation).
 */
export function draftFromInput(
  db: Db,
  input: DocumentInput,
  now: number,
): DocumentRecord {
  const settings = db.billing.settings;
  const taxTreatment = input.taxTreatment ?? "domestic";
  const contact = input.contactId
    ? db.billing.contacts.find((entry) => entry.id === input.contactId)
    : undefined;
  if (input.contactId && !contact) {
    throw fail(404, "BILLING_CONTACT_NOT_FOUND", "Contact not found.");
  }
  const customer = input.customerId
    ? db.customers.find(
        (entry) => entry.id === input.customerId && !entry.deletedAt,
      )
    : undefined;
  if (input.customerId && !customer) {
    throw fail(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
  }
  const buyer = input.buyer
    ? buyerOfInput(input.buyer)
    : contact
      ? buyerOfContact(contact)
      : customer
        ? buyerOfCustomer(customer)
        : null;
  if (!buyer) {
    throw validationFailed([
      {
        field: "buyer",
        problems: ["buyer is required without contactId and customerId"],
      },
    ]);
  }
  assertTreatment(taxTreatment, input.customerType, buyer.countryCode);
  const lines = linesOf(
    input.lines,
    taxTreatment,
    allowedRates(settings, taxTreatment, buyer.countryCode),
  );
  if (
    input.serviceTo &&
    (!input.serviceDate || input.serviceTo < input.serviceDate)
  ) {
    throw validationFailed([
      {
        field: "serviceTo",
        problems: ["serviceTo needs a serviceDate that is not later"],
      },
    ]);
  }
  const shipping = input.shipping ?? 0;
  return blankDocument(now, {
    kind: input.kind,
    customerType: input.customerType,
    taxTreatment,
    contactId: contact?.id ?? null,
    customerId: customer?.id ?? null,
    buyer,
    language: input.language ?? contact?.language ?? "de",
    serviceDate: input.serviceDate ?? null,
    serviceTo: input.serviceTo ?? null,
    paymentTermDays:
      input.kind === "invoice"
        ? (input.paymentTermDays ?? contact?.paymentTermDays ?? null)
        : null,
    validUntil: input.kind === "quote" ? (input.validUntil ?? null) : null,
    reference: input.reference ?? null,
    intro: input.intro ?? null,
    closing: input.closing ?? null,
    notes: input.notes ?? null,
    lines,
    shipping,
    totals: totalsOf(lines, shipping, input.customerType === "b2c"),
  });
}

// --- Payments and the next document ---------------------------------------------------------

/**
 * Money received for an invoice, or, with a negative amount, paid back.
 * Never more than the invoice still asks for, never more back than came in.
 */
export function recordPayment(
  scope: Scope,
  invoice: DocumentRecord,
  input: {
    amount: number;
    date: string;
    method: BillingPaymentMethod;
    reference?: string;
    note?: string;
  },
): void {
  const { db, now } = scope;
  if (input.date > todayOf(now)) {
    throw fail(
      400,
      "BILLING_PAYMENT_INVALID",
      "A payment cannot lie in the future.",
      { field: "date" },
    );
  }
  assertOpen(db, input.date, "date");
  const outstanding = outstandingOf(invoice);
  if (input.amount > 0 && input.amount > outstanding) {
    throw fail(
      400,
      "BILLING_PAYMENT_INVALID",
      "This is more than the invoice still asks for.",
      { field: "amount", outstanding: Math.max(0, outstanding) },
    );
  }
  if (input.amount < 0 && invoice.paidAmount + input.amount < 0) {
    throw fail(
      400,
      "BILLING_PAYMENT_INVALID",
      "This is more than was received for the invoice.",
      { field: "amount", paidAmount: invoice.paidAmount },
    );
  }
  const id = newId(now);
  db.billing.payments.push({
    id,
    documentId: invoice.id,
    documentNumber: invoice.number ?? "",
    amount: input.amount,
    date: input.date,
    method: input.method,
    reference: input.reference ?? null,
    note: input.note ?? null,
    voidedAt: null,
    voidReason: null,
    createdAt: iso(now),
  });
  invoice.paidAmount += input.amount;
  invoice.settledAt = outstandingOf(invoice) === 0 ? iso(now) : null;
  invoice.updatedAt = iso(now);
  audit(scope, "payment.record", {
    type: "payment",
    id,
    label: invoice.number,
    details: { amount: input.amount, date: input.date, method: input.method },
  });
}

/**
 * A quotation becomes a delivery note or an invoice, a delivery note an
 * invoice: a new draft with the same buyer and lines. An issued quotation
 * counts as accepted from then on.
 */
export function convertDocument(
  scope: Scope,
  source: DocumentRecord,
  to: "delivery_note" | "invoice",
): DocumentRecord {
  const { db, now } = scope;
  const allowed =
    (source.kind === "quote" &&
      (source.status === "issued" || source.status === "accepted")) ||
    (source.kind === "delivery_note" &&
      source.status === "issued" &&
      to === "invoice");
  if (!allowed) {
    throw fail(
      409,
      "BILLING_DOCUMENT_STATE",
      "Only an issued quotation or delivery note can be turned into the next document.",
      { kind: source.kind, status: source.status },
    );
  }
  const draft = blankDocument(now, {
    kind: to,
    customerType: source.customerType,
    pricesIncludeVat: source.pricesIncludeVat,
    taxTreatment: source.taxTreatment,
    contactId: source.contactId,
    customerId: source.customerId,
    buyer: { ...source.buyer },
    language: source.language,
    serviceDate:
      source.kind === "delivery_note" ? source.issueDate : source.serviceDate,
    paymentTermDays: to === "invoice" ? source.paymentTermDays : null,
    reference: source.reference,
    lines: source.lines.map((line) => ({ ...line })),
    shipping: source.shipping,
    totals: source.totals,
    notes: source.notes,
    sourceId: source.id,
    sourceNumber: source.number,
    quotationId: source.quotationId,
  });
  db.billing.documents.push(draft);
  if (source.kind === "quote" && source.status === "issued") {
    source.status = "accepted";
    source.updatedAt = iso(now);
  }
  audit(scope, "document.convert", {
    type: "document",
    id: draft.id,
    label: `${draft.kind} draft`,
    details: { from: source.number, to },
  });
  return draft;
}

/** What the audit log calls a document: its number, or what kind of draft it is. */
export const labelOf = (document: DocumentRecord) =>
  document.number ?? `${document.kind} draft`;
