// Section 38: Tax & Accounting, the screens with figures: the dashboard,
// the notifications, the entries behind a figure, Profit & Loss,
// profitability, the summaries of the sections, refunds, cash flow and VAT
// (docs/reference/backend/tax-accounting.md, sections 4, 8 to 11).
//
// The books of the mock are entries: the sales of the shop are seeded, the
// purchases and costs are worked out from the approved documents whenever
// they are asked for. Every figure adds those entries up (the cash flow adds
// the money movements up), so a figure and the entries it opens agree.
// A stand-in, not the backend's accounting.

import type {
  AccountingAccountType,
  AccountingAllowanceAlert,
  AccountingAmounts,
  AccountingAnalysisPoint,
  AccountingCashFlow,
  AccountingCashFlowDay,
  AccountingCashFlowFigures,
  AccountingCategory,
  AccountingCategoryAmount,
  AccountingClassification,
  AccountingComparison,
  AccountingCostSection,
  AccountingCostSummary,
  AccountingCostTotals,
  AccountingCountAmount,
  AccountingCreditNoteItem,
  AccountingDashboard,
  AccountingDashboardAnalysis,
  AccountingDashboardPosition,
  AccountingDashboardTradeTax,
  AccountingDeliveryCosts,
  AccountingDocumentDetail,
  AccountingDocumentLine,
  AccountingEntry,
  AccountingEntryBasis,
  AccountingEntryList,
  AccountingEntrySide,
  AccountingEntrySource,
  AccountingEntrySums,
  AccountingExpenseCategoryRow,
  AccountingExpenseSums,
  AccountingExpenseSupplierRow,
  AccountingForecast,
  AccountingNotification,
  AccountingObligationState,
  AccountingPositionAccount,
  AccountingProfitLossCostOfGoods,
  AccountingProfitLossManagement,
  AccountingProfitLossManagementFigures,
  AccountingProfitLossTax,
  AccountingProfitLossTaxFigures,
  AccountingProfitability,
  AccountingProfitabilityRow,
  AccountingRefundItem,
  AccountingRefunds,
  AccountingRevenue,
  AccountingSalesChannel,
  AccountingSpanView,
  AccountingSpanViewWithoutPrevious,
  AccountingSupplierCosts,
  AccountingTaxGroup,
  AccountingTaxObligation,
  AccountingTransactionType,
  AccountingTreatment,
  AccountingVat,
  AccountingVatFigures,
  AccountingVatFilingFrequency,
  AccountingVatHistory,
  AccountingVatHistoryRow,
  ListResult,
  Refund,
} from "../../src/lib/api/types/index.ts";
import {
  ACCOUNTING_ENTRY_BASES,
  ACCOUNTING_ENTRY_SIDES,
  ACCOUNTING_ENTRY_SOURCE_TYPES,
  ACCOUNTING_PROFITABILITY_GROUPS,
  ACCOUNTING_PROFIT_LOSS_VIEWS,
} from "../../src/lib/api/types/accounting-figures.ts";
import { ACCOUNTING_SALES_CHANNELS } from "../../src/lib/api/types/accounting-money.ts";
import type { Db } from "../db.ts";
import { enumParam, idParam, intParam, json, newId } from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, addDays, berlinDay, berlinMoment, iso } from "../time.ts";
import {
  SPAN_PARAMS,
  currentTaxPeriod,
  cursorRows,
  daysBetween,
  endOfMonth,
  guard,
  monthOf,
  onlyParams,
  spanOf,
  taxPeriod,
  within,
  yearParam,
  type Days,
  type TaxPeriod,
} from "./core.ts";
import { documentRow } from "./documents.ts";
import { settingsOn } from "./setup.ts";

export interface FiguresState {
  /** The seeded entries: the sales of the shop, their refunds, the costs an order books itself. */
  entries: AccountingEntry[];
}

// --- What this file reads of the parts the other files keep ---------------------

interface StoredAccount {
  id: string;
  name: string;
  type: AccountingAccountType;
  openingBalance?: number;
}

interface Movement {
  id: string;
  account: { id: string };
  date: string;
  amount: number;
  type: AccountingTransactionType;
  transferId: string | null;
  allocations: Array<{
    documentId: string | null;
    obligationId: string | null;
    amount: number;
  }>;
  unassigned: number;
  reconciled: boolean;
}

type StoredObligation = { id: string } & Partial<
  Omit<AccountingTaxObligation, "id">
>;

interface MoneyParts {
  accounts: StoredAccount[];
  transactions: Movement[];
  snapshots?: Array<{ id: string; date: string; value: number }>;
}

const moneyOf = (db: Db) => db.accounting.money as unknown as MoneyParts;
const storedObligations = (db: Db) =>
  (db.accounting.closing as unknown as { obligations?: StoredObligation[] })
    .obligations ?? [];
const accessRequests = (db: Db) =>
  (db.accounting.setup as unknown as { requests?: Array<{ status?: string }> })
    .requests ?? [];

// --- Arithmetic -----------------------------------------------------------------

const sumOf = <T>(items: readonly T[], value: (item: T) => number): number =>
  items.reduce((total, item) => total + value(item), 0);
const vatOnNet = (net: number, rate: number) =>
  Math.round((net * rate) / 10_000);
const vatInGross = (gross: number, rate: number) =>
  Math.round((gross * rate) / (10_000 + rate));
const percentOf = (amount: number, percent: number) =>
  Math.round((amount * percent) / 100);
const ratio = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part / whole) * 1000) / 10;
const kpi = (value: number, previous: number): AccountingComparison => ({
  value,
  previous,
  change:
    previous === 0
      ? null
      : Math.round(((value - previous) / Math.abs(previous)) * 1000) / 10,
});
const momentOf = (day: string, hour = 12) => iso(berlinMoment(day, hour));
const pad = (value: number, length: number) =>
  String(value).padStart(length, "0");

function groupBy<T>(
  items: readonly T[],
  key: (item: T) => string,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const group = groups.get(name);
    if (group) group.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

// --- Classifications ------------------------------------------------------------

const OPERATING: readonly AccountingClassification[] = [
  "operating_expense",
  "labour_expense",
  "marketing_expense",
  "delivery_expense",
  "supplier_service_expense",
  "packaging_expense",
  "administrative_expense",
  "payment_fee_expense",
];
const DOCUMENT_ONLY: readonly AccountingClassification[] = [
  "tax_document",
  "supporting_document",
];
const GOODS: readonly AccountingClassification[] = [
  "product_purchase",
  "cost_of_goods_sold",
];
const SECTION_KINDS: Record<
  AccountingCostSection,
  readonly AccountingClassification[]
> = {
  expenses: [...GOODS, ...OPERATING, "asset_purchase"],
  packaging: ["packaging_expense"],
  delivery: ["delivery_expense"],
  supplier: [...GOODS, "supplier_service_expense"],
};
const NO_CATEGORY: Partial<Record<AccountingClassification, string>> = {
  cost_of_goods_sold: "Cost of goods sold (orders)",
  payment_fee_expense: "Payment fees (orders)",
};

const categoriesById = (db: Db) =>
  new Map(
    db.accounting.setup.categories.map((category) => [category.id, category]),
  );

function namesOf(
  byId: Map<string, AccountingCategory>,
  categoryId: string | null,
  subcategoryId: string | null,
): { category: string | null; subcategory: string | null } {
  const category = categoryId ? byId.get(categoryId) : undefined;
  return {
    category: category?.name ?? null,
    subcategory:
      category?.subcategories.find((item) => item.id === subcategoryId)?.name ??
      null,
  };
}

/** A supplier's name in the form entries are grouped by (`party=` of `GET entries`). */
function partyKeyOf(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(
      /\b(gmbh|mbh|ug|ag|kg|ohg|gbr|e\.?k\.?|ltd|limited|inc|co|haftungsbeschrankt|se|bv|sarl)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// --- The entries ----------------------------------------------------------------

/** An entry with the German days it counts on. */
interface Row {
  entry: AccountingEntry;
  day: string;
  vatDay: string;
}

type EntryFields = Pick<
  AccountingEntry,
  | "side"
  | "kind"
  | "net"
  | "vat"
  | "gross"
  | "vatRate"
  | "treatment"
  | "source"
  | "description"
> &
  Partial<AccountingEntry>;

function entryOf(
  at: number,
  basis: AccountingEntryBasis,
  fields: EntryFields,
): AccountingEntry {
  const date = iso(at);
  return {
    id: newId(at),
    basis,
    date,
    vatDate: date,
    originalDate: null,
    month: monthOf(at),
    amount: fields.net,
    deductibleVat: 0,
    reverseChargeVat: 0,
    categoryId: null,
    subcategoryId: null,
    accountCode: null,
    campaignId: null,
    channel: null,
    party: null,
    orderId: null,
    orderNumber: null,
    voided: false,
    category: null,
    subcategory: null,
    ...fields,
  };
}

const seededDays = new WeakMap<AccountingEntry, string>();

function seededDay(entry: AccountingEntry): string {
  let day = seededDays.get(entry);
  if (!day) {
    day = berlinDay(Date.parse(entry.date));
    seededDays.set(entry, day);
  }
  return day;
}

type LineLike = Pick<
  AccountingDocumentLine,
  | "description"
  | "net"
  | "vat"
  | "vatRate"
  | "treatment"
  | "effectiveTreatment"
  | "deductiblePercent"
  | "businessPercent"
  | "categoryId"
  | "subcategoryId"
  | "campaignId"
>;

/** What one line books, after the business share and the VAT treatment. */
function lineFigures(
  line: LineLike,
  treatment: AccountingTreatment,
  standardRate: number,
) {
  const share = line.businessPercent ?? 100;
  const net = percentOf(line.net, share);
  const vat = percentOf(line.vat, share);
  let deductibleVat = 0;
  let reverseChargeVat = 0;
  if (treatment === "taxable") deductibleVat = vat;
  else if (treatment === "partially_deductible") {
    deductibleVat = percentOf(vat, line.deductiblePercent ?? 0);
  } else if (treatment === "reverse_charge") {
    reverseChargeVat = vatOnNet(net, line.vatRate || standardRate);
    deductibleVat = reverseChargeVat;
  }
  const own = treatment === "reverse_charge" ? 0 : vat;
  return {
    net,
    vat: own,
    gross: net + own,
    amount: net + (treatment === "reverse_charge" ? 0 : own - deductibleVat),
    deductibleVat,
    reverseChargeVat,
  };
}

/** A document without lines books its totals as one line. */
function wholeLine(
  doc: AccountingDocumentDetail,
  byId: Map<string, AccountingCategory>,
): LineLike {
  const { net, vat } = doc.data.totals;
  return {
    description: "",
    net,
    vat,
    vatRate: net === 0 ? 0 : Math.round((vat / net) * 100) * 100,
    treatment: null,
    effectiveTreatment:
      byId.get(doc.category?.id ?? "")?.defaultTreatment ?? "taxable",
    deductiblePercent: null,
    businessPercent: null,
    categoryId: null,
    subcategoryId: null,
    campaignId: null,
  };
}

/** How much of a document is paid, and when the money moved. */
function settledOf(
  doc: AccountingDocumentDetail,
  day: string,
): { share: number; at: string; day: string } | null {
  const { status, paidAmount, lastPaidAt } = doc.payment;
  if (status !== "paid" && status !== "partial") return null;
  const whole = Math.abs(doc.signedGross);
  const share =
    status === "paid" || whole === 0
      ? 1
      : Math.min(Math.abs(paidAmount) / whole, 1);
  if (share === 0) return null;
  const moment = lastPaidAt ? Date.parse(lastPaidAt) : Number.NaN;
  return Number.isNaN(moment)
    ? { share, at: momentOf(day), day }
    : { share, at: iso(moment), day: berlinDay(moment) };
}

const entryId = (documentId: string, index: number, cash: boolean) =>
  `${documentId.slice(0, 8)}d0${documentId.slice(-6)}${index.toString(16).padStart(4, "0")}${cash ? "00ca" : "00ac"}`;

/**
 * The entries of the approved documents: one per line by invoice date, and
 * one more by the day it was paid for what is paid of it.
 */
function documentRows(db: Db, byId: Map<string, AccountingCategory>): Row[] {
  const standard = settingsOn(db).vatRates.standard;
  const rows: Row[] = [];
  for (const doc of db.accounting.documents.documents) {
    const day = doc.data.invoiceDate;
    if (doc.status !== "approved" || !day) continue;
    const outgoing = doc.direction === "outgoing";
    const sign = doc.kind === "credit_note" ? -1 : 1;
    const paid = settledOf(doc, day);
    const party = doc.data.party.name?.trim() || doc.party;
    const lines: LineLike[] =
      doc.data.lines.length > 0 ? doc.data.lines : [wholeLine(doc, byId)];
    lines.forEach((line, index) => {
      const category = byId.get(line.categoryId ?? doc.category?.id ?? "");
      if (
        !outgoing &&
        (!category || DOCUMENT_ONLY.includes(category.classification))
      ) {
        return;
      }
      const treatment = outgoing
        ? (line.treatment ?? "taxable")
        : line.effectiveTreatment;
      const figures = lineFigures(line, treatment, standard);
      const subcategoryId = outgoing
        ? null
        : line.categoryId
          ? line.subcategoryId
          : (line.subcategoryId ?? doc.subcategory?.id ?? null);
      const amounts = (factor: number) => ({
        net: Math.round(figures.net * factor),
        vat: Math.round(figures.vat * factor),
        gross: Math.round(figures.gross * factor),
        amount: Math.round((outgoing ? figures.net : figures.amount) * factor),
        deductibleVat: outgoing
          ? 0
          : Math.round(figures.deductibleVat * factor),
        reverseChargeVat: outgoing
          ? 0
          : Math.round(figures.reverseChargeVat * factor),
      });
      const channel: AccountingSalesChannel | null = outgoing
        ? (doc.channel ?? "offline")
        : null;
      const shared = {
        side: (outgoing ? "income" : "expense") as AccountingEntrySide,
        kind: outgoing
          ? ("product_sales" as const)
          : (category?.classification ?? "operating_expense"),
        originalDate: null,
        vatRate: line.vatRate,
        treatment,
        categoryId: outgoing ? null : (category?.id ?? null),
        subcategoryId,
        accountCode: outgoing ? null : (category?.accountCode ?? null),
        campaignId: line.campaignId ?? doc.campaignId,
        channel,
        party,
        source: {
          type: "document" as const,
          id: doc.id,
          number: doc.reference,
        },
        orderId: null,
        orderNumber:
          doc.orderNumbers.length === 1 ? (doc.orderNumbers[0] ?? null) : null,
        description:
          line.description ||
          (outgoing ? `Sale ${doc.reference}` : (category?.name ?? "")),
        voided: false,
        ...(outgoing
          ? { category: null, subcategory: null }
          : namesOf(byId, category?.id ?? null, subcategoryId)),
      };
      const date = momentOf(day);
      rows.push({
        entry: {
          ...shared,
          ...amounts(sign),
          id: entryId(doc.id, index, false),
          basis: "accrual",
          date,
          vatDate: date,
          month: monthOf(day),
        },
        day,
        vatDay: day,
      });
      if (!paid) return;
      rows.push({
        entry: {
          ...shared,
          ...amounts(sign * paid.share),
          id: entryId(doc.id, index, true),
          basis: "cash",
          date: paid.at,
          vatDate: paid.at,
          month: monthOf(paid.day),
        },
        day: paid.day,
        vatDay: paid.day,
      });
    });
  }
  return rows;
}

/** Every entry of the books with its days, newest first. */
function rowsOf(db: Db): Row[] {
  const byId = categoriesById(db);
  const seeded = db.accounting.figures.entries.map((entry): Row => {
    const day = seededDay(entry);
    return {
      entry: entry.categoryId
        ? {
            ...entry,
            ...namesOf(byId, entry.categoryId, entry.subcategoryId),
          }
        : entry,
      day,
      vatDay: day,
    };
  });
  return [...seeded, ...documentRows(db, byId)].sort((a, b) =>
    a.entry.date === b.entry.date
      ? a.entry.id < b.entry.id
        ? 1
        : -1
      : a.entry.date < b.entry.date
        ? 1
        : -1,
  );
}

/** Every entry of the books, newest first: the seeded ones and those of the approved documents. */
export function entriesOf(db: Db): AccountingEntry[] {
  return rowsOf(db).map((row) => row.entry);
}

export function sumEntries(entries: AccountingEntry[]): AccountingEntrySums {
  const sums: AccountingEntrySums = {
    net: 0,
    vat: 0,
    gross: 0,
    amount: 0,
    deductibleVat: 0,
    reverseChargeVat: 0,
    count: entries.length,
  };
  for (const entry of entries) {
    sums.net += entry.net;
    sums.vat += entry.vat;
    sums.gross += entry.gross;
    sums.amount += entry.amount;
    sums.deductibleVat += entry.deductibleVat;
    sums.reverseChargeVat += entry.reverseChargeVat;
  }
  return sums;
}

function expenseSums(entries: AccountingEntry[]): AccountingExpenseSums {
  const sums = sumEntries(entries);
  return {
    ...sums,
    // Under reverse charge the deductible VAT is not on the invoice.
    nonDeductibleVat: sums.vat - (sums.deductibleVat - sums.reverseChargeVat),
  };
}

function money(entries: AccountingEntry[]): AccountingAmounts {
  const { net, vat, gross } = sumEntries(entries);
  return { net, vat, gross };
}

/** What names a group of entries: the filters of `GET entries`. */
interface Filter {
  /** Left out: `accrual`. */
  basis?: AccountingEntryBasis;
  side?: AccountingEntrySide;
  kinds?: readonly string[];
  days?: Days;
  by?: "date" | "vatDate";
  categoryId?: string;
  subcategoryId?: string;
  campaignId?: string;
  party?: string;
  channel?: AccountingSalesChannel;
  vatRate?: number;
  sourceType?: string;
  sourceId?: string;
}

function pick(rows: Row[], filter: Filter): Row[] {
  const basis = filter.basis ?? "accrual";
  const { days } = filter;
  return rows.filter(({ entry, day, vatDay }) => {
    if (entry.basis !== basis) return false;
    if (filter.side && entry.side !== filter.side) return false;
    if (filter.kinds && !filter.kinds.includes(entry.kind)) return false;
    if (days) {
      const at = filter.by === "vatDate" ? vatDay : day;
      if (at < days.from || at > days.to) return false;
    }
    if (filter.categoryId && entry.categoryId !== filter.categoryId) {
      return false;
    }
    if (filter.subcategoryId && entry.subcategoryId !== filter.subcategoryId) {
      return false;
    }
    if (filter.campaignId && entry.campaignId !== filter.campaignId) {
      return false;
    }
    if (
      filter.party &&
      (!entry.party || partyKeyOf(entry.party) !== filter.party)
    ) {
      return false;
    }
    if (filter.channel && entry.channel !== filter.channel) return false;
    if (filter.vatRate !== undefined && entry.vatRate !== filter.vatRate) {
      return false;
    }
    if (filter.sourceType && entry.source.type !== filter.sourceType) {
      return false;
    }
    if (filter.sourceId && entry.source.id !== filter.sourceId) return false;
    return true;
  });
}

const entriesIn = (rows: Row[], filter: Filter) =>
  pick(rows, filter).map((row) => row.entry);

// --- Revenue and expenses -------------------------------------------------------

const isCorrection = (entry: AccountingEntry) =>
  entry.source.type === "credit_note" || entry.source.type === "refund";

function revenueOf(
  rows: Row[],
  basis: AccountingEntryBasis,
  days: Days,
): AccountingRevenue {
  const found = entriesIn(rows, { basis, side: "income", days });
  const of = (kind: string) =>
    money(found.filter((entry) => entry.kind === kind));
  return {
    productSales: of("product_sales"),
    deliveryRevenue: of("delivery_revenue"),
    otherRevenue: of("other_revenue"),
    total: money(found),
    corrections: money(found.filter(isCorrection)),
    byChannel: [...groupBy(found, (entry) => entry.channel ?? "none")].map(
      ([channel, group]) => ({
        channel: channel as AccountingSalesChannel | "none",
        ...money(group),
      }),
    ),
  };
}

function expensesOf(
  db: Db,
  rows: Row[],
  basis: AccountingEntryBasis,
  days: Days,
  kinds?: readonly AccountingClassification[],
): AccountingExpenseCategoryRow[] {
  const byId = categoriesById(db);
  const order = [...byId.keys()];
  const place = (id: string | null) => {
    const index = id ? order.indexOf(id) : -1;
    return index === -1 ? order.length : index;
  };
  const found = entriesIn(rows, { basis, side: "expense", days, kinds });
  return [
    ...groupBy(
      found,
      (entry) => `${entry.categoryId ?? ""}|${entry.kind}`,
    ).values(),
  ]
    .map((group): AccountingExpenseCategoryRow => {
      const categoryId = group[0]?.categoryId ?? null;
      const classification = (group[0]?.kind ??
        "operating_expense") as AccountingClassification;
      const category = categoryId ? byId.get(categoryId) : undefined;
      return {
        categoryId,
        name:
          category?.name ?? NO_CATEGORY[classification] ?? "Without category",
        classification,
        ...expenseSums(group),
        subcategories: [...groupBy(group, (entry) => entry.subcategoryId ?? "")]
          .map(([id, part]) => ({
            subcategoryId: id || null,
            name: id
              ? (category?.subcategories.find((item) => item.id === id)?.name ??
                "Removed subcategory")
              : "Without subcategory",
            ...expenseSums(part),
          }))
          .sort((a, b) => b.amount - a.amount),
      };
    })
    .sort(
      (a, b) =>
        place(a.categoryId) - place(b.categoryId) ||
        a.name.localeCompare(b.name),
    );
}

function suppliersOf(
  rows: Row[],
  days: Days,
  kinds: readonly AccountingClassification[],
): AccountingExpenseSupplierRow[] {
  const found = entriesIn(rows, { side: "expense", days, kinds });
  return [
    ...groupBy(found, (entry) => (entry.party ? partyKeyOf(entry.party) : "")),
  ]
    .map(([key, group]) => ({
      partyKey: key || null,
      name: key ? (group[0]?.party ?? key) : "Without supplier",
      ...expenseSums(group),
    }))
    .sort((a, b) => b.amount - a.amount);
}

const amountOf = (
  categories: AccountingExpenseCategoryRow[],
  kinds: readonly AccountingClassification[],
) =>
  sumOf(
    categories.filter((row) => kinds.includes(row.classification)),
    (row) => row.amount,
  );

// --- Profit & Loss --------------------------------------------------------------

/** The last inventory taken up to a day. */
function inventoryUntil(db: Db, day: string) {
  return [...(moneyOf(db).snapshots ?? [])]
    .filter((snapshot) => snapshot.date <= day)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

function profitAndLoss(
  db: Db,
  rows: Row[],
  days: Days,
): AccountingProfitLossManagementFigures {
  const revenue = revenueOf(rows, "accrual", days);
  const expenses = expensesOf(db, rows, "accrual", days);
  const purchases = amountOf(expenses, ["product_purchase"]);
  const costOfGoods: AccountingProfitLossCostOfGoods = {
    method: "order_costs",
    amount: amountOf(expenses, ["cost_of_goods_sold"]),
    opening: null,
    closing: null,
    fallback: false,
  };
  if (settingsOn(db, days.to).costOfGoods === "inventory_change") {
    const opening = inventoryUntil(db, addDays(days.from, -1));
    const closing = inventoryUntil(db, days.to);
    if (opening && closing && opening.id !== closing.id) {
      costOfGoods.method = "inventory_change";
      costOfGoods.amount = opening.value + purchases - closing.value;
      costOfGoods.opening = { date: opening.date, value: opening.value };
      costOfGoods.closing = { date: closing.date, value: closing.value };
    } else {
      costOfGoods.fallback = true;
    }
  }
  const operating = expenses.filter((row) =>
    OPERATING.includes(row.classification),
  );
  const investments = expenses.filter(
    (row) => row.classification === "asset_purchase",
  );
  const netRevenue = revenue.total.net;
  const grossProfit = netRevenue - costOfGoods.amount;
  const operatingTotal = sumOf(operating, (row) => row.amount);
  const operatingProfit = grossProfit - operatingTotal;
  return {
    view: "management",
    basis: "accrual",
    revenue,
    netRevenue,
    costOfGoods,
    productPurchases: purchases,
    grossProfit,
    grossMargin: ratio(grossProfit, netRevenue),
    operatingExpenses: { total: operatingTotal, categories: operating },
    investments: {
      total: sumOf(investments, (row) => row.amount),
      categories: investments,
    },
    operatingProfit,
    margin: ratio(operatingProfit, netRevenue),
  };
}

const taxGroupOf = (type: string | undefined): AccountingTaxGroup =>
  type?.startsWith("vat")
    ? "vat"
    : type?.startsWith("trade_tax")
      ? "trade_tax"
      : type?.startsWith("income_tax")
        ? "income_tax"
        : "other";

/** The money that moved to and from the tax office for VAT in a span. */
function vatMoney(db: Db, days: Days): { paid: number; refunded: number } {
  const ids = new Set(
    storedObligations(db)
      .filter((item) => taxGroupOf(item.type) === "vat")
      .map((item) => item.id),
  );
  const result = { paid: 0, refunded: 0 };
  for (const movement of moneyOf(db).transactions) {
    if (movement.date < days.from || movement.date > days.to) continue;
    for (const item of movement.allocations) {
      if (!item.obligationId || !ids.has(item.obligationId)) continue;
      if (item.amount >= 0) result.paid += item.amount;
      else result.refunded -= item.amount;
    }
  }
  return result;
}

function taxProfit(
  db: Db,
  rows: Row[],
  days: Days,
): AccountingProfitLossTaxFigures {
  if (settingsOn(db, days.to).accountingMethod !== "euer") {
    const accrual = profitAndLoss(db, rows, days);
    return {
      view: "tax",
      method: "guv",
      basis: "accrual",
      income: {
        sales: accrual.netRevenue,
        vatCollected: 0,
        vatRefunds: 0,
        total: accrual.netRevenue,
      },
      expenses: {
        goods: accrual.costOfGoods.amount,
        operating: accrual.operatingExpenses,
        inputVatPaid: 0,
        vatPaid: 0,
        total: accrual.costOfGoods.amount + accrual.operatingExpenses.total,
      },
      assetPurchases: accrual.investments.total,
      profit: accrual.operatingProfit,
    };
  }
  const revenue = revenueOf(rows, "cash", days);
  const expenses = expensesOf(db, rows, "cash", days);
  const taxes = vatMoney(db, days);
  const operating = expenses.filter((row) =>
    OPERATING.includes(row.classification),
  );
  const goods = amountOf(expenses, GOODS);
  const operatingTotal = sumOf(operating, (row) => row.amount);
  const inputVatPaid = sumOf(
    expenses,
    (row) => row.deductibleVat - row.reverseChargeVat,
  );
  const income = {
    sales: revenue.total.net,
    vatCollected: revenue.total.vat,
    vatRefunds: taxes.refunded,
    total: revenue.total.net + revenue.total.vat + taxes.refunded,
  };
  const total = goods + operatingTotal + inputVatPaid + taxes.paid;
  return {
    view: "tax",
    method: "euer",
    basis: "cash",
    income,
    expenses: {
      goods,
      operating: { total: operatingTotal, categories: operating },
      inputVatPaid,
      vatPaid: taxes.paid,
      total,
    },
    assetPurchases: amountOf(expenses, ["asset_purchase"]),
    profit: income.total - total,
  };
}

// --- VAT ------------------------------------------------------------------------

function vatOf(db: Db, rows: Row[], days: Days): AccountingVatFigures {
  const method = settingsOn(db, days.to).vatMethod;
  const output = entriesIn(rows, {
    basis: method === "ist" ? "cash" : "accrual",
    side: "income",
    days,
    by: "vatDate",
  });
  const input = entriesIn(rows, { side: "expense", days, by: "vatDate" });
  const byId = categoriesById(db);
  const outputTotal = money(output);
  const reverseCharge = sumOf(input, (entry) => entry.reverseChargeVat);
  const deductible = sumOf(input, (entry) => entry.deductibleVat);
  const deductibleOf = (kinds: readonly string[]) =>
    sumOf(
      input.filter((entry) => kinds.includes(entry.kind)),
      (entry) => entry.deductibleVat,
    );
  const partial = input.filter(
    (entry) => entry.treatment === "partially_deductible",
  );
  const payable = outputTotal.vat + reverseCharge - deductible;
  return {
    method,
    output: {
      byRate: [...groupBy(output, (entry) => String(entry.vatRate))]
        .map(([rate, group]) => ({ vatRate: Number(rate), ...money(group) }))
        .sort((a, b) => a.vatRate - b.vatRate),
      delivery: money(
        output.filter((entry) => entry.kind === "delivery_revenue"),
      ),
      corrections: money(output.filter(isCorrection)),
      reverseCharge,
      net: outputTotal.net,
      total: outputTotal.vat + reverseCharge,
    },
    input: {
      byRate: [...groupBy(input, (entry) => String(entry.vatRate))]
        .map(([rate, group]) => ({
          vatRate: Number(rate),
          net: sumOf(group, (entry) => entry.net),
          vat: sumOf(group, (entry) => entry.vat),
          deductibleVat: sumOf(group, (entry) => entry.deductibleVat),
        }))
        .sort((a, b) => a.vatRate - b.vatRate),
      byCategory: [...groupBy(input, (entry) => entry.categoryId ?? "")]
        .map(([id, group]) => {
          const classification = (group[0]?.kind ??
            "operating_expense") as AccountingClassification;
          const sums = expenseSums(group);
          return {
            categoryId: id || null,
            name:
              byId.get(id)?.name ??
              NO_CATEGORY[classification] ??
              "Without category",
            classification,
            net: sums.net,
            vat: sums.vat,
            deductibleVat: sums.deductibleVat,
            nonDeductibleVat: sums.nonDeductibleVat,
          };
        })
        .filter((row) => row.vat !== 0 || row.deductibleVat !== 0),
      purchases: deductibleOf(GOODS),
      delivery: deductibleOf(["delivery_expense"]),
      supplierServices: deductibleOf(["supplier_service_expense"]),
      packaging: deductibleOf(["packaging_expense"]),
      marketing: deductibleOf(["marketing_expense"]),
      reverseCharge,
      nonDeductible: sumOf(
        input,
        (entry) => entry.vat - (entry.deductibleVat - entry.reverseChargeVat),
      ),
      partiallyDeductible: {
        vat: sumOf(partial, (entry) => entry.vat),
        deductibleVat: sumOf(partial, (entry) => entry.deductibleVat),
      },
      corrections: sumOf(
        input.filter((entry) => entry.gross < 0),
        (entry) => entry.deductibleVat,
      ),
      total: deductible,
    },
    payable,
    refundExpected: payable < 0 ? -payable : 0,
  };
}

// --- Tax obligations, as far as the figures need them ---------------------------

const DUE_SOON_DAYS = 14;

/** The stored obligations with what was paid of them, earliest deadline first. */
function obligationsOf(db: Db, now: number): AccountingTaxObligation[] {
  const today = berlinDay(now);
  const paid = new Map<string, { amount: number; last: string }>();
  for (const movement of moneyOf(db).transactions) {
    for (const item of movement.allocations) {
      if (!item.obligationId) continue;
      const sum = paid.get(item.obligationId) ?? { amount: 0, last: "" };
      sum.amount += item.amount;
      if (movement.date > sum.last) sum.last = movement.date;
      paid.set(item.obligationId, sum);
    }
  }
  return storedObligations(db)
    .map((record): AccountingTaxObligation => {
      const dueDate = record.dueDate ?? today;
      const amount = record.amount ?? null;
      const status = record.status ?? "open";
      const settled = paid.get(record.id);
      const daysLeft = daysBetween(today, dueDate) - 1;
      const state: AccountingObligationState =
        status === "done" ||
        (amount !== null && amount > 0 && (settled?.amount ?? 0) >= amount)
          ? "done"
          : dueDate < today
            ? "overdue"
            : status === "filed"
              ? "filed"
              : daysLeft <= DUE_SOON_DAYS
                ? "due_soon"
                : "upcoming";
      return {
        id: record.id,
        type: record.type ?? "other",
        tax: taxGroupOf(record.type),
        period: record.period ?? dueDate.slice(0, 4),
        title: record.title ?? "Tax obligation",
        dueDate,
        daysLeft,
        amount,
        paid: settled?.amount ?? 0,
        outstanding: amount === null ? null : amount - (settled?.amount ?? 0),
        lastPaidAt: settled?.last ? momentOf(settled.last) : null,
        status,
        state,
        filedAt: record.filedAt ?? null,
        source: record.source ?? "system",
        note: record.note ?? null,
      };
    })
    .sort((a, b) =>
      a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0,
    );
}

/** What is not done and due up to a day. */
const openUntil = (obligations: AccountingTaxObligation[], day: string) =>
  obligations.filter((item) => item.state !== "done" && item.dueDate <= day);

/** The periods an obligation can name that lie inside a tax period, itself included. */
function periodKeysWithin(period: TaxPeriod): string[] {
  const month = (index: number) => `${period.year}-${pad(index, 2)}`;
  if (period.kind === "month") return [period.key];
  if (period.kind === "quarter") {
    const quarter = Number(period.key.slice(6));
    return [
      period.key,
      ...[1, 2, 3].map((index) => month((quarter - 1) * 3 + index)),
    ];
  }
  return [
    period.key,
    ...[1, 2, 3, 4].map((quarter) => `${period.year}-Q${quarter}`),
    ...Array.from({ length: 12 }, (_, index) => month(index + 1)),
  ];
}

const PERIOD_KIND: Record<AccountingVatFilingFrequency, TaxPeriod["kind"]> = {
  monthly: "month",
  quarterly: "quarter",
  yearly: "year",
};

function vatReport(
  db: Db,
  rows: Row[],
  now: number,
  period: TaxPeriod,
): AccountingVat {
  const figures = vatOf(db, rows, period);
  const keys = periodKeysWithin(period);
  const obligations = obligationsOf(db, now).filter(
    (item) =>
      (item.type === "vat_advance" || item.type === "vat_annual") &&
      keys.includes(item.period),
  );
  const paid = sumOf(obligations, (item) => Math.max(item.paid, 0));
  const refunded = sumOf(obligations, (item) => Math.max(-item.paid, 0));
  return {
    period: {
      key: period.key,
      kind: period.kind,
      from: period.from,
      to: period.to,
    },
    ...figures,
    settlement: {
      payable: figures.payable,
      paid,
      refunded,
      outstanding: figures.payable - paid + refunded,
    },
    obligations,
  };
}

/**
 * The Gewerbesteuer estimate of a year from the profit of the tax accounts.
 * The adjustments of the tax adviser are kept by closing.ts and not read here.
 */
function tradeTaxOf(
  db: Db,
  rows: Row[],
  now: number,
  year = Number(berlinDay(now).slice(0, 4)),
): AccountingDashboardTradeTax {
  const today = berlinDay(now);
  const running = year === Number(today.slice(0, 4));
  const first = `${year}-01-01`;
  const last = running ? today : `${year}-12-31`;
  const { allowance, baseRate, multiplier } = settingsOn(db, last).tradeTax;
  const profit = taxProfit(db, rows, {
    from: first,
    to: last,
    days: daysBetween(first, last),
  }).profit;
  const estimate = (income: number) => {
    const rounded = Math.max(Math.floor(income / 10_000) * 10_000, 0);
    const used = Math.min(rounded, allowance);
    const base = Math.round(((rounded - used) * baseRate) / 10_000);
    return { used, tax: Math.round((base * multiplier) / 100) };
  };
  const { used, tax } = estimate(profit);
  const utilization =
    allowance === 0 ? null : Math.round((used / allowance) * 1000) / 10;
  const alert: AccountingAllowanceAlert | null =
    utilization === null
      ? null
      : (([100, 90, 75] as const).find((level) => utilization >= level) ??
        null);
  const paid = sumOf(
    obligationsOf(db, now).filter(
      (item) =>
        item.tax === "trade_tax" && item.period.startsWith(String(year)),
    ),
    (item) => item.paid,
  );
  return {
    year,
    profit,
    tradeIncome: profit,
    allowance,
    usedAllowance: used,
    remainingAllowance: allowance - used,
    utilization,
    alert,
    tax,
    yearEndTax: running
      ? estimate(
          Math.round(
            (profit / daysBetween(first, today)) *
              daysBetween(first, `${year}-12-31`),
          ),
        ).tax
      : null,
    paid,
    outstanding: Math.max(tax - paid, 0),
    profitAfterTax: profit - tax,
  };
}

// --- Where the business stands --------------------------------------------------

/** What is on every account: its opening balance and the movements up to a day. */
function balancesAt(db: Db, until: string | null, before = false) {
  const { accounts, transactions } = moneyOf(db);
  const balances = new Map(
    accounts.map((account) => [account.id, account.openingBalance ?? 0]),
  );
  for (const movement of transactions) {
    if (until && (before ? movement.date >= until : movement.date > until)) {
      continue;
    }
    balances.set(
      movement.account.id,
      (balances.get(movement.account.id) ?? 0) + movement.amount,
    );
  }
  return accounts.map((account): AccountingPositionAccount => ({
    id: account.id,
    name: account.name,
    type: account.type,
    balance: balances.get(account.id) ?? 0,
  }));
}

/** Approved and not paid in full. */
function openDocuments(
  db: Db,
  direction: "incoming" | "outgoing",
  kinds?: readonly AccountingClassification[],
): AccountingDocumentDetail[] {
  return db.accounting.documents.documents.filter(
    (doc) =>
      doc.direction === direction &&
      doc.status === "approved" &&
      (doc.payment.status === "unpaid" || doc.payment.status === "partial") &&
      (!kinds ||
        (doc.category !== null && kinds.includes(doc.category.classification))),
  );
}

const countAmount = (
  documents: AccountingDocumentDetail[],
): AccountingCountAmount => ({
  count: documents.length,
  amount: sumOf(documents, (doc) => doc.payment.outstanding),
});

const overdueOf = (documents: AccountingDocumentDetail[], today: string) =>
  documents.filter((doc) => doc.dueDate !== null && doc.dueDate < today);

function positionOf(db: Db, now: number): AccountingDashboardPosition {
  const today = berlinDay(now);
  const accounts = balancesAt(db, null);
  const balance = (types: AccountingAccountType[]) =>
    sumOf(
      accounts.filter((account) => types.includes(account.type)),
      (account) => account.balance,
    );
  const open = openDocuments(db, "incoming");
  const payables = countAmount(open);
  const supplierPayables = countAmount(
    openDocuments(db, "incoming", SECTION_KINDS.supplier),
  );
  const receivables = countAmount(openDocuments(db, "outgoing"));
  const taxes = openUntil(obligationsOf(db, now), addDays(today, 90));
  const taxDue = sumOf(taxes, (item) => Math.max(item.outstanding ?? 0, 0));
  const bank = balance(["bank"]);
  const cash = balance(["cash"]);
  const otherFunds = balance(["other"]);
  const pendingPayouts = balance(["stripe", "paypal"]);
  const availableFunds = bank + cash + otherFunds;
  return {
    asOf: today,
    availableFunds,
    bank,
    cash,
    otherFunds,
    pendingPayouts,
    accounts,
    supplierPayables,
    expensePayables: {
      count: payables.count - supplierPayables.count,
      amount: payables.amount - supplierPayables.amount,
    },
    payables,
    overduePayables: countAmount(overdueOf(open, today)),
    receivables,
    upcomingTaxes: { amount: taxDue, items: taxes },
    commitments: payables.amount + taxDue,
    afterCommitments:
      availableFunds +
      pendingPayouts +
      receivables.amount -
      payables.amount -
      taxDue,
  };
}

function forecastOf(
  db: Db,
  now: number,
  position: AccountingDashboardPosition,
): AccountingForecast {
  const today = berlinDay(now);
  const dueBy = (documents: AccountingDocumentDetail[], day: string) =>
    sumOf(
      documents.filter((doc) => (doc.dueDate ?? today) <= day),
      (doc) => doc.payment.outstanding,
    );
  const payables = openDocuments(db, "incoming");
  const receivables = openDocuments(db, "outgoing");
  const payouts = Math.max(position.pendingPayouts, 0);
  return {
    asOf: today,
    forecast: true,
    start: position.availableFunds,
    horizons: [30, 60, 90].map((days) => {
      const until = addDays(today, days);
      const expected = dueBy(receivables, until);
      const bills = dueBy(payables, until);
      const taxes = sumOf(
        position.upcomingTaxes.items.filter((item) => item.dueDate <= until),
        (item) => Math.max(item.outstanding ?? 0, 0),
      );
      return {
        days,
        until,
        expectedIn: {
          receivables: expected,
          payouts,
          total: expected + payouts,
        },
        expectedOut: { bills, taxes, total: bills + taxes },
        projected: position.availableFunds + expected + payouts - bills - taxes,
      };
    }),
  };
}

// --- Cash flow ------------------------------------------------------------------

const businessAccounts = (db: Db) =>
  new Set(
    moneyOf(db)
      .accounts.filter((account) => account.type !== "private")
      .map((account) => account.id),
  );

/** How the money on the accounts of the business moved: the movements, nothing else. */
function cashFlowOf(db: Db, days: Days): AccountingCashFlowFigures {
  const business = businessAccounts(db);
  const all = moneyOf(db).transactions;
  const accountOf = new Map(
    all.map((movement) => [movement.id, movement.account.id]),
  );
  const documents = new Map(
    db.accounting.documents.documents.map((doc) => [doc.id, doc]),
  );
  const inflows = {
    customerPayments: 0,
    taxRefunds: 0,
    ownerContributions: 0,
    other: 0,
    unassigned: 0,
  };
  const outflows = {
    refunds: 0,
    taxPayments: 0,
    ownerWithdrawals: 0,
    other: 0,
    unassigned: 0,
  };
  const categories = new Map<string, AccountingCategoryAmount>();
  const signed = (amount: number, into: "other" | "unassigned") => {
    if (amount >= 0) inflows[into] += amount;
    else outflows[into] -= amount;
  };
  const owner = (amount: number) => {
    if (amount >= 0) inflows.ownerContributions += amount;
    else outflows.ownerWithdrawals -= amount;
  };
  for (const movement of all) {
    if (
      !business.has(movement.account.id) ||
      movement.date < days.from ||
      movement.date > days.to
    ) {
      continue;
    }
    const { amount, type } = movement;
    if (type === "transfer") {
      const other = movement.transferId
        ? accountOf.get(movement.transferId)
        : undefined;
      // Between two accounts of the business: no cash flow at all.
      if (!other || !business.has(other)) owner(amount);
    } else if (type === "owner_contribution" || type === "owner_withdrawal") {
      owner(amount);
    } else if (type === "shop_refund") {
      outflows.refunds -= amount;
    } else if (type === "other") {
      signed(amount, "other");
    } else {
      for (const item of movement.allocations) {
        if (item.obligationId) {
          if (item.amount >= 0) outflows.taxPayments += item.amount;
          else inflows.taxRefunds -= item.amount;
          continue;
        }
        const doc = item.documentId
          ? documents.get(item.documentId)
          : undefined;
        if (doc?.direction === "outgoing") {
          inflows.customerPayments += item.amount;
          continue;
        }
        const classification =
          doc?.category?.classification ?? "operating_expense";
        const key = `${doc?.category?.id ?? ""}|${classification}`;
        const row = categories.get(key) ?? {
          categoryId: doc?.category?.id ?? null,
          name: doc?.category?.name ?? "Without category",
          classification,
          amount: 0,
        };
        row.amount += item.amount;
        categories.set(key, row);
      }
      if (movement.unassigned !== 0) {
        if (type !== "tax") signed(movement.unassigned, "unassigned");
        else if (movement.unassigned < 0) {
          outflows.taxPayments -= movement.unassigned;
        } else inflows.taxRefunds += movement.unassigned;
      }
    }
  }
  const byCategory = [...categories.values()].sort(
    (a, b) => b.amount - a.amount,
  );
  const totalIn = sumOf(Object.values(inflows), (value) => value);
  const totalOut =
    sumOf(Object.values(outflows), (value) => value) +
    sumOf(byCategory, (row) => row.amount);
  const own = (accounts: AccountingPositionAccount[]) =>
    accounts.filter((account) => business.has(account.id));
  const accounts = own(balancesAt(db, days.to));
  const opening = sumOf(
    own(balancesAt(db, days.from, true)),
    (account) => account.balance,
  );
  const closing = sumOf(accounts, (account) => account.balance);
  return {
    opening,
    inflows: { ...inflows, total: totalIn },
    outflows: { byCategory, ...outflows, total: totalOut },
    net: totalIn - totalOut,
    closing,
    unexplained: closing - opening - (totalIn - totalOut),
    accounts,
  };
}

function cashFlowByDay(db: Db, days: Days): AccountingCashFlowDay[] {
  const business = businessAccounts(db);
  const byDay = new Map<string, { in: number; out: number }>();
  for (const movement of moneyOf(db).transactions) {
    if (
      !business.has(movement.account.id) ||
      movement.type === "transfer" ||
      movement.date < days.from ||
      movement.date > days.to
    ) {
      continue;
    }
    const day = byDay.get(movement.date) ?? { in: 0, out: 0 };
    if (movement.amount >= 0) day.in += movement.amount;
    else day.out -= movement.amount;
    byDay.set(movement.date, day);
  }
  return [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, day]) => ({ date, ...day, net: day.in - day.out }));
}

// --- The developments of a span -------------------------------------------------

function analysisOf(
  db: Db,
  rows: Row[],
  days: Days,
): AccountingDashboardAnalysis {
  const monthly = days.days > 31;
  const points = new Map<string, AccountingAnalysisPoint>();
  const at = (day: string): AccountingAnalysisPoint => {
    const key = monthly ? day.slice(0, 7) : day;
    let point = points.get(key);
    if (!point) {
      point = {
        key,
        revenue: 0,
        costOfGoods: 0,
        operatingExpenses: 0,
        profit: 0,
        marketing: 0,
        deliveryCosts: 0,
        supplierCosts: 0,
        outputVat: 0,
        inputVat: 0,
        cashIn: 0,
        cashOut: 0,
      };
      points.set(key, point);
    }
    return point;
  };
  for (const { entry, day } of pick(rows, { days })) {
    const point = at(day);
    if (entry.side === "income") {
      point.revenue += entry.net;
      continue;
    }
    if (entry.kind === "cost_of_goods_sold") point.costOfGoods += entry.amount;
    if ((OPERATING as readonly string[]).includes(entry.kind)) {
      point.operatingExpenses += entry.amount;
    }
    if (entry.kind === "marketing_expense") point.marketing += entry.amount;
    if (entry.kind === "delivery_expense") point.deliveryCosts += entry.amount;
    if (
      entry.kind === "supplier_service_expense" ||
      entry.kind === "product_purchase"
    ) {
      point.supplierCosts += entry.amount;
    }
  }
  const output = pick(rows, {
    basis: settingsOn(db, days.to).vatMethod === "ist" ? "cash" : "accrual",
    side: "income",
    days,
    by: "vatDate",
  });
  for (const { entry, vatDay } of output) at(vatDay).outputVat += entry.vat;
  for (const { entry, vatDay } of pick(rows, {
    side: "expense",
    days,
    by: "vatDate",
  })) {
    at(vatDay).inputVat += entry.deductibleVat;
  }
  for (const day of cashFlowByDay(db, days)) {
    const point = at(day.date);
    point.cashIn += day.in;
    point.cashOut += day.out;
  }
  const series = [...points.values()].sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  for (const point of series) {
    point.profit = point.revenue - point.costOfGoods - point.operatingExpenses;
  }
  return { bucket: monthly ? "month" : "day", series };
}

// --- Notifications --------------------------------------------------------------

function notificationsOf(
  db: Db,
  rows: Row[],
  now: number,
  tradeTax = tradeTaxOf(db, rows, now),
): AccountingNotification[] {
  const today = berlinDay(now);
  const documents = db.accounting.documents.documents;
  const waiting = documents.filter((doc) => doc.status !== "approved");
  const movements = moneyOf(db).transactions.filter(
    (movement) => !movement.reconciled,
  );
  const open = openDocuments(db, "incoming");
  const taxes = openUntil(obligationsOf(db, now), addDays(today, 30));
  const overdueTaxes = taxes.filter((item) => item.state === "overdue");
  const months: string[] = [];
  const oldest = rows[rows.length - 1]?.day.slice(0, 7);
  for (
    let month = oldest ?? today.slice(0, 7);
    month < today.slice(0, 7);
    month = addDays(endOfMonth(month), 1).slice(0, 7)
  ) {
    if (!db.accounting.closedMonths.includes(month)) months.push(month);
  }
  const list: AccountingNotification[] = [];
  const add = (
    key: string,
    severity: AccountingNotification["severity"],
    count: number,
    message: string,
    link: AccountingNotification["link"],
  ) => {
    if (count > 0) list.push({ key, severity, count, message, link });
  };
  const review = { section: "documents", filter: { status: "pending_review" } };
  const unassigned = {
    section: "transactions",
    filter: { reconciled: "false" },
  };
  const unpaid = (dueBefore: string) => ({
    section: "documents",
    filter: { direction: "incoming", paymentStatus: "unpaid", dueBefore },
  });

  const overdue = overdueOf(open, today).length;
  add(
    "overdue_payments",
    "danger",
    overdue,
    `${overdue} bill(s) are past their due date.`,
    unpaid(today),
  );
  add(
    "overdue_tax_deadlines",
    "danger",
    overdueTaxes.length,
    `${overdueTaxes.length} tax deadline(s) have passed.`,
    { section: "tax-calendar" },
  );
  const upcoming = taxes.length - overdueTaxes.length;
  add(
    "upcoming_tax_deadlines",
    "warning",
    upcoming,
    `${upcoming} tax deadline(s) within 30 days.`,
    { section: "tax-calendar" },
  );
  const failed = waiting.filter(
    (doc) => doc.extraction?.status === "failed",
  ).length;
  add(
    "failed_processing",
    "warning",
    failed,
    `${failed} document(s) could not be read.`,
    review,
  );
  const wrong = waiting.filter((doc) =>
    doc.issues.some((issue) => issue.severity === "error"),
  ).length;
  add(
    "incorrect_calculations",
    "warning",
    wrong,
    `${wrong} document(s) have figures that do not add up.`,
    review,
  );
  const pending = waiting.filter(
    (doc) => doc.status !== "needs_correction",
  ).length;
  add(
    "pending_review",
    "warning",
    pending,
    `${pending} document(s) wait for review.`,
    review,
  );
  const correction = waiting.length - pending;
  add(
    "needs_correction",
    "warning",
    correction,
    `${correction} document(s) need correction.`,
    { section: "documents", filter: { status: "needs_correction" } },
  );
  const missingBills = movements.filter(
    (movement) => movement.amount < 0,
  ).length;
  add(
    "missing_purchase_invoices",
    "warning",
    missingBills,
    `${missingBills} payment(s) went out without a document.`,
    unassigned,
  );
  add(
    "unmatched_transactions",
    "warning",
    movements.length,
    `${movements.length} money movement(s) are not assigned.`,
    unassigned,
  );
  const withoutFile = documents.filter(
    (doc) => doc.direction === "incoming" && doc.file === null,
  ).length;
  add(
    "missing_documents",
    "info",
    withoutFile,
    `${withoutFile} record(s) have no document attached.`,
    { section: "documents" },
  );
  const dueSoon = open.filter(
    (doc) =>
      doc.dueDate !== null &&
      doc.dueDate >= today &&
      doc.dueDate <= addDays(today, 7),
  ).length;
  add(
    "upcoming_payments",
    "info",
    dueSoon,
    `${dueSoon} bill(s) are due within 7 days.`,
    unpaid(addDays(today, 8)),
  );
  add(
    "incomplete_periods",
    "info",
    months.length,
    `${months.length} month(s) are not closed: ${months.join(", ")}.`,
    { section: "periods" },
  );
  const requests = accessRequests(db).filter(
    (request) => request.status === "pending",
  ).length;
  add(
    "permission_requests",
    "info",
    requests,
    `${requests} permission request(s) of the tax adviser wait for a decision.`,
    { section: "access" },
  );
  if (tradeTax.alert !== null) {
    list.push({
      key: "trade_tax_allowance",
      severity: tradeTax.alert >= 100 ? "danger" : "warning",
      count: 1,
      message: `${tradeTax.utilization} % of the Gewerbesteuer-Freibetrag of ${tradeTax.year} is used.`,
      link: { section: "trade-tax" },
    });
  }
  const order = { danger: 0, warning: 1, info: 2 };
  return list.sort((a, b) => order[a.severity] - order[b.severity]);
}

// --- The answers ----------------------------------------------------------------

type Span = ReturnType<typeof spanOf>;

const spanOnly = ({
  range,
  period,
  from,
  to,
  days,
  timeZone,
}: AccountingSpanView): AccountingSpanViewWithoutPrevious => ({
  range,
  period,
  from,
  to,
  days,
  timeZone,
});

/** What discount codes and coins took off the orders paid in a span. */
function discountsOf(db: Db, days: Days): number {
  return sumOf(
    db.orders.filter(
      (order) =>
        order.status !== "cancelled" &&
        order.payment.paidAt !== null &&
        within(days, order.payment.paidAt),
    ),
    (order) => order.totals.discount + order.totals.rewards,
  );
}

function dashboardOf(db: Db, now: number, span: Span): AccountingDashboard {
  const rows = rowsOf(db);
  const current = profitAndLoss(db, rows, span.current);
  const previous = profitAndLoss(db, rows, span.previous);
  const received = revenueOf(rows, "cash", span.current);
  const vat = vatOf(db, rows, span.current);
  const taxMoney = vatMoney(db, span.current);
  const running = vatReport(
    db,
    rows,
    now,
    currentTaxPeriod(now, PERIOD_KIND[settingsOn(db).vatFilingFrequency]),
  );
  const tradeTax = tradeTaxOf(db, rows, now);
  const { standard, reduced } = settingsOn(db, span.current.to).vatRates;
  const expenses = current.operatingExpenses.categories;
  const outputAt = (rate: number) =>
    vat.output.byRate.find((row) => row.vatRate === rate)?.vat ?? 0;
  const inputAt = (rate: number) =>
    vat.input.byRate.find((row) => row.vatRate === rate)?.deductibleVat ?? 0;
  return {
    ...span.view,
    performance: {
      grossSales: kpi(
        current.revenue.total.gross,
        previous.revenue.total.gross,
      ),
      netSales: kpi(current.netRevenue, previous.netRevenue),
      deliveryRevenue: current.revenue.deliveryRevenue.net,
      discounts: discountsOf(db, span.current),
      refunds: -received.corrections.gross,
      productPurchases: current.productPurchases,
      costOfGoods: current.costOfGoods,
      grossProfit: kpi(current.grossProfit, previous.grossProfit),
      deliveryCosts: amountOf(expenses, ["delivery_expense"]),
      supplierServiceCosts: amountOf(expenses, ["supplier_service_expense"]),
      packagingCosts: amountOf(expenses, ["packaging_expense"]),
      marketingExpenses: amountOf(expenses, ["marketing_expense"]),
      paymentFees: amountOf(expenses, ["payment_fee_expense"]),
      labourCosts: amountOf(expenses, ["labour_expense"]),
      otherExpenses: amountOf(expenses, [
        "operating_expense",
        "administrative_expense",
      ]),
      expenseCategories: expenses.map((row) => ({
        categoryId: row.categoryId,
        name: row.name,
        classification: row.classification,
        amount: row.amount,
      })),
      operatingExpenses: kpi(
        current.operatingExpenses.total,
        previous.operatingExpenses.total,
      ),
      operatingProfit: kpi(current.operatingProfit, previous.operatingProfit),
      margin: current.margin,
      previousMargin: previous.margin,
      profitAfterTradeTax: tradeTax.profitAfterTax,
    },
    vat: {
      method: vat.method,
      outputVat: vat.output.total,
      outputVatReduced: outputAt(reduced),
      outputVatStandard: outputAt(standard),
      inputVat: vat.input.total,
      inputVatReduced: inputAt(reduced),
      inputVatStandard: inputAt(standard),
      payable: vat.payable,
      refundExpected: vat.refundExpected,
      paid: taxMoney.paid,
      refundsReceived: taxMoney.refunded,
      currentPeriod: {
        key: running.period.key,
        payable: running.settlement.payable,
        paid: running.settlement.paid,
        outstanding: running.settlement.outstanding,
      },
    },
    tradeTax,
    position: positionOf(db, now),
    notifications: notificationsOf(db, rows, now, tradeTax),
    analysis: analysisOf(db, rows, span.current),
  };
}

const totalsOf = (
  categories: AccountingExpenseCategoryRow[],
): AccountingCostTotals => ({
  net: sumOf(categories, (row) => row.net),
  vat: sumOf(categories, (row) => row.vat),
  gross: sumOf(categories, (row) => row.gross),
  amount: sumOf(categories, (row) => row.amount),
  deductibleVat: sumOf(categories, (row) => row.deductibleVat),
  nonDeductibleVat: sumOf(categories, (row) => row.nonDeductibleVat),
  count: sumOf(categories, (row) => row.count),
});

/** The spending of a section over a span, next to the span before. */
function sectionOf(
  db: Db,
  rows: Row[],
  now: number,
  span: Span,
  section: AccountingCostSection,
): AccountingCostSummary {
  const kinds = SECTION_KINDS[section];
  const categories = expensesOf(db, rows, "accrual", span.current, kinds);
  const open = openDocuments(db, "incoming", kinds);
  const inRange = db.accounting.documents.documents.filter(
    (doc) =>
      doc.status === "approved" &&
      doc.direction === "incoming" &&
      doc.category !== null &&
      kinds.includes(doc.category.classification) &&
      doc.invoiceDate !== null &&
      within(span.current, doc.invoiceDate),
  );
  return {
    ...span.view,
    section,
    totals: totalsOf(categories),
    previousTotals: totalsOf(
      expensesOf(db, rows, "accrual", span.previous, kinds),
    ),
    paid: totalsOf(expensesOf(db, rows, "cash", span.current, kinds)).gross,
    categories,
    suppliers: suppliersOf(rows, span.current, kinds),
    outstanding: countAmount(open),
    overdue: countAmount(overdueOf(open, berlinDay(now))),
    byPaymentStatus: (["unpaid", "partial", "paid"] as const).map((status) => ({
      status,
      count: inRange.filter((doc) => doc.payment.status === status).length,
    })),
    paidPrivately: inRange.filter((doc) => doc.paidPrivately).length,
    recurring: inRange.filter((doc) => doc.recurring).length,
  };
}

function supplierCosts(
  db: Db,
  now: number,
  span: Span,
): AccountingSupplierCosts {
  const rows = rowsOf(db);
  const costs = sectionOf(db, rows, now, span, "supplier");
  const purchases = amountOf(costs.categories, ["product_purchase"]);
  const fulfilled = sumEntries(
    entriesIn(rows, {
      side: "expense",
      kinds: ["cost_of_goods_sold"],
      sourceType: "order",
      days: span.current,
    }),
  ).amount;
  return {
    ...costs,
    purchases,
    fulfilledPurchases: fulfilled,
    serviceCharges: amountOf(costs.categories, ["supplier_service_expense"]),
    notInvoiced: Math.max(fulfilled - purchases, 0),
  };
}

function deliveryCosts(
  db: Db,
  now: number,
  span: Span,
): AccountingDeliveryCosts {
  const rows = rowsOf(db);
  const costs = sectionOf(db, rows, now, span, "delivery");
  const revenue = revenueOf(rows, "accrual", span.current).deliveryRevenue;
  const invoices = groupBy(
    entriesIn(rows, {
      side: "income",
      sourceType: "invoice",
      channel: "webshop",
      days: span.current,
    }),
    (entry) => entry.source.id,
  );
  return {
    ...costs,
    revenue,
    previousRevenue: revenueOf(rows, "accrual", span.previous).deliveryRevenue,
    freeDeliveryOrders: [...invoices.values()].filter(
      (parts) => !parts.some((entry) => entry.kind === "delivery_revenue"),
    ).length,
    profit: revenue.net - costs.totals.amount,
    vatBalance: revenue.vat - costs.totals.deductibleVat,
  };
}

/** Read from the shop itself: its credit notes, refunds, orders and returns. */
function refundsOf(db: Db, span: Span): AccountingRefunds {
  const inside = (at: string | null) => at !== null && within(span.current, at);
  const newest = (a: { date: string | null }, b: { date: string | null }) =>
    (b.date ?? "").localeCompare(a.date ?? "");
  const creditNotes = db.invoices
    .filter((note) => note.type === "credit_note" && inside(note.issuedAt))
    .slice(0, 500);
  const refundView = (refund: Refund): AccountingRefundItem => ({
    type: "refund",
    id: refund.id,
    number: refund.refundNumber,
    date: refund.completedAt,
    orderId: refund.orderId,
    orderNumber: refund.orderNumber,
    amount: refund.amount,
    status: refund.status,
    method: refund.method,
    reason: refund.reason,
  });
  const paid = db.refunds
    .filter(
      (refund) => refund.status === "completed" && inside(refund.completedAt),
    )
    .slice(0, 500);
  const pending = db.refunds
    .filter((refund) =>
      ["pending", "processing", "failed"].includes(refund.status),
    )
    .sort((a, b) => (a.id < b.id ? 1 : -1))
    .slice(0, 200);
  const supplierNotes = db.accounting.documents.documents.filter(
    (doc) =>
      doc.direction === "incoming" &&
      doc.kind === "credit_note" &&
      doc.status === "approved" &&
      doc.invoiceDate !== null &&
      within(span.current, doc.invoiceDate),
  );
  const part = (refunds: Refund[]): AccountingCountAmount => ({
    count: refunds.length,
    amount: sumOf(refunds, (refund) => refund.amount),
  });
  return {
    ...span.view,
    customerCreditNotes: {
      count: creditNotes.length,
      net: sumOf(creditNotes, (note) => note.totals.netTotal),
      vat: sumOf(creditNotes, (note) => note.totals.vatTotal),
      gross: sumOf(creditNotes, (note) => note.totals.total),
    },
    refundsPaid: {
      ...part(paid),
      byMethod: (["stripe", "manual"] as const).map((method) => ({
        method,
        ...part(paid.filter((refund) => refund.method === method)),
      })),
      byReason: [...groupBy(paid, (refund) => refund.reason).values()].map(
        (group) => ({ reason: group[0]?.reason ?? "other", ...part(group) }),
      ),
    },
    refundsOpen: part(pending),
    cancelledOrders: db.orders.filter((order) =>
      inside(order.cancellation?.at ?? null),
    ).length,
    returnsRestocked: db.returns.filter(
      (entry) => entry.status === "completed" && inside(entry.restockedAt),
    ).length,
    supplierCreditNotes: {
      count: supplierNotes.length,
      gross: sumOf(supplierNotes, (doc) => doc.data.totals.gross),
    },
    chargebacks: null,
    items: [
      ...creditNotes.map((note): AccountingCreditNoteItem => ({
        type: "credit_note",
        id: note.id,
        number: note.number,
        date: note.issuedAt,
        orderId: note.orderId,
        orderNumber: note.orderNumber,
        invoiceNumber: note.invoiceNumber,
        amount: note.totals.total,
        net: note.totals.netTotal,
        vat: note.totals.vatTotal,
      })),
      ...paid.map(refundView),
    ].sort(newest),
    open: pending.map(refundView),
    supplierCreditNoteItems: supplierNotes.map(documentRow),
  };
}

/** The goods of the paid orders of the shop in a span, at today's buying prices. */
function profitabilityOf(
  db: Db,
  span: Span,
  by: AccountingProfitability["by"],
): AccountingProfitability {
  const catalogue = new Map(
    db.products.flatMap((product) =>
      product.variants.map(
        (variant) => [variant.id, { product, cost: variant.cost }] as const,
      ),
    ),
  );
  const orders = db.orders.filter(
    (order) =>
      order.status !== "cancelled" &&
      order.payment.paidAt !== null &&
      within(span.current, order.payment.paidAt),
  );
  const groups = new Map<
    string,
    Omit<AccountingProfitabilityRow, "profit" | "margin">
  >();
  for (const item of orders.flatMap((order) => order.items)) {
    const known = catalogue.get(item.variantId);
    const key =
      by === "product"
        ? item.sku
        : by === "brand"
          ? (known?.product.brand?.trim() ?? "")
          : (known?.product.categoryId ?? "");
    const row = groups.get(key) ?? {
      key,
      name:
        by === "product"
          ? item.name.en
          : by === "brand"
            ? key || "Without brand"
            : (db.categories.find((category) => category.id === key)?.name.en ??
              "Removed category"),
      detail:
        by === "product"
          ? `${item.packSize.value} ${item.packSize.unit}`
          : null,
      units: 0,
      revenue: 0,
      cost: 0,
      unitsWithoutCost: 0,
    };
    const units = Math.max(
      (item.deliveredQuantity > 0 ? item.deliveredQuantity : item.quantity) -
        item.returnedQuantity,
      0,
    );
    const gross = Math.max(
      item.finalLineTotal - item.discountAmount - (item.rewardAmount ?? 0),
      0,
    );
    row.units += units;
    row.revenue += gross - vatInGross(gross, item.vatRate);
    const unitCost = known?.cost ?? null;
    if (unitCost === null) row.unitsWithoutCost += units;
    else row.cost += units * unitCost;
    groups.set(key, row);
  }
  const items = [...groups.values()]
    .map((row): AccountingProfitabilityRow => {
      const cost = Math.round(row.cost);
      return {
        ...row,
        cost,
        profit: row.revenue - cost,
        margin: ratio(row.revenue - cost, row.revenue),
      };
    })
    .sort((a, b) => b.profit - a.profit);
  return {
    ...span.view,
    by,
    orders: orders.length,
    totals: {
      units: sumOf(items, (item) => item.units),
      revenue: sumOf(items, (item) => item.revenue),
      cost: sumOf(items, (item) => item.cost),
      profit: sumOf(items, (item) => item.profit),
    },
    items,
  };
}

// --- Demo data ------------------------------------------------------------------

/** A whole number below `below` that follows from `seed` alone. */
const mix = (seed: number, below: number) =>
  (Math.imul(seed + 11, 0x9e3779b1) >>> 12) % below;

const BOTH = ["accrual", "cash"] as const;
const WHOLESALE = [
  "Restaurant Shiva, Köln",
  "Asia Markt Hoffmann GmbH",
  "Café Chai & Co. KG",
];
const OFFLINE = ["Wochenmarkt Ehrenfeld", "Hofverkauf", "Diwali-Basar Köln"];

/**
 * The sales of the shop over twelve months, every day in the last three:
 * invoices of the webshop with their goods at both VAT rates and a delivery
 * charge, sales at the market and to wholesale customers, credit notes with
 * their refunds, and what an order books itself (its goods, its payment fee).
 */
export function seedFigures(db: Db, now: number): FiguresState {
  const today = berlinDay(now);
  const { standard, reduced } = settingsOn(db).vatRates;
  const feeCategory = db.accounting.setup.categories.find(
    (category) => category.classification === "payment_fee_expense",
  );
  const entries: AccountingEntry[] = [];
  const book = (
    at: number,
    bases: readonly AccountingEntryBasis[],
    fields: EntryFields,
  ) => {
    if (at > now) return;
    for (const basis of bases) {
      const entry = entryOf(at, basis, fields);
      seededDays.set(entry, berlinDay(at));
      entries.push(entry);
    }
  };
  let sale = 0;
  for (let back = 365; back >= 0; back -= back > 92 ? 3 : 1) {
    const day = addDays(today, -back);
    const count = back > 92 ? 1 : 1 + mix(back, 3);
    for (let nth = 0; nth < count; nth += 1) {
      sale += 1;
      const at = berlinMoment(day, 9 + nth * 4, mix(sale, 60));
      const year = day.slice(0, 4);
      const channel: AccountingSalesChannel =
        sale % 13 === 5 ? "wholesale" : sale % 17 === 9 ? "offline" : "webshop";
      const shop = channel === "webshop";
      const factor = channel === "wholesale" ? 9 : 1;
      const food = (1800 + mix(sale, 5200)) * factor;
      const other = sale % 4 === 0 ? (600 + mix(sale + 7, 2400)) * factor : 0;
      const delivery = shop && food + other < 4900 ? 490 : 0;
      const orderId = shop ? newId(at) : null;
      const orderNumber = shop ? `RF-${3000 + sale}` : null;
      const party = shop
        ? null
        : ((channel === "wholesale" ? WHOLESALE : OFFLINE)[sale % 3] ?? null);
      const sell = (
        source: AccountingEntrySource,
        kind: "product_sales" | "delivery_revenue",
        gross: number,
        rate: number,
        when: number,
        bases: readonly AccountingEntryBasis[],
      ) => {
        const vat = Math.sign(gross) * vatInGross(Math.abs(gross), rate);
        book(when, bases, {
          side: "income",
          kind,
          net: gross - vat,
          vat,
          gross,
          vatRate: rate,
          treatment: rate === 0 ? "zero_rated" : "taxable",
          channel,
          party,
          source,
          orderId,
          orderNumber,
          description: `${kind === "product_sales" ? "Products" : "Delivery"} ${rate / 100} %, ${source.type.replace("_", " ")} ${source.number}`,
        });
      };
      const invoice: AccountingEntrySource = {
        type: "invoice",
        id: newId(at),
        number: `INV-${year}-${pad(sale, 6)}`,
      };
      sell(invoice, "product_sales", food, reduced, at, BOTH);
      if (other > 0) sell(invoice, "product_sales", other, standard, at, BOTH);
      if (delivery > 0) {
        sell(invoice, "delivery_revenue", delivery, reduced, at, BOTH);
      }
      if (!orderId || !orderNumber) continue;

      const order: AccountingEntrySource = {
        type: "order",
        id: orderId,
        number: orderNumber,
      };
      const goodsNet =
        food - vatInGross(food, reduced) + other - vatInGross(other, standard);
      const cost = Math.round((goodsNet * (52 + mix(sale + 3, 14))) / 100);
      const fee = Math.round((food + other + delivery) * 0.015) + 25;
      book(at, BOTH, {
        side: "expense",
        kind: "cost_of_goods_sold",
        net: cost,
        vat: 0,
        gross: cost,
        vatRate: 0,
        treatment: "no_vat",
        source: order,
        orderId,
        orderNumber,
        description: `Goods of order ${orderNumber}`,
      });
      book(at, BOTH, {
        side: "expense",
        kind: "payment_fee_expense",
        net: fee,
        vat: 0,
        gross: fee,
        vatRate: 0,
        treatment: "exempt",
        categoryId: feeCategory?.id ?? null,
        accountCode: feeCategory?.accountCode ?? null,
        source: order,
        orderId,
        orderNumber,
        description: `Payment fee of order ${orderNumber}`,
      });
      if (sale % 11 !== 3) continue;

      // A part of the goods came back: the credit note takes the revenue
      // back, the refund the money two days later.
      const taken = -Math.round(food * 0.4);
      const noted = at + 3 * DAY;
      sell(
        {
          type: "credit_note",
          id: newId(noted),
          number: `CN-${year}-${pad(sale, 6)}`,
        },
        "product_sales",
        taken,
        reduced,
        noted,
        ["accrual"],
      );
      sell(
        {
          type: "refund",
          id: newId(noted + 2 * DAY),
          number: `${orderNumber}-RF1`,
        },
        "product_sales",
        taken,
        reduced,
        noted + 2 * DAY,
        ["cash"],
      );
    }
  }
  return { entries };
}

// --- Routes ---------------------------------------------------------------------

const ENTRY_PARAMS = [
  ...SPAN_PARAMS,
  "limit",
  "cursor",
  "basis",
  "side",
  "kind",
  "categoryId",
  "subcategoryId",
  "campaignId",
  "party",
  "channel",
  "vatRate",
  "sourceType",
  "sourceId",
  "by",
];

export function registerAccountingFigures(router: Router): void {
  const base = "/v1/admin/accounting";

  /** A route that takes the date filter and nothing else. */
  const spanRoute = (
    path: string,
    answer: (db: Db, now: number, span: Span) => unknown,
  ) =>
    router.get(`${base}/${path}`, {}, (ctx) => {
      guard(ctx, "accounting.read");
      onlyParams(ctx.query, SPAN_PARAMS);
      return json(answer(ctx.db, ctx.now, spanOf(ctx.query, ctx.now)));
    });

  spanRoute("dashboard", (db, now, span) => {
    const body: AccountingDashboard = dashboardOf(db, now, span);
    return body;
  });

  router.get(`${base}/notifications`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const body: ListResult<AccountingNotification> = {
      items: notificationsOf(ctx.db, rowsOf(ctx.db), ctx.now),
    };
    return json(body);
  });

  router.get(`${base}/entries`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const { query } = ctx;
    onlyParams(query, ENTRY_PARAMS);
    const span = SPAN_PARAMS.some((name) => query.get(name))
      ? spanOf(query, ctx.now)
      : null;
    const by = enumParam(query, "by", ["date", "vatDate"] as const);
    const found = pick(rowsOf(ctx.db), {
      basis: enumParam(query, "basis", ACCOUNTING_ENTRY_BASES),
      side: enumParam(query, "side", ACCOUNTING_ENTRY_SIDES),
      kinds: query.get("kind")?.split(",").filter(Boolean),
      categoryId: idParam(query, "categoryId"),
      subcategoryId: idParam(query, "subcategoryId"),
      campaignId: idParam(query, "campaignId"),
      party: query.get("party") || undefined,
      channel: enumParam(query, "channel", ACCOUNTING_SALES_CHANNELS),
      vatRate: query.get("vatRate")
        ? intParam(query, "vatRate", 0, 0, 10_000)
        : undefined,
      sourceType: enumParam(query, "sourceType", ACCOUNTING_ENTRY_SOURCE_TYPES),
      sourceId: idParam(query, "sourceId"),
      by,
      days: span?.current,
    });
    if (by === "vatDate") {
      found.sort((a, b) => (a.entry.vatDate < b.entry.vatDate ? 1 : -1));
    }
    const entries = found.map((row) => row.entry);
    const body: AccountingEntryList = {
      ...(span?.view ?? {}),
      totals: sumEntries(entries),
      ...cursorRows(entries, query, { fallback: 50, max: 200 }),
    };
    return json(body);
  });

  router.get(`${base}/profit-loss`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, [...SPAN_PARAMS, "view"]);
    const view = enumParam(ctx.query, "view", ACCOUNTING_PROFIT_LOSS_VIEWS);
    const span = spanOf(ctx.query, ctx.now);
    const rows = rowsOf(ctx.db);
    if (view === "tax") {
      const previous = taxProfit(ctx.db, rows, span.previous);
      const tradeTax = tradeTaxOf(
        ctx.db,
        rows,
        ctx.now,
        Number(span.current.to.slice(0, 4)),
      );
      const body: AccountingProfitLossTax = {
        ...spanOnly(span.view),
        ...taxProfit(ctx.db, rows, span.current),
        previous: {
          income: previous.income.total,
          expenses: previous.expenses.total,
          profit: previous.profit,
        },
        tradeTax: {
          year: tradeTax.year,
          tax: tradeTax.tax,
          profitAfterTax: tradeTax.profitAfterTax,
        },
      };
      return json(body);
    }
    const previous = profitAndLoss(ctx.db, rows, span.previous);
    const body: AccountingProfitLossManagement = {
      ...spanOnly(span.view),
      ...profitAndLoss(ctx.db, rows, span.current),
      previous: {
        netRevenue: previous.netRevenue,
        costOfGoods: previous.costOfGoods.amount,
        grossProfit: previous.grossProfit,
        operatingExpenses: previous.operatingExpenses.total,
        operatingProfit: previous.operatingProfit,
        margin: previous.margin,
        categories: previous.operatingExpenses.categories.map((row) => ({
          categoryId: row.categoryId,
          name: row.name,
          amount: row.amount,
        })),
      },
      series: analysisOf(ctx.db, rows, span.current),
    };
    return json(body);
  });

  router.get(`${base}/profitability`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, [...SPAN_PARAMS, "by"]);
    const by =
      enumParam(ctx.query, "by", ACCOUNTING_PROFITABILITY_GROUPS) ?? "product";
    const body: AccountingProfitability = profitabilityOf(
      ctx.db,
      spanOf(ctx.query, ctx.now),
      by,
    );
    return json(body);
  });

  // `purchases/summary` is the answer of `costs/supplier`, also in `section`.
  for (const path of ["purchases/summary", "costs/supplier"]) {
    spanRoute(path, (db, now, span) => {
      const body: AccountingSupplierCosts = supplierCosts(db, now, span);
      return body;
    });
  }
  spanRoute("expenses/summary", (db, now, span) => {
    const body: AccountingCostSummary = sectionOf(
      db,
      rowsOf(db),
      now,
      span,
      "expenses",
    );
    return body;
  });
  spanRoute("costs/packaging", (db, now, span) => {
    const body: AccountingCostSummary = sectionOf(
      db,
      rowsOf(db),
      now,
      span,
      "packaging",
    );
    return body;
  });
  spanRoute("costs/delivery", (db, now, span) => {
    const body: AccountingDeliveryCosts = deliveryCosts(db, now, span);
    return body;
  });

  spanRoute("refunds", (db, _now, span) => {
    const body: AccountingRefunds = refundsOf(db, span);
    return body;
  });

  spanRoute("cash-flow", (db, now, span) => {
    const previous = cashFlowOf(db, span.previous);
    const position = positionOf(db, now);
    const body: AccountingCashFlow = {
      ...spanOnly(span.view),
      ...cashFlowOf(db, span.current),
      previous: {
        inflows: previous.inflows.total,
        outflows: previous.outflows.total,
        net: previous.net,
      },
      byDay: cashFlowByDay(db, span.current),
      position,
      forecast: forecastOf(db, now, position),
    };
    return body;
  });

  router.get(`${base}/vat`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, ["period"]);
    const key = ctx.query.get("period");
    const period = key
      ? taxPeriod(key)
      : currentTaxPeriod(
          ctx.now,
          PERIOD_KIND[settingsOn(ctx.db).vatFilingFrequency],
        );
    const body: AccountingVat = vatReport(
      ctx.db,
      rowsOf(ctx.db),
      ctx.now,
      period,
    );
    return json(body);
  });

  router.get(`${base}/vat/history`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, ["year"]);
    const year = yearParam(ctx.query, ctx.now);
    const today = berlinDay(ctx.now);
    const lastDay = `${year}-12-31`;
    const settings = settingsOn(ctx.db, today < lastDay ? today : lastDay);
    const frequency = settings.vatFilingFrequency;
    const keys =
      frequency === "monthly"
        ? Array.from(
            { length: 12 },
            (_, index) => `${year}-${pad(index + 1, 2)}`,
          )
        : frequency === "quarterly"
          ? [1, 2, 3, 4].map((quarter) => `${year}-Q${quarter}`)
          : [String(year)];
    const rows = rowsOf(ctx.db);
    const body: AccountingVatHistory = {
      year,
      frequency,
      method: settings.vatMethod,
      items: keys.map((key): AccountingVatHistoryRow => {
        const report = vatReport(ctx.db, rows, ctx.now, taxPeriod(key));
        return {
          period: report.period,
          outputVat: report.output.total,
          inputVat: report.input.total,
          ...report.settlement,
        };
      }),
    };
    return json(body);
  });
}
