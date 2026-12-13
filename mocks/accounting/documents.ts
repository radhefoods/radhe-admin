// Section 38: Tax & Accounting, Invoices & Documents
// (docs/reference/backend/tax-accounting.md, section 5). A document is
// uploaded under a category, read as far as the file allows, corrected,
// checked and approved; only an approved one is in the books. The checks
// are those of the API. Reading is not: the mock reads no file, it answers
// an XML invoice with demo fields and leaves a PDF or a picture to a person.

import { z } from "zod";
import type {
  AccountingAmounts,
  AccountingCategory,
  AccountingCategoryRef,
  AccountingClassification,
  AccountingDocument,
  AccountingDocumentChangeValue,
  AccountingDocumentCounts,
  AccountingDocumentData,
  AccountingDocumentDetail,
  AccountingDocumentDuplicateDetails,
  AccountingDocumentExtraction,
  AccountingDocumentFileInvalidDetails,
  AccountingDocumentHasPaymentsDetails,
  AccountingDocumentInvalidDetails,
  AccountingDocumentIssue,
  AccountingDocumentIssueCode,
  AccountingDocumentKind,
  AccountingDocumentLine,
  AccountingDocumentMimeType,
  AccountingDocumentPayment,
  AccountingDocumentPerson,
  AccountingDocumentSortField,
  AccountingDocumentStatus,
  AccountingPermission,
  AccountingTreatment,
  CursorResult,
  ListResult,
} from "../../src/lib/api/types/index.ts";
import {
  ACCOUNTING_DOCUMENT_CHANNELS,
  ACCOUNTING_DOCUMENT_COMMENT_KINDS,
  ACCOUNTING_DOCUMENT_DIRECTIONS,
  ACCOUNTING_DOCUMENT_ISSUE_SEVERITIES,
  ACCOUNTING_DOCUMENT_KINDS,
  ACCOUNTING_DOCUMENT_PAYMENT_STATUSES,
  ACCOUNTING_DOCUMENT_RULES,
  ACCOUNTING_DOCUMENT_SALES_CHANNELS,
  ACCOUNTING_DOCUMENT_SECTIONS,
  ACCOUNTING_DOCUMENT_STATUSES,
  ACCOUNTING_DOCUMENT_UPLOAD,
} from "../../src/lib/api/types/accounting-documents.ts";
import { ACCOUNTING_TREATMENTS } from "../../src/lib/api/types/accounting-setup.ts";
import type { Db } from "../db.ts";
import {
  boolParam,
  enumParam,
  fail,
  idParam,
  json,
  newId,
  noContent,
  parse,
  sortedCursorPage,
  validationFailed,
  wordsMatch,
  zId,
} from "../http.ts";
import { textPdf } from "../pdf.ts";
import type { Ctx, Router } from "../router.ts";
import { DAY, HOUR, addDays, berlinDay, iso } from "../time.ts";
import {
  ADVISER_ROLE_KEY,
  OWNER_ROLE_KEY,
  assertOpen,
  guard,
  onlyParams,
  record,
  roleKeyOf,
} from "./core.ts";
import { settingsOn } from "./setup.ts";

export interface DocumentsState {
  /** Newest first. */
  documents: AccountingDocumentDetail[];
  /** The files as they were uploaded, by document id. */
  files: Map<string, { bytes: Uint8Array; type: string; name: string }>;
  /** The last number of a reference, by year. */
  numbers: Record<string, number>;
}

type Doc = AccountingDocumentDetail;
type Person = AccountingDocumentPerson;

const BASE = "/v1/admin/accounting/documents";
const RULES = ACCOUNTING_DOCUMENT_RULES;
const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const VAT_FREE: readonly AccountingTreatment[] = [
  "zero_rated",
  "exempt",
  "reverse_charge",
  "no_vat",
];
const DOCUMENT_ONLY: readonly AccountingClassification[] = [
  "tax_document",
  "supporting_document",
];
const NOT_READABLE =
  "The file carries no invoice data, and no reading service is set up. Enter the fields by hand.";
const READING_OFF = "Reading documents is switched off in the settings.";
const NOT_APPLICABLE: AccountingDocumentPayment = {
  status: "not_applicable",
  paidAmount: 0,
  outstanding: 0,
  lastPaidAt: null,
};

const PARTY_FIELDS = [
  "name",
  "taxNumber",
  "vatId",
  "iban",
  "bic",
  "bankName",
] as const;
const DATA_FIELDS = [
  "invoiceNumber",
  "invoiceDate",
  "deliveryDate",
  "serviceFrom",
  "serviceTo",
  "dueDate",
  "paymentReference",
] as const;
const LINE_FIELDS = [
  "description",
  "quantity",
  "unit",
  "unitPrice",
  "discount",
  "net",
  "vatRate",
  "vat",
  "gross",
  "treatment",
  "deductiblePercent",
  "businessPercent",
  "categoryId",
  "subcategoryId",
  "campaignId",
] as const;

// --- Figures --------------------------------------------------------------------

const vatOnNet = (net: number, rate: number) =>
  Math.round((net * rate) / 10_000);
const signOf = (doc: Pick<Doc, "kind">) =>
  doc.kind === "credit_note" ? -1 : 1;
const sum = <T>(rows: readonly T[], of: (row: T) => number) =>
  rows.reduce((total, row) => total + of(row), 0);
const isError = (issue: AccountingDocumentIssue) => issue.severity === "error";
const isOpenRequest = (comment: Doc["comments"][number]) =>
  comment.kind === "request" && comment.resolvedAt === null;

const isDay = (value: string) =>
  DAY_PATTERN.test(value) && addDays(value, 0) === value;

function totalsOf(lines: AccountingDocumentLine[]): AccountingAmounts {
  return {
    net: sum(lines, (line) => line.net),
    vat: sum(lines, (line) => line.vat),
    gross: sum(lines, (line) => line.gross),
  };
}

/** A supplier or customer whatever the legal form and the letter case. */
function partyKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(
      /\b(gmbh|mbh|ug|ag|kg|ohg|gbr|e\.?k\.?|ltd|limited|inc|co|haftungsbeschrankt|se|bv|sarl)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// --- Categories, campaigns, people ------------------------------------------------

const categoryOf = (db: Db, id: string | null | undefined) =>
  id
    ? db.accounting.setup.categories.find((category) => category.id === id)
    : undefined;

const refOf = (category: AccountingCategory): AccountingCategoryRef => ({
  id: category.id,
  name: category.name,
  classification: category.classification,
});

function resolveCategory(
  db: Db,
  categoryId: string,
  subcategoryId?: string | null,
  allowInactive = false,
) {
  const category = categoryOf(db, categoryId);
  if (!category) {
    throw fail(404, "ACCOUNTING_CATEGORY_NOT_FOUND", "Category not found.");
  }
  if (!category.active && !allowInactive) {
    throw fail(
      409,
      "ACCOUNTING_CATEGORY_INACTIVE",
      `The category "${category.name}" is switched off and takes no new records.`,
    );
  }
  if (!subcategoryId) return { category, subcategory: null };
  const subcategory = category.subcategories.find(
    (item) => item.id === subcategoryId,
  );
  if (!subcategory) {
    throw fail(
      404,
      "ACCOUNTING_SUBCATEGORY_NOT_FOUND",
      `The category "${category.name}" has no such subcategory.`,
    );
  }
  if (!subcategory.active && !allowInactive) {
    throw fail(
      409,
      "ACCOUNTING_CATEGORY_INACTIVE",
      `The subcategory "${subcategory.name}" is switched off and takes no new records.`,
    );
  }
  return { category, subcategory };
}

function assertCampaign(db: Db, id: string | null | undefined): void {
  if (!id) return;
  if (!db.accounting.money.campaigns.some((campaign) => campaign.id === id)) {
    throw fail(404, "ACCOUNTING_CAMPAIGN_NOT_FOUND", "Campaign not found.");
  }
}

const person = (db: Db, id: string): Person => ({
  id,
  name: db.admins.find((admin) => admin.id === id)?.name ?? null,
});

const lineCategory = (
  db: Db,
  doc: Pick<Doc, "category">,
  line: Pick<AccountingDocumentLine, "categoryId">,
) => categoryOf(db, line.categoryId ?? doc.category?.id);

/** How the VAT of a line is treated: as the line says, or as its category does. */
function treatmentOf(
  db: Db,
  doc: Pick<Doc, "direction" | "category">,
  line: Pick<AccountingDocumentLine, "treatment" | "categoryId">,
): AccountingTreatment {
  if (line.treatment) return line.treatment;
  if (doc.direction === "outgoing") return "taxable";
  return lineCategory(db, doc, line)?.defaultTreatment ?? "taxable";
}

/** What is to pay of a document: its gross amount, negative for a credit note. */
function payableOf(db: Db, doc: Doc): number {
  const counted = doc.data.lines.filter((line) => {
    if (doc.direction === "outgoing") return true;
    const category = lineCategory(db, doc, line);
    return (
      category !== undefined && !DOCUMENT_ONLY.includes(category.classification)
    );
  });
  return signOf(doc) * sum(counted, (line) => line.gross);
}

function paymentOf(
  payable: number,
  paid: number,
  lastPaidAt: string,
): AccountingDocumentPayment {
  if (payable === 0) return { ...NOT_APPLICABLE };
  return {
    status:
      paid === 0
        ? "unpaid"
        : Math.abs(paid) >= Math.abs(payable)
          ? "paid"
          : "partial",
    paidAmount: paid,
    outstanding: payable - paid,
    lastPaidAt: paid === 0 ? null : lastPaidAt,
  };
}

// --- The checks, the duplicate and what follows from the fields ------------------

function checkDocument(
  db: Db,
  doc: Doc,
  usualRates: number[],
  today: string,
): AccountingDocumentIssue[] {
  const { data } = doc;
  const issues: AccountingDocumentIssue[] = [];
  const add = (
    code: AccountingDocumentIssueCode,
    message: string,
    field: string,
    expected: number | null = null,
    actual: number | null = null,
  ) =>
    issues.push({
      code,
      severity: ACCOUNTING_DOCUMENT_ISSUE_SEVERITIES[code],
      field,
      message,
      expected,
      actual,
    });

  for (const field of [
    "invoiceDate",
    "deliveryDate",
    "serviceFrom",
    "serviceTo",
    "dueDate",
  ] as const) {
    const value = data[field];
    if (value && !isDay(value))
      add("INVALID_DATE", `${field} is not a day.`, field);
  }
  const category = categoryOf(db, doc.category?.id);
  if (
    doc.direction === "incoming" &&
    data.lines.length === 0 &&
    category !== undefined &&
    DOCUMENT_ONLY.includes(category.classification)
  ) {
    return issues;
  }

  if (!data.invoiceDate) {
    add(
      "MISSING_INVOICE_DATE",
      "The date of the invoice is missing.",
      "invoiceDate",
    );
  } else if (isDay(data.invoiceDate) && data.invoiceDate > today) {
    add(
      "FUTURE_DATE",
      "The date of the invoice lies in the future.",
      "invoiceDate",
    );
  }
  if (!data.party.name?.trim()) {
    add(
      "MISSING_PARTY",
      doc.direction === "incoming"
        ? "The supplier is missing."
        : "The customer is missing.",
      "party.name",
    );
  }
  if (!data.invoiceNumber?.trim() && doc.kind !== "receipt") {
    add(
      "MISSING_INVOICE_NUMBER",
      "The invoice number is missing. Without it the input VAT may not be deductible.",
      "invoiceNumber",
    );
  }
  if (data.currency && data.currency !== "EUR") {
    add(
      "CURRENCY_UNSUPPORTED",
      `The document is in ${data.currency}. The books are kept in EUR: enter the amounts in EUR.`,
      "currency",
    );
  }
  if (
    data.dueDate &&
    data.invoiceDate &&
    isDay(data.dueDate) &&
    data.dueDate < data.invoiceDate
  ) {
    add(
      "DUE_BEFORE_INVOICE",
      "The due date lies before the invoice date.",
      "dueDate",
    );
  }
  if (data.lines.length === 0) {
    add("NO_LINES", "The document has no line with an amount.", "lines");
    return issues;
  }

  data.lines.forEach((line, index) => {
    const treatment = treatmentOf(db, doc, line);
    if (line.net + line.vat !== line.gross) {
      add(
        "LINE_SUM_MISMATCH",
        `Line ${index + 1}: net and VAT do not add up to the gross amount.`,
        `lines.${index}.gross`,
        line.net + line.vat,
        line.gross,
      );
    }
    if (VAT_FREE.includes(treatment) && line.vat !== 0) {
      add(
        "VAT_NOT_EXPECTED",
        `Line ${index + 1} carries VAT, but its VAT treatment (${treatment}) has none.`,
        `lines.${index}.vat`,
        0,
        line.vat,
      );
    }
    if (!usualRates.includes(line.vatRate)) {
      add(
        "UNUSUAL_VAT_RATE",
        `Line ${index + 1} has a VAT rate of ${line.vatRate / 100} %.`,
        `lines.${index}.vatRate`,
      );
    }
  });

  const taxed = data.lines.filter(
    (line) => !VAT_FREE.includes(treatmentOf(db, doc, line)),
  );
  for (const rate of new Set(taxed.map((line) => line.vatRate))) {
    const group = taxed.filter((line) => line.vatRate === rate);
    const expected = vatOnNet(
      sum(group, (line) => line.net),
      rate,
    );
    const actual = sum(group, (line) => line.vat);
    if (Math.abs(expected - actual) > group.length) {
      add(
        "VAT_MISMATCH",
        `The VAT at ${rate / 100} % does not match the net amount at that rate.`,
        "lines",
        expected,
        actual,
      );
    }
  }

  const sums = totalsOf(data.lines);
  const mismatch = {
    net: "TOTAL_NET_MISMATCH",
    vat: "TOTAL_VAT_MISMATCH",
    gross: "TOTAL_GROSS_MISMATCH",
  } as const;
  for (const key of ["net", "vat", "gross"] as const) {
    if (sums[key] !== data.totals[key]) {
      add(
        mismatch[key],
        `The ${key} total does not equal the sum of the lines.`,
        `totals.${key}`,
        sums[key],
        data.totals[key],
      );
    }
  }

  const deductible = taxed.some(
    (line) => treatmentOf(db, doc, line) !== "non_deductible" && line.vat !== 0,
  );
  if (
    doc.direction === "incoming" &&
    deductible &&
    Math.abs(data.totals.gross) > 25_000 &&
    !data.party.vatId?.trim() &&
    !data.party.taxNumber?.trim()
  ) {
    add(
      "MISSING_TAX_ID",
      "The supplier has neither a VAT ID nor a tax number. Above 250 EUR an invoice needs one for the input VAT to be deductible.",
      "party.vatId",
    );
  }
  return issues;
}

const hashes = new WeakMap<Uint8Array, string>();

function hashOf(bytes: Uint8Array): string {
  let hash = hashes.get(bytes);
  if (hash === undefined) {
    let value = 0x811c9dc5;
    for (const byte of bytes) value = Math.imul(value ^ byte, 0x01000193) >>> 0;
    hash = `${bytes.length}:${value.toString(16)}`;
    hashes.set(bytes, hash);
  }
  return hash;
}

/** The oldest document before this one with the same file, or the same supplier and number. */
function duplicateOf(
  state: DocumentsState,
  doc: Doc,
): { other: Doc; sameFile: boolean } | null {
  const bytes = doc.file ? state.files.get(doc.id)?.bytes : undefined;
  const sameFile = (other: Doc) => {
    const theirs = other.file ? state.files.get(other.id)?.bytes : undefined;
    return (
      bytes !== undefined &&
      theirs !== undefined &&
      hashOf(theirs) === hashOf(bytes)
    );
  };
  const key = partyKey(doc.data.party.name ?? "");
  const number = doc.data.invoiceNumber?.trim();
  const other = [...state.documents]
    .reverse()
    .find(
      (candidate) =>
        candidate.id < doc.id &&
        (sameFile(candidate) ||
          (key !== "" &&
            Boolean(number) &&
            candidate.direction === doc.direction &&
            candidate.kind === doc.kind &&
            candidate.data.invoiceNumber === number &&
            partyKey(candidate.data.party.name ?? "") === key)),
    );
  return other ? { other, sameFile: sameFile(other) } : null;
}

/** Brings up to date what is derived: names, treatments, the checks, the duplicate, the row. */
function refresh(db: Db, state: DocumentsState, doc: Doc, now: number): void {
  const { data } = doc;
  const category = categoryOf(db, doc.category?.id);
  if (category) {
    const subcategory = category.subcategories.find(
      (item) => item.id === doc.subcategory?.id,
    );
    doc.category = refOf(category);
    doc.subcategory = subcategory
      ? { id: subcategory.id, name: subcategory.name }
      : null;
  }
  for (const lines of [data.lines, doc.extraction?.values?.lines ?? []]) {
    for (const line of lines)
      line.effectiveTreatment = treatmentOf(db, doc, line);
  }
  const unread =
    (doc.status === "uploaded" || doc.status === "processing") &&
    doc.extraction === null;
  const rates = settingsOn(
    db,
    data.invoiceDate && isDay(data.invoiceDate) ? data.invoiceDate : undefined,
  ).vatRates;
  const issues = unread
    ? []
    : checkDocument(
        db,
        doc,
        [0, rates.standard, rates.reduced],
        berlinDay(now),
      );
  const duplicate = duplicateOf(state, doc);
  if (duplicate) {
    issues.push({
      code: "DUPLICATE",
      severity: "warning",
      field: null,
      message: `${duplicate.other.reference} has ${duplicate.sameFile ? "the same file" : "the same supplier and invoice number"}.`,
      expected: null,
      actual: null,
    });
  }
  doc.issues = issues;
  doc.duplicateOf = duplicate
    ? { id: duplicate.other.id, reference: duplicate.other.reference }
    : null;
  doc.duplicate = duplicate !== null;
  doc.party = data.party.name;
  doc.invoiceNumber = data.invoiceNumber;
  doc.invoiceDate = data.invoiceDate;
  doc.dueDate = data.dueDate;
  doc.currency = data.currency;
  doc.totals = { ...data.totals };
  doc.signedGross = signOf(doc) * data.totals.gross;
  doc.openRequests = doc.comments.filter(isOpenRequest).length;
  doc.readerAvailable = false;
}

/** The list row of a stored document. */
export function documentRow(
  detail: AccountingDocumentDetail,
): AccountingDocument {
  const { data } = detail;
  return {
    id: detail.id,
    reference: detail.reference,
    direction: detail.direction,
    kind: detail.kind,
    channel: detail.channel,
    status: detail.status,
    category: detail.category,
    subcategory: detail.subcategory,
    campaignId: detail.campaignId,
    party: data.party.name,
    invoiceNumber: data.invoiceNumber,
    invoiceDate: data.invoiceDate,
    dueDate: data.dueDate,
    currency: data.currency,
    totals: { ...data.totals },
    signedGross: signOf(detail) * data.totals.gross,
    file: detail.file,
    extraction: detail.extraction
      ? { status: detail.extraction.status, method: detail.extraction.method }
      : null,
    issues: {
      errors: detail.issues.filter(isError).length,
      warnings: detail.issues.filter((issue) => !isError(issue)).length,
    },
    duplicate: detail.duplicateOf !== null,
    paidPrivately: detail.paidPrivately,
    recurring: detail.recurring,
    orderNumbers: detail.orderNumbers,
    payment: detail.payment,
    openRequests: detail.comments.filter(isOpenRequest).length,
    approvedAt: detail.approvedAt,
    uploadedAt: detail.uploadedAt,
  };
}

// --- Making documents ------------------------------------------------------------

function emptyData(): AccountingDocumentData {
  return {
    party: {
      name: null,
      addressLines: [],
      taxNumber: null,
      vatId: null,
      iban: null,
      bic: null,
      bankName: null,
    },
    invoiceNumber: null,
    invoiceDate: null,
    deliveryDate: null,
    serviceFrom: null,
    serviceTo: null,
    dueDate: null,
    paymentReference: null,
    currency: "EUR",
    lines: [],
    totals: { net: 0, vat: 0, gross: 0 },
  };
}

type Filing = Pick<
  Doc,
  | "direction"
  | "kind"
  | "channel"
  | "status"
  | "category"
  | "subcategory"
  | "campaignId"
  | "paidPrivately"
  | "recurring"
  | "orderNumbers"
>;

/** A new document with its reference and the first step of its history. */
function blank(
  state: DocumentsState,
  at: number,
  by: Person | null,
  filing: Filing,
  action: "uploaded" | "created",
): Doc {
  const year = berlinDay(at).slice(0, 4);
  const number = (state.numbers[year] ?? 0) + 1;
  state.numbers[year] = number;
  return {
    id: newId(at),
    reference: `DOC-${year}-${String(number).padStart(6, "0")}`,
    ...filing,
    party: null,
    invoiceNumber: null,
    invoiceDate: null,
    dueDate: null,
    currency: "EUR",
    totals: { net: 0, vat: 0, gross: 0 },
    signedGross: 0,
    file: null,
    extraction: null,
    issues: [],
    duplicate: false,
    payment: { ...NOT_APPLICABLE },
    openRequests: 0,
    approvedAt: null,
    uploadedAt: iso(at),
    data: emptyData(),
    duplicateOf: null,
    comments: [],
    history: [{ at: iso(at), by, action, changes: [], note: null }],
    revision: 0,
    approvedBy: null,
    uploadedBy: by,
    readerAvailable: false,
  };
}

function newLine(
  db: Db,
  doc: Pick<Doc, "direction" | "category">,
  at: number,
  description: string,
  net: number,
  vatRate: number,
  quantity: number | null = null,
  treatment: AccountingTreatment | null = null,
  categoryId: string | null = null,
): AccountingDocumentLine {
  const effectiveTreatment = treatmentOf(db, doc, { treatment, categoryId });
  const vat = VAT_FREE.includes(effectiveTreatment)
    ? 0
    : vatOnNet(net, vatRate);
  return {
    id: newId(at),
    description,
    quantity,
    unit: quantity === null ? null : "Stk",
    unitPrice: quantity ? Math.round((net / quantity) * 100) / 100 : null,
    discount: null,
    net,
    vatRate,
    vat,
    gross: net + vat,
    treatment,
    effectiveTreatment,
    deductiblePercent: null,
    businessPercent: null,
    categoryId,
    subcategoryId: null,
    campaignId: null,
  };
}

// --- Files -----------------------------------------------------------------------

interface Upload {
  name: string;
  bytes: Uint8Array;
  mimeType: AccountingDocumentMimeType;
}

/** What a file is, by its first bytes; the name is not believed. */
function mimeOf(bytes: Uint8Array): AccountingDocumentMimeType | null {
  if (bytes.length < 5) return null;
  if (String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") {
    return "application/pdf";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((byte, index) => bytes[index] === byte)) return "image/png";
  const head = new TextDecoder()
    .decode(bytes.subarray(0, 200))
    .replace(/^﻿/, "")
    .trimStart();
  if (/^<\?xml\b/.test(head) || /^<[A-Za-z_][\w.:-]*[\s>]/.test(head)) {
    return "application/xml";
  }
  return null;
}

function tooLarge(file: File): void {
  if (file.size > ACCOUNTING_DOCUMENT_UPLOAD.maxBytes) {
    throw fail(413, "FILE_TOO_LARGE", "The file is larger than 15 MB.");
  }
}

async function inspect(file: File): Promise<Upload> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = mimeOf(bytes);
  if (!mimeType) {
    const details: AccountingDocumentFileInvalidDetails = { file: file.name };
    throw fail(
      400,
      "ACCOUNTING_DOCUMENT_FILE_INVALID",
      `"${file.name}" is not a PDF, a JPEG, a PNG or an XML invoice.`,
      details,
    );
  }
  const base = file.name.split(/[\\/]/).pop() ?? "";
  const name =
    base

      .replace(/[\u0000-\u001f"<>|:*?]/g, "")
      .trim()
      .slice(0, 150) || "document";
  return { name, bytes, mimeType };
}

function attach(state: DocumentsState, doc: Doc, file: Upload): void {
  doc.file = {
    name: file.name,
    mimeType: file.mimeType,
    size: file.bytes.length,
  };
  state.files.set(doc.id, {
    bytes: file.bytes,
    type: file.mimeType,
    name: file.name,
  });
}

async function formOf(request: Request, field: string): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw fail(
      400,
      "ACCOUNTING_DOCUMENT_FILE_MISSING",
      `Send the file in the form field "${field}".`,
    );
  }
}

function storedBytes(ctx: Ctx, doc: Doc): Uint8Array {
  const stored = ctx.db.accounting.documents.files.get(doc.id);
  if (!stored) {
    throw fail(
      503,
      "STORAGE_UNAVAILABLE",
      "The file could not be read from the storage. Please try again.",
    );
  }
  return stored.bytes;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A ZIP whose files are stored as they are, not compressed. */
function zipOf(entries: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(12, 0x21, true);
    view.setUint32(14, crc32(entry.bytes), true);
    view.setUint32(18, entry.bytes.length, true);
    view.setUint32(22, entry.bytes.length, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    const listed = new Uint8Array(46 + name.length);
    const listedView = new DataView(listed.buffer);
    listedView.setUint32(0, 0x02014b50, true);
    listedView.setUint16(4, 20, true);
    listed.set(local.subarray(4, 30), 6);
    listedView.setUint32(42, offset, true);
    listed.set(name, 46);
    parts.push(local, entry.bytes);
    directory.push(listed);
    offset += local.length + entry.bytes.length;
  }
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(
    12,
    sum(directory, (part) => part.length),
    true,
  );
  endView.setUint32(16, offset, true);
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(sum(all, (part) => part.length));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// --- Reading a file --------------------------------------------------------------

/** What the mock "reads" from an XML invoice: demo fields, one of them missing. */
function xmlValues(db: Db, doc: Doc, now: number): AccountingDocumentData {
  const today = berlinDay(now);
  const rate = categoryOf(db, doc.category?.id)?.defaultVatRate ?? 700;
  const number = `XR-${doc.reference.slice(-6)}`;
  const lines = [
    newLine(db, doc, now, "Basmati Reis 5 kg", 23_000, rate, 20),
    newLine(db, doc, now, "Toor Dal 1 kg", 9800, rate, 40),
  ];
  return {
    ...emptyData(),
    party: {
      name: "Asia Import GmbH",
      addressLines: ["Hafenstraße 1", "20095 Hamburg"],
      taxNumber: null,
      vatId: null,
      iban: "DE02120300000000202051",
      bic: "BYLADEM1001",
      bankName: null,
    },
    invoiceNumber: number,
    invoiceDate: addDays(today, -2),
    deliveryDate: addDays(today, -3),
    dueDate: addDays(today, 12),
    paymentReference: number,
    lines,
    totals: totalsOf(lines),
  };
}

/** Reads the file and takes the values over, unless a person corrected the document already. */
function read(ctx: Ctx, doc: Doc, by: Person | null): void {
  const { db, now } = ctx;
  const at = iso(now);
  const earlier = doc.extraction?.status === "done" ? doc.extraction : null;
  const skipped = (error: string): AccountingDocumentExtraction => ({
    status: "skipped",
    method: "none",
    at,
    error,
    uncertain: [],
    missing: [],
    values: null,
  });
  let outcome: AccountingDocumentExtraction;
  if (!settingsOn(db).extraction.enabled) outcome = skipped(READING_OFF);
  else if (earlier) outcome = { ...earlier, at };
  else if (doc.file?.mimeType === "application/xml") {
    outcome = {
      status: "done",
      method: "xrechnung",
      at,
      error: null,
      uncertain: ["dueDate"],
      missing: ["party.vatId"],
      values: xmlValues(db, doc, now),
    };
  } else outcome = skipped(NOT_READABLE);
  doc.extraction = outcome;
  if (
    outcome.values &&
    !doc.history.some((event) => event.action === "corrected")
  ) {
    doc.data = structuredClone(outcome.values);
    for (const line of doc.data.lines) line.id = newId(now);
  }
  doc.status = "pending_review";
  doc.history.push({
    at,
    by,
    action: outcome.status === "done" ? "extracted" : "extraction_skipped",
    changes: [],
    note: outcome.status === "done" ? outcome.method : outcome.error,
  });
  refresh(db, db.accounting.documents, doc, now);
}

// --- Bodies ----------------------------------------------------------------------

const zDay = z.string().regex(DAY_PATTERN, "must be a day, YYYY-MM-DD");
const zText = (max: number) => z.string().max(max).nullish();
const zMoney = z.number().int().min(-RULES.centsMax).max(RULES.centsMax);
const zPercent = z
  .number()
  .min(0)
  .max(RULES.percentMax)
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7,
    "must have at most 2 decimal places",
  )
  .nullish();

const zLine = z.strictObject({
  id: zId.optional(),
  description: z.string().max(RULES.lineDescriptionMax).optional(),
  quantity: z.number().optional(),
  unit: z.string().max(RULES.lineUnitMax).optional(),
  unitPrice: z.number().optional(),
  discount: z.number().int().optional(),
  net: zMoney,
  vatRate: z.number().int().min(0).max(RULES.vatRateMax),
  vat: zMoney.optional(),
  gross: zMoney.optional(),
  treatment: z.enum(ACCOUNTING_TREATMENTS).nullish(),
  deductiblePercent: zPercent,
  businessPercent: zPercent,
  categoryId: zId.nullish(),
  subcategoryId: zId.nullish(),
  campaignId: zId.nullish(),
});

const zData = z.strictObject({
  party: z
    .strictObject({
      name: zText(RULES.partyNameMax),
      addressLines: z
        .array(z.string().max(RULES.addressLineMax))
        .max(RULES.addressLinesMax)
        .nullish(),
      taxNumber: zText(RULES.taxNumberMax),
      vatId: zText(RULES.vatIdMax),
      iban: zText(RULES.ibanMax),
      bic: zText(RULES.bicMax),
      bankName: zText(RULES.bankNameMax),
    })
    .optional(),
  invoiceNumber: zText(RULES.invoiceNumberMax),
  invoiceDate: zDay.nullish(),
  deliveryDate: zDay.nullish(),
  serviceFrom: zDay.nullish(),
  serviceTo: zDay.nullish(),
  dueDate: zDay.nullish(),
  paymentReference: zText(RULES.paymentReferenceMax),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "currency is three capital letters")
    .optional(),
  lines: z.array(zLine).max(RULES.linesMax).optional(),
  totals: z.strictObject({ net: zMoney, vat: zMoney, gross: zMoney }).nullish(),
});

const flagFields = {
  kind: z.enum(ACCOUNTING_DOCUMENT_KINDS).optional(),
  channel: z.enum(ACCOUNTING_DOCUMENT_CHANNELS).optional(),
  paidPrivately: z.boolean().optional(),
  recurring: z.boolean().optional(),
  orderNumbers: z
    .array(z.string().max(RULES.orderNumberMax))
    .max(RULES.orderNumbersMax)
    .optional(),
};

const manualBody = z.strictObject({
  ...flagFields,
  direction: z.enum(ACCOUNTING_DOCUMENT_DIRECTIONS).optional(),
  categoryId: zId.optional(),
  subcategoryId: zId.optional(),
  campaignId: zId.optional(),
  data: zData,
});

const updateBody = z.strictObject({
  ...flagFields,
  data: zData.optional(),
  note: z.string().max(RULES.noteMax).optional(),
});

const filedFields = {
  subcategoryId: zId.nullish(),
  campaignId: zId.nullish(),
};

const classifyBody = z.strictObject({
  categoryId: zId.optional(),
  ...filedFields,
  lines: z
    .array(
      z.strictObject({ id: zId, categoryId: zId.nullish(), ...filedFields }),
    )
    .max(RULES.linesMax)
    .optional(),
});

const approveBody = z.strictObject({
  acceptDuplicate: z.boolean().optional(),
  note: z.string().max(RULES.noteMax).optional(),
});

const noteBody = z.strictObject({
  note: z.string().min(RULES.noteMin).max(RULES.noteMax),
});

const commentBody = z.strictObject({
  text: z.string().min(RULES.commentMin).max(RULES.commentMax),
  kind: z.enum(ACCOUNTING_DOCUMENT_COMMENT_KINDS).optional(),
});

const downloadBody = z.strictObject({
  ids: z.array(zId).min(1).max(RULES.downloadMax),
});

const uploadFields = z.strictObject({
  categoryId: zId,
  subcategoryId: zId.optional(),
  campaignId: zId.optional(),
  kind: z.enum(ACCOUNTING_DOCUMENT_KINDS).optional(),
});

type DataInput = z.output<typeof zData>;
type LineInput = z.output<typeof zLine>;

const orderNumbersOf = (numbers: string[]) => [
  ...new Set(numbers.map((item) => item.trim()).filter(Boolean)),
];

function lineOf(
  db: Db,
  doc: Doc,
  input: LineInput,
  previous: AccountingDocumentLine | undefined,
  now: number,
): AccountingDocumentLine {
  let categoryId: string | null = null;
  let subcategoryId: string | null = null;
  if (input.categoryId) {
    const filed = resolveCategory(
      db,
      input.categoryId,
      input.subcategoryId,
      previous?.categoryId === input.categoryId,
    );
    categoryId = filed.category.id;
    subcategoryId = filed.subcategory?.id ?? null;
  } else if (input.subcategoryId && doc.category) {
    const filed = resolveCategory(
      db,
      doc.category.id,
      input.subcategoryId,
      true,
    );
    subcategoryId = filed.subcategory?.id ?? null;
  }
  assertCampaign(db, input.campaignId);
  const treatment = input.treatment ?? null;
  const effectiveTreatment = treatmentOf(db, doc, { treatment, categoryId });
  const vat =
    input.vat ??
    (VAT_FREE.includes(effectiveTreatment)
      ? 0
      : vatOnNet(input.net, input.vatRate));
  return {
    id: previous?.id ?? newId(now),
    description: input.description ?? "",
    quantity: input.quantity ?? null,
    unit: input.unit ?? null,
    unitPrice: input.unitPrice ?? null,
    discount: input.discount ?? null,
    net: input.net,
    vatRate: input.vatRate,
    vat,
    gross: input.gross ?? input.net + vat,
    treatment,
    effectiveTreatment,
    deductiblePercent: input.deductiblePercent ?? null,
    businessPercent: input.businessPercent ?? null,
    categoryId,
    subcategoryId,
    campaignId: input.campaignId ?? null,
  };
}

/** Takes over the fields a person sent. A field that is left out stays; `null` empties it. */
function applyData(db: Db, doc: Doc, input: DataInput, now: number): void {
  const { data } = doc;
  if (input.party) {
    for (const field of PARTY_FIELDS) {
      const value = input.party[field];
      if (value !== undefined) data.party[field] = value;
    }
    if (input.party.addressLines !== undefined) {
      data.party.addressLines = input.party.addressLines ?? [];
    }
  }
  for (const field of DATA_FIELDS) {
    const value = input[field];
    if (value !== undefined) data[field] = value;
  }
  if (input.currency !== undefined) data.currency = input.currency;
  if (input.lines !== undefined) {
    const previous = new Map(data.lines.map((line) => [line.id, line]));
    data.lines = input.lines.map((line) =>
      lineOf(db, doc, line, previous.get(line.id ?? ""), now),
    );
    if (input.totals === undefined) data.totals = totalsOf(data.lines);
  }
  if (input.totals !== undefined) {
    data.totals = input.totals ?? totalsOf(data.lines);
  }
}

// --- The history of a document ---------------------------------------------------

type Flat = Record<string, AccountingDocumentChangeValue>;

/** The fields of a document as one flat record, to tell what a change changed. */
function flat(doc: Doc): Flat {
  const { data } = doc;
  const out: Flat = {
    kind: doc.kind,
    channel: doc.channel,
    categoryId: doc.category?.id ?? null,
    subcategoryId: doc.subcategory?.id ?? null,
    campaignId: doc.campaignId,
    paidPrivately: doc.paidPrivately,
    recurring: doc.recurring,
    orderNumbers: doc.orderNumbers.join(", "),
    currency: data.currency,
    "party/addressLines": data.party.addressLines.join(", "),
    "totals/net": data.totals.net,
    "totals/vat": data.totals.vat,
    "totals/gross": data.totals.gross,
    lineCount: data.lines.length,
  };
  for (const field of PARTY_FIELDS) out[`party/${field}`] = data.party[field];
  for (const field of DATA_FIELDS) out[field] = data[field];
  data.lines.forEach((line, index) => {
    for (const field of LINE_FIELDS) {
      out[`lines/${index + 1}/${field}`] = line[field];
    }
  });
  return out;
}

/** Writes a correction or a classification with what differs, as the API does. */
function recordChange(
  ctx: Ctx,
  doc: Doc,
  before: Flat,
  action: "corrected" | "classified",
  permission: AccountingPermission,
  note?: string,
): void {
  const after = flat(doc);
  const fields = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ].filter((field) => (before[field] ?? null) !== (after[field] ?? null));
  if (fields.length > 0 || note) {
    doc.history.push({
      at: iso(ctx.now),
      by: person(ctx.db, ctx.admin.id),
      action,
      changes: fields.map((field) => ({
        field: field.replaceAll("/", "."),
        from: before[field] ?? null,
        to: after[field] ?? null,
      })),
      note: note ?? null,
    });
  }
  if (fields.length === 0) return;
  const only = (source: Flat) =>
    Object.fromEntries(fields.map((field) => [field, source[field] ?? null]));
  record(ctx, {
    action: `document.${action === "corrected" ? "correct" : "classify"}`,
    entityType: "document",
    entityId: doc.id,
    label: doc.reference,
    before: only(before),
    after: only(after),
    permission,
    note,
  });
}

// --- The demo data ---------------------------------------------------------------

type LineSpec = [
  description: string,
  net: number,
  vatRate: number,
  quantity?: number | null,
  treatment?: AccountingTreatment | null,
  /** A category of its own, by classification. */
  own?: AccountingClassification,
];

interface Spec {
  /** Days the invoice lies back; negative: dated in the future. */
  ago: number;
  /** Days after the invoice it was uploaded; 1 when left out. */
  lag?: number;
  /** The classification of its category; `null`: a sale outside the shop. */
  cls: AccountingClassification | null;
  /** `null`: a scan nobody typed in yet. */
  party: string | null;
  number: string | null;
  lines: LineSpec[];
  kind?: AccountingDocumentKind;
  /** Left out: approved. */
  status?: AccountingDocumentStatus;
  paid?: "paid" | "partial";
  /** Days after the invoice it is due; 14 when left out, `null`: no due date. */
  due?: number | null;
  /** The subcategory, by its place in the category. */
  sub?: number;
  channel?: "offline" | "wholesale";
  /** Read as data; left out: not readable, typed in by a person. */
  read?: "zugferd" | "xrechnung";
  unsure?: string[];
  missing?: string[];
  /** Entered by hand, without a file. */
  manual?: boolean;
  recurring?: boolean;
  private?: boolean;
  orders?: string[];
  currency?: string;
  /** Cents by which the printed total, or the gross of the first line, is off. */
  off?: { totals?: number; line?: number };
  /** The reason of "needs correction", or of the reopening. */
  note?: string;
  /** Approved once, then reopened. */
  reopened?: boolean;
  talk?: ["request" | "resolved" | "comment", string][];
}

const PARTIES: Record<string, [street: string, city: string, vatId: string]> = {
  "Asia Import GmbH": ["Hafenstraße 1", "20095 Hamburg", "DE123456789"],
  "Spice Route Großhandel GmbH": [
    "Großmarktstraße 14",
    "50968 Köln",
    "DE284517093",
  ],
  "Basmati Handelskontor KG": [
    "Am Sandtorkai 30",
    "20457 Hamburg",
    "DE811204567",
  ],
  "DHL Paket GmbH": ["Sträßchensweg 10", "53113 Bonn", "DE813312345"],
  "Fulfilment Nord GmbH": ["Logistikring 7", "21079 Hamburg", "DE298114502"],
  "Verpackung Schmitz GmbH": [
    "Industriestraße 22",
    "50735 Köln",
    "DE122764418",
  ],
  "Google Ireland Limited": [
    "Gordon House, Barrow Street",
    "Dublin 4, Irland",
    "IE6388047V",
  ],
  "Meta Platforms Ireland Limited": [
    "Merrion Road",
    "Dublin 4, Irland",
    "IE9692928F",
  ],
  "Druckerei Lehmann e.K.": ["Venloer Straße 301", "50823 Köln", "DE215509127"],
  "Immobilien Becker GbR": ["Aachener Straße 88", "50674 Köln", "DE301177264"],
  "Hetzner Online GmbH": [
    "Industriestraße 25",
    "91710 Gunzenhausen",
    "DE812871812",
  ],
  "Kanzlei Weber Steuerberatung": [
    "Hohenzollernring 12",
    "50672 Köln",
    "DE266410935",
  ],
  "Personalservice Rhein GmbH": [
    "Deutz-Mülheimer Straße 40",
    "51063 Köln",
    "DE318220771",
  ],
  "Büromarkt Böttcher AG": ["Brüsseler Straße 3", "07747 Jena", "DE813164483"],
  "Telekom Deutschland GmbH": [
    "Landgrabenweg 151",
    "53227 Bonn",
    "DE122265872",
  ],
  "Stadtwerke Köln GmbH": ["Parkgürtel 24", "50823 Köln", "DE122795522"],
  "Restaurant Taj Mahal GmbH": [
    "Zülpicher Straße 19",
    "50674 Köln",
    "DE307715420",
  ],
  "Hotel Rheinblick GmbH": ["Rheinuferstraße 5", "50996 Köln", "DE254098116"],
};

const RICE: LineSpec[] = [
  ["Basmati Reis 5 kg", 46_000, 700, 40],
  ["Toor Dal 1 kg", 19_600, 700, 80],
];
const RENT: LineSpec[] = [["Miete Lagerraum", 65_000, 1900]];

const SPECS: Spec[] = [
  // Goods
  {
    ago: 3,
    lag: 0,
    cls: "product_purchase",
    party: "Asia Import GmbH",
    number: "RE-2291",
    lines: RICE,
    read: "zugferd",
  },
  {
    ago: 12,
    cls: "product_purchase",
    party: "Spice Route Großhandel GmbH",
    number: "SR-10482",
    lines: [
      ["Garam Masala 100 g", 14_400, 700, 120],
      ["Kurkuma gemahlen 250 g", 9900, 700, 60],
    ],
    paid: "paid",
  },
  {
    ago: 26,
    cls: "product_purchase",
    party: "Asia Import GmbH",
    number: "RE-2240",
    lines: [
      ["Atta Weizenmehl 10 kg", 38_400, 700, 32],
      ["Ghee 1 l", 27_000, 700, 30],
    ],
    paid: "partial",
  },
  {
    ago: 41,
    cls: "product_purchase",
    party: "Basmati Handelskontor KG",
    number: "BH-0871",
    lines: [["Basmati Reis 20 kg Sack", 84_000, 700, 20]],
    paid: "paid",
    read: "zugferd",
  },
  {
    ago: 8,
    cls: "product_purchase",
    party: "Spice Route Großhandel GmbH",
    number: "SR-10511",
    lines: [
      ["Chana Dal 2 kg", 21_000, 700, 50],
      ["Frachtkosten", 3900, 1900, null, null, "delivery_expense"],
    ],
  },
  {
    ago: 75,
    cls: "product_purchase",
    party: "Asia Import GmbH",
    number: "RE-2105",
    lines: [
      ["Papadam 200 g", 12_600, 700, 90],
      ["Mango Pickle 400 g", 15_300, 700, 60],
    ],
    paid: "paid",
  },
  {
    ago: 132,
    cls: "product_purchase",
    party: "Spice Route Großhandel GmbH",
    number: "SR-9811",
    lines: [["Gewürzmischungen sortiert", 31_200, 700, 130]],
    paid: "paid",
  },
  {
    ago: 215,
    cls: "product_purchase",
    party: "Basmati Handelskontor KG",
    number: "BH-0514",
    lines: [["Basmati Reis 20 kg Sack", 63_000, 700, 15]],
    paid: "paid",
  },
  {
    ago: 330,
    cls: "product_purchase",
    party: "Asia Import GmbH",
    number: "RE-1688",
    lines: [["Erstausstattung Sortiment", 148_000, 700]],
    paid: "paid",
  },
  {
    ago: 20,
    cls: "product_purchase",
    party: "Asia Import GmbH",
    number: "GS-0412",
    kind: "credit_note",
    lines: [["Gutschrift Bruchware Ghee 1 l", 5400, 700, 6]],
    due: null,
  },
  // Delivery, supplier services, packaging
  {
    ago: 5,
    cls: "delivery_expense",
    party: "DHL Paket GmbH",
    number: "4471120938",
    sub: 0,
    lines: [["Paketversand", 31_800, 1900, 106]],
    orders: ["RF-1012", "RF-1015"],
  },
  {
    ago: 35,
    cls: "delivery_expense",
    party: "DHL Paket GmbH",
    number: "4471098211",
    sub: 0,
    lines: [["Paketversand", 28_200, 1900, 94]],
    paid: "paid",
    recurring: true,
  },
  {
    ago: 165,
    cls: "delivery_expense",
    party: "DHL Paket GmbH",
    number: "4470911377",
    sub: 0,
    lines: [["Paketversand", 19_500, 1900, 65]],
    paid: "paid",
  },
  {
    ago: 21,
    cls: "supplier_service_expense",
    party: "Fulfilment Nord GmbH",
    number: "FN-0311",
    lines: [
      ["Lagerung und Kommissionierung", 42_000, 1900],
      ["Retourenbearbeitung", 6500, 1900, 13],
    ],
    talk: [
      ["request", "Bitte den Leistungsnachweis zur Rechnung nachreichen."],
    ],
  },
  {
    ago: 52,
    cls: "supplier_service_expense",
    party: "Fulfilment Nord GmbH",
    number: "FN-0274",
    lines: [["Lagerung und Kommissionierung", 39_500, 1900]],
    paid: "paid",
  },
  {
    ago: 15,
    cls: "packaging_expense",
    party: "Verpackung Schmitz GmbH",
    number: "88213",
    sub: 0,
    lines: [
      ["Versandkartons 30 × 20 × 15 cm", 18_500, 1900, 500],
      ["Paketband braun", 2400, 1900, 24],
    ],
    paid: "paid",
  },
  {
    ago: 98,
    cls: "packaging_expense",
    party: "Verpackung Schmitz GmbH",
    number: "87102",
    sub: 1,
    lines: [["Etiketten 100 × 150 mm", 7800, 1900, 12]],
    paid: "paid",
  },
  // Marketing
  {
    ago: 6,
    cls: "marketing_expense",
    party: "Google Ireland Limited",
    number: "5123884411",
    sub: 0,
    lines: [["Google Ads Klickkosten", 24_000, 1900, null, "reverse_charge"]],
    paid: "paid",
    recurring: true,
    read: "zugferd",
  },
  {
    ago: 37,
    cls: "marketing_expense",
    party: "Meta Platforms Ireland Limited",
    number: "FBADS-204-1077",
    sub: 1,
    lines: [["Meta Ads Kampagne", 15_000, 1900, null, "reverse_charge"]],
    paid: "paid",
  },
  {
    ago: 58,
    cls: "marketing_expense",
    party: "Druckerei Lehmann e.K.",
    number: "2291-F",
    lines: [["Flyer DIN lang", 21_000, 1900, 5000]],
    paid: "partial",
  },
  // Running costs
  {
    ago: 10,
    cls: "operating_expense",
    party: "Immobilien Becker GbR",
    number: "M-0012",
    lines: RENT,
    paid: "paid",
    recurring: true,
  },
  {
    ago: 40,
    cls: "operating_expense",
    party: "Immobilien Becker GbR",
    number: "M-0011",
    lines: RENT,
    paid: "paid",
    recurring: true,
  },
  {
    ago: 18,
    cls: "administrative_expense",
    party: "Hetzner Online GmbH",
    number: "R0021448817",
    lines: [["Cloud Server CX32", 1890, 1900, 1]],
    paid: "paid",
    recurring: true,
    read: "zugferd",
  },
  {
    ago: 30,
    cls: "administrative_expense",
    party: "Kanzlei Weber Steuerberatung",
    number: "KW-1184",
    lines: [
      ["Umsatzsteuer-Voranmeldungen", 36_000, 1900],
      ["Lohnabrechnung", 4500, 1900, 3],
    ],
    talk: [
      ["resolved", "Bitte die Vollmacht für ELSTER beilegen."],
      ["comment", "Die Vollmacht liegt bei den Unterlagen."],
    ],
  },
  {
    ago: 275,
    cls: "administrative_expense",
    party: "Kanzlei Weber Steuerberatung",
    number: "KW-0921",
    lines: [["Jahresabschluss, Vorarbeiten", 48_000, 1900]],
    paid: "paid",
  },
  {
    ago: 85,
    cls: "operating_expense",
    party: "Allianz Versicherungs-AG",
    number: "VS-77120934",
    lines: [["Betriebshaftpflicht, Jahresbeitrag", 41_800, 0, null, "exempt"]],
    paid: "paid",
    recurring: true,
  },
  {
    ago: 14,
    cls: "payment_fee_expense",
    party: "Stripe Payments Europe Ltd.",
    number: "STRP-0931",
    kind: "statement",
    lines: [["Zahlungsgebühren", 8740, 0, null, "exempt"]],
    paid: "paid",
    due: null,
  },
  {
    ago: 16,
    cls: "labour_expense",
    party: "Personalservice Rhein GmbH",
    number: "PR-4410",
    lines: [["Aushilfen Lager", 57_600, 1900, 32, "taxable"]],
  },
  {
    ago: 55,
    cls: "asset_purchase",
    party: "Büromarkt Böttcher AG",
    number: "BB-229871",
    lines: [["Etikettendrucker Zebra ZD421", 38_900, 1900, 1]],
    paid: "paid",
  },
  {
    ago: 4,
    cls: "operating_expense",
    party: "Aral Tankstelle Köln",
    number: null,
    kind: "receipt",
    lines: [["Diesel", 6723, 1900]],
    private: true,
    due: null,
  },
  {
    ago: 27,
    cls: "administrative_expense",
    party: "Telekom Deutschland GmbH",
    number: "7820114466",
    lines: [
      ["Mobilfunk und Internet", 5458, 1900, null, "partially_deductible"],
    ],
    paid: "paid",
    recurring: true,
  },
  {
    ago: 240,
    cls: "operating_expense",
    party: "Stadtwerke Köln GmbH",
    number: "SW-118203",
    lines: [["Strom, Abschlag", 9800, 1900]],
    paid: "paid",
    recurring: true,
  },
  // Kept, not booked
  {
    ago: 25,
    cls: "tax_document",
    party: "Finanzamt Köln-Altstadt",
    number: "215/5123/4567",
    kind: "tax_notice",
    lines: [],
    due: null,
  },
  {
    ago: 11,
    cls: "supporting_document",
    party: "Sparkasse KölnBonn",
    number: null,
    kind: "statement",
    lines: [],
    due: null,
  },
  {
    ago: 7,
    cls: "supporting_document",
    party: "Amtsgericht Köln",
    number: "HRA 31422",
    kind: "other",
    status: "pending_review",
    lines: [],
    due: null,
  },
  // Sales outside the shop
  {
    ago: 13,
    cls: null,
    party: "Restaurant Taj Mahal GmbH",
    number: "AR-0018",
    channel: "wholesale",
    lines: [
      ["Basmati Reis 20 kg Sack", 27_000, 700, 5],
      ["Gewürze sortiert", 8400, 700, 12],
    ],
    paid: "paid",
  },
  {
    ago: 5,
    cls: null,
    party: "Hotel Rheinblick GmbH",
    number: "AR-0021",
    channel: "wholesale",
    lines: [["Chai Gewürztee 250 g", 14_400, 700, 48]],
  },
  {
    ago: 62,
    cls: null,
    party: "Restaurant Taj Mahal GmbH",
    number: "AR-0009",
    channel: "wholesale",
    lines: [["Basmati Reis 20 kg Sack", 54_000, 700, 10]],
    paid: "partial",
  },
  {
    ago: 2,
    cls: null,
    party: "Wochenmarkt Ehrenfeld (Barverkauf)",
    number: "BAR-0044",
    channel: "offline",
    status: "pending_review",
    manual: true,
    lines: [
      ["Tagesumsatz Marktstand 7 %", 31_776, 700],
      ["Tagesumsatz Marktstand 19 %", 4202, 1900],
    ],
    due: null,
  },
  // Waiting for a person
  {
    ago: 1,
    lag: 0,
    cls: "product_purchase",
    party: null,
    number: null,
    status: "pending_review",
    lines: [],
  },
  {
    ago: 2,
    cls: "product_purchase",
    party: "Asia Import GmbH",
    number: "RE-2305",
    status: "pending_review",
    read: "xrechnung",
    unsure: ["dueDate"],
    missing: ["party.iban"],
    lines: [
      ["Basmati Reis 5 kg", 34_500, 700, 30],
      ["Kichererbsen 2 kg", 12_800, 700, 40],
    ],
  },
  {
    ago: 4,
    cls: "packaging_expense",
    party: "Verpackung Schmitz GmbH",
    number: "88240",
    status: "pending_review",
    read: "zugferd",
    unsure: ["totals.gross"],
    off: { totals: 100 },
    lines: [["Versandkartons 40 × 30 × 20 cm", 22_400, 1900, 400]],
  },
  {
    ago: 3,
    lag: 2,
    cls: "product_purchase",
    party: "Asia Import GmbH",
    number: "RE-2291",
    status: "pending_review",
    lines: RICE,
  },
  {
    ago: 6,
    cls: "operating_expense",
    party: "Stadtwerke Köln GmbH",
    number: "SW-131877",
    status: "pending_review",
    manual: true,
    recurring: true,
    lines: [["Strom, Abschlag", 9800, 1900]],
    talk: [["request", "Bitte die Rechnung zum Abschlag nachreichen."]],
  },
  {
    ago: 19,
    cls: "supplier_service_expense",
    party: "Fulfilment Nord GmbH",
    number: "FN-0325",
    status: "pending_review",
    reopened: true,
    note: "Die Menge der Retouren wird korrigiert.",
    lines: [["Retourenbearbeitung", 9500, 1900, 19]],
  },
  {
    ago: -3,
    lag: 0,
    cls: "packaging_expense",
    party: "Verpackung Schmitz GmbH",
    number: "88266",
    status: "pending_review",
    lines: [["Füllmaterial Papier", 6400, 1900, 8]],
  },
  {
    ago: 5,
    cls: "administrative_expense",
    party: "Canva Pty Ltd",
    number: "INV-04417-9921",
    status: "pending_review",
    currency: "USD",
    lines: [["Canva Teams, Jahresabo", 11_999, 0, 1, "reverse_charge"]],
  },
  {
    ago: 9,
    cls: "delivery_expense",
    party: "GLS Germany GmbH & Co. OHG",
    number: "GLS-7741203",
    sub: 2,
    status: "needs_correction",
    note: "Der Steuersatz von 16 % stimmt nicht, bitte prüfen.",
    lines: [["Paketversand", 8400, 1600, 28]],
  },
  {
    ago: 12,
    cls: "marketing_expense",
    party: "Influencer Agentur Köln UG",
    number: "IA-0077",
    sub: 2,
    status: "needs_correction",
    note: "Brutto und Fälligkeit passen nicht zur Rechnung.",
    due: -3,
    off: { line: 500 },
    lines: [["Kooperation Instagram Reel", 45_000, 1900]],
  },
  {
    ago: 0,
    cls: "product_purchase",
    party: null,
    number: null,
    status: "uploaded",
    lines: [],
  },
  {
    ago: 0,
    cls: "delivery_expense",
    party: null,
    number: null,
    status: "processing",
    lines: [],
  },
];

const KIND_TITLE: Record<AccountingDocumentKind, string> = {
  invoice: "Rechnung",
  credit_note: "Gutschrift",
  receipt: "Beleg",
  tax_notice: "Bescheid",
  statement: "Abrechnung",
  other: "Dokument",
};

/** The paper of a seeded document: one page that says what the fields say. */
function paper(doc: Doc): Uint8Array {
  const { data } = doc;
  const euro = (cents: number) =>
    `${(cents / 100).toFixed(2).replace(".", ",")} €`;
  return textPdf([
    {
      text: data.party.name ?? "Scan ohne lesbare Rechnungsdaten",
      size: 15,
      bold: true,
    },
    ...data.party.addressLines.map((text) => ({ text })),
    {
      text: `${KIND_TITLE[doc.kind]} ${data.invoiceNumber ?? ""}`.trim(),
      size: 12,
      bold: true,
      gap: 16,
    },
    {
      text: `Datum: ${data.invoiceDate ?? "-"}   Fällig: ${data.dueDate ?? "-"}   Ablage: ${doc.reference}`,
    },
    ...data.lines.map((line, index) => ({
      text: `${index + 1}. ${line.description}   ${euro(line.net)} netto   ${line.vatRate / 100} % USt`,
      gap: index === 0 ? 12 : 0,
    })),
    {
      text: `Netto ${euro(data.totals.net)}   USt ${euro(data.totals.vat)}   Brutto ${euro(data.totals.gross)}`,
      bold: true,
      gap: 12,
    },
  ]);
}

export function seedDocuments(db: Db, now: number): DocumentsState {
  const state: DocumentsState = {
    documents: [],
    files: new Map(),
    numbers: {},
  };
  const categories = db.accounting.setup.categories;
  const pick = (classification: AccountingClassification) =>
    categories.find(
      (category) =>
        category.active && category.classification === classification,
    ) ??
    categories.find((category) => category.active) ??
    categories[0];
  const admins = (key: string) =>
    db.admins.filter((admin) => roleKeyOf(db, admin) === key);
  const ownerAdmin = admins(OWNER_ROLE_KEY)[0];
  const advisers = admins(ADVISER_ROLE_KEY);
  const adviserAdmin =
    advisers.find(
      (admin) => (db.accounting.setup.grants[admin.id] ?? []).length > 0,
    ) ??
    advisers[0] ??
    ownerAdmin;
  const owner = ownerAdmin ? person(db, ownerAdmin.id) : null;
  const adviser = adviserAdmin ? person(db, adviserAdmin.id) : null;
  const today = berlinDay(now);

  const dated = SPECS.map((spec, index) => ({
    spec,
    at:
      now -
      Math.max(0, spec.ago - (spec.lag ?? 1)) * DAY -
      (360 + ((index * 37) % 300)) * 60_000,
  })).sort((a, b) => a.at - b.at);

  for (const { spec, at } of dated) {
    const later = (ms: number) => Math.min(at + ms, now - 1000);
    const category = spec.cls ? pick(spec.cls) : undefined;
    const subcategory =
      spec.sub === undefined ? undefined : category?.subcategories[spec.sub];
    const status = spec.status ?? "approved";
    const doc = blank(
      state,
      at,
      owner,
      {
        direction: spec.cls ? "incoming" : "outgoing",
        kind: spec.kind ?? "invoice",
        channel: spec.cls ? null : (spec.channel ?? "offline"),
        status,
        category: category ? refOf(category) : null,
        subcategory: subcategory
          ? { id: subcategory.id, name: subcategory.name }
          : null,
        campaignId: null,
        paidPrivately: spec.private ?? false,
        recurring: spec.recurring ?? false,
        orderNumbers: spec.orders ?? [],
      },
      spec.manual ? "created" : "uploaded",
    );
    const { data } = doc;
    if (spec.party !== null) {
      const day = addDays(today, -spec.ago);
      const known = PARTIES[spec.party];
      data.party.name = spec.party;
      data.party.addressLines = known ? [known[0], known[1]] : [];
      data.party.vatId = known?.[2] ?? null;
      data.invoiceNumber = spec.number;
      data.invoiceDate = day;
      data.dueDate = spec.due === null ? null : addDays(day, spec.due ?? 14);
      data.paymentReference = spec.number;
      data.currency = spec.currency ?? "EUR";
      data.lines = spec.lines.map(
        ([description, net, rate, quantity, treatment, own]) =>
          newLine(
            db,
            doc,
            at,
            description,
            net,
            rate,
            quantity ?? null,
            treatment ?? null,
            own ? (pick(own)?.id ?? null) : null,
          ),
      );
      for (const line of data.lines) {
        if (line.treatment === "partially_deductible")
          line.deductiblePercent = 50;
      }
      const first = data.lines[0];
      if (first && spec.off?.line) first.gross += spec.off.line;
      data.totals = totalsOf(data.lines);
      data.totals.gross += spec.off?.totals ?? 0;
    }

    if (!spec.manual) {
      const xml = spec.read === "xrechnung";
      const name =
        `${spec.party ?? "scan"} ${spec.number ?? doc.reference}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") + (xml ? ".xml" : ".pdf");
      attach(state, doc, {
        name,
        mimeType: xml ? "application/xml" : "application/pdf",
        bytes: xml
          ? new TextEncoder().encode(
              `<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100">\n  <rsm:ExchangedDocument><ram:ID xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100">${spec.number ?? ""}</ram:ID></rsm:ExchangedDocument>\n</rsm:CrossIndustryInvoice>\n`,
            )
          : paper(doc),
      });
    }
    if (doc.file && status !== "uploaded" && status !== "processing") {
      const read = spec.read;
      const values = read ? structuredClone(data) : null;
      for (const line of values?.lines ?? []) line.id = newId(at);
      doc.extraction = {
        status: read ? "done" : "skipped",
        method: read ?? "none",
        at: iso(at + 2000),
        error: read ? null : NOT_READABLE,
        uncertain: spec.unsure ?? [],
        missing: spec.missing ?? [],
        values,
      };
      doc.history.push({
        at: iso(at + 2000),
        by: null,
        action: read ? "extracted" : "extraction_skipped",
        changes: [],
        note: read ?? NOT_READABLE,
      });
      if (!read && spec.party !== null) {
        doc.history.push({
          at: iso(later(20 * 60_000)),
          by: owner,
          action: "corrected",
          changes: [
            { field: "party.name", from: null, to: spec.party },
            { field: "invoiceDate", from: null, to: data.invoiceDate },
            { field: "totals.gross", from: 0, to: data.totals.gross },
            { field: "lineCount", from: 0, to: data.lines.length },
          ],
          note: null,
        });
      }
    }

    if (status === "needs_correction") {
      doc.history.push({
        at: iso(later(DAY)),
        by: owner,
        action: "needs_correction",
        changes: [],
        note: spec.note ?? null,
      });
    }
    if (status === "approved" || spec.reopened) {
      const approvedAt = iso(later(26 * HOUR));
      doc.revision = 1;
      doc.history.push({
        at: approvedAt,
        by: owner,
        action: "approved",
        changes: [],
        note: null,
      });
      if (spec.reopened) {
        doc.history.push({
          at: iso(later(2 * DAY)),
          by: owner,
          action: "reopened",
          changes: [],
          note: spec.note ?? null,
        });
      } else {
        const payable = payableOf(db, doc);
        const paid =
          doc.paidPrivately || spec.paid === "paid"
            ? payable
            : spec.paid === "partial"
              ? Math.round(payable * 0.4)
              : 0;
        doc.approvedAt = approvedAt;
        doc.approvedBy = owner;
        doc.payment = paymentOf(payable, paid, iso(later(5 * DAY)));
      }
    }
    for (const [kind, text] of spec.talk ?? []) {
      const said = later(2 * DAY + doc.comments.length * HOUR);
      doc.comments.push({
        id: newId(said),
        by: kind === "comment" ? owner : adviser,
        at: iso(said),
        kind: kind === "comment" ? "comment" : "request",
        text,
        resolvedAt: kind === "resolved" ? iso(later(3 * DAY)) : null,
      });
    }
    state.documents.unshift(doc);
  }
  for (const doc of state.documents) refresh(db, state, doc, now);
  return state;
}

// --- The routes ------------------------------------------------------------------

const LIST_PARAMS = [
  "limit",
  "cursor",
  "sort",
  "status",
  "direction",
  "kind",
  "channel",
  "section",
  "categoryId",
  "subcategoryId",
  "campaignId",
  "paymentStatus",
  "party",
  "search",
  "from",
  "to",
  "dueBefore",
  "recurring",
  "paidPrivately",
  "hasFile",
  "openRequests",
] as const;

/** Every document, with what is derived brought up to date. */
function all(ctx: Ctx): Doc[] {
  const state = ctx.db.accounting.documents;
  for (const doc of state.documents) refresh(ctx.db, state, doc, ctx.now);
  return state.documents;
}

function load(ctx: Ctx): Doc {
  const state = ctx.db.accounting.documents;
  const doc = state.documents.find((item) => item.id === ctx.params.id);
  if (!doc) {
    throw fail(404, "ACCOUNTING_DOCUMENT_NOT_FOUND", "Document not found.");
  }
  refresh(ctx.db, state, doc, ctx.now);
  return doc;
}

function answer(ctx: Ctx, doc: Doc, status = 200): Response {
  refresh(ctx.db, ctx.db.accounting.documents, doc, ctx.now);
  const body: AccountingDocumentDetail = doc;
  return json(body, status);
}

function assertEditable(doc: Doc): void {
  if (doc.status === "approved") {
    throw fail(
      409,
      "ACCOUNTING_DOCUMENT_STATUS_INVALID",
      "The document is approved. Reopen it to change it.",
    );
  }
}

function textParam(
  query: URLSearchParams,
  name: string,
  max: number,
): string | undefined {
  const raw = query.get(name)?.trim();
  if (!raw) return undefined;
  if (raw.length > max) {
    throw validationFailed([
      {
        field: name,
        problems: [
          `${name} must be shorter than or equal to ${max} characters`,
        ],
      },
    ]);
  }
  return raw;
}

function dayParam(query: URLSearchParams, name: string): string | undefined {
  const raw = query.get(name);
  if (raw === null || raw === "") return undefined;
  if (!DAY_PATTERN.test(raw)) {
    throw validationFailed([
      { field: name, problems: [`${name} must be a day, YYYY-MM-DD`] },
    ]);
  }
  return raw;
}

export function registerAccountingDocuments(router: Router): void {
  router.get(BASE, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const { db, query } = ctx;
    onlyParams(query, LIST_PARAMS);
    const status = enumParam(query, "status", ACCOUNTING_DOCUMENT_STATUSES);
    const direction = enumParam(
      query,
      "direction",
      ACCOUNTING_DOCUMENT_DIRECTIONS,
    );
    const kind = enumParam(query, "kind", ACCOUNTING_DOCUMENT_KINDS);
    const channel = enumParam(
      query,
      "channel",
      ACCOUNTING_DOCUMENT_SALES_CHANNELS,
    );
    const section = enumParam(query, "section", ACCOUNTING_DOCUMENT_SECTIONS);
    const categoryId = idParam(query, "categoryId");
    const subcategoryId = idParam(query, "subcategoryId");
    const campaignId = idParam(query, "campaignId");
    const paymentStatus = enumParam(
      query,
      "paymentStatus",
      ACCOUNTING_DOCUMENT_PAYMENT_STATUSES,
    );
    const party = textParam(query, "party", RULES.partyNameMax);
    const search = textParam(query, "search", RULES.searchMax);
    const from = dayParam(query, "from");
    const to = dayParam(query, "to");
    const dueBefore = dayParam(query, "dueBefore");
    const recurring = boolParam(query, "recurring");
    const paidPrivately = boolParam(query, "paidPrivately");
    const hasFile = boolParam(query, "hasFile");
    const openRequests = boolParam(query, "openRequests");
    const shown = section
      ? new Set(
          db.accounting.setup.categories
            .filter((category) => category.sections.includes(section))
            .map((category) => category.id),
        )
      : null;
    const rows = all(ctx).filter((doc) => {
      const { data } = doc;
      const open =
        doc.payment.status === "unpaid" || doc.payment.status === "partial";
      return (
        (!status || doc.status === status) &&
        (!direction || doc.direction === direction) &&
        (!kind || doc.kind === kind) &&
        (!channel || doc.channel === channel) &&
        (!shown ||
          (doc.direction === "incoming" &&
            (shown.has(doc.category?.id ?? "") ||
              data.lines.some((line) => shown.has(line.categoryId ?? ""))))) &&
        (!categoryId ||
          doc.category?.id === categoryId ||
          data.lines.some((line) => line.categoryId === categoryId)) &&
        (!subcategoryId ||
          doc.subcategory?.id === subcategoryId ||
          data.lines.some((line) => line.subcategoryId === subcategoryId)) &&
        (!campaignId ||
          doc.campaignId === campaignId ||
          data.lines.some((line) => line.campaignId === campaignId)) &&
        (!paymentStatus || doc.payment.status === paymentStatus) &&
        (!party || partyKey(data.party.name ?? "") === partyKey(party)) &&
        wordsMatch(search, [
          doc.reference,
          data.party.name,
          data.invoiceNumber,
          doc.file?.name,
          ...doc.orderNumbers,
        ]) &&
        (!from || (data.invoiceDate !== null && data.invoiceDate >= from)) &&
        (!to || (data.invoiceDate !== null && data.invoiceDate <= to)) &&
        (!dueBefore ||
          (open && data.dueDate !== null && data.dueDate <= dueBefore)) &&
        (recurring === undefined || doc.recurring === recurring) &&
        (paidPrivately === undefined || doc.paidPrivately === paidPrivately) &&
        (hasFile === undefined || (doc.file !== null) === hasFile) &&
        (!openRequests || doc.openRequests > 0)
      );
    });
    const page = sortedCursorPage<Doc, AccountingDocumentSortField>(
      rows,
      query,
      {
        createdAt: (doc) => doc.id,
        invoiceDate: (doc) => doc.data.invoiceDate ?? "",
        dueDate: (doc) => doc.data.dueDate ?? "",
        gross: (doc) => doc.data.totals.gross,
      },
    );
    const body: CursorResult<AccountingDocument> = {
      items: page.items.map(documentRow),
      nextCursor: page.nextCursor,
    };
    return json(body);
  });

  router.get(`${BASE}/counts`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const docs = all(ctx);
    const count = (status: AccountingDocumentStatus) =>
      docs.filter((doc) => doc.status === status).length;
    const body: AccountingDocumentCounts = {
      uploaded: count("uploaded"),
      processing: count("processing"),
      pendingReview: count("pending_review"),
      needsCorrection: count("needs_correction"),
      approved: count("approved"),
      openRequests: docs.filter((doc) => doc.openRequests > 0).length,
      withoutFile: docs.filter(
        (doc) => doc.file === null && doc.direction === "incoming",
      ).length,
      duplicates: docs.filter(
        (doc) => doc.duplicateOf !== null && doc.status !== "approved",
      ).length,
    };
    return json(body);
  });

  router.post(BASE, {}, async (ctx) => {
    guard(ctx, "accounting.upload");
    const { db, now } = ctx;
    const form = await formOf(ctx.request, "files");
    const files: File[] = [];
    const fields: Record<string, string> = {};
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") fields[key] = value;
      else if (key !== "files") {
        throw fail(400, "BAD_REQUEST", `Unexpected field: ${key}`);
      } else if (value.size > 0) files.push(value);
    }
    if (files.length > ACCOUNTING_DOCUMENT_UPLOAD.maxFiles) {
      throw fail(
        400,
        "BAD_REQUEST",
        `At most ${ACCOUNTING_DOCUMENT_UPLOAD.maxFiles} files in one upload.`,
      );
    }
    files.forEach(tooLarge);
    const input = parse(uploadFields, fields);
    if (files.length === 0) {
      throw fail(
        400,
        "ACCOUNTING_DOCUMENT_FILE_MISSING",
        'Send at least one file in the form field "files".',
      );
    }
    const filed = resolveCategory(db, input.categoryId, input.subcategoryId);
    assertCampaign(db, input.campaignId);
    const uploads: Upload[] = [];
    for (const file of files) uploads.push(await inspect(file));

    const state = db.accounting.documents;
    const me = person(db, ctx.admin.id);
    const created = uploads.map((upload) => {
      const doc = blank(
        state,
        now,
        me,
        {
          direction: "incoming",
          kind: input.kind ?? "invoice",
          channel: null,
          status: "uploaded",
          category: refOf(filed.category),
          subcategory: filed.subcategory
            ? { id: filed.subcategory.id, name: filed.subcategory.name }
            : null,
          campaignId: input.campaignId ?? null,
          paidPrivately: false,
          recurring: false,
          orderNumbers: [],
        },
        "uploaded",
      );
      attach(state, doc, upload);
      state.documents.unshift(doc);
      record(ctx, {
        action: "document.upload",
        entityType: "document",
        entityId: doc.id,
        label: doc.reference,
        after: { file: upload.name, category: filed.category.name },
        permission: "accounting.upload",
      });
      read(ctx, doc, null);
      return doc;
    });
    const body: ListResult<AccountingDocument> = {
      items: created.map(documentRow),
    };
    return json(body, 201);
  });

  router.post(`${BASE}/manual`, {}, async (ctx) => {
    guard(ctx, "accounting.records");
    const { db, now } = ctx;
    const input = await ctx.body(manualBody);
    const direction = input.direction ?? "incoming";
    if (direction === "incoming" && !input.categoryId) {
      throw validationFailed([
        {
          field: "categoryId",
          problems: ["categoryId is required for an incoming document"],
        },
      ]);
    }
    const filed =
      direction === "incoming" && input.categoryId
        ? resolveCategory(db, input.categoryId, input.subcategoryId)
        : null;
    assertCampaign(db, input.campaignId);
    assertOpen(db, input.data.invoiceDate);
    const state = db.accounting.documents;
    const doc = blank(
      state,
      now,
      person(db, ctx.admin.id),
      {
        direction,
        kind: input.kind ?? "invoice",
        channel: direction === "outgoing" ? (input.channel ?? "offline") : null,
        status: "pending_review",
        category: filed ? refOf(filed.category) : null,
        subcategory: filed?.subcategory
          ? { id: filed.subcategory.id, name: filed.subcategory.name }
          : null,
        campaignId: input.campaignId ?? null,
        paidPrivately: input.paidPrivately ?? false,
        recurring: input.recurring ?? false,
        orderNumbers: orderNumbersOf(input.orderNumbers ?? []),
      },
      "created",
    );
    applyData(db, doc, input.data, now);
    state.documents.unshift(doc);
    refresh(db, state, doc, now);
    record(ctx, {
      action: "document.create",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      after: flat(doc),
      permission: "accounting.records",
    });
    return answer(ctx, doc, 201);
  });

  router.post(`${BASE}/download`, {}, async (ctx) => {
    guard(ctx, "accounting.export");
    const { ids } = await ctx.body(downloadBody);
    const state = ctx.db.accounting.documents;
    const entries = [...state.documents]
      .reverse()
      .filter((doc) => ids.includes(doc.id) && doc.file !== null)
      .flatMap((doc) => {
        const stored = state.files.get(doc.id);
        return stored && doc.file
          ? [{ name: `${doc.reference}_${doc.file.name}`, bytes: stored.bytes }]
          : [];
      });
    return new Response(zipOf(entries) as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="documents.zip"',
      },
    });
  });

  router.get(`${BASE}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    return answer(ctx, load(ctx));
  });

  router.get(`${BASE}/:id/file`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, ["download"]);
    const doc = load(ctx);
    if (!doc.file) {
      throw fail(
        404,
        "ACCOUNTING_DOCUMENT_FILE_MISSING",
        "The document has no file.",
      );
    }
    const disposition =
      ctx.query.get("download") === "true" ? "attachment" : "inline";
    const name = doc.file.name.replace(/[^\x20-\x7e]/g, "_");
    return new Response(storedBytes(ctx, doc) as unknown as BodyInit, {
      headers: {
        "Content-Type":
          doc.file.mimeType === "application/xml"
            ? "text/plain; charset=utf-8"
            : doc.file.mimeType,
        "Content-Disposition": `${disposition}; filename="${name}"`,
      },
    });
  });

  router.patch(`${BASE}/:id`, {}, async (ctx) => {
    guard(ctx, "accounting.correct");
    const { db, now } = ctx;
    const input = await ctx.body(updateBody);
    const doc = load(ctx);
    assertEditable(doc);
    assertOpen(db, doc.data.invoiceDate, input.data?.invoiceDate);
    const before = flat(doc);
    const draft = structuredClone(doc);
    if (input.kind !== undefined) draft.kind = input.kind;
    if (input.channel !== undefined && draft.direction === "outgoing") {
      draft.channel = input.channel;
    }
    if (input.paidPrivately !== undefined) {
      draft.paidPrivately = input.paidPrivately;
    }
    if (input.recurring !== undefined) draft.recurring = input.recurring;
    if (input.orderNumbers !== undefined) {
      draft.orderNumbers = orderNumbersOf(input.orderNumbers);
    }
    if (input.data) applyData(db, draft, input.data, now);
    if (draft.status === "uploaded" || draft.status === "processing") {
      draft.status = "pending_review";
    }
    refresh(db, db.accounting.documents, draft, now);
    if (draft.status === "needs_correction" && !draft.issues.some(isError)) {
      draft.status = "pending_review";
    }
    Object.assign(doc, draft);
    recordChange(
      ctx,
      doc,
      before,
      "corrected",
      "accounting.correct",
      input.note,
    );
    return answer(ctx, doc);
  });

  router.put(`${BASE}/:id/classification`, {}, async (ctx) => {
    guard(ctx, "accounting.classify");
    const { db } = ctx;
    const input = await ctx.body(classifyBody);
    const doc = load(ctx);
    assertEditable(doc);
    assertOpen(db, doc.data.invoiceDate);
    const before = flat(doc);
    const draft = structuredClone(doc);
    if (input.categoryId !== undefined || input.subcategoryId !== undefined) {
      const categoryId = input.categoryId ?? draft.category?.id;
      if (!categoryId) {
        throw validationFailed([
          { field: "categoryId", problems: ["categoryId is required"] },
        ]);
      }
      const filed = resolveCategory(
        db,
        categoryId,
        input.subcategoryId === undefined
          ? input.categoryId
            ? null
            : draft.subcategory?.id
          : input.subcategoryId,
      );
      draft.category = refOf(filed.category);
      draft.subcategory = filed.subcategory
        ? { id: filed.subcategory.id, name: filed.subcategory.name }
        : null;
    }
    if (input.campaignId !== undefined) {
      assertCampaign(db, input.campaignId);
      draft.campaignId = input.campaignId;
    }
    for (const change of input.lines ?? []) {
      const line = draft.data.lines.find((item) => item.id === change.id);
      if (!line) {
        throw validationFailed([
          { field: "lines", problems: ["lines contains an unknown line"] },
        ]);
      }
      if (
        change.categoryId !== undefined ||
        change.subcategoryId !== undefined
      ) {
        const categoryId =
          change.categoryId === undefined ? line.categoryId : change.categoryId;
        if (!categoryId) {
          line.categoryId = null;
          line.subcategoryId = null;
        } else {
          const filed = resolveCategory(
            db,
            categoryId,
            change.subcategoryId === undefined
              ? change.categoryId
                ? null
                : line.subcategoryId
              : change.subcategoryId,
          );
          line.categoryId = filed.category.id;
          line.subcategoryId = filed.subcategory?.id ?? null;
        }
      }
      if (change.campaignId !== undefined) {
        assertCampaign(db, change.campaignId);
        line.campaignId = change.campaignId;
      }
    }
    Object.assign(doc, draft);
    recordChange(ctx, doc, before, "classified", "accounting.classify");
    return answer(ctx, doc);
  });

  router.post(`${BASE}/:id/file`, {}, async (ctx) => {
    guard(ctx, "accounting.upload");
    const form = await formOf(ctx.request, "file");
    const file = form
      .getAll("file")
      .find(
        (entry): entry is File => typeof entry !== "string" && entry.size > 0,
      );
    if (!file) {
      throw fail(
        400,
        "ACCOUNTING_DOCUMENT_FILE_MISSING",
        'Send the file in the form field "file".',
      );
    }
    tooLarge(file);
    const doc = load(ctx);
    if (doc.file) {
      throw fail(
        409,
        "ACCOUNTING_DOCUMENT_STATUS_INVALID",
        "The document has its file. An original is kept as it is and cannot be replaced.",
      );
    }
    const upload = await inspect(file);
    attach(ctx.db.accounting.documents, doc, upload);
    doc.history.push({
      at: iso(ctx.now),
      by: person(ctx.db, ctx.admin.id),
      action: "file_attached",
      changes: [],
      note: null,
    });
    record(ctx, {
      action: "document.attach_file",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      after: { file: upload.name },
      permission: "accounting.upload",
    });
    return answer(ctx, doc, 201);
  });

  router.post(`${BASE}/:id/extract`, {}, (ctx) => {
    guard(ctx, "accounting.correct");
    const doc = load(ctx);
    assertEditable(doc);
    if (!doc.file) {
      throw fail(
        409,
        "ACCOUNTING_DOCUMENT_FILE_MISSING",
        "The document has no file to read.",
      );
    }
    storedBytes(ctx, doc);
    assertOpen(ctx.db, doc.data.invoiceDate);
    read(ctx, doc, person(ctx.db, ctx.admin.id));
    record(ctx, {
      action: "document.extract",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      after: {
        status: doc.extraction?.status ?? null,
        method: doc.extraction?.method ?? null,
      },
      permission: "accounting.correct",
    });
    return answer(ctx, doc);
  });

  router.post(`${BASE}/:id/needs-correction`, {}, async (ctx) => {
    guard(ctx, "accounting.correct");
    const { note } = await ctx.body(noteBody);
    const doc = load(ctx);
    assertEditable(doc);
    doc.status = "needs_correction";
    doc.history.push({
      at: iso(ctx.now),
      by: person(ctx.db, ctx.admin.id),
      action: "needs_correction",
      changes: [],
      note,
    });
    record(ctx, {
      action: "document.needs_correction",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      permission: "accounting.correct",
      note,
    });
    return answer(ctx, doc);
  });

  router.post(`${BASE}/:id/approve`, {}, async (ctx) => {
    guard(ctx, "accounting.approve");
    const { db, now } = ctx;
    const input = await ctx.body(approveBody);
    const doc = load(ctx);
    if (doc.status === "approved") {
      throw fail(
        409,
        "ACCOUNTING_DOCUMENT_STATUS_INVALID",
        "The document is approved already.",
      );
    }
    const errors = doc.issues.filter(isError);
    if (errors.length > 0) {
      const details: AccountingDocumentInvalidDetails = {
        issues: errors.map((issue) => ({
          code: issue.code,
          severity: "error",
          message: issue.message,
          ...(issue.field === null ? {} : { field: issue.field }),
          ...(issue.expected === null ? {} : { expected: issue.expected }),
          ...(issue.actual === null ? {} : { actual: issue.actual }),
        })),
      };
      throw fail(
        400,
        "ACCOUNTING_DOCUMENT_INVALID",
        `The document cannot be approved: ${errors[0]?.message ?? ""}`,
        details,
      );
    }
    if (doc.duplicateOf && !input.acceptDuplicate) {
      const details: AccountingDocumentDuplicateDetails = {
        duplicateOf: doc.duplicateOf.id,
        reference: doc.duplicateOf.reference,
      };
      throw fail(
        409,
        "ACCOUNTING_DOCUMENT_DUPLICATE",
        `This looks like ${doc.duplicateOf.reference} a second time. Approve it with "acceptDuplicate" if it is a document of its own.`,
        details,
      );
    }
    // A document dated in a closed month is approved all the same: the API
    // books it into the first open month and refuses nothing here.

    const me = person(db, ctx.admin.id);
    const payable = payableOf(db, doc);
    doc.revision += 1;
    doc.status = "approved";
    doc.approvedAt = iso(now);
    doc.approvedBy = me;
    doc.payment = paymentOf(
      payable,
      doc.paidPrivately ? payable : 0,
      doc.data.invoiceDate ? `${doc.data.invoiceDate}T11:00:00.000Z` : iso(now),
    );
    doc.history.push({
      at: doc.approvedAt,
      by: me,
      action: "approved",
      changes: [],
      note: input.note ?? null,
    });
    record(ctx, {
      action: "document.approve",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      after: { entries: doc.data.lines.length, gross: payable },
      permission: "accounting.approve",
      note: input.note,
    });
    return answer(ctx, doc);
  });

  router.post(`${BASE}/:id/reopen`, {}, async (ctx) => {
    guard(ctx, "accounting.edit");
    const { db } = ctx;
    const { note } = await ctx.body(noteBody);
    const doc = load(ctx);
    if (doc.status !== "approved") {
      throw fail(
        409,
        "ACCOUNTING_DOCUMENT_STATUS_INVALID",
        "Only an approved document can be reopened.",
      );
    }
    const recorded = db.accounting.money.transactions
      .filter(
        (movement) =>
          !movement.automatic &&
          movement.allocations.some((part) => part.documentId === doc.id),
      )
      .map((movement) => movement.id);
    if (recorded.length > 0) {
      const details: AccountingDocumentHasPaymentsDetails = {
        transactions: recorded,
      };
      throw fail(
        409,
        "ACCOUNTING_DOCUMENT_HAS_PAYMENTS",
        `${recorded.length === 1 ? "A payment is" : `${recorded.length} payments are`} recorded on ${doc.reference}. Take the document out of ${recorded.length === 1 ? "it" : "them"} first.`,
        details,
      );
    }
    assertOpen(db, doc.data.invoiceDate);
    doc.status = "pending_review";
    doc.approvedAt = null;
    doc.approvedBy = null;
    doc.payment = { ...NOT_APPLICABLE };
    doc.history.push({
      at: iso(ctx.now),
      by: person(db, ctx.admin.id),
      action: "reopened",
      changes: [],
      note,
    });
    record(ctx, {
      action: "document.reopen",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      before: { status: "approved", entries: doc.data.lines.length },
      after: { status: "pending_review" },
      permission: "accounting.edit",
      note,
    });
    return answer(ctx, doc);
  });

  router.post(`${BASE}/:id/comments`, {}, async (ctx) => {
    guard(ctx, "accounting.comment");
    const input = await ctx.body(commentBody);
    const doc = load(ctx);
    doc.comments.push({
      id: newId(ctx.now),
      by: person(ctx.db, ctx.admin.id),
      at: iso(ctx.now),
      kind: input.kind ?? "comment",
      text: input.text,
      resolvedAt: null,
    });
    record(ctx, {
      action:
        input.kind === "request" ? "document.request" : "document.comment",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      after: { text: input.text },
      permission: "accounting.comment",
    });
    return answer(ctx, doc, 201);
  });

  router.post(`${BASE}/:id/comments/:commentId/resolve`, {}, (ctx) => {
    guard(ctx, "accounting.comment");
    const doc = load(ctx);
    const comment = doc.comments.find(
      (item) => item.id === ctx.params.commentId,
    );
    if (!comment) {
      throw fail(
        404,
        "ACCOUNTING_DOCUMENT_NOT_FOUND",
        "The document has no such comment.",
      );
    }
    if (comment.resolvedAt === null) {
      comment.resolvedAt = iso(ctx.now);
      record(ctx, {
        action: "document.request_resolved",
        entityType: "document",
        entityId: doc.id,
        label: doc.reference,
        after: { text: comment.text },
        permission: "accounting.comment",
      });
    }
    return answer(ctx, doc);
  });

  router.delete(`${BASE}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.edit");
    const doc = load(ctx);
    if (doc.status === "approved" || doc.revision > 0) {
      throw fail(
        409,
        "ACCOUNTING_DOCUMENT_STATUS_INVALID",
        "A document that was approved is a record of the books and cannot be deleted.",
      );
    }
    const state = ctx.db.accounting.documents;
    state.documents = state.documents.filter((item) => item.id !== doc.id);
    state.files.delete(doc.id);
    record(ctx, {
      action: "document.delete",
      entityType: "document",
      entityId: doc.id,
      label: doc.reference,
      before: flat(doc),
      permission: "accounting.edit",
    });
    return noContent();
  });
}
