// The entries of billing (40, section 7): expenses and other income, with
// their VAT, their payments and their receipts.

import type {
  BillingEntry,
  BillingEntryInput,
  BillingEntryLine,
  BillingEntryLineInput,
  BillingEntryResult,
  BillingEntryTaxTreatment,
  BillingInputVatBasis,
  BillingPaymentMethod,
  BillingSettings,
} from "../../src/lib/api/types/index.ts";
import type { Db } from "../db.ts";
import { fail, newId } from "../http.ts";
import { iso } from "../time.ts";
import {
  assertOpen,
  audit,
  filesOf,
  lockedUntil,
  todayOf,
  type Scope,
} from "./common.ts";
import { compactVatId } from "./documents.ts";
import { isEuCountry } from "./settings.ts";
import type { EntryRecord } from "./store.ts";
import { settledShare, sum, vatInGross, vatOnNet } from "./totals.ts";

/** `BILLING_ENTRY_INVALID` (400) for one field of the form. */
const invalid = (field: string, message: string) =>
  fail(400, "BILLING_ENTRY_INVALID", message, { field });

// --- The VAT of an entry -------------------------------------------------------------

/**
 * The lines as they are stored. An invoice with German VAT states its VAT
 * or lets it be worked out; goods from the EU and services under § 13b
 * carry no VAT on paper, the buyer owes it at the German rate.
 */
export function entryLinesOf(
  lines: BillingEntryLineInput[],
  treatment: BillingEntryTaxTreatment,
  amountsIncludeVat: boolean,
): BillingEntryLine[] {
  return lines.map((line, index) => {
    if (treatment === "none" || treatment === "import") {
      return { vatRate: 0, net: line.amount, vat: 0, gross: line.amount };
    }
    if (treatment === "eu_acquisition" || treatment === "reverse_charge") {
      if (line.vatRate === 0) {
        throw invalid(
          `lines.${index}`,
          "vatRate must be the German rate the buyer owes: 700 or 1900",
        );
      }
      return {
        vatRate: line.vatRate,
        net: line.amount,
        vat: vatOnNet(line.amount, line.vatRate),
        gross: line.amount,
      };
    }
    const calculated = amountsIncludeVat
      ? vatInGross(line.amount, line.vatRate)
      : vatOnNet(line.amount, line.vatRate);
    // A stated VAT may differ from the worked-out one by rounding, no more.
    const tolerance = Math.max(5, Math.round(Math.abs(calculated) * 0.01));
    if (line.vat !== undefined && Math.abs(line.vat - calculated) > tolerance) {
      throw invalid(
        `lines.${index}`,
        "vat does not fit the amount and the VAT rate",
      );
    }
    const vat = line.vat ?? calculated;
    return amountsIncludeVat
      ? {
          vatRate: line.vatRate,
          net: line.amount - vat,
          vat,
          gross: line.amount,
        }
      : {
          vatRate: line.vatRate,
          net: line.amount,
          vat,
          gross: line.amount + vat,
        };
  });
}

type TaxFacts = Pick<
  EntryRecord,
  | "type"
  | "taxTreatment"
  | "date"
  | "validInvoice"
  | "supplierCashAccounting"
  | "goodsReceivedOn"
  | "invoiceReceivedOn"
>;

/** When the input VAT of an entry counts, and why. */
export function inputVatTiming(
  entry: TaxFacts,
  settings: Pick<BillingSettings, "inputVatOnPaymentFrom">,
): { basis: BillingInputVatBasis; vatDate: string | null } {
  if (entry.type !== "expense" || entry.taxTreatment === "none") {
    return { basis: "none", vatDate: null };
  }
  if (entry.taxTreatment === "import") {
    return { basis: "import", vatDate: entry.date };
  }
  if (
    entry.taxTreatment === "eu_acquisition" ||
    entry.taxTreatment === "reverse_charge"
  ) {
    return { basis: "self_assessed", vatDate: entry.date };
  }
  if (!entry.validInvoice) return { basis: "no_valid_invoice", vatDate: null };
  if (
    entry.supplierCashAccounting &&
    entry.date >= settings.inputVatOnPaymentFrom
  ) {
    return { basis: "payment", vatDate: null };
  }
  const goods = entry.goodsReceivedOn ?? entry.date;
  const invoice = entry.invoiceReceivedOn ?? entry.date;
  return { basis: "receipt", vatDate: goods > invoice ? goods : invoice };
}

export interface VatAmount {
  vatRate: number;
  /** The net amount the VAT is worked out on. */
  base: number;
  vat: number;
}

/** The VAT of entries, in the fields of the VAT return. */
export interface EntryVat {
  /** Input VAT of invoices with German VAT (Kennzahl 66). */
  input: VatAmount[];
  /** Goods from the EU: VAT owed (89, 93) and deducted (61). */
  acquisition: VatAmount[];
  /** Services under § 13b from the EU (46) and deducted (67). */
  reverseChargeEu: VatAmount[];
  /** Other supplies under § 13b (84) and deducted (67). */
  reverseChargeOther: VatAmount[];
  /** Import VAT paid to customs (62). */
  importVat: number;
}

const noVat = (): EntryVat => ({
  input: [],
  acquisition: [],
  reverseChargeEu: [],
  reverseChargeOther: [],
  importVat: 0,
});

const livePayments = (entry: EntryRecord) =>
  entry.payments.filter((payment) => !payment.voidedAt);

function linesVat(entry: EntryRecord): VatAmount[] {
  const rates = [...new Set(entry.lines.map((line) => line.vatRate))].sort(
    (a, b) => a - b,
  );
  return rates
    .map((vatRate) => {
      const lines = entry.lines.filter((line) => line.vatRate === vatRate);
      return {
        vatRate,
        base: sum(lines, (line) => line.net),
        vat: sum(lines, (line) => line.vat),
      };
    })
    .filter((part) => part.base !== 0 || part.vat !== 0);
}

/** The VAT of an entry that falls into the days `from` to `to`. */
export function entryVatIn(
  entry: EntryRecord,
  settings: Pick<BillingSettings, "inputVatOnPaymentFrom">,
  range: { from: string; to: string },
): EntryVat {
  if (entry.voidedAt) return noVat();
  const timing = inputVatTiming(entry, settings);
  const within = (day: string | null) =>
    Boolean(day && day >= range.from && day <= range.to);
  if (timing.basis === "payment") {
    // The VAT counts in the measure the invoice is paid.
    const whole = linesVat(entry);
    const counted = whole.map((part) => ({ ...part, base: 0, vat: 0 }));
    let paid = 0;
    for (const payment of livePayments(entry)) {
      const before = paid;
      paid += payment.amount;
      if (!within(payment.date)) continue;
      whole.forEach((part, index) => {
        const target = counted[index];
        if (!target) return;
        target.vat +=
          settledShare(part.vat, paid, entry.gross) -
          settledShare(part.vat, before, entry.gross);
        target.base +=
          settledShare(part.base, paid, entry.gross) -
          settledShare(part.base, before, entry.gross);
      });
    }
    return {
      ...noVat(),
      input: counted.filter((part) => part.vat !== 0 || part.base !== 0),
    };
  }
  if (!within(timing.vatDate)) return noVat();
  if (timing.basis === "import") {
    return { ...noVat(), importVat: entry.importVat };
  }
  const parts = linesVat(entry);
  if (timing.basis === "receipt") return { ...noVat(), input: parts };
  if (entry.taxTreatment === "eu_acquisition") {
    return { ...noVat(), acquisition: parts };
  }
  return isEuCountry(entry.partyCountry)
    ? { ...noVat(), reverseChargeEu: parts }
    : { ...noVat(), reverseChargeOther: parts };
}

/** The VAT of several entries added up. */
export function addEntryVat(items: EntryVat[]): EntryVat {
  const merge = (lists: VatAmount[][]): VatAmount[] => {
    const byRate = new Map<number, VatAmount>();
    for (const part of lists.flat()) {
      const kept = byRate.get(part.vatRate);
      byRate.set(part.vatRate, {
        vatRate: part.vatRate,
        base: (kept?.base ?? 0) + part.base,
        vat: (kept?.vat ?? 0) + part.vat,
      });
    }
    return [...byRate.values()].sort((a, b) => a.vatRate - b.vatRate);
  };
  return {
    input: merge(items.map((item) => item.input)),
    acquisition: merge(items.map((item) => item.acquisition)),
    reverseChargeEu: merge(items.map((item) => item.reverseChargeEu)),
    reverseChargeOther: merge(items.map((item) => item.reverseChargeOther)),
    importVat: sum(items, (item) => item.importVat),
  };
}

/**
 * The money of an entry that moved in the days `from` to `to`, split into
 * its net part and its VAT in the proportion of the invoice. This is what
 * the profit on the cash basis counts.
 */
export function entryCashIn(
  entry: EntryRecord,
  range: { from: string; to: string },
): { paid: number; net: number; vat: number } {
  const cash = { paid: 0, net: 0, vat: 0 };
  if (entry.voidedAt) return cash;
  // Only VAT that the other side charged is part of the money.
  const charged =
    entry.taxTreatment === "domestic"
      ? sum(entry.lines, (line) => line.vat)
      : 0;
  let paid = 0;
  for (const payment of livePayments(entry)) {
    const before = paid;
    paid += payment.amount;
    if (payment.date < range.from || payment.date > range.to) continue;
    const vat =
      settledShare(charged, paid, entry.gross) -
      settledShare(charged, before, entry.gross);
    cash.paid += payment.amount;
    cash.vat += vat;
    cash.net += payment.amount - vat;
  }
  return cash;
}

// --- Views ------------------------------------------------------------------------------

export function entryView(db: Db, entry: EntryRecord): BillingEntry {
  const timing = inputVatTiming(entry, db.billing.settings);
  const lineVat = sum(entry.lines, (line) => line.vat);
  const outstanding = entry.gross - entry.paidAmount;
  return {
    id: entry.id,
    type: entry.type,
    date: entry.date,
    contactId: entry.contactId,
    partyName: entry.partyName,
    partyCountry: entry.partyCountry,
    partyVatId: entry.partyVatId,
    number: entry.number,
    description: entry.description,
    category: entry.category,
    taxTreatment: entry.taxTreatment,
    lines: entry.lines,
    net: sum(entry.lines, (line) => line.net),
    vat: entry.taxTreatment === "domestic" ? lineVat : 0,
    gross: entry.gross,
    importVat: entry.importVat,
    goodsReceivedOn: entry.goodsReceivedOn,
    invoiceReceivedOn: entry.invoiceReceivedOn,
    validInvoice: entry.validInvoice,
    supplierCashAccounting: entry.supplierCashAccounting,
    inputVat: {
      basis: timing.basis,
      countsOn: timing.vatDate,
      amount:
        timing.basis === "import"
          ? entry.importVat
          : timing.basis === "none" || timing.basis === "no_valid_invoice"
            ? 0
            : lineVat,
    },
    payments: entry.payments,
    paidAmount: entry.paidAmount,
    outstanding,
    state: entry.voidedAt ? "void" : outstanding === 0 ? "paid" : "open",
    eInvoice: entry.eInvoice,
    notes: entry.notes,
    voidedAt: entry.voidedAt,
    voidReason: entry.voidReason,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

export function entryResult(db: Db, entry: EntryRecord): BillingEntryResult {
  return { entry: entryView(db, entry), files: filesOf(db, "entry", entry.id) };
}

export function entryById(db: Db, id: string): EntryRecord {
  const found = db.billing.entries.find((entry) => entry.id === id);
  if (!found) throw fail(404, "BILLING_ENTRY_NOT_FOUND", "Entry not found.");
  return found;
}

// --- Writing ------------------------------------------------------------------------------

const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

/** What tells two invoices of one supplier apart: the supplier and the number. */
export function invoiceKeyOf(
  entry: Pick<EntryRecord, "type" | "partyName" | "number">,
): string | null {
  return entry.type === "expense" && entry.number
    ? `${fold(entry.partyName)}|${fold(entry.number)}`
    : null;
}

/** The live entry that has this invoice already, if there is one. */
export function duplicateOf(
  db: Db,
  key: string | null,
  exceptId?: string,
): EntryRecord | undefined {
  if (!key) return undefined;
  return db.billing.entries.find(
    (entry) =>
      entry.id !== exceptId && !entry.voidedAt && invoiceKeyOf(entry) === key,
  );
}

type EntryFields = Omit<
  EntryRecord,
  | "id"
  | "payments"
  | "paidAmount"
  | "eInvoice"
  | "voidedAt"
  | "voidReason"
  | "createdAt"
  | "updatedAt"
>;

/** The fields of an entry from the form, every rule checked in the API's order. */
export function entryFieldsOf(
  db: Db,
  input: BillingEntryInput,
  exceptId?: string,
): EntryFields {
  const settings = db.billing.settings;
  const category = settings.categories.find(
    (entry) => entry.key === input.category,
  );
  if (!category || category.type !== input.type || !category.active) {
    throw invalid(
      "category",
      "Choose an active category of the type of the entry.",
    );
  }
  const contact = input.contactId
    ? db.billing.contacts.find((entry) => entry.id === input.contactId)
    : undefined;
  if (input.contactId && !contact) {
    throw fail(404, "BILLING_CONTACT_NOT_FOUND", "Contact not found.");
  }
  const partyName = input.partyName ?? contact?.name;
  if (!partyName) {
    throw invalid("partyName", "partyName is required without contactId");
  }
  const partyCountry =
    input.partyCountry ?? contact?.address.countryCode ?? "DE";
  const taxTreatment =
    input.taxTreatment ?? (input.type === "expense" ? "domestic" : "none");
  if (input.type === "income" && taxTreatment !== "none") {
    throw invalid("taxTreatment", "An income has no input VAT: use none.");
  }
  const otherEu = isEuCountry(partyCountry) && partyCountry !== "DE";
  if (taxTreatment === "eu_acquisition" && !otherEu) {
    throw invalid(
      "partyCountry",
      "eu_acquisition needs a supplier in another EU country",
    );
  }
  if (taxTreatment === "import" && isEuCountry(partyCountry)) {
    throw invalid("partyCountry", "import needs a supplier outside the EU");
  }
  if (taxTreatment === "reverse_charge" && partyCountry === "DE") {
    throw invalid(
      "partyCountry",
      "reverse_charge needs a supplier outside Germany",
    );
  }
  if (input.importVat !== undefined && taxTreatment !== "import") {
    throw invalid("importVat", "importVat belongs to an import");
  }
  const signs = new Set(input.lines.map((line) => Math.sign(line.amount)));
  if (signs.size > 1) {
    throw invalid("lines", "The lines must all be positive or all negative.");
  }
  if (
    taxTreatment === "domestic" ||
    taxTreatment === "eu_acquisition" ||
    taxTreatment === "reverse_charge"
  ) {
    input.lines.forEach((line, index) => {
      if (!settings.vatRates.includes(line.vatRate)) {
        throw invalid(
          `lines.${index}.vatRate`,
          `vatRate must be one of ${settings.vatRates.join(", ")}`,
        );
      }
    });
  }
  const lines = entryLinesOf(
    input.lines,
    taxTreatment,
    input.amountsIncludeVat ?? true,
  );
  const partyVatId = input.partyVatId ?? contact?.vatId ?? null;
  const fields: EntryFields = {
    type: input.type,
    date: input.date,
    contactId: contact?.id ?? null,
    partyName,
    partyCountry,
    partyVatId: partyVatId ? compactVatId(partyVatId) : null,
    number: input.number ?? null,
    description: input.description,
    category: input.category,
    taxTreatment,
    amountsIncludeVat: input.amountsIncludeVat ?? true,
    lines,
    gross: sum(lines, (line) => line.gross),
    importVat: input.importVat ?? 0,
    goodsReceivedOn: input.goodsReceivedOn ?? null,
    invoiceReceivedOn: input.invoiceReceivedOn ?? null,
    validInvoice: input.validInvoice ?? true,
    supplierCashAccounting:
      input.supplierCashAccounting ?? contact?.cashAccounting ?? false,
    vatDate: null,
    notes: input.notes ?? null,
  };
  fields.vatDate = inputVatTiming(fields, settings).vatDate;
  if (duplicateOf(db, invoiceKeyOf(fields), exceptId)) {
    throw fail(
      409,
      "BILLING_ENTRY_INVALID",
      "An invoice with this number of this supplier is entered already.",
      { field: "number", duplicate: true },
    );
  }
  return fields;
}

/** Refuses files that are unknown or belong to another record. */
export function assertAttachable(db: Db, ids: string[], ownerId: string): void {
  if (ids.length === 0) return;
  const found = db.billing.files.filter((file) => ids.includes(file.id));
  const foreign = found.filter(
    (file) => file.ownerId !== null && file.ownerId !== ownerId,
  );
  if (found.length !== new Set(ids).size || foreign.length > 0) {
    throw fail(
      400,
      "BILLING_FILE_NOT_FOUND",
      "A file is unknown or belongs to another record.",
      { field: "fileIds" },
    );
  }
}

function attach(db: Db, ids: string[], entryId: string): void {
  for (const file of db.billing.files) {
    if (ids.includes(file.id)) {
      file.ownerType = "entry";
      file.ownerId = entryId;
    }
  }
}

/** What is paid may not go beyond the amount, nor to the other side of zero. */
function assertWithin(
  gross: number,
  paidAmount: number,
  field: "amount" | "lines",
): void {
  const beyond =
    gross >= 0
      ? paidAmount < 0 || paidAmount > gross
      : paidAmount > 0 || paidAmount < gross;
  if (beyond) {
    throw fail(
      400,
      "BILLING_PAYMENT_INVALID",
      "More would be paid than the entry comes to.",
      { field, gross, paidAmount },
    );
  }
}

function assertPaymentDay(db: Db, date: string, now: number): void {
  if (date > todayOf(now)) {
    throw fail(
      400,
      "BILLING_PAYMENT_INVALID",
      "A payment cannot lie in the future.",
      { field: "date" },
    );
  }
  assertOpen(db, date, "date");
}

/** A void entry stays as it is. */
function assertLive(entry: EntryRecord): void {
  if (entry.voidedAt) {
    throw fail(
      409,
      "BILLING_ENTRY_INVALID",
      "This entry is void and cannot be changed.",
    );
  }
}

/** An entry that counts in a filed VAT return stays as it is. */
function assertUnlocked(db: Db, entry: EntryRecord): void {
  const locked = lockedUntil(db);
  if (!locked) return;
  const days = [
    entry.vatDate,
    ...livePayments(entry).map((payment) => payment.date),
  ];
  if (days.some((day) => day !== null && day <= locked)) {
    throw fail(
      409,
      "BILLING_PERIOD_LOCKED",
      `The VAT return up to ${locked} is filed: this entry counts in it and cannot be changed.`,
      { lockedUntil: locked },
    );
  }
}

export function createEntry(
  scope: Scope,
  input: BillingEntryInput,
): EntryRecord {
  const { db, now } = scope;
  const fields = entryFieldsOf(db, input);
  if (fields.vatDate) assertOpen(db, fields.vatDate, "date");
  if (input.paid) assertPaymentDay(db, input.paid.date, now);
  const id = newId(now);
  const fileIds = input.fileIds ?? [];
  assertAttachable(db, fileIds, id);
  const entry: EntryRecord = {
    id,
    ...fields,
    payments: [],
    paidAmount: 0,
    eInvoice: null,
    voidedAt: null,
    voidReason: null,
    createdAt: iso(now),
    updatedAt: iso(now),
  };
  if (input.paid) {
    entry.payments.push({
      id: newId(now),
      amount: entry.gross,
      date: input.paid.date,
      method: input.paid.method,
      reference: input.paid.reference ?? null,
      voidedAt: null,
      voidReason: null,
    });
    entry.paidAmount = entry.gross;
  }
  // An entry read from an electronic invoice keeps what the file said.
  const eInvoice = db.billing.files.find(
    (file) => fileIds.includes(file.id) && file.purpose === "e_invoice",
  );
  if (eInvoice) entry.eInvoice = { fileId: eInvoice.id, name: eInvoice.name };
  db.billing.entries.push(entry);
  attach(db, fileIds, id);
  audit(scope, "entry.create", {
    type: "entry",
    id,
    label: `${entry.partyName}${entry.number ? ` ${entry.number}` : ""}`,
    details: { type: entry.type, gross: entry.gross, category: entry.category },
  });
  return entry;
}

export function updateEntry(
  scope: Scope,
  entry: EntryRecord,
  input: BillingEntryInput,
): void {
  const { db, now } = scope;
  assertLive(entry);
  assertUnlocked(db, entry);
  if (input.type !== entry.type) {
    throw invalid("type", "The type of an entry cannot be changed.");
  }
  const fields = entryFieldsOf(db, input, entry.id);
  if (fields.vatDate) assertOpen(db, fields.vatDate, "date");
  assertWithin(fields.gross, entry.paidAmount, "lines");
  const fileIds = input.fileIds ?? [];
  assertAttachable(db, fileIds, entry.id);
  const before = {
    gross: entry.gross,
    date: entry.date,
    category: entry.category,
  };
  Object.assign(entry, fields, { updatedAt: iso(now) });
  attach(db, fileIds, entry.id);
  audit(scope, "entry.update", {
    type: "entry",
    id: entry.id,
    label: `${entry.partyName}${entry.number ? ` ${entry.number}` : ""}`,
    details: {
      before,
      after: { gross: entry.gross, date: entry.date, category: entry.category },
    },
  });
}

export function voidEntry(
  scope: Scope,
  entry: EntryRecord,
  reason: string,
): void {
  assertLive(entry);
  assertUnlocked(scope.db, entry);
  entry.voidedAt = iso(scope.now);
  entry.voidReason = reason;
  entry.updatedAt = iso(scope.now);
  audit(scope, "entry.void", {
    type: "entry",
    id: entry.id,
    label: `${entry.partyName}${entry.number ? ` ${entry.number}` : ""}`,
    details: { reason, gross: entry.gross },
  });
}

export function addEntryPayment(
  scope: Scope,
  entry: EntryRecord,
  input: {
    amount: number;
    date: string;
    method: BillingPaymentMethod;
    reference?: string;
  },
): void {
  assertLive(entry);
  assertPaymentDay(scope.db, input.date, scope.now);
  assertWithin(entry.gross, entry.paidAmount + input.amount, "amount");
  entry.payments.push({
    id: newId(scope.now),
    amount: input.amount,
    date: input.date,
    method: input.method,
    reference: input.reference ?? null,
    voidedAt: null,
    voidReason: null,
  });
  entry.paidAmount += input.amount;
  entry.updatedAt = iso(scope.now);
  audit(scope, "entry.payment", {
    type: "entry",
    id: entry.id,
    label: `${entry.partyName}${entry.number ? ` ${entry.number}` : ""}`,
    details: { amount: input.amount, date: input.date, method: input.method },
  });
}

export function voidEntryPayment(
  scope: Scope,
  entry: EntryRecord,
  paymentId: string,
  reason: string,
): void {
  assertLive(entry);
  const payment = entry.payments.find((item) => item.id === paymentId);
  if (!payment || payment.voidedAt) {
    throw fail(404, "BILLING_PAYMENT_NOT_FOUND", "Payment not found.");
  }
  assertOpen(scope.db, payment.date, "date");
  assertWithin(entry.gross, entry.paidAmount - payment.amount, "amount");
  payment.voidedAt = iso(scope.now);
  payment.voidReason = reason;
  entry.paidAmount -= payment.amount;
  entry.updatedAt = iso(scope.now);
  audit(scope, "entry.payment_void", {
    type: "entry",
    id: entry.id,
    label: `${entry.partyName}${entry.number ? ` ${entry.number}` : ""}`,
    details: { amount: payment.amount, reason },
  });
}
