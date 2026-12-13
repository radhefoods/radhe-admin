// Section 38: Tax & Accounting, the money that moved
// (docs/reference/backend/tax-accounting.md, sections 6, 7, 12 and 13):
// the sales invoices of the shop, the accounts and the movements of money
// with what they pay, marketing campaigns and the inventories. A stand-in:
// allocating, matching and the errors follow the API, the figures are
// demo data.

import { z } from "zod";
import type {
  AccountingAccount,
  AccountingAccountView,
  AccountingAllocationObligation,
  AccountingAutoMatchResult,
  AccountingCampaign,
  AccountingCampaignList,
  AccountingCampaignStatus,
  AccountingComparison,
  AccountingCountAmount,
  AccountingDocumentDetail,
  AccountingDocumentPayment,
  AccountingImportResult,
  AccountingInventory,
  AccountingInventoryItem,
  AccountingInventorySnapshot,
  AccountingInventorySnapshotDetail,
  AccountingMarketingOverview,
  AccountingMarketingPerformance,
  AccountingOptionList,
  AccountingSalesDocument,
  AccountingSalesInvoice,
  AccountingSalesInvoiceList,
  AccountingSalesSummary,
  AccountingStripeCollected,
  AccountingSuggestion,
  AccountingSuggestionReason,
  AccountingSync,
  AccountingSyncResult,
  AccountingTransaction,
  AccountingTransactionDetail,
  AccountingTransactionEntryType,
  AccountingTransactionSummary,
  AccountingTransactionType,
  AccountingTransferResult,
  CursorResult,
  ListResult,
  StockMovementReason,
} from "../../src/lib/api/types/index.ts";
import {
  ACCOUNTING_ACCOUNT_TYPES,
  ACCOUNTING_ALLOCATIONS_MAX,
  ACCOUNTING_CAMPAIGN_STATUSES,
  ACCOUNTING_MONEY_MAX_CENTS,
  ACCOUNTING_SALES_ARCHIVE_MAX,
  ACCOUNTING_SALES_CHANNELS,
  ACCOUNTING_STATEMENT_MAX_BYTES,
  ACCOUNTING_TRANSACTION_TYPES,
} from "../../src/lib/api/types/accounting-money.ts";
import type { Db } from "../db.ts";
import {
  HttpError,
  OBJECT_ID,
  boolParam,
  enumParam,
  fail,
  idParam,
  json,
  newId,
  noContent,
  sortedCursorPage,
  validationFailed,
  wordsMatch,
  zId,
} from "../http.ts";
import { orderProfitOf } from "../modules/finance.ts";
import { textPdf, type PdfLine } from "../pdf.ts";
import type { Ctx, Router } from "../router.ts";
import { addDays, berlinDay, berlinMoment, iso } from "../time.ts";
import {
  OWNER_ROLE_KEY,
  RANGE_PARAMS,
  SPAN_PARAMS,
  assertOpen,
  cursorRows,
  guard,
  onlyParams,
  rangeOf,
  record,
  roleKeyOf,
  spanOf,
  within,
  type Days,
} from "./core.ts";
import { documentRow } from "./documents.ts";
import { entriesOf } from "./figures.ts";
import { settingsOn } from "./setup.ts";

// --- What is kept ---------------------------------------------------------------

/** A movement as stored: the detail shape, plus what the API never answers. */
export interface StoredTransaction extends AccountingTransactionDetail {
  /** The statement import it came with. */
  importId: string | null;
  /** What tells one imported line from another: a second import leaves it out. */
  importKey: string | null;
  createdAt: string;
}

/** A campaign as stored: its figures are worked out on reading. */
export interface StoredCampaign {
  id: string;
  name: string;
  channelId: string;
  objective: string | null;
  startDate: string;
  endDate: string | null;
  status: AccountingCampaignStatus;
  budget: number | null;
  discountCodes: string[];
  orderNumbers: string[];
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MoneyState {
  /** The invoices and credit notes of the shop, newest first. */
  sales: AccountingSalesInvoice[];
  sync: AccountingSync;
  /** In the order they were created. */
  accounts: AccountingAccountView[];
  /** Newest day first. */
  transactions: StoredTransaction[];
  campaigns: StoredCampaign[];
  /** Newest first. */
  snapshots: AccountingInventorySnapshotDetail[];
}

// --- Small things -----------------------------------------------------------------

const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX = ACCOUNTING_MONEY_MAX_CENTS;
const DAY_MS = 86_400_000;

/** Types that settle nothing and so are never "still to assign". */
const NEUTRAL: readonly AccountingTransactionType[] = [
  "transfer",
  "owner_contribution",
  "owner_withdrawal",
  "shop_refund",
  "other",
];
/** What a movement entered by hand can be: a transfer has its own route. */
const ENTRY_TYPES = [
  "unassigned",
  "payment",
  "owner_contribution",
  "owner_withdrawal",
  "tax",
  "shop_refund",
  "other",
] as const satisfies readonly AccountingTransactionEntryType[];
const STOCK_REASONS: readonly StockMovementReason[] = [
  "restock",
  "adjustment",
  "import",
  "order",
  "cancel",
  "return",
  "release",
];

const zDay = z.string().regex(DAY_PATTERN, "must be a day, YYYY-MM-DD");
const zMoney = z.number().int().min(-MAX).max(MAX);
const zAmount = zMoney.refine((value) => value !== 0, {
  message: "amount should not be equal to 0",
});
const zText = (max: number) => z.string().max(max);
const zAllocations = z
  .array(
    z.strictObject({
      documentId: zId.optional(),
      obligationId: zId.optional(),
      amount: zAmount,
    }),
  )
  .max(ACCOUNTING_ALLOCATIONS_MAX);

const sum = <T>(rows: readonly T[], of: (row: T) => number): number =>
  rows.reduce((total, row) => total + of(row), 0);

const dayOf = (moment: string) => berlinDay(Date.parse(moment));

const documentsOf = (db: Db): AccountingDocumentDetail[] =>
  db.accounting.documents.documents;

const optionsOf = (db: Db, list: AccountingOptionList) =>
  db.accounting.setup.options.filter((option) => option.list === list);

function assertOption(
  db: Db,
  list: AccountingOptionList,
  id: string | null | undefined,
): void {
  if (id && !optionsOf(db, list).some((option) => option.id === id)) {
    throw fail(404, "ACCOUNTING_OPTION_NOT_FOUND", "Option not found.");
  }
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

function compare(value: number, previous: number): AccountingComparison {
  return {
    value,
    previous,
    change:
      previous === 0
        ? null
        : Math.round(((value - previous) / Math.abs(previous)) * 1000) / 10,
  };
}

function euro(cents: number): string {
  const absolute = Math.abs(cents).toString().padStart(3, "0");
  return `${cents < 0 ? "-" : ""}${absolute.slice(0, -2)},${absolute.slice(-2)} €`;
}

function fileResponse(
  bytes: Uint8Array,
  type: string,
  name: string,
  disposition: "inline" | "attachment" = "attachment",
): Response {
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${disposition}; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/** JSON as it is: an inventory answers the id of its admin and no name. */
function plain(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, start) => {
  let value = start;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A ZIP whose files are stored as they are, without compression. */
function zip(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const body: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const size = file.bytes.length;
    const crc = crc32(file.bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 0x21, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    body.push(new Uint8Array(local.buffer), name, file.bytes);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(14, 0x21, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, size, true);
    entry.setUint32(24, size, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    directory.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + size;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(
    12,
    sum(directory, (part) => part.length),
    true,
  );
  end.setUint32(16, offset, true);
  const parts = [...body, ...directory, new Uint8Array(end.buffer)];
  const archive = new Uint8Array(sum(parts, (part) => part.length));
  let at = 0;
  for (const part of parts) {
    archive.set(part, at);
    at += part.length;
  }
  return archive;
}

// --- Sales invoices ---------------------------------------------------------------

const AMOUNTS = ["net", "vat", "gross"] as const;
const INCOME_KINDS = [
  "product_sales",
  "delivery_revenue",
  "other_revenue",
] as const;

const CUSTOMERS = [
  "Anna Schmidt",
  "Priya Patel",
  "Lukas Weber",
  "Meera Iyer",
  "Jonas Becker",
  "Sunita Sharma",
  "Mehmet Yilmaz",
  "Katharina Vogel",
  "Rahul Mehta",
  "Sophie Krüger",
  "Masala Stube GmbH",
  "Daniel Hoffmann",
];

/**
 * The invoices and credit notes of the shop, newest first: one row for each
 * that the seeded entries of the books name, so that the list, the summary
 * and the books agree. Read at the first request, because the entries are
 * seeded after this part.
 */
function salesOf(db: Db): AccountingSalesInvoice[] {
  const money = db.accounting.money;
  if (money.sales.length > 0) return money.sales;
  const rows = new Map<string, AccountingSalesInvoice>();
  const invoiceOf = new Map<string, string>();
  for (const entry of db.accounting.figures.entries) {
    const { source, orderId, orderNumber } = entry;
    if (
      entry.channel !== "webshop" ||
      (source.type !== "invoice" && source.type !== "credit_note") ||
      !orderId ||
      !orderNumber
    ) {
      continue;
    }
    let row = rows.get(source.id);
    if (!row) {
      row = {
        id: source.id,
        number: source.number,
        type: source.type,
        channel: "webshop",
        issuedAt: entry.date,
        paidAt: null,
        orderId,
        orderNumber,
        invoiceNumber:
          source.type === "credit_note"
            ? (invoiceOf.get(orderNumber) ?? null)
            : null,
        customer:
          CUSTOMERS[Number(source.number.slice(-6)) % CUSTOMERS.length] ??
          "Anna Schmidt",
        totals: { net: 0, vat: 0, gross: 0 },
        vat: [],
        deliveryFee: 0,
        hasPdf: true,
      };
      rows.set(source.id, row);
      if (source.type === "invoice") invoiceOf.set(orderNumber, source.number);
    }
    if (entry.basis === "cash") {
      row.paidAt = entry.date;
      continue;
    }
    let group = row.vat.find((item) => item.vatRate === entry.vatRate);
    if (!group) {
      group = { vatRate: entry.vatRate, net: 0, vat: 0, gross: 0 };
      row.vat.push(group);
    }
    for (const key of AMOUNTS) {
      group[key] += entry[key];
      row.totals[key] += entry[key];
    }
    if (entry.kind === "delivery_revenue") row.deliveryFee += entry.gross;
  }
  money.sales = [...rows.values()].sort((a, b) =>
    a.issuedAt !== b.issuedAt
      ? a.issuedAt < b.issuedAt
        ? 1
        : -1
      : a.id < b.id
        ? 1
        : -1,
  );
  money.sync.lastInvoiceId = money.sales[0]?.id ?? null;
  return money.sales;
}

function salesPdf(db: Db, row: AccountingSalesInvoice): Uint8Array {
  const lines: PdfLine[] = [
    { text: db.settings.company.name, size: 18, bold: true },
    ...db.settings.company.addressLines.map((text) => ({ text })),
    {
      text: `${row.type === "credit_note" ? "Gutschrift" : "Rechnung"} ${row.number}`,
      size: 15,
      bold: true,
      gap: 26,
    },
    {
      text: `Datum: ${dayOf(row.issuedAt)}    Bestellung: ${row.orderNumber}`,
    },
    ...(row.invoiceNumber
      ? [{ text: `Zur Rechnung: ${row.invoiceNumber}` }]
      : []),
    ...(row.paidAt ? [{ text: `Bezahlt am: ${dayOf(row.paidAt)}` }] : []),
    { text: row.customer, bold: true, gap: 22 },
    ...row.vat.map((group, index) => ({
      text: `Netto ${euro(group.net)}   USt. ${group.vatRate / 100} %: ${euro(group.vat)}   Brutto ${euro(group.gross)}`,
      gap: index === 0 ? 22 : 0,
    })),
    ...(row.deliveryFee !== 0
      ? [{ text: `Darin Lieferung: ${euro(row.deliveryFee)}` }]
      : []),
    {
      text: `Gesamt: ${euro(row.totals.gross)}`,
      size: 13,
      bold: true,
      gap: 18,
    },
  ];
  return textPdf(lines);
}

function salesDocument(
  detail: AccountingDocumentDetail,
): AccountingSalesDocument {
  const row = documentRow(detail);
  const sign = row.kind === "credit_note" ? -1 : 1;
  return {
    id: row.id,
    number: row.invoiceNumber ?? row.reference,
    type: row.kind === "credit_note" ? "credit_note" : "invoice",
    channel: row.channel,
    issuedAt: row.invoiceDate,
    orderNumber: row.orderNumbers[0] ?? null,
    customer: row.party,
    totals: {
      net: sign * row.totals.net,
      vat: sign * row.totals.vat,
      gross: row.signedGross,
    },
    status: row.status,
    payment: row.payment,
    documentId: row.id,
    hasPdf: row.file?.mimeType === "application/pdf",
  };
}

/** What was invoiced: the income of the books by invoice date, sales outside the shop included. */
const invoiced = (db: Db) =>
  entriesOf(db).filter(
    (entry) =>
      entry.basis === "accrual" && entry.side === "income" && !entry.voided,
  );

function grouped<
  T extends Record<(typeof AMOUNTS)[number], number>,
  K extends string | number,
>(
  rows: readonly T[],
  key: (row: T) => K,
): { key: K; net: number; vat: number; gross: number }[] {
  const groups = new Map<K, { net: number; vat: number; gross: number }>();
  for (const row of rows) {
    const amounts = groups.get(key(row)) ?? { net: 0, vat: 0, gross: 0 };
    for (const name of AMOUNTS) amounts[name] += row[name];
    groups.set(key(row), amounts);
  }
  return [...groups].map(([name, amounts]) => ({ key: name, ...amounts }));
}

// --- Accounts ---------------------------------------------------------------------

function accountOf(
  money: MoneyState,
  id: string,
  active = false,
): AccountingAccountView {
  const account = money.accounts.find((entry) => entry.id === id);
  if (!account) {
    throw fail(404, "ACCOUNTING_ACCOUNT_NOT_FOUND", "Account not found.");
  }
  if (active && !account.active) {
    throw fail(
      409,
      "ACCOUNTING_ACCOUNT_IN_USE",
      `The account "${account.name}" is switched off and takes no new movements.`,
    );
  }
  return account;
}

/**
 * What lies with Stripe that no movement shows: what the books hold as paid
 * in the shop, less the refunds and the payment fees of the orders.
 */
function collectedByStripe(
  db: Db,
  account: AccountingAccountView,
): AccountingStripeCollected {
  const since = account.openingDate;
  const cash = db.accounting.figures.entries.filter(
    (entry) =>
      entry.basis === "cash" &&
      !entry.voided &&
      (!since || dayOf(entry.date) >= since),
  );
  const shop = cash.filter(
    (entry) => entry.side === "income" && entry.channel === "webshop",
  );
  const payments = sum(shop, (entry) => Math.max(entry.gross, 0));
  const refunds = -sum(shop, (entry) => Math.min(entry.gross, 0));
  const fees = sum(
    cash.filter(
      (entry) =>
        entry.kind === "payment_fee_expense" && entry.source.type === "order",
    ),
    (entry) => entry.gross,
  );
  return { payments, refunds, fees, balance: payments - refunds - fees };
}

function accountRow(
  db: Db,
  money: MoneyState,
  account: AccountingAccountView,
): AccountingAccount {
  const moved = money.transactions.filter(
    (entry) => entry.account.id === account.id,
  );
  const collected =
    account.system && account.type === "stripe"
      ? collectedByStripe(db, account)
      : null;
  return {
    ...account,
    balance:
      account.openingBalance +
      sum(moved, (entry) => entry.amount) +
      (collected?.balance ?? 0),
    transactions: moved.length,
    unreconciled: moved.filter((entry) => !entry.reconciled).length,
    collected,
  };
}

// --- Movements: what they pay -------------------------------------------------------

interface MovementFields {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  type: AccountingTransactionType;
  createdAt: string;
  counterparty?: string | null;
  reference?: string | null;
  methodId?: string | null;
  refundNumber?: string | null;
  note?: string | null;
  transferId?: string | null;
  automatic?: boolean;
  importId?: string | null;
  importKey?: string | null;
}

type Allocation = z.output<typeof zAllocations>[number];

const allocationInvalid = (message: string, details?: unknown) =>
  fail(400, "ACCOUNTING_ALLOCATION_INVALID", message, details);

/** What an allocation uses up of a movement: money out for a bill, money in for a sale. */
const uses = (document: { direction: string }, amount: number) =>
  document.direction === "incoming" ? -amount : amount;

/**
 * What is to pay of a document, as Invoices & Documents keeps it: paid and
 * open together. Nothing while it is not approved or `not_applicable`.
 */
function payableOf(document: AccountingDocumentDetail): number {
  const { status, paidAmount, outstanding } = document.payment;
  return document.status !== "approved" || status === "not_applicable"
    ? 0
    : paidAmount + outstanding;
}

function obligationOf(
  db: Db,
  id: string,
): AccountingAllocationObligation | null {
  const found = db.accounting.closing.obligations.find((row) => row.id === id);
  return found
    ? {
        id: found.id,
        title: found.title,
        period: found.period,
        dueDate: found.dueDate,
        amount: found.amount,
      }
    : null;
}

/** The names and records a movement shows, as they read now. */
function refresh(
  db: Db,
  money: MoneyState,
  movement: StoredTransaction,
): StoredTransaction {
  movement.account.name =
    money.accounts.find((account) => account.id === movement.account.id)
      ?.name ?? null;
  const method = movement.method;
  if (method) {
    method.name =
      db.accounting.setup.options.find((option) => option.id === method.id)
        ?.name ?? null;
  }
  for (const allocation of movement.allocations) {
    const document = allocation.documentId
      ? documentsOf(db).find((entry) => entry.id === allocation.documentId)
      : undefined;
    allocation.document = document ? documentRow(document) : null;
    allocation.obligation = allocation.obligationId
      ? obligationOf(db, allocation.obligationId)
      : null;
  }
  return movement;
}

function listRow(movement: StoredTransaction): AccountingTransaction {
  return {
    id: movement.id,
    account: { ...movement.account },
    date: movement.date,
    amount: movement.amount,
    type: movement.type,
    counterparty: movement.counterparty,
    reference: movement.reference,
    method: movement.method ? { ...movement.method } : null,
    refundNumber: movement.refundNumber,
    transferId: movement.transferId,
    allocations: movement.allocations.map(
      ({ id, kind, documentId, obligationId, amount }) => ({
        id,
        kind,
        documentId,
        obligationId,
        amount,
      }),
    ),
    unassigned: movement.unassigned,
    reconciled: movement.reconciled,
    automatic: movement.automatic,
    imported: movement.imported,
    note: movement.note,
  };
}

function detailOf(movement: StoredTransaction): AccountingTransactionDetail {
  return {
    ...listRow(movement),
    allocations: movement.allocations.map((allocation) => ({ ...allocation })),
  };
}

function consumedOf(db: Db, movement: StoredTransaction): number {
  return sum(movement.allocations, (allocation) => {
    if (!allocation.documentId) return -allocation.amount;
    const document =
      documentsOf(db).find((entry) => entry.id === allocation.documentId) ??
      allocation.document;
    return uses(document ?? { direction: "incoming" }, allocation.amount);
  });
}

function settleState(movement: StoredTransaction, consumed: number): void {
  if (NEUTRAL.includes(movement.type)) {
    movement.unassigned = 0;
    movement.reconciled = true;
    return;
  }
  movement.unassigned = movement.amount - consumed;
  movement.reconciled =
    movement.unassigned === 0 && movement.type !== "unassigned";
}

function movement(
  db: Db,
  money: MoneyState,
  fields: MovementFields,
): StoredTransaction {
  const created: StoredTransaction = {
    id: fields.id,
    account: { id: fields.accountId, name: null },
    date: fields.date,
    amount: fields.amount,
    type: fields.type,
    counterparty: fields.counterparty ?? null,
    reference: fields.reference ?? null,
    method: fields.methodId ? { id: fields.methodId, name: null } : null,
    refundNumber: fields.refundNumber ?? null,
    transferId: fields.transferId ?? null,
    allocations: [],
    unassigned: 0,
    reconciled: false,
    automatic: fields.automatic ?? false,
    imported: Boolean(fields.importKey),
    note: fields.note ?? null,
    importId: fields.importId ?? null,
    importKey: fields.importKey ?? null,
    createdAt: fields.createdAt,
  };
  settleState(created, 0);
  return refresh(db, money, created);
}

function store(money: MoneyState, entry: StoredTransaction): StoredTransaction {
  if (!money.transactions.includes(entry)) money.transactions.push(entry);
  money.transactions.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : -1,
  );
  return entry;
}

/** Writes down on a document what the movements pay of it. */
function settleDocument(db: Db, money: MoneyState, documentId: string): void {
  const document = documentsOf(db).find((entry) => entry.id === documentId);
  if (!document) return;
  const payable = payableOf(document);
  let paid = 0;
  let last: string | null = null;
  for (const entry of money.transactions) {
    for (const allocation of entry.allocations) {
      if (allocation.documentId !== documentId) continue;
      paid += allocation.amount;
      if (last === null || entry.date > last) last = entry.date;
    }
  }
  const status: AccountingDocumentPayment["status"] =
    document.status !== "approved" || payable === 0
      ? "not_applicable"
      : paid === 0
        ? "unpaid"
        : Math.abs(paid) >= Math.abs(payable)
          ? "paid"
          : "partial";
  const payment: AccountingDocumentPayment = {
    status,
    paidAmount: paid,
    outstanding: status === "not_applicable" ? 0 : payable - paid,
    lastPaidAt: last ? iso(berlinMoment(last, 12)) : null,
  };
  document.payment = payment;
}

/**
 * Replaces what a movement pays, with the checks of the API: what was paid
 * before is open again, what is paid now is settled on its documents.
 */
function applyAllocations(
  db: Db,
  money: MoneyState,
  entry: StoredTransaction,
  wanted: Allocation[],
  at: number,
): void {
  const documents = new Map<string, AccountingDocumentDetail>();
  const seen = new Set<string>();
  for (const item of wanted) {
    if (Boolean(item.documentId) === Boolean(item.obligationId)) {
      throw allocationInvalid(
        "An allocation names a document or a tax obligation, one of the two.",
      );
    }
    const target = item.documentId ?? item.obligationId ?? "";
    if (seen.has(target)) {
      throw allocationInvalid("A document appears twice in the allocations.");
    }
    seen.add(target);
    if (item.documentId) {
      const document = documentsOf(db).find(
        (candidate) => candidate.id === item.documentId,
      );
      if (!document) {
        throw fail(404, "ACCOUNTING_DOCUMENT_NOT_FOUND", "Document not found.");
      }
      if (document.status !== "approved") {
        throw allocationInvalid(
          `${document.reference} is not approved. Only an approved document can be paid.`,
        );
      }
      documents.set(item.documentId, document);
    } else if (!obligationOf(db, target)) {
      throw fail(
        404,
        "ACCOUNTING_OBLIGATION_NOT_FOUND",
        "Tax obligation not found.",
      );
    }
  }
  if (wanted.length > 0 && NEUTRAL.includes(entry.type)) {
    throw allocationInvalid(
      `A movement of the type "${entry.type}" pays no document.`,
    );
  }
  const consumed = sum(wanted, (item) => {
    const document = item.documentId
      ? documents.get(item.documentId)
      : undefined;
    return document ? uses(document, item.amount) : -item.amount;
  });
  if (
    consumed !== 0 &&
    (Math.sign(consumed) !== Math.sign(entry.amount) ||
      Math.abs(consumed) > Math.abs(entry.amount))
  ) {
    throw allocationInvalid(
      "The allocations come to more than the movement, or go the other way: a payment out pays bills, a payment in pays sales and credit notes.",
      { movement: entry.amount, allocated: consumed },
    );
  }
  for (const item of wanted) {
    const document = item.documentId
      ? documents.get(item.documentId)
      : undefined;
    if (!document) continue;
    const payable = payableOf(document);
    const others = sum(
      money.transactions.filter((other) => other.id !== entry.id),
      (other) =>
        sum(
          other.allocations.filter(
            (allocation) => allocation.documentId === document.id,
          ),
          (allocation) => allocation.amount,
        ),
    );
    if (
      payable === 0 ||
      Math.sign(item.amount) !== Math.sign(payable) ||
      Math.abs(others + item.amount) > Math.abs(payable)
    ) {
      throw allocationInvalid(
        `${document.reference}: ${Math.abs(payable - others)} cents are open, ${Math.abs(item.amount)} were allocated.`,
        {
          document: document.reference,
          payable,
          paid: others,
          allocated: item.amount,
        },
      );
    }
  }
  const touched = new Set([
    ...entry.allocations.flatMap((allocation) =>
      allocation.documentId ? [allocation.documentId] : [],
    ),
    ...documents.keys(),
  ]);
  entry.allocations = wanted.map((item) => ({
    id: newId(at),
    kind: item.documentId ? "document" : "obligation",
    documentId: item.documentId ?? null,
    obligationId: item.obligationId ?? null,
    amount: item.amount,
    document: null,
    obligation: null,
  }));
  if (wanted.length > 0 && entry.type === "unassigned") {
    entry.type = wanted.some((item) => item.obligationId) ? "tax" : "payment";
  }
  settleState(entry, consumed);
  store(money, entry);
  for (const id of touched) settleDocument(db, money, id);
  refresh(db, money, entry);
}

/** The two movements of a transfer: out of one account, into the other. */
function transferPair(
  db: Db,
  money: MoneyState,
  input: {
    from: AccountingAccountView;
    to: AccountingAccountView;
    amount: number;
    date: string;
    reference?: string | null;
    note?: string | null;
    outId: string;
    inId: string;
    createdAt: string;
  },
): [StoredTransaction, StoredTransaction] {
  const shared = {
    date: input.date,
    type: "transfer" as const,
    reference: input.reference,
    note: input.note,
    createdAt: input.createdAt,
  };
  const out = store(
    money,
    movement(db, money, {
      ...shared,
      id: input.outId,
      accountId: input.from.id,
      amount: -input.amount,
      counterparty: input.to.name,
      transferId: input.inId,
    }),
  );
  const into = store(
    money,
    movement(db, money, {
      ...shared,
      id: input.inId,
      accountId: input.to.id,
      amount: input.amount,
      counterparty: input.from.name,
      transferId: input.outId,
    }),
  );
  return [out, into];
}

// --- Inventory: the stock of now --------------------------------------------------

function inventoryItems(db: Db): AccountingInventoryItem[] {
  return db.products
    .flatMap((product) =>
      product.variants
        .filter((variant) => variant.stock.quantity > 0)
        .map((variant) => ({
          productId: product.id,
          variantId: variant.id,
          sku: variant.sku,
          name: product.name.en,
          pack: variant.packSize.label,
          brand: product.brand ?? null,
          quantity: variant.stock.quantity,
          unitCost: variant.cost ?? null,
          value: Math.round(variant.stock.quantity * (variant.cost ?? 0)),
        })),
    )
    .sort((a, b) =>
      a.name !== b.name ? (a.name < b.name ? -1 : 1) : a.sku < b.sku ? -1 : 1,
    );
}

function inventoryTotals(items: AccountingInventoryItem[]) {
  return {
    skus: items.length,
    units: sum(items, (item) => item.quantity),
    value: sum(items, (item) => item.value),
    withoutCost: items.filter((item) => item.unitCost === null).length,
  };
}

// --- Demo data --------------------------------------------------------------------

export function seedMoney(db: Db, now: number): MoneyState {
  const today = berlinDay(now);
  const day = (ago: number) => addDays(today, -ago);
  const money: MoneyState = {
    // Filled from the books at the first request (`salesOf`).
    sales: [],
    sync: { lastSyncAt: iso(now - 20 * 60_000), lastInvoiceId: null },
    accounts: [],
    transactions: [],
    campaigns: [],
    snapshots: [],
  };
  let step = 0;
  const idOn = (date: string) => {
    step += 1;
    return newId(berlinMoment(date, 9) + step * 1000);
  };

  // Accounts: the two of the system first, as the API creates them.
  const opened = berlinMoment(day(365), 8);
  const account = (
    name: string,
    type: AccountingAccountView["type"],
    extra: Partial<AccountingAccountView> = {},
  ): AccountingAccountView => {
    const created: AccountingAccountView = {
      id: newId(opened + money.accounts.length * 1000),
      name,
      type,
      iban: null,
      openingBalance: 0,
      openingDate: null,
      accountCode: null,
      active: true,
      system: false,
      note: null,
      ...extra,
    };
    money.accounts.push(created);
    return created;
  };
  const stripe = account("Stripe", "stripe", { system: true });
  const owner = account("Owner (private)", "private", { system: true });
  const bank = account("Sparkasse Geschäftskonto", "bank", {
    iban: "DE44 5005 0201 0123 4567 89",
    openingBalance: 850_000,
    openingDate: day(365),
    accountCode: "1200",
  });
  const cash = account("Kasse", "cash", {
    openingBalance: 30_000,
    openingDate: day(365),
    accountCode: "1000",
  });
  const paypal = account("PayPal", "paypal", {
    accountCode: "1360",
    note: "Für Lieferanten, die keine Überweisung annehmen.",
  });

  const methods = optionsOf(db, "payment_method");
  const method = (pattern: RegExp) =>
    methods.find((option) => pattern.test(option.name))?.id ?? null;
  const byTransfer = method(/transfer|überweis/i);
  const byDebit = method(/debit|lastschrift/i) ?? byTransfer;
  const byCash = method(/cash|^bar/i);
  const byPaypal = method(/paypal/i);

  const add = (
    on: AccountingAccountView,
    date: string,
    amount: number,
    type: AccountingTransactionType,
    fields: Partial<MovementFields> = {},
  ) =>
    store(
      money,
      movement(db, money, {
        ...fields,
        id: idOn(date),
        accountId: on.id,
        date,
        amount,
        type,
        createdAt: iso(berlinMoment(date, 9)),
      }),
    );
  /** A seeded payment that the documents refuse stays a movement to assign. */
  const pay = (entry: StoredTransaction, allocations: Allocation[]) => {
    try {
      applyAllocations(
        db,
        money,
        entry,
        allocations,
        Date.parse(entry.createdAt),
      );
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
    }
  };

  // Payments of the approved documents. Where the documents were seeded as
  // paid or partly paid, that is what gets paid; else three of five in full,
  // one in part, one stays open.
  const dateOf = (document: AccountingDocumentDetail) =>
    document.invoiceDate ?? dayOf(document.uploadedAt);
  const numberOf = (document: AccountingDocumentDetail) =>
    document.invoiceNumber
      ? `RE ${document.invoiceNumber}`
      : document.reference;
  const paidOn = (document: AccountingDocumentDetail) => {
    const date = document.payment.lastPaidAt
      ? dayOf(document.payment.lastPaidAt)
      : addDays(dateOf(document), 9);
    return date > today ? today : date;
  };
  const toPay = documentsOf(db)
    .filter((document) => payableOf(document) !== 0)
    .sort((a, b) => (dateOf(a) < dateOf(b) ? -1 : 1));
  const planned = toPay.some(
    (document) => document.payment.status !== "unpaid",
  );
  const pattern = ["paid", "paid", "paid", "partial", "unpaid"] as const;
  const plan = toPay.map((document, index) => {
    const total = payableOf(document);
    const { status, paidAmount } = document.payment;
    const part =
      Math.sign(paidAmount) === Math.sign(total) &&
      Math.abs(paidAmount) < Math.abs(total)
        ? paidAmount
        : Math.trunc(total * 0.6);
    const kind = planned ? status : pattern[index % pattern.length];
    return {
      document,
      total,
      amount: kind === "paid" ? total : kind === "partial" ? part : 0,
    };
  });
  const done = new Set<string>();
  const [first, second, third] = plan.filter(
    (entry) =>
      entry.amount === entry.total &&
      entry.total > 0 &&
      entry.document.direction === "incoming" &&
      !entry.document.paidPrivately,
  );
  if (first && second) {
    const dates = [paidOn(first.document), paidOn(second.document)].sort();
    pay(
      add(bank, dates[1] ?? today, -(first.total + second.total), "payment", {
        counterparty: first.document.party,
        reference: `Sammelüberweisung ${numberOf(first.document)}, ${numberOf(second.document)}`,
        methodId: byTransfer,
      }),
      [first, second].map((entry) => ({
        documentId: entry.document.id,
        amount: entry.total,
      })),
    );
    done.add(first.document.id).add(second.document.id);
  }
  if (third) {
    pay(
      add(bank, paidOn(third.document), -(third.total + 2500), "payment", {
        counterparty: third.document.party,
        reference: `${numberOf(third.document)} und Anzahlung`,
        methodId: byTransfer,
        note: "25,00 € sind noch keinem Beleg zugeordnet.",
      }),
      [{ documentId: third.document.id, amount: third.total }],
    );
    done.add(third.document.id);
  }
  plan.forEach((entry, index) => {
    const { document } = entry;
    if (entry.amount === 0 || done.has(document.id)) return;
    const moved = uses(document, entry.amount);
    const privately = document.paidPrivately && entry.amount === entry.total;
    const on = privately
      ? owner
      : document.kind === "receipt" && Math.abs(moved) < 10_000
        ? cash
        : index % 4 === 3
          ? paypal
          : bank;
    pay(
      add(
        on,
        privately ? dateOf(document) : paidOn(document),
        moved,
        "payment",
        {
          counterparty: document.party,
          reference: privately
            ? `${document.reference} paid privately`
            : numberOf(document),
          methodId: privately
            ? null
            : on === cash
              ? byCash
              : on === paypal
                ? byPaypal
                : document.recurring
                  ? byDebit
                  : byTransfer,
          automatic: privately,
        },
      ),
      [{ documentId: document.id, amount: entry.amount }],
    );
  });

  // A statement that was imported: two lines whose bill is beyond doubt (for
  // "auto-match"), one that only names the supplier, the rest to assign by hand.
  const importId = "5d1c0a9e7b3f4a26";
  const line = (
    ago: number,
    amount: number,
    counterparty: string | null,
    reference: string,
  ) =>
    add(bank, day(ago), amount, "unassigned", {
      counterparty,
      reference,
      importId,
      importKey: [
        bank.id,
        day(ago),
        amount,
        counterparty ?? "",
        reference,
        0,
      ].join("|"),
    });
  const open = plan.filter(
    (entry) =>
      entry.amount === 0 &&
      entry.total > 0 &&
      entry.document.direction === "incoming",
  );
  open
    .slice(0, 2)
    .forEach((entry, index) =>
      line(
        3 + index * 2,
        -entry.total,
        entry.document.party,
        `Rechnung ${entry.document.invoiceNumber ?? entry.document.reference}`,
      ),
    );
  const partly = open[2];
  if (partly && partly.total > 3000) {
    line(4, -(partly.total - 1500), partly.document.party, "Abschlagszahlung");
  }
  line(
    2,
    -3995,
    "Telekom Deutschland GmbH",
    "Festnetz und Internet Kundenkonto 4471902",
  );
  line(4, -18_240, "Stadtwerke Frankfurt", "Abschlag Strom Lager");
  line(6, -2789, "Amazon Payments Europe", "Bürobedarf 302-7719455");
  line(7, 12_000, "Messe Frankfurt GmbH", "Rückzahlung Kaution Messestand");
  line(8, -8950, "Allianz Versicherungs-AG", "Betriebshaftpflicht Beitrag");
  line(9, -6470, "DHL Paket GmbH", "Sendungen Geschäftskunde 5062781");

  // Entered by hand and not assigned yet.
  add(cash, day(1), -1250, "unassigned", {
    counterparty: "Parkhaus Großmarkt",
    reference: "Parkgebühr",
    methodId: byCash,
  });
  add(bank, day(20), 4500, "unassigned", {
    reference: "Zahlungseingang ohne Verwendungszweck",
  });
  add(paypal, day(12), -1999, "unassigned", {
    counterparty: "Canva Pty Ltd",
    reference: "Canva Pro Abo",
    methodId: byPaypal,
  });
  add(bank, day(75), -5900, "unassigned", {
    counterparty: "ADAC e.V.",
    reference: "Mitgliedsbeitrag",
  });

  // Stripe pays out to the bank: transfers, never revenue. The amounts stay
  // below what the seeded books collect in the shop over the same months.
  const transfer = (
    from: AccountingAccountView,
    to: AccountingAccountView,
    ago: number,
    amount: number,
    reference: string,
  ) =>
    transferPair(db, money, {
      from,
      to,
      amount,
      date: day(ago),
      reference,
      outId: idOn(day(ago)),
      inId: idOn(day(ago)),
      createdAt: iso(berlinMoment(day(ago), 9)),
    });
  for (const [ago, amount] of [
    [270, 93_240],
    [180, 98_815],
    [100, 104_370],
    [60, 252_460],
    [30, 258_905],
    [4, 232_530],
  ] as const) {
    transfer(stripe, bank, ago, amount, "Stripe Auszahlung");
  }
  transfer(bank, cash, 25, 20_000, "Wechselgeld für die Kasse");

  // Private money, taxes, a refund of the shop paid by bank, bank charges.
  add(bank, day(300), 500_000, "owner_contribution", {
    counterparty: "Inhaber",
    reference: "Privateinlage Startkapital",
    methodId: byTransfer,
  });
  add(bank, day(38), 100_000, "owner_contribution", {
    counterparty: "Inhaber",
    reference: "Privateinlage",
    methodId: byTransfer,
  });
  for (const ago of [85, 55, 25]) {
    add(bank, day(ago), -120_000, "owner_withdrawal", {
      counterparty: "Inhaber",
      reference: "Privatentnahme",
      methodId: byTransfer,
    });
  }
  for (const [ago, amount] of [
    [52, -61_240],
    [21, -48_810],
  ] as const) {
    add(bank, day(ago), amount, "tax", {
      counterparty: "Finanzamt Frankfurt am Main",
      reference: `Umsatzsteuer-Vorauszahlung ${day(ago + 30).slice(0, 7)}`,
      methodId: byDebit,
    });
  }
  const refund =
    db.refunds.find(
      (entry) => entry.status === "completed" && entry.method === "manual",
    ) ?? db.refunds.find((entry) => entry.status === "completed");
  add(
    bank,
    refund?.completedAt ? dayOf(refund.completedAt) : day(33),
    -(refund?.amount ?? 1890),
    "shop_refund",
    {
      counterparty: "Kundenerstattung",
      reference: `Erstattung zur Bestellung ${refund?.orderNumber ?? "RF-0412"}`,
      refundNumber: refund?.refundNumber ?? "RF-0412-RF1",
      methodId: byTransfer,
    },
  );
  for (const ago of [61, 31, 1]) {
    add(bank, day(ago), -990, "other", {
      counterparty: "Sparkasse",
      reference: "Kontoführung",
    });
  }

  // Campaigns in every status. Those the documents already name take that id.
  const named: string[] = [];
  for (const document of [...documentsOf(db)].reverse()) {
    const ids = [
      document.campaignId,
      ...document.data.lines.map((entry) => entry.campaignId),
    ];
    for (const id of ids) if (id && !named.includes(id)) named.push(id);
  }
  const channels = optionsOf(db, "marketing_channel");
  const channel = (wanted: RegExp, index: number) =>
    (
      channels.find((option) => wanted.test(option.name)) ??
      channels[index % Math.max(channels.length, 1)]
    )?.id ?? newId(opened - DAY_MS);
  const paidOrders = db.orders.filter(
    (order) => order.payment.paidAt && order.status !== "cancelled",
  );
  const campaign = (
    name: string,
    status: AccountingCampaignStatus,
    startAgo: number,
    endAgo: number | null,
    budget: number | null,
    channelId: string,
    extra: Partial<StoredCampaign> = {},
  ) => {
    const made = berlinMoment(day(Math.max(startAgo + 6, 5)), 11);
    money.campaigns.push({
      id: named[money.campaigns.length] ?? newId(made),
      name,
      channelId,
      objective: null,
      startDate: day(startAgo),
      endDate: endAgo === null ? null : day(endAgo),
      status,
      budget,
      discountCodes: [],
      orderNumbers: [],
      notes: null,
      createdAt: iso(made),
      updatedAt: iso(made),
      ...extra,
    });
  };
  campaign(
    "Google Ads Dauerkampagne",
    "active",
    150,
    null,
    300_000,
    channel(/google/i, 0),
    {
      objective:
        "Neukunden über die Suche nach indischen Lebensmitteln gewinnen",
      orderNumbers: paidOrders
        .filter((order) => !order.discount)
        .slice(0, 2)
        .map((order) => order.orderNumber),
    },
  );
  campaign(
    "Instagram Reels Herbst",
    "completed",
    90,
    30,
    80_000,
    channel(/instagram/i, 1),
    {
      objective: "Reichweite für die neuen Gewürzmischungen",
      notes: "Abgeschlossen, Auswertung liegt vor.",
    },
  );
  campaign(
    "Flyer Stadtteilfest",
    "paused",
    70,
    -15,
    40_000,
    channel(/flyer|print|offline/i, 2),
    {
      notes: "Pausiert, bis der Nachdruck geliefert ist.",
    },
  );
  campaign(
    "Neukunden-Gutschein",
    "active",
    30,
    null,
    null,
    channel(/facebook|meta/i, 3),
    {
      objective: "Erste Bestellung mit Gutscheincode",
      discountCodes: [
        ...new Set(
          paidOrders.flatMap((order) =>
            order.discount ? [order.discount.code.toUpperCase()] : [],
          ),
        ),
      ].slice(0, 2),
    },
  );
  campaign(
    "Newsletter Weihnachten",
    "planned",
    -10,
    -40,
    25_000,
    channel(/mail|newsletter/i, 4),
    {
      objective: "Geschenksets vor den Feiertagen",
    },
  );
  named
    .slice(money.campaigns.length)
    .forEach((_, index) =>
      campaign(
        `Aktion ${index + 1}`,
        "completed",
        200,
        170,
        null,
        channel(/^$/, index),
      ),
    );
  // The documents are seeded before the campaigns and name none: the
  // marketing bills get theirs here, so that a campaign shows what it spent.
  for (const [party, index] of [
    [/google/i, 0],
    [/meta|facebook|instagram/i, 1],
    [/druck|flyer/i, 2],
  ] as const) {
    const id = money.campaigns[index]?.id;
    for (const document of documentsOf(db)) {
      if (
        id &&
        document.direction === "incoming" &&
        document.status === "approved" &&
        document.campaignId === null &&
        party.test(document.party ?? "")
      ) {
        document.campaignId = id;
      }
    }
  }

  // Two inventories: one long ago, one a good month back.
  const admin = db.admins.find(
    (entry) => roleKeyOf(db, entry) === OWNER_ROLE_KEY,
  );
  const snapshot = (
    ago: number,
    label: string,
    factor: number,
    note: string | null,
  ) => {
    const date = day(ago);
    const items = inventoryItems(db).map((item, index) => {
      const quantity = Math.max(
        1,
        Math.round(item.quantity * factor) + (index % 3),
      );
      return {
        ...item,
        quantity,
        value: Math.round(quantity * (item.unitCost ?? 0)),
      };
    });
    const { units, value, withoutCost } = inventoryTotals(items);
    const at = berlinMoment(date, 18);
    money.snapshots.unshift({
      id: newId(at),
      date,
      label,
      ownership: settingsOn(db, date).inventoryOwnership,
      units,
      value,
      withoutCost,
      note,
      createdBy: admin?.id ?? null,
      createdAt: iso(at),
      items,
    });
  };
  snapshot(
    200,
    "Inventur zum Halbjahr",
    0.8,
    "Gezählt im Lager des Lieferanten.",
  );
  snapshot(35, "Inventur Monatsende", 1.1, null);

  return money;
}

// --- Routes -----------------------------------------------------------------------

const BASE = "/v1/admin/accounting";

export function registerAccountingMoney(router: Router): void {
  registerSales(router);
  registerAccounts(router);
  registerTransactions(router);
  registerMarketing(router);
  registerInventory(router);
}

function registerSales(router: Router): void {
  const invoices = `${BASE}/sales-invoices`;
  const types = ["invoice", "credit_note"] as const;

  router.get(invoices, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const query = ctx.query;
    onlyParams(query, [
      "limit",
      "cursor",
      "channel",
      "type",
      "from",
      "to",
      "search",
    ]);
    const channel = enumParam(query, "channel", ACCOUNTING_SALES_CHANNELS);
    const type = enumParam(query, "type", types);
    const from = dayParam(query, "from");
    const to = dayParam(query, "to");
    const search = textParam(query, "search", 40);
    const inDays = (day: string | null) =>
      (!from || (day !== null && day >= from)) &&
      (!to || (day !== null && day <= to));
    if (channel && channel !== "webshop") {
      const page = cursorRows(
        documentsOf(ctx.db).filter(
          (document) =>
            document.direction === "outgoing" &&
            document.channel === channel &&
            (!type || document.kind === type) &&
            inDays(document.invoiceDate) &&
            wordsMatch(search, [
              document.reference,
              document.party,
              document.invoiceNumber,
              document.file?.name,
              ...document.orderNumbers,
            ]),
        ),
        query,
      );
      const body: AccountingSalesInvoiceList = {
        channel,
        items: page.items.map(salesDocument),
        nextCursor: page.nextCursor,
      };
      return json(body);
    }
    const prefix = search?.toLowerCase();
    const page = cursorRows(
      salesOf(ctx.db).filter(
        (row) =>
          (!type || row.type === type) &&
          inDays(dayOf(row.issuedAt)) &&
          (!prefix ||
            row.number.toLowerCase().startsWith(prefix) ||
            row.orderNumber.toLowerCase().startsWith(prefix)),
      ),
      query,
    );
    const body: AccountingSalesInvoiceList = { channel: "webshop", ...page };
    return json(body);
  });

  router.get(`${invoices}/summary`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, RANGE_PARAMS);
    const range = rangeOf(ctx.query, ctx.now);
    const sold = invoiced(ctx.db);
    const current = sold.filter((entry) => within(range.current, entry.date));
    const previous = sold.filter((entry) => within(range.previous, entry.date));
    const issued = salesOf(ctx.db).filter((row) =>
      within(range.current, row.issuedAt),
    );
    const total = (key: (typeof AMOUNTS)[number]) =>
      compare(
        sum(current, (entry) => entry[key]),
        sum(previous, (entry) => entry[key]),
      );
    const body: AccountingSalesSummary = {
      ...range.view,
      net: total("net"),
      vat: total("vat"),
      gross: total("gross"),
      invoices: issued.filter((row) => row.type === "invoice").length,
      creditNotes: issued.filter((row) => row.type === "credit_note").length,
      byChannel: grouped(current, (entry) => entry.channel ?? "none").map(
        ({ key, ...amounts }) => ({ channel: key, ...amounts }),
      ),
      byKind: grouped(
        current,
        (entry) => INCOME_KINDS.find((kind) => kind === entry.kind) ?? "none",
      ).map(({ key, ...amounts }) => ({ kind: key, ...amounts })),
      byVatRate: grouped(current, (entry) => entry.vatRate)
        .map(({ key, ...amounts }) => ({ vatRate: key, ...amounts }))
        .sort((a, b) => a.vatRate - b.vatRate),
    };
    return json(body);
  });

  router.get(`${invoices}/:number/pdf`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, ["download"]);
    const row = salesOf(ctx.db).find(
      (entry) => entry.number === ctx.params.number,
    );
    if (!row) throw fail(404, "INVOICE_NOT_FOUND", "Invoice not found.");
    return fileResponse(
      salesPdf(ctx.db, row),
      "application/pdf",
      `${row.number}.pdf`,
      ctx.query.get("download") === "true" ? "attachment" : "inline",
    );
  });

  router.post(`${invoices}/download`, {}, async (ctx) => {
    guard(ctx, "accounting.export");
    const input = await ctx.body(
      z.strictObject({
        numbers: z.array(zText(40)).max(200).optional(),
        from: zDay.optional(),
        to: zDay.optional(),
        type: z.enum(types).optional(),
      }),
    );
    const { numbers, from, to } = input;
    let rows = salesOf(ctx.db);
    if (numbers && numbers.length > 0) {
      rows = rows.filter((row) => numbers.includes(row.number));
    } else if (from && to) {
      rows = rows.filter((row) => within({ from, to, days: 0 }, row.issuedAt));
    } else {
      throw validationFailed([
        {
          field: "numbers",
          problems: ["numbers or from and to are required"],
        },
      ]);
    }
    if (input.type) rows = rows.filter((row) => row.type === input.type);
    if (rows.length > ACCOUNTING_SALES_ARCHIVE_MAX) {
      throw fail(
        400,
        "ACCOUNTING_RANGE_INVALID",
        `More than ${ACCOUNTING_SALES_ARCHIVE_MAX} invoices: choose a shorter range.`,
        { limit: ACCOUNTING_SALES_ARCHIVE_MAX },
      );
    }
    return fileResponse(
      zip(
        [...rows].reverse().map((row) => ({
          name: `${row.number}.pdf`,
          bytes: salesPdf(ctx.db, row),
        })),
      ),
      "application/zip",
      "sales-invoices.zip",
    );
  });

  router.get(`${BASE}/sync`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    salesOf(ctx.db);
    const body: AccountingSync = { ...ctx.db.accounting.money.sync };
    return json(body);
  });

  router.post(`${BASE}/sync`, {}, async (ctx) => {
    guard(ctx, "accounting.records");
    const input = await ctx.body(
      z.strictObject({ full: z.boolean().optional() }),
    );
    const { db } = ctx;
    salesOf(db);
    db.accounting.money.sync.lastSyncAt = iso(ctx.now);
    // The books of the mock are complete: a run finds nothing new, a full
    // one reads everything again and adds no entry.
    const read = (type: "invoice" | "refund" | "order") =>
      input.full
        ? new Set(
            db.accounting.figures.entries
              .filter((entry) => entry.source.type === type)
              .map((entry) => entry.source.id),
          ).size
        : 0;
    const body: AccountingSyncResult = {
      invoices: read("invoice"),
      refunds: read("refund"),
      orders: read("order"),
      entries: 0,
    };
    return json(body);
  });
}

function registerAccounts(router: Router): void {
  const accounts = `${BASE}/accounts`;
  const code = z
    .string()
    .regex(/^[0-9]{3,10}$/, "accountCode is 3 to 10 digits");

  router.get(accounts, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const money = ctx.db.accounting.money;
    const body: ListResult<AccountingAccount> = {
      items: money.accounts.map((account) =>
        accountRow(ctx.db, money, account),
      ),
    };
    return json(body);
  });

  router.post(accounts, {}, async (ctx) => {
    guard(ctx, "accounting.payments");
    const input = await ctx.body(
      z.strictObject({
        name: z.string().min(2).max(80),
        type: z.enum(ACCOUNTING_ACCOUNT_TYPES),
        iban: zText(40).optional(),
        openingBalance: zMoney.optional(),
        openingDate: zDay.optional(),
        accountCode: code.optional(),
        note: zText(500).optional(),
      }),
    );
    const account: AccountingAccountView = {
      id: newId(ctx.now),
      name: input.name,
      type: input.type,
      iban: input.iban ?? null,
      openingBalance: input.openingBalance ?? 0,
      openingDate: input.openingDate ?? null,
      accountCode: input.accountCode ?? null,
      active: true,
      system: false,
      note: input.note ?? null,
    };
    ctx.db.accounting.money.accounts.push(account);
    record(ctx, {
      action: "account.create",
      entityType: "account",
      entityId: account.id,
      label: account.name,
      after: { ...account },
      permission: "accounting.payments",
    });
    return json(account, 201);
  });

  router.patch(`${accounts}/:id`, {}, async (ctx) => {
    guard(ctx, "accounting.payments");
    const changes = await ctx.body(
      z.strictObject({
        name: z.string().min(2).max(80).optional(),
        iban: zText(40).nullish(),
        openingBalance: zMoney.optional(),
        openingDate: zDay.nullish(),
        accountCode: code.nullish(),
        active: z.boolean().optional(),
        note: zText(500).nullish(),
      }),
    );
    const money = ctx.db.accounting.money;
    const account = accountOf(money, ctx.params.id ?? "");
    const before = { ...account };
    if (changes.name !== undefined) account.name = changes.name;
    if (changes.iban !== undefined) account.iban = changes.iban;
    if (changes.openingBalance !== undefined) {
      account.openingBalance = changes.openingBalance;
    }
    if (changes.openingDate !== undefined) {
      account.openingDate = changes.openingDate;
    }
    if (changes.accountCode !== undefined) {
      account.accountCode = changes.accountCode;
    }
    if (changes.active !== undefined) account.active = changes.active;
    if (changes.note !== undefined) account.note = changes.note;
    for (const entry of money.transactions) refresh(ctx.db, money, entry);
    record(ctx, {
      action: "account.update",
      entityType: "account",
      entityId: account.id,
      label: account.name,
      before,
      after: { ...account },
      permission: "accounting.payments",
    });
    const body: AccountingAccountView = { ...account };
    return json(body);
  });

  router.delete(`${accounts}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.payments");
    const money = ctx.db.accounting.money;
    const account = accountOf(money, ctx.params.id ?? "");
    if (account.system) {
      throw fail(
        409,
        "ACCOUNTING_ACCOUNT_IN_USE",
        "The system books on this account by itself. It cannot be deleted.",
      );
    }
    if (money.transactions.some((entry) => entry.account.id === account.id)) {
      throw fail(
        409,
        "ACCOUNTING_ACCOUNT_IN_USE",
        "The account has movements. Switch it off instead.",
      );
    }
    money.accounts.splice(money.accounts.indexOf(account), 1);
    record(ctx, {
      action: "account.delete",
      entityType: "account",
      entityId: account.id,
      label: account.name,
      before: { ...account },
      permission: "accounting.payments",
    });
    return noContent();
  });
}

// --- Movements: matching and statements ---------------------------------------------

const normal = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** A name without its legal form, for telling whether a movement names a supplier. */
const partyKey = (name: string) =>
  normal(
    name
      .toLowerCase()
      .replace(
        /\b(gmbh|mbh|ag|kg|ug|ohg|gbr|ltd|inc|co|e\.?\s?k\.?|e\.?\s?v\.?)\b/g,
        " ",
      )
      .replace(/&/g, " "),
  );

interface Candidate {
  document: AccountingDocumentDetail;
  score: number;
  reasons: AccountingSuggestionReason[];
  amount: number;
  /** The amount is what is open, and the number or the supplier stands in the movement. */
  certain: boolean;
}

/** The documents a movement could pay, best first. */
function candidatesFor(db: Db, entry: StoredTransaction): Candidate[] {
  const left = entry.unassigned || entry.amount;
  if (left === 0) return [];
  const text = normal(`${entry.reference ?? ""} ${entry.counterparty ?? ""}`);
  const party = entry.counterparty ? partyKey(entry.counterparty) : "";
  const candidates: Candidate[] = [];
  for (const document of documentsOf(db)) {
    const { status, outstanding } = document.payment;
    if (
      document.status !== "approved" ||
      (status !== "unpaid" && status !== "partial")
    ) {
      continue;
    }
    const open = uses(document, outstanding);
    if (open === 0 || Math.sign(open) !== Math.sign(left)) continue;
    const reasons: AccountingSuggestionReason[] = [];
    let score = 0;
    const exact = Math.abs(open) === Math.abs(left);
    if (exact) {
      score += 50;
      reasons.push("amount");
    }
    const number = normal(document.invoiceNumber ?? "");
    const numbered = number.length >= 3 && text.includes(number);
    if (numbered) {
      score += 40;
      reasons.push("invoice_number");
    }
    const reference = normal(document.data.paymentReference ?? "");
    if (reference.length >= 5 && text.includes(reference) && !numbered) {
      score += 30;
      reasons.push("payment_reference");
    }
    const key = document.party ? partyKey(document.party) : "";
    const named =
      key !== "" &&
      party !== "" &&
      (party.includes(key) || key.includes(party));
    if (named) {
      score += 30;
      reasons.push("party");
    }
    if (score < 30) continue;
    candidates.push({
      document,
      score,
      reasons,
      amount: exact
        ? outstanding
        : Math.sign(outstanding) *
          Math.min(Math.abs(outstanding), Math.abs(left)),
      certain: exact && (numbered || named),
    });
  }
  return candidates.sort((a, b) => b.score - a.score);
}

const labelOf = (entry: StoredTransaction) =>
  `${entry.date} ${(entry.amount / 100).toFixed(2)} ${entry.counterparty ?? ""}`.trim();

const summaryOf = (entry: StoredTransaction) => ({
  date: entry.date,
  amount: entry.amount,
  type: entry.type,
  counterparty: entry.counterparty,
  reference: entry.reference,
  refundNumber: entry.refundNumber,
  note: entry.note,
  allocations: entry.allocations.length,
});

/**
 * Assigns the movements whose document is beyond doubt, at most 500.
 * @returns how many were assigned
 */
function autoMatch(ctx: Ctx, importId?: string): number {
  const { db } = ctx;
  const money = db.accounting.money;
  const open = money.transactions
    .filter(
      (entry) =>
        !entry.reconciled &&
        (entry.type === "unassigned" || entry.type === "payment") &&
        entry.allocations.length === 0 &&
        (!importId || entry.importId === importId),
    )
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(0, 500);
  let matched = 0;
  for (const entry of open) {
    if (db.accounting.closedMonths.includes(entry.date.slice(0, 7))) continue;
    const sure = candidatesFor(db, entry).filter(
      (candidate) => candidate.certain,
    );
    const only = sure[0];
    if (sure.length !== 1 || !only) continue;
    const type = entry.type;
    try {
      if (entry.type === "unassigned") entry.type = "payment";
      applyAllocations(
        db,
        money,
        entry,
        [{ documentId: only.document.id, amount: only.amount }],
        ctx.now,
      );
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      entry.type = type;
      continue;
    }
    record(ctx, {
      action: "transaction.auto_match",
      entityType: "transaction",
      entityId: entry.id,
      label: labelOf(entry),
      after: { document: only.document.reference, reasons: only.reasons },
      permission: "accounting.reconcile",
    });
    matched += 1;
  }
  return matched;
}

interface StatementLine {
  date: string;
  amount: number;
  counterparty: string | null;
  reference: string | null;
}

class StatementError extends Error {}

function isCalendarDay(day: string): boolean {
  if (!DAY_PATTERN.test(day)) return false;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).getUTCDate() === d;
}

/** `-1.234,56`, `1,234.56`, `12,5`, `12.50 €` in cents. */
function csvCents(value: string | undefined): number | undefined {
  let text = (value ?? "").replace(/[€\s]|EUR/gi, "");
  if (text === "") return undefined;
  const negative = /^-|-$|^\(.*\)$/.test(text);
  text = text.replace(/[-+()]/g, "");
  text =
    text.lastIndexOf(",") > text.lastIndexOf(".")
      ? text.replace(/\./g, "").replace(",", ".")
      : text.replace(/,/g, "");
  const amount = Number(text);
  if (text === "" || !Number.isFinite(amount)) return undefined;
  return (negative ? -1 : 1) * Math.round(amount * 100);
}

/** `31.12.2026`, `31.12.26`, `31/12/2026` or `2026-12-31`. */
function csvDay(value: string | undefined): string | undefined {
  const text = (value ?? "").trim();
  const german = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(text);
  const day = german
    ? `${(german[3] ?? "").length === 2 ? `20${german[3]}` : german[3]}-${(german[2] ?? "").padStart(2, "0")}-${(german[1] ?? "").padStart(2, "0")}`
    : text.slice(0, 10);
  return isCalendarDay(day) ? day : undefined;
}

/** The cells of a row; a cell in quotes may contain the delimiter. */
function splitRow(row: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < row.length; index += 1) {
    const char = row.charAt(index);
    if (quoted) {
      if (char === '"' && row.charAt(index + 1) === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      cells.push(cell);
      cell = "";
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

const DATE_COLUMN =
  /^(buchungstag|buchungsdatum|buchung|datum|date|booking ?date|valuta|wertstellung|valutadatum)$/;
const AMOUNT_COLUMN =
  /^(betrag|betrag \(eur\)|betrag in eur|amount|umsatz|umsatz in eur|betrag \(€\))$/;
const DEBIT_COLUMN = /^(soll|soll \(eur\)|debit|belastung|ausgang)$/;
const CREDIT_COLUMN = /^(haben|haben \(eur\)|credit|gutschrift|eingang)$/;
const PARTY_COLUMN =
  /(beguenstigter|begünstigter|zahlungspflichtiger|zahlungsempfänger|zahlungsempfaenger|auftraggeber|empfänger|empfaenger|name|counterparty|payee|gegenkonto ?inhaber|partner)/;
const PURPOSE_COLUMN =
  /(verwendungszweck|buchungstext|purpose|reference|description|beschreibung|vorgang|text)/;

/** A CSV as German banks export it: the table starts at the row that names a date and an amount. */
function readCsv(text: string): StatementLine[] {
  const rows = text.split(/\r?\n/).filter((row) => row.trim() !== "");
  let delimiter = ";";
  let header: string[] = [];
  let first = -1;
  for (
    let index = 0;
    index < Math.min(rows.length, 40) && first < 0;
    index += 1
  ) {
    for (const candidate of [";", ",", "\t"]) {
      const cells = splitRow(rows[index] ?? "", candidate).map((cell) =>
        cell.trim().toLowerCase().replace(/\s+/g, " "),
      );
      if (
        cells.some((cell) => DATE_COLUMN.test(cell)) &&
        cells.some(
          (cell) => AMOUNT_COLUMN.test(cell) || CREDIT_COLUMN.test(cell),
        )
      ) {
        delimiter = candidate;
        header = cells;
        first = index;
        break;
      }
    }
  }
  if (first < 0) {
    throw new StatementError(
      "No table found in the CSV: it needs a column for the date (Buchungstag, Datum, Date) and one for the amount (Betrag, Amount), or Soll and Haben.",
    );
  }
  const column = (pattern: RegExp) =>
    header.findIndex((cell) => pattern.test(cell));
  const [dateAt, amountAt, debitAt, creditAt, partyAt, purposeAt] = [
    DATE_COLUMN,
    AMOUNT_COLUMN,
    DEBIT_COLUMN,
    CREDIT_COLUMN,
    PARTY_COLUMN,
    PURPOSE_COLUMN,
  ].map(column);
  const lines: StatementLine[] = [];
  for (const row of rows.slice(first + 1)) {
    const cells = splitRow(row, delimiter);
    const cell = (at: number | undefined) =>
      at === undefined || at < 0 ? undefined : cells[at];
    const date = csvDay(cell(dateAt));
    if (!date) continue;
    const amount =
      (amountAt ?? -1) >= 0
        ? csvCents(cell(amountAt))
        : (csvCents(cell(creditAt)) ?? 0) -
          Math.abs(csvCents(cell(debitAt)) ?? 0);
    if (amount === undefined || amount === 0) continue;
    lines.push({
      date,
      amount,
      counterparty: cell(partyAt)?.trim().slice(0, 200) || null,
      reference: cell(purposeAt)?.trim().slice(0, 500) || null,
    });
  }
  return lines;
}

/** A CAMT.053 or CAMT.052 file: one line per `Ntry`. */
function readCamt(xml: string): StatementLine[] {
  if (!/<(BkToCstmrStmt|BkToCstmrAcctRpt)[\s>]/.test(xml)) {
    throw new StatementError(
      "The XML is not a CAMT statement (camt.053 or camt.052).",
    );
  }
  const tag = (source: string | undefined, name: string) =>
    new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(
      source ?? "",
    )?.[1];
  const plainText = (value: string | undefined) =>
    value
      ?.replace(/<[^>]+>/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim() || null;
  const lines: StatementLine[] = [];
  for (const match of xml.matchAll(/<Ntry>([\s\S]*?)<\/Ntry>/g)) {
    const entry = match[1] ?? "";
    const booked = tag(entry, "BookgDt") ?? tag(entry, "ValDt");
    const date = (tag(booked, "Dt") ?? tag(booked, "DtTm") ?? "")
      .trim()
      .slice(0, 10);
    const amount = Number(tag(entry, "Amt"));
    if (!isCalendarDay(date) || !Number.isFinite(amount)) continue;
    const sign = tag(entry, "CdtDbtInd")?.trim() === "DBIT" ? -1 : 1;
    const purpose = [...entry.matchAll(/<Ustrd>([\s\S]*?)<\/Ustrd>/g)]
      .map((line) => plainText(line[1]) ?? "")
      .filter(Boolean)
      .join(" ");
    lines.push({
      date,
      amount: sign * Math.round(amount * 100),
      // Money in comes from the debtor, money out goes to the creditor.
      counterparty:
        plainText(tag(tag(entry, sign > 0 ? "Dbtr" : "Cdtr"), "Nm"))?.slice(
          0,
          200,
        ) ?? null,
      reference:
        (purpose || plainText(tag(entry, "AddtlNtryInf")))?.slice(0, 500) ||
        null,
    });
  }
  return lines;
}

/** A statement in whichever of the two forms the file holds. */
function readStatement(bytes: Uint8Array): StatementLine[] {
  const utf8 = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
  const text = utf8.includes("�")
    ? new TextDecoder("latin1").decode(bytes)
    : utf8;
  const lines = /^\s*(<\?xml|<Document[\s>])/.test(text)
    ? readCamt(text)
    : readCsv(text);
  if (lines.length === 0) {
    throw new StatementError("The file contains no movement.");
  }
  return lines;
}

// --- Movements: routes ----------------------------------------------------------------

function registerTransactions(router: Router): void {
  const transactions = `${BASE}/transactions`;

  const transactionOf = (ctx: Ctx): StoredTransaction => {
    const found = ctx.db.accounting.money.transactions.find(
      (entry) => entry.id === ctx.params.id,
    );
    if (!found) {
      throw fail(
        404,
        "ACCOUNTING_TRANSACTION_NOT_FOUND",
        "Movement not found.",
      );
    }
    return refresh(ctx.db, ctx.db.accounting.money, found);
  };

  router.get(transactions, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const query = ctx.query;
    onlyParams(query, [
      "limit",
      "cursor",
      "sort",
      "accountId",
      "type",
      "reconciled",
      "documentId",
      "obligationId",
      "from",
      "to",
      "search",
      "importId",
    ]);
    const accountId = idParam(query, "accountId");
    const type = enumParam(query, "type", ACCOUNTING_TRANSACTION_TYPES);
    const reconciled = boolParam(query, "reconciled");
    const documentId = idParam(query, "documentId");
    const obligationId = idParam(query, "obligationId");
    const from = dayParam(query, "from");
    const to = dayParam(query, "to");
    const search = textParam(query, "search", 120)?.toLowerCase();
    const importId = textParam(query, "importId", 40);
    const money = ctx.db.accounting.money;
    // Left out, the newest day comes first.
    const sorted = new URLSearchParams(query);
    if (!sorted.get("sort")) sorted.set("sort", "date:desc");
    const page = sortedCursorPage(
      money.transactions.filter(
        (entry) =>
          (!accountId || entry.account.id === accountId) &&
          (!type || entry.type === type) &&
          (reconciled === undefined || entry.reconciled === reconciled) &&
          (!documentId ||
            entry.allocations.some((item) => item.documentId === documentId)) &&
          (!obligationId ||
            entry.allocations.some(
              (item) => item.obligationId === obligationId,
            )) &&
          (!from || entry.date >= from) &&
          (!to || entry.date <= to) &&
          (!importId || entry.importId === importId) &&
          (!search ||
            (entry.counterparty ?? "").toLowerCase().includes(search) ||
            (entry.reference ?? "").toLowerCase().includes(search)),
      ),
      sorted,
      {
        date: (entry) => entry.date,
        amount: (entry) => entry.amount,
        createdAt: (entry) => entry.id,
      },
    );
    const body: CursorResult<AccountingTransaction> = {
      items: page.items.map((entry) => listRow(refresh(ctx.db, money, entry))),
      nextCursor: page.nextCursor,
    };
    return json(body);
  });

  router.get(`${transactions}/summary`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, RANGE_PARAMS);
    const range = rangeOf(ctx.query, ctx.now);
    const money = ctx.db.accounting.money;
    const today = berlinDay(ctx.now);
    const moved = money.transactions.filter((entry) =>
      within(range.current, entry.date),
    );
    const byType = ACCOUNTING_TRANSACTION_TYPES.map((type) => {
      const of = moved.filter((entry) => entry.type === type);
      return {
        type,
        in: sum(of, (entry) => Math.max(entry.amount, 0)),
        out: -sum(of, (entry) => Math.min(entry.amount, 0)),
        count: of.length,
      };
    }).filter((row) => row.count > 0);
    const real = byType.filter((row) => row.type !== "transfer");
    const open = money.transactions.filter((entry) => !entry.reconciled);
    const unpaid = (
      direction: "incoming" | "outgoing",
      dueBefore?: string,
    ): AccountingCountAmount => {
      const rows = documentsOf(ctx.db).filter(
        (document) =>
          document.direction === direction &&
          document.status === "approved" &&
          (document.payment.status === "unpaid" ||
            document.payment.status === "partial") &&
          (!dueBefore ||
            (document.dueDate !== null && document.dueDate < dueBefore)),
      );
      return {
        count: rows.length,
        amount: sum(rows, (document) => document.payment.outstanding),
      };
    };
    const body: AccountingTransactionSummary = {
      ...range.view,
      moneyIn: sum(real, (row) => row.in),
      moneyOut: sum(real, (row) => row.out),
      byType,
      unreconciled: {
        count: open.length,
        amount: sum(open, (entry) => Math.abs(entry.unassigned)),
      },
      payables: unpaid("incoming"),
      overduePayables: unpaid("incoming", today),
      receivables: unpaid("outgoing"),
    };
    return json(body);
  });

  router.get(`${transactions}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const body: AccountingTransactionDetail = detailOf(transactionOf(ctx));
    return json(body);
  });

  router.get(`${transactions}/:id/suggestions`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const body: ListResult<AccountingSuggestion> = {
      items: candidatesFor(ctx.db, transactionOf(ctx))
        .slice(0, 5)
        .map((candidate) => ({
          document: documentRow(candidate.document),
          score: candidate.score,
          reasons: candidate.reasons,
          amount: candidate.amount,
        })),
    };
    return json(body);
  });

  router.post(transactions, {}, async (ctx) => {
    guard(ctx, "accounting.payments");
    const input = await ctx.body(
      z.strictObject({
        accountId: zId,
        date: zDay,
        amount: zAmount,
        type: z.enum(ENTRY_TYPES).optional(),
        counterparty: zText(200).optional(),
        reference: zText(500).optional(),
        methodId: zId.optional(),
        refundNumber: zText(40).optional(),
        note: zText(1000).optional(),
        allocations: zAllocations.optional(),
      }),
    );
    const { db } = ctx;
    const money = db.accounting.money;
    const account = accountOf(money, input.accountId, true);
    assertOpen(db, input.date);
    assertOption(db, "payment_method", input.methodId);
    const allocations = input.allocations ?? [];
    const type: AccountingTransactionType =
      input.type ??
      (allocations.some((item) => item.obligationId)
        ? "tax"
        : allocations.length > 0
          ? "payment"
          : "unassigned");
    const created = movement(db, money, {
      id: newId(ctx.now),
      accountId: account.id,
      date: input.date,
      amount: input.amount,
      type,
      counterparty: input.counterparty,
      reference: input.reference,
      methodId: input.methodId,
      refundNumber: input.refundNumber,
      note: input.note,
      createdAt: iso(ctx.now),
    });
    applyAllocations(db, money, created, allocations, ctx.now);
    record(ctx, {
      action: "transaction.create",
      entityType: "transaction",
      entityId: created.id,
      label: labelOf(created),
      after: {
        account: account.name,
        date: input.date,
        amount: input.amount,
        type: created.type,
        allocations: allocations.length,
      },
      permission: "accounting.payments",
    });
    const body: AccountingTransactionDetail = detailOf(created);
    return json(body, 201);
  });

  router.post(`${transactions}/transfer`, {}, async (ctx) => {
    guard(ctx, "accounting.payments");
    const input = await ctx.body(
      z.strictObject({
        fromAccountId: zId,
        toAccountId: zId,
        amount: z.number().int().min(1).max(MAX),
        date: zDay,
        reference: zText(500).optional(),
        note: zText(1000).optional(),
      }),
    );
    if (input.fromAccountId === input.toAccountId) {
      throw validationFailed([
        {
          field: "toAccountId",
          problems: ["a transfer goes to another account"],
        },
      ]);
    }
    const { db } = ctx;
    const money = db.accounting.money;
    const from = accountOf(money, input.fromAccountId, true);
    const to = accountOf(money, input.toAccountId, true);
    assertOpen(db, input.date);
    const [out, into] = transferPair(db, money, {
      from,
      to,
      amount: input.amount,
      date: input.date,
      reference: input.reference,
      note: input.note,
      outId: newId(ctx.now),
      inId: newId(ctx.now),
      createdAt: iso(ctx.now),
    });
    record(ctx, {
      action: "transaction.transfer",
      entityType: "transaction",
      entityId: out.id,
      label: `${from.name} → ${to.name}`,
      after: {
        from: from.name,
        to: to.name,
        amount: input.amount,
        date: input.date,
      },
      permission: "accounting.payments",
    });
    const body: AccountingTransferResult = {
      out: listRow(out),
      in: listRow(into),
    };
    return json(body, 201);
  });

  router.patch(`${transactions}/:id`, {}, async (ctx) => {
    guard(ctx, "accounting.payments");
    const changes = await ctx.body(
      z.strictObject({
        type: z.enum(ENTRY_TYPES).optional(),
        counterparty: zText(200).nullish(),
        reference: zText(500).nullish(),
        methodId: zId.nullish(),
        refundNumber: zText(40).nullish(),
        note: zText(1000).nullish(),
      }),
    );
    const { db } = ctx;
    const entry = transactionOf(ctx);
    const before = summaryOf(entry);
    if (changes.type !== undefined && changes.type !== entry.type) {
      if (entry.type === "transfer") {
        throw fail(
          409,
          "ACCOUNTING_ALLOCATION_INVALID",
          "A transfer stays a transfer. Delete it to record something else.",
        );
      }
      if (entry.allocations.length > 0 && NEUTRAL.includes(changes.type)) {
        throw fail(
          409,
          "ACCOUNTING_ALLOCATION_INVALID",
          "The movement pays documents. Take them away first.",
        );
      }
      assertOpen(db, entry.date);
    }
    assertOption(db, "payment_method", changes.methodId);
    if (changes.type !== undefined) entry.type = changes.type;
    if (changes.counterparty !== undefined) {
      entry.counterparty = changes.counterparty;
    }
    if (changes.reference !== undefined) entry.reference = changes.reference;
    if (changes.methodId !== undefined) {
      entry.method = changes.methodId
        ? { id: changes.methodId, name: null }
        : null;
    }
    if (changes.refundNumber !== undefined) {
      entry.refundNumber = changes.refundNumber;
    }
    if (changes.note !== undefined) entry.note = changes.note;
    settleState(entry, consumedOf(db, entry));
    refresh(db, db.accounting.money, entry);
    record(ctx, {
      action: "transaction.update",
      entityType: "transaction",
      entityId: entry.id,
      label: labelOf(entry),
      before,
      after: summaryOf(entry),
      permission: "accounting.payments",
    });
    const body: AccountingTransactionDetail = detailOf(entry);
    return json(body);
  });

  router.delete(`${transactions}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.payments");
    const { db } = ctx;
    const money = db.accounting.money;
    const entry = transactionOf(ctx);
    assertOpen(db, entry.date);
    const halves = [
      entry,
      ...money.transactions.filter((other) => other.id === entry.transferId),
    ];
    money.transactions = money.transactions.filter(
      (other) => !halves.includes(other),
    );
    // What it paid is open again.
    for (const half of halves) {
      for (const allocation of half.allocations) {
        if (allocation.documentId) {
          settleDocument(db, money, allocation.documentId);
        }
      }
    }
    record(ctx, {
      action: "transaction.delete",
      entityType: "transaction",
      entityId: entry.id,
      label: labelOf(entry),
      before: summaryOf(entry),
      permission: "accounting.payments",
    });
    return noContent();
  });

  router.put(`${transactions}/:id/allocations`, {}, async (ctx) => {
    guard(ctx, "accounting.reconcile");
    const input = await ctx.body(z.strictObject({ allocations: zAllocations }));
    const { db } = ctx;
    const entry = transactionOf(ctx);
    if (entry.type === "transfer") {
      throw fail(
        409,
        "ACCOUNTING_ALLOCATION_INVALID",
        "A transfer between own accounts pays no document.",
      );
    }
    assertOpen(db, entry.date);
    const before = entry.allocations.length;
    applyAllocations(
      db,
      db.accounting.money,
      entry,
      input.allocations,
      ctx.now,
    );
    record(ctx, {
      action: "transaction.allocate",
      entityType: "transaction",
      entityId: entry.id,
      label: labelOf(entry),
      before: { allocations: before },
      after: {
        allocations: entry.allocations.map((item) => ({
          document: item.documentId,
          obligation: item.obligationId,
          amount: item.amount,
        })),
      },
      permission: "accounting.reconcile",
    });
    const body: AccountingTransactionDetail = detailOf(entry);
    return json(body);
  });

  router.post(`${transactions}/import`, {}, async (ctx) => {
    guard(ctx, "accounting.reconcile");
    const importInvalid = (message: string, details?: unknown) =>
      fail(400, "ACCOUNTING_IMPORT_INVALID", message, details);
    let form: FormData;
    try {
      form = await ctx.request.formData();
    } catch {
      throw importInvalid("No statement was sent.");
    }
    const accountId = form.get("accountId");
    if (typeof accountId !== "string" || !OBJECT_ID.test(accountId)) {
      throw validationFailed([
        { field: "accountId", problems: ["accountId must be a mongodb id"] },
      ]);
    }
    const upload = form.get("file");
    if (!(upload instanceof File)) {
      throw importInvalid(
        "No statement was sent: the form field `file` is missing.",
      );
    }
    if (upload.size > ACCOUNTING_STATEMENT_MAX_BYTES) {
      throw fail(413, "FILE_TOO_LARGE", "A statement is at most 5 MB.");
    }
    const { db } = ctx;
    const money = db.accounting.money;
    const account = accountOf(money, accountId, true);
    let lines: StatementLine[];
    try {
      lines = readStatement(new Uint8Array(await upload.arrayBuffer()));
    } catch (error) {
      if (!(error instanceof StatementError)) throw error;
      throw importInvalid(error.message, { file: upload.name });
    }
    const importId = `${newId(ctx.now).slice(0, 8)}${newId(ctx.now).slice(-8)}`;
    const known = new Set(money.transactions.map((entry) => entry.importKey));
    const seen = new Map<string, number>();
    let duplicates = 0;
    let inClosedMonths = 0;
    let imported = 0;
    for (const line of lines) {
      const identity = [
        account.id,
        line.date,
        line.amount,
        line.counterparty ?? "",
        line.reference ?? "",
      ].join("|");
      // Two equal lines of one statement are two movements.
      const nth = seen.get(identity) ?? 0;
      seen.set(identity, nth + 1);
      const importKey = `${identity}|${nth}`;
      if (known.has(importKey)) duplicates += 1;
      else if (db.accounting.closedMonths.includes(line.date.slice(0, 7))) {
        inClosedMonths += 1;
      } else {
        imported += 1;
        store(
          money,
          movement(db, money, {
            id: newId(ctx.now),
            accountId: account.id,
            date: line.date,
            amount: line.amount,
            type: "unassigned",
            counterparty: line.counterparty,
            reference: line.reference,
            importId,
            importKey,
            createdAt: iso(ctx.now),
          }),
        );
      }
    }
    record(ctx, {
      action: "transaction.import",
      entityType: "account",
      entityId: account.id,
      label: account.name,
      after: {
        file: upload.name,
        lines: lines.length,
        imported,
        duplicates,
        inClosedMonths,
      },
      permission: "accounting.reconcile",
    });
    const body: AccountingImportResult = {
      importId,
      lines: lines.length,
      imported,
      duplicates,
      inClosedMonths,
      matched: imported > 0 ? autoMatch(ctx, importId) : 0,
    };
    return json(body, 201);
  });

  router.post(`${transactions}/auto-match`, {}, (ctx) => {
    guard(ctx, "accounting.reconcile");
    const body: AccountingAutoMatchResult = { matched: autoMatch(ctx) };
    return json(body);
  });
}

// --- Marketing ----------------------------------------------------------------------

const noPerformance = (): AccountingMarketingPerformance => ({
  spend: 0,
  orders: 0,
  newCustomers: 0,
  revenue: 0,
  productCosts: 0,
  deliveryCosts: 0,
  otherCosts: 0,
  contribution: 0,
  roas: null,
  costPerOrder: null,
  customerAcquisitionCost: null,
  roi: null,
  attribution: { discountCode: 0, manual: 0 },
});

/** A ratio with nothing to divide by is `null`, not zero. */
function ratios(
  performance: AccountingMarketingPerformance,
): AccountingMarketingPerformance {
  const { spend, orders, newCustomers, revenue } = performance;
  performance.contribution =
    revenue -
    performance.productCosts -
    performance.deliveryCosts -
    performance.otherCosts -
    spend;
  performance.roas =
    spend === 0 ? null : Math.round((revenue / spend) * 100) / 100;
  performance.costPerOrder = orders === 0 ? null : Math.round(spend / orders);
  performance.customerAcquisitionCost =
    newCustomers === 0 ? null : Math.round(spend / newCustomers);
  performance.roi =
    spend === 0
      ? null
      : Math.round((performance.contribution / spend) * 1000) / 10;
  return performance;
}

function combine(
  items: AccountingMarketingPerformance[],
): AccountingMarketingPerformance {
  const total = noPerformance();
  for (const item of items) {
    total.spend += item.spend;
    total.orders += item.orders;
    total.newCustomers += item.newCustomers;
    total.revenue += item.revenue;
    total.productCosts += item.productCosts;
    total.deliveryCosts += item.deliveryCosts;
    total.otherCosts += item.otherCosts;
    total.attribution.discountCode += item.attribution.discountCode;
    total.attribution.manual += item.attribution.manual;
  }
  return ratios(total);
}

/** What the books hold as spending, by invoice date. */
const expenses = (db: Db) =>
  entriesOf(db).filter(
    (entry) =>
      entry.basis === "accrual" && entry.side === "expense" && !entry.voided,
  );

/**
 * Spending and attributed orders of every campaign, over a span or over
 * everything: an order counts for one campaign, the assignment by hand first.
 */
function performanceBy(
  db: Db,
  money: MoneyState,
  days: Days | null,
): Map<string, AccountingMarketingPerformance> {
  const byNumber = new Map<string, string>();
  const byCode = new Map<string, string>();
  for (const campaign of money.campaigns) {
    for (const number of campaign.orderNumbers)
      byNumber.set(number, campaign.id);
    for (const code of campaign.discountCodes) byCode.set(code, campaign.id);
  }
  const result = new Map<string, AccountingMarketingPerformance>();
  const of = (id: string) => {
    const performance = result.get(id) ?? noPerformance();
    result.set(id, performance);
    return performance;
  };
  for (const entry of expenses(db)) {
    if (entry.campaignId && (!days || within(days, entry.date))) {
      of(entry.campaignId).spend += entry.amount;
    }
  }
  const firstPaid = new Map<string, string>();
  for (const order of db.orders) {
    const paidAt = order.payment.paidAt;
    const first = firstPaid.get(order.customer.id);
    if (paidAt && (!first || paidAt < first)) {
      firstPaid.set(order.customer.id, paidAt);
    }
  }
  for (const order of db.orders) {
    const paidAt = order.payment.paidAt;
    if (
      !paidAt ||
      order.status === "cancelled" ||
      (days && !within(days, paidAt))
    ) {
      continue;
    }
    const manual = byNumber.get(order.orderNumber);
    const id = manual ?? byCode.get((order.discount?.code ?? "").toUpperCase());
    if (!id) continue;
    const performance = of(id);
    const figures = orderProfitOf(db, order).final;
    performance.orders += 1;
    performance.attribution[manual ? "manual" : "discountCode"] += 1;
    performance.revenue += Math.round(figures.revenue.total);
    performance.productCosts += Math.round(figures.goods.buyingTotal);
    performance.deliveryCosts += Math.round(figures.costs.delivery);
    performance.otherCosts += Math.round(
      figures.costs.packaging + figures.costs.paymentFee + figures.costs.other,
    );
    if (firstPaid.get(order.customer.id) === paidAt) {
      performance.newCustomers += 1;
    }
  }
  for (const performance of result.values()) ratios(performance);
  return result;
}

/** The campaigns with what they spent and brought in, newest start first. */
function campaignViews(
  db: Db,
  money: MoneyState,
  campaigns: StoredCampaign[],
  days: Days | null,
): AccountingCampaign[] {
  const performance = performanceBy(db, money, days);
  const ever = days ? performanceBy(db, money, null) : performance;
  return [...campaigns]
    .sort((a, b) =>
      a.startDate !== b.startDate
        ? a.startDate < b.startDate
          ? 1
          : -1
        : a.id < b.id
          ? 1
          : -1,
    )
    .map((campaign) => {
      const spentTotal = ever.get(campaign.id)?.spend ?? 0;
      return {
        id: campaign.id,
        name: campaign.name,
        channel: {
          id: campaign.channelId,
          name:
            db.accounting.setup.options.find(
              (option) => option.id === campaign.channelId,
            )?.name ?? "Removed channel",
        },
        objective: campaign.objective,
        startDate: campaign.startDate,
        endDate: campaign.endDate,
        status: campaign.status,
        budget: campaign.budget,
        spentTotal,
        remainingBudget:
          campaign.budget === null ? null : campaign.budget - spentTotal,
        discountCodes: [...campaign.discountCodes],
        orderNumbers: [...campaign.orderNumbers],
        notes: campaign.notes,
        documents: documentsNaming(db, campaign.id),
        performance: performance.get(campaign.id) ?? noPerformance(),
        createdAt: campaign.createdAt,
        updatedAt: campaign.updatedAt,
      };
    });
}

const documentsNaming = (db: Db, campaignId: string) =>
  documentsOf(db).filter(
    (document) =>
      document.campaignId === campaignId ||
      document.data.lines.some((line) => line.campaignId === campaignId),
  ).length;

function campaignOf(money: MoneyState, id: string): StoredCampaign {
  const campaign = money.campaigns.find((entry) => entry.id === id);
  if (!campaign) {
    throw fail(404, "ACCOUNTING_CAMPAIGN_NOT_FOUND", "Campaign not found.");
  }
  return campaign;
}

const cleanCodes = (codes: string[] | undefined) => [
  ...new Set(
    (codes ?? []).map((code) => code.trim().toUpperCase()).filter(Boolean),
  ),
];
const cleanNumbers = (numbers: string[] | undefined) => [
  ...new Set((numbers ?? []).map((number) => number.trim()).filter(Boolean)),
];

/** The fields of a campaign the history compares. */
const flat = (campaign: StoredCampaign) => ({
  name: campaign.name,
  channelId: campaign.channelId,
  objective: campaign.objective,
  startDate: campaign.startDate,
  endDate: campaign.endDate,
  budget: campaign.budget,
  status: campaign.status,
  discountCodes: [...campaign.discountCodes],
  orderNumbers: [...campaign.orderNumbers],
  notes: campaign.notes,
});

/** What a campaign must fulfil before it is kept: its channel, its days, codes and orders of its own. */
function assertCampaign(
  db: Db,
  money: MoneyState,
  campaign: StoredCampaign,
  newChannel = true,
): void {
  if (newChannel) assertOption(db, "marketing_channel", campaign.channelId);
  if (campaign.endDate && campaign.endDate < campaign.startDate) {
    throw fail(
      400,
      "ACCOUNTING_RANGE_INVALID",
      "A campaign does not end before it starts.",
    );
  }
  for (const other of money.campaigns) {
    if (other.id === campaign.id) continue;
    const taken = [
      ...campaign.discountCodes.filter((code) =>
        other.discountCodes.includes(code),
      ),
      ...campaign.orderNumbers.filter((number) =>
        other.orderNumbers.includes(number),
      ),
    ];
    if (taken.length > 0) {
      throw fail(
        409,
        "ACCOUNTING_CAMPAIGN_IN_USE",
        `${taken.join(", ")} already belongs to the campaign "${other.name}". An order counts for one campaign.`,
        { campaignId: other.id, taken },
      );
    }
  }
}

function registerMarketing(router: Router): void {
  const campaigns = `${BASE}/marketing/campaigns`;
  const fields = {
    name: z.string().min(2).max(120),
    channelId: zId,
    startDate: zDay,
    status: z.enum(ACCOUNTING_CAMPAIGN_STATUSES),
    discountCodes: z.array(zText(40)).max(50),
    orderNumbers: z.array(zText(40)).max(2000),
  };
  const budget = z.number().int().min(0).max(MAX);

  router.get(`${BASE}/marketing/overview`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const query = ctx.query;
    onlyParams(query, SPAN_PARAMS);
    const { db } = ctx;
    const money = db.accounting.money;
    const span = spanOf(query, ctx.now);
    // Without any date filter the campaigns cover everything, as in the API.
    const filtered = SPAN_PARAMS.some((name) => query.get(name));
    const items = campaignViews(
      db,
      money,
      money.campaigns,
      filtered ? span.current : null,
    );
    const marketing = expenses(db).filter(
      (entry) => entry.kind === "marketing_expense",
    );
    const current = marketing.filter((entry) =>
      within(span.current, entry.date),
    );
    const expenditure = sum(current, (entry) => entry.amount);
    const by = (key: (date: string) => string) => {
      const groups = new Map<string, number>();
      for (const entry of current) {
        const name = key(dayOf(entry.date));
        groups.set(name, (groups.get(name) ?? 0) + entry.amount);
      }
      return [...groups].sort(([a], [b]) => (a < b ? -1 : 1));
    };
    const total = combine(items.map((item) => item.performance));
    const budgets = items.filter((item) => item.budget !== null);
    const count = (status: AccountingCampaignStatus) =>
      items.filter((item) => item.status === status).length;
    const body: AccountingMarketingOverview = {
      ...span.view,
      expenditure,
      previousExpenditure: sum(
        marketing.filter((entry) => within(span.previous, entry.date)),
        (entry) => entry.amount,
      ),
      withoutCampaign:
        expenditure - sum(items, (item) => item.performance.spend),
      plannedBudget: sum(budgets, (item) => item.budget ?? 0),
      remainingBudget: sum(budgets, (item) => item.remainingBudget ?? 0),
      campaigns: {
        total: items.length,
        planned: count("planned"),
        active: count("active"),
        paused: count("paused"),
        completed: count("completed"),
      },
      performance: total,
      attribution: {
        utm: { available: false },
        discountCode: total.attribution.discountCode,
        manual: total.attribution.manual,
      },
      byChannel: [...new Set(items.map((item) => item.channel.id))].map(
        (channelId) => {
          const of = items.filter((item) => item.channel.id === channelId);
          return {
            channelId,
            name: of[0]?.channel.name ?? "Removed channel",
            campaigns: of.length,
            ...combine(of.map((item) => item.performance)),
          };
        },
      ),
      byCampaign: items.map((item) => ({
        id: item.id,
        name: item.name,
        channel: item.channel.name,
        status: item.status,
        budget: item.budget,
        remainingBudget: item.remainingBudget,
        ...item.performance,
      })),
      byMonth: by((date) => date.slice(0, 7)).map(([month, amount]) => ({
        month,
        amount,
      })),
      byDay: by((date) => date).map(([date, amount]) => ({ date, amount })),
    };
    return json(body);
  });

  router.get(campaigns, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const query = ctx.query;
    onlyParams(query, [...SPAN_PARAMS, "status", "channelId"]);
    const status = enumParam(query, "status", ACCOUNTING_CAMPAIGN_STATUSES);
    const channelId = idParam(query, "channelId");
    const span = SPAN_PARAMS.some((name) => query.get(name))
      ? spanOf(query, ctx.now)
      : null;
    const money = ctx.db.accounting.money;
    const items = campaignViews(
      ctx.db,
      money,
      money.campaigns.filter(
        (campaign) =>
          (!status || campaign.status === status) &&
          (!channelId || campaign.channelId === channelId),
      ),
      span?.current ?? null,
    );
    const body: AccountingCampaignList = span
      ? { ...span.view, items }
      : { range: "all", items };
    return json(body);
  });

  const answer = (ctx: Ctx, campaign: StoredCampaign, status = 200) => {
    const money = ctx.db.accounting.money;
    const body: AccountingCampaign | undefined = campaignViews(
      ctx.db,
      money,
      [campaign],
      null,
    )[0];
    return json(body, status);
  };

  router.get(`${campaigns}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    return answer(
      ctx,
      campaignOf(ctx.db.accounting.money, ctx.params.id ?? ""),
    );
  });

  router.post(campaigns, {}, async (ctx) => {
    guard(ctx, "accounting.records");
    const input = await ctx.body(
      z.strictObject({
        name: fields.name,
        channelId: fields.channelId,
        objective: zText(300).optional(),
        startDate: fields.startDate,
        endDate: zDay.optional(),
        budget: budget.optional(),
        status: fields.status.optional(),
        discountCodes: fields.discountCodes.optional(),
        orderNumbers: fields.orderNumbers.optional(),
        notes: zText(1000).optional(),
      }),
    );
    const money = ctx.db.accounting.money;
    const campaign: StoredCampaign = {
      id: newId(ctx.now),
      name: input.name,
      channelId: input.channelId,
      objective: input.objective ?? null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      status: input.status ?? "planned",
      budget: input.budget ?? null,
      discountCodes: cleanCodes(input.discountCodes),
      orderNumbers: cleanNumbers(input.orderNumbers),
      notes: input.notes ?? null,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    assertCampaign(ctx.db, money, campaign);
    money.campaigns.push(campaign);
    record(ctx, {
      action: "campaign.create",
      entityType: "campaign",
      entityId: campaign.id,
      label: campaign.name,
      after: flat(campaign),
      permission: "accounting.records",
    });
    return answer(ctx, campaign, 201);
  });

  router.patch(`${campaigns}/:id`, {}, async (ctx) => {
    guard(ctx, "accounting.records");
    const changes = await ctx.body(
      z.strictObject({
        name: fields.name.optional(),
        channelId: fields.channelId.optional(),
        objective: zText(300).nullish(),
        startDate: fields.startDate.optional(),
        endDate: zDay.nullish(),
        budget: budget.nullish(),
        status: fields.status.optional(),
        discountCodes: fields.discountCodes.optional(),
        orderNumbers: fields.orderNumbers.optional(),
        notes: zText(1000).nullish(),
      }),
    );
    const money = ctx.db.accounting.money;
    const campaign = campaignOf(money, ctx.params.id ?? "");
    const next: StoredCampaign = {
      ...campaign,
      name: changes.name ?? campaign.name,
      channelId: changes.channelId ?? campaign.channelId,
      objective:
        changes.objective === undefined
          ? campaign.objective
          : changes.objective,
      startDate: changes.startDate ?? campaign.startDate,
      endDate:
        changes.endDate === undefined ? campaign.endDate : changes.endDate,
      budget: changes.budget === undefined ? campaign.budget : changes.budget,
      status: changes.status ?? campaign.status,
      discountCodes: changes.discountCodes
        ? cleanCodes(changes.discountCodes)
        : campaign.discountCodes,
      orderNumbers: changes.orderNumbers
        ? cleanNumbers(changes.orderNumbers)
        : campaign.orderNumbers,
      notes: changes.notes === undefined ? campaign.notes : changes.notes,
      updatedAt: iso(ctx.now),
    };
    // The channel is looked up only when a new one is sent, as in the API.
    assertCampaign(ctx.db, money, next, changes.channelId !== undefined);
    const [was, now] = [flat(campaign), flat(next)];
    const changed = (Object.keys(now) as (keyof typeof now)[]).filter(
      (key) => JSON.stringify(now[key]) !== JSON.stringify(was[key]),
    );
    Object.assign(campaign, next);
    record(ctx, {
      action: "campaign.update",
      entityType: "campaign",
      entityId: campaign.id,
      label: campaign.name,
      before: Object.fromEntries(changed.map((key) => [key, was[key]])),
      after: Object.fromEntries(changed.map((key) => [key, now[key]])),
      permission: "accounting.records",
    });
    return answer(ctx, campaign);
  });

  router.delete(`${campaigns}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.records");
    const money = ctx.db.accounting.money;
    const campaign = campaignOf(money, ctx.params.id ?? "");
    const used = documentsNaming(ctx.db, campaign.id);
    if (used > 0) {
      throw fail(
        409,
        "ACCOUNTING_CAMPAIGN_IN_USE",
        `${used} document(s) name this campaign. Set it to completed instead.`,
        { documents: used },
      );
    }
    money.campaigns.splice(money.campaigns.indexOf(campaign), 1);
    record(ctx, {
      action: "campaign.delete",
      entityType: "campaign",
      entityId: campaign.id,
      label: campaign.name,
      before: flat(campaign),
      permission: "accounting.records",
    });
    return noContent();
  });
}

// --- Inventory ----------------------------------------------------------------------

function registerInventory(router: Router): void {
  const snapshots = `${BASE}/inventory/snapshots`;

  router.get(`${BASE}/inventory`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, SPAN_PARAMS);
    const { db } = ctx;
    const span = spanOf(ctx.query, ctx.now);
    const settings = settingsOn(db);
    const items = inventoryItems(db);
    const totals = inventoryTotals(items);
    const own = settings.inventoryOwnership === "own";

    // Units by what moved them, valued at today's buying price.
    const costs = new Map(
      db.products.flatMap((product) =>
        product.variants.map(
          (variant) => [variant.id, variant.cost ?? 0] as const,
        ),
      ),
    );
    const moved = db.stockMovements.filter((entry) =>
      within(span.current, entry.createdAt),
    );
    const byReason = STOCK_REASONS.map((reason) => {
      const of = moved.filter((entry) => entry.reason === reason);
      return {
        reason,
        movements: of.length,
        units: sum(of, (entry) => entry.delta),
        value: Math.round(
          sum(of, (entry) => entry.delta * (costs.get(entry.variantId) ?? 0)),
        ),
      };
    });
    const of = (reasons: StockMovementReason[], sign = 1) => {
      const picked = byReason.filter((row) => reasons.includes(row.reason));
      return {
        units: sign * sum(picked, (row) => row.units) || 0,
        value: sign * sum(picked, (row) => row.value) || 0,
      };
    };

    // Both ways of the cost of goods: by the inventories, and by the orders.
    const counts = [...db.accounting.money.snapshots].sort((a, b) =>
      a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : -1,
    );
    const opening = counts.find((count) => count.date < span.current.from);
    const closing = counts.find((count) => count.date <= span.current.to);
    const booked = expenses(db).filter((entry) =>
      within(span.current, entry.date),
    );
    const purchases = sum(
      booked.filter((entry) => entry.kind === "product_purchase"),
      (entry) => entry.amount,
    );
    const body: AccountingInventory = {
      ...span.view,
      current: {
        asOf: berlinDay(ctx.now),
        valuation: "buying_price",
        ownership: settings.inventoryOwnership,
        ...totals,
        ownValue: own ? totals.value : 0,
        supplierValue: own ? 0 : totals.value,
        items,
      },
      movement: {
        received: of(["restock", "import"]),
        sold: of(["order", "cancel", "return", "release"], -1),
        adjustments: of(["adjustment"]),
        damaged: null,
        expired: null,
        byReason,
      },
      costOfGoods: {
        method: settings.costOfGoods,
        opening: opening ? { date: opening.date, value: opening.value } : null,
        purchases,
        closing: closing ? { date: closing.date, value: closing.value } : null,
        byInventoryChange:
          opening && closing && opening.id !== closing.id
            ? opening.value + purchases - closing.value
            : null,
        byOrderCosts: sum(
          booked.filter((entry) => entry.kind === "cost_of_goods_sold"),
          (entry) => entry.amount,
        ),
      },
    };
    return json(body);
  });

  const listRowOf = (
    snapshot: AccountingInventorySnapshotDetail,
  ): AccountingInventorySnapshot => ({
    id: snapshot.id,
    date: snapshot.date,
    label: snapshot.label,
    ownership: snapshot.ownership,
    units: snapshot.units,
    value: snapshot.value,
    withoutCost: snapshot.withoutCost,
    note: snapshot.note,
    createdBy: snapshot.createdBy,
    createdAt: snapshot.createdAt,
  });

  router.get(snapshots, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const body: ListResult<AccountingInventorySnapshot> = {
      items: ctx.db.accounting.money.snapshots.slice(0, 200).map(listRowOf),
    };
    return plain(body);
  });

  router.get(`${snapshots}/:id`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const found = ctx.db.accounting.money.snapshots.find(
      (snapshot) => snapshot.id === ctx.params.id,
    );
    if (!found) {
      throw fail(404, "ACCOUNTING_ENTRY_NOT_FOUND", "Inventory not found.");
    }
    const body: AccountingInventorySnapshotDetail = found;
    return plain(body);
  });

  router.post(snapshots, {}, async (ctx) => {
    guard(ctx, "accounting.records");
    const input = await ctx.body(
      z.strictObject({
        label: zText(120).optional(),
        note: zText(1000).optional(),
      }),
    );
    const { db } = ctx;
    const date = berlinDay(ctx.now);
    const items = inventoryItems(db);
    const { units, value, withoutCost } = inventoryTotals(items);
    const body: AccountingInventorySnapshotDetail = {
      id: newId(ctx.now),
      date,
      label: input.label ?? `Inventory ${date}`,
      ownership: settingsOn(db).inventoryOwnership,
      units,
      value,
      withoutCost,
      note: input.note ?? null,
      createdBy: ctx.admin.id,
      createdAt: iso(ctx.now),
      items,
    };
    db.accounting.money.snapshots.unshift(body);
    record(ctx, {
      action: "inventory.snapshot",
      entityType: "inventory",
      entityId: body.id,
      label: body.label,
      after: { date, units, value },
      permission: "accounting.records",
    });
    return plain(body, 201);
  });
}
