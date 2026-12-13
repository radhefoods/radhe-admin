// Section 38: Tax & Accounting, the money that moved
// (docs/reference/backend/tax-accounting.md, sections 6, 7, 12 and 13):
// the sales of the shop, payments and transactions, marketing, inventory.
// Read from the source of the API (`radhe-api/src/modules/accounting/`:
// `sales`, `payments`, `marketing`, `inventory`). Amounts are whole cents;
// the panel adds nothing up.

import type {
  AccountingAmounts,
  AccountingComparison,
  AccountingCountAmount,
  AccountingDay,
  AccountingMonth,
  AccountingPercent,
  AccountingPeriodKey,
  AccountingRangeView,
  AccountingSpanQuery,
  AccountingSpanView,
} from "./accounting-common";
import type { AccountingDocument } from "./accounting-documents";
import type { StockMovementReason } from "./catalog";
import type {
  Cents,
  CursorQuery,
  CursorResult,
  Id,
  IsoDateTime,
  ListResult,
  SortParam,
  VatRate,
} from "./common";
import type { InvoiceType } from "./payments";

/** The largest amount a field of these forms takes, in cents, either way. */
export const ACCOUNTING_MONEY_MAX_CENTS = 100_000_000_00;

// --- Sales invoices (6) -------------------------------------------------------

export const ACCOUNTING_SALES_CHANNELS = [
  "webshop",
  "offline",
  "wholesale",
] as const;
export type AccountingSalesChannel = (typeof ACCOUNTING_SALES_CHANNELS)[number];

/** The most invoices one ZIP holds (`400 ACCOUNTING_RANGE_INVALID` beyond). */
export const ACCOUNTING_SALES_ARCHIVE_MAX = 200;

/** `GET sales-invoices`: a cursor list, newest first; it takes no `sort`. */
export interface AccountingSalesInvoiceQuery extends CursorQuery {
  /** Left out: `webshop`. */
  channel?: AccountingSalesChannel;
  type?: InvoiceType;
  /** Issued from this day on. */
  from?: AccountingDay;
  /** Issued up to this day, included. */
  to?: AccountingDay;
  /**
   * At most 40 characters. `webshop`: the beginning of an invoice number or
   * of an order number. The other channels: words, as on the documents list.
   */
  search?: string;
}

/** The amounts of one VAT rate on an invoice of the shop. */
export interface AccountingSalesInvoiceVat extends AccountingAmounts {
  vatRate: VatRate;
}

/**
 * An invoice or a credit note the shop issued (`channel=webshop`). Every
 * amount of a credit note is negative.
 */
export interface AccountingSalesInvoice {
  id: Id;
  number: string;
  type: InvoiceType;
  channel: "webshop";
  issuedAt: IsoDateTime;
  /** `null`: a credit note, or not paid. */
  paidAt: IsoDateTime | null;
  orderId: Id;
  orderNumber: string;
  /** A credit note: the invoice it corrects. `null` on an invoice. */
  invoiceNumber: string | null;
  /** The company of the customer, else their name. */
  customer: string;
  totals: AccountingAmounts;
  vat: AccountingSalesInvoiceVat[];
  deliveryFee: Cents;
  hasPdf: true;
}

/**
 * A sale invoiced outside the shop (`channel=offline` or `wholesale`): an
 * outgoing document of Invoices & Documents, in fewer fields. A credit note
 * is negative.
 */
export interface AccountingSalesDocument {
  /** The id of the document; the same as `documentId`. */
  id: Id;
  /** The invoice number of the document, else its reference. */
  number: string;
  type: InvoiceType;
  channel: AccountingSalesChannel | null;
  /** The invoice date, a day; `null` while the document names none. */
  issuedAt: AccountingDay | null;
  /** The first order number on the document. */
  orderNumber: string | null;
  /** The name of the party; `null` while the document names none. */
  customer: string | null;
  totals: AccountingAmounts;
  status: AccountingDocument["status"];
  payment: AccountingDocument["payment"];
  /** Opens under Invoices & Documents. */
  documentId: Id;
  /** Whether the file of the document is a PDF. */
  hasPdf: boolean;
}

/** The answer names the channel it lists; the rows differ by it. */
export type AccountingSalesInvoiceList =
  | (CursorResult<AccountingSalesInvoice> & { channel: "webshop" })
  | (CursorResult<AccountingSalesDocument> & {
      channel: Exclude<AccountingSalesChannel, "webshop">;
    });

export interface AccountingSalesByChannel extends AccountingAmounts {
  /** `none`: entries that name no channel. */
  channel: AccountingSalesChannel | "none";
}

export interface AccountingSalesByKind extends AccountingAmounts {
  kind: "product_sales" | "delivery_revenue" | "other_revenue" | "none";
}

export interface AccountingSalesByVatRate extends AccountingAmounts {
  vatRate: VatRate;
}

/**
 * `GET sales-invoices/summary`: what was invoiced in a range, from the
 * books, by invoice date. It takes the date filter without `period`.
 */
export interface AccountingSalesSummary extends AccountingRangeView {
  net: AccountingComparison;
  vat: AccountingComparison;
  gross: AccountingComparison;
  /** Invoices the shop issued in the range (documents are not counted). */
  invoices: number;
  /** Credit notes the shop issued in the range. */
  creditNotes: number;
  byChannel: AccountingSalesByChannel[];
  byKind: AccountingSalesByKind[];
  /** Lowest rate first. */
  byVatRate: AccountingSalesByVatRate[];
}

/**
 * `POST sales-invoices/download`: named invoices, or everything issued in a
 * range of days. Each number at most 40 characters, at most 200 numbers.
 * A number the shop does not know is left out of the ZIP.
 */
export type AccountingSalesDownloadInput =
  | { numbers: string[]; type?: InvoiceType }
  | { from: AccountingDay; to: AccountingDay; type?: InvoiceType };

// --- Reading the shop into the books (6) --------------------------------------

/** `GET sync`. Both are `null` before the first run. */
export interface AccountingSync {
  lastSyncAt: IsoDateTime | null;
  /** How far the invoices of the shop were read. */
  lastInvoiceId: Id | null;
}

/** `POST sync`. */
export interface AccountingSyncInput {
  /** Reads every invoice, refund and order again; adds only what is missing. */
  full?: boolean;
}

/** What one run read, and how many entries were new. */
export interface AccountingSyncResult {
  invoices: number;
  refunds: number;
  orders: number;
  entries: number;
}

// --- Accounts (7) -------------------------------------------------------------

export const ACCOUNTING_ACCOUNT_TYPES = [
  "bank",
  "cash",
  "stripe",
  "paypal",
  "private",
  "other",
] as const;
export type AccountingAccountType = (typeof ACCOUNTING_ACCOUNT_TYPES)[number];

/** An account as `POST accounts` and `PATCH accounts/{id}` answer it. */
export interface AccountingAccountView {
  id: Id;
  name: string;
  type: AccountingAccountType;
  iban: string | null;
  /** What was on the account on `openingDate`, in cents. */
  openingBalance: Cents;
  openingDate: AccountingDay | null;
  /** The account of the chart, for DATEV. `null`: by type, from the settings. */
  accountCode: string | null;
  /** `false`: switched off, it takes no new movements. */
  active: boolean;
  /** The system books on it by itself (Stripe, Owner): it cannot be deleted. */
  system: boolean;
  note: string | null;
}

/** What lies with Stripe that no movement shows; `balance` is payments less refunds and fees. */
export interface AccountingStripeCollected {
  payments: Cents;
  refunds: Cents;
  fees: Cents;
  balance: Cents;
}

/** A row of `GET accounts`: the account with what is on it. */
export interface AccountingAccount extends AccountingAccountView {
  /** The opening balance plus every movement; on Stripe plus `collected.balance`. */
  balance: Cents;
  /** How many movements the account has. */
  transactions: number;
  /** How many of them are still to assign. */
  unreconciled: number;
  /** Only on the Stripe account of the system; `null` on every other. */
  collected: AccountingStripeCollected | null;
}

export interface AccountingAccountInput {
  /** 2 to 80 characters. */
  name: string;
  type: AccountingAccountType;
  /** At most 40 characters. */
  iban?: string;
  /** Cents; left out: 0. */
  openingBalance?: Cents;
  openingDate?: AccountingDay;
  /** 3 to 10 digits. */
  accountCode?: string;
  /** At most 500 characters. */
  note?: string;
}

/**
 * `PATCH accounts/{id}`: the type cannot change. `null` takes a value away;
 * an empty string counts as not sent and changes nothing.
 */
export interface AccountingAccountPatch {
  name?: string;
  iban?: string | null;
  openingBalance?: Cents;
  openingDate?: AccountingDay | null;
  accountCode?: string | null;
  active?: boolean;
  note?: string | null;
}

// --- Movements of money (7) ---------------------------------------------------

export const ACCOUNTING_TRANSACTION_TYPES = [
  "unassigned",
  "payment",
  "transfer",
  "owner_contribution",
  "owner_withdrawal",
  "tax",
  "shop_refund",
  "other",
] as const;
export type AccountingTransactionType =
  (typeof ACCOUNTING_TRANSACTION_TYPES)[number];

/** The types a person can give a movement: a transfer has its own call. */
export type AccountingTransactionEntryType = Exclude<
  AccountingTransactionType,
  "transfer"
>;

/** Left out: newest first. */
export type AccountingTransactionSort = SortParam<
  "date" | "amount" | "createdAt"
>;

/** `GET transactions`: a cursor list. */
export interface AccountingTransactionQuery extends CursorQuery {
  sort?: AccountingTransactionSort;
  accountId?: Id;
  type?: AccountingTransactionType;
  /** `false`: what is still to assign. */
  reconciled?: boolean;
  /** The payments of one document. */
  documentId?: Id;
  /** The payments of one tax obligation. */
  obligationId?: Id;
  from?: AccountingDay;
  /** Included. */
  to?: AccountingDay;
  /** Words of the counterparty or the purpose; at most 120 characters. */
  search?: string;
  /** The movements of one statement import (`importId` of its answer). */
  importId?: string;
}

/** A part of a movement and what it settles. */
export interface AccountingAllocation {
  id: Id;
  kind: "document" | "obligation";
  documentId: Id | null;
  obligationId: Id | null;
  /**
   * Cents of the document it settles, with the sign of what is to pay of
   * it: positive on a bill or a sale, negative on a credit note.
   */
  amount: Cents;
}

/** A movement of money, as the lists answer it. */
export interface AccountingTransaction {
  id: Id;
  /** `name` is `null` when the account is gone. */
  account: { id: Id; name: string | null };
  /** The day the money moved. */
  date: AccountingDay;
  /** Cents. Positive: money in. Negative: money out. */
  amount: Cents;
  type: AccountingTransactionType;
  counterparty: string | null;
  /** The purpose line. */
  reference: string | null;
  /** A payment method of the option list; its `name` is `null` when it is gone. */
  method: { id: Id; name: string | null } | null;
  /** With `shop_refund`: the number of the refund. */
  refundNumber: string | null;
  /** A transfer: the movement on the other account. */
  transferId: Id | null;
  allocations: AccountingAllocation[];
  /** Cents of the movement that settle nothing yet, with its sign. */
  unassigned: Cents;
  /** Nothing of it is left to assign, or its type needs no document. */
  reconciled: boolean;
  /** Made by the system: a document the owner paid privately. */
  automatic: boolean;
  /** It came with a statement of the bank. */
  imported: boolean;
  note: string | null;
}

/** The tax obligation an allocation pays. */
export interface AccountingAllocationObligation {
  id: Id;
  title: string;
  period: AccountingPeriodKey;
  dueDate: AccountingDay;
  /** What is to pay; negative when the tax office pays back; `null`: not known yet. */
  amount: Cents | null;
}

/** An allocation of `GET transactions/{id}`: `null` when the record is gone. */
export interface AccountingAllocationDetail extends AccountingAllocation {
  /** The list row of the document. */
  document: AccountingDocument | null;
  obligation: AccountingAllocationObligation | null;
}

/** One movement with what it pays; also the answer of every change of one. */
export interface AccountingTransactionDetail extends Omit<
  AccountingTransaction,
  "allocations"
> {
  allocations: AccountingAllocationDetail[];
}

/** An allocation names a document or a tax obligation, exactly one of the two. */
export interface AccountingAllocationInput {
  documentId?: Id;
  obligationId?: Id;
  /** Cents, never 0, with the sign of what is to pay of the document. */
  amount: Cents;
}

/** At most this many allocations on one movement. */
export const ACCOUNTING_ALLOCATIONS_MAX = 100;

export interface AccountingTransactionInput {
  accountId: Id;
  /** The day the money moved. */
  date: AccountingDay;
  /** Cents, never 0. Positive: money in. Negative: money out. */
  amount: Cents;
  /**
   * Left out: `tax` with an allocation to a tax obligation, `payment` with
   * allocations to documents, else `unassigned`.
   */
  type?: AccountingTransactionEntryType;
  /** At most 200 characters. */
  counterparty?: string;
  /** At most 500 characters. */
  reference?: string;
  /** A payment method of the option list. */
  methodId?: Id;
  /** With `shop_refund`: the number of the refund; at most 40 characters. */
  refundNumber?: string;
  /** At most 1000 characters. */
  note?: string;
  allocations?: AccountingAllocationInput[];
}

/**
 * `PATCH transactions/{id}`: what a movement is, and its texts. `null`
 * takes a text away; an empty string counts as not sent.
 */
export interface AccountingTransactionPatch {
  type?: AccountingTransactionEntryType;
  counterparty?: string | null;
  reference?: string | null;
  methodId?: Id | null;
  refundNumber?: string | null;
  note?: string | null;
}

/** `POST transactions/transfer`: between two different accounts that are on. */
export interface AccountingTransferInput {
  fromAccountId: Id;
  toAccountId: Id;
  /** Cents, positive. */
  amount: Cents;
  date: AccountingDay;
  /** At most 500 characters. */
  reference?: string;
  /** At most 1000 characters. */
  note?: string;
}

/** The two movements of a transfer: `out` is negative, `in` positive. */
export interface AccountingTransferResult {
  out: AccountingTransaction;
  in: AccountingTransaction;
}

export interface AccountingTransactionTypeSum {
  type: AccountingTransactionType;
  /** Cents that came in. */
  in: Cents;
  /** Cents that went out, as a positive number. */
  out: Cents;
  count: number;
}

/**
 * `GET transactions/summary`. Over the range: money in and out. As of now:
 * what is still to assign and what is open. It takes the date filter
 * without `period`.
 */
export interface AccountingTransactionSummary extends AccountingRangeView {
  /** Without transfers between own accounts. */
  moneyIn: Cents;
  /** Without transfers; a positive number. */
  moneyOut: Cents;
  /** Every type that moved in the range, transfers included. */
  byType: AccountingTransactionTypeSum[];
  /** Movements still to assign; `amount` adds up what is unassigned of each, without sign. */
  unreconciled: AccountingCountAmount;
  /** Bills that are approved and not paid in full. */
  payables: AccountingCountAmount;
  /** Of them, those past their due date. */
  overduePayables: AccountingCountAmount;
  /** Sales outside the shop that are not paid in full. */
  receivables: AccountingCountAmount;
}

export const ACCOUNTING_SUGGESTION_REASONS = [
  "amount",
  "invoice_number",
  "payment_reference",
  "party",
] as const;
export type AccountingSuggestionReason =
  (typeof ACCOUNTING_SUGGESTION_REASONS)[number];

/** A document a movement most likely pays. Up to five, best first. */
export interface AccountingSuggestion {
  /** The list row of the document. */
  document: AccountingDocument;
  /**
   * 30 to 120: 50 when the amount is what is open, 40 for the invoice
   * number (else 30 for the payment reference), 30 for the party.
   */
  score: number;
  reasons: AccountingSuggestionReason[];
  /** What to send as the `amount` of the allocation. */
  amount: Cents;
}

/** The largest statement the API takes: 5 MB. */
export const ACCOUNTING_STATEMENT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The two forms of a statement. The API tells them apart by what the file
 * holds, not by its name: XML (CAMT.053 or CAMT.052) when it begins with
 * `<?xml` or `<Document`, a CSV of the bank otherwise.
 */
export const ACCOUNTING_STATEMENT_FORMATS = ["csv", "xml"] as const;
export type AccountingStatementFormat =
  (typeof ACCOUNTING_STATEMENT_FORMATS)[number];

/** `POST transactions/import`. */
export interface AccountingImportResult {
  /** Filters `GET transactions` to the movements of this import. */
  importId: string;
  /** Lines the file holds. */
  lines: number;
  /** Lines that became a movement. */
  imported: number;
  /** Lines that were imported before: left out. */
  duplicates: number;
  /** Lines dated in a closed month: not imported. */
  inClosedMonths: number;
  /** Movements that were assigned to their document at once. */
  matched: number;
}

/** `POST transactions/auto-match`: how many movements were assigned. */
export interface AccountingAutoMatchResult {
  matched: number;
}

// --- Marketing (12) -----------------------------------------------------------

export const ACCOUNTING_CAMPAIGN_STATUSES = [
  "planned",
  "active",
  "paused",
  "completed",
] as const;
export type AccountingCampaignStatus =
  (typeof ACCOUNTING_CAMPAIGN_STATUSES)[number];

/** What a campaign brought in and what that cost, over a span. */
export interface AccountingMarketingPerformance {
  /** Spending without recoverable VAT. */
  spend: Cents;
  orders: number;
  /** Customers whose first paid order it was. */
  newCustomers: number;
  /** Net revenue of the attributed orders, as they ended. */
  revenue: Cents;
  productCosts: Cents;
  deliveryCosts: Cents;
  /** Packaging, payment fees and other costs of the orders. */
  otherCosts: Cents;
  /** Revenue less product, delivery and other costs, less the spending. */
  contribution: Cents;
  /** Revenue by spending, two decimals. `null` without spending. */
  roas: number | null;
  /** Cents per order. `null` without orders. */
  costPerOrder: Cents | null;
  /** Cents per new customer. `null` without new customers. */
  customerAcquisitionCost: Cents | null;
  /** Contribution by spending, percent with one decimal. `null` without spending. */
  roi: AccountingPercent | null;
  /** How many orders count by a discount code, how many by hand. */
  attribution: { discountCode: number; manual: number };
}

export interface AccountingCampaign {
  id: Id;
  name: string;
  /** A marketing channel of the settings; "Removed channel" when it is gone. */
  channel: { id: Id; name: string };
  objective: string | null;
  startDate: AccountingDay;
  endDate: AccountingDay | null;
  status: AccountingCampaignStatus;
  /** Planned spending without VAT; `null`: no budget. */
  budget: Cents | null;
  /** Everything ever booked on the campaign, whatever the range. */
  spentTotal: Cents;
  /** `budget` less `spentTotal`; `null` without a budget. */
  remainingBudget: Cents | null;
  /** Upper case. An order paid with one counts for the campaign. */
  discountCodes: string[];
  /** Orders assigned by hand. */
  orderNumbers: string[];
  notes: string | null;
  /** How many documents name the campaign; above 0 it cannot be deleted. */
  documents: number;
  /** Over the span of the answer. */
  performance: AccountingMarketingPerformance;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** `GET marketing/campaigns`: every campaign, newest start first. Not a cursor list. */
export interface AccountingCampaignQuery extends AccountingSpanQuery {
  status?: AccountingCampaignStatus;
  channelId?: Id;
}

/**
 * Without a range and without a period the figures cover everything and
 * the answer says `range: "all"`; with one it says what it covers.
 */
export type AccountingCampaignList =
  | (ListResult<AccountingCampaign> & { range: "all" })
  | (ListResult<AccountingCampaign> & AccountingSpanView);

export interface AccountingCampaignInput {
  /** 2 to 120 characters. */
  name: string;
  /** A marketing channel of the settings (`GET options/marketing_channel`). */
  channelId: Id;
  /** At most 300 characters. */
  objective?: string;
  startDate: AccountingDay;
  /** Not before `startDate`. */
  endDate?: AccountingDay;
  /** Planned spending without VAT, cents, 0 or more. */
  budget?: Cents;
  /** Left out: `planned`. */
  status?: AccountingCampaignStatus;
  /** At most 50, each at most 40 characters. A code belongs to one campaign. */
  discountCodes?: string[];
  /** At most 2000, each at most 40 characters. An order belongs to one campaign. */
  orderNumbers?: string[];
  /** At most 1000 characters. */
  notes?: string;
}

/**
 * `PATCH marketing/campaigns/{id}`. `null` takes the end, the budget, the
 * objective or the notes away; an empty string counts as not sent.
 */
export interface AccountingCampaignPatch {
  name?: string;
  channelId?: Id;
  objective?: string | null;
  startDate?: AccountingDay;
  endDate?: AccountingDay | null;
  budget?: Cents | null;
  status?: AccountingCampaignStatus;
  /** Replaces the list. */
  discountCodes?: string[];
  /** Replaces the list. */
  orderNumbers?: string[];
  notes?: string | null;
}

/** The campaigns of one channel together. */
export interface AccountingMarketingChannelRow extends AccountingMarketingPerformance {
  channelId: Id;
  name: string;
  /** How many campaigns. */
  campaigns: number;
}

export interface AccountingMarketingCampaignRow extends AccountingMarketingPerformance {
  id: Id;
  name: string;
  /** The name of the channel. */
  channel: string;
  status: AccountingCampaignStatus;
  budget: Cents | null;
  remainingBudget: Cents | null;
}

/**
 * `GET marketing/overview`. Amounts are cents without recoverable VAT.
 * Sent without any date filter, `expenditure` covers the last 30 days while
 * the figures of the campaigns cover everything: always send a range or a
 * period.
 */
export interface AccountingMarketingOverview extends AccountingSpanView {
  /** Everything booked as marketing in the span, with or without a campaign. */
  expenditure: Cents;
  /** The same over the span before. */
  previousExpenditure: Cents;
  /** Of `expenditure`, what names no campaign. */
  withoutCampaign: Cents;
  /** The budgets of the campaigns that have one. */
  plannedBudget: Cents;
  remainingBudget: Cents;
  /** How many campaigns, and how many in each status. */
  campaigns: { total: number } & Record<AccountingCampaignStatus, number>;
  /** Every campaign together. */
  performance: AccountingMarketingPerformance;
  /** The shop keeps no UTM parameters with an order: that way is not available. */
  attribution: {
    utm: { available: false };
    discountCode: number;
    manual: number;
  };
  byChannel: AccountingMarketingChannelRow[];
  byCampaign: AccountingMarketingCampaignRow[];
  /** Oldest month first. */
  byMonth: { month: AccountingMonth; amount: Cents }[];
  /** Oldest day first; only days with spending. */
  byDay: { date: AccountingDay; amount: Cents }[];
}

// --- Inventory (13) -----------------------------------------------------------

/** One pack size in stock. */
export interface AccountingInventoryItem {
  productId: Id;
  variantId: Id;
  sku: string;
  /** The English name of the product. */
  name: string;
  /** "500 g" */
  pack: string;
  brand: string | null;
  /** Units in stock. */
  quantity: number;
  /** The buying price of one pack, cents; may have decimals. `null`: unknown. */
  unitCost: number | null;
  /** Quantity times buying price, whole cents; 0 without a buying price. */
  value: Cents;
}

/** The stock of now. */
export interface AccountingInventoryCurrent {
  asOf: AccountingDay;
  valuation: "buying_price";
  /** Whose the stock is, by the setting `inventoryOwnership`. */
  ownership: "supplier" | "own";
  /** Pack sizes in stock. */
  skus: number;
  units: number;
  value: Cents;
  /** Pack sizes in stock without a buying price: they count as 0. */
  withoutCost: number;
  /** `value` when the stock is the business's own, else 0. */
  ownValue: Cents;
  /** `value` when the stock lies with the fulfilment supplier, else 0. */
  supplierValue: Cents;
  items: AccountingInventoryItem[];
}

/** Units, and their value at today's buying price. */
export interface AccountingInventoryUnits {
  units: number;
  value: Cents;
}

export interface AccountingInventoryReasonRow extends AccountingInventoryUnits {
  reason: StockMovementReason;
  /** How many changes of the stock. */
  movements: number;
}

/** How the stock moved over the span. */
export interface AccountingInventoryMovement {
  /** Units that came in: restocks and imports. */
  received: AccountingInventoryUnits;
  /** Units that left with orders, less what came back; positive when more left. */
  sold: AccountingInventoryUnits;
  /** Corrections of the count; with their sign. */
  adjustments: AccountingInventoryUnits;
  /** Not recorded by the shop: always `null`. */
  damaged: null;
  /** Not recorded by the shop: always `null`. */
  expired: null;
  /** Every reason of the stock ledger, also those without a change; units with their sign. */
  byReason: AccountingInventoryReasonRow[];
}

/** An inventory that was taken, as the cost of goods names it. */
export interface AccountingInventoryCount {
  date: AccountingDay;
  value: Cents;
}

/** Both ways of the cost of goods side by side. */
export interface AccountingInventoryCostOfGoods {
  /** The way the settings chose. */
  method: "order_costs" | "inventory_change";
  /** The last inventory taken before the span; `null`: none. */
  opening: AccountingInventoryCount | null;
  /** Goods bought in the span. */
  purchases: Cents;
  /** The last inventory taken up to the end of the span; `null`: none. */
  closing: AccountingInventoryCount | null;
  /** Opening plus purchases less closing; `null` without two inventories. */
  byInventoryChange: Cents | null;
  /** What the orders of the span kept as the buying price of their goods. */
  byOrderCosts: Cents;
}

/** `GET inventory`. */
export interface AccountingInventory extends AccountingSpanView {
  current: AccountingInventoryCurrent;
  movement: AccountingInventoryMovement;
  costOfGoods: AccountingInventoryCostOfGoods;
}

/** An inventory that was taken (an Inventur), without its rows. */
export interface AccountingInventorySnapshot {
  id: Id;
  /** The day it was taken. */
  date: AccountingDay;
  label: string;
  /** Whose the stock was, by the setting of that day. */
  ownership: "supplier" | "own";
  units: number;
  value: Cents;
  /** Pack sizes whose buying price was unknown: they count as 0. */
  withoutCost: number;
  note: string | null;
  /** The id of the admin who took it; the API answers no name. */
  createdBy: Id | null;
  createdAt: IsoDateTime;
}

/** `GET inventory/snapshots/{id}` and the answer of taking one. */
export interface AccountingInventorySnapshotDetail extends AccountingInventorySnapshot {
  items: AccountingInventoryItem[];
}

/** `POST inventory/snapshots`: always the stock of now. */
export interface AccountingInventorySnapshotInput {
  /** At most 120 characters. Left out: "Inventory" and the day. */
  label?: string;
  /** At most 1000 characters. */
  note?: string;
}
