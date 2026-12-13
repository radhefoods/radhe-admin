// Section 38: Tax & Accounting, the screens with figures, the taxes, the
// monthly closing and the reports (docs/reference/backend/tax-accounting.md,
// sections 4, 8 to 11 and 14 to 16). Typed from the source of the API
// (radhe-api, src/modules/accounting: reports, tax, closing, ledger).
// Every figure is worked out by the API; the panel adds nothing up.
// `null` means "not known": the panel shows a dash, never 0.

import type {
  AccountingAmounts,
  AccountingComparison,
  AccountingCountAmount,
  AccountingDay,
  AccountingMonth,
  AccountingPercent,
  AccountingPeriodKey,
  AccountingSpanQuery,
  AccountingSpanView,
} from "./accounting-common";
import type { AccountingDocument } from "./accounting-documents";
import type {
  AccountingAccountType,
  AccountingSalesChannel,
} from "./accounting-money";
import type {
  AccountingClassification,
  AccountingCostOfGoodsMethod,
  AccountingTreatment,
  AccountingVatFilingFrequency,
  AccountingVatMethod,
} from "./accounting-setup";
import type {
  Cents,
  CursorQuery,
  CursorResult,
  Id,
  IsoDateTime,
  ListResult,
  VatRate,
} from "./common";
import type { RefundMethod, RefundReason, RefundStatus } from "./payments";

// --- What the figure screens share -------------------------------------------

/** The sums of a group of expense entries. */
export interface AccountingExpenseSums extends AccountingAmounts {
  /** What counts as cost: net plus the VAT that cannot be deducted. */
  amount: Cents;
  deductibleVat: Cents;
  nonDeductibleVat: Cents;
  reverseChargeVat: Cents;
  /** How many entries. */
  count: number;
}

export interface AccountingExpenseSubcategoryRow extends AccountingExpenseSums {
  /** `null`: booked without a subcategory ("Without subcategory"). */
  subcategoryId: Id | null;
  name: string;
}

/** Spending under one category of the settings, with its subcategories. */
export interface AccountingExpenseCategoryRow extends AccountingExpenseSums {
  /** `null`: booked by an order itself (cost of goods, payment fees) or without a category. */
  categoryId: Id | null;
  name: string;
  classification: AccountingClassification;
  /** Largest `amount` first. */
  subcategories: AccountingExpenseSubcategoryRow[];
}

/** Spending with one supplier. */
export interface AccountingExpenseSupplierRow extends AccountingExpenseSums {
  /** What `party` of `GET entries` takes; `null`: without a supplier. */
  partyKey: string | null;
  name: string;
}

/** A category with one amount (dashboard cards, cash flow). */
export interface AccountingCategoryAmount {
  categoryId: Id | null;
  name: string;
  classification: AccountingClassification;
  amount: Cents;
}

/** An account with what is on it. */
export interface AccountingPositionAccount {
  id: Id;
  name: string;
  type: AccountingAccountType;
  balance: Cents;
}

// --- Tax obligations (the tax calendar) --------------------------------------

export const ACCOUNTING_OBLIGATION_TYPES = [
  "vat_advance",
  "vat_annual",
  "trade_tax_prepayment",
  "trade_tax_annual",
  "income_tax_prepayment",
  "income_tax_annual",
  "euer",
  "other",
] as const;
export type AccountingObligationType =
  (typeof ACCOUNTING_OBLIGATION_TYPES)[number];

/** open: to do. filed: the return is handed in. done: nothing is left to do. */
export const ACCOUNTING_OBLIGATION_STATUSES = [
  "open",
  "filed",
  "done",
] as const;
export type AccountingObligationStatus =
  (typeof ACCOUNTING_OBLIGATION_STATUSES)[number];

/** Worked out by the API from the status, the deadline and what was paid. */
export const ACCOUNTING_OBLIGATION_STATES = [
  "upcoming",
  "due_soon",
  "overdue",
  "filed",
  "done",
] as const;
export type AccountingObligationState =
  (typeof ACCOUNTING_OBLIGATION_STATES)[number];

/** The tax an obligation is about, by its type. */
export const ACCOUNTING_TAX_GROUPS = [
  "vat",
  "trade_tax",
  "income_tax",
  "other",
] as const;
export type AccountingTaxGroup = (typeof ACCOUNTING_TAX_GROUPS)[number];

/** system: put on the calendar from the settings. manual: entered by a person. */
export type AccountingObligationSource = "system" | "manual";

/** Something the tax office expects by a day: a return, a payment. */
export interface AccountingTaxObligation {
  id: Id;
  type: AccountingObligationType;
  tax: AccountingTaxGroup;
  /** What it is for. */
  period: AccountingPeriodKey;
  title: string;
  dueDate: AccountingDay;
  /** Days until the deadline; negative once it has passed. */
  daysLeft: number;
  /** To pay; negative when the tax office pays back. `null`: not known yet. */
  amount: Cents | null;
  /** From the money movements allocated to it; negative: paid back. */
  paid: Cents;
  /** `null` while `amount` is not known. */
  outstanding: Cents | null;
  lastPaidAt: IsoDateTime | null;
  status: AccountingObligationStatus;
  state: AccountingObligationState;
  filedAt: IsoDateTime | null;
  source: AccountingObligationSource;
  note: string | null;
}

/** `year` reads `2026`; left out: the year that is running. */
export interface AccountingTaxYearQuery {
  year?: number;
}

export interface AccountingTaxCalendarQuery extends AccountingTaxYearQuery {
  type?: AccountingObligationType;
}

/** The obligations whose period lies in the year, earliest deadline first. */
export interface AccountingTaxCalendar extends ListResult<AccountingTaxObligation> {
  year: number;
}

/** `POST tax-calendar`: the API takes every type. */
export interface AccountingObligationInput {
  type: AccountingObligationType;
  period: AccountingPeriodKey;
  /** 2 to 160 characters. */
  title: string;
  dueDate: AccountingDay;
  /** To pay; negative when the tax office pays back. */
  amount?: Cents;
  /** Up to 1000 characters. */
  note?: string;
}

/** `PATCH tax-calendar/{id}`: any of them. */
export interface AccountingObligationPatch {
  /** Counts only for an obligation entered by hand. */
  title?: string;
  /** A deadline the tax office extended. */
  dueDate?: AccountingDay;
  /** As the return or the notice states it; `null` takes it away. */
  amount?: Cents | null;
  status?: AccountingObligationStatus;
  /** An empty note counts as not sent. */
  note?: string;
}

// --- Dashboard ----------------------------------------------------------------

/** The cost of goods of a span, and how it was worked out. */
export interface AccountingProfitLossCostOfGoods {
  method: AccountingCostOfGoodsMethod;
  amount: Cents;
  /** `inventory_change`: the two inventories it was worked out from. */
  opening: { date: AccountingDay; value: Cents } | null;
  closing: { date: AccountingDay; value: Cents } | null;
  /** True: `inventory_change` is set, the inventories are missing, the order costs were used. */
  fallback: boolean;
}

export interface AccountingDashboardPerformance {
  grossSales: AccountingComparison;
  netSales: AccountingComparison;
  /** Without VAT. */
  deliveryRevenue: Cents;
  /** What discount codes and coins took off, VAT included. */
  discounts: Cents;
  /** Refunds paid in the span, VAT included. */
  refunds: Cents;
  /** Goods bought in the span: shown for comparison, not a cost by itself. */
  productPurchases: Cents;
  costOfGoods: AccountingProfitLossCostOfGoods;
  grossProfit: AccountingComparison;
  // Sums by classification.
  deliveryCosts: Cents;
  supplierServiceCosts: Cents;
  packagingCosts: Cents;
  marketingExpenses: Cents;
  paymentFees: Cents;
  labourCosts: Cents;
  otherExpenses: Cents;
  /** Every category with spending in the span, as the settings name them. */
  expenseCategories: AccountingCategoryAmount[];
  operatingExpenses: AccountingComparison;
  operatingProfit: AccountingComparison;
  /** `null`: no revenue. */
  margin: AccountingPercent | null;
  previousMargin: AccountingPercent | null;
  /** Of the year: the profit of the tax accounts less the estimated Gewerbesteuer. */
  profitAfterTradeTax: Cents;
}

export interface AccountingDashboardVat {
  /** ist: output VAT counts when the money arrives. soll: when the invoice is issued. */
  method: AccountingVatMethod;
  outputVat: Cents;
  outputVatReduced: Cents;
  outputVatStandard: Cents;
  inputVat: Cents;
  inputVatReduced: Cents;
  inputVatStandard: Cents;
  /** Zahllast; negative: a refund to expect. */
  payable: Cents;
  refundExpected: Cents;
  /** Money that moved to the tax office in the span. */
  paid: Cents;
  refundsReceived: Cents;
  /** The VAT period that is running. */
  currentPeriod: {
    key: AccountingPeriodKey;
    payable: Cents;
    paid: Cents;
    outstanding: Cents;
  };
}

/** The levels of the Freibetrag at which the owner is told. */
export const ACCOUNTING_ALLOWANCE_ALERTS = [75, 90, 100] as const;
export type AccountingAllowanceAlert =
  (typeof ACCOUNTING_ALLOWANCE_ALERTS)[number];

/** The estimate of the year, whatever the date filter. */
export interface AccountingDashboardTradeTax {
  year: number;
  profit: Cents;
  tradeIncome: Cents;
  allowance: Cents;
  usedAllowance: Cents;
  remainingAllowance: Cents;
  /** `null`: the Freibetrag of the settings is 0. */
  utilization: AccountingPercent | null;
  /** The highest level that is reached. */
  alert: AccountingAllowanceAlert | null;
  tax: Cents;
  /** The forecast for the whole year (`yearEnd.tax` of `GET trade-tax`). */
  yearEndTax: Cents | null;
  paid: Cents;
  outstanding: Cents;
  profitAfterTax: Cents;
}

/** The financial position of now, whatever the span. */
export interface AccountingDashboardPosition {
  asOf: AccountingDay;
  /** Bank, cash and other funds. */
  availableFunds: Cents;
  bank: Cents;
  cash: Cents;
  otherFunds: Cents;
  /** What Stripe and PayPal hold and have not paid out. */
  pendingPayouts: Cents;
  accounts: AccountingPositionAccount[];
  supplierPayables: AccountingCountAmount;
  expensePayables: AccountingCountAmount;
  payables: AccountingCountAmount;
  overduePayables: AccountingCountAmount;
  receivables: AccountingCountAmount;
  upcomingTaxes: {
    /** Of the next 90 days and overdue ones; only amounts that are known. */
    amount: Cents;
    items: AccountingTaxObligation[];
  };
  /** Everything known that is to pay: bills and taxes. */
  commitments: Cents;
  afterCommitments: Cents;
}

export interface AccountingAnalysisPoint {
  /** A day `YYYY-MM-DD` or a month `YYYY-MM`, by `bucket`. */
  key: string;
  revenue: Cents;
  costOfGoods: Cents;
  operatingExpenses: Cents;
  profit: Cents;
  marketing: Cents;
  deliveryCosts: Cents;
  supplierCosts: Cents;
  outputVat: Cents;
  inputVat: Cents;
  cashIn: Cents;
  cashOut: Cents;
}

/** The developments of a span: per day up to 31 days, per month beyond. */
export interface AccountingDashboardAnalysis {
  bucket: "day" | "month";
  series: AccountingAnalysisPoint[];
}

export const ACCOUNTING_NOTIFICATION_SEVERITIES = [
  "danger",
  "warning",
  "info",
] as const;
export type AccountingNotificationSeverity =
  (typeof ACCOUNTING_NOTIFICATION_SEVERITIES)[number];

/** The notifications the API writes today; `key` itself is free text. */
export const ACCOUNTING_NOTIFICATION_KEYS = [
  "overdue_payments",
  "overdue_tax_deadlines",
  "upcoming_tax_deadlines",
  "failed_processing",
  "incorrect_calculations",
  "pending_review",
  "needs_correction",
  "missing_purchase_invoices",
  "unmatched_transactions",
  "missing_documents",
  "upcoming_payments",
  "incomplete_periods",
  "permission_requests",
  "trade_tax_allowance",
] as const;
export type AccountingNotificationKey =
  (typeof ACCOUNTING_NOTIFICATION_KEYS)[number];

/** The sections a notification leads to today; `section` itself is free text. */
export const ACCOUNTING_NOTIFICATION_SECTIONS = [
  "documents",
  "transactions",
  "tax-calendar",
  "trade-tax",
  "periods",
  "access",
] as const;
export type AccountingNotificationSection =
  (typeof ACCOUNTING_NOTIFICATION_SECTIONS)[number];

/**
 * Where the records behind a notification are. `filter` is the query of the
 * list of that section, every value text: for `documents` `status`, or
 * `direction`, `paymentStatus` and `dueBefore`; for `transactions`
 * `reconciled`. Absent when the section is opened as it is.
 */
export interface AccountingNotificationLink {
  section: string;
  filter?: Record<string, string>;
}

export interface AccountingNotification {
  key: string;
  severity: AccountingNotificationSeverity;
  /** Never 0: a notification without records is not sent. */
  count: number;
  /** English, ready to show. */
  message: string;
  link: AccountingNotificationLink;
}

export interface AccountingDashboard extends AccountingSpanView {
  performance: AccountingDashboardPerformance;
  vat: AccountingDashboardVat;
  tradeTax: AccountingDashboardTradeTax;
  position: AccountingDashboardPosition;
  /** As `GET notifications`: most pressing first. */
  notifications: AccountingNotification[];
  analysis: AccountingDashboardAnalysis;
}

// --- The entries behind a figure ---------------------------------------------

/** accrual: by invoice date. cash: by the day the money moved. */
export const ACCOUNTING_ENTRY_BASES = ["accrual", "cash"] as const;
export type AccountingEntryBasis = (typeof ACCOUNTING_ENTRY_BASES)[number];

export const ACCOUNTING_ENTRY_SIDES = ["income", "expense"] as const;
export type AccountingEntrySide = (typeof ACCOUNTING_ENTRY_SIDES)[number];

/** What an income entry is. An expense entry carries a classification. */
export const ACCOUNTING_ENTRY_INCOME_KINDS = [
  "product_sales",
  "delivery_revenue",
  "other_revenue",
] as const;
export type AccountingEntryIncomeKind =
  (typeof ACCOUNTING_ENTRY_INCOME_KINDS)[number];

export type AccountingEntryKind =
  AccountingEntryIncomeKind | AccountingClassification;

/**
 * invoice, credit_note: of the shop. refund: a refund that was paid. order:
 * an order itself (its payment fee, the cost of its goods). document: an
 * uploaded document that was approved.
 */
export const ACCOUNTING_ENTRY_SOURCE_TYPES = [
  "invoice",
  "credit_note",
  "refund",
  "order",
  "document",
] as const;
export type AccountingEntrySourceType =
  (typeof ACCOUNTING_ENTRY_SOURCE_TYPES)[number];

export interface AccountingEntrySource {
  type: AccountingEntrySourceType;
  id: Id;
  /** As people name it: an invoice number, a document reference, an order number. */
  number: string;
}

/** One amount of the books. */
export interface AccountingEntry {
  id: Id;
  basis: AccountingEntryBasis;
  side: AccountingEntrySide;
  kind: AccountingEntryKind;
  /** The moment it counts on its basis. */
  date: IsoDateTime;
  /** The moment its VAT counts. */
  vatDate: IsoDateTime;
  /** Set when its own month was closed and it went into the first open one. */
  originalDate: IsoDateTime | null;
  /** The month of `date`. */
  month: AccountingMonth;
  // A correction (a credit note, a refund) is negative.
  net: Cents;
  vat: Cents;
  gross: Cents;
  /** What counts for the profit: net, plus the VAT that cannot be deducted. */
  amount: Cents;
  vatRate: VatRate;
  treatment: AccountingTreatment;
  deductibleVat: Cents;
  reverseChargeVat: Cents;
  categoryId: Id | null;
  subcategoryId: Id | null;
  /** The account of the chart, as the category stated it when this was booked. */
  accountCode: string | null;
  campaignId: Id | null;
  /** Income: where it was sold. */
  channel: AccountingSalesChannel | null;
  /** The name of the supplier, or of the customer of a sale outside the shop. */
  party: string | null;
  source: AccountingEntrySource;
  orderId: Id | null;
  orderNumber: string | null;
  description: string;
  /** Always false in `GET entries`: entries that were taken back are left out. */
  voided: boolean;
  /** The names as they read today; `null` when there is none to name. */
  category: string | null;
  subcategory: string | null;
}

/** The sums of every entry under the filters, not of the page. */
export interface AccountingEntrySums extends AccountingAmounts {
  amount: Cents;
  deductibleVat: Cents;
  reverseChargeVat: Cents;
  count: number;
}

/**
 * `GET entries`. Without `range`, `from`, `to` and `period`: every entry.
 * `limit` is 1 to 200, left out 50.
 */
export interface AccountingEntryQuery extends AccountingSpanQuery, CursorQuery {
  /** Left out: `accrual`. */
  basis?: AccountingEntryBasis;
  side?: AccountingEntrySide;
  /** One kind or several, separated by commas: `product_sales,delivery_revenue`. */
  kind?: string;
  categoryId?: Id;
  subcategoryId?: Id;
  campaignId?: Id;
  /** The `partyKey` of a supplier, as the summaries give it. */
  party?: string;
  channel?: AccountingSalesChannel;
  vatRate?: VatRate;
  sourceType?: AccountingEntrySourceType;
  /** The invoice, document or order the entries come from. */
  sourceId?: Id;
  /** `vatDate`: the span is of the day the VAT counts. Left out: `date`. */
  by?: "date" | "vatDate";
}

/**
 * A cursor list, newest first. What the span covers is answered only when
 * the query named one.
 */
export interface AccountingEntryList
  extends CursorResult<AccountingEntry>, Partial<AccountingSpanView> {
  totals: AccountingEntrySums;
}

// --- Profit & Loss -------------------------------------------------------------

export const ACCOUNTING_PROFIT_LOSS_VIEWS = ["management", "tax"] as const;
export type AccountingProfitLossView =
  (typeof ACCOUNTING_PROFIT_LOSS_VIEWS)[number];

/** Left out: `management`. */
export interface AccountingProfitLossQuery extends AccountingSpanQuery {
  view?: AccountingProfitLossView;
}

export interface AccountingRevenueByChannel extends AccountingAmounts {
  /** `none`: income without a channel. */
  channel: AccountingSalesChannel | "none";
}

export interface AccountingRevenue {
  productSales: AccountingAmounts;
  deliveryRevenue: AccountingAmounts;
  otherRevenue: AccountingAmounts;
  total: AccountingAmounts;
  /** Contained in the figures above, negative: credit notes (accrual) or refunds (cash). */
  corrections: AccountingAmounts;
  byChannel: AccountingRevenueByChannel[];
}

export interface AccountingExpenseGroup {
  total: Cents;
  categories: AccountingExpenseCategoryRow[];
}

/** The management view without its span: also what a closed month keeps. */
export interface AccountingProfitLossManagementFigures {
  view: "management";
  basis: "accrual";
  revenue: AccountingRevenue;
  netRevenue: Cents;
  costOfGoods: AccountingProfitLossCostOfGoods;
  /** Goods bought in the span: shown for comparison, not a cost by itself. */
  productPurchases: Cents;
  grossProfit: Cents;
  /** `null`: no revenue. */
  grossMargin: AccountingPercent | null;
  operatingExpenses: AccountingExpenseGroup;
  /** Equipment and other assets: not an expense of the span. */
  investments: AccountingExpenseGroup;
  operatingProfit: Cents;
  /** `null`: no revenue. */
  margin: AccountingPercent | null;
}

/**
 * What a Profit & Loss or a cash flow covers. Their `previous` holds the
 * figures of the span before, so the days of that span are not answered.
 */
export type AccountingSpanViewWithoutPrevious = Omit<
  AccountingSpanView,
  "previous"
>;

/** `GET profit-loss?view=management`: by invoice date. */
export interface AccountingProfitLossManagement
  extends
    AccountingSpanViewWithoutPrevious,
    AccountingProfitLossManagementFigures {
  /** The figures of the span before. */
  previous: {
    netRevenue: Cents;
    costOfGoods: Cents;
    grossProfit: Cents;
    operatingExpenses: Cents;
    operatingProfit: Cents;
    margin: AccountingPercent | null;
    categories: Array<{ categoryId: Id | null; name: string; amount: Cents }>;
  };
  series: AccountingDashboardAnalysis;
}

/** The tax view without its span: also what a closed month keeps. */
export interface AccountingProfitLossTaxFigures {
  view: "tax";
  /** euer: by the day the money moved. guv: balance-sheet accounting, by invoice. */
  method: "euer" | "guv";
  basis: "cash" | "accrual";
  income: {
    sales: Cents;
    vatCollected: Cents;
    vatRefunds: Cents;
    total: Cents;
  };
  expenses: {
    goods: Cents;
    operating: AccountingExpenseGroup;
    inputVatPaid: Cents;
    vatPaid: Cents;
    total: Cents;
  };
  /** Not deducted: their depreciation is the tax adviser's. */
  assetPurchases: Cents;
  profit: Cents;
}

/** `GET profit-loss?view=tax`: the profit as the tax accounts count it. */
export interface AccountingProfitLossTax
  extends AccountingSpanViewWithoutPrevious, AccountingProfitLossTaxFigures {
  /** The figures of the span before. */
  previous: { income: Cents; expenses: Cents; profit: Cents };
  /** Of the year the span ends in. Gewerbesteuer is no expense of the tax profit. */
  tradeTax: { year: number; tax: Cents; profitAfterTax: Cents };
}

export type AccountingProfitLoss =
  AccountingProfitLossManagement | AccountingProfitLossTax;

// --- Profitability -------------------------------------------------------------

export const ACCOUNTING_PROFITABILITY_GROUPS = [
  "product",
  "category",
  "brand",
] as const;
export type AccountingProfitabilityGroup =
  (typeof ACCOUNTING_PROFITABILITY_GROUPS)[number];

/** Left out: `product`. */
export interface AccountingProfitabilityQuery extends AccountingSpanQuery {
  by?: AccountingProfitabilityGroup;
}

export interface AccountingProfitabilityRow {
  /** The SKU, the id of the shop category, or the brand (empty: without brand). */
  key: string;
  /** English. */
  name: string;
  /** By product: the pack size, "1 kg". Otherwise `null`. */
  detail: string | null;
  units: number;
  /** Without VAT. */
  revenue: Cents;
  cost: Cents;
  profit: Cents;
  /** `null`: no revenue. */
  margin: AccountingPercent | null;
  /** Units whose buying price is not known: their cost counts as zero. */
  unitsWithoutCost: number;
}

/** The goods of the paid orders of the span; largest profit first. */
export interface AccountingProfitability extends AccountingSpanView {
  by: AccountingProfitabilityGroup;
  /** How many orders. */
  orders: number;
  totals: { units: number; revenue: Cents; cost: Cents; profit: Cents };
  items: AccountingProfitabilityRow[];
}

// --- The summaries of the sections ---------------------------------------------

/** The sections the summaries answer. `purchases/summary` says `supplier`. */
export type AccountingCostSection =
  "expenses" | "packaging" | "delivery" | "supplier";

export interface AccountingCostTotals extends AccountingAmounts {
  amount: Cents;
  deductibleVat: Cents;
  nonDeductibleVat: Cents;
  count: number;
}

/** `GET expenses/summary` and `GET costs/packaging`; the base of the others. */
export interface AccountingCostSummary extends AccountingSpanView {
  section: AccountingCostSection;
  /** By invoice date. */
  totals: AccountingCostTotals;
  previousTotals: AccountingCostTotals;
  /** What was paid in the span, by the day the money moved; VAT included. */
  paid: Cents;
  categories: AccountingExpenseCategoryRow[];
  /** Largest `amount` first. */
  suppliers: AccountingExpenseSupplierRow[];
  /** As of now, whatever the span: approved and not paid in full. */
  outstanding: AccountingCountAmount;
  overdue: AccountingCountAmount;
  /** How many documents of the span, by invoice date. */
  byPaymentStatus: Array<{
    status: "unpaid" | "partial" | "paid";
    count: number;
  }>;
  /** How many documents of the span were paid privately. */
  paidPrivately: number;
  /** How many documents of the span are marked as recurring. */
  recurring: number;
}

/** `GET costs/delivery`: what customers paid for delivery against the carriers. */
export interface AccountingDeliveryCosts extends AccountingCostSummary {
  revenue: AccountingAmounts;
  previousRevenue: AccountingAmounts;
  /** Invoices of the shop without a delivery charge. */
  freeDeliveryOrders: number;
  /** Net delivery revenue less the delivery costs. */
  profit: Cents;
  /** Umsatzsteuer on delivery charges less the deductible Vorsteuer of the carriers. */
  vatBalance: Cents;
}

/** `GET costs/supplier` and `GET purchases/summary`: one and the same answer. */
export interface AccountingSupplierCosts extends AccountingCostSummary {
  /** Goods on supplier invoices of the span. */
  purchases: Cents;
  /** Goods of the orders sold in the span, at the buying price each order kept. */
  fulfilledPurchases: Cents;
  serviceCharges: Cents;
  /** Goods sold for which no supplier invoice is booked yet; never below zero. */
  notInvoiced: Cents;
}

// --- Refunds & Credit Notes ----------------------------------------------------

/** A credit note of the shop. */
export interface AccountingCreditNoteItem {
  type: "credit_note";
  id: Id;
  number: string;
  date: IsoDateTime;
  orderId: Id;
  orderNumber: string;
  /** The invoice it corrects. */
  invoiceNumber: string | null;
  /** VAT included. */
  amount: Cents;
  net: Cents;
  vat: Cents;
}

/** A refund of the shop. */
export interface AccountingRefundItem {
  type: "refund";
  id: Id;
  number: string;
  /** The moment it was paid; `null` while it is open. */
  date: IsoDateTime | null;
  orderId: Id;
  orderNumber: string | null;
  amount: Cents;
  status: RefundStatus;
  method: RefundMethod;
  reason: RefundReason;
}

export interface AccountingRefunds extends AccountingSpanView {
  /** At most 500 are read. */
  customerCreditNotes: AccountingAmounts & { count: number };
  refundsPaid: AccountingCountAmount & {
    /** Always both methods. */
    byMethod: Array<AccountingCountAmount & { method: RefundMethod }>;
    /** Only the reasons that occur. */
    byReason: Array<AccountingCountAmount & { reason: RefundReason }>;
  };
  /** As of now: promised and not paid, or failed. */
  refundsOpen: AccountingCountAmount;
  cancelledOrders: number;
  /** Returns whose goods went back on the shelf. */
  returnsRestocked: number;
  supplierCreditNotes: { count: number; gross: Cents };
  /** The shop records no chargebacks of their own: always `null`. */
  chargebacks: null;
  /** The credit notes and the paid refunds of the span, newest first. */
  items: Array<AccountingCreditNoteItem | AccountingRefundItem>;
  /** The refunds that are open, as of now. */
  open: AccountingRefundItem[];
  /** The approved credit notes of suppliers in the span, as rows of the documents list. */
  supplierCreditNoteItems: AccountingDocument[];
}

// --- Cash flow -----------------------------------------------------------------

/** The cash flow of a span without its span: also what a closed month keeps. */
export interface AccountingCashFlowFigures {
  opening: Cents;
  inflows: {
    customerPayments: Cents;
    taxRefunds: Cents;
    ownerContributions: Cents;
    other: Cents;
    unassigned: Cents;
    total: Cents;
  };
  outflows: {
    /** What was paid of documents, by what they are; largest first. */
    byCategory: AccountingCategoryAmount[];
    refunds: Cents;
    taxPayments: Cents;
    ownerWithdrawals: Cents;
    other: Cents;
    unassigned: Cents;
    total: Cents;
  };
  net: Cents;
  closing: Cents;
  /** closing - opening - net. Anything but 0: a movement is missing. */
  unexplained: Cents;
  /** The business accounts at the end of the span (never `private`). */
  accounts: AccountingPositionAccount[];
}

export interface AccountingCashFlowDay {
  date: AccountingDay;
  in: Cents;
  out: Cents;
  net: Cents;
}

export interface AccountingForecastHorizon {
  /** 30, 60 or 90. */
  days: number;
  until: AccountingDay;
  expectedIn: { receivables: Cents; payouts: Cents; total: Cents };
  expectedOut: { bills: Cents; taxes: Cents; total: Cents };
  projected: Cents;
}

/** Expected, not actual: open documents and taxes, not sales to come. */
export interface AccountingForecast {
  asOf: AccountingDay;
  forecast: true;
  /** The funds available now. */
  start: Cents;
  horizons: AccountingForecastHorizon[];
}

export interface AccountingCashFlow
  extends AccountingSpanViewWithoutPrevious, AccountingCashFlowFigures {
  /** The figures of the span before. */
  previous: { inflows: Cents; outflows: Cents; net: Cents };
  /** Only days with movements. */
  byDay: AccountingCashFlowDay[];
  /** As of now, whatever the span. */
  position: AccountingDashboardPosition;
  forecast: AccountingForecast;
}

// --- VAT / Umsatzsteuer --------------------------------------------------------

/** Left out: the period that is running by the filing rhythm of the settings. */
export interface AccountingVatQuery {
  period?: AccountingPeriodKey;
}

export interface AccountingVatOutputRate extends AccountingAmounts {
  vatRate: VatRate;
}

export interface AccountingVatInputRate {
  vatRate: VatRate;
  net: Cents;
  vat: Cents;
  deductibleVat: Cents;
}

export interface AccountingVatInputCategory {
  categoryId: Id | null;
  name: string;
  classification: AccountingClassification;
  net: Cents;
  vat: Cents;
  deductibleVat: Cents;
  nonDeductibleVat: Cents;
}

/** Umsatzsteuer, Vorsteuer and the Zahllast: also what a closed month keeps. */
export interface AccountingVatFigures {
  /** How the output VAT was counted: by payment (`ist`) or by invoice (`soll`). */
  method: AccountingVatMethod;
  output: {
    byRate: AccountingVatOutputRate[];
    /** The part on delivery charges. */
    delivery: AccountingAmounts;
    /** Contained above, negative: credit notes and refunds. */
    corrections: AccountingAmounts;
    /** VAT the business owes on services bought under reverse charge. */
    reverseCharge: Cents;
    net: Cents;
    /** Umsatzsteuer, reverse charge included. */
    total: Cents;
  };
  input: {
    byRate: AccountingVatInputRate[];
    byCategory: AccountingVatInputCategory[];
    // Deductible Vorsteuer by section.
    purchases: Cents;
    delivery: Cents;
    supplierServices: Cents;
    packaging: Cents;
    marketing: Cents;
    /** The deductible half of reverse charge. */
    reverseCharge: Cents;
    /** VAT on invoices that cannot be deducted: it is part of the cost. */
    nonDeductible: Cents;
    partiallyDeductible: { vat: Cents; deductibleVat: Cents };
    /** Contained above, negative: supplier credit notes. */
    corrections: Cents;
    /** Deductible Vorsteuer. */
    total: Cents;
  };
  /** Zahllast. Negative: a Vorsteuerüberhang the tax office pays back. */
  payable: Cents;
  refundExpected: Cents;
}

export interface AccountingVatPeriod {
  key: AccountingPeriodKey;
  kind: "month" | "quarter" | "year";
  from: AccountingDay;
  to: AccountingDay;
}

export interface AccountingVatSettlement {
  /** Zahllast of the period; negative is a refund to expect. */
  payable: Cents;
  paid: Cents;
  refunded: Cents;
  /** What is left to pay; negative: left to receive. */
  outstanding: Cents;
}

/** `GET vat`: a calendar period, never a rolling range. */
export interface AccountingVat extends AccountingVatFigures {
  period: AccountingVatPeriod;
  settlement: AccountingVatSettlement;
  /** The VAT returns of the period and of the periods inside it. */
  obligations: AccountingTaxObligation[];
}

export interface AccountingVatHistoryRow extends AccountingVatSettlement {
  period: AccountingVatPeriod;
  outputVat: Cents;
  inputVat: Cents;
}

/** `GET vat/history`: one row per period the business files for. */
export interface AccountingVatHistory {
  year: number;
  frequency: AccountingVatFilingFrequency;
  method: AccountingVatMethod;
  items: AccountingVatHistoryRow[];
}

// --- Gewerbesteuer -------------------------------------------------------------

/** Every step of the calculation. */
export interface AccountingTradeTaxEstimate {
  /** The profit of the tax accounts the calculation starts from. */
  profit: Cents;
  /** The sum of the adjustments. */
  adjustments: Cents;
  /** Gewerbeertrag: profit and adjustments. */
  tradeIncome: Cents;
  /** Rounded down to full 100 EUR; never below zero. */
  roundedIncome: Cents;
  allowance: Cents;
  usedAllowance: Cents;
  remainingAllowance: Cents;
  /** Percent of the Freibetrag that is used; `null`: the Freibetrag is 0. */
  utilization: AccountingPercent | null;
  /** The highest level of 75, 90 and 100 % that is reached. */
  alert: AccountingAllowanceAlert | null;
  taxableAmount: Cents;
  /** Steuermesszahl in hundredths of a percent: 350 is 3.5 %. */
  baseRate: number;
  /** Steuermessbetrag. */
  baseAmount: Cents;
  /** Hebesatz in percent: 430. */
  multiplier: number;
  /** Percent of the taxable amount, two decimals: 15.05 at 430 %. */
  effectiveRate: AccountingPercent;
  tax: Cents;
  profitAfterTax: Cents;
}

export interface AccountingTradeTaxAdjustment {
  /** 2 to 160 characters. */
  label: string;
  /** Added to the profit; negative takes off. */
  amount: Cents;
}

/** `GET trade-tax`: an estimate; the assessment is the tax office's. */
export interface AccountingTradeTax extends AccountingTradeTaxEstimate {
  year: number;
  from: AccountingDay;
  /** Today while the year runs. */
  to: AccountingDay;
  /** True while the year is running: the figures are of the year so far. */
  preliminary: boolean;
  businessType: "einzelunternehmen";
  municipality: string | null;
  profitMethod: "euer" | "guv";
  /** The adjustments one by one; `adjustments` is their sum. */
  adjustmentItems: AccountingTradeTaxAdjustment[];
  /** The running year only: the estimate if the profit goes on at the pace so far. */
  yearEnd: AccountingTradeTaxEstimate | null;
  paid: Cents;
  outstanding: Cents;
  overpaid: Cents;
}

export interface AccountingTradeTaxHistoryRow {
  year: number;
  preliminary: boolean;
  profit: Cents;
  adjustments: Cents;
  tradeIncome: Cents;
  taxableAmount: Cents;
  tax: Cents;
  paid: Cents;
  profitAfterTax: Cents;
  multiplier: number;
}

/** `GET trade-tax/history`: the last years, five at most, the newest first. */
export type AccountingTradeTaxHistory =
  ListResult<AccountingTradeTaxHistoryRow>;

/** `PUT trade-tax/{year}/adjustments`: the list replaces the one before. */
export interface AccountingTradeTaxAdjustmentsInput {
  /** At most 30. */
  adjustments: AccountingTradeTaxAdjustment[];
  /** Up to 500 characters, for the audit log. */
  note?: string;
}

// --- Monthly Accounting Closing ------------------------------------------------

export const ACCOUNTING_PERIOD_STATUSES = ["open", "closed"] as const;
export type AccountingPeriodStatus =
  (typeof ACCOUNTING_PERIOD_STATUSES)[number];

/** The sixteen points of the checklist, in the order the API sends them. */
export const ACCOUNTING_CHECKLIST_KEYS = [
  "sales_synced",
  "purchase_invoices_uploaded",
  "documents_reviewed",
  "expenses_recorded",
  "marketing_recorded",
  "delivery_supplier_recorded",
  "custom_categories_reviewed",
  "bank_reconciled",
  "stripe_reconciled",
  "paypal_reconciled",
  "refunds_verified",
  "vat_verified",
  "missing_invoices",
  "missing_documents",
  "unmatched_transactions",
  "adviser_review",
] as const;
export type AccountingChecklistKey = (typeof ACCOUNTING_CHECKLIST_KEYS)[number];

/** automatic: answered from the books. manual: confirmed by a person. */
export type AccountingChecklistMode = "automatic" | "manual";

/** A month in the list of a year. */
export interface AccountingPeriodRow {
  month: AccountingMonth;
  status: AccountingPeriodStatus;
  /** True once the month is over and can be closed. */
  ended: boolean;
  /** Of the last closing: it stays when the month is opened again. */
  closedAt: IsoDateTime | null;
  /** The id of the admin, without a name. */
  closedBy: Id | null;
  /** How many points are confirmed by hand. */
  confirmations: number;
}

/** `GET periods`: always twelve rows. */
export interface AccountingPeriodList extends ListResult<AccountingPeriodRow> {
  year: number;
}

/** A point of the checklist. */
export interface AccountingPeriodItem {
  key: AccountingChecklistKey;
  /** English. */
  label: string;
  mode: AccountingChecklistMode;
  done: boolean;
  /** Automatic points: how many records stand in the way. Manual: `null`. */
  open: number | null;
  /** The id of the admin, without a name. */
  confirmedBy: Id | null;
  confirmedAt: IsoDateTime | null;
  note: string | null;
}

export interface AccountingPeriodEvent {
  at: IsoDateTime;
  /** The id of the admin, without a name. */
  by: Id;
  action: "closed" | "reopened";
  note: string | null;
}

/** The figures of a month as they stood when it was closed. */
export interface AccountingPeriodSnapshot {
  takenAt: IsoDateTime;
  /** The points that were open and accepted. */
  openPoints: AccountingChecklistKey[];
  profitAndLoss: AccountingProfitLossManagementFigures;
  taxProfit: AccountingProfitLossTaxFigures;
  vat: AccountingVatFigures;
  cashFlow: AccountingCashFlowFigures;
}

/** `GET periods/{month}`, and the answer of confirming, closing and reopening. */
export interface AccountingPeriodDetail {
  month: AccountingMonth;
  from: AccountingDay;
  to: AccountingDay;
  status: AccountingPeriodStatus;
  ended: boolean;
  closedAt: IsoDateTime | null;
  closedBy: Id | null;
  /** The share of the points that are done, in whole percent. */
  completion: AccountingPercent;
  completed: number;
  outstanding: number;
  items: AccountingPeriodItem[];
  missing: {
    /** Documents of the month that are not approved. */
    unreviewedDocuments: number;
    /** Approved records of the month without a file. */
    recordsWithoutDocument: number;
  };
  /** The closings and reopenings, oldest first. */
  events: AccountingPeriodEvent[];
  /** `null` until the month was closed once; it stays when the month is opened again. */
  snapshot: AccountingPeriodSnapshot | null;
}

/** `POST periods/{month}/confirmations`. */
export interface AccountingPeriodConfirmInput {
  key: AccountingChecklistKey;
  /** `false` takes the confirmation back. */
  done: boolean;
  /** Up to 500 characters. */
  note?: string;
}

/** `POST periods/{month}/close`. */
export interface AccountingPeriodCloseInput {
  /** Close although points are open; they are written into the history. */
  acceptOpenPoints?: boolean;
  /** Up to 1000 characters. */
  note?: string;
}

/** `POST periods/{month}/reopen`. */
export interface AccountingPeriodReopenInput {
  /** Why the month is opened again: 3 to 1000 characters. */
  note: string;
}

/**
 * `details` of `409 ACCOUNTING_PERIOD_NOT_READY` when points of the
 * checklist are open. The same code without `details`: the month is not
 * over yet.
 */
export interface AccountingPeriodNotReadyDetails {
  open: AccountingChecklistKey[];
}

// --- Reports & CA Export -------------------------------------------------------

export const ACCOUNTING_EXPORT_FORMATS = [
  "pdf",
  "xlsx",
  "csv",
  "datev",
  "zip",
] as const;
export type AccountingExportFormat = (typeof ACCOUNTING_EXPORT_FORMATS)[number];

/** A report there is; its `id` is data, not a fixed list. */
export interface AccountingReportInfo {
  id: string;
  title: string;
  /** Its folder in the package for the tax adviser. */
  folder: string;
  description: string;
}

/** `GET reports`. */
export interface AccountingReportList extends ListResult<AccountingReportInfo> {
  formats: AccountingExportFormat[];
}

/**
 * How a column is shown. money: whole cents. rate: hundredths of a percent.
 * percent: a ratio in percent. date: `YYYY-MM-DD` or a moment.
 */
export type AccountingReportColumnType =
  "text" | "money" | "number" | "percent" | "rate" | "date";

export interface AccountingReportColumn {
  key: string;
  label: string;
  /** Left out: `text`. */
  type?: AccountingReportColumnType;
}

/** What a cell holds; a cell can also be missing. */
export type AccountingReportCell = string | number | null;

/**
 * A row by the `key` of its columns. Read only those keys: a row can carry
 * more than its columns show (the expense tables send the whole category).
 * In a table of two columns a row may carry `valueType`, an
 * `AccountingReportColumnType` that then counts for its `value` cell.
 */
export type AccountingReportRow = Record<string, unknown>;

export interface AccountingReportTable {
  title: string;
  columns: AccountingReportColumn[];
  /** At most 2000; the export holds all. */
  rows: AccountingReportRow[];
  /** A last row in bold. */
  totals?: AccountingReportRow;
  note?: string;
  /** True: the table has more than the 2000 rows sent. */
  truncated: boolean;
}

/** `GET reports/{id}`: one report on the screen. */
export interface AccountingReportPreview extends AccountingSpanView {
  /** False once every month of the span is closed: then the figures are final. */
  preliminary: boolean;
  id: string;
  title: string;
  tables: AccountingReportTable[];
}

/** `POST reports/export`: the span, the format and what goes in. */
export interface AccountingExportInput extends AccountingSpanQuery {
  format: AccountingExportFormat;
  /** The ids of the reports, 40 at most. Left out or empty: all of them. */
  reports?: string[];
  /** Only for `zip`: false leaves the original documents out. */
  documents?: boolean;
}

/** `details` of `400 ACCOUNTING_REPORT_UNKNOWN`: the ids there are. */
export interface AccountingReportUnknownDetails {
  reports: string[];
}
