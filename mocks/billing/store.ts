// What "Billing & Accounting" (40) keeps in memory: its settings, the
// contacts, the documents with their payments, the entries, the archive of
// files, the filed VAT returns and the audit log. Records have the shape of
// the API's objects wherever possible; what an answer adds on reading
// (`outstanding`, `payment`, `missingDetails`, …) is worked out in the views.

import type {
  BillingAuditEntry,
  BillingBank,
  BillingContact,
  BillingCustomerType,
  BillingDocumentKind,
  BillingDocumentLine,
  BillingDocumentPayment,
  BillingDocumentStatus,
  BillingEntryLine,
  BillingEntryPayment,
  BillingEntryTaxTreatment,
  BillingEntryType,
  BillingFile,
  BillingOriginalInvoice,
  BillingParty,
  BillingReminder,
  BillingSettings,
  BillingTaxTreatment,
  BillingTotals,
  BillingVatFigures,
  BillingVatIdCheck,
} from "../../src/lib/api/types/index.ts";
import { defaultBillingSettings } from "./settings.ts";

/** A contact as stored: exactly what the API answers. */
export type ContactRecord = BillingContact;

/** A line as stored: its place in the list is its number. */
export type LineRecord = Omit<BillingDocumentLine, "line">;

export interface DocumentRecord {
  id: string;
  kind: BillingDocumentKind;
  status: BillingDocumentStatus;
  number: string | null;
  customerType: BillingCustomerType;
  pricesIncludeVat: boolean;
  taxTreatment: BillingTaxTreatment;
  contactId: string | null;
  customerId: string | null;
  buyer: BillingParty;
  /** Set at the issue: the company as it was that day. */
  seller: BillingParty | null;
  language: "en" | "de";
  issueDate: string | null;
  issuedAt: string | null;
  dueDate: string | null;
  validUntil: string | null;
  serviceDate: string | null;
  serviceTo: string | null;
  paymentTermDays: number | null;
  reference: string | null;
  lines: LineRecord[];
  shipping: number;
  totals: BillingTotals;
  intro: string | null;
  closing: string | null;
  legalNotes: string[];
  paymentTermsText: string | null;
  bank: BillingBank | null;
  notes: string | null;
  original: BillingOriginalInvoice | null;
  correctionReason: string | null;
  sourceId: string | null;
  sourceNumber: string | null;
  quotationId: string | null;
  vatIdCheck: BillingVatIdCheck | null;
  paidAmount: number;
  creditedAmount: number;
  cancelledAt: string | null;
  settledAt: string | null;
  sentAt: string | null;
  sentTo: string | null;
  reminders: BillingReminder[];
  /** The key of the request that created it: the same key answers it again. */
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A payment of an invoice as stored: exactly what the API answers. */
export type DocumentPaymentRecord = BillingDocumentPayment;

export interface EntryRecord {
  id: string;
  type: BillingEntryType;
  date: string;
  contactId: string | null;
  partyName: string;
  partyCountry: string;
  partyVatId: string | null;
  number: string | null;
  description: string;
  category: string;
  taxTreatment: BillingEntryTaxTreatment;
  amountsIncludeVat: boolean;
  lines: BillingEntryLine[];
  gross: number;
  importVat: number;
  goodsReceivedOn: string | null;
  invoiceReceivedOn: string | null;
  validInvoice: boolean;
  supplierCashAccounting: boolean;
  /** The day the input VAT counts, when one day decides it. */
  vatDate: string | null;
  payments: BillingEntryPayment[];
  paidAmount: number;
  eInvoice: Record<string, unknown> | null;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A file of the archive: what the API shows, its bytes, and the record it belongs to. */
export interface BillingFileRecord extends BillingFile {
  bytes: Uint8Array;
  ownerType: "entry" | "document" | null;
  ownerId: string | null;
}

/** A VAT return that was filed: the figures as they were that day. */
export interface PeriodRecord {
  key: string;
  from: string;
  to: string;
  filedAt: string;
  figures: BillingVatFigures;
}

export interface BillingStore {
  settings: BillingSettings;
  contacts: ContactRecord[];
  documents: DocumentRecord[];
  payments: DocumentPaymentRecord[];
  entries: EntryRecord[];
  files: BillingFileRecord[];
  periods: PeriodRecord[];
  audit: BillingAuditEntry[];
  /**
   * The cancellation invoices of the webshop, by their id in `db.invoices`.
   * The API marks them with `creditReason: "cancellation"`; the list keeps
   * the register independent of how the panel's type names that reason.
   */
  shopCancellations: string[];
  /** The numbers of the quotations (`ANG-`) and delivery notes (`LS-`). */
  counters: { quote: number; deliveryNote: number };
}

export function emptyBilling(): BillingStore {
  return {
    settings: defaultBillingSettings(),
    contacts: [],
    documents: [],
    payments: [],
    entries: [],
    files: [],
    periods: [],
    audit: [],
    shopCancellations: [],
    counters: { quote: 0, deliveryNote: 0 },
  };
}
