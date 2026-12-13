// Section 38: Tax & Accounting, the taxes of a year and the end of a month:
// the Gewerbesteuer estimate, the tax calendar, the monthly closing with its
// checklist, and the reports with their export
// (docs/reference/backend/tax-accounting.md, sections 10, 11, 15 and 16).
// Every figure is worked out when it is asked for, from the entries of
// figures.ts, the documents and the movements. Kept are only the tax
// obligations, the months and the adjustments to the Gewerbeertrag.

import { z } from "zod";
import type {
  AccountingAccountType,
  AccountingAccountView,
  AccountingAllocationDetail,
  AccountingAllowanceAlert,
  AccountingAmounts,
  AccountingCashFlowFigures,
  AccountingCategoryAmount,
  AccountingChecklistKey,
  AccountingChecklistMode,
  AccountingClassification,
  AccountingDocumentDetail,
  AccountingEntry,
  AccountingExpenseCategoryRow,
  AccountingExpenseSums,
  AccountingExportFormat,
  AccountingObligationType,
  AccountingPeriodDetail,
  AccountingPeriodEvent,
  AccountingPeriodItem,
  AccountingPeriodList,
  AccountingPeriodSnapshot,
  AccountingPeriodStatus,
  AccountingProfitLossManagementFigures,
  AccountingProfitLossTaxFigures,
  AccountingReportColumn,
  AccountingReportColumnType,
  AccountingReportInfo,
  AccountingReportList,
  AccountingReportPreview,
  AccountingReportRow,
  AccountingReportTable,
  AccountingSettings,
  AccountingTaxCalendar,
  AccountingTaxGroup,
  AccountingTaxObligation,
  AccountingTradeTax,
  AccountingTradeTaxAdjustment,
  AccountingTradeTaxEstimate,
  AccountingTradeTaxHistory,
  AccountingTransactionDetail,
  AccountingVatFigures,
} from "../../src/lib/api/types/index.ts";
import {
  ACCOUNTING_ALLOWANCE_ALERTS,
  ACCOUNTING_CHECKLIST_KEYS,
  ACCOUNTING_EXPORT_FORMATS,
  ACCOUNTING_OBLIGATION_STATUSES,
  ACCOUNTING_OBLIGATION_TYPES,
} from "../../src/lib/api/types/accounting-figures.ts";
import type { Db } from "../db.ts";
import {
  enumParam,
  fail,
  json,
  newId,
  noContent,
  validationFailed,
} from "../http.ts";
import { textPdf, type PdfLine } from "../pdf.ts";
import type { Ctx, Router } from "../router.ts";
import { DAY, addDays, berlinDay, berlinMoment, iso } from "../time.ts";
import {
  ADVISER_ROLE_KEY,
  OWNER_ROLE_KEY,
  SPAN_PARAMS,
  currentTaxPeriod,
  daysBetween,
  endOfMonth,
  guard,
  idsFrom,
  monthOf,
  onlyParams,
  record,
  roleKeyOf,
  spanOf,
  taxPeriod,
  within,
  yearParam,
  type Days,
} from "./core.ts";
import { entriesOf, sumEntries } from "./figures.ts";
import { settingsOn } from "./setup.ts";

// --- What is kept -----------------------------------------------------------------

interface Confirmation {
  key: AccountingChecklistKey;
  by: string;
  at: string;
  note: string | null;
}

export interface PeriodRecord {
  month: string;
  status: AccountingPeriodStatus;
  closedAt: string | null;
  closedBy: string | null;
  confirmations: Confirmation[];
  /** Oldest first. */
  events: AccountingPeriodEvent[];
  snapshot: AccountingPeriodSnapshot | null;
}

export interface ClosingState {
  /**
   * The tax obligations as `GET tax-calendar` answers them. What follows
   * from the day and from the payments (`daysLeft`, `paid`, `outstanding`,
   * `lastPaidAt`, `state`) is worked out again by `obligationsOf`.
   */
  obligations: AccountingTaxObligation[];
  /** The months that were touched; a month without a record is open and untouched. */
  periods: PeriodRecord[];
  /** The adjustments to the Gewerbeertrag, by year. */
  adjustments: Record<string, AccountingTradeTaxAdjustment[]>;
}

// --- What this file reads of the other parts ----------------------------------------

type StoredAccount = AccountingAccountView;
/** A movement as money.ts keeps it. */
type Movement = AccountingTransactionDetail;

/** Everything a figure is worked out from, read once per request. */
interface Books {
  db: Db;
  state: ClosingState;
  today: string;
  /** The day of the first entry of the books; today when there is none. */
  firstDay: string;
  /** Without the entries that were taken back. */
  entries: AccountingEntry[];
  movements: Movement[];
  accounts: StoredAccount[];
  documents: AccountingDocumentDetail[];
}

function booksOf(
  db: Db,
  now: number,
  state: ClosingState = db.accounting.closing,
): Books {
  const today = berlinDay(now);
  const entries = entriesOf(db).filter((entry) => !entry.voided);
  const { money } = db.accounting;
  refreshObligations(state.obligations, money.transactions, today);
  return {
    db,
    state,
    today,
    firstDay: entries.reduce((first, entry) => {
      const day = berlinDay(Date.parse(entry.date));
      return day < first ? day : first;
    }, today),
    entries,
    movements: money.transactions,
    accounts: money.accounts,
    documents: db.accounting.documents.documents,
  };
}

// --- Arithmetic -----------------------------------------------------------------

const MAX_CENTS = 100_000_000_00;
const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const pad = (value: number) => String(value).padStart(2, "0");
const sumOf = <T>(items: readonly T[], value: (item: T) => number): number =>
  items.reduce((total, item) => total + value(item), 0);
const percentOf = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part / whole) * 1000) / 10;
const momentOf = (day: string, hour = 12) => iso(berlinMoment(day, hour));

function groupBy<T>(
  items: readonly T[],
  key: (item: T) => string,
): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const group = groups.get(name);
    if (group) group.push(item);
    else groups.set(name, [item]);
  }
  return [...groups];
}

/** `cost_of_goods_sold` reads "Cost of goods sold". */
function labelOf(kind: string): string {
  const words = kind.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function amountsOf(entries: AccountingEntry[]): AccountingAmounts {
  const { net, vat, gross } = sumEntries(entries);
  return { net, vat, gross };
}

function expenseSums(entries: AccountingEntry[]): AccountingExpenseSums {
  const sums = sumEntries(entries);
  return {
    ...sums,
    nonDeductibleVat: Math.max(
      sums.vat + sums.reverseChargeVat - sums.deductibleVat,
      0,
    ),
  };
}

/** Spending by category with its subcategories, largest first. */
function expenseRows(
  entries: AccountingEntry[],
): AccountingExpenseCategoryRow[] {
  return groupBy(entries, (entry) => entry.categoryId ?? `kind:${entry.kind}`)
    .flatMap(([, group]) => {
      const first = group[0];
      if (!first) return [];
      const row: AccountingExpenseCategoryRow = {
        categoryId: first.categoryId,
        name: first.category ?? labelOf(first.kind),
        classification: first.kind as AccountingClassification,
        ...expenseSums(group),
        subcategories: groupBy(group, (entry) => entry.subcategoryId ?? "")
          .map(([, rows]) => ({
            subcategoryId: rows[0]?.subcategoryId ?? null,
            name: rows[0]?.subcategory ?? "Without subcategory",
            ...expenseSums(rows),
          }))
          .sort((a, b) => b.amount - a.amount),
      };
      return [row];
    })
    .sort((a, b) => b.amount - a.amount);
}

// --- The figures a closed month keeps, and the reports show ------------------------

/** Not an expense of the span: goods, assets, and papers kept without an amount. */
const NOT_OPERATING: readonly string[] = [
  "product_purchase",
  "cost_of_goods_sold",
  "asset_purchase",
  "tax_document",
  "supporting_document",
];
const CORRECTIONS: readonly string[] = ["credit_note", "refund"];

function entriesIn(
  books: Books,
  days: Days,
  basis: AccountingEntry["basis"],
  side: AccountingEntry["side"],
): AccountingEntry[] {
  return books.entries.filter(
    (entry) =>
      entry.basis === basis && entry.side === side && within(days, entry.date),
  );
}

function managementOf(
  books: Books,
  days: Days,
): AccountingProfitLossManagementFigures {
  const income = entriesIn(books, days, "accrual", "income");
  const expense = entriesIn(books, days, "accrual", "expense");
  const ofKind = (kind: string) =>
    income.filter((entry) => entry.kind === kind);
  const spent = (kind: string) =>
    sumEntries(expense.filter((entry) => entry.kind === kind)).amount;
  const total = amountsOf(income);
  const settings = settingsOn(books.db, days.to);
  const costOfGoods = spent("cost_of_goods_sold");
  const operating = expenseRows(
    expense.filter((entry) => !NOT_OPERATING.includes(entry.kind)),
  );
  const assets = expenseRows(
    expense.filter((entry) => entry.kind === "asset_purchase"),
  );
  const operatingTotal = sumOf(operating, (row) => row.amount);
  const grossProfit = total.net - costOfGoods;
  return {
    view: "management",
    basis: "accrual",
    revenue: {
      productSales: amountsOf(ofKind("product_sales")),
      deliveryRevenue: amountsOf(ofKind("delivery_revenue")),
      otherRevenue: amountsOf(ofKind("other_revenue")),
      total,
      corrections: amountsOf(
        income.filter((entry) => CORRECTIONS.includes(entry.source.type)),
      ),
      byChannel: groupBy(income, (entry) => entry.channel ?? "none").map(
        ([, group]) => ({
          channel: group[0]?.channel ?? "none",
          ...amountsOf(group),
        }),
      ),
    },
    netRevenue: total.net,
    costOfGoods: {
      method: settings.costOfGoods,
      amount: costOfGoods,
      opening: null,
      closing: null,
      // The mock never works the cost of goods out from two inventories.
      fallback: settings.costOfGoods === "inventory_change",
    },
    productPurchases: spent("product_purchase"),
    grossProfit,
    grossMargin: percentOf(grossProfit, total.net),
    operatingExpenses: { total: operatingTotal, categories: operating },
    investments: {
      total: sumOf(assets, (row) => row.amount),
      categories: assets,
    },
    operatingProfit: grossProfit - operatingTotal,
    margin: percentOf(grossProfit - operatingTotal, total.net),
  };
}

/** What was paid on the obligations of a tax in a span, and what came back. */
function taxMoney(
  books: Books,
  days: Days,
  tax?: AccountingTaxGroup,
): { paid: number; refunded: number } {
  const money = { paid: 0, refunded: 0 };
  for (const movement of books.movements) {
    if (!within(days, movement.date)) continue;
    for (const allocation of movement.allocations) {
      const obligation = books.state.obligations.find(
        (item) => item.id === allocation.obligationId,
      );
      if (!obligation || (tax && obligation.tax !== tax)) continue;
      if (allocation.amount >= 0) money.paid += allocation.amount;
      else money.refunded -= allocation.amount;
    }
  }
  return money;
}

function taxProfitOf(books: Books, days: Days): AccountingProfitLossTaxFigures {
  const euer = settingsOn(books.db, days.to).accountingMethod === "euer";
  const basis = euer ? "cash" : "accrual";
  const income = sumEntries(entriesIn(books, days, basis, "income"));
  const expense = entriesIn(books, days, basis, "expense");
  const spent = (kind: string) =>
    sumEntries(expense.filter((entry) => entry.kind === kind)).amount;
  const categories = expenseRows(
    expense.filter((entry) => !NOT_OPERATING.includes(entry.kind)),
  );
  const operating = sumOf(categories, (row) => row.amount);
  // Only an EÜR counts VAT as money in and out.
  const vat = euer ? taxMoney(books, days, "vat") : { paid: 0, refunded: 0 };
  const vatCollected = euer ? income.vat : 0;
  const inputVatPaid = euer
    ? sumOf(expense, (entry) => entry.deductibleVat)
    : 0;
  const goods = spent("product_purchase");
  const incomeTotal = income.net + vatCollected + vat.refunded;
  const expensesTotal = goods + operating + inputVatPaid + vat.paid;
  return {
    view: "tax",
    method: euer ? "euer" : "guv",
    basis,
    income: {
      sales: income.net,
      vatCollected,
      vatRefunds: vat.refunded,
      total: incomeTotal,
    },
    expenses: {
      goods,
      operating: { total: operating, categories },
      inputVatPaid,
      vatPaid: vat.paid,
      total: expensesTotal,
    },
    assetPurchases: spent("asset_purchase"),
    profit: incomeTotal - expensesTotal,
  };
}

function vatOf(books: Books, days: Days): AccountingVatFigures {
  const settings = settingsOn(books.db, days.to);
  const basis = settings.vatMethod === "ist" ? "cash" : "accrual";
  const inSpan = books.entries.filter((entry) => within(days, entry.vatDate));
  const output = inSpan.filter(
    (entry) => entry.side === "income" && entry.basis === basis,
  );
  // Vorsteuer counts by the date of the invoice under either method.
  const input = inSpan.filter(
    (entry) => entry.side === "expense" && entry.basis === "accrual",
  );
  const byRate = (entries: AccountingEntry[]) =>
    groupBy(entries, (entry) => String(entry.vatRate)).sort(
      ([a], [b]) => Number(a) - Number(b),
    );
  const deductible = (entries: AccountingEntry[]) =>
    sumOf(entries, (entry) => entry.deductibleVat);
  const ofKind = (kind: string) =>
    deductible(input.filter((entry) => entry.kind === kind));
  const partial = input.filter(
    (entry) => entry.treatment === "partially_deductible",
  );
  const total = amountsOf(output);
  const reverseCharge = sumOf(input, (entry) => entry.reverseChargeVat);
  const inputTotal = deductible(input);
  const payable = total.vat + reverseCharge - inputTotal;
  return {
    method: settings.vatMethod,
    output: {
      byRate: byRate(output).map(([rate, group]) => ({
        vatRate: Number(rate),
        ...amountsOf(group),
      })),
      delivery: amountsOf(
        output.filter((entry) => entry.kind === "delivery_revenue"),
      ),
      corrections: amountsOf(
        output.filter((entry) => CORRECTIONS.includes(entry.source.type)),
      ),
      reverseCharge,
      net: total.net,
      total: total.vat + reverseCharge,
    },
    input: {
      byRate: byRate(input).map(([rate, group]) => ({
        vatRate: Number(rate),
        net: sumOf(group, (entry) => entry.net),
        vat: sumOf(group, (entry) => entry.vat),
        deductibleVat: deductible(group),
      })),
      byCategory: expenseRows(input).map((row) => ({
        categoryId: row.categoryId,
        name: row.name,
        classification: row.classification,
        net: row.net,
        vat: row.vat,
        deductibleVat: row.deductibleVat,
        nonDeductibleVat: row.nonDeductibleVat,
      })),
      purchases: ofKind("product_purchase"),
      delivery: ofKind("delivery_expense"),
      supplierServices: ofKind("supplier_service_expense"),
      packaging: ofKind("packaging_expense"),
      marketing: ofKind("marketing_expense"),
      reverseCharge,
      nonDeductible: expenseSums(input).nonDeductibleVat,
      partiallyDeductible: {
        vat: sumOf(partial, (entry) => entry.vat),
        deductibleVat: deductible(partial),
      },
      corrections: deductible(input.filter((entry) => entry.gross < 0)),
      total: inputTotal,
    },
    payable,
    refundExpected: Math.max(-payable, 0),
  };
}

/** What was on an account at the end of a day. */
function balanceOn(books: Books, account: StoredAccount, day: string): number {
  return (
    account.openingBalance +
    sumOf(
      books.movements.filter(
        (movement) =>
          movement.account.id === account.id && movement.date <= day,
      ),
      (movement) => movement.amount,
    )
  );
}

function cashFlowOf(books: Books, days: Days): AccountingCashFlowFigures {
  const business = books.accounts.filter(
    (account) => account.type !== "private",
  );
  const own = new Set(business.map((account) => account.id));
  const inflows = {
    customerPayments: 0,
    taxRefunds: 0,
    ownerContributions: 0,
    other: 0,
    unassigned: 0,
    total: 0,
  };
  const outflows = {
    refunds: 0,
    taxPayments: 0,
    ownerWithdrawals: 0,
    other: 0,
    unassigned: 0,
    total: 0,
  };
  const byCategory = new Map<string, AccountingCategoryAmount>();
  for (const movement of books.movements) {
    if (!own.has(movement.account.id) || !within(days, movement.date)) continue;
    if (movement.type === "transfer") {
      // Between two business accounts nothing came in and nothing went out.
      const other = books.movements.find(
        (item) => item.id === movement.transferId,
      );
      if (other && own.has(other.account.id)) continue;
    }
    const amount = Math.abs(movement.amount);
    if (movement.amount > 0) {
      inflows.total += amount;
      if (movement.type === "payment") inflows.customerPayments += amount;
      else if (movement.type === "tax") inflows.taxRefunds += amount;
      else if (movement.type === "owner_contribution")
        inflows.ownerContributions += amount;
      else if (movement.type === "unassigned") inflows.unassigned += amount;
      else inflows.other += amount;
      continue;
    }
    outflows.total += amount;
    if (movement.type === "shop_refund") outflows.refunds += amount;
    else if (movement.type === "tax") outflows.taxPayments += amount;
    else if (movement.type === "owner_withdrawal")
      outflows.ownerWithdrawals += amount;
    else if (movement.type === "unassigned") outflows.unassigned += amount;
    else if (movement.type !== "payment") outflows.other += amount;
    else {
      let assigned = 0;
      for (const allocation of movement.allocations) {
        const category = books.documents.find(
          (document) => document.id === allocation.documentId,
        )?.category;
        const part = Math.min(Math.abs(allocation.amount), amount - assigned);
        assigned += part;
        const row = byCategory.get(category?.id ?? "") ?? {
          categoryId: category?.id ?? null,
          name: category?.name ?? "Without category",
          classification: category?.classification ?? "operating_expense",
          amount: 0,
        };
        row.amount += part;
        byCategory.set(category?.id ?? "", row);
      }
      outflows.unassigned += amount - assigned;
    }
  }
  const before = addDays(days.from, -1);
  const opening = sumOf(business, (account) =>
    balanceOn(books, account, before),
  );
  const accounts = business.map((account) => ({
    id: account.id,
    name: account.name,
    type: account.type,
    balance: balanceOn(books, account, days.to),
  }));
  const closing = sumOf(accounts, (account) => account.balance);
  const net = inflows.total - outflows.total;
  return {
    opening,
    inflows,
    outflows: {
      byCategory: [...byCategory.values()].sort((a, b) => b.amount - a.amount),
      ...outflows,
    },
    net,
    closing,
    unexplained: closing - opening - net,
    accounts,
  };
}

// --- Gewerbesteuer ----------------------------------------------------------------

/** The ladder of `tax/trade-tax.ts`: rounded down to full 100 EUR, less the Freibetrag. */
function estimateOf(
  profit: number,
  adjustments: number,
  settings: AccountingSettings["tradeTax"],
): AccountingTradeTaxEstimate {
  const tradeIncome = profit + adjustments;
  const roundedIncome =
    tradeIncome > 0 ? Math.floor(tradeIncome / 10_000) * 10_000 : 0;
  const usedAllowance = Math.min(roundedIncome, settings.allowance);
  const taxableAmount = roundedIncome - usedAllowance;
  const baseAmount = Math.round((taxableAmount * settings.baseRate) / 10_000);
  const tax = Math.round((baseAmount * settings.multiplier) / 100);
  const utilization = percentOf(usedAllowance, settings.allowance);
  const alert: AccountingAllowanceAlert | null =
    utilization === null
      ? null
      : ([...ACCOUNTING_ALLOWANCE_ALERTS]
          .reverse()
          .find((level) => utilization >= level) ?? null);
  return {
    profit,
    adjustments,
    tradeIncome,
    roundedIncome,
    allowance: settings.allowance,
    usedAllowance,
    remainingAllowance: settings.allowance - usedAllowance,
    utilization,
    alert,
    taxableAmount,
    baseRate: settings.baseRate,
    baseAmount,
    multiplier: settings.multiplier,
    effectiveRate:
      Math.round((settings.baseRate * settings.multiplier) / 100) / 100,
    tax,
    profitAfterTax: profit - tax,
  };
}

function tradeTaxOf(books: Books, year: number): AccountingTradeTax {
  const running = year === Number(books.today.slice(0, 4));
  const from = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const to = running ? books.today : yearEnd;
  const settings = settingsOn(books.db, to);
  const taxProfit = taxProfitOf(books, {
    from,
    to,
    days: daysBetween(from, to),
  });
  const adjustmentItems = books.state.adjustments[String(year)] ?? [];
  const adjusted = sumOf(adjustmentItems, (item) => item.amount);
  const estimate = estimateOf(taxProfit.profit, adjusted, settings.tradeTax);
  const paid = sumOf(
    books.state.obligations.filter(
      (item) =>
        item.tax === "trade_tax" && item.period.startsWith(String(year)),
    ),
    (item) => item.paid,
  );
  return {
    year,
    from,
    to,
    preliminary: running,
    businessType: settings.businessType,
    municipality: settings.tradeTax.municipality,
    profitMethod: taxProfit.method,
    ...estimate,
    adjustmentItems,
    // The profit goes on at the pace of the year so far.
    yearEnd: running
      ? estimateOf(
          Math.round(
            (taxProfit.profit / daysBetween(from, to)) *
              daysBetween(from, yearEnd),
          ),
          adjusted,
          settings.tradeTax,
        )
      : null,
    paid,
    outstanding: Math.max(estimate.tax - paid, 0),
    overpaid: Math.max(paid - estimate.tax, 0),
  };
}

// --- Tax obligations ------------------------------------------------------------------

const TAX_OF: Record<AccountingObligationType, AccountingTaxGroup> = {
  vat_advance: "vat",
  vat_annual: "vat",
  trade_tax_prepayment: "trade_tax",
  trade_tax_annual: "trade_tax",
  income_tax_prepayment: "income_tax",
  income_tax_annual: "income_tax",
  euer: "other",
  other: "other",
};

/** Days before a deadline from which it counts as near. */
const DUE_SOON_DAYS = 14;

/** An obligation is paid only by the movements assigned to it: nothing is paid by a tick. */
function refreshObligations(
  obligations: AccountingTaxObligation[],
  movements: Movement[],
  today: string,
): void {
  for (const obligation of obligations) {
    let paid = 0;
    let lastPaid: string | null = null;
    for (const movement of movements) {
      for (const allocation of movement.allocations) {
        if (allocation.obligationId !== obligation.id) continue;
        paid += allocation.amount;
        if (lastPaid === null || movement.date > lastPaid)
          lastPaid = movement.date;
      }
    }
    const { amount, status, dueDate } = obligation;
    const settled =
      amount !== null && (amount >= 0 ? paid >= amount : paid <= amount);
    obligation.paid = paid;
    obligation.outstanding = amount === null ? null : amount - paid;
    obligation.lastPaidAt = lastPaid ? momentOf(lastPaid) : null;
    obligation.daysLeft =
      dueDate >= today
        ? daysBetween(today, dueDate) - 1
        : -(daysBetween(dueDate, today) - 1);
    obligation.state =
      status === "done" || (status === "filed" && settled)
        ? "done"
        : dueDate < today
          ? "overdue"
          : status === "filed"
            ? "filed"
            : obligation.daysLeft < DUE_SOON_DAYS
              ? "due_soon"
              : "upcoming";
  }
}

/** The stored obligations, brought up to the day and the payments of now. */
export function obligationsOf(db: Db, now: number): AccountingTaxObligation[] {
  const { obligations } = db.accounting.closing;
  refreshObligations(
    obligations,
    db.accounting.money.transactions,
    berlinDay(now),
  );
  return obligations;
}

type ObligationFields = Pick<
  AccountingTaxObligation,
  "type" | "period" | "title" | "dueDate"
> &
  Partial<
    Pick<
      AccountingTaxObligation,
      "amount" | "status" | "filedAt" | "source" | "note"
    >
  >;

function newObligation(
  id: string,
  fields: ObligationFields,
): AccountingTaxObligation {
  return {
    id,
    tax: TAX_OF[fields.type],
    daysLeft: 0,
    amount: null,
    paid: 0,
    outstanding: null,
    lastPaidAt: null,
    status: "open",
    state: "upcoming",
    filedAt: null,
    source: "manual",
    note: null,
    ...fields,
  };
}

/** A deadline on a weekend moves to Monday (the mock knows no public holidays). */
function nextWorkingDay(day: string): string {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return weekday === 6
    ? addDays(day, 2)
    : weekday === 0
      ? addDays(day, 1)
      : day;
}

/**
 * Puts the returns of a year on the calendar, as the API does when a year
 * is asked for: the advance VAT returns by the filing rhythm, the yearly
 * VAT return, the Gewerbesteuer return and the EÜR. Nothing for a period
 * that ended before the first entry of the books. Safe to call again.
 */
function ensureYear(books: Books, year: number, nextId: () => string): void {
  const last = `${year}-12-31`;
  const settings = settingsOn(
    books.db,
    books.today < last ? books.today : last,
  );
  const wanted: ObligationFields[] = [];
  const advance = (period: string, lastMonth: number) => {
    const due = new Date(
      Date.UTC(year, lastMonth + (settings.vatPermanentExtension ? 1 : 0), 10),
    );
    wanted.push({
      type: "vat_advance",
      period,
      title: `Umsatzsteuer-Voranmeldung ${period}`,
      dueDate: nextWorkingDay(due.toISOString().slice(0, 10)),
    });
  };
  if (settings.vatFilingFrequency === "monthly") {
    for (let month = 1; month <= 12; month += 1)
      advance(`${year}-${pad(month)}`, month);
  } else if (settings.vatFilingFrequency === "quarterly") {
    for (let quarter = 1; quarter <= 4; quarter += 1)
      advance(`${year}-Q${quarter}`, quarter * 3);
  }
  const dueMonth = `${year + 1}-${pad(settings.annualReturnsDue.month)}`;
  const dueDate = nextWorkingDay(
    `${dueMonth}-${pad(
      Math.min(
        settings.annualReturnsDue.day,
        Number(endOfMonth(dueMonth).slice(8)),
      ),
    )}`,
  );
  const period = String(year);
  wanted.push(
    {
      type: "vat_annual",
      period,
      title: `Umsatzsteuer-Jahreserklärung ${year}`,
      dueDate,
    },
    {
      type: "trade_tax_annual",
      period,
      title: `Gewerbesteuererklärung ${year}`,
      dueDate,
    },
    {
      type: "euer",
      period,
      title:
        settings.accountingMethod === "euer"
          ? `Einnahmenüberschussrechnung (EÜR) ${year}`
          : `Jahresabschluss ${year}`,
      dueDate,
    },
  );
  const { obligations } = books.state;
  for (const item of wanted) {
    if (taxPeriod(item.period).to < books.firstDay) continue;
    const there = obligations.some(
      (entry) =>
        entry.source === "system" &&
        entry.type === item.type &&
        entry.period === item.period,
    );
    if (!there)
      obligations.push(newObligation(nextId(), { ...item, source: "system" }));
  }
  refreshObligations(obligations, books.movements, books.today);
}

/** The obligations whose period lies in a year, earliest deadline first. */
function calendarOf(
  books: Books,
  year: number,
  type?: AccountingObligationType,
): AccountingTaxObligation[] {
  return books.state.obligations
    .filter(
      (item) =>
        item.period.startsWith(String(year)) && (!type || item.type === type),
    )
    .sort((a, b) =>
      a.dueDate === b.dueDate
        ? a.id < b.id
          ? -1
          : 1
        : a.dueDate < b.dueDate
          ? -1
          : 1,
    );
}

function obligationOf(books: Books, id: string | undefined) {
  const found = books.state.obligations.find((item) => item.id === id);
  if (!found) {
    throw fail(
      404,
      "ACCOUNTING_OBLIGATION_NOT_FOUND",
      "Tax obligation not found.",
    );
  }
  return found;
}

/** What the history compares of an obligation. */
const flat = (
  obligation: AccountingTaxObligation,
): Record<string, unknown> => ({
  title: obligation.title,
  dueDate: obligation.dueDate,
  amount: obligation.amount,
  status: obligation.status,
  note: obligation.note,
});

// --- The months and their checklist ----------------------------------------------------

const CHECKLIST: {
  key: AccountingChecklistKey;
  mode: AccountingChecklistMode;
  label: string;
}[] = [
  {
    key: "sales_synced",
    mode: "automatic",
    label: "All sales invoices are synchronized",
  },
  {
    key: "purchase_invoices_uploaded",
    mode: "manual",
    label: "All purchase invoices are uploaded",
  },
  {
    key: "documents_reviewed",
    mode: "automatic",
    label: "Extracted invoice information is reviewed",
  },
  {
    key: "expenses_recorded",
    mode: "manual",
    label: "All business expenses are recorded",
  },
  {
    key: "marketing_recorded",
    mode: "manual",
    label: "All marketing expenses are recorded",
  },
  {
    key: "delivery_supplier_recorded",
    mode: "manual",
    label: "All delivery and supplier costs are recorded",
  },
  {
    key: "custom_categories_reviewed",
    mode: "manual",
    label: "Custom expense categories are reviewed",
  },
  {
    key: "bank_reconciled",
    mode: "automatic",
    label: "Bank transactions are reconciled",
  },
  {
    key: "stripe_reconciled",
    mode: "automatic",
    label: "Stripe payouts are reconciled",
  },
  {
    key: "paypal_reconciled",
    mode: "automatic",
    label: "PayPal payouts are reconciled",
  },
  {
    key: "refunds_verified",
    mode: "automatic",
    label: "Refunds and credit notes are verified",
  },
  {
    key: "vat_verified",
    mode: "manual",
    label: "VAT calculations are verified",
  },
  {
    key: "missing_invoices",
    mode: "automatic",
    label: "Missing invoices are resolved",
  },
  {
    key: "missing_documents",
    mode: "automatic",
    label: "Missing supporting documents are resolved",
  },
  {
    key: "unmatched_transactions",
    mode: "automatic",
    label: "Unmatched transactions are resolved",
  },
  {
    key: "adviser_review",
    mode: "manual",
    label: "Steuerberater review is completed",
  },
];

const MANUAL_KEYS = CHECKLIST.filter((point) => point.mode === "manual").map(
  (point) => point.key,
);

/** How many records stand in the way of each automatic point. */
function openCounts(
  books: Books,
  days: Days,
): Partial<Record<AccountingChecklistKey, number>> {
  const unreviewed = books.documents.filter(
    (document) =>
      document.status !== "approved" &&
      within(days, document.invoiceDate ?? document.uploadedAt),
  ).length;
  const withoutFile = books.documents.filter(
    (document) =>
      document.status === "approved" &&
      document.file === null &&
      document.invoiceDate !== null &&
      within(days, document.invoiceDate),
  ).length;
  const open = books.movements.filter(
    (movement) => !movement.reconciled && within(days, movement.date),
  );
  const on = (types: AccountingAccountType[]) =>
    open.filter((movement) => {
      const account = books.accounts.find(
        (item) => item.id === movement.account.id,
      );
      return account !== undefined && types.includes(account.type);
    }).length;
  return {
    documents_reviewed: unreviewed,
    bank_reconciled: on(["bank", "cash", "other"]),
    stripe_reconciled: on(["stripe"]),
    paypal_reconciled: on(["paypal"]),
    refunds_verified: books.db.refunds.filter(
      (refund) =>
        ["pending", "processing", "failed"].includes(refund.status) &&
        within(days, refund.createdAt),
    ).length,
    // Money that went out and pays no document: a bill is missing.
    missing_invoices: open.filter((movement) => movement.amount < 0).length,
    missing_documents: withoutFile,
    unmatched_transactions: open.length,
  };
}

function detailOf(books: Books, month: string): AccountingPeriodDetail {
  const days = taxPeriod(month);
  const stored = books.state.periods.find((item) => item.month === month);
  const counts = openCounts(books, days);
  const items: AccountingPeriodItem[] = CHECKLIST.map((point) => {
    const confirmation = stored?.confirmations.find(
      (item) => item.key === point.key,
    );
    const open = counts[point.key] ?? 0;
    return {
      key: point.key,
      label: point.label,
      mode: point.mode,
      // A person may accept an automatic point as it is.
      done:
        point.mode === "automatic"
          ? open === 0 || confirmation !== undefined
          : confirmation !== undefined,
      open: point.mode === "automatic" ? open : null,
      confirmedBy: confirmation?.by ?? null,
      confirmedAt: confirmation?.at ?? null,
      note: confirmation?.note ?? null,
    };
  });
  const completed = items.filter((item) => item.done).length;
  return {
    month,
    from: days.from,
    to: days.to,
    status: stored?.status ?? "open",
    ended: month < monthOf(books.today),
    closedAt: stored?.closedAt ?? null,
    closedBy: stored?.closedBy ?? null,
    completion: Math.round((completed / items.length) * 100),
    completed,
    outstanding: items.length - completed,
    items,
    missing: {
      unreviewedDocuments: counts.documents_reviewed ?? 0,
      recordsWithoutDocument: counts.missing_documents ?? 0,
    },
    events: stored?.events ?? [],
    snapshot: stored?.snapshot ?? null,
  };
}

/** The record of a month, made when the month was never touched. */
function periodRecord(state: ClosingState, month: string): PeriodRecord {
  const found = state.periods.find((item) => item.month === month);
  if (found) return found;
  const made: PeriodRecord = {
    month,
    status: "open",
    closedAt: null,
    closedBy: null,
    confirmations: [],
    events: [],
    snapshot: null,
  };
  state.periods.push(made);
  return made;
}

/** The record of a month that takes a change: `409` once the month is closed. */
function openRecord(state: ClosingState, month: string): PeriodRecord {
  const stored = periodRecord(state, month);
  if (stored.status === "closed") {
    throw fail(
      409,
      "ACCOUNTING_PERIOD_CLOSED",
      `${month} is closed. Its records are fixed until the owner reopens the month.`,
      { months: [month] },
    );
  }
  return stored;
}

/** Keeps the figures of the month as they stand and locks it; answers the points left open. */
function closeMonth(
  books: Books,
  stored: PeriodRecord,
  by: string,
  at: string,
  note: string | null,
): AccountingChecklistKey[] {
  const days = taxPeriod(stored.month);
  const openPoints = detailOf(books, stored.month)
    .items.filter((item) => !item.done)
    .map((item) => item.key);
  stored.status = "closed";
  stored.closedAt = at;
  stored.closedBy = by;
  stored.snapshot = {
    takenAt: at,
    openPoints,
    profitAndLoss: managementOf(books, days),
    taxProfit: taxProfitOf(books, days),
    vat: vatOf(books, days),
    cashFlow: cashFlowOf(books, days),
  };
  stored.events.push({ at, by, action: "closed", note });
  const closed = books.db.accounting.closedMonths;
  if (!closed.includes(stored.month)) closed.push(stored.month);
  return openPoints;
}

function reopenMonth(
  db: Db,
  stored: PeriodRecord,
  by: string,
  at: string,
  note: string,
): void {
  stored.status = "open";
  stored.events.push({ at, by, action: "reopened", note });
  const closed = db.accounting.closedMonths;
  const index = closed.indexOf(stored.month);
  if (index >= 0) closed.splice(index, 1);
}

function monthParam(ctx: Ctx): string {
  const month = ctx.params.month ?? "";
  if (!MONTH_PATTERN.test(month)) {
    throw fail(400, "ACCOUNTING_RANGE_INVALID", "A month reads 2026-11.");
  }
  return month;
}

// --- Demo data ------------------------------------------------------------------------

/**
 * The calendar of last year and this one with every state, the months
 * older than 60 days closed (one of them opened again and closed a second
 * time), and the months after them open: the oldest of those ready to be
 * closed, the last one with points still open.
 */
export function seedClosing(db: Db, now: number): ClosingState {
  const state: ClosingState = { obligations: [], periods: [], adjustments: {} };
  const books = booksOf(db, now, state);
  const { today } = books;
  const year = Number(today.slice(0, 4));
  const nextId = idsFrom(now - 400 * DAY);
  const ownerId =
    db.admins.find((admin) => roleKeyOf(db, admin) === OWNER_ROLE_KEY)?.id ??
    db.admins[0]?.id ??
    newId(now);
  const adviserId =
    db.admins.find((admin) => roleKeyOf(db, admin) === ADVISER_ROLE_KEY)?.id ??
    ownerId;

  // The returns of the system: what is long past is handed in and done; a
  // return whose period is over states what the books say is to pay.
  ensureYear(books, year - 1, nextId);
  ensureYear(books, year, nextId);
  for (const obligation of state.obligations) {
    const period = taxPeriod(obligation.period);
    if (obligation.dueDate < addDays(today, -20)) {
      obligation.status = "done";
      obligation.filedAt = momentOf(addDays(obligation.dueDate, -3), 10);
    } else if (obligation.type === "vat_advance" && period.to < today) {
      obligation.amount = vatOf(books, period).payable;
    }
  }

  // The tax payments money.ts seeded pay an obligation each: a Gewerbesteuer
  // prepayment when the purpose says so, else the advance VAT return due
  // around that day.
  const unpaid = books.movements
    .filter(
      (movement) =>
        movement.type === "tax" && movement.allocations.length === 0,
    )
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const linked = new Set<string>();
  for (const movement of unpaid) {
    let target: AccountingTaxObligation | undefined;
    const purpose = `${movement.counterparty ?? ""} ${movement.reference ?? ""}`;
    if (/gewerbe/i.test(purpose)) {
      const quarter = Math.ceil(Number(movement.date.slice(5, 7)) / 3);
      target = newObligation(nextId(), {
        type: "trade_tax_prepayment",
        period: `${movement.date.slice(0, 4)}-Q${quarter}`,
        title: `Gewerbesteuer-Vorauszahlung Q${quarter} ${movement.date.slice(0, 4)}`,
        dueDate: movement.date,
        status: "done",
        filedAt: momentOf(movement.date, 9),
        note: "Laut Vorauszahlungsbescheid der Stadt.",
      });
      state.obligations.push(target);
    } else {
      // The purpose of a VAT payment names its period: "… 2026-10".
      const named = /\d{4}-(\d{2}|Q[1-4])/.exec(purpose)?.[0];
      const advances = state.obligations.filter(
        (item) => item.type === "vat_advance" && !linked.has(item.id),
      );
      target =
        advances.find((item) => item.period === named) ??
        advances
          .filter(
            (item) =>
              item.status === "done" &&
              item.dueDate <= addDays(movement.date, 7),
          )
          .sort((a, b) => (a.dueDate < b.dueDate ? 1 : -1))[0];
    }
    if (!target) continue;
    linked.add(target.id);
    if (target.status === "open") {
      target.status = "filed";
      target.filedAt = momentOf(movement.date, 9);
    }
    target.amount = -movement.amount;
    const allocation: AccountingAllocationDetail = {
      id: nextId(),
      kind: "obligation",
      documentId: null,
      obligationId: target.id,
      amount: -movement.amount,
      document: null,
      obligation: {
        id: target.id,
        title: target.title,
        period: target.period,
        dueDate: target.dueDate,
        amount: target.amount,
      },
    };
    movement.allocations.push(allocation);
    movement.unassigned = 0;
    movement.reconciled = true;
  }

  // Entered by hand, one for each state whatever the day is.
  const quarter = currentTaxPeriod(now, "quarter");
  const quarterName = `${quarter.key.slice(5)} ${quarter.year}`;
  state.obligations.push(
    newObligation(nextId(), {
      type: "trade_tax_prepayment",
      period: quarter.key,
      title: `Gewerbesteuer-Vorauszahlung ${quarterName} (angepasst)`,
      dueDate: addDays(today, 6),
      amount: 21_000,
      note: "Laut geändertem Vorauszahlungsbescheid der Stadt.",
    }),
    newObligation(nextId(), {
      type: "income_tax_prepayment",
      period: quarter.key,
      title: `Einkommensteuer-Vorauszahlung ${quarterName}`,
      dueDate: addDays(today, -9),
      amount: 45_000,
    }),
    newObligation(nextId(), {
      type: "other",
      period: String(year),
      title: `Antrag auf Herabsetzung der Gewerbesteuer-Vorauszahlungen ${year}`,
      dueDate: addDays(today, 30),
      status: "filed",
      filedAt: iso(now - 12 * DAY),
      note: "Eingereicht; die Antwort der Stadt steht aus.",
    }),
    newObligation(nextId(), {
      type: "other",
      period: String(year),
      title: `IHK-Beitrag ${year}`,
      dueDate: addDays(today, 75),
      amount: 18_000,
    }),
    newObligation(nextId(), {
      type: "income_tax_annual",
      period: String(year - 1),
      title: `Einkommensteuererklärung ${year - 1}`,
      dueDate: addDays(today, 40),
      status: "filed",
      filedAt: iso(now - 20 * DAY),
      note: "Über die Steuerberaterin eingereicht; der Bescheid steht aus.",
    }),
  );
  refreshObligations(state.obligations, books.movements, today);

  state.adjustments[String(year)] = [
    {
      label: "Hinzurechnung Miete und Leasing (§ 8 Nr. 1 GewStG)",
      amount: 42_000,
    },
  ];
  state.adjustments[String(year - 1)] = [
    {
      label: "Hinzurechnung Miete und Leasing (§ 8 Nr. 1 GewStG)",
      amount: 36_000,
    },
    { label: "Kürzung laut Steuerberaterin", amount: -12_000 },
  ];

  // The twelve months before the running one.
  const cutoff = addDays(today, -60);
  let month = monthOf(today);
  for (let back = 1; back <= 12; back += 1) {
    month = monthOf(addDays(`${month}-01`, -1));
    const end = endOfMonth(month);
    const stored = periodRecord(state, month);
    // Never later than now, also for a month that ended a few days ago.
    const at = (days: number, hour: number) =>
      iso(
        Math.min(berlinMoment(addDays(end, days), hour), now - back * 60_000),
      );
    const confirm = (
      key: AccountingChecklistKey,
      days: number,
      note: string | null = null,
    ) =>
      stored.confirmations.push({
        key,
        by: key === "adviser_review" ? adviserId : ownerId,
        at: at(days, 16),
        note,
      });
    if (end >= cutoff) {
      // The last month waits for the tax adviser and for what the books still show.
      for (const key of MANUAL_KEYS) {
        if (back > 1 || key !== "adviser_review") confirm(key, 6);
      }
      if (back > 1) {
        for (const item of detailOf(books, month).items) {
          if (!item.done)
            confirm(item.key, 8, "Geprüft: kein weiterer Beleg nötig.");
        }
      }
      continue;
    }
    for (const key of MANUAL_KEYS) confirm(key, 8);
    if (back % 5 === 0) {
      closeMonth(books, stored, ownerId, at(10, 10), null);
      reopenMonth(
        db,
        stored,
        ownerId,
        at(17, 9),
        "Eine Lieferantenrechnung kam verspätet und gehört in diesen Monat.",
      );
      closeMonth(
        books,
        stored,
        ownerId,
        at(18, 15),
        "Nach der Korrektur erneut abgeschlossen.",
      );
    } else {
      closeMonth(books, stored, ownerId, at(12, 10), null);
    }
  }
  return state;
}

// --- Request bodies -------------------------------------------------------------------

const zDay = z.string().regex(DAY_PATTERN, "must be a day, YYYY-MM-DD");
const zAmount = z.number().int().min(-MAX_CENTS).max(MAX_CENTS);

const obligationBody = z.strictObject({
  type: z.enum(ACCOUNTING_OBLIGATION_TYPES),
  period: z.string(),
  title: z.string().min(2).max(160),
  dueDate: zDay,
  amount: zAmount.optional(),
  note: z.string().max(1000).optional(),
});

const obligationPatch = z.strictObject({
  title: z.string().min(2).max(160).optional(),
  dueDate: zDay.optional(),
  amount: zAmount.nullable().optional(),
  status: z.enum(ACCOUNTING_OBLIGATION_STATUSES).optional(),
  note: z.string().max(1000).optional(),
});

const adjustmentsBody = z.strictObject({
  adjustments: z
    .array(
      z.strictObject({ label: z.string().min(2).max(160), amount: zAmount }),
    )
    .max(30),
  note: z.string().max(500).optional(),
});

const confirmBody = z.strictObject({
  key: z.enum(ACCOUNTING_CHECKLIST_KEYS),
  done: z.boolean(),
  note: z.string().max(500).optional(),
});

const closeBody = z.strictObject({
  acceptOpenPoints: z.boolean().optional(),
  note: z.string().max(1000).optional(),
});

const reopenBody = z.strictObject({ note: z.string().min(3).max(1000) });

// --- Routes: Gewerbesteuer, the tax calendar, the months ----------------------------------

const BASE = "/v1/admin/accounting";

function registerTaxRoutes(router: Router): void {
  router.get(`${BASE}/trade-tax`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, ["year"]);
    const body: AccountingTradeTax = tradeTaxOf(
      booksOf(ctx.db, ctx.now),
      yearParam(ctx.query, ctx.now),
    );
    return json(body);
  });

  router.get(`${BASE}/trade-tax/history`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, []);
    const books = booksOf(ctx.db, ctx.now);
    const thisYear = Number(books.today.slice(0, 4));
    // No year before the books began.
    const firstYear = Number(books.firstDay.slice(0, 4));
    const body: AccountingTradeTaxHistory = { items: [] };
    for (
      let year = thisYear;
      year > thisYear - 5 && year >= firstYear;
      year -= 1
    ) {
      const result = tradeTaxOf(books, year);
      body.items.push({
        year,
        preliminary: result.preliminary,
        profit: result.profit,
        adjustments: result.adjustments,
        tradeIncome: result.tradeIncome,
        taxableAmount: result.taxableAmount,
        tax: result.tax,
        paid: result.paid,
        profitAfterTax: result.profitAfterTax,
        multiplier: result.multiplier,
      });
    }
    return json(body);
  });

  router.put(`${BASE}/trade-tax/:year/adjustments`, {}, async (ctx) => {
    guard(ctx, "accounting.tax");
    const year = Number(ctx.params.year);
    if (!/^\d{1,6}$/.test(ctx.params.year ?? "")) {
      throw validationFailed([
        { field: "year", problems: ["year must be a whole number"] },
      ]);
    }
    const input = await ctx.body(adjustmentsBody);
    const { adjustments } = ctx.db.accounting.closing;
    const before = adjustments[String(year)] ?? [];
    adjustments[String(year)] = input.adjustments;
    record(ctx, {
      action: "trade_tax.adjustments",
      entityType: "trade_tax",
      entityId: String(year),
      label: `Gewerbesteuer ${year}`,
      before: { adjustments: before },
      after: { adjustments: input.adjustments },
      permission: "accounting.tax",
      note: input.note,
    });
    const body: AccountingTradeTax = tradeTaxOf(booksOf(ctx.db, ctx.now), year);
    return json(body);
  });

  router.get(`${BASE}/tax-calendar`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, ["year", "type"]);
    const year = yearParam(ctx.query, ctx.now);
    const type = enumParam(ctx.query, "type", ACCOUNTING_OBLIGATION_TYPES);
    const books = booksOf(ctx.db, ctx.now);
    ensureYear(books, year, () => newId(ctx.now));
    const body: AccountingTaxCalendar = {
      year,
      items: calendarOf(books, year, type),
    };
    return json(body);
  });

  router.get(`${BASE}/tax-calendar/:id`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const body: AccountingTaxObligation = obligationOf(
      booksOf(ctx.db, ctx.now),
      ctx.params.id,
    );
    return json(body);
  });

  router.post(`${BASE}/tax-calendar`, {}, async (ctx) => {
    guard(ctx, "accounting.tax");
    const input = await ctx.body(obligationBody);
    taxPeriod(input.period);
    const books = booksOf(ctx.db, ctx.now);
    const body: AccountingTaxObligation = newObligation(newId(ctx.now), {
      type: input.type,
      period: input.period,
      title: input.title,
      dueDate: input.dueDate,
      amount: input.amount ?? null,
      note: input.note ?? null,
    });
    books.state.obligations.push(body);
    refreshObligations([body], books.movements, books.today);
    record(ctx, {
      action: "obligation.create",
      entityType: "obligation",
      entityId: body.id,
      label: body.title,
      after: { dueDate: body.dueDate, amount: body.amount },
      permission: "accounting.tax",
    });
    return json(body, 201);
  });

  router.patch(`${BASE}/tax-calendar/:id`, {}, async (ctx) => {
    guard(ctx, "accounting.tax");
    const changes = await ctx.body(obligationPatch);
    const books = booksOf(ctx.db, ctx.now);
    const body: AccountingTaxObligation = obligationOf(books, ctx.params.id);
    const before = flat(body);
    // The title of a return the system put there is the system's.
    if (changes.title !== undefined && body.source === "manual")
      body.title = changes.title;
    if (changes.dueDate !== undefined) body.dueDate = changes.dueDate;
    if (changes.amount !== undefined) body.amount = changes.amount;
    if (changes.note !== undefined) body.note = changes.note;
    if (changes.status !== undefined && changes.status !== body.status) {
      body.status = changes.status;
      body.filedAt = changes.status === "open" ? null : iso(ctx.now);
    }
    refreshObligations([body], books.movements, books.today);
    const after = flat(body);
    const changed = Object.keys(after).filter(
      (key) => before[key] !== after[key],
    );
    record(ctx, {
      action: "obligation.update",
      entityType: "obligation",
      entityId: body.id,
      label: body.title,
      before: Object.fromEntries(changed.map((key) => [key, before[key]])),
      after: Object.fromEntries(changed.map((key) => [key, after[key]])),
      permission: "accounting.tax",
    });
    return json(body);
  });

  router.delete(`${BASE}/tax-calendar/:id`, {}, (ctx) => {
    guard(ctx, "accounting.tax");
    const books = booksOf(ctx.db, ctx.now);
    const obligation = obligationOf(books, ctx.params.id);
    const paidOn = books.movements.some((movement) =>
      movement.allocations.some(
        (allocation) => allocation.obligationId === obligation.id,
      ),
    );
    if (obligation.source === "system" || paidOn) {
      throw fail(
        409,
        "ACCOUNTING_PERIOD_STATUS_INVALID",
        obligation.source === "system"
          ? "A return that follows from the settings stays on the calendar. Mark it as done instead."
          : "A payment is recorded on this obligation. Take the payment off first.",
      );
    }
    const { obligations } = books.state;
    obligations.splice(obligations.indexOf(obligation), 1);
    record(ctx, {
      action: "obligation.delete",
      entityType: "obligation",
      entityId: obligation.id,
      label: obligation.title,
      before: flat(obligation),
      permission: "accounting.tax",
    });
    return noContent();
  });
}

function registerPeriodRoutes(router: Router): void {
  router.get(`${BASE}/periods`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, ["year"]);
    const year = yearParam(ctx.query, ctx.now);
    const current = monthOf(ctx.now);
    const body: AccountingPeriodList = {
      year,
      items: Array.from({ length: 12 }, (_, index) => {
        const month = `${year}-${pad(index + 1)}`;
        const stored = ctx.db.accounting.closing.periods.find(
          (item) => item.month === month,
        );
        return {
          month,
          status: stored?.status ?? "open",
          ended: month < current,
          closedAt: stored?.closedAt ?? null,
          closedBy: stored?.closedBy ?? null,
          confirmations: stored?.confirmations.length ?? 0,
        };
      }),
    };
    return json(body);
  });

  router.get(`${BASE}/periods/:month`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const body: AccountingPeriodDetail = detailOf(
      booksOf(ctx.db, ctx.now),
      monthParam(ctx),
    );
    return json(body);
  });

  router.post(`${BASE}/periods/:month/confirmations`, {}, async (ctx) => {
    guard(ctx, "accounting.close");
    const input = await ctx.body(confirmBody);
    const month = monthParam(ctx);
    const stored = openRecord(ctx.db.accounting.closing, month);
    stored.confirmations = stored.confirmations.filter(
      (item) => item.key !== input.key,
    );
    if (input.done) {
      stored.confirmations.push({
        key: input.key,
        by: ctx.admin.id,
        at: iso(ctx.now),
        note: input.note ?? null,
      });
    }
    record(ctx, {
      action: input.done ? "period.confirm" : "period.unconfirm",
      entityType: "period",
      entityId: month,
      label: `${month}: ${input.key}`,
      after: { [input.key]: input.done },
      permission: "accounting.close",
      note: input.note,
    });
    const body: AccountingPeriodDetail = detailOf(
      booksOf(ctx.db, ctx.now),
      month,
    );
    return json(body);
  });

  router.post(`${BASE}/periods/:month/close`, {}, async (ctx) => {
    guard(ctx, "accounting.close");
    const input = await ctx.body(closeBody);
    const month = monthParam(ctx);
    if (month >= monthOf(ctx.now)) {
      throw fail(
        409,
        "ACCOUNTING_PERIOD_NOT_READY",
        `${month} is not over yet. A month is closed after its last day.`,
      );
    }
    const stored = openRecord(ctx.db.accounting.closing, month);
    const books = booksOf(ctx.db, ctx.now);
    const open = detailOf(books, month)
      .items.filter((item) => !item.done)
      .map((item) => item.key);
    if (open.length > 0 && !input.acceptOpenPoints) {
      throw fail(
        409,
        "ACCOUNTING_PERIOD_NOT_READY",
        `${open.length} point(s) of the checklist are open. Resolve them, or close with "acceptOpenPoints".`,
        { open },
      );
    }
    closeMonth(books, stored, ctx.admin.id, iso(ctx.now), input.note ?? null);
    record(ctx, {
      action: "period.close",
      entityType: "period",
      entityId: month,
      label: month,
      before: { status: "open" },
      after: { status: "closed", openPoints: open },
      permission: "accounting.close",
      note: input.note,
    });
    const body: AccountingPeriodDetail = detailOf(books, month);
    return json(body);
  });

  router.post(`${BASE}/periods/:month/reopen`, {}, async (ctx) => {
    guard(ctx, "accounting.reopen");
    const input = await ctx.body(reopenBody);
    const month = monthParam(ctx);
    const stored = ctx.db.accounting.closing.periods.find(
      (item) => item.month === month,
    );
    if (!stored || stored.status !== "closed") {
      throw fail(
        409,
        "ACCOUNTING_PERIOD_STATUS_INVALID",
        `${month} is not closed.`,
      );
    }
    reopenMonth(ctx.db, stored, ctx.admin.id, iso(ctx.now), input.note);
    record(ctx, {
      action: "period.reopen",
      entityType: "period",
      entityId: month,
      label: month,
      before: { status: "closed" },
      after: { status: "open" },
      permission: "accounting.reopen",
      note: input.note,
    });
    const body: AccountingPeriodDetail = detailOf(
      booksOf(ctx.db, ctx.now),
      month,
    );
    return json(body);
  });
}

// --- Reports: what a table is made of -----------------------------------------------------

type Table = Omit<AccountingReportTable, "truncated">;
type Cell = string | number | null;
type Line =
  [label: string, value: Cell, type?: AccountingReportColumnType] | null;

const column =
  (type?: AccountingReportColumnType) =>
  (key: string, label: string): AccountingReportColumn =>
    type ? { key, label, type } : { key, label };
const col = {
  text: column(),
  money: column("money"),
  count: column("number"),
  day: column("date"),
  rate: column("rate"),
  percent: column("percent"),
};

/** A table of two columns: what it is, and how much. */
function summary(title: string, lines: Line[], note?: string): Table {
  return {
    title,
    columns: [col.text("label", "Position"), col.money("value", "Value")],
    rows: lines.flatMap((line) => {
      if (!line) return [];
      const [label, value, type] = line;
      return [type ? { label, value, valueType: type } : { label, value }];
    }),
    ...(note ? { note } : {}),
  };
}

/** Adds the last row in bold: "Total" and the sums of the columns named. */
function withTotals(table: Table, keys: string[]): Table {
  const totals: AccountingReportRow = {
    [table.columns[0]?.key ?? "label"]: "Total",
  };
  for (const key of keys) {
    totals[key] = sumOf(table.rows, (row) => Number(row[key] ?? 0));
  }
  return { ...table, totals };
}

/** Records as rows: a row may carry more than its columns show. */
const rowsOf = (items: readonly object[]): AccountingReportRow[] =>
  items.map((item) => Object.fromEntries(Object.entries(item)));

const indented = (rows: { name: string; amount: number }[]): Line[] =>
  rows.map((row): Line => [`  ${row.name}`, -row.amount]);

const EXPENSE_COLUMNS = [
  col.text("name", "Category"),
  col.text("classification", "Classification"),
  col.money("net", "Net"),
  col.money("vat", "VAT"),
  col.money("deductibleVat", "Deductible VAT"),
  col.money("nonDeductibleVat", "Non-deductible VAT"),
  col.money("gross", "Gross"),
  col.money("amount", "Cost"),
  col.count("count", "Entries"),
];
const SUMMED = [
  "net",
  "vat",
  "deductibleVat",
  "nonDeductibleVat",
  "gross",
  "amount",
  "count",
];

const expenseTable = (title: string, rows: AccountingExpenseCategoryRow[]) =>
  withTotals({ title, columns: EXPENSE_COLUMNS, rows: rowsOf(rows) }, SUMMED);

const ofKinds =
  (...kinds: AccountingClassification[]) =>
  (entry: AccountingEntry) =>
    (kinds as string[]).includes(entry.kind);

const expensesIn = (
  books: Books,
  days: Days,
  ...kinds: AccountingClassification[]
) =>
  entriesIn(books, days, "accrual", "expense").filter(
    (entry) => kinds.length === 0 || ofKinds(...kinds)(entry),
  );

/** The expense entries one by one. */
function entryRegister(title: string, entries: AccountingEntry[]): Table {
  return withTotals(
    {
      title,
      columns: [
        col.day("date", "Date"),
        col.text("document", "Document"),
        col.text("party", "Supplier"),
        col.text("description", "Description"),
        col.text("category", "Category"),
        col.text("subcategory", "Subcategory"),
        col.text("account", "Account"),
        col.money("net", "Net"),
        col.rate("vatRate", "VAT rate"),
        col.money("vat", "VAT"),
        col.money("deductibleVat", "Deductible VAT"),
        col.money("gross", "Gross"),
        col.money("amount", "Cost"),
      ],
      rows: entries.map((entry) => ({
        date: entry.date,
        document: entry.source.number,
        party: entry.party ?? "",
        description: entry.description,
        category: entry.category ?? "",
        subcategory: entry.subcategory ?? "",
        account: entry.accountCode ?? "",
        net: entry.net,
        vatRate: entry.vatRate,
        vat: entry.vat,
        deductibleVat: entry.deductibleVat,
        gross: entry.gross,
        amount: entry.amount,
      })),
    },
    ["net", "vat", "deductibleVat", "gross", "amount"],
  );
}

type Doc = AccountingDocumentDetail;

const dated = (days: Days) => (document: Doc) =>
  document.invoiceDate !== null && within(days, document.invoiceDate);

/** The approved documents one by one, a credit note negative. */
function documentRegister(
  title: string,
  books: Books,
  keep: (document: Doc) => boolean,
): Table {
  const rows = books.documents
    .filter((document) => document.status === "approved" && keep(document))
    .map((document) => {
      const sign = document.kind === "credit_note" ? -1 : 1;
      return {
        reference: document.reference,
        kind: document.kind,
        party: document.party ?? "",
        invoiceNumber: document.invoiceNumber ?? "",
        invoiceDate: document.invoiceDate ?? "",
        deliveryDate: document.data.deliveryDate ?? "",
        dueDate: document.dueDate ?? "",
        category: document.category?.name ?? "",
        net: sign * document.totals.net,
        vat: sign * document.totals.vat,
        gross: sign * document.totals.gross,
        paymentStatus: document.payment.status,
        paid: document.payment.paidAmount,
        outstanding: document.payment.outstanding,
        orders: document.orderNumbers.join(", "),
        file: document.file
          ? `${document.reference}_${document.file.name}`
          : "no document",
      };
    });
  return withTotals(
    {
      title,
      columns: [
        col.text("reference", "Reference"),
        col.text("kind", "Kind"),
        col.text("party", "Supplier / customer"),
        col.text("invoiceNumber", "Invoice number"),
        col.day("invoiceDate", "Invoice date"),
        col.day("deliveryDate", "Delivery date"),
        col.day("dueDate", "Due"),
        col.text("category", "Category"),
        col.money("net", "Net"),
        col.money("vat", "VAT"),
        col.money("gross", "Gross"),
        col.text("paymentStatus", "Payment"),
        col.money("paid", "Paid"),
        col.money("outstanding", "Outstanding"),
        col.text("orders", "Orders"),
        col.text("file", "Original document"),
      ],
      rows,
    },
    ["net", "vat", "gross", "paid", "outstanding"],
  );
}

const accountOf = (books: Books, movement: Movement) =>
  books.accounts.find((account) => account.id === movement.account.id);

/** The movements of a span on the accounts of some types, newest first. */
function movementsOn(
  books: Books,
  days: Days,
  types: AccountingAccountType[],
): Movement[] {
  return books.movements.filter((movement) => {
    const account = accountOf(books, movement);
    return (
      within(days, movement.date) &&
      account !== undefined &&
      types.includes(account.type)
    );
  });
}

const MOVEMENT_COLUMNS = [
  col.day("date", "Date"),
  col.text("account", "Account"),
  col.text("counterparty", "Counterparty"),
  col.text("reference", "Reference"),
  col.money("amount", "Amount"),
];

const movementRow = (books: Books, movement: Movement) => ({
  date: movement.date,
  account: accountOf(books, movement)?.name ?? "",
  type: movement.type,
  counterparty: movement.counterparty ?? "",
  reference: movement.reference ?? "",
  amount: movement.amount,
  // The documents and tax obligations it settles, by how people name them.
  pays: movement.allocations
    .map(
      (allocation) =>
        books.documents.find((item) => item.id === allocation.documentId)
          ?.reference ??
        books.state.obligations.find(
          (item) => item.id === allocation.obligationId,
        )?.title ??
        "",
    )
    .filter(Boolean)
    .join(", "),
  unassigned: movement.unassigned,
});

function movementRegister(books: Books, movements: Movement[]): Table {
  return withTotals(
    {
      title: "Movements",
      columns: [
        col.day("date", "Date"),
        col.text("account", "Account"),
        col.text("type", "Type"),
        col.text("counterparty", "Counterparty"),
        col.text("reference", "Reference"),
        col.money("amount", "Amount"),
        col.text("pays", "Pays"),
        col.money("unassigned", "Not assigned"),
      ],
      rows: movements.map((movement) => movementRow(books, movement)),
    },
    ["amount", "unassigned"],
  );
}

/** Approved and not paid in full, earliest due first. */
function openDocuments(books: Books, direction: Doc["direction"]): Doc[] {
  return books.documents
    .filter(
      (document) =>
        document.status === "approved" &&
        document.direction === direction &&
        (document.payment.status === "unpaid" ||
          document.payment.status === "partial"),
    )
    .sort((a, b) => ((a.dueDate ?? "9999") < (b.dueDate ?? "9999") ? -1 : 1));
}

function openItems(books: Books, direction: Doc["direction"]): Table {
  return withTotals(
    {
      title: direction === "incoming" ? "Open bills" : "Open customer invoices",
      columns: [
        col.text("reference", "Reference"),
        col.text("party", direction === "incoming" ? "Supplier" : "Customer"),
        col.text("invoiceNumber", "Invoice number"),
        col.day("invoiceDate", "Invoice date"),
        col.day("dueDate", "Due"),
        col.text("category", "Category"),
        col.money("gross", "Gross"),
        col.money("paid", "Paid"),
        col.money("outstanding", "Outstanding"),
        col.text("overdue", "Overdue"),
      ],
      rows: openDocuments(books, direction).map((document) => ({
        reference: document.reference,
        party: document.party ?? "",
        invoiceNumber: document.invoiceNumber ?? "",
        invoiceDate: document.invoiceDate ?? "",
        dueDate: document.dueDate ?? "",
        category: document.category?.name ?? "",
        gross: document.signedGross,
        paid: document.payment.paidAmount,
        outstanding: document.payment.outstanding,
        overdue:
          document.dueDate !== null && document.dueDate < books.today
            ? "yes"
            : "",
      })),
      note: `As of ${books.today}.`,
    },
    ["gross", "paid", "outstanding"],
  );
}

/** The months a span touches. */
function monthsIn(days: Days): string[] {
  const months: string[] = [];
  let month = days.from.slice(0, 7);
  while (month <= days.to.slice(0, 7)) {
    months.push(month);
    month = monthOf(addDays(endOfMonth(month), 1));
  }
  return months;
}

/** A report says `preliminary` until every month of its span is closed. */
const preliminaryOf = (db: Db, days: Days) =>
  !monthsIn(days).every((month) => db.accounting.closedMonths.includes(month));

// --- Reports: the 29 there are ---------------------------------------------------------

const FOLDERS = {
  summary: "01_Financial_Summary",
  sales: "02_Sales_Invoices",
  purchases: "03_Purchase_Invoices",
  expenses: "04_Business_Expenses",
  costs: "05_Delivery_and_Supplier_Costs",
  marketing: "06_Marketing",
  vat: "07_VAT_Reports",
  tradeTax: "08_Gewerbesteuer",
  profit: "09_Profit_and_Loss",
  payments: "10_Bank_and_Payments",
  refunds: "11_Refunds_and_Credit_Notes",
  inventory: "12_Inventory",
  taxes: "13_Business_Tax_Payments",
  datev: "14_DATEV_Export",
  open: "15_Open_Items",
} as const;

interface ReportDefinition extends AccountingReportInfo {
  build: (books: Books, days: Days) => Table[];
}

const REPORTS: ReportDefinition[] = [
  {
    id: "financial_summary",
    title: "Business financial summary",
    folder: FOLDERS.summary,
    description:
      "Sales, cost of goods, gross profit, every expense category, operating profit, VAT, Gewerbesteuer, marketing, funds and open items on one page.",
    build: (books, days) => {
      const pl = managementOf(books, days);
      const vat = vatOf(books, days);
      const tradeTax = tradeTaxOf(books, Number(days.to.slice(0, 4)));
      const funds = (...types: AccountingAccountType[]) =>
        sumOf(
          books.accounts.filter((account) => types.includes(account.type)),
          (account) => balanceOn(books, account, books.today),
        );
      const owed = (documents: Doc[]) =>
        sumOf(documents, (document) => document.payment.outstanding);
      const goods = (document: Doc) =>
        document.category?.classification === "product_purchase";
      const bills = openDocuments(books, "incoming");
      const inStatus = (...statuses: Doc["status"][]) =>
        books.documents.filter((document) => statuses.includes(document.status))
          .length;
      const open = monthsIn(days).filter(
        (month) => !books.db.accounting.closedMonths.includes(month),
      );
      return [
        summary("Profit and loss", [
          ["Total sales (gross)", pl.revenue.total.gross],
          ["Net revenue", pl.netRevenue],
          ["Cost of goods sold", -pl.costOfGoods.amount],
          ["Gross profit", pl.grossProfit],
          ...indented(pl.operatingExpenses.categories),
          ["Total operating expenses", -pl.operatingExpenses.total],
          ["Operating profit or loss", pl.operatingProfit],
          ["Profit margin", pl.margin, "percent"],
        ]),
        summary("VAT", [
          ["Umsatzsteuer", vat.output.total],
          ["Deductible Vorsteuer", -vat.input.total],
          ["Umsatzsteuer-Zahllast", vat.payable],
        ]),
        summary(
          `Gewerbesteuer ${tradeTax.year}`,
          [
            ["Annual allowance (Freibetrag)", tradeTax.allowance],
            ["Used allowance", tradeTax.usedAllowance],
            ["Remaining allowance", tradeTax.remainingAllowance],
            ["Estimated Gewerbesteuer", tradeTax.tax],
            ["Estimated profit after Gewerbesteuer", tradeTax.profitAfterTax],
          ],
          tradeTax.preliminary
            ? "Of the year so far. An estimate."
            : "An estimate.",
        ),
        summary("Marketing", [
          [
            "Marketing expenditure",
            sumOf(
              expensesIn(books, days, "marketing_expense"),
              (entry) => entry.amount,
            ),
          ],
        ]),
        summary(
          "Financial position",
          [
            ["Available business funds", funds("bank", "cash", "other")],
            ["Pending payment provider payouts", funds("stripe", "paypal")],
            ["Outstanding supplier payments", owed(bills.filter(goods))],
            [
              "Outstanding expense payments",
              owed(bills.filter((document) => !goods(document))),
            ],
            [
              "Outstanding customer payments",
              owed(openDocuments(books, "outgoing")),
            ],
          ],
          `As of ${books.today}.`,
        ),
        summary("Accounting review", [
          [
            "Documents waiting for review",
            inStatus("pending_review", "uploaded", "processing"),
            "number",
          ],
          [
            "Documents needing correction",
            inStatus("needs_correction"),
            "number",
          ],
          [
            "Records without a document",
            books.documents.filter(
              (document) =>
                document.direction === "incoming" && document.file === null,
            ).length,
            "number",
          ],
          ["Months of the period not closed", open.length, "number"],
          [
            "Status",
            open.length === 0 ? "Final: every month is closed" : "Preliminary",
            "text",
          ],
        ]),
      ];
    },
  },
  {
    id: "sales_invoices",
    title: "Sales invoice register",
    folder: FOLDERS.sales,
    description:
      "Every invoice and credit note of the shop, and the sales outside it, with net, VAT per rate and gross.",
    build: (books, days) => {
      const { standard, reduced } = settingsOn(books.db, days.to).vatRates;
      const rows = books.db.invoices
        .filter((invoice) => within(days, invoice.issuedAt))
        .sort((a, b) => (a.issuedAt < b.issuedAt ? -1 : 1))
        .map((invoice) => {
          const sign = invoice.type === "credit_note" ? -1 : 1;
          const atRate = (vatRate: number) =>
            invoice.totals.vat.find((group) => group.vatRate === vatRate);
          return {
            number: invoice.number,
            type: invoice.type,
            date: invoice.issuedAt,
            order: invoice.orderNumber,
            corrects: invoice.invoiceNumber ?? "",
            customer: invoice.customer.company ?? invoice.customer.name,
            netReduced: sign * (atRate(reduced)?.net ?? 0),
            vatReduced: sign * (atRate(reduced)?.vat ?? 0),
            netStandard: sign * (atRate(standard)?.net ?? 0),
            vatStandard: sign * (atRate(standard)?.vat ?? 0),
            delivery: sign * invoice.totals.deliveryFee,
            net: sign * invoice.totals.netTotal,
            vat: sign * invoice.totals.vatTotal,
            gross: sign * invoice.totals.total,
          };
        });
      return [
        withTotals(
          {
            title: "Webshop",
            columns: [
              col.text("number", "Number"),
              col.text("type", "Type"),
              col.day("date", "Date"),
              col.text("order", "Order"),
              col.text("corrects", "Corrects"),
              col.text("customer", "Customer"),
              col.money("netReduced", `Net ${reduced / 100} %`),
              col.money("vatReduced", `VAT ${reduced / 100} %`),
              col.money("netStandard", `Net ${standard / 100} %`),
              col.money("vatStandard", `VAT ${standard / 100} %`),
              col.money("delivery", "Delivery (gross)"),
              col.money("net", "Net"),
              col.money("vat", "VAT"),
              col.money("gross", "Gross"),
            ],
            rows,
          },
          [
            "netReduced",
            "vatReduced",
            "netStandard",
            "vatStandard",
            "delivery",
            "net",
            "vat",
            "gross",
          ],
        ),
        documentRegister(
          "Sales outside the shop",
          books,
          (document) =>
            document.direction === "outgoing" && dated(days)(document),
        ),
      ];
    },
  },
  {
    id: "purchase_invoices",
    title: "Purchase invoice register",
    folder: FOLDERS.purchases,
    description:
      "The approved supplier invoices for goods, with payment status and the original document.",
    build: (books, days) => [
      documentRegister(
        "Purchase invoices",
        books,
        (document) =>
          document.direction === "incoming" &&
          document.category?.classification === "product_purchase" &&
          dated(days)(document),
      ),
      withTotals(
        {
          title: "By supplier",
          columns: [
            col.text("name", "Supplier"),
            col.money("net", "Net"),
            col.money("vat", "VAT"),
            col.money("gross", "Gross"),
            col.count("count", "Entries"),
          ],
          rows: groupBy(
            expensesIn(books, days, "product_purchase"),
            (entry) => entry.party ?? "",
          )
            .map(([name, group]) => ({
              name: name || "Without supplier",
              ...expenseSums(group),
            }))
            .sort((a, b) => b.amount - a.amount),
        },
        ["net", "vat", "gross", "count"],
      ),
    ],
  },
  {
    id: "expenses",
    title: "Business expenses report",
    folder: FOLDERS.expenses,
    description:
      "Every expense entry of the period with category, supplier, VAT and document.",
    build: (books, days) => [
      entryRegister("Business expenses", expensesIn(books, days)),
    ],
  },
  {
    id: "expense_categories",
    title: "Expense category report",
    folder: FOLDERS.expenses,
    description:
      "Spending per category, including the categories the owner created.",
    build: (books, days) => [
      expenseTable("By category", expenseRows(expensesIn(books, days))),
    ],
  },
  {
    id: "expense_subcategories",
    title: "Expense subcategory report",
    folder: FOLDERS.expenses,
    description: "Spending per subcategory.",
    build: (books, days) => [
      withTotals(
        {
          title: "By subcategory",
          columns: [
            col.text("category", "Category"),
            col.text("name", "Subcategory"),
            ...EXPENSE_COLUMNS.slice(2),
          ],
          rows: expenseRows(expensesIn(books, days)).flatMap((category) =>
            category.subcategories.map((sub) => ({
              category: category.name,
              ...sub,
            })),
          ),
        },
        SUMMED,
      ),
    ],
  },
  {
    id: "delivery_supplier_costs",
    title: "Delivery and supplier costs report",
    folder: FOLDERS.costs,
    description:
      "Delivery revenue against carrier costs, supplier purchases and service charges.",
    build: (books, days) => {
      const income = entriesIn(books, days, "accrual", "income");
      const revenue = amountsOf(
        income.filter((entry) => entry.kind === "delivery_revenue"),
      );
      const delivery = expensesIn(books, days, "delivery_expense");
      const carriers = expenseSums(delivery);
      const supplier = expensesIn(
        books,
        days,
        "product_purchase",
        "cost_of_goods_sold",
        "supplier_service_expense",
      );
      const spent = (kind: AccountingClassification) =>
        sumOf(supplier.filter(ofKinds(kind)), (entry) => entry.amount);
      return [
        summary("Delivery", [
          ["Customer delivery revenue (net)", revenue.net],
          ["Umsatzsteuer on delivery charges", revenue.vat],
          ["Carrier costs (net)", -carriers.net],
          ["Deductible Vorsteuer of carriers", carriers.deductibleVat],
          ["Delivery profit or loss", revenue.net - carriers.amount],
          ["VAT balance", revenue.vat - carriers.deductibleVat],
          [
            "Orders with free delivery",
            books.db.invoices.filter(
              (invoice) =>
                invoice.type === "invoice" &&
                invoice.totals.deliveryFee === 0 &&
                within(days, invoice.issuedAt),
            ).length,
            "number",
          ],
        ]),
        expenseTable("Delivery costs by category", expenseRows(delivery)),
        summary("Supplier costs", [
          ["Goods on supplier invoices", spent("product_purchase")],
          [
            "Goods of fulfilled orders (buying price)",
            spent("cost_of_goods_sold"),
          ],
          ["Supplier service charges", spent("supplier_service_expense")],
          [
            "Outstanding supplier payments",
            sumOf(
              openDocuments(books, "incoming").filter(
                (document) =>
                  document.category?.classification === "product_purchase" ||
                  document.category?.classification ===
                    "supplier_service_expense",
              ),
              (document) => document.payment.outstanding,
            ),
          ],
        ]),
        expenseTable("Supplier costs by category", expenseRows(supplier)),
        entryRegister("Entries", [
          ...delivery,
          ...supplier.filter(ofKinds("supplier_service_expense")),
        ]),
      ];
    },
  },
  {
    id: "packaging_costs",
    title: "Packaging costs report",
    folder: FOLDERS.costs,
    description: "Packaging costs by subcategory, with the entries.",
    build: (books, days) => {
      const entries = expensesIn(books, days, "packaging_expense");
      return [
        expenseTable("Packaging by category", expenseRows(entries)),
        entryRegister("Entries", entries),
      ];
    },
  },
  {
    id: "marketing_expenditure",
    title: "Marketing expenditure report",
    folder: FOLDERS.marketing,
    description: "Marketing spending by category and month, with the entries.",
    build: (books, days) => {
      const entries = expensesIn(books, days, "marketing_expense");
      return [
        expenseTable("Marketing by category", expenseRows(entries)),
        {
          title: "By month",
          columns: [
            col.text("month", "Month"),
            col.money("amount", "Spending"),
          ],
          rows: groupBy(entries, (entry) => entry.month)
            .map(([month, group]) => ({
              month,
              amount: sumOf(group, (entry) => entry.amount),
            }))
            .sort((a, b) => (a.month < b.month ? -1 : 1)),
        },
        entryRegister("Entries", entries),
      ];
    },
  },
  {
    id: "marketing_campaigns",
    title: "Marketing campaign performance report",
    folder: FOLDERS.marketing,
    description:
      "Per campaign and channel: spending, attributed orders and revenue, ROAS, ROI, contribution.",
    build: (books, days) => {
      const inSpan = expensesIn(books, days, "marketing_expense");
      const ever = books.entries.filter(
        (entry) => entry.basis === "accrual" && entry.side === "expense",
      );
      const on = (entries: AccountingEntry[], id: string | null) =>
        sumOf(
          entries.filter((entry) => entry.campaignId === id),
          (entry) => entry.amount,
        );
      const { money, setup } = books.db.accounting;
      const rows: AccountingReportRow[] = money.campaigns.map((campaign) => {
        const { budget } = campaign;
        return {
          name: campaign.name,
          channel:
            setup.options.find((option) => option.id === campaign.channelId)
              ?.name ?? "",
          status: campaign.status,
          budget,
          remainingBudget:
            budget === null ? null : budget - on(ever, campaign.id),
          spend: on(inSpan, campaign.id),
        };
      });
      rows.push({ name: "Without a campaign", spend: on(inSpan, null) });
      return [
        withTotals(
          {
            title: "By campaign",
            columns: [
              col.text("name", "Campaign"),
              col.text("channel", "Channel"),
              col.text("status", "Status"),
              col.money("budget", "Budget"),
              col.money("remainingBudget", "Remaining budget"),
              col.money("spend", "Spending"),
            ],
            rows,
            note: "Attribution by discount code and by manual assignment. UTM parameters are not kept by the shop.",
          },
          ["spend"],
        ),
      ];
    },
  },
  {
    id: "labour_costs",
    title: "Labour costs report",
    folder: FOLDERS.expenses,
    description: "Labour costs by category and subcategory, with the entries.",
    build: (books, days) => {
      const entries = expensesIn(books, days, "labour_expense");
      return [
        expenseTable("Labour by category", expenseRows(entries)),
        entryRegister("Entries", entries),
      ];
    },
  },
  {
    id: "custom_categories",
    title: "Custom cost categories report",
    folder: FOLDERS.expenses,
    description:
      "The categories the owner created, with their subcategories and entries.",
    build: (books, days) => {
      const custom = books.db.accounting.setup.categories
        .filter((category) => category.custom)
        .map((category) => category.id);
      const entries = expensesIn(books, days).filter(
        (entry) =>
          entry.categoryId !== null && custom.includes(entry.categoryId),
      );
      return [
        expenseTable("By category", expenseRows(entries)),
        entryRegister("Entries", entries),
      ];
    },
  },
  {
    id: "output_vat",
    title: "Umsatzsteuer report",
    folder: FOLDERS.vat,
    description:
      "Net sales and Umsatzsteuer per rate, on delivery charges, corrections and reverse charge.",
    build: (books, days) => {
      const vat = vatOf(books, days);
      return [
        withTotals(
          {
            title: `Umsatzsteuer (${vat.method === "ist" ? "Istversteuerung: by payment" : "Sollversteuerung: by invoice"})`,
            columns: [
              col.rate("vatRate", "VAT rate"),
              col.money("net", "Net sales"),
              col.money("vat", "Umsatzsteuer"),
              col.money("gross", "Gross"),
            ],
            rows: rowsOf(vat.output.byRate),
          },
          ["net", "vat", "gross"],
        ),
        summary("Of which", [
          ["Umsatzsteuer on delivery charges", vat.output.delivery.vat],
          [
            "Corrections from credit notes and refunds (VAT)",
            vat.output.corrections.vat,
          ],
          ["Reverse-charge output VAT", vat.output.reverseCharge],
          ["Total Umsatzsteuer", vat.output.total],
        ]),
      ];
    },
  },
  {
    id: "input_vat",
    title: "Vorsteuer report",
    folder: FOLDERS.vat,
    description:
      "Deductible Vorsteuer per rate and category, non-deductible and partially deductible VAT.",
    build: (books, days) => {
      const { input } = vatOf(books, days);
      return [
        withTotals(
          {
            title: "Vorsteuer by rate (by invoice date)",
            columns: [
              col.rate("vatRate", "VAT rate"),
              col.money("net", "Net"),
              col.money("vat", "VAT on invoices"),
              col.money("deductibleVat", "Deductible"),
            ],
            rows: rowsOf(input.byRate),
          },
          ["net", "vat", "deductibleVat"],
        ),
        withTotals(
          {
            title: "Vorsteuer by category",
            columns: [
              col.text("name", "Category"),
              col.text("classification", "Classification"),
              col.money("net", "Net"),
              col.money("vat", "VAT on invoices"),
              col.money("deductibleVat", "Deductible"),
              col.money("nonDeductibleVat", "Non-deductible"),
            ],
            rows: rowsOf(input.byCategory),
          },
          ["net", "vat", "deductibleVat", "nonDeductibleVat"],
        ),
        summary("Of which", [
          ["Reverse-charge input VAT", input.reverseCharge],
          ["Non-deductible input VAT", input.nonDeductible],
          [
            "Partially deductible: VAT on invoices",
            input.partiallyDeductible.vat,
          ],
          [
            "Partially deductible: deducted",
            input.partiallyDeductible.deductibleVat,
          ],
          ["Corrections from supplier credit notes", input.corrections],
          ["Total deductible Vorsteuer", input.total],
        ]),
      ];
    },
  },
  {
    id: "vat_payable",
    title: "Umsatzsteuer-Zahllast report",
    folder: FOLDERS.vat,
    description:
      "Umsatzsteuer less Vorsteuer, and what was paid to the tax office.",
    build: (books, days) => {
      const vat = vatOf(books, days);
      const moved = taxMoney(books, days, "vat");
      return [
        summary(
          "Zahllast",
          [
            ["Total Umsatzsteuer", vat.output.total],
            ["Total deductible Vorsteuer", -vat.input.total],
            [
              vat.payable < 0
                ? "Vorsteuerüberhang (refund expected)"
                : "Zahllast payable to Finanzamt",
              vat.payable,
            ],
            ["VAT paid to Finanzamt in the period", moved.paid],
            ["VAT refunds received in the period", moved.refunded],
          ],
          "Paid and received are the money movements of the period, whatever period they were for.",
        ),
      ];
    },
  },
  {
    id: "vat_return",
    title: "Umsatzsteuer-Voranmeldung summary",
    folder: FOLDERS.vat,
    description:
      "The figures of the period as the advance return asks for them, with the usual Kennzahlen.",
    build: (books, days) => {
      const vat = vatOf(books, days);
      const { standard, reduced } = settingsOn(books.db, days.to).vatRates;
      const at = (vatRate: number) =>
        vat.output.byRate.find((row) => row.vatRate === vatRate);
      const others = vat.output.byRate.filter(
        (row) => row.vatRate !== standard && row.vatRate !== reduced,
      );
      return [
        {
          title: "Umsatzsteuer-Voranmeldung",
          columns: [
            col.text("line", "Line"),
            col.text("kz", "Kennzahl"),
            col.money("base", "Bemessungsgrundlage"),
            col.money("tax", "Steuer"),
          ],
          rows: [
            {
              line: `Steuerpflichtige Umsätze ${standard / 100} %`,
              kz: "81",
              base: at(standard)?.net ?? 0,
              tax: at(standard)?.vat ?? 0,
            },
            {
              line: `Steuerpflichtige Umsätze ${reduced / 100} %`,
              kz: "86",
              base: at(reduced)?.net ?? 0,
              tax: at(reduced)?.vat ?? 0,
            },
            {
              line: "Umsätze zu anderen Steuersätzen / steuerfrei",
              kz: "",
              base: sumOf(others, (row) => row.net),
              tax: sumOf(others, (row) => row.vat),
            },
            {
              line: "Leistungen nach § 13b UStG (Reverse Charge)",
              kz: "46/47 oder 84/85",
              base: null,
              tax: vat.output.reverseCharge,
            },
            {
              line: "Abziehbare Vorsteuer aus Rechnungen",
              kz: "66",
              base: null,
              tax: -(vat.input.total - vat.input.reverseCharge),
            },
            {
              line: "Abziehbare Vorsteuer nach § 13b UStG",
              kz: "67",
              base: null,
              tax: -vat.input.reverseCharge,
            },
          ],
          totals: {
            line:
              vat.payable < 0
                ? "Überschuss (Erstattung)"
                : "Umsatzsteuer-Vorauszahlung (Zahllast)",
            kz: "83",
            base: null,
            tax: vat.payable,
          },
          note: `Method: ${vat.method === "ist" ? "Istversteuerung" : "Sollversteuerung"}. A summary for the return, not the return itself: the Kennzahlen are to be checked by the tax adviser.`,
        },
      ];
    },
  },
  {
    id: "trade_tax",
    title: "Gewerbesteuer calculation report",
    folder: FOLDERS.tradeTax,
    description:
      "The estimate of the year: Gewerbeertrag, Freibetrag, Steuermessbetrag, Hebesatz, tax, paid.",
    build: (books, days) => {
      const result = tradeTaxOf(books, Number(days.to.slice(0, 4)));
      return [
        summary(
          `Gewerbesteuer ${result.year}`,
          [
            ["Business profit (tax accounts)", result.profit],
            ["Adjustments", result.adjustments],
            ["Gewerbeertrag", result.tradeIncome],
            ["Rounded down to full 100 EUR", result.roundedIncome],
            ["Freibetrag", -result.allowance],
            ["Used allowance", result.usedAllowance],
            ["Remaining allowance", result.remainingAllowance],
            ["Allowance used", result.utilization, "percent"],
            ["Taxable amount", result.taxableAmount],
            ["Steuermesszahl", result.baseRate, "rate"],
            ["Steuermessbetrag", result.baseAmount],
            ["Hebesatz", result.multiplier, "percent"],
            ["Estimated Gewerbesteuer", result.tax],
            ["Gewerbesteuer already paid", result.paid],
            ["Outstanding estimated Gewerbesteuer", result.outstanding],
            ["Potential overpayment", result.overpaid],
            ["Estimated profit after Gewerbesteuer", result.profitAfterTax],
            result.yearEnd
              ? ["Year-end forecast: profit", result.yearEnd.profit]
              : null,
            result.yearEnd
              ? ["Year-end forecast: Gewerbesteuer", result.yearEnd.tax]
              : null,
          ],
          `${result.from} to ${result.to}. ${result.preliminary ? "The year is running: figures so far. " : ""}An estimate; the assessment is the tax office's. Gewerbesteuer is no expense of the tax profit.`,
        ),
        {
          title: "Adjustments",
          columns: [
            col.text("label", "Adjustment"),
            col.money("amount", "Amount"),
          ],
          rows: rowsOf(result.adjustmentItems),
        },
      ];
    },
  },
  {
    id: "profit_loss",
    title: "Profit & Loss report",
    folder: FOLDERS.profit,
    description:
      "The management Profit & Loss: by invoice date, with every expense category.",
    build: (books, days) => {
      const pl = managementOf(books, days);
      return [
        summary(
          "Management Profit & Loss",
          [
            ["Product sales (net)", pl.revenue.productSales.net],
            ["Delivery revenue (net)", pl.revenue.deliveryRevenue.net],
            ["Other revenue (net)", pl.revenue.otherRevenue.net],
            ["Net revenue", pl.netRevenue],
            ["Cost of goods sold", -pl.costOfGoods.amount],
            ["Gross profit", pl.grossProfit],
            ["Gross margin", pl.grossMargin, "percent"],
            ...indented(pl.operatingExpenses.categories),
            ["Total operating expenses", -pl.operatingExpenses.total],
            ["Operating profit or loss", pl.operatingProfit],
            ["Profit margin", pl.margin, "percent"],
            ["For information: goods bought", pl.productPurchases],
            ["For information: assets bought", pl.investments.total],
          ],
          `By invoice date. Revenue includes ${pl.revenue.corrections.net} cents of corrections from credit notes. Cost of goods: ${pl.costOfGoods.method === "order_costs" ? "the buying price each order kept" : "opening inventory + purchases - closing inventory"}${pl.costOfGoods.fallback ? " (inventories missing: order costs used)" : ""}.`,
        ),
        expenseTable("Operating expenses", pl.operatingExpenses.categories),
      ];
    },
  },
  {
    id: "euer",
    title: "EÜR report",
    folder: FOLDERS.profit,
    description:
      "The tax view: income and expenses by the day of payment, with the VAT lines.",
    build: (books, days) => {
      const tax = taxProfitOf(books, days);
      return [
        summary(
          tax.method === "euer"
            ? "Einnahmenüberschussrechnung"
            : "Gewinn- und Verlustrechnung",
          [
            ["Betriebseinnahmen (net)", tax.income.sales],
            ["Vereinnahmte Umsatzsteuer", tax.income.vatCollected],
            ["Vom Finanzamt erstattete Umsatzsteuer", tax.income.vatRefunds],
            ["Summe Betriebseinnahmen", tax.income.total],
            ["Waren, Roh- und Hilfsstoffe", -tax.expenses.goods],
            ...indented(tax.expenses.operating.categories),
            ["Gezahlte Vorsteuer", -tax.expenses.inputVatPaid],
            ["An das Finanzamt gezahlte Umsatzsteuer", -tax.expenses.vatPaid],
            ["Summe Betriebsausgaben", -tax.expenses.total],
            ["Gewinn / Verlust", tax.profit],
            [
              "For information: assets bought (depreciation by the tax adviser)",
              tax.assetPurchases,
            ],
          ],
          tax.method === "euer"
            ? "By the day the money moved. Assets are not deducted here: their depreciation is entered by the tax adviser. Gewerbesteuer is no expense."
            : "By invoice date.",
        ),
      ];
    },
  },
  {
    id: "cash_flow",
    title: "Cash flow report",
    folder: FOLDERS.payments,
    description:
      "Opening balance, money in and out by what it was, closing balance.",
    build: (books, days) => {
      const flow = cashFlowOf(books, days);
      return [
        summary("Cash flow", [
          ["Opening balance", flow.opening],
          ["Customer payments received", flow.inflows.customerPayments],
          ["Tax refunds received", flow.inflows.taxRefunds],
          ["Owner contributions", flow.inflows.ownerContributions],
          ["Other money in", flow.inflows.other],
          ["Not assigned (in)", flow.inflows.unassigned],
          ["Total in", flow.inflows.total],
          ...indented(flow.outflows.byCategory),
          ["Refunds to customers", -flow.outflows.refunds],
          ["Business tax payments", -flow.outflows.taxPayments],
          ["Owner withdrawals", -flow.outflows.ownerWithdrawals],
          ["Other money out", -flow.outflows.other],
          ["Not assigned (out)", -flow.outflows.unassigned],
          ["Total out", -flow.outflows.total],
          ["Net cash flow", flow.net],
          ["Closing balance", flow.closing],
        ]),
        {
          title: "Balances at the end",
          columns: [
            col.text("name", "Account"),
            col.text("type", "Type"),
            col.money("balance", "Balance"),
          ],
          rows: rowsOf(flow.accounts),
        },
      ];
    },
  },
  {
    id: "bank_transactions",
    title: "Bank transaction report",
    folder: FOLDERS.payments,
    description: "Every movement on bank and cash accounts, with what it pays.",
    build: (books, days) => [
      movementRegister(
        books,
        movementsOn(books, days, ["bank", "cash", "other", "private"]),
      ),
    ],
  },
  {
    id: "provider_transactions",
    title: "Payment provider transaction report",
    folder: FOLDERS.payments,
    description:
      "What Stripe took in, gave back and kept, and the movements on provider accounts.",
    build: (books, days) => {
      const movements = movementsOn(books, days, ["stripe", "paypal"]);
      const moved = (sign: number) =>
        sumOf(
          movements.filter((movement) => movement.amount * sign > 0),
          (movement) => movement.amount,
        );
      return [
        summary("Payment providers", [
          ["Money in on the provider accounts", moved(1)],
          ["Payouts, refunds and fees", moved(-1)],
          ["Net", moved(1) + moved(-1)],
        ]),
        movementRegister(books, movements),
      ];
    },
  },
  {
    id: "receivables",
    title: "Outstanding customer payment report",
    folder: FOLDERS.open,
    description: "Sales outside the shop that are not paid in full.",
    build: (books) => [openItems(books, "outgoing")],
  },
  {
    id: "payables",
    title: "Outstanding supplier payment report",
    folder: FOLDERS.open,
    description:
      "Approved bills that are not paid in full, earliest due first.",
    build: (books) => [openItems(books, "incoming")],
  },
  {
    id: "refunds_credit_notes",
    title: "Refunds and credit notes report",
    folder: FOLDERS.refunds,
    description:
      "Credit notes of the shop, refunds paid and supplier credit notes.",
    build: (books, days) => {
      const { db } = books;
      const notes = db.invoices.filter(
        (invoice) =>
          invoice.type === "credit_note" && within(days, invoice.issuedAt),
      );
      const paid = db.refunds.filter(
        (refund) =>
          refund.status === "completed" &&
          refund.completedAt !== null &&
          within(days, refund.completedAt),
      );
      const open = db.refunds.filter((refund) =>
        ["pending", "processing", "failed"].includes(refund.status),
      );
      const supplierNotes = (document: Doc) =>
        document.direction === "incoming" &&
        document.kind === "credit_note" &&
        dated(days)(document);
      const items = [
        ...notes.map((note) => ({
          type: "credit_note",
          number: note.number,
          date: note.issuedAt,
          orderNumber: note.orderNumber,
          invoiceNumber: note.invoiceNumber ?? "",
          amount: note.totals.total,
          method: "",
          reason: note.creditReason ?? "",
        })),
        ...paid.map((refund) => ({
          type: "refund",
          number: refund.refundNumber,
          date: refund.completedAt ?? "",
          orderNumber: refund.orderNumber,
          invoiceNumber: refund.invoiceNumber ?? "",
          amount: refund.amount,
          method: refund.method,
          reason: refund.reason,
        })),
      ].sort((a, b) => (a.date < b.date ? 1 : -1));
      return [
        summary("Summary", [
          [
            "Customer credit notes (gross)",
            sumOf(notes, (note) => note.totals.total),
          ],
          ["Of which VAT", sumOf(notes, (note) => note.totals.vatTotal)],
          ["Refunds paid", sumOf(paid, (refund) => refund.amount)],
          ["Refunds open (as of now)", sumOf(open, (refund) => refund.amount)],
          [
            "Cancelled orders",
            db.orders.filter(
              (order) =>
                order.status === "cancelled" && within(days, order.placedAt),
            ).length,
            "number",
          ],
          [
            "Returns back on the shelf",
            db.returns.filter(
              (entry) =>
                entry.restockedAt !== null && within(days, entry.restockedAt),
            ).length,
            "number",
          ],
          [
            "Supplier credit notes (gross)",
            sumOf(
              books.documents.filter(
                (document) =>
                  document.status === "approved" && supplierNotes(document),
              ),
              (document) => document.totals.gross,
            ),
          ],
        ]),
        {
          title: "Credit notes and refunds",
          columns: [
            col.text("type", "Type"),
            col.text("number", "Number"),
            col.day("date", "Date"),
            col.text("orderNumber", "Order"),
            col.text("invoiceNumber", "Corrects invoice"),
            col.money("amount", "Amount"),
            col.text("method", "Method"),
            col.text("reason", "Reason"),
          ],
          rows: items,
        },
        documentRegister("Supplier credit notes", books, supplierNotes),
      ];
    },
  },
  {
    id: "inventory",
    title: "Inventory valuation report",
    folder: FOLDERS.inventory,
    description:
      "The stock of now at buying prices, and the inventories that were taken.",
    build: (books) => {
      const own =
        settingsOn(books.db, books.today).inventoryOwnership === "own";
      const variants = books.db.products.flatMap((product) =>
        product.variants
          .filter((variant) => variant.stock.quantity > 0)
          .map((variant) => ({
            sku: variant.sku,
            name: product.name.en,
            pack: variant.packSize.label,
            brand: product.brand ?? "",
            quantity: variant.stock.quantity,
            unitCost: variant.cost === null ? null : Math.round(variant.cost),
            value: Math.round(variant.stock.quantity * (variant.cost ?? 0)),
          })),
      );
      const value = sumOf(variants, (item) => item.value);
      return [
        summary(
          "Stock",
          [
            ["Pack sizes in stock", variants.length, "number"],
            ["Units", sumOf(variants, (item) => item.quantity), "number"],
            ["Value at buying price", value],
            ["Owned by the business", own ? value : 0],
            ["Held for the fulfilment supplier", own ? 0 : value],
            [
              "Pack sizes without a buying price",
              variants.filter((item) => item.unitCost === null).length,
              "number",
            ],
          ],
          `As of ${books.today}. Ownership by the setting: ${own ? "own" : "supplier"}.`,
        ),
        withTotals(
          {
            title: "Pack sizes",
            columns: [
              col.text("sku", "SKU"),
              col.text("name", "Product"),
              col.text("pack", "Pack"),
              col.text("brand", "Brand"),
              col.count("quantity", "Units"),
              col.money("unitCost", "Buying price"),
              col.money("value", "Value"),
            ],
            rows: variants,
          },
          ["quantity", "value"],
        ),
        {
          title: "Inventories taken",
          columns: [
            col.day("date", "Date"),
            col.text("label", "Label"),
            col.text("ownership", "Ownership"),
            col.count("units", "Units"),
            col.money("value", "Value"),
          ],
          rows: books.db.accounting.money.snapshots.map((snapshot) => ({
            date: snapshot.date,
            label: snapshot.label,
            ownership: snapshot.ownership,
            units: snapshot.units,
            value: snapshot.value,
          })),
        },
      ];
    },
  },
  {
    id: "tax_payments",
    title: "Business tax payment report",
    folder: FOLDERS.taxes,
    description:
      "The obligations of the year with what was paid, and the tax movements of the period.",
    build: (books, days) => {
      const year = Number(days.to.slice(0, 4));
      return [
        {
          title: `Obligations ${year}`,
          columns: [
            col.text("title", "Obligation"),
            col.text("period", "Period"),
            col.day("dueDate", "Due"),
            col.money("amount", "Amount"),
            col.money("paid", "Paid"),
            col.money("outstanding", "Outstanding"),
            col.text("state", "State"),
          ],
          rows: rowsOf(calendarOf(books, year)),
        },
        withTotals(
          {
            title: "Tax payments and refunds of the period",
            columns: MOVEMENT_COLUMNS,
            rows: books.movements
              .filter(
                (movement) =>
                  within(days, movement.date) &&
                  (movement.type === "tax" ||
                    movement.allocations.some(
                      (allocation) => allocation.obligationId !== null,
                    )),
              )
              .map((movement) => movementRow(books, movement)),
          },
          ["amount"],
        ),
      ];
    },
  },
  {
    id: "missing_documents",
    title: "Missing documents report",
    folder: FOLDERS.open,
    description:
      "Records without a document, documents not yet approved, and payments without a document.",
    build: (books, days) => {
      const columns = [
        col.text("reference", "Reference"),
        col.text("party", "Supplier / customer"),
        col.text("invoiceNumber", "Invoice number"),
        col.day("invoiceDate", "Invoice date"),
        col.money("gross", "Gross"),
        col.text("status", "Status"),
      ];
      const rows = (keep: (document: Doc) => boolean) =>
        books.documents.filter(keep).map((document) => ({
          reference: document.reference,
          party: document.party ?? "",
          invoiceNumber: document.invoiceNumber ?? "",
          invoiceDate: document.invoiceDate ?? "",
          gross: document.totals.gross,
          status: document.status,
        }));
      return [
        {
          title: "Approved records without a document",
          columns,
          rows: rows(
            (document) =>
              document.status === "approved" &&
              document.file === null &&
              dated(days)(document),
          ),
        },
        {
          title: "Documents not yet approved",
          columns,
          rows: rows(
            (document) =>
              document.status !== "approved" &&
              within(days, document.uploadedAt),
          ),
        },
        {
          title: "Money movements without a document",
          columns: [
            ...MOVEMENT_COLUMNS,
            col.money("unassigned", "Not assigned"),
          ],
          rows: books.movements
            .filter(
              (movement) => !movement.reconciled && within(days, movement.date),
            )
            .map((movement) => movementRow(books, movement)),
        },
      ];
    },
  },
  {
    id: "documents",
    title: "Original invoices and supporting documents",
    folder: FOLDERS.expenses,
    description:
      "The list of the approved documents of the period. The files themselves are in the ZIP package.",
    build: (books, days) => [documentRegister("Documents", books, dated(days))],
  },
];

interface Report {
  id: string;
  title: string;
  folder: string;
  tables: Table[];
}

/** The reports asked for, in that order; `400` names the ids there are. */
function buildReports(books: Books, ids: string[], days: Days): Report[] {
  return ids.map((id) => {
    const definition = REPORTS.find((item) => item.id === id);
    if (!definition) {
      throw fail(
        400,
        "ACCOUNTING_REPORT_UNKNOWN",
        `There is no report "${id}".`,
        { reports: REPORTS.map((item) => item.id) },
      );
    }
    return {
      id: definition.id,
      title: definition.title,
      folder: definition.folder,
      tables: definition.build(books, days),
    };
  });
}

// --- Reports: the files of an export ------------------------------------------------------

/** What stands above every exported report. */
interface ExportContext {
  company: string;
  from: string;
  to: string;
  preliminary: boolean;
  generatedAt: string;
}

interface FileEntry {
  name: string;
  bytes: Uint8Array;
}

const encoder = new TextEncoder();

/** A name that is safe as a file name: "Profit & Loss report" is "Profit_Loss_report". */
const fileNameOf = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const statusOf = (context: ExportContext) =>
  context.preliminary
    ? "PRELIMINARY - the period is not closed, figures may still change"
    : "FINAL - every month of the period is closed";

/** A day as Germans write it: 31.12.2026. Words stay words. */
const germanDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}/.test(value)
    ? `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}`
    : value;

/** Cents with a decimal comma: 1234,56. */
function germanMoney(cents: number): string {
  const whole = Math.abs(Math.round(cents));
  return `${cents < 0 ? "-" : ""}${Math.floor(whole / 100)},${pad(whole % 100)}`;
}

/** The type of one cell: in a table of two columns its row may say otherwise. */
const typeOfCell = (
  column: AccountingReportColumn,
  row: AccountingReportRow,
): AccountingReportColumnType =>
  column.key === "value" && typeof row.valueType === "string"
    ? (row.valueType as AccountingReportColumnType)
    : (column.type ?? "text");

function cellText(value: unknown, type: AccountingReportColumnType): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string")
    return type === "date" ? germanDay(value) : value;
  if (typeof value !== "number") return String(value);
  if (type === "money") return germanMoney(value);
  const number = String(type === "rate" ? value / 100 : value).replace(
    ".",
    ",",
  );
  return type === "rate" || type === "percent" ? `${number} %` : number;
}

/** A table as lines of text cells: its title, the labels, the rows, the totals, the note. */
function tableLines(table: Table): string[][] {
  const rows = table.totals ? [...table.rows, table.totals] : table.rows;
  return [
    [table.title],
    table.columns.map((item) => item.label),
    ...rows.map((row) =>
      table.columns.map((item) =>
        cellText(row[item.key], typeOfCell(item, row)),
      ),
    ),
    ...(table.note ? [[table.note]] : []),
  ];
}

const headLines = (title: string, context: ExportContext): string[][] => [
  [context.company],
  [title],
  [`${germanDay(context.from)} - ${germanDay(context.to)}`],
  [statusOf(context)],
];

/** Semicolons, decimal comma, UTF-8 with a byte order mark; a cell that begins like a formula is made text. */
function csvOf(report: Report, context: ExportContext): Uint8Array {
  const cell = (value: string) => {
    const safe =
      /^[=+@\t\r]/.test(value) || /^-\D/.test(value) ? `'${value}` : value;
    return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [
    ...headLines(report.title, context),
    ...report.tables.flatMap((table) => [[], ...tableLines(table)]),
  ];
  return encoder.encode(
    `\ufeff${lines.map((line) => line.map(cell).join(";")).join("\r\n")}\r\n`,
  );
}

/** One page: the mock prints the first rows, the other formats hold all of them. */
function pdfOf(reports: Report[], context: ExportContext): Uint8Array {
  const room = 44;
  const lines: PdfLine[] = [
    { text: context.company, size: 16, bold: true },
    {
      text:
        reports.length === 1 ? (reports[0]?.title ?? "") : "Accounting reports",
      size: 12,
      bold: true,
    },
    { text: `${germanDay(context.from)} - ${germanDay(context.to)}` },
    { text: statusOf(context), bold: context.preliminary },
  ];
  const add = (line: PdfLine) => {
    if (lines.length < room) lines.push(line);
  };
  for (const report of reports) {
    if (reports.length > 1) add({ text: report.title, bold: true, gap: 8 });
    for (const table of report.tables) {
      const [title, ...rows] = tableLines(table);
      add({ text: title?.[0] ?? "", bold: true, gap: 6 });
      for (const row of rows) {
        add({ text: row.filter(Boolean).join("   ").slice(0, 120), size: 9 });
      }
    }
  }
  if (lines.length >= room) {
    lines.push({
      text: "Continued in the Excel and CSV exports, which hold every row.",
      size: 9,
      gap: 6,
    });
  }
  return textPdf(lines);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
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

/** A ZIP archive with its files stored as they are; names are UTF-8. */
function zipOf(files: FileEntry[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    // What the header before a file and its line in the directory share.
    const describe = (view: DataView, at: number) => {
      view.setUint16(at, 0x0800, true);
      view.setUint16(at + 6, 0x21, true);
      view.setUint32(at + 8, crc32(file.bytes), true);
      view.setUint32(at + 12, file.bytes.length, true);
      view.setUint32(at + 16, file.bytes.length, true);
      view.setUint16(at + 20, name.length, true);
    };
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    describe(localView, 6);
    local.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entryView.setUint16(6, 20, true);
    describe(entryView, 8);
    entryView.setUint32(42, offset, true);
    entry.set(name, 46);
    parts.push(local, file.bytes);
    directory.push(entry);
    offset += local.length + file.bytes.length;
  }
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(
    12,
    sumOf(directory, (entry) => entry.length),
    true,
  );
  endView.setUint32(16, offset, true);
  const all = [...parts, ...directory, end];
  const archive = new Uint8Array(sumOf(all, (part) => part.length));
  let at = 0;
  for (const part of all) {
    archive.set(part, at);
    at += part.length;
  }
  return archive;
}

const xml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** One workbook, a sheet per table; amounts are numbers. */
function xlsxOf(reports: Report[], context: ExportContext): Uint8Array {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const office =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packaged =
    "http://schemas.openxmlformats.org/package/2006/relationships";
  const sheetType =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml";
  const words = (value: string) =>
    value === ""
      ? "<c/>"
      : `<c t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
  const line = (cells: string[]) => `<row>${cells.join("")}</row>`;
  const sheets = reports.flatMap((report) =>
    report.tables.map((table) => {
      const rows = table.totals ? [...table.rows, table.totals] : table.rows;
      return [
        ...headLines(report.title, context).map((cells) =>
          line(cells.map(words)),
        ),
        line([]),
        line([words(table.title)]),
        line(table.columns.map((item) => words(item.label))),
        ...rows.map((row) =>
          line(
            table.columns.map((item) => {
              const value = row[item.key];
              const type = typeOfCell(item, row);
              return typeof value === "number"
                ? `<c><v>${type === "money" || type === "rate" ? value / 100 : value}</v></c>`
                : words(cellText(value, type));
            }),
          ),
        ),
        ...(table.note ? [line([words(table.note)])] : []),
      ].join("");
    }),
  );
  const names = reports.flatMap((report) =>
    report.tables.map((table) => table.title),
  );
  const sheetName = (index: number) =>
    xml(
      `${index + 1} ${names[index] ?? ""}`
        .replace(/[[\]:*?/\\]/g, " ")
        .slice(0, 31)
        .trim(),
    );
  const part = (name: string, body: string): FileEntry => ({
    name,
    bytes: encoder.encode(head + body),
  });
  return zipOf([
    part(
      "[Content_Types].xml",
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${sheetType}"/>`).join("")}</Types>`,
    ),
    part(
      "_rels/.rels",
      `<Relationships xmlns="${packaged}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    part(
      "xl/workbook.xml",
      `<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${sheets.map((_, index) => `<sheet name="${sheetName(index)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`,
    ),
    part(
      "xl/_rels/workbook.xml.rels",
      `<Relationships xmlns="${packaged}">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${office}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}</Relationships>`,
    ),
    ...sheets.map((rows, index) =>
      part(
        `xl/worksheets/sheet${index + 1}.xml`,
        `<worksheet xmlns="${main}"><sheetData>${rows}</sheetData></worksheet>`,
      ),
    ),
  ]);
}

/**
 * A DATEV Buchungsstapel (EXTF 700, Windows-1252) of the entries of a span:
 * with an EÜR by the day of payment, with a balance sheet by invoice. The
 * mock books revenue and expenses only, not owner money, transfers or taxes.
 */
function datevOf(books: Books, days: Days): Uint8Array {
  const settings = settingsOn(books.db, days.to);
  const basis = settings.accountingMethod === "euer" ? "cash" : "accrual";
  const { accounts } = settings.datev;
  const { standard, reduced } = settings.vatRates;
  const compact = (value: string) => value.replace(/-/g, "");
  const quoted = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const startMonth = pad(settings.financialYearStartMonth);
  const year =
    Number(days.from.slice(0, 4)) -
    (days.from.slice(5, 7) >= startMonth ? 0 : 1);
  const header = [
    '"EXTF"',
    700,
    21,
    '"Buchungsstapel"',
    13,
    `${compact(books.today)}000000000`,
    "",
    '"RE"',
    '""',
    '""',
    settings.datev.consultantNumber ?? "",
    settings.datev.clientNumber ?? "",
    `${year}${startMonth}01`,
    settings.datev.accountLength,
    compact(days.from),
    compact(days.to),
    quoted(`${books.db.settings.company.name} ${days.from} ${days.to}`),
    "",
    1,
    0,
    0,
    '"EUR"',
  ];
  const columns = [
    "Umsatz (ohne Soll/Haben-Kz)",
    "Soll/Haben-Kennzeichen",
    "WKZ Umsatz",
    "Kurs",
    "Basis-Umsatz",
    "WKZ Basis-Umsatz",
    "Konto",
    "Gegenkonto (ohne BU-Schlüssel)",
    "BU-Schlüssel",
    "Belegdatum",
    "Belegfeld 1",
    "Belegfeld 2",
    "Skonto",
    "Buchungstext",
  ];
  const bookings = books.entries
    .filter(
      (entry) =>
        entry.basis === basis &&
        within(days, entry.date) &&
        // The cost of goods of an order is a figure of management, not a booking.
        !(entry.source.type === "order" && entry.kind === "cost_of_goods_sold"),
    )
    .map((entry) => {
      const income = entry.side === "income";
      const account = income
        ? entry.vatRate === standard
          ? accounts.revenueStandard
          : entry.vatRate === reduced
            ? accounts.revenueReduced
            : accounts.revenueExempt
        : (entry.accountCode ??
          (entry.kind === "payment_fee_expense"
            ? accounts.paymentFees
            : accounts.otherExpenses));
      const contra =
        basis === "cash"
          ? accounts.bank
          : income
            ? accounts.receivables
            : accounts.payables;
      const taxKey = income
        ? ""
        : entry.treatment === "reverse_charge"
          ? "94"
          : entry.vat === 0
            ? ""
            : entry.vatRate === standard
              ? "9"
              : entry.vatRate === reduced
                ? "8"
                : "";
      const date = berlinDay(Date.parse(entry.date));
      return [
        germanMoney(Math.abs(entry.gross)),
        // An expense stands in debit, revenue in credit; a correction the other way round.
        quoted(income === entry.gross < 0 ? "S" : "H"),
        '"EUR"',
        "",
        "",
        "",
        account,
        contra,
        taxKey,
        `${date.slice(8, 10)}${date.slice(5, 7)}`,
        quoted(entry.source.number),
        "",
        "",
        quoted(
          `${entry.party ? `${entry.party}: ` : ""}${entry.description}`.slice(
            0,
            60,
          ),
        ),
      ].join(";");
    });
  const lines = [header.join(";"), columns.join(";"), ...bookings];
  return Uint8Array.from(`${lines.join("\r\n")}\r\n`, (char) => {
    const code = char.charCodeAt(0);
    return code < 256 ? code : 63;
  });
}

/** The folder of an original document in the package, by what it is. */
function folderOf(document: Doc): string {
  if (document.direction === "outgoing") return FOLDERS.sales;
  switch (document.category?.classification) {
    case "product_purchase":
      return FOLDERS.purchases;
    case "delivery_expense":
    case "supplier_service_expense":
    case "packaging_expense":
      return FOLDERS.costs;
    case "marketing_expense":
      return FOLDERS.marketing;
    case "tax_document":
      return FOLDERS.taxes;
    default:
      return FOLDERS.expenses;
  }
}

/** The package for the tax adviser: reports, the DATEV file and the originals, in folders. */
function packageOf(
  books: Books,
  reports: Report[],
  days: Days,
  context: ExportContext,
  withDocuments: boolean,
): Uint8Array {
  const files: FileEntry[] = [
    {
      name: "README.txt",
      bytes: encoder.encode(
        [
          `${context.company} - accounting package`,
          `Period: ${days.from} to ${days.to}`,
          `Status: ${statusOf(context)}`,
          `Generated: ${context.generatedAt}`,
          "",
          "Every report is included as PDF (to read) and as Excel (to work with).",
          "Amounts in the reports are in EUR. Each original document is included once, in the folder of its category.",
          "The DATEV file is a Buchungsstapel in EXTF format; test the first import.",
          "",
        ].join("\r\n"),
      ),
    },
  ];
  for (const report of reports) {
    const base = `${report.folder}/${fileNameOf(report.title)}`;
    files.push(
      { name: `${base}.pdf`, bytes: pdfOf([report], context) },
      { name: `${base}.xlsx`, bytes: xlsxOf([report], context) },
    );
  }
  files.push({
    name: `${FOLDERS.datev}/EXTF_Buchungsstapel_${days.from}_${days.to}.csv`,
    bytes: datevOf(books, days),
  });
  if (!withDocuments) return zipOf(files);
  const invoices = books.db.invoices
    .filter((invoice) => within(days, invoice.issuedAt))
    .slice(0, 200);
  for (const invoice of invoices) {
    files.push({
      name: `${FOLDERS.sales}/Invoices/${invoice.number}.pdf`,
      bytes: textPdf([
        { text: context.company, size: 16, bold: true },
        { text: `${invoice.number}  ·  order ${invoice.orderNumber}` },
        { text: `Issued ${germanDay(invoice.issuedAt)}` },
        { text: `Total ${germanMoney(invoice.totals.total)} EUR`, bold: true },
      ]),
    });
  }
  // Each original once: by its invoice date, a paper without one by the day it came.
  for (const document of books.documents) {
    const file = books.db.accounting.documents.files.get(document.id);
    if (!file || document.status !== "approved") continue;
    if (!within(days, document.invoiceDate ?? document.uploadedAt)) continue;
    const folder =
      document.invoiceDate === null ? FOLDERS.taxes : folderOf(document);
    files.push({
      name: `${folder}/Documents/${document.reference}_${file.name.replace(/[\\/]/g, "_")}`,
      bytes: file.bytes,
    });
  }
  return zipOf(files);
}

const MIME: Record<Exclude<AccountingExportFormat, "datev">, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  zip: "application/zip",
};

const exportBody = z.strictObject({
  range: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  period: z.string().optional(),
  format: z.enum(ACCOUNTING_EXPORT_FORMATS),
  reports: z.array(z.string().max(40)).max(40).optional(),
  documents: z.boolean().optional(),
});

// --- Routes: the reports ---------------------------------------------------------------

function registerReportRoutes(router: Router): void {
  router.get(`${BASE}/reports`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    const body: AccountingReportList = {
      formats: [...ACCOUNTING_EXPORT_FORMATS],
      items: REPORTS.map(({ id, title, folder, description }) => ({
        id,
        title,
        folder,
        description,
      })),
    };
    return json(body);
  });

  // `:report`, not `:id`: the id of a report is a word, not a database id.
  router.get(`${BASE}/reports/:report`, {}, (ctx) => {
    guard(ctx, "accounting.read");
    onlyParams(ctx.query, SPAN_PARAMS);
    const span = spanOf(ctx.query, ctx.now);
    const [report] = buildReports(
      booksOf(ctx.db, ctx.now),
      [ctx.params.report ?? ""],
      span.current,
    );
    const body: AccountingReportPreview = {
      ...span.view,
      preliminary: preliminaryOf(ctx.db, span.current),
      id: report?.id ?? "",
      title: report?.title ?? "",
      tables: (report?.tables ?? []).map((table) => ({
        ...table,
        rows: table.rows.slice(0, 2000),
        truncated: table.rows.length > 2000,
      })),
    };
    return json(body);
  });

  router.post(`${BASE}/reports/export`, {}, async (ctx) => {
    guard(ctx, "accounting.export");
    const input = await ctx.body(exportBody);
    const days = spanOf(input, ctx.now).current;
    const books = booksOf(ctx.db, ctx.now);
    const context: ExportContext = {
      company: ctx.db.settings.company.name || "Radhe Foods",
      from: days.from,
      to: days.to,
      preliminary: preliminaryOf(ctx.db, days),
      generatedAt: iso(ctx.now),
    };
    const stamp = `${days.from}_${days.to}`;
    const ids = input.reports?.length
      ? input.reports
      : REPORTS.map((item) => item.id);
    let file: { bytes: Uint8Array; name: string; type: string };
    if (input.format === "datev") {
      file = {
        bytes: datevOf(books, days),
        name: `EXTF_Buchungsstapel_${stamp}.csv`,
        type: "text/csv; charset=windows-1252",
      };
    } else {
      const reports = buildReports(books, ids, days);
      const [only] = reports;
      const name =
        reports.length === 1 && only
          ? fileNameOf(only.title)
          : "Accounting_reports";
      if (input.format === "zip") {
        file = {
          bytes: packageOf(
            books,
            reports,
            days,
            context,
            input.documents ?? true,
          ),
          name: `Steuerberater_${stamp}.zip`,
          type: MIME.zip,
        };
      } else if (input.format === "pdf") {
        file = {
          bytes: pdfOf(reports, context),
          name: `${name}_${stamp}.pdf`,
          type: MIME.pdf,
        };
      } else if (input.format === "xlsx") {
        file = {
          bytes: xlsxOf(reports, context),
          name: `${name}_${stamp}.xlsx`,
          type: MIME.xlsx,
        };
      } else if (reports.length === 1 && only) {
        file = {
          bytes: csvOf(only, context),
          name: `${name}_${stamp}.csv`,
          type: MIME.csv,
        };
      } else {
        // Several reports as CSV: one file each, in an archive.
        file = {
          bytes: zipOf(
            reports.map((report) => ({
              name: `${fileNameOf(report.title)}.csv`,
              bytes: csvOf(report, context),
            })),
          ),
          name: `${name}_${stamp}_csv.zip`,
          type: MIME.zip,
        };
      }
    }
    record(ctx, {
      action: "report.export",
      entityType: "report",
      entityId: input.format,
      label: file.name,
      after: {
        from: days.from,
        to: days.to,
        format: input.format,
        reports: ids.length,
      },
      permission: "accounting.export",
    });
    // The name also in its full form, for names with umlauts.
    const plain = file.name
      .replace(/[^\x20-\x7e]/g, "_")
      .replace(/["\\]/g, "_");
    return new Response(file.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": file.type,
        "Content-Disposition": `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

export function registerAccountingClosing(router: Router): void {
  registerTaxRoutes(router);
  registerPeriodRoutes(router);
  registerReportRoutes(router);
}
