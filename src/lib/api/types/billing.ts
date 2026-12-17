// Section 40: billing and accounting (docs/reference/backend/billing.md).
// Quotations, delivery notes and invoices written by hand, their payments
// and reminders, expenses with receipts, and the reports for the tax
// office. Base: `/v1/admin/billing`.
//
// These types are written from the backend source (radhe-api,
// `src/modules/billing`), field by field. Amounts are whole cents, VAT
// rates hundredths of a percent (700 = 7 %), days `YYYY-MM-DD` in the time
// zone of the business. Every figure is worked out by the API: the panel
// sends what the admin typed and shows what comes back.
//
// An answer field that can be empty is `null`, never left out, unless its
// comment says "absent". A request field marked `?` is left out when it is
// empty: the API reads an empty text as "not provided".

import type {
  Id,
  IsoDateTime,
  Locale,
  PageQuery,
  PageResult,
  VatRate,
} from "./common";
import type { CalendarDay } from "./fulfilment";
import type { OrderStatus } from "./orders";
import type { InvoiceType, PaymentStatus } from "./payments";

// ---- Shared ------------------------------------------------------------------

/**
 * Whole cents. Without VAT or with it, as the field says: a document for
 * a business customer is priced without VAT, one for a consumer with it.
 */
export type BillingCents = number;

/** A text of the API in both languages; both are always there. */
export interface BillingTranslated {
  de: string;
  en: string;
}

/** `b2b`: prices without VAT, the VAT is added. `b2c`: prices with VAT. */
export const BILLING_CUSTOMER_TYPES = ["b2b", "b2c"] as const;
export type BillingCustomerType = (typeof BILLING_CUSTOMER_TYPES)[number];

/**
 * The limits of the request bodies, for the forms to mirror. Every page
 * list takes `page` (1 to 500, default 1) and `limit` (1 to 100, default 24).
 */
export const BILLING_LIMITS = {
  pageLimit: 24,
  pageLimitMax: 100,
  pageMax: 500,
  /** The largest amount a field takes, in cents; payments and lines also take it negative. */
  amountMax: 10_000_000_000,
  /** A VAT rate: 0 to 10000 (100 %), a whole number. */
  vatRateMax: 10_000,
  /** `q` of the lists of documents, contacts and entries, and of the two lookups. */
  searchMaxLength: 100,
  /** `q` and `orderNumber` of the register and of the shop orders. */
  numberSearchMaxLength: 40,
  party: {
    nameMaxLength: 200,
    contactPersonMaxLength: 200,
    streetMaxLength: 200,
    additionalLineMaxLength: 200,
    postalCodeMaxLength: 20,
    cityMaxLength: 120,
    emailMaxLength: 254,
    phoneMaxLength: 40,
    vatIdMaxLength: 20,
    taxNumberMaxLength: 40,
    buyerReferenceMaxLength: 100,
    notesMaxLength: 2000,
  },
  document: {
    linesMin: 1,
    linesMax: 200,
    descriptionMaxLength: 500,
    skuMaxLength: 80,
    unitMaxLength: 20,
    /** Up to three decimals. */
    quantityMin: 0.001,
    quantityMax: 1_000_000,
    quantityDecimals: 3,
    /** Up to two decimals. */
    discountPercentMax: 100,
    discountPercentDecimals: 2,
    paymentTermDaysMax: 365,
    referenceMaxLength: 100,
    textMaxLength: 2000,
    vatIdConfirmationMaxLength: 500,
    idempotencyKeyMinLength: 8,
    idempotencyKeyMaxLength: 100,
    /** `reason` of a cancellation, a correction and of every void. */
    reasonMaxLength: 500,
    paymentReferenceMaxLength: 200,
    paymentNoteMaxLength: 1000,
    sendMessageMaxLength: 2000,
  },
  entry: {
    linesMin: 1,
    linesMax: 8,
    partyNameMaxLength: 200,
    numberMaxLength: 100,
    descriptionMaxLength: 500,
    categoryMinLength: 2,
    categoryMaxLength: 40,
    notesMaxLength: 2000,
    fileIdsMax: 10,
    paymentReferenceMaxLength: 200,
  },
  vatIdCheckNoteMaxLength: 500,
  yearMin: 2000,
  yearMax: 2100,
} as const;

// ---- 2. Settings ---------------------------------------------------------------

/** A category of expenses or of other income. Never removed, only set inactive. */
export interface BillingCategory {
  /** `^[a-z][a-z0-9_]{1,39}$`. Never changes once entries use it. */
  key: string;
  type: BillingEntryType;
  name: BillingTranslated;
  /** The account of the DATEV export: up to 9 digits, or empty. */
  account: string;
  /** Whole percent, 0 to 100: the share that lowers the profit (70 for `meals`). */
  deductiblePercent: number;
  active: boolean;
}

/** `payment_fees`, `vat_payment` and `vat_refund` are written by the module and stay active. */
export const BILLING_SYSTEM_CATEGORIES = [
  "payment_fees",
  "vat_payment",
  "vat_refund",
] as const;

/** One reminder level. The settings hold 1 to 5 of them. */
export interface BillingReminderLevel {
  /** Days after the due date from which the level may be written: 0 to 365. */
  afterDays: number;
  /** A fee named on the reminder, in cents; 0 or more. */
  fee: BillingCents;
  /** Days the customer is given to pay: 1 to 90. */
  payWithinDays: number;
  /** `{number}`, `{date}` and `{dueDate}` are filled into `text`. Up to 2000 characters each. */
  title: BillingTranslated;
  text: BillingTranslated;
}

/** The VAT of a country of destination. `country`: an EU member state other than `DE`. */
export interface BillingOssRate {
  country: string;
  standard: VatRate;
  reduced: VatRate | null;
}

/** The bank account printed on invoices. Empty texts while none is set. */
export interface BillingBank {
  /** Up to 140 characters. */
  accountHolder: string;
  /** Up to 42 characters. */
  iban: string;
  /** Up to 11 characters. */
  bic: string;
  /** Up to 140 characters. */
  bankName: string;
}

export const BILLING_VAT_INTERVALS = ["quarter", "month"] as const;
export type BillingVatInterval = (typeof BILLING_VAT_INTERVALS)[number];

export const BILLING_PAYMENT_FEE_TREATMENTS = [
  "no_vat",
  "reverse_charge",
] as const;
export type BillingPaymentFeeTreatment =
  (typeof BILLING_PAYMENT_FEE_TREATMENTS)[number];

/** The keys of `settings.texts`; each is a text in both languages, up to 2000 characters. */
export const BILLING_TEXT_KEYS = [
  "invoiceIntro",
  "invoiceClosing",
  "quoteIntro",
  "quoteClosing",
  "deliveryNoteClosing",
  "paymentTerms",
  "intraCommunity",
  "export",
  "oss",
  "cancellation",
  "correction",
] as const;
export type BillingTextKey = (typeof BILLING_TEXT_KEYS)[number];

/**
 * The settings of billing and accounting (`billingSettingsSchema`). The
 * object is strict: a key the schema does not know is refused.
 */
export interface BillingSettings {
  /** 1 to 8 rates a line may carry. */
  vatRates: VatRate[];
  /** One of `vatRates`. */
  defaultVatRate: VatRate;
  /** Taxation on payments from `since` to `until`. `since: null`: VAT counts with the invoice. */
  cashAccounting: { since: CalendarDay | null; until: CalendarDay | null };
  /** From `from` the words are printed on every invoice while taxation on payments is on. */
  cashAccountingNote: { from: CalendarDay; text: BillingTranslated };
  inputVatOnPaymentFrom: CalendarDay;
  /** Up to this gross amount an invoice needs fewer details. */
  smallInvoiceLimit: BillingCents;
  /** 0 to 365. */
  paymentTermDays: number;
  bank: BillingBank;
  /** `{dueDate}`, `{number}`, `{date}`, `{country}`, `{validUntil}` are filled in. */
  texts: Record<BillingTextKey, BillingTranslated>;
  /** 1 to 5 levels. */
  reminders: BillingReminderLevel[];
  vatReturn: {
    interval: BillingVatInterval;
    /** 1 to 28. */
    dueDay: number;
    /** 0 or 1. */
    extensionMonths: number;
    /** Up to 5 numbers of days, each 0 to 60. */
    remindDaysBefore: number[];
    /** `null`: the email address of the company. */
    reminderEmail: string | null;
    /** The federal state, two capitals: `RP`. */
    state: string;
  };
  thresholds: {
    turnover: BillingCents;
    /** 1 to 100. */
    turnoverWarnPercent: number;
    oss: BillingCents;
    /** 1 to 100. */
    ossWarnPercent: number;
  };
  /** Up to 26 rates, one per country. */
  oss: { active: boolean; since: CalendarDay | null; rates: BillingOssRate[] };
  paymentFees: { treatment: BillingPaymentFeeTreatment; vatRate: VatRate };
  /** Accounts are texts of up to 9 digits, tax keys texts of up to 4 characters. */
  datev: {
    /** Up to 7 characters. */
    consultantNumber: string;
    /** Up to 5 characters. */
    clientNumber: string;
    /** 4 to 8. */
    accountLength: number;
    /** Revenue accounts by VAT rate: `{ "700": "8300" }`. */
    revenue: Record<string, string>;
    intraCommunity: string;
    export: string;
    oss: string;
    bank: string;
    cash: string;
    shopClearing: string;
    paymentFees: string;
    /** Tax keys of expenses by VAT rate: `{ "1900": "9" }`. */
    inputTaxKeys: Record<string, string>;
    acquisitionTaxKeys: Record<string, string>;
    reverseChargeTaxKey: string;
  };
  /** 1 to 30 years each. */
  retention: { documentsYears: number; recordsYears: number };
  /** 1 to 80 categories with unique keys. */
  categories: BillingCategory[];
}

/**
 * The body of `PUT /settings`: the settings object itself, not wrapped in
 * `{ settings }`. A wrong field answers `VALIDATION_FAILED` with its
 * dotted path (`bank.iban`, `reminders.0.afterDays`). The API also takes
 * a reminder level without `payWithinDays` (7) and a category without
 * `account` (empty), `deductiblePercent` (100) and `active` (`true`).
 */
export type BillingSettingsInput = BillingSettings;

/** What `companyMissing` and the warning `company_details_missing` can name. */
export const BILLING_COMPANY_DETAILS = [
  "name",
  "addressLines",
  "email",
  "vatId or taxNumber",
] as const;
export type BillingCompanyDetail = (typeof BILLING_COMPANY_DETAILS)[number];

/** `GET /settings` and `PUT /settings`. */
export interface BillingSettingsResult {
  settings: BillingSettings;
  /** `false` while the archive has no key on the server: nothing can be uploaded. */
  archiveEnabled: boolean;
  /** The company details an invoice cannot be issued without; empty when complete. */
  companyMissing: BillingCompanyDetail[];
}

// ---- 3. Contacts ---------------------------------------------------------------

export const BILLING_CONTACT_ROLES = ["customer", "supplier"] as const;
export type BillingContactRole = (typeof BILLING_CONTACT_ROLES)[number];

export const BILLING_VAT_ID_CHECK_STATUSES = [
  "valid",
  "invalid",
  "unavailable",
] as const;
export type BillingVatIdCheckStatus =
  (typeof BILLING_VAT_ID_CHECK_STATUSES)[number];

/**
 * The values the API writes into `vatIdCheck.source`. The backend types
 * the field as a plain text. `format`: the number has not the form of a
 * VAT id, so the EU was not asked.
 */
export const BILLING_VAT_ID_CHECK_SOURCES = [
  "vies",
  "manual",
  "format",
] as const;

/** What the EU answered about a VAT id, or what the admin confirmed by hand. */
export interface BillingVatIdCheck {
  vatId: string;
  status: BillingVatIdCheckStatus;
  checkedAt: IsoDateTime;
  /** One of `BILLING_VAT_ID_CHECK_SOURCES`; a plain text in the backend. */
  source: string;
  /** The consultation number of the EU service. */
  requestId: string | null;
  name: string | null;
  address: string | null;
  /** The note of a manual confirmation, or why the service gave no answer. */
  note: string | null;
}

export interface BillingContactAddress {
  street: string | null;
  additionalLine: string | null;
  postalCode: string | null;
  city: string | null;
  /** ISO code, two capitals. */
  countryCode: string;
}

/** A contact: the answer of every contact call, never wrapped. */
export interface BillingContact {
  id: Id;
  roles: BillingContactRole[];
  customerType: BillingCustomerType;
  name: string;
  contactPerson: string | null;
  address: BillingContactAddress;
  email: string | null;
  phone: string | null;
  /** Stored without spaces, in capitals. */
  vatId: string | null;
  taxNumber: string | null;
  /** `null` until the VAT id was checked; lost when the VAT id changes. */
  vatIdCheck: BillingVatIdCheck | null;
  buyerReference: string | null;
  paymentTermDays: number | null;
  language: Locale;
  /** The account in the webshop. */
  customerId: Id | null;
  /** A supplier taxed on payments. */
  cashAccounting: boolean;
  notes: string | null;
  archivedAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface BillingContactAddressInput {
  /** Up to 200 characters. */
  street?: string;
  /** Up to 200 characters. */
  additionalLine?: string;
  /** Up to 20 characters. */
  postalCode?: string;
  /** Up to 120 characters. */
  city?: string;
  /** Two letters; needed. */
  countryCode: string;
}

/** The body of `POST /contacts` and `PUT /contacts/{id}`: the whole contact. */
export interface BillingContactInput {
  /** At least one, no value twice. */
  roles: BillingContactRole[];
  customerType: BillingCustomerType;
  /** 1 to 200 characters. */
  name: string;
  /** Up to 200 characters. */
  contactPerson?: string;
  address: BillingContactAddressInput;
  /** An email address, up to 254 characters. */
  email?: string;
  /** Up to 40 characters. */
  phone?: string;
  /** Up to 20 characters; must have the form of an EU VAT id (`BILLING_VAT_ID_INVALID`, `details.field: "vatId"`). */
  vatId?: string;
  /** Up to 40 characters. */
  taxNumber?: string;
  /** The Leitweg-ID of a public body; up to 100 characters. */
  buyerReference?: string;
  /** Whole days, 0 to 365. Left out: none (`null` in the answer). */
  paymentTermDays?: number;
  /** Left out: `de`. */
  language?: Locale;
  customerId?: Id;
  /** Left out: `false`. */
  cashAccounting?: boolean;
  /** Up to 2000 characters. */
  notes?: string;
}

/** `GET /contacts`: sorted by name. */
export interface BillingContactFilters extends PageQuery {
  /** Name, contact person, email, town, postcode, VAT id; up to 100 characters. */
  q?: string;
  role?: BillingContactRole;
  customerType?: BillingCustomerType;
  /** `true`: the archived contacts instead of the active ones. */
  archived?: boolean;
}

/** The body of `POST /contacts/{id}/vat-id-check`. */
export interface BillingVatIdCheckInput {
  /** `true` records a confirmation obtained another way; needs `note`. */
  manual?: boolean;
  /** Up to 500 characters. */
  note?: string;
}

/** `GET /contacts/lookup`: `q` is needed, 1 to 100 characters. */
export interface BillingContactLookupQuery {
  q: string;
}

/**
 * A row of the lookup. The answer is a bare array: up to ten contacts of
 * billing (active ones with the role `customer`), then up to ten customers
 * of the webshop. A customer of the webshop is always `b2c`, with `vatId`
 * and `paymentTermDays` `null`.
 */
export interface BillingContactLookupRow {
  source: "contact" | "customer";
  /** Sent as `contactId` for `contact` and as `customerId` for `customer`. */
  id: Id;
  customerType: BillingCustomerType;
  name: string;
  contactPerson: string | null;
  email: string | null;
  /** The address as the lines of a letter, without the country. */
  addressLines: string[];
  countryCode: string;
  vatId: string | null;
  paymentTermDays: number | null;
  language: Locale;
}

// ---- 6. Receipts and the archive ---------------------------------------------------

export const BILLING_FILE_PURPOSES = [
  "receipt",
  "e_invoice",
  "issued_pdf",
  "issued_xml",
] as const;
export type BillingFilePurpose = (typeof BILLING_FILE_PURPOSES)[number];

/** What an upload can be; decided by the first bytes of the file. */
export const BILLING_UPLOAD_CONTENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/xml",
] as const;

/** A file of the archive: the answer of `POST /files` (201), never wrapped. */
export interface BillingFile {
  id: Id;
  name: string;
  /** One of `BILLING_UPLOAD_CONTENT_TYPES`; a plain text in the backend. */
  contentType: string;
  /** Bytes. */
  size: number;
  sha256: string;
  purpose: BillingFilePurpose;
  /** The last day on which the file must still be there. */
  retainUntil: CalendarDay;
  createdAt: IsoDateTime;
}

// ---- 4. Documents ----------------------------------------------------------------

export const BILLING_DOCUMENT_KINDS = [
  "quote",
  "delivery_note",
  "invoice",
  "cancellation",
  "correction",
] as const;
export type BillingDocumentKind = (typeof BILLING_DOCUMENT_KINDS)[number];

/** The kinds a form can create; the other two come from `cancel` and `correct`. */
export const BILLING_WRITABLE_KINDS = [
  "quote",
  "delivery_note",
  "invoice",
] as const;
export type BillingWritableKind = (typeof BILLING_WRITABLE_KINDS)[number];

/** `accepted` and `declined` are statuses of a quotation only. */
export const BILLING_DOCUMENT_STATUSES = [
  "draft",
  "issued",
  "accepted",
  "declined",
] as const;
export type BillingDocumentStatus = (typeof BILLING_DOCUMENT_STATUSES)[number];

export const BILLING_TAX_TREATMENTS = [
  "domestic",
  "intra_community",
  "export",
  "oss",
] as const;
export type BillingTaxTreatment = (typeof BILLING_TAX_TREATMENTS)[number];

/** `payment` of an issued invoice; worked out by the API, never stored. */
export const BILLING_PAYMENT_STATES = [
  "open",
  "partial",
  "paid",
  "refund_due",
  "cancelled",
] as const;
export type BillingPaymentState = (typeof BILLING_PAYMENT_STATES)[number];

/** The values of the filter `payment` of the list; they narrow it to issued invoices. */
export const BILLING_PAYMENT_FILTERS = ["open", "overdue", "paid"] as const;
export type BillingPaymentFilter = (typeof BILLING_PAYMENT_FILTERS)[number];

export const BILLING_PAYMENT_METHODS = [
  "bank_transfer",
  "cash",
  "card",
  "paypal",
  "other",
] as const;
export type BillingPaymentMethod = (typeof BILLING_PAYMENT_METHODS)[number];

/** What § 14 UStG still asks for: `missingDetails` and `details.missing` of an issue. */
export const BILLING_MISSING_DETAILS = [
  "seller_name",
  "seller_address",
  "seller_tax_id",
  "buyer_name",
  "buyer_address",
  "issue_date",
  "number",
  "line_description",
  "line_quantity",
  "service_date",
  "net_and_tax_by_rate",
  "gross_and_rate",
  "exemption_note",
  "seller_vat_id",
  "buyer_vat_id",
  "original_invoice",
  "cash_accounting_note",
] as const;
export type BillingMissingDetail = (typeof BILLING_MISSING_DETAILS)[number];

/**
 * What an XRechnung still lacks: `eInvoice.xrechnungMissing`, and
 * `details.missing` of `GET /documents/{id}/xml`. The backend types the
 * list as plain texts; these are the values it writes. `seller_address`
 * and `buyer_address` mean postcode and town here.
 */
export const BILLING_XRECHNUNG_MISSING = [
  "buyer_reference",
  "seller_phone",
  "seller_email",
  "seller_address",
  "buyer_email",
  "buyer_address",
  "iban",
] as const;
export type BillingXRechnungMissing =
  (typeof BILLING_XRECHNUNG_MISSING)[number];

export const BILLING_CORRECTION_PROBLEMS = [
  "unknown_line",
  "quantity_exceeds",
  "shipping_exceeds",
  "empty",
  "takes_everything",
] as const;
export type BillingCorrectionProblem =
  (typeof BILLING_CORRECTION_PROBLEMS)[number];

/** A party as printed: the seller from the company settings, or the buyer. */
export interface BillingParty {
  name: string;
  contactPerson: string | null;
  street: string | null;
  additionalLine: string | null;
  postalCode: string | null;
  city: string | null;
  countryCode: string;
  email: string | null;
  /** The seller only. */
  phone: string | null;
  /** The seller only. */
  website: string | null;
  vatId: string | null;
  /** The seller only. */
  taxNumber: string | null;
  /** The seller only: court and number of the commercial register. */
  registration: string | null;
  /** The buyer only: the Leitweg-ID. */
  buyerReference: string | null;
}

/** `buyer` of a document body: who it is written to. */
export interface BillingBuyerInput {
  /** 1 to 200 characters. */
  name: string;
  /** Up to 200 characters. */
  contactPerson?: string;
  /** Street and house number; up to 200 characters. */
  street?: string;
  /** Up to 200 characters. */
  additionalLine?: string;
  /** Up to 20 characters. */
  postalCode?: string;
  /** Up to 120 characters. */
  city?: string;
  /** Two letters; needed. */
  countryCode: string;
  /** An email address, up to 254 characters. */
  email?: string;
  /** Up to 20 characters. */
  vatId?: string;
  /** Up to 100 characters. */
  buyerReference?: string;
}

/** A line of a document body. */
export interface BillingLineInput {
  /** 1 to 500 characters. */
  description: string;
  /** Up to 80 characters. */
  sku?: string;
  productId?: Id;
  variantId?: Id;
  /** Up to 20 characters. Left out: `Stk`. */
  unit?: string;
  /** 0.001 to 1,000,000, up to three decimals. */
  quantity: number;
  /** Whole cents of one unit, as the customer type prices; negative for a line that takes off. */
  unitPrice: BillingCents;
  /** 0 to 100, up to two decimals. */
  discountPercent?: number;
  /** A whole number, 0 to 10000; one of the rates the tax treatment allows. */
  vatRate: VatRate;
}

/** The body of `POST /documents/preview`: what decides the amounts. */
export interface BillingPreviewInput {
  customerType: BillingCustomerType;
  /** Left out: `domestic`. */
  taxTreatment?: BillingTaxTreatment;
  /** 1 to 200 lines. */
  lines: BillingLineInput[];
  /** Whole cents, 0 or more, priced like the lines. */
  shipping?: BillingCents;
}

/** The subtotal of one VAT rate, as printed on the document. */
export interface BillingRateTotals {
  vatRate: VatRate;
  /** The lines of this rate, as priced. */
  goods: BillingCents;
  /** The share of the shipping costs this rate carries, as priced. */
  shipping: BillingCents;
  net: BillingCents;
  vat: BillingCents;
  gross: BillingCents;
}

/** The bill of a document. */
export interface BillingTotals {
  currency: "EUR";
  pricesIncludeVat: boolean;
  /** The sum of the lines, as priced. */
  goods: BillingCents;
  /** The shipping costs, as priced. */
  shipping: BillingCents;
  net: BillingCents;
  vat: BillingCents;
  gross: BillingCents;
  /** One part per rate, lowest rate first. */
  byRate: BillingRateTotals[];
}

/** One line of the preview. `line` is the index of the line that was sent. */
export interface BillingPreviewLine {
  line: number;
  /** 0 on a tax-free delivery, whatever was sent. */
  vatRate: VatRate;
  lineTotal: BillingCents;
}

/** The answer of `POST /documents/preview` (200). Nothing is stored. */
export interface BillingPreview {
  pricesIncludeVat: boolean;
  lines: BillingPreviewLine[];
  totals: BillingTotals;
}

/**
 * The body of `POST /documents` and `PUT /documents/{id}`: the whole
 * document. One of `contactId`, `customerId` and `buyer` names the buyer;
 * with an id the details are copied unless `buyer` is sent too. `PUT`
 * takes the same body and does not read `issue`, `vatIdConfirmation` and
 * `idempotencyKey`: a changed draft is issued by `POST /documents/{id}/issue`.
 */
export interface BillingDocumentInput extends BillingPreviewInput {
  kind: BillingWritableKind;
  contactId?: Id;
  customerId?: Id;
  buyer?: BillingBuyerInput;
  /** Left out: the contact's, else `de`. */
  language?: Locale;
  /** Left out on an invoice: the day it is issued. */
  serviceDate?: CalendarDay;
  /** Needs a `serviceDate` that is not later. */
  serviceTo?: CalendarDay;
  /** Whole days, 0 to 365. Kept on an invoice only. Left out: the contact's, else the settings' at the issue. */
  paymentTermDays?: number;
  /** Kept on a quotation only. */
  validUntil?: CalendarDay;
  /** Up to 100 characters. */
  reference?: string;
  /** Up to 2000 characters. Left out: the text of the settings, at the issue. */
  intro?: string;
  /** Up to 2000 characters. */
  closing?: string;
  /** Internal, never printed; up to 2000 characters. */
  notes?: string;
  /** `true` issues in the same request, or creates nothing when it cannot be issued. */
  issue?: boolean;
  /** Up to 500 characters. */
  vatIdConfirmation?: string;
  /** 8 to 100 characters, made up once by the form. */
  idempotencyKey?: string;
}

/** A document in a list: `GET /documents`, and `corrections` and `followUps` of one document. */
export interface BillingDocumentRow {
  id: Id;
  kind: BillingDocumentKind;
  status: BillingDocumentStatus;
  /** `null` on a draft. */
  number: string | null;
  customerType: BillingCustomerType;
  taxTreatment: BillingTaxTreatment;
  buyerName: string;
  contactId: Id | null;
  customerId: Id | null;
  issueDate: CalendarDay | null;
  dueDate: CalendarDay | null;
  validUntil: CalendarDay | null;
  pricesIncludeVat: boolean;
  net: BillingCents;
  vat: BillingCents;
  gross: BillingCents;
  paidAmount: BillingCents;
  creditedAmount: BillingCents;
  /** What is owed on an issued invoice; 0 on every other document. */
  outstanding: BillingCents;
  /** `null` on everything that is not an issued invoice. */
  payment: BillingPaymentState | null;
  overdue: boolean;
  /** On a cancellation or correction: the number of its invoice. */
  originalNumber: string | null;
  sentAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** A line of a stored document. */
export interface BillingDocumentLine {
  /** Its index, from 0. */
  line: number;
  description: string;
  sku: string | null;
  productId: Id | null;
  variantId: Id | null;
  unit: string;
  quantity: number;
  unitPrice: BillingCents;
  discountPercent: number | null;
  vatRate: VatRate;
  lineTotal: BillingCents;
  /** On a cancellation or correction: the line of the invoice it takes back. */
  originalLine: number | null;
}

/** A reminder that was written for an unpaid invoice. */
export interface BillingReminder {
  /** 1 is the first level of the settings; also the `level` of its PDF. */
  level: number;
  date: CalendarDay;
  /** The new day to pay by. */
  dueDate: CalendarDay;
  /** What was open on that day, without the fee. */
  outstanding: BillingCents;
  fee: BillingCents;
  title: string;
  text: string;
  /** `null`: written, not emailed. */
  sentAt: IsoDateTime | null;
}

/** The invoice a cancellation or correction refers to. */
export interface BillingOriginalInvoice {
  id: Id;
  number: string;
  issueDate: CalendarDay;
}

export interface BillingEInvoiceState {
  /** The PDF carries the invoice as XML. */
  zugferd: boolean;
  /** The XML alone can be downloaded. */
  xrechnung: boolean;
  /** One of `BILLING_XRECHNUNG_MISSING` each; plain texts in the backend. */
  xrechnungMissing: string[];
}

/**
 * One document with everything printed on it. On a draft the fields the
 * issue fixes are still empty: `seller`, `number`, `issueDate`, `dueDate`,
 * `paymentTermsText` and `bank` are `null`, `legalNotes` is empty, and
 * `intro` and `closing` are what the admin typed.
 */
export interface BillingDocument extends BillingDocumentRow {
  language: Locale;
  seller: BillingParty | null;
  buyer: BillingParty;
  serviceDate: CalendarDay | null;
  serviceTo: CalendarDay | null;
  paymentTermDays: number | null;
  reference: string | null;
  lines: BillingDocumentLine[];
  shipping: BillingCents;
  totals: BillingTotals;
  intro: string | null;
  closing: string | null;
  legalNotes: string[];
  paymentTermsText: string | null;
  bank: BillingBank | null;
  notes: string | null;
  original: BillingOriginalInvoice | null;
  correctionReason: string | null;
  /** The document this one was made from. */
  sourceId: Id | null;
  sourceNumber: string | null;
  /** The request of the wholesale site this one was made from. */
  quotationId: Id | null;
  vatIdCheck: BillingVatIdCheck | null;
  cancelledAt: IsoDateTime | null;
  settledAt: IsoDateTime | null;
  issuedAt: IsoDateTime | null;
  sentTo: string | null;
  reminders: BillingReminder[];
  /** Issued: no longer editable. */
  locked: boolean;
  /** Whether the content is still what was issued; `null` on a draft. */
  intact: boolean | null;
  /** Empty when complete, and on a quotation or delivery note. A draft is checked as it would be issued today. */
  missingDetails: BillingMissingDetail[];
  eInvoice: BillingEInvoiceState;
}

/** A payment of an invoice of billing. */
export interface BillingDocumentPayment {
  id: Id;
  documentId: Id;
  documentNumber: string;
  /** Positive: received. Negative: paid back to the customer. */
  amount: BillingCents;
  date: CalendarDay;
  method: BillingPaymentMethod;
  reference: string | null;
  note: string | null;
  voidedAt: IsoDateTime | null;
  voidReason: string | null;
  createdAt: IsoDateTime;
}

/** What a correction can still take back of one line of the invoice. */
export interface BillingCorrectableLine {
  /** The index of the line on the invoice: `lines[].line` of the correction. */
  line: number;
  description: string;
  unit: string;
  /** What is left of the quantity. */
  quantity: number;
  vatRate: VatRate;
  lineTotal: BillingCents;
}

export interface BillingCorrectable {
  lines: BillingCorrectableLine[];
  shipping: BillingCents;
  gross: BillingCents;
}

/**
 * The answer of every call that reads or changes one document: `GET`,
 * `POST` (201), `PUT`, `issue`, `convert` (201, the new draft), `status`,
 * `cancel` (201, the cancellation), `correct` (201, the correction),
 * `payments` (201), the void of a payment, `reminders` (201), `send`
 * and `from-quotation` (201).
 */
export interface BillingDocumentResult {
  document: BillingDocument;
  /** Oldest first, the void ones included. */
  payments: BillingDocumentPayment[];
  /** The cancellation and the corrections of this invoice, oldest first. */
  corrections: BillingDocumentRow[];
  /** What was made from this document. */
  followUps: BillingDocumentRow[];
  /** `null` unless the document is an issued invoice that is not cancelled. */
  correctable: BillingCorrectable | null;
  /** The archived copies: `issued_pdf` and `issued_xml` of an invoice, cancellation or correction. */
  files: BillingFile[];
}

/** `GET /documents`: newest first. */
export interface BillingDocumentFilters extends PageQuery {
  kind?: BillingDocumentKind;
  status?: BillingDocumentStatus;
  customerType?: BillingCustomerType;
  payment?: BillingPaymentFilter;
  /** Number, name, contact person, email, town, reference, the number of the corrected invoice; up to 100 characters. */
  q?: string;
  contactId?: Id;
  customerId?: Id;
  /** Issued from this day on. */
  from?: CalendarDay;
  /** Issued up to this day. */
  to?: CalendarDay;
}

/** `GET /documents/products`: `q` (1 to 100 characters) and `customerType` are needed. */
export interface BillingProductQuery {
  q: string;
  customerType: BillingCustomerType;
  /** The language of `description` and `unit`. Left out: `de`. */
  language?: Locale;
}

/** A pack size of the webshop, at its selling price as the customer type needs it. */
export interface BillingRetailProductRow {
  source: "retail";
  productId: Id;
  variantId: Id;
  sku: string;
  description: string;
  /** `Stk.` in German, `pcs` in English. */
  unit: string;
  vatRate: VatRate;
  unitPrice: BillingCents;
}

/** An article of the wholesale catalogue: no fixed price, the price is typed. */
export interface BillingWholesaleProductRow {
  source: "wholesale";
  productId: Id;
  variantId: null;
  sku: string;
  description: string;
  unit: string;
  vatRate: VatRate;
  unitPrice: null;
  unitsPerCarton: number;
}

/** A row of `GET /documents/products`. The answer is a bare array, retail rows first. */
export type BillingProductRow =
  BillingRetailProductRow | BillingWholesaleProductRow;

/** The body of `POST /documents/{id}/issue`. */
export interface BillingIssueInput {
  /** Up to 500 characters. */
  vatIdConfirmation?: string;
}

/** The body of `POST /documents/{id}/convert`. */
export interface BillingConvertInput {
  to: "delivery_note" | "invoice";
}

/** The body of `POST /documents/{id}/status`. */
export interface BillingQuoteStatusInput {
  status: "accepted" | "declined";
}

/** The body of `POST /documents/{id}/cancel`. `reason`: 1 to 500 characters, printed. */
export interface BillingCancelInput {
  reason: string;
}

export interface BillingCorrectedLineInput {
  /** The index of the line on the invoice, 0 to 199. */
  line: number;
  /** 0.001 to 1,000,000, up to three decimals. */
  quantity: number;
}

/** The body of `POST /documents/{id}/correct`. */
export interface BillingCorrectInput {
  /** 1 to 500 characters, printed. */
  reason: string;
  /** Up to 200 lines; may be empty when only shipping is taken back. */
  lines: BillingCorrectedLineInput[];
  /** Whole cents, 0 or more. */
  shipping?: BillingCents;
}

/** The body of `POST /documents/{id}/payments`. */
export interface BillingPaymentInput {
  /** Whole cents, never 0. Positive: received. Negative: paid back. */
  amount: BillingCents;
  /** Not in the future. */
  date: CalendarDay;
  method: BillingPaymentMethod;
  /** Up to 200 characters. */
  reference?: string;
  /** Up to 1000 characters. */
  note?: string;
}

/** The body of every void: a payment of a document, an entry, a payment of an entry. */
export interface BillingVoidInput {
  /** 1 to 500 characters. */
  reason: string;
}

/** The body of `POST /documents/{id}/reminders`. */
export interface BillingReminderInput {
  /** `true` emails the reminder at once. */
  send?: boolean;
}

/** The body of `POST /documents/{id}/send`. */
export interface BillingSendInput {
  /** An email address, up to 254 characters. Left out: the buyer's. */
  to?: string;
  /** Up to 2000 characters. */
  message?: string;
}

/** The body of `POST /documents/from-quotation/{quotationId}`. */
export interface BillingFromQuotationInput {
  /** Left out: `quote`. */
  kind?: BillingWritableKind;
}

// ---- 5. Expenses and other income --------------------------------------------------

export const BILLING_ENTRY_TYPES = ["expense", "income"] as const;
export type BillingEntryType = (typeof BILLING_ENTRY_TYPES)[number];

/** An income always carries `none`. */
export const BILLING_ENTRY_TAX_TREATMENTS = [
  "domestic",
  "eu_acquisition",
  "reverse_charge",
  "import",
  "none",
] as const;
export type BillingEntryTaxTreatment =
  (typeof BILLING_ENTRY_TAX_TREATMENTS)[number];

export const BILLING_ENTRY_STATES = ["open", "paid", "void"] as const;
export type BillingEntryState = (typeof BILLING_ENTRY_STATES)[number];

/** Why the input VAT of an entry counts when it does. */
export const BILLING_INPUT_VAT_BASES = [
  "receipt",
  "payment",
  "self_assessed",
  "import",
  "no_valid_invoice",
  "none",
] as const;
export type BillingInputVatBasis = (typeof BILLING_INPUT_VAT_BASES)[number];

/** A line of a stored entry: one VAT rate. */
export interface BillingEntryLine {
  vatRate: VatRate;
  net: BillingCents;
  vat: BillingCents;
  /** What is paid to the other side for this line. */
  gross: BillingCents;
}

/** A payment of an entry. */
export interface BillingEntryPayment {
  id: Id;
  amount: BillingCents;
  date: CalendarDay;
  method: BillingPaymentMethod;
  reference: string | null;
  voidedAt: IsoDateTime | null;
  voidReason: string | null;
}

/**
 * An expense or an income. The answer does not repeat `amountsIncludeVat`
 * nor the `amount` that was sent: the lines come back as `net`, `vat`
 * and `gross`.
 */
export interface BillingEntry {
  id: Id;
  type: BillingEntryType;
  /** The date on the receipt. */
  date: CalendarDay;
  contactId: Id | null;
  partyName: string;
  partyCountry: string;
  partyVatId: string | null;
  number: string | null;
  description: string;
  /** The key of a category of the settings. */
  category: string;
  taxTreatment: BillingEntryTaxTreatment;
  lines: BillingEntryLine[];
  net: BillingCents;
  /** The VAT charged by the other side; 0 when the buyer owes it. */
  vat: BillingCents;
  gross: BillingCents;
  importVat: BillingCents;
  goodsReceivedOn: CalendarDay | null;
  invoiceReceivedOn: CalendarDay | null;
  validInvoice: boolean;
  supplierCashAccounting: boolean;
  /** `countsOn` is `null` when the VAT counts with the payments, or never. */
  inputVat: {
    basis: BillingInputVatBasis;
    countsOn: CalendarDay | null;
    amount: BillingCents;
  };
  /** The void ones included. */
  payments: BillingEntryPayment[];
  paidAmount: BillingCents;
  outstanding: BillingCents;
  state: BillingEntryState;
  /** What an electronic invoice said; untyped in the backend. */
  eInvoice: Record<string, unknown> | null;
  notes: string | null;
  voidedAt: IsoDateTime | null;
  voidReason: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface BillingEntryLineInput {
  /** A whole number, 0 to 10000. */
  vatRate: VatRate;
  /** Whole cents, never 0; with VAT unless `amountsIncludeVat` is `false`. All lines positive, or all negative for a credit. */
  amount: BillingCents;
  /** Whole cents: the VAT as the receipt states it, when rounding makes it differ. */
  vat?: BillingCents;
}

/** `paid` of an entry body: the whole amount moved on that day. */
export interface BillingEntryPaidInput {
  /** Not in the future. */
  date: CalendarDay;
  method: BillingPaymentMethod;
  /** Up to 200 characters. */
  reference?: string;
}

/** The body of `POST /entries` and `PUT /entries/{id}`: the whole entry. */
export interface BillingEntryInput {
  /** Cannot be changed by `PUT`. */
  type: BillingEntryType;
  date: CalendarDay;
  contactId?: Id;
  /** Up to 200 characters. Needed without `contactId`. */
  partyName?: string;
  /** Two letters. Left out: the contact's, else `DE`. */
  partyCountry?: string;
  /** Up to 20 characters. */
  partyVatId?: string;
  /** The number of the supplier's invoice; up to 100 characters. */
  number?: string;
  /** 1 to 500 characters. */
  description: string;
  /** The key of an active category of the same type; 2 to 40 characters. */
  category: string;
  /** Left out: `domestic` for an expense, `none` for an income. */
  taxTreatment?: BillingEntryTaxTreatment;
  /** Left out: `true`. */
  amountsIncludeVat?: boolean;
  /** 1 to 8 lines, one per VAT rate. */
  lines: BillingEntryLineInput[];
  /** Whole cents, 0 or more; with `import` only. */
  importVat?: BillingCents;
  goodsReceivedOn?: CalendarDay;
  invoiceReceivedOn?: CalendarDay;
  /** Left out: `true`. */
  validInvoice?: boolean;
  /** Left out: as the contact says. */
  supplierCashAccounting?: boolean;
  /** Up to 2000 characters. */
  notes?: string;
  /** Up to 10 files uploaded before. */
  fileIds?: Id[];
  /** Read when creating only. */
  paid?: BillingEntryPaidInput;
}

/** The body of `POST /entries/{id}/payments`. */
export interface BillingEntryPaymentInput extends BillingEntryPaidInput {
  /** Whole cents, never 0. Negative: money that came back. */
  amount: BillingCents;
}

/**
 * The answer of every call on one entry: `GET`, `POST` (201), `PUT`,
 * `void`, `payments` (201) and the void of a payment.
 */
export interface BillingEntryResult {
  entry: BillingEntry;
  files: BillingFile[];
}

/** `GET /entries`: a page of whole entries, newest receipt first. */
export interface BillingEntryFilters extends PageQuery {
  type?: BillingEntryType;
  /** The key of a category; up to 40 characters. */
  category?: string;
  /** Left out: all that count, the void ones not. */
  state?: BillingEntryState;
  contactId?: Id;
  /** Supplier, number, description, VAT id; up to 100 characters. */
  q?: string;
  /** The date of the receipt, from this day on. */
  from?: CalendarDay;
  to?: CalendarDay;
}

/**
 * `entry` of an e-invoice answer: the form filled in as far as the invoice
 * says. It is not a body that can be sent as it is: `category` is always
 * `null`, and what the invoice does not state is `null`.
 */
export interface BillingEInvoiceEntry {
  type: "expense";
  date: CalendarDay | null;
  /** The contact of billing with the VAT id of the invoice, if there is one. */
  contactId: Id | null;
  partyName: string | null;
  partyCountry: string | null;
  partyVatId: string | null;
  number: string | null;
  /** The descriptions of the lines, joined; may be empty. */
  description: string;
  category: null;
  /** The reader answers `domestic`, `reverse_charge` or `none`. */
  taxTreatment: BillingEntryTaxTreatment;
  amountsIncludeVat: false;
  /** `vat` is there only with `domestic`. Negative amounts on a credit note. */
  lines: BillingEntryLineInput[];
  goodsReceivedOn: CalendarDay | null;
  /** The kept file, or empty when the archive is not set up. */
  fileIds: Id[];
}

/** The answer of `POST /entries/e-invoice` (200; multipart, field `file`). */
export interface BillingEInvoiceResult {
  /** The file kept as the receipt (`purpose: "e_invoice"`); `null` while the archive has no key. */
  file: BillingFile | null;
  /** Paths to look at: `lines` (made from the totals), `taxTreatment`. */
  uncertain: string[];
  /** Paths the invoice lacks: `party.name`, `invoiceNumber`, `invoiceDate`, `lines`, `totals.gross`, `party.vatId`. */
  missing: string[];
  /** An entry that has this invoice already. */
  duplicateOf: Id | null;
  supplier: {
    name: string | null;
    addressLines: string[];
    vatId: string | null;
    taxNumber: string | null;
    iban: string | null;
    bic: string | null;
  };
  dueDate: CalendarDay | null;
  paymentReference: string | null;
  /** As the invoice states it: `EUR`. */
  currency: string;
  /** Negative on a credit note. */
  totals: { net: BillingCents; vat: BillingCents; gross: BillingCents };
  entry: BillingEInvoiceEntry;
}

// ---- 8. The dashboard -----------------------------------------------------------------

export const BILLING_SEGMENTS = ["all", "b2b", "b2c"] as const;
export type BillingSegment = (typeof BILLING_SEGMENTS)[number];

export const BILLING_THRESHOLD_STATES = ["ok", "warning", "exceeded"] as const;
export type BillingThresholdState = (typeof BILLING_THRESHOLD_STATES)[number];

/** How close a figure of the year is to its limit. */
export interface BillingThreshold {
  value: BillingCents;
  limit: BillingCents;
  /** `value` in percent of `limit`, one decimal. */
  percent: number;
  /** The share from which the warning shows. */
  warnPercent: number;
  state: BillingThresholdState;
}

/** The net sales of the year to consumers in other EU countries. */
export interface BillingOssThreshold extends BillingThreshold {
  /** Whether the VAT of the country of destination is charged already. */
  active: boolean;
  /** Largest first. */
  byCountry: { country: string; net: BillingCents }[];
}

/** `GET /reports/thresholds`, and `thresholds` of the dashboard. */
export interface BillingThresholds {
  year: number;
  turnover: BillingThreshold;
  oss: BillingOssThreshold;
}

export const BILLING_WARNING_CODES = [
  "turnover_threshold",
  "oss_threshold",
  "vat_return_due",
  "vat_return_overdue",
  "company_details_missing",
  "bank_details_missing",
  "archive_not_configured",
] as const;
export type BillingWarningCode = (typeof BILLING_WARNING_CODES)[number];

/** A warning of the dashboard, with the `details` the API sets for its code. */
export type BillingWarning =
  | { code: "turnover_threshold"; details: BillingThreshold }
  | { code: "oss_threshold"; details: BillingOssThreshold }
  | {
      code: "vat_return_due" | "vat_return_overdue";
      details: { period: string; dueDate: CalendarDay };
    }
  | {
      code: "company_details_missing";
      details: { missing: BillingCompanyDetail[] };
    }
  /** `details` is absent on these two. */
  | {
      code: "bank_details_missing" | "archive_not_configured";
      details?: undefined;
    };

/** A VAT return period on the dashboard. `payable` negative: what comes back. */
export interface BillingDashboardVatPeriod {
  /** `2026-Q4` or `2026-11`. */
  period: string;
  from: CalendarDay;
  to: CalendarDay;
  dueDate: CalendarDay;
  payable: BillingCents;
}

/** `GET /dashboard`. */
export interface BillingDashboard {
  from: CalendarDay;
  to: CalendarDay;
  segment: BillingSegment;
  /** Money received for sales in the range, without VAT, and other income. */
  income: { sales: BillingCents; other: BillingCents; total: BillingCents };
  /** Money paid, without VAT, and what the payment provider kept. */
  expenses: {
    entries: BillingCents;
    paymentFees: BillingCents;
    total: BillingCents;
  };
  profit: BillingCents;
  vat: {
    /** The running period: what it comes to so far. */
    current: BillingDashboardVatPeriod;
    /** The period before it while its return is not filed; else `null`. */
    due: (BillingDashboardVatPeriod & { overdue: boolean }) | null;
  };
  /** The unpaid invoices of billing. */
  unpaid: {
    count: number;
    amount: BillingCents;
    overdueCount: number;
    overdueAmount: BillingCents;
  };
  thresholds: BillingThresholds;
  warnings: BillingWarning[];
  /** One row per month of the range (`YYYY-MM`), at most 36. */
  series: {
    month: string;
    income: BillingCents;
    expenses: BillingCents;
    profit: BillingCents;
  }[];
}

export interface BillingDashboardQuery {
  /** Left out: the first day of this month. */
  from?: CalendarDay;
  /** Left out: today. Not before `from`. */
  to?: CalendarDay;
  /** Left out: `all`. */
  segment?: BillingSegment;
}

// ---- 10. The advance VAT return -------------------------------------------------------

/** `year`: 2000 to 2100. Left out: this year. */
export interface BillingYearQuery {
  year?: number;
}

/** One period of `GET /vat-returns`. */
export interface BillingVatPeriodRow {
  /** `2026-Q4` or `2026-11`: the `{period}` of the other calls. */
  period: string;
  from: CalendarDay;
  to: CalendarDay;
  dueDate: CalendarDay;
  /** The period is over, so its return can be filed. */
  complete: boolean;
  filedAt: IsoDateTime | null;
  overdue: boolean;
  /** What was filed; `null` while the return is not filed. */
  payable: BillingCents | null;
}

/** `GET /vat-returns`: an object, not a page. */
export interface BillingVatPeriods {
  year: number;
  interval: BillingVatInterval;
  /** Four quarters, or twelve months. */
  periods: BillingVatPeriodRow[];
}

/** A line of the return. A line is there only when it has a figure; `83` always is. */
export interface BillingVatLine {
  /** The Kennzahl of the form, or `-` for domestic sales without VAT. */
  code: string;
  label: BillingTranslated;
  /** Cents. Absent on a line that is only tax (66, 61, 62, 67, 83). */
  base?: BillingCents;
  /** The base in whole euros. Absent with `base`. */
  baseEuro?: number;
  /** Cents. Absent on a tax-free line (`-`, 41, 43). */
  tax?: BillingCents;
}

export interface BillingVatFigures {
  lines: BillingVatLine[];
  outputTax: BillingCents;
  selfAssessedTax: BillingCents;
  inputTax: BillingCents;
  /** Kennzahl 83. Negative: what comes back. */
  payable: BillingCents;
  /** Sales under the One-Stop-Shop: in no line. */
  oss: { net: BillingCents; vat: BillingCents };
}

/** `GET /vat-returns/{period}`, and the answer of `file` and `reopen` (200 each). */
export interface BillingVatReturn {
  period: string;
  from: CalendarDay;
  to: CalendarDay;
  dueDate: CalendarDay;
  complete: boolean;
  overdue: boolean;
  /** The figures as the records stand now. */
  figures: BillingVatFigures;
  filedAt: IsoDateTime | null;
  /** The figures as they were filed; `null` while the return is not filed. */
  filedFigures: BillingVatFigures | null;
  /** `true` when `payable` is no longer what was filed. */
  differs: boolean;
  cashAccounting: { since: CalendarDay | null; until: CalendarDay | null };
}

/** The body of `POST /vat-returns/{period}/reopen`. `reason`: 1 to 500 characters. */
export interface BillingReopenInput {
  reason: string;
}

// ---- 11 and 12. Profit, thresholds, the One-Stop-Shop and the exports -------------------

/** `from` and `to` are both needed; `to` not before `from`. */
export interface BillingRangeQuery {
  from: CalendarDay;
  to: CalendarDay;
}

/** A category row of the EÜR. Rows without money are left out. */
export interface BillingEurCategoryRow {
  category: string;
  name: BillingTranslated;
  account: string;
  /** Paid in the range, without VAT. */
  amount: BillingCents;
  /** The part that lowers the profit. */
  deductible: BillingCents;
  nonDeductible: BillingCents;
}

/** `GET /reports/eur`: the profit on the cash basis. */
export interface BillingEur {
  from: CalendarDay;
  to: CalendarDay;
  income: {
    sales: {
      byRate: { vatRate: VatRate; net: BillingCents }[];
      /** Of the sales: tax-free deliveries within the EU and exports. */
      taxFree: BillingCents;
      net: BillingCents;
    };
    vatReceived: BillingCents;
    other: BillingEurCategoryRow[];
    vatRefunded: BillingCents;
    total: BillingCents;
  };
  expenses: {
    byCategory: BillingEurCategoryRow[];
    paymentFees: BillingCents;
    inputVatPaid: BillingCents;
    vatPaid: BillingCents;
    nonDeductible: BillingCents;
    total: BillingCents;
  };
  profit: BillingCents;
}

export interface BillingOssQuery extends BillingYearQuery {
  /** 1 to 4: adds `report`. */
  quarter?: number;
}

/** The figures of the OSS return of a quarter. */
export interface BillingOssReport {
  /** `2026-Q4`. */
  period: string;
  from: CalendarDay;
  to: CalendarDay;
  rows: {
    country: string;
    vatRate: VatRate;
    net: BillingCents;
    vat: BillingCents;
  }[];
  net: BillingCents;
  vat: BillingCents;
}

/** `GET /reports/oss`. */
export interface BillingOss {
  year: number;
  active: boolean;
  since: CalendarDay | null;
  rates: BillingOssRate[];
  tracking: BillingOssThreshold;
  /** `null` without `quarter`. */
  report: BillingOssReport | null;
}

export const BILLING_CSV_TYPES = [
  "invoices",
  "income",
  "expenses",
  "vat",
] as const;
export type BillingCsvType = (typeof BILLING_CSV_TYPES)[number];

/** `GET /exports/csv`: a file named `billing-{type}-{from}-{to}.csv`. */
export interface BillingCsvQuery extends BillingRangeQuery {
  type: BillingCsvType;
}

/** A booking the DATEV file leaves out because an account is missing. */
export interface BillingDatevSkipped {
  reason: "no_account";
  label: string;
  amount: BillingCents;
}

/** `GET /exports/datev/preview`. The range lies in one calendar year. */
export interface BillingDatevPreview {
  from: CalendarDay;
  to: CalendarDay;
  /** The number of bookings the file would hold. */
  bookings: number;
  skipped: BillingDatevSkipped[];
  /** `datev.consultantNumber`, `datev.clientNumber`. */
  missingSettings: string[];
  ready: boolean;
}

// ---- 9. The register ----------------------------------------------------------------

export const BILLING_REGISTER_SOURCES = ["shop", "billing"] as const;
export type BillingRegisterSource = (typeof BILLING_REGISTER_SOURCES)[number];

export const BILLING_REGISTER_TYPES = [
  "invoice",
  "cancellation",
  "correction",
] as const;
export type BillingRegisterType = (typeof BILLING_REGISTER_TYPES)[number];

/** An invoice or correcting document of either side. Amounts of a correcting document are negative. */
export interface BillingRegisterRow {
  /** The invoice of the webshop (`shop`) or the document of billing (`billing`). */
  id: Id;
  source: BillingRegisterSource;
  type: BillingRegisterType;
  number: string;
  issuedAt: IsoDateTime;
  buyerName: string;
  /** Always `b2c` for `shop`. */
  customerType: BillingCustomerType;
  /** The order of the webshop; for `billing` the `reference` of the document. */
  orderNumber: string | null;
  originalNumber: string | null;
  net: BillingCents;
  vat: BillingCents;
  gross: BillingCents;
}

/** `GET /register`: a page, newest first, with the sums of everything the filters match. */
export interface BillingRegisterPage extends PageResult<BillingRegisterRow> {
  sums: { net: BillingCents; vat: BillingCents; gross: BillingCents };
}

export interface BillingRegisterFilters extends PageQuery {
  source?: BillingRegisterSource;
  type?: BillingRegisterType;
  /** The beginning of a number or of an order number; up to 40 characters. */
  q?: string;
  from?: CalendarDay;
  to?: CalendarDay;
}

export const BILLING_NUMBER_SERIES = [
  "invoice",
  "credit_note",
  "quote",
  "delivery_note",
] as const;
export type BillingNumberSeriesKey = (typeof BILLING_NUMBER_SERIES)[number];

/** One series of numbers of a year. */
export interface BillingNumberSeries {
  series: BillingNumberSeriesKey;
  /** With the year: `INV-2026-`. */
  prefix: string;
  count: number;
  /** How many of them the webshop issued, and billing. */
  shop: number;
  billing: number;
  /** 0 while the series is empty. */
  first: number;
  last: number;
  gapless: boolean;
  /** At most the first hundred. */
  missing: number[];
  duplicates: number[];
}

/** `GET /register/numbering`. */
export interface BillingNumbering {
  year: number;
  /** Always the four series, in the order of `BILLING_NUMBER_SERIES`. */
  series: BillingNumberSeries[];
}

// ---- 7. The webshop in the books -------------------------------------------------------

export const BILLING_SHOP_ORDER_ISSUES = [
  "invoice_missing",
  "cancellation_invoice_missing",
  "refund_due",
] as const;
export type BillingShopOrderIssue = (typeof BILLING_SHOP_ORDER_ISSUES)[number];

export const BILLING_SHOP_ORDER_STATES = ["all", "attention"] as const;
export type BillingShopOrderState = (typeof BILLING_SHOP_ORDER_STATES)[number];

/** A paid order of the webshop, matched to its documents. */
export interface BillingShopOrderRow {
  orderId: Id;
  orderNumber: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  customerName: string;
  country: string;
  paidAt: IsoDateTime | null;
  invoiceNumber: string | null;
  paid: BillingCents;
  /** Taken off the invoice by credit notes and the cancellation invoice. */
  credited: BillingCents;
  refunded: BillingCents;
  /** Still owed back to the customer. */
  refundDue: BillingCents;
  /** `null` until the payment provider reported it. */
  fee: BillingCents | null;
  /** Paid, less refunds and the fee. */
  payout: BillingCents;
  issues: BillingShopOrderIssue[];
}

/** An amount and the number of records it adds up. */
export interface BillingMoneyCount {
  amount: BillingCents;
  count: number;
}

/** The money that moved in the range. */
export interface BillingShopSummary {
  /** `null` without `from` and `to`. */
  from: CalendarDay | null;
  to: CalendarDay | null;
  payments: BillingMoneyCount;
  refunds: BillingMoneyCount;
  fees: BillingMoneyCount;
  payout: BillingCents;
  /** Paid orders of all time that need a look. */
  attention: number;
}

/** `GET /shop/orders`: a page, newest payment first, with `summary`. */
export interface BillingShopOrdersPage extends PageResult<BillingShopOrderRow> {
  summary: BillingShopSummary;
}

export interface BillingShopOrderFilters extends PageQuery {
  /** First day the payment came in. */
  from?: CalendarDay;
  to?: CalendarDay;
  /** `attention`: only orders with an issue. Left out: all. */
  state?: BillingShopOrderState;
  /** The whole number of one order; up to 40 characters. */
  orderNumber?: string;
}

/** The answer of `POST /shop/orders/{orderId}/cancellation-invoice` (201, no body). */
export interface BillingCancellationInvoiceResult {
  orderId: Id;
  orderNumber: string;
  /** The cancellation invoice among the invoices of the webshop. */
  id: Id;
  number: string;
  invoiceNumber: string | null;
  total: BillingCents;
  issuedAt: IsoDateTime;
}

export const BILLING_INVOICE_CHECK_REMARKS = [
  "delivery_date_not_printed",
] as const;
export type BillingInvoiceCheckRemark =
  (typeof BILLING_INVOICE_CHECK_REMARKS)[number];

/** An incomplete invoice or credit note of the webshop. */
export interface BillingInvoiceCheckDocument {
  id: Id;
  number: string;
  /** The type of the webshop: a cancellation is a `credit_note` here. */
  type: InvoiceType;
  orderNumber: string;
  issuedAt: IsoDateTime;
  missing: BillingMissingDetail[];
}

/** `GET /shop/invoice-check`. */
export interface BillingInvoiceCheck {
  from: CalendarDay;
  to: CalendarDay;
  checked: number;
  complete: number;
  incomplete: number;
  /** How many documents lack each detail. */
  missing: { detail: BillingMissingDetail; count: number }[];
  /** The newest hundred of the incomplete ones. */
  documents: BillingInvoiceCheckDocument[];
  /** Points for the tax adviser that are no gap by the letter of the law. */
  remarks: { code: BillingInvoiceCheckRemark; count: number }[];
}

export interface BillingInvoiceCheckQuery {
  /** Left out: the first day of this year. */
  from?: CalendarDay;
  /** Left out: today. */
  to?: CalendarDay;
}

// ---- 14. The audit log ----------------------------------------------------------------

/** The values the API writes into `entityType`; the filter takes any text. */
export const BILLING_AUDIT_ENTITY_TYPES = [
  "document",
  "payment",
  "entry",
  "contact",
  "settings",
  "period",
  "file",
  "shop_order",
] as const;
export type BillingAuditEntityType =
  (typeof BILLING_AUDIT_ENTITY_TYPES)[number];

/**
 * Every `action` the API writes. A payment of an entry is written on the
 * entry (`entry.payment`); a payment of a document is a record of its own
 * (`entityType: "payment"`, `entityId` the id of the payment).
 */
export const BILLING_AUDIT_ACTIONS = [
  "document.create",
  "document.update",
  "document.delete",
  "document.issue",
  "document.convert",
  "document.quote_status",
  "document.cancel",
  "document.correct",
  "document.send",
  "document.remind",
  "payment.record",
  "payment.void",
  "entry.create",
  "entry.update",
  "entry.void",
  "entry.payment",
  "entry.payment_void",
  "contact.create",
  "contact.update",
  "contact.archive",
  "contact.restore",
  "contact.vat_id_check",
  "file.upload",
  "file.delete",
  "settings.update",
  "vat_return.file",
  "vat_return.reopen",
  "shop.cancellation_invoice",
] as const;
export type BillingAuditAction = (typeof BILLING_AUDIT_ACTIONS)[number];

/** An entry of the audit log. `action` and `entityType` are plain texts in the backend. */
export interface BillingAuditEntry {
  id: Id;
  at: IsoDateTime;
  /** `null`: the system. */
  adminId: Id | null;
  adminEmail: string | null;
  /** One of `BILLING_AUDIT_ACTIONS`. */
  action: string;
  /** One of `BILLING_AUDIT_ENTITY_TYPES`. */
  entityType: string;
  /** The id of the record; `billing` for the settings, the period (`2026-Q4`) for a VAT return. */
  entityId: string;
  /** What a person calls it: the number of the invoice, the name of the file. */
  label: string | null;
  /** Untyped in the backend: an amount, a reason, the changed keys. */
  details: Record<string, unknown> | null;
}

/** `GET /audit`: a page, newest first. */
export interface BillingAuditFilters extends PageQuery {
  /** Up to 40 characters, matched whole. */
  entityType?: string;
  /** Up to 40 characters, matched whole. */
  entityId?: string;
  /** Up to 60 characters, matched whole: `document.issue`. */
  action?: string;
}

// ---- 13. Errors -----------------------------------------------------------------------

export const BILLING_ERROR_CODES = [
  "BILLING_CONTACT_NOT_FOUND",
  "BILLING_DOCUMENT_NOT_FOUND",
  "BILLING_DOCUMENT_LOCKED",
  "BILLING_DOCUMENT_INCOMPLETE",
  "BILLING_DOCUMENT_STATE",
  "BILLING_CORRECTION_INVALID",
  "BILLING_PAYMENT_INVALID",
  "BILLING_PAYMENT_NOT_FOUND",
  "BILLING_VAT_ID_INVALID",
  "BILLING_VAT_ID_CHECK_UNAVAILABLE",
  "BILLING_OSS_RATE_MISSING",
  "BILLING_ENTRY_NOT_FOUND",
  "BILLING_ENTRY_INVALID",
  "BILLING_FILE_NOT_FOUND",
  "BILLING_FILE_INVALID",
  "BILLING_ARCHIVE_NOT_CONFIGURED",
  "BILLING_RETENTION_ACTIVE",
  "BILLING_PERIOD_LOCKED",
  "BILLING_PERIOD_INVALID",
  "BILLING_E_INVOICE_UNREADABLE",
  "BILLING_EMAIL_FAILED",
] as const;
export type BillingErrorCode = (typeof BILLING_ERROR_CODES)[number];

/**
 * One item of the `details` of `400 VALIDATION_FAILED`. Nested fields are
 * dotted: `buyer.street`, `lines.0.description`, `address.countryCode`,
 * `paid.date`.
 */
export interface BillingFieldProblem {
  field: string;
  problems: string[];
}

/**
 * `409 BILLING_DOCUMENT_INCOMPLETE`. At the issue `missing` holds values of
 * `BILLING_MISSING_DETAILS`; from `GET /documents/{id}/xml` values of
 * `BILLING_XRECHNUNG_MISSING`.
 */
export interface BillingIncompleteDetails {
  missing: (BillingMissingDetail | BillingXRechnungMissing)[];
}

/** `400 BILLING_CORRECTION_INVALID`. */
export interface BillingCorrectionInvalidDetails {
  problem: BillingCorrectionProblem;
  /** The index of the line, with `unknown_line` and `quantity_exceeds`. */
  line?: number;
  /** What is left: a quantity with `quantity_exceeds`, cents with `shipping_exceeds`. */
  remaining?: number;
}

/**
 * `BILLING_PAYMENT_INVALID`. 400 carries `field`; 409 (the payment is void
 * already, or voiding it would leave more paid back than received) carries
 * no details.
 */
export interface BillingPaymentInvalidDetails {
  /** `lines` when a changed entry would be smaller than what was paid. */
  field?: "date" | "amount" | "lines";
  /** A document: what is still owed, when more was to be recorded. */
  outstanding?: BillingCents;
  /** A document: what was received, when more was to be paid back. An entry: what the payments would come to. */
  paidAmount?: BillingCents;
  /** An entry: its amount. */
  gross?: BillingCents;
}

/** `409 BILLING_PERIOD_LOCKED`. No details when the return is filed already. */
export interface BillingPeriodLockedDetails {
  /** The last closed day. */
  lockedUntil?: CalendarDay;
  /** The field whose day is closed. Absent on an entry that is part of a filed return. */
  field?: "date" | "issueDate";
  /** On `reopen`: the newest filed period, the only one that can be opened. */
  newest?: string | null;
}

/** `BILLING_PERIOD_INVALID`. 400: `field`. 409: `to`, the last day of the period that is not over. */
export interface BillingPeriodInvalidDetails {
  field?: "period";
  to?: CalendarDay;
}

/** `BILLING_VAT_ID_INVALID` (400 or 409). No details when a contact has no VAT id. */
export interface BillingVatIdInvalidDetails {
  /** `vatId`: of a contact. `buyer.vatId`: of the document. */
  field?: "vatId" | "buyer.vatId";
  /** The number the EU service calls not valid. */
  vatId?: string;
}

/** `503 BILLING_VAT_ID_CHECK_UNAVAILABLE`. */
export interface BillingVatIdCheckUnavailableDetails {
  vatId: string;
}

/** `409 BILLING_OSS_RATE_MISSING`. */
export interface BillingOssRateMissingDetails {
  country: string;
}

/**
 * `BILLING_ENTRY_INVALID`. 400: `field` (`type`, `partyName`,
 * `partyCountry`, `taxTreatment`, `importVat`, `category`, `lines`,
 * `lines.0`, `lines.0.vatRate`). 409 for an invoice entered twice:
 * `field: "number"` and `duplicate: true`. 409 for an entry that is void or
 * was changed in the meantime: no details.
 */
export interface BillingEntryInvalidDetails {
  field?: string;
  duplicate?: true;
}

/** `400 BILLING_FILE_NOT_FOUND`. The 404 of the same code has no details. */
export interface BillingFileNotFoundDetails {
  field: "fileIds";
}

/** `400 BILLING_FILE_INVALID`. `maxBytes` when the file is too large; else no details. */
export interface BillingFileInvalidDetails {
  maxBytes?: number;
}

/** `409 BILLING_RETENTION_ACTIVE`. */
export interface BillingRetentionActiveDetails {
  retainUntil: CalendarDay;
}

/**
 * `409 BILLING_DOCUMENT_STATE`. What is set depends on the refusal; several
 * refusals carry no details at all.
 */
export interface BillingDocumentStateDetails {
  /** The document is not of the kind or status the action needs. */
  kind?: BillingDocumentKind;
  status?: BillingDocumentStatus;
  /** `reference` is an order of the webshop that has its invoice (`duplicateOf`) already. */
  orderNumber?: string;
  duplicateOf?: string;
  /** A reminder for an invoice that is not overdue. */
  outstanding?: BillingCents;
  dueDate?: CalendarDay;
  /** Every reminder level was written: the number of levels. */
  levels?: number;
  /** The next level is not due yet: it can be written from `from`. */
  level?: number;
  from?: CalendarDay;
  /** The cancellation invoice of a shop order. */
  orderStatus?: OrderStatus;
  invoiced?: boolean;
}
