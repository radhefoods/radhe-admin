// Section 38: Tax & Accounting, Invoices & Documents
// (docs/reference/backend/tax-accounting.md, section 5, and
// tax-accounting-admin-integration.md, section 5). Written from the source
// of the API (`radhe-api/src/modules/accounting/documents`), which wins
// where the documents say something else.
//
// Every invoice, receipt and paper comes in here once: uploaded under a
// category the person chose, read as far as the file allows, corrected,
// checked, approved. Only an approved document is in the books. Amounts
// are whole cents, rates hundredths of a percent; the panel works none out.

import type { AccountingAmounts, AccountingDay } from "./accounting-common";
import type {
  AccountingCategoryRef,
  AccountingTreatment,
} from "./accounting-setup";
import type {
  Cents,
  CursorQuery,
  Id,
  IsoDateTime,
  SortParam,
  VatRate,
} from "./common";

// --- The fixed lists ----------------------------------------------------------

/** `incoming`: a bill the business received. `outgoing`: a sale it invoiced outside the shop. */
export const ACCOUNTING_DOCUMENT_DIRECTIONS = ["incoming", "outgoing"] as const;
export type AccountingDocumentDirection =
  (typeof ACCOUNTING_DOCUMENT_DIRECTIONS)[number];

/** A `credit_note` counts negative (`signedGross`, `payment.outstanding`). */
export const ACCOUNTING_DOCUMENT_KINDS = [
  "invoice",
  "credit_note",
  "receipt",
  "tax_notice",
  "statement",
  "other",
] as const;
export type AccountingDocumentKind = (typeof ACCOUNTING_DOCUMENT_KINDS)[number];

/**
 * `uploaded`: stored, not read yet. `processing`: being read.
 * `pending_review`: waits for a person. `needs_correction`: a person sent it
 * back. `approved`: in the books.
 */
export const ACCOUNTING_DOCUMENT_STATUSES = [
  "uploaded",
  "processing",
  "pending_review",
  "needs_correction",
  "approved",
] as const;
export type AccountingDocumentStatus =
  (typeof ACCOUNTING_DOCUMENT_STATUSES)[number];

/**
 * Kept up to date by the payments. `not_applicable`: the document is not
 * approved, or nothing of it is to pay.
 */
export const ACCOUNTING_DOCUMENT_PAYMENT_STATUSES = [
  "unpaid",
  "partial",
  "paid",
  "not_applicable",
] as const;
export type AccountingDocumentPaymentStatus =
  (typeof ACCOUNTING_DOCUMENT_PAYMENT_STATUSES)[number];

/**
 * Where an outgoing document was sold, as `POST documents/manual` and
 * `PATCH documents/{id}` take it. Left out on a new outgoing record: `offline`.
 */
export const ACCOUNTING_DOCUMENT_CHANNELS = ["offline", "wholesale"] as const;
export type AccountingDocumentChannel =
  (typeof ACCOUNTING_DOCUMENT_CHANNELS)[number];

/**
 * The channels the API knows: the filter `channel=` of the list takes all
 * three, and the stored field allows all three. No step of the documents
 * sets `webshop`.
 */
export const ACCOUNTING_DOCUMENT_SALES_CHANNELS = [
  "webshop",
  "offline",
  "wholesale",
] as const;
export type AccountingDocumentSalesChannel =
  (typeof ACCOUNTING_DOCUMENT_SALES_CHANNELS)[number];

/**
 * The values of `section=`: the documents a section of Tax & Accounting
 * shows, by the classification of their categories. Incoming documents only.
 */
export const ACCOUNTING_DOCUMENT_SECTIONS = [
  "purchases",
  "delivery",
  "supplier",
  "packaging",
  "marketing",
  "expenses",
  "tax",
  "supporting",
] as const;
export type AccountingDocumentSection =
  (typeof ACCOUNTING_DOCUMENT_SECTIONS)[number];

/** `sort=field:asc` or `field:desc`; the direction is required. Left out: newest first. */
export const ACCOUNTING_DOCUMENT_SORT_FIELDS = [
  "createdAt",
  "invoiceDate",
  "dueDate",
  "gross",
] as const;
export type AccountingDocumentSortField =
  (typeof ACCOUNTING_DOCUMENT_SORT_FIELDS)[number];

/**
 * How the fields were read. `xrechnung`: an XML invoice. `zugferd`: the
 * invoice data inside a PDF. `ocr`: a reading service. `none`: not read.
 * `text` is a value of the stored field that no reader of the API sets today.
 */
export const ACCOUNTING_EXTRACTION_METHODS = [
  "xrechnung",
  "zugferd",
  "text",
  "ocr",
  "none",
] as const;
export type AccountingExtractionMethod =
  (typeof ACCOUNTING_EXTRACTION_METHODS)[number];

/** `skipped`: nothing could read the file, or reading is switched off in the settings. */
export const ACCOUNTING_EXTRACTION_STATUSES = [
  "done",
  "failed",
  "skipped",
] as const;
export type AccountingExtractionStatus =
  (typeof ACCOUNTING_EXTRACTION_STATUSES)[number];

/** `error` stands in the way of approval; `warning` is for a person to look at. */
export type AccountingDocumentIssueSeverity = "error" | "warning";

/** What the checks can find, each with its severity. */
export const ACCOUNTING_DOCUMENT_ISSUE_SEVERITIES = {
  INVALID_DATE: "error",
  MISSING_INVOICE_DATE: "error",
  MISSING_PARTY: "error",
  CURRENCY_UNSUPPORTED: "error",
  NO_LINES: "error",
  LINE_SUM_MISMATCH: "error",
  VAT_NOT_EXPECTED: "error",
  VAT_MISMATCH: "error",
  TOTAL_NET_MISMATCH: "error",
  TOTAL_VAT_MISMATCH: "error",
  TOTAL_GROSS_MISMATCH: "error",
  FUTURE_DATE: "warning",
  MISSING_INVOICE_NUMBER: "warning",
  DUE_BEFORE_INVOICE: "warning",
  UNUSUAL_VAT_RATE: "warning",
  MISSING_TAX_ID: "warning",
  DUPLICATE: "warning",
} as const satisfies Record<string, AccountingDocumentIssueSeverity>;
export type AccountingDocumentIssueCode =
  keyof typeof ACCOUNTING_DOCUMENT_ISSUE_SEVERITIES;
export const ACCOUNTING_DOCUMENT_ISSUE_CODES = Object.keys(
  ACCOUNTING_DOCUMENT_ISSUE_SEVERITIES,
) as AccountingDocumentIssueCode[];

/** `request`: the tax adviser asks for a paper or a correction; open until resolved. */
export const ACCOUNTING_DOCUMENT_COMMENT_KINDS = [
  "comment",
  "request",
] as const;
export type AccountingDocumentCommentKind =
  (typeof ACCOUNTING_DOCUMENT_COMMENT_KINDS)[number];

/** The steps the API writes into the history of a document. */
export const ACCOUNTING_DOCUMENT_HISTORY_ACTIONS = [
  "uploaded",
  "created",
  "file_attached",
  "extracted",
  "extraction_failed",
  "extraction_skipped",
  "corrected",
  "classified",
  "needs_correction",
  "approved",
  "reopened",
] as const;
export type AccountingDocumentHistoryAction =
  (typeof ACCOUNTING_DOCUMENT_HISTORY_ACTIONS)[number];

/**
 * What a stored file is, told by its first bytes (the name and the type the
 * browser claims are not believed). XML is an XRechnung.
 */
export const ACCOUNTING_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/xml",
] as const;
export type AccountingDocumentMimeType =
  (typeof ACCOUNTING_DOCUMENT_MIME_TYPES)[number];

/**
 * The limits of an upload (`POST documents`, `POST documents/{id}/file`).
 * A larger file is refused with `413 FILE_TOO_LARGE`, a 21st file with
 * `400 BAD_REQUEST`, before the API looks at any of them.
 */
export const ACCOUNTING_DOCUMENT_UPLOAD = {
  /** Files in one upload. */
  maxFiles: 20,
  /** Bytes of one file: 15 MB. */
  maxBytes: 15 * 1024 * 1024,
  mimeTypes: ACCOUNTING_DOCUMENT_MIME_TYPES,
} as const;

/** The limits of the fields a person types. */
export const ACCOUNTING_DOCUMENT_RULES = {
  partyNameMax: 200,
  addressLinesMax: 6,
  addressLineMax: 120,
  taxNumberMax: 40,
  vatIdMax: 40,
  ibanMax: 40,
  bicMax: 20,
  bankNameMax: 120,
  invoiceNumberMax: 80,
  paymentReferenceMax: 140,
  linesMax: 300,
  lineDescriptionMax: 500,
  lineUnitMax: 20,
  /** `net`, `vat`, `gross` of a line and of the totals: whole cents, plus or minus this. */
  centsMax: 10_000_000_000,
  /** `vatRate`: 0 to 10000 (100 %). */
  vatRateMax: 10_000,
  /** `deductiblePercent`, `businessPercent`: 0 to 100, two decimals at most. */
  percentMax: 100,
  orderNumbersMax: 200,
  orderNumberMax: 40,
  /** The reason of "needs correction" and "reopen". */
  noteMin: 3,
  noteMax: 1000,
  commentMin: 1,
  commentMax: 2000,
  searchMax: 120,
  /** Documents in one ZIP. */
  downloadMax: 200,
} as const;

// --- A row of the list --------------------------------------------------------

export interface AccountingDocumentSubcategoryRef {
  id: Id;
  name: string;
}

/** An admin by name; `name` is `null` when the account no longer exists. */
export interface AccountingDocumentPerson {
  id: Id;
  name: string | null;
}

export interface AccountingDocumentFile {
  /** The name it was uploaded with. */
  name: string;
  mimeType: AccountingDocumentMimeType;
  /** Bytes. */
  size: number;
}

export interface AccountingDocumentExtractionSummary {
  status: AccountingExtractionStatus;
  method: AccountingExtractionMethod;
}

/** What is paid of the document, from the money movements assigned to it. */
export interface AccountingDocumentPayment {
  status: AccountingDocumentPaymentStatus;
  paidAmount: Cents;
  /** Negative for a credit note; 0 while `not_applicable`. */
  outstanding: Cents;
  lastPaidAt: IsoDateTime | null;
}

/** One document in `GET documents` and in the answer of an upload. */
export interface AccountingDocument {
  id: Id;
  /** `DOC-2026-000042` */
  reference: string;
  direction: AccountingDocumentDirection;
  kind: AccountingDocumentKind;
  /** Outgoing only: where it was sold. */
  channel: AccountingDocumentSalesChannel | null;
  status: AccountingDocumentStatus;
  /** `null` on an outgoing document: a sale has no category of spending. */
  category: AccountingCategoryRef | null;
  subcategory: AccountingDocumentSubcategoryRef | null;
  campaignId: Id | null;
  /** The name of the supplier (incoming) or customer (outgoing). */
  party: string | null;
  invoiceNumber: string | null;
  invoiceDate: AccountingDay | null;
  dueDate: AccountingDay | null;
  /** `EUR`; anything else is refused by the checks. */
  currency: string;
  /** As the document states them. */
  totals: AccountingAmounts;
  /** As it counts: negative for a credit note. */
  signedGross: Cents;
  /** `null`: a record entered by hand that still waits for its paper. */
  file: AccountingDocumentFile | null;
  /** `null`: nothing tried to read it (a record entered by hand). */
  extraction: AccountingDocumentExtractionSummary | null;
  /** How many findings of each severity; the detail lists them. */
  issues: { errors: number; warnings: number };
  /** An older document has the same file, or the same supplier and invoice number. */
  duplicate: boolean;
  /** The owner paid it from private money. */
  paidPrivately: boolean;
  /** It comes back regularly: rent, a subscription. */
  recurring: boolean;
  /** Order numbers of the shop it belongs to. */
  orderNumbers: string[];
  payment: AccountingDocumentPayment;
  /** Requests of the tax adviser that nobody resolved yet. */
  openRequests: number;
  approvedAt: IsoDateTime | null;
  /** When the document was created (uploaded or entered). */
  uploadedAt: IsoDateTime;
}

/** `GET documents/counts`: all documents, whatever the filters of the list. */
export interface AccountingDocumentCounts {
  uploaded: number;
  processing: number;
  pendingReview: number;
  needsCorrection: number;
  approved: number;
  /** Documents with an open request of the tax adviser. */
  openRequests: number;
  /** Incoming records without a paper. */
  withoutFile: number;
  /** Likely duplicates that are not approved. */
  duplicates: number;
}

/** The filters of `GET documents`; all optional. */
export interface AccountingDocumentQuery extends CursorQuery {
  sort?: SortParam<AccountingDocumentSortField>;
  status?: AccountingDocumentStatus;
  direction?: AccountingDocumentDirection;
  kind?: AccountingDocumentKind;
  channel?: AccountingDocumentSalesChannel;
  section?: AccountingDocumentSection;
  /** Also finds a document one of whose lines is filed there. The same for the next two. */
  categoryId?: Id;
  subcategoryId?: Id;
  campaignId?: Id;
  paymentStatus?: AccountingDocumentPaymentStatus;
  /** A supplier or customer by the whole name (legal forms and case do not count). */
  party?: string;
  /** Words of the reference, the party, the invoice number, the file name or an order number. */
  search?: string;
  /** Invoice date from this day on. */
  from?: AccountingDay;
  /** Invoice date up to this day. */
  to?: AccountingDay;
  /** Unpaid or partly paid, and due up to this day. */
  dueBefore?: AccountingDay;
  recurring?: boolean;
  paidPrivately?: boolean;
  /** `false`: records that still wait for their paper. */
  hasFile?: boolean;
  /** `true`: only documents with an open request; `false` filters nothing. */
  openRequests?: boolean;
}

// --- One document with everything about it ------------------------------------

/** The supplier of a bill, or the customer of a sale. */
export interface AccountingDocumentParty {
  name: string | null;
  addressLines: string[];
  taxNumber: string | null;
  vatId: string | null;
  iban: string | null;
  bic: string | null;
  bankName: string | null;
}

export interface AccountingDocumentLine {
  id: Id;
  description: string;
  quantity: number | null;
  unit: string | null;
  /** Of one unit, without VAT, in cents; may carry decimals. */
  unitPrice: number | null;
  /** Cents taken off the line. */
  discount: Cents | null;
  net: Cents;
  vatRate: VatRate;
  vat: Cents;
  gross: Cents;
  /** The line's own treatment; `null`: as the category says. */
  treatment: AccountingTreatment | null;
  /** The treatment that counts: the line's own, or the category's. */
  effectiveTreatment: AccountingTreatment;
  /** With `partially_deductible`: the share of the VAT that can be deducted, in percent. */
  deductiblePercent: number | null;
  /** The share that is for the business, in percent; `null`: all of it. */
  businessPercent: number | null;
  /** A category of its own; `null`: the document's. The same for the next two. */
  categoryId: Id | null;
  subcategoryId: Id | null;
  campaignId: Id | null;
}

/** The fields of a document: `data` as they count, `extraction.values` as they were read. */
export interface AccountingDocumentData {
  party: AccountingDocumentParty;
  invoiceNumber: string | null;
  invoiceDate: AccountingDay | null;
  deliveryDate: AccountingDay | null;
  serviceFrom: AccountingDay | null;
  serviceTo: AccountingDay | null;
  dueDate: AccountingDay | null;
  paymentReference: string | null;
  currency: string;
  lines: AccountingDocumentLine[];
  totals: AccountingAmounts;
}

export interface AccountingDocumentExtraction extends AccountingDocumentExtractionSummary {
  at: IsoDateTime;
  /** Why reading failed or was skipped; `null` when it was done. */
  error: string | null;
  /** Fields the reader is not sure of, as paths: `invoiceDate`, `lines`, `lines.2.vat`. */
  uncertain: string[];
  /** Fields an invoice should have and the reader did not find: `party.name`, `totals.gross`. */
  missing: string[];
  /** The fields exactly as they were read; never changed afterwards. `null` when nothing was read. */
  values: AccountingDocumentData | null;
}

/** Something the checks found. */
export interface AccountingDocumentIssue {
  code: AccountingDocumentIssueCode;
  severity: AccountingDocumentIssueSeverity;
  /** The field as a path, lines counted from 0: `invoiceDate`, `lines.0.gross`, `totals.net`. */
  field: string | null;
  /** English, written by the API. */
  message: string;
  /** With a figure that does not add up: what it should be, and what it is. */
  expected: number | null;
  actual: number | null;
}

export interface AccountingDocumentComment {
  id: Id;
  by: AccountingDocumentPerson | null;
  at: IsoDateTime;
  kind: AccountingDocumentCommentKind;
  text: string;
  /** When it was dealt with; `null`: open. */
  resolvedAt: IsoDateTime | null;
}

/** A value before or after a change; ids as text, lists joined with ", ". */
export type AccountingDocumentChangeValue = string | number | boolean | null;

/**
 * One field a correction or a classification changed. `field` is a path
 * with lines counted from 1 (`party.name`, `totals.gross`, `lines.1.net`,
 * `lineCount`), unlike the paths of the issues.
 */
export interface AccountingDocumentFieldChange {
  field: string;
  from?: AccountingDocumentChangeValue;
  to?: AccountingDocumentChangeValue;
}

/** One step in the life of a document. */
export interface AccountingDocumentHistoryEntry {
  at: IsoDateTime;
  /** `null`: the system. */
  by: AccountingDocumentPerson | null;
  action: AccountingDocumentHistoryAction;
  /** Empty for a step that changed no field. */
  changes: AccountingDocumentFieldChange[];
  /**
   * The reason a person gave. On `extracted` the method, on
   * `extraction_failed` and `extraction_skipped` why.
   */
  note: string | null;
}

export interface AccountingDocumentDuplicateRef {
  id: Id;
  reference: string;
}

/** `GET documents/{id}`, and the answer of every step on one document. */
export interface AccountingDocumentDetail extends Omit<
  AccountingDocument,
  "extraction" | "issues"
> {
  /** The fields as they count: read, then corrected by a person. */
  data: AccountingDocumentData;
  extraction: AccountingDocumentExtraction | null;
  issues: AccountingDocumentIssue[];
  /** The older document this one looks like; approving needs `acceptDuplicate`. */
  duplicateOf: AccountingDocumentDuplicateRef | null;
  comments: AccountingDocumentComment[];
  /** Oldest first. */
  history: AccountingDocumentHistoryEntry[];
  /** Counts up with every approval; above 0 the document cannot be deleted. */
  revision: number;
  approvedBy: AccountingDocumentPerson | null;
  uploadedBy: AccountingDocumentPerson | null;
  /** Whether a reading service is set up for scans and PDFs without invoice data. */
  readerAvailable: boolean;
}

// --- What the steps take ------------------------------------------------------

/**
 * A field that is left out stays; `null` empties it. An empty text counts
 * as left out, so emptying a field needs `null`.
 */
export interface AccountingDocumentPartyInput {
  name?: string | null;
  /** Up to 6 lines of up to 120 characters. */
  addressLines?: string[] | null;
  taxNumber?: string | null;
  vatId?: string | null;
  iban?: string | null;
  bic?: string | null;
  bankName?: string | null;
}

/**
 * One line of `data.lines`. The list replaces all lines, and a line is
 * taken as it is sent: only its `id` carries over, a field that is left out
 * is empty afterwards.
 */
export interface AccountingDocumentLineInput {
  /** The id of a line that exists; left out for a new line. */
  id?: Id;
  description?: string;
  quantity?: number;
  unit?: string;
  /** Of one unit, without VAT, in cents; may carry decimals. */
  unitPrice?: number;
  /** Whole cents taken off the line. */
  discount?: Cents;
  net: Cents;
  vatRate: VatRate;
  /** Left out: worked out from net and rate (0 under a treatment without VAT). */
  vat?: Cents;
  /** Left out: net plus VAT. */
  gross?: Cents;
  /** Left out or `null`: as the category says. */
  treatment?: AccountingTreatment | null;
  deductiblePercent?: number | null;
  businessPercent?: number | null;
  categoryId?: Id | null;
  subcategoryId?: Id | null;
  campaignId?: Id | null;
}

/** A field that is left out stays; `null` empties it (not `currency`, not `lines`). */
export interface AccountingDocumentDataInput {
  party?: AccountingDocumentPartyInput;
  invoiceNumber?: string | null;
  /** A day; an empty text is refused, `null` empties it. The same for the next four. */
  invoiceDate?: AccountingDay | null;
  deliveryDate?: AccountingDay | null;
  serviceFrom?: AccountingDay | null;
  serviceTo?: AccountingDay | null;
  dueDate?: AccountingDay | null;
  paymentReference?: string | null;
  /** Three capital letters. */
  currency?: string;
  /** All lines of the document, 300 at most. */
  lines?: AccountingDocumentLineInput[];
  /**
   * As printed on the invoice; the checks compare them with the lines.
   * `null`: the sums of the lines. Left out: they stay, unless `lines` is
   * sent, then the sums of the new lines.
   */
  totals?: AccountingAmounts | null;
}

/** `POST documents` (multipart). Every file becomes an incoming document. */
export interface AccountingDocumentUploadInput {
  /** 1 to 20 files of up to 15 MB: PDF, JPEG, PNG or the XML of an XRechnung. */
  files: readonly File[];
  /** Chosen by the person; the API never suggests one. */
  categoryId: Id;
  subcategoryId?: Id;
  campaignId?: Id;
  /** Left out: `invoice`. An e-invoice read as a credit note turns an `invoice` into one. */
  kind?: AccountingDocumentKind;
}

/** The fields `POST documents/manual` and `PATCH documents/{id}` share. */
export interface AccountingDocumentFlagsInput {
  kind?: AccountingDocumentKind;
  /** Counts on an outgoing document only. */
  channel?: AccountingDocumentChannel;
  paidPrivately?: boolean;
  recurring?: boolean;
  /** Up to 200 order numbers of up to 40 characters; the list replaces the one before. */
  orderNumbers?: string[];
}

/** `POST documents/manual`: a record entered by hand. */
export interface AccountingDocumentManualInput extends AccountingDocumentFlagsInput {
  /** Left out: `incoming`. */
  direction?: AccountingDocumentDirection;
  /**
   * Required for an incoming record (`400 VALIDATION_FAILED` without it).
   * An outgoing record takes neither a category nor a subcategory.
   */
  categoryId?: Id;
  subcategoryId?: Id;
  campaignId?: Id;
  data: AccountingDocumentDataInput;
}

/** `PATCH documents/{id}`: these fields and no others. */
export interface AccountingDocumentUpdateInput extends AccountingDocumentFlagsInput {
  data?: AccountingDocumentDataInput;
  /** Why, for the history; up to 1000 characters. */
  note?: string;
}

export interface AccountingDocumentLineClassification {
  /** A line of the document. */
  id: Id;
  /** `null` takes the line's own category (and subcategory) away. */
  categoryId?: Id | null;
  subcategoryId?: Id | null;
  campaignId?: Id | null;
}

/**
 * `PUT documents/{id}/classification`. A field that is left out stays;
 * `null` empties it. A new `categoryId` without `subcategoryId` empties the
 * subcategory.
 */
export interface AccountingDocumentClassificationInput {
  categoryId?: Id;
  subcategoryId?: Id | null;
  campaignId?: Id | null;
  lines?: AccountingDocumentLineClassification[];
}

/** `POST documents/{id}/approve` */
export interface AccountingDocumentApproveInput {
  /** Approve although another document has the same supplier and number, or the same file. */
  acceptDuplicate?: boolean;
  /** Up to 1000 characters. */
  note?: string;
}

/** `POST documents/{id}/needs-correction` and `/reopen`: why, 3 to 1000 characters. */
export interface AccountingDocumentNoteInput {
  note: string;
}

/** `POST documents/{id}/comments` */
export interface AccountingDocumentCommentInput {
  /** 1 to 2000 characters. */
  text: string;
  /** Left out: `comment`. */
  kind?: AccountingDocumentCommentKind;
}

// --- `details` of the errors --------------------------------------------------

/** An issue as an error carries it: a field without a value is left out, not `null`. */
export interface AccountingDocumentBlockingIssue {
  code: AccountingDocumentIssueCode;
  severity: "error";
  field?: string;
  message: string;
  expected?: number;
  actual?: number;
}

/** `400 ACCOUNTING_DOCUMENT_INVALID` on approve: the checks that fail. */
export interface AccountingDocumentInvalidDetails {
  issues: AccountingDocumentBlockingIssue[];
}

/** `409 ACCOUNTING_DOCUMENT_DUPLICATE` on approve: the other document. */
export interface AccountingDocumentDuplicateDetails {
  duplicateOf: Id;
  /** `null` when the other document no longer exists. */
  reference: string | null;
}

/** `409 ACCOUNTING_DOCUMENT_HAS_PAYMENTS` on reopen: the money movements a person recorded on it. */
export interface AccountingDocumentHasPaymentsDetails {
  transactions: Id[];
}

/**
 * `400 ACCOUNTING_DOCUMENT_FILE_INVALID`: the name of the file that is not
 * a PDF, a JPEG, a PNG or an XML invoice.
 */
export type AccountingDocumentFileInvalidDetails = { file: string } | undefined;
