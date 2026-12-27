// The reports of billing (40, sections 8 to 13): the dashboard, the VAT
// return, the profit on the cash basis, the thresholds, the register of
// every invoice, the webshop's side, and the exports. Every figure is
// worked out from the records at the moment it is asked for, with the
// API's own rules for when a sale counts.

import type {
  BillingCancellationInvoiceResult,
  BillingCsvType,
  BillingDashboard,
  BillingDatevPreview,
  BillingEur,
  BillingEurCategoryRow,
  BillingInvoiceCheck,
  BillingMissingDetail,
  BillingNumbering,
  BillingNumberSeries,
  BillingNumberSeriesKey,
  BillingOss,
  BillingPaymentFeesVat,
  BillingRegisterRow,
  BillingRegisterSource,
  BillingRegisterType,
  BillingSettings,
  BillingShopOrderIssue,
  BillingShopOrderRow,
  BillingShopSummary,
  BillingTaxTreatment,
  BillingThresholds,
  BillingThresholdState,
  BillingVatFigures,
  BillingVatLine,
  BillingVatPeriods,
  BillingVatReturn,
  BillingWarning,
  InvoiceDetail,
} from "../../src/lib/api/types/index.ts";
import type { Db, OrderRecord } from "../db.ts";
import { billingAddressOf, companyMissing } from "../domain.ts";
import { reportedPaymentFeeOf } from "../modules/finance.ts";
import { fail, newId } from "../http.ts";
import { addDays, berlinDay, iso } from "../time.ts";
import { audit, todayOf, type Scope } from "./common.ts";
import {
  PERIOD_PATTERN,
  monthsOf,
  periodKeyOf,
  taxPeriod,
  vatReturnDueDate,
  type TaxPeriod,
} from "./dates.ts";
import {
  isIssuedInvoice,
  isTaxDocument,
  missingFromFacts,
  outstandingOf,
} from "./documents.ts";
import {
  addEntryVat,
  entryCashIn,
  entryVatIn,
  type EntryVat,
  type VatAmount,
} from "./entries.ts";
import {
  isCashAccountingOn,
  isEuCountry,
  needsCashAccountingNote,
} from "./settings.ts";
import {
  addParts,
  recognise,
  sum,
  vatOnNet,
  type FamilyCash,
  type FamilyDocument,
  type FamilyEvent,
  type RatePart,
} from "./totals.ts";

interface DayRange {
  from: string;
  to: string;
}

const within = (day: string, range: DayRange) =>
  day >= range.from && day <= range.to;

const dayOf = (moment: string) => berlinDay(Date.parse(moment));

// --- The ledger ---------------------------------------------------------------------------

/** One sale: an invoice with what corrects it and what was paid for it. */
interface Family {
  source: "shop" | "billing";
  /** The number of the invoice. */
  number: string;
  taxTreatment: BillingTaxTreatment;
  country: string;
  buyerName: string;
  orderNumber: string | null;
}

interface LedgerEvent extends FamilyEvent {
  family: Family;
}

const shopParts = (invoice: InvoiceDetail): RatePart[] =>
  invoice.totals.vat.map((part) => ({
    vatRate: part.vatRate,
    net: part.net,
    vat: part.vat,
    gross: part.gross,
  }));

/** Whether an invoice of the webshop is the cancellation invoice of its order. */
const isShopCancellation = (db: Db, invoice: InvoiceDetail) =>
  (invoice.creditReason as string | null) === "cancellation" ||
  db.billing.shopCancellations.includes(invoice.id);

/**
 * Every event of every sale, of the webshop and of billing. A sale under
 * the One-Stop-Shop counts with its invoice whatever the method;
 * everything else counts when it is paid while taxation on payments is on.
 */
function ledger(db: Db): LedgerEvent[] {
  const settings = db.billing.settings;
  const events: LedgerEvent[] = [];
  for (const invoice of db.billing.documents) {
    if (!isIssuedInvoice(invoice) || !invoice.issueDate || !invoice.number) {
      continue;
    }
    const number = invoice.number;
    const issueDate = invoice.issueDate;
    const documents: FamilyDocument[] = [
      { kind: "invoice", day: issueDate, number, parts: invoice.totals.byRate },
      ...db.billing.documents
        .filter((entry) => entry.original?.id === invoice.id)
        .map((entry): FamilyDocument => ({
          kind: "correction",
          day: entry.issueDate ?? issueDate,
          number: entry.number ?? "",
          parts: entry.totals.byRate,
        })),
    ];
    const cash = db.billing.payments
      .filter(
        (payment) => payment.documentId === invoice.id && !payment.voidedAt,
      )
      .map((payment): FamilyCash => ({
        day: payment.date,
        amount: payment.amount,
        reference: payment.reference ?? number,
        method: payment.method,
      }));
    const taxedOnPayment =
      invoice.taxTreatment !== "oss" && isCashAccountingOn(settings, issueDate);
    const family: Family = {
      source: "billing",
      number,
      taxTreatment: invoice.taxTreatment,
      country: invoice.buyer.countryCode,
      buyerName: invoice.buyer.name,
      orderNumber: invoice.reference,
    };
    for (const event of recognise(documents, cash, taxedOnPayment)) {
      events.push({ ...event, family });
    }
  }
  for (const invoice of db.invoices) {
    if (invoice.type !== "invoice") continue;
    const order = db.orders.find((entry) => entry.id === invoice.orderId);
    const issueDate = dayOf(invoice.issuedAt);
    const documents: FamilyDocument[] = [
      {
        kind: "invoice",
        day: issueDate,
        number: invoice.number,
        parts: shopParts(invoice),
      },
      ...db.invoices
        .filter(
          (entry) =>
            entry.type === "credit_note" &&
            entry.invoiceNumber === invoice.number,
        )
        .map((entry): FamilyDocument => ({
          kind: "correction",
          day: dayOf(entry.issuedAt),
          number: entry.number,
          parts: shopParts(entry),
        })),
    ];
    const cash: FamilyCash[] = [];
    if (order?.payment.paidAt && order.payment.paidAmount > 0) {
      cash.push({
        day: dayOf(order.payment.paidAt),
        amount: order.payment.paidAmount,
        reference: order.orderNumber,
        method: "shop",
      });
    }
    for (const refund of db.refunds) {
      if (refund.orderId !== invoice.orderId) continue;
      if (refund.status !== "completed" || !refund.completedAt) continue;
      cash.push({
        day: dayOf(refund.completedAt),
        amount: -refund.amount,
        reference: refund.refundNumber,
        method: "shop",
      });
    }
    const family: Family = {
      source: "shop",
      number: invoice.number,
      taxTreatment: "domestic",
      country: order?.deliveryAddress.countryCode ?? "DE",
      buyerName: invoice.customer.company || invoice.customer.name,
      orderNumber: invoice.orderNumber,
    };
    const taxedOnPayment = isCashAccountingOn(settings, issueDate);
    for (const event of recognise(documents, cash, taxedOnPayment)) {
      events.push({ ...event, family });
    }
  }
  return events;
}

const sums = (parts: RatePart[]) => ({
  net: sum(parts, (part) => part.net),
  vat: sum(parts, (part) => part.vat),
  gross: sum(parts, (part) => part.gross),
});

/** The categories that only move VAT between the business and the tax office. */
const VAT_TRANSFERS = ["vat_payment", "vat_refund"];

/**
 * What the payment provider kept in a range: the fees it reported, on the
 * day of the payment (in the demo, the day the fee was reported).
 */
function providerFeesIn(db: Db, range: DayRange) {
  let amount = 0;
  let count = 0;
  for (const order of db.orders) {
    const fee = reportedPaymentFeeOf(order);
    if (fee === null || !order.payment.paidAt) continue;
    if (!within(dayOf(order.payment.paidAt), range)) continue;
    amount += fee;
    count += 1;
  }
  return { amount, count };
}

/**
 * The VAT on fees under § 13b (rule 11): owed and deducted in the same
 * return. Nothing with `no_vat`.
 */
function feesVatOf(
  settings: Pick<BillingSettings, "paymentFees">,
  fees: number,
): BillingPaymentFeesVat {
  const { treatment, vatRate } = settings.paymentFees;
  const tax =
    treatment === "reverse_charge" && fees !== 0 ? vatOnNet(fees, vatRate) : 0;
  return {
    treatment,
    vatRate,
    base: tax !== 0 ? fees : 0,
    vatOwed: tax,
    inputVat: tax,
  };
}

/** What the entries and the payment provider cost, and what the entries brought in a range, without VAT. */
function cashOf(db: Db, range: DayRange) {
  let expenses = 0;
  let otherIncome = 0;
  for (const entry of db.billing.entries) {
    if (VAT_TRANSFERS.includes(entry.category)) continue;
    const cash = entryCashIn(entry, range);
    if (entry.type === "expense") expenses += cash.net;
    else otherIncome += cash.net;
  }
  return { expenses, otherIncome, fees: providerFeesIn(db, range).amount };
}

// --- The VAT return ----------------------------------------------------------------------

const LABELS: Record<string, { de: string; en: string }> = {
  "81": {
    de: "Steuerpflichtige Umsätze zum Steuersatz von 19 %",
    en: "Taxable sales at 19 %",
  },
  "86": {
    de: "Steuerpflichtige Umsätze zum Steuersatz von 7 %",
    en: "Taxable sales at 7 %",
  },
  "35": {
    de: "Umsätze zu anderen Steuersätzen",
    en: "Sales at other rates",
  },
  "-": {
    de: "Inlandsumsätze ohne Umsatzsteuer (vom Steuerberater einzuordnen)",
    en: "Domestic sales without VAT (for the tax adviser to classify)",
  },
  "43": {
    de: "Steuerfreie Ausfuhrlieferungen",
    en: "Tax-free export deliveries",
  },
  "89": {
    de: "Innergemeinschaftliche Erwerbe zum Steuersatz von 19 %",
    en: "Intra-Community acquisitions at 19 %",
  },
  "93": {
    de: "Innergemeinschaftliche Erwerbe zum Steuersatz von 7 %",
    en: "Intra-Community acquisitions at 7 %",
  },
  "95": {
    de: "Innergemeinschaftliche Erwerbe zu anderen Steuersätzen",
    en: "Intra-Community acquisitions at other rates",
  },
  "46": {
    de: "Leistungen eines im übrigen Gemeinschaftsgebiet ansässigen Unternehmers (§ 13b Abs. 1 UStG)",
    en: "Services of a business in another EU country (§ 13b (1) UStG)",
  },
  "84": {
    de: "Andere Leistungen, für die der Leistungsempfänger die Steuer schuldet (§ 13b UStG)",
    en: "Other supplies for which the recipient owes the tax (§ 13b UStG)",
  },
  "66": {
    de: "Vorsteuerbeträge aus Rechnungen von anderen Unternehmern",
    en: "Input VAT from invoices of other businesses",
  },
  "61": {
    de: "Vorsteuerbeträge aus dem innergemeinschaftlichen Erwerb",
    en: "Input VAT from intra-Community acquisitions",
  },
  "62": {
    de: "Entstandene Einfuhrumsatzsteuer",
    en: "Import VAT",
  },
  "67": {
    de: "Vorsteuerbeträge aus Leistungen im Sinne des § 13b UStG",
    en: "Input VAT from supplies under § 13b UStG",
  },
  "83": {
    de: "Verbleibende Umsatzsteuer-Vorauszahlung",
    en: "Advance VAT payment remaining",
  },
};

/** A line of the form. `base` and `tax` are left out where the field has none. */
function vatLine(code: string, base?: number, tax?: number): BillingVatLine {
  return {
    code,
    label: LABELS[code] ?? { de: code, en: code },
    ...(base !== undefined && { base, baseEuro: Math.trunc(base / 100) }),
    ...(tax !== undefined && { tax }),
  };
}

const totalOf = (parts: VatAmount[], pick: (part: VatAmount) => number) =>
  sum(parts, pick);

/** The figures of a period, by the numbers of the form's fields (Kennzahlen). */
function vatReturnOf(
  events: LedgerEvent[],
  purchases: EntryVat,
  providerFees: number,
  settings: Pick<BillingSettings, "paymentFees">,
): BillingVatFigures {
  const sales = new Map<string, VatAmount>();
  const add = (key: string, vatRate: number, base: number, vat: number) => {
    const kept = sales.get(key);
    sales.set(key, {
      vatRate,
      base: (kept?.base ?? 0) + base,
      vat: (kept?.vat ?? 0) + vat,
    });
  };
  const oss = { net: 0, vat: 0 };
  for (const event of events) {
    for (const part of event.taxable) {
      const treatment = event.family.taxTreatment;
      if (treatment === "oss") {
        oss.net += part.net;
        oss.vat += part.vat;
      } else if (treatment === "export") {
        add("43", 0, part.net, 0);
      } else if (part.vatRate === 1900) {
        add("81", 1900, part.net, part.vat);
      } else if (part.vatRate === 700) {
        add("86", 700, part.net, part.vat);
      } else if (part.vatRate === 0) {
        add("-", 0, part.net, 0);
      } else {
        add("35", part.vatRate, part.net, part.vat);
      }
    }
  }
  // The fee of the payment provider, when the settings say that the VAT on
  // it is owed here (§ 13b): owed and deducted in the same return.
  const paymentFees = feesVatOf(settings, providerFees);
  const feeTax = paymentFees.vatOwed;
  const feeBase = paymentFees.base;

  const acquisitionTax = totalOf(purchases.acquisition, (part) => part.vat);
  const euBase =
    totalOf(purchases.reverseChargeEu, (part) => part.base) + feeBase;
  const euTax = totalOf(purchases.reverseChargeEu, (part) => part.vat) + feeTax;
  const otherBase = totalOf(purchases.reverseChargeOther, (part) => part.base);
  const otherTax = totalOf(purchases.reverseChargeOther, (part) => part.vat);
  const input66 = totalOf(purchases.input, (part) => part.vat);
  const input67 = euTax + otherTax;

  const lines: BillingVatLine[] = [];
  const sale = (code: string, taxed: boolean) => {
    const found = sales.get(code);
    if (found)
      lines.push(vatLine(code, found.base, taxed ? found.vat : undefined));
  };
  sale("81", true);
  sale("86", true);
  sale("35", true);
  sale("-", false);
  sale("43", false);
  const acquisitions: [string, VatAmount[]][] = [
    ["89", purchases.acquisition.filter((part) => part.vatRate === 1900)],
    ["93", purchases.acquisition.filter((part) => part.vatRate === 700)],
    [
      "95",
      purchases.acquisition.filter(
        (part) => part.vatRate !== 700 && part.vatRate !== 1900,
      ),
    ],
  ];
  for (const [code, parts] of acquisitions) {
    if (parts.length > 0) {
      lines.push(
        vatLine(
          code,
          totalOf(parts, (part) => part.base),
          totalOf(parts, (part) => part.vat),
        ),
      );
    }
  }
  if (euBase !== 0 || euTax !== 0) lines.push(vatLine("46", euBase, euTax));
  if (otherBase !== 0 || otherTax !== 0) {
    lines.push(vatLine("84", otherBase, otherTax));
  }
  if (input66 !== 0) lines.push(vatLine("66", undefined, input66));
  if (acquisitionTax !== 0)
    lines.push(vatLine("61", undefined, acquisitionTax));
  if (purchases.importVat !== 0) {
    lines.push(vatLine("62", undefined, purchases.importVat));
  }
  if (input67 !== 0) lines.push(vatLine("67", undefined, input67));

  const outputTax =
    (sales.get("81")?.vat ?? 0) +
    (sales.get("86")?.vat ?? 0) +
    (sales.get("35")?.vat ?? 0);
  const selfAssessedTax = acquisitionTax + euTax + otherTax;
  const inputTax = input66 + acquisitionTax + purchases.importVat + input67;
  const payable = outputTax + selfAssessedTax - inputTax;
  lines.push(vatLine("83", undefined, payable));
  return {
    lines,
    outputTax,
    selfAssessedTax,
    inputTax,
    payable,
    oss,
    paymentFees,
  };
}

function figuresOf(
  db: Db,
  events: LedgerEvent[],
  range: DayRange,
): BillingVatFigures {
  const settings = db.billing.settings;
  return vatReturnOf(
    events.filter((event) => within(event.day, range)),
    addEntryVat(
      db.billing.entries.map((entry) => entryVatIn(entry, settings, range)),
    ),
    providerFeesIn(db, range).amount,
    settings,
  );
}

/** A quarter (`2026-Q4`) or a month (`2026-11`), or `BILLING_PERIOD_INVALID`. */
function periodOf(key: string): TaxPeriod {
  if (!PERIOD_PATTERN.test(key) || key.length === 4) {
    throw fail(
      400,
      "BILLING_PERIOD_INVALID",
      "Name a quarter as 2026-Q4 or a month as 2026-11.",
      { field: "period" },
    );
  }
  return taxPeriod(key);
}

export function vatReturn(db: Db, key: string, now: number): BillingVatReturn {
  const period = periodOf(key);
  const settings = db.billing.settings;
  const figures = figuresOf(db, ledger(db), period);
  const record = db.billing.periods.find((entry) => entry.key === period.key);
  const today = todayOf(now);
  const dueDate = vatReturnDueDate(period, settings);
  const filed = record?.figures ?? null;
  return {
    period: period.key,
    from: period.from,
    to: period.to,
    dueDate,
    complete: period.to < today,
    overdue: !filed && today > dueDate,
    figures,
    filedAt: record?.filedAt ?? null,
    filedFigures: filed,
    differs: filed ? filed.payable !== figures.payable : false,
    cashAccounting: settings.cashAccounting,
  };
}

export function vatPeriods(
  db: Db,
  year: number,
  now: number,
): BillingVatPeriods {
  const settings = db.billing.settings;
  const today = todayOf(now);
  const keys =
    settings.vatReturn.interval === "quarter"
      ? [1, 2, 3, 4].map((quarter) => `${year}-Q${quarter}`)
      : Array.from(
          { length: 12 },
          (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`,
        );
  return {
    year,
    interval: settings.vatReturn.interval,
    periods: keys.map((key) => {
      const period = taxPeriod(key);
      const record = db.billing.periods.find((entry) => entry.key === key);
      const dueDate = vatReturnDueDate(period, settings);
      return {
        period: key,
        from: period.from,
        to: period.to,
        dueDate,
        complete: period.to < today,
        filedAt: record?.filedAt ?? null,
        overdue: !record && today > dueDate,
        payable: record?.figures.payable ?? null,
      };
    }),
  };
}

/**
 * Notes that the return of a period was filed. Its figures are kept as
 * they are now, and from then on nothing dated up to the end of the
 * period can be entered, changed or voided.
 */
export function fileVatReturn(scope: Scope, key: string): BillingVatReturn {
  const { db, now } = scope;
  const period = periodOf(key);
  if (period.to >= todayOf(now)) {
    throw fail(
      409,
      "BILLING_PERIOD_INVALID",
      "This period is not over yet: its return can be filed from the day after it ends.",
      { to: period.to },
    );
  }
  if (db.billing.periods.some((entry) => entry.key === period.key)) {
    throw fail(
      409,
      "BILLING_PERIOD_LOCKED",
      "The return of this period is filed already.",
    );
  }
  const figures = figuresOf(db, ledger(db), period);
  db.billing.periods.push({
    key: period.key,
    from: period.from,
    to: period.to,
    filedAt: iso(now),
    figures,
  });
  audit(scope, "vat_return.file", {
    type: "period",
    id: period.key,
    label: period.key,
    details: { payable: figures.payable },
  });
  return vatReturn(db, key, now);
}

/** Opens the newest filed period again. Earlier periods stay closed. */
export function reopenVatReturn(
  scope: Scope,
  key: string,
  reason: string,
): BillingVatReturn {
  const { db, now } = scope;
  const period = periodOf(key);
  const newest = [...db.billing.periods].sort((a, b) =>
    a.to < b.to ? 1 : -1,
  )[0];
  if (!newest || newest.key !== period.key) {
    throw fail(
      409,
      "BILLING_PERIOD_LOCKED",
      "Only the newest filed period can be opened again.",
      { newest: newest?.key ?? null },
    );
  }
  db.billing.periods = db.billing.periods.filter(
    (entry) => entry.key !== period.key,
  );
  audit(scope, "vat_return.reopen", {
    type: "period",
    id: period.key,
    label: period.key,
    details: { reason, filedPayable: newest.figures.payable },
  });
  return vatReturn(db, key, now);
}

// --- Thresholds and the One-Stop-Shop -----------------------------------------------------

/** How close a year is to the two limits the business has to watch. */
export function thresholds(db: Db, year: number): BillingThresholds {
  const settings = db.billing.settings;
  const range = { from: `${year}-01-01`, to: `${year}-12-31` };
  let turnover = 0;
  const byCountry = new Map<string, number>();
  const addCountry = (country: string, net: number) =>
    byCountry.set(country, (byCountry.get(country) ?? 0) + net);
  const otherEu = (country: string) => isEuCountry(country) && country !== "DE";
  for (const invoice of db.invoices) {
    if (!within(dayOf(invoice.issuedAt), range)) continue;
    const net = invoice.totals.netTotal;
    turnover += invoice.type === "invoice" ? net : -net;
  }
  for (const document of db.billing.documents) {
    if (document.status === "draft" || !isTaxDocument(document.kind)) continue;
    if (!document.issueDate || !within(document.issueDate, range)) continue;
    const net =
      document.kind === "invoice" ? document.totals.net : -document.totals.net;
    turnover += net;
    // Every buyer of billing is a consumer.
    if (otherEu(document.buyer.countryCode)) {
      addCountry(document.buyer.countryCode, net);
    }
  }
  for (const order of db.orders) {
    const paidAt = order.payment.paidAt;
    if (!paidAt || !within(dayOf(paidAt), range)) continue;
    if (order.status === "cancelled") continue;
    const country = order.deliveryAddress.countryCode;
    if (otherEu(country)) addCountry(country, order.finalTotals.netTotal);
  }
  const state = (
    value: number,
    limit: number,
    warnPercent: number,
  ): BillingThresholdState =>
    value >= limit
      ? "exceeded"
      : value * 100 >= limit * warnPercent
        ? "warning"
        : "ok";
  const percent = (value: number, limit: number) =>
    limit === 0 ? 0 : Math.round((value / limit) * 1000) / 10;
  const euTotal = sum([...byCountry.values()], (net) => net);
  const limits = settings.thresholds;
  return {
    year,
    turnover: {
      value: turnover,
      limit: limits.turnover,
      percent: percent(turnover, limits.turnover),
      warnPercent: limits.turnoverWarnPercent,
      state: state(turnover, limits.turnover, limits.turnoverWarnPercent),
    },
    oss: {
      value: euTotal,
      limit: limits.oss,
      percent: percent(euTotal, limits.oss),
      warnPercent: limits.ossWarnPercent,
      state: state(euTotal, limits.oss, limits.ossWarnPercent),
      active: settings.oss.active,
      byCountry: [...byCountry.entries()]
        .map(([country, net]) => ({ country, net }))
        .sort((a, b) => b.net - a.net),
    },
  };
}

export function ossReport(
  db: Db,
  year: number,
  quarter: number | undefined,
): BillingOss {
  const settings = db.billing.settings;
  let report: BillingOss["report"] = null;
  if (quarter) {
    const period = taxPeriod(`${year}-Q${quarter}`);
    const rows = new Map<
      string,
      { country: string; vatRate: number; net: number; vat: number }
    >();
    for (const event of ledger(db)) {
      if (event.family.taxTreatment !== "oss") continue;
      if (!within(event.day, period)) continue;
      for (const part of event.taxable) {
        const key = `${event.family.country}|${part.vatRate}`;
        const kept = rows.get(key);
        rows.set(key, {
          country: event.family.country,
          vatRate: part.vatRate,
          net: (kept?.net ?? 0) + part.net,
          vat: (kept?.vat ?? 0) + part.vat,
        });
      }
    }
    const list = [...rows.values()].sort(
      (a, b) => a.country.localeCompare(b.country) || a.vatRate - b.vatRate,
    );
    report = {
      period: period.key,
      from: period.from,
      to: period.to,
      rows: list,
      net: sum(list, (row) => row.net),
      vat: sum(list, (row) => row.vat),
    };
  }
  return {
    year,
    active: settings.oss.active,
    since: settings.oss.since,
    rates: settings.oss.rates,
    tracking: thresholds(db, year).oss,
    report,
  };
}

// --- The dashboard -------------------------------------------------------------------------

export function dashboard(
  db: Db,
  query: { from?: string; to?: string },
  now: number,
): BillingDashboard {
  const today = todayOf(now);
  const range = {
    from: query.from ?? `${today.slice(0, 7)}-01`,
    to: query.to ?? today,
  };
  const settings = db.billing.settings;
  const events = ledger(db);
  const current = taxPeriod(periodKeyOf(today, settings.vatReturn.interval));
  const previous = taxPeriod(
    periodKeyOf(addDays(current.from, -1), settings.vatReturn.interval),
  );
  const previousFiled = db.billing.periods.some(
    (entry) => entry.key === previous.key,
  );
  const previousVat = previousFiled ? null : figuresOf(db, events, previous);
  const previousDue = vatReturnDueDate(previous, settings);
  const limits = thresholds(db, Number(today.slice(0, 4)));

  const moneyOf = (part: DayRange) => {
    const sales = sums(
      events
        .filter((event) => within(event.day, part))
        .flatMap((event) => event.received),
    );
    const costs = cashOf(db, part);
    const other = costs.otherIncome;
    return {
      sales: sales.net,
      other,
      income: sales.net + other,
      entries: costs.expenses,
      fees: costs.fees,
      expenses: costs.expenses + costs.fees,
    };
  };
  const money = moneyOf(range);

  const warnings: BillingWarning[] = [];
  if (limits.turnover.state !== "ok") {
    warnings.push({ code: "turnover_threshold", details: limits.turnover });
  }
  if (limits.oss.state !== "ok") {
    warnings.push({ code: "oss_threshold", details: limits.oss });
  }
  if (
    previousVat &&
    today <= previousDue &&
    addDays(today, 10) >= previousDue
  ) {
    warnings.push({
      code: "vat_return_due",
      details: { period: previous.key, dueDate: previousDue },
    });
  }
  if (previousVat && today > previousDue) {
    warnings.push({
      code: "vat_return_overdue",
      details: { period: previous.key, dueDate: previousDue },
    });
  }
  const missingCompany = companyMissing(db);
  if (missingCompany.length > 0) {
    warnings.push({
      code: "company_details_missing",
      details: { missing: missingCompany },
    });
  }
  if (!settings.bank.iban) warnings.push({ code: "bank_details_missing" });

  const unpaid = { count: 0, amount: 0, overdueCount: 0, overdueAmount: 0 };
  for (const document of db.billing.documents) {
    if (document.kind !== "invoice" || document.status !== "issued") continue;
    const owed = outstandingOf(document);
    if (owed <= 0) continue;
    unpaid.count += 1;
    unpaid.amount += owed;
    if (document.dueDate && document.dueDate < today) {
      unpaid.overdueCount += 1;
      unpaid.overdueAmount += owed;
    }
  }

  return {
    from: range.from,
    to: range.to,
    income: { sales: money.sales, other: money.other, total: money.income },
    expenses: {
      entries: money.entries,
      paymentFees: money.fees,
      paymentFeesVat: feesVatOf(settings, money.fees),
      total: money.expenses,
    },
    profit: money.income - money.expenses,
    vat: {
      current: {
        period: current.key,
        from: current.from,
        to: current.to,
        dueDate: vatReturnDueDate(current, settings),
        payable: figuresOf(db, events, current).payable,
      },
      due: previousVat
        ? {
            period: previous.key,
            from: previous.from,
            to: previous.to,
            dueDate: previousDue,
            payable: previousVat.payable,
            overdue: today > previousDue,
          }
        : null,
    },
    unpaid,
    thresholds: limits,
    warnings,
    series: monthsOf(range.from, range.to).map((month) => {
      const part = moneyOf(month);
      return {
        month: month.month,
        income: part.income,
        expenses: part.expenses,
        profit: part.income - part.expenses,
      };
    }),
  };
}

// --- Profit on the cash basis (EÜR) ---------------------------------------------------------

export function eur(db: Db, range: DayRange): BillingEur {
  const settings = db.billing.settings;
  const events = ledger(db).filter((event) => within(event.day, range));
  const received = addParts(events.map((event) => event.received));
  const taxFree = events
    .filter((event) => event.family.taxTreatment === "export")
    .flatMap((event) => event.received);
  const salesNet = sums(received).net;
  const vatReceived = sums(received).vat;

  const perCategory = new Map<string, { paid: number; vat: number }>();
  let importVat = 0;
  for (const entry of db.billing.entries) {
    const cash = entryCashIn(entry, range);
    const kept = perCategory.get(entry.category) ?? { paid: 0, vat: 0 };
    perCategory.set(entry.category, {
      paid: kept.paid + cash.net,
      vat: kept.vat + cash.vat,
    });
    if (
      entry.taxTreatment === "import" &&
      !entry.voidedAt &&
      within(entry.date, range)
    ) {
      importVat += entry.importVat;
    }
  }
  const rows = (type: "income" | "expense"): BillingEurCategoryRow[] =>
    [...perCategory.entries()]
      .filter(([key]) => !VAT_TRANSFERS.includes(key))
      .flatMap(([key, value]) => {
        const category = settings.categories.find((item) => item.key === key);
        if (!category || category.type !== type || value.paid === 0) {
          return [];
        }
        const deductible = Math.round(
          (value.paid * category.deductiblePercent) / 100,
        );
        return [
          {
            category: key,
            name: category.name,
            account: category.account,
            amount: value.paid,
            deductible,
            nonDeductible: value.paid - deductible,
          },
        ];
      })
      .sort((a, b) => a.category.localeCompare(b.category));
  const otherIncome = rows("income");
  const expenses = rows("expense");
  const inputVatPaid =
    sum([...perCategory.values()], (value) => value.vat) + importVat;
  const vatPaid = perCategory.get("vat_payment")?.paid ?? 0;
  const vatRefunded = perCategory.get("vat_refund")?.paid ?? 0;
  const paymentFees = providerFeesIn(db, range).amount;
  const incomeTotal =
    salesNet +
    vatReceived +
    sum(otherIncome, (row) => row.amount) +
    vatRefunded;
  const expensesTotal =
    sum(expenses, (row) => row.deductible) +
    paymentFees +
    inputVatPaid +
    vatPaid;
  return {
    from: range.from,
    to: range.to,
    income: {
      sales: {
        byRate: received.map((part) => ({
          vatRate: part.vatRate,
          net: part.net,
        })),
        taxFree: sums(taxFree).net,
        net: salesNet,
      },
      vatReceived,
      other: otherIncome,
      vatRefunded,
      total: incomeTotal,
    },
    expenses: {
      byCategory: expenses,
      paymentFees,
      paymentFeesVat: feesVatOf(settings, paymentFees),
      inputVatPaid,
      vatPaid,
      nonDeductible: sum(expenses, (row) => row.nonDeductible),
      total: expensesTotal,
    },
    profit: incomeTotal - expensesTotal,
  };
}

// --- The register ----------------------------------------------------------------------------

/**
 * Every invoice and correcting document of the business, of the webshop
 * and of billing, newest first. Amounts of a correcting document are
 * negative, so that a column adds up.
 */
export function registerRows(
  db: Db,
  filters: {
    source?: BillingRegisterSource;
    type?: BillingRegisterType;
    q?: string;
    from?: string;
    to?: string;
  },
): {
  rows: BillingRegisterRow[];
  sums: { net: number; vat: number; gross: number };
} {
  const range = {
    from: filters.from ?? "2000-01-01",
    to: filters.to ?? "2999-12-31",
  };
  const prefix = filters.q?.toLowerCase();
  const begins = (...texts: (string | null)[]) =>
    !prefix || texts.some((text) => text?.toLowerCase().startsWith(prefix));
  const rows: BillingRegisterRow[] = [];
  if (filters.source !== "billing") {
    for (const invoice of db.invoices) {
      const type: BillingRegisterType =
        invoice.type === "invoice"
          ? "invoice"
          : isShopCancellation(db, invoice)
            ? "cancellation"
            : "correction";
      if (filters.type && filters.type !== type) continue;
      if (!within(dayOf(invoice.issuedAt), range)) continue;
      if (!begins(invoice.number, invoice.orderNumber)) continue;
      const sign = type === "invoice" ? 1 : -1;
      rows.push({
        id: invoice.id,
        source: "shop",
        type,
        number: invoice.number,
        issuedAt: invoice.issuedAt,
        buyerName: invoice.customer.company || invoice.customer.name,
        orderNumber: invoice.orderNumber,
        originalNumber: invoice.invoiceNumber,
        net: sign * invoice.totals.netTotal,
        vat: sign * invoice.totals.vatTotal,
        gross: sign * invoice.totals.total,
      });
    }
  }
  if (filters.source !== "shop") {
    for (const document of db.billing.documents) {
      const kind = document.kind;
      if (
        kind !== "invoice" &&
        kind !== "cancellation" &&
        kind !== "correction"
      ) {
        continue;
      }
      if (document.status !== "issued") continue;
      if (!document.number || !document.issuedAt || !document.issueDate)
        continue;
      if (filters.type && filters.type !== kind) continue;
      if (!within(document.issueDate, range)) continue;
      if (!begins(document.number, document.reference)) continue;
      const sign = kind === "invoice" ? 1 : -1;
      rows.push({
        id: document.id,
        source: "billing",
        type: kind,
        number: document.number,
        issuedAt: document.issuedAt,
        buyerName: document.buyer.name,
        orderNumber: document.reference,
        originalNumber: document.original?.number ?? null,
        net: sign * document.totals.net,
        vat: sign * document.totals.vat,
        gross: sign * document.totals.gross,
      });
    }
  }
  rows.sort((a, b) =>
    a.issuedAt === b.issuedAt
      ? a.number < b.number
        ? 1
        : -1
      : a.issuedAt < b.issuedAt
        ? 1
        : -1,
  );
  return {
    rows,
    sums: {
      net: sum(rows, (row) => row.net),
      vat: sum(rows, (row) => row.vat),
      gross: sum(rows, (row) => row.gross),
    },
  };
}

/** The numbers missing between the first and the last of a series, and the ones used twice. */
function gapsOf(sequences: number[]): {
  missing: number[];
  duplicates: number[];
} {
  const sorted = [...sequences].sort((a, b) => a - b);
  const missing: number[] = [];
  const duplicates: number[] = [];
  let expected = sorted[0] ?? 1;
  for (const sequence of sorted) {
    if (sequence < expected) {
      duplicates.push(sequence);
      continue;
    }
    for (let gap = expected; gap < sequence && missing.length < 100; gap += 1) {
      missing.push(gap);
    }
    expected = sequence + 1;
  }
  return { missing, duplicates };
}

/** The four series of a year and whether each is without a gap. */
export function numbering(db: Db, year: number): BillingNumbering {
  const sequencesOf = (numbers: (string | null)[], prefix: string) =>
    numbers
      .filter((number): number is string => Boolean(number?.startsWith(prefix)))
      .map((number) => Number(number.slice(prefix.length)))
      .filter((sequence) => Number.isInteger(sequence));
  const series = (
    key: BillingNumberSeriesKey,
    code: string,
    shopNumbers: string[],
    billingNumbers: (string | null)[],
  ): BillingNumberSeries => {
    const prefix = `${code}-${year}-`;
    const fromShop = sequencesOf(shopNumbers, prefix);
    const fromBilling = sequencesOf(billingNumbers, prefix);
    const all = [...fromShop, ...fromBilling];
    const { missing, duplicates } = gapsOf(all);
    return {
      series: key,
      prefix,
      count: all.length,
      shop: fromShop.length,
      billing: fromBilling.length,
      first: all.length > 0 ? Math.min(...all) : 0,
      last: all.length > 0 ? Math.max(...all) : 0,
      gapless: missing.length === 0 && duplicates.length === 0,
      missing,
      duplicates,
    };
  };
  const shop = (type: InvoiceDetail["type"]) =>
    db.invoices
      .filter((entry) => entry.type === type)
      .map((entry) => entry.number);
  const billing = (...kinds: string[]) =>
    db.billing.documents
      .filter((entry) => kinds.includes(entry.kind))
      .map((entry) => entry.number);
  return {
    year,
    series: [
      series("invoice", "INV", shop("invoice"), billing("invoice")),
      series(
        "credit_note",
        "CN",
        shop("credit_note"),
        billing("cancellation", "correction"),
      ),
      series("quote", "ANG", [], billing("quote")),
      series("delivery_note", "LS", [], billing("delivery_note")),
    ],
  };
}

// --- The webshop -----------------------------------------------------------------------------

function issuesOf(order: OrderRecord): BillingShopOrderIssue[] {
  const payment = order.payment;
  const cancelled = order.status === "cancelled";
  const issues: BillingShopOrderIssue[] = [];
  if (!payment.invoiceId) issues.push("invoice_missing");
  else if (cancelled && payment.creditedAmount < payment.paidAmount) {
    issues.push("cancellation_invoice_missing");
  }
  const owedBack = cancelled ? payment.paidAmount : payment.creditedAmount;
  if (owedBack - payment.refundedAmount > 0) issues.push("refund_due");
  return issues;
}

function shopOrderRow(
  order: OrderRecord,
  settings: Pick<BillingSettings, "paymentFees">,
): BillingShopOrderRow {
  const payment = order.payment;
  // `null` until the provider reported it.
  const fee = reportedPaymentFeeOf(order);
  const cancelled = order.status === "cancelled";
  const owedBack = cancelled ? payment.paidAmount : payment.creditedAmount;
  // The name on the invoice is the name of the billing address (45); the
  // country of the sale is where the goods went.
  const address = billingAddressOf(order);
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    orderStatus: order.status,
    paymentStatus: order.paymentStatus,
    customerName:
      address.company || `${address.firstName} ${address.lastName}`.trim(),
    country: order.deliveryAddress.countryCode,
    paidAt: payment.paidAt,
    invoiceNumber: payment.invoiceNumber,
    paid: payment.paidAmount,
    credited: payment.creditedAmount,
    refunded: payment.refundedAmount,
    refundDue: Math.max(0, owedBack - payment.refundedAmount),
    fee,
    // Owed and deducted in the same return: it moves no money.
    feeVat: fee === null ? null : feesVatOf(settings, fee).vatOwed,
    payout: payment.paidAmount - payment.refundedAmount - (fee ?? 0),
    issues: issuesOf(order),
  };
}

/** The paid orders of the webshop, newest payment first, with the sums of the money that moved. */
export function shopOrders(
  db: Db,
  filters: {
    from?: string;
    to?: string;
    state?: "all" | "attention";
    orderNumber?: string;
  },
): { rows: BillingShopOrderRow[]; summary: BillingShopSummary } {
  const ranged = Boolean(filters.from || filters.to);
  const range = {
    from: filters.from ?? "2000-01-01",
    to: filters.to ?? "2999-12-31",
  };
  const paid = db.orders.filter((order) => order.payment.paidAt);
  const inRange = paid.filter(
    (order) => !ranged || within(dayOf(order.payment.paidAt ?? ""), range),
  );
  const rows = inRange
    .filter(
      (order) =>
        !filters.orderNumber || order.orderNumber === filters.orderNumber,
    )
    .filter(
      (order) => filters.state !== "attention" || issuesOf(order).length > 0,
    )
    .sort((a, b) =>
      (a.payment.paidAt ?? "") < (b.payment.paidAt ?? "") ? 1 : -1,
    )
    .map((order) => shopOrderRow(order, db.billing.settings));
  const fees = {
    amount: sum(inRange, (order) => reportedPaymentFeeOf(order) ?? 0),
    count: inRange.filter((order) => reportedPaymentFeeOf(order) !== null)
      .length,
  };
  const refunds = db.refunds.filter(
    (refund) =>
      refund.status === "completed" &&
      (!ranged ||
        (refund.completedAt !== null &&
          within(dayOf(refund.completedAt), range))),
  );
  const payments = {
    amount: sum(inRange, (order) => order.payment.paidAmount),
    count: inRange.length,
  };
  const refunded = {
    amount: sum(refunds, (refund) => refund.amount),
    count: refunds.length,
  };
  return {
    rows,
    summary: {
      from: ranged ? range.from : null,
      to: ranged ? range.to : null,
      payments,
      refunds: refunded,
      fees,
      feesVat: feesVatOf(db.billing.settings, fees.amount),
      payout: payments.amount - refunded.amount - fees.amount,
      attention: paid.filter((order) => issuesOf(order).length > 0).length,
    },
  };
}

/**
 * Issues the cancellation invoice of a cancelled order that has none: a
 * credit note that takes back all that the invoice and its earlier credit
 * notes left on the bill, per VAT rate.
 */
export function issueShopCancellation(
  scope: Scope,
  orderId: string,
): BillingCancellationInvoiceResult {
  const { db, now } = scope;
  const order = db.orders.find((entry) => entry.id === orderId);
  if (!order) throw fail(404, "ORDER_NOT_FOUND", "This order does not exist.");
  const invoice = db.invoices.find(
    (entry) => entry.id === order.payment.invoiceId,
  );
  if (order.status !== "cancelled" || !invoice) {
    throw fail(
      409,
      "BILLING_DOCUMENT_STATE",
      "Only a cancelled order that has an invoice gets a cancellation invoice.",
      { orderStatus: order.status, invoiced: Boolean(invoice) },
    );
  }
  const notes = db.invoices.filter(
    (entry) =>
      entry.type === "credit_note" && entry.invoiceNumber === invoice.number,
  );
  const left = invoice.totals.vat
    .map((part) => {
      const taken = notes.flatMap((note) =>
        note.totals.vat.filter((entry) => entry.vatRate === part.vatRate),
      );
      return {
        vatRate: part.vatRate,
        gross: part.gross - sum(taken, (entry) => entry.gross),
        net: part.net - sum(taken, (entry) => entry.net),
        vat: part.vat - sum(taken, (entry) => entry.vat),
      };
    })
    .filter((part) => part.gross > 0);
  const total = sum(left, (part) => part.gross);
  if (notes.some((note) => isShopCancellation(db, note)) || total <= 0) {
    throw fail(
      409,
      "BILLING_DOCUMENT_STATE",
      "The invoice of this order is cancelled already, or nothing is left on it.",
    );
  }
  db.counters.creditNote += 1;
  const german = invoice.language === "de";
  const cancellation: InvoiceDetail = {
    id: newId(now),
    number: `CN-${berlinDay(now).slice(0, 4)}-${String(db.counters.creditNote).padStart(6, "0")}`,
    type: "credit_note",
    orderNumber: order.orderNumber,
    issuedAt: iso(now),
    paidAt: null,
    total,
    currency: "EUR",
    language: invoice.language,
    invoiceNumber: invoice.number,
    // The API says `cancellation` here. The panel's type of the reason may
    // not know that word yet, so it is set past the type.
    creditReason: "cancellation" as unknown as InvoiceDetail["creditReason"],
    orderId: order.id,
    customerId: invoice.customerId,
    creditReference: null,
    seller: invoice.seller,
    customer: invoice.customer,
    // A correction goes to the same two addresses as its invoice.
    deliveryAddress: invoice.deliveryAddress ?? null,
    lines: left.map((part) => ({
      description: german
        ? `Stornierung der Rechnung ${invoice.number}`
        : `Cancellation of invoice ${invoice.number}`,
      sku: null,
      quantity: 1,
      unitPrice: part.gross,
      vatRate: part.vatRate,
      vatPercent: part.vatRate / 100,
      lineTotal: part.gross,
    })),
    totals: {
      ...invoice.totals,
      subtotal: total,
      discount: 0,
      rewards: 0,
      deliveryFee: 0,
      total,
      netTotal: sum(left, (part) => part.net),
      vatTotal: sum(left, (part) => part.vat),
      vat: left,
    },
    footer: invoice.footer,
  };
  db.invoices.push(cancellation);
  db.billing.shopCancellations.push(cancellation.id);
  order.payment.creditedAmount += total;
  audit(scope, "shop.cancellation_invoice", {
    type: "shop_order",
    id: order.id,
    label: order.orderNumber,
    details: {
      number: cancellation.number,
      invoice: cancellation.invoiceNumber,
      total,
    },
  });
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    id: cancellation.id,
    number: cancellation.number,
    invoiceNumber: cancellation.invoiceNumber,
    total,
    issuedAt: cancellation.issuedAt,
  };
}

/** Checks the invoices and credit notes of the webshop against § 14 UStG. */
export function invoiceCheck(
  db: Db,
  query: { from?: string; to?: string },
  now: number,
): BillingInvoiceCheck {
  const today = todayOf(now);
  const range = {
    from: query.from ?? `${today.slice(0, 4)}-01-01`,
    to: query.to ?? today,
  };
  const settings = db.billing.settings;
  const counts = new Map<BillingMissingDetail, number>();
  const documents: BillingInvoiceCheck["documents"] = [];
  let checked = 0;
  let incomplete = 0;
  let withoutDeliveryDate = 0;
  const hasAddress = (lines: string[]) =>
    lines.filter((line) => line.trim()).length >= 2;
  const newestFirst = [...db.invoices].sort((a, b) =>
    a.issuedAt < b.issuedAt ? 1 : -1,
  );
  for (const invoice of newestFirst) {
    const day = dayOf(invoice.issuedAt);
    if (!within(day, range)) continue;
    checked += 1;
    const isInvoice = invoice.type === "invoice";
    if (isInvoice) withoutDeliveryDate += 1;
    const note = settings.cashAccountingNote.text;
    const missing = missingFromFacts(
      {
        kind: isInvoice
          ? "invoice"
          : isShopCancellation(db, invoice)
            ? "cancellation"
            : "correction",
        taxTreatment: "domestic",
        number: invoice.number,
        issueDate: day,
        seller: {
          name: invoice.seller.name,
          hasAddress: hasAddress(invoice.seller.addressLines),
          vatId: invoice.seller.vatId ?? null,
          taxNumber: invoice.seller.taxNumber ?? null,
        },
        buyer: {
          name: invoice.customer.company || invoice.customer.name,
          hasAddress: hasAddress(invoice.customer.addressLines),
        },
        lines: invoice.lines,
        // The webshop is paid before it delivers and issues the invoice at
        // the moment of the payment: the day of the payment is asked for
        // only when it is not the day of the invoice.
        statesServiceDate: isInvoice
          ? invoice.paidAt !== null && dayOf(invoice.paidAt) === day
          : true,
        statesNetAndTaxByRate: invoice.totals.vat.length > 0,
        statesGrossAndRate: invoice.totals.vat.length > 0,
        statesExemption: true,
        gross: invoice.totals.total,
        originalNumber: invoice.invoiceNumber,
        needsCashAccountingNote: needsCashAccountingNote(settings, day),
        statesCashAccountingNote:
          invoice.footer !== null &&
          (invoice.footer.includes(note.de) ||
            invoice.footer.includes(note.en)),
      },
      settings.smallInvoiceLimit,
    );
    if (missing.length === 0) continue;
    incomplete += 1;
    for (const detail of missing)
      counts.set(detail, (counts.get(detail) ?? 0) + 1);
    if (documents.length < 100) {
      documents.push({
        id: invoice.id,
        number: invoice.number,
        type: invoice.type,
        orderNumber: invoice.orderNumber,
        issuedAt: invoice.issuedAt,
        missing,
      });
    }
  }
  return {
    from: range.from,
    to: range.to,
    checked,
    complete: checked - incomplete,
    incomplete,
    missing: [...counts.entries()].map(([detail, count]) => ({
      detail,
      count,
    })),
    documents,
    remarks:
      withoutDeliveryDate > 0
        ? [{ code: "delivery_date_not_printed", count: withoutDeliveryDate }]
        : [],
  };
}

// --- Exports ---------------------------------------------------------------------------------

type CsvValue = string | number;

/** Semicolons, a decimal comma, UTF-8 with a byte order mark: opens in Excel as it is. */
function writeCsv(
  columns: { label: string; money?: boolean }[],
  rows: CsvValue[][],
): string {
  const text = (value: string) =>
    /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  const money = (cents: number) => {
    const absolute = String(Math.abs(cents)).padStart(3, "0");
    return `${cents < 0 ? "-" : ""}${absolute.slice(0, -2)},${absolute.slice(-2)}`;
  };
  const lines = [
    columns.map((column) => text(column.label)).join(";"),
    ...rows.map((row) =>
      row
        .map((value, index) =>
          typeof value === "number" && columns[index]?.money
            ? money(value)
            : text(String(value)),
        )
        .join(";"),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

const money = (label: string) => ({ label, money: true });
const partOf = (parts: RatePart[], vatRate: number) =>
  parts.find((part) => part.vatRate === vatRate);

const SOURCE_NAMES = { shop: "Webshop", billing: "Billing" };

/** The entries with the money that moved for them in a range. */
function paidEntries(db: Db, range: DayRange) {
  return db.billing.entries
    .map((entry) => ({ entry, cash: entryCashIn(entry, range) }))
    .filter((item) => item.cash.paid !== 0);
}

/** A CSV export of a range. The file is named `billing-{type}-{from}-{to}.csv`. */
export function csvExport(
  db: Db,
  type: BillingCsvType,
  range: DayRange,
): { name: string; content: string } {
  const events = ledger(db).filter((event) => within(event.day, range));
  const settings = db.billing.settings;
  let content: string;
  if (type === "invoices") {
    content = writeCsv(
      [
        { label: "Datum" },
        { label: "Art" },
        { label: "Nummer" },
        { label: "Zu Rechnung" },
        { label: "Herkunft" },
        { label: "Kunde" },
        { label: "Land" },
        { label: "Steuerliche Behandlung" },
        { label: "Bestellung" },
        money("Netto"),
        money("USt"),
        money("Brutto"),
        money("Netto 7 %"),
        money("USt 7 %"),
        money("Netto 19 %"),
        money("USt 19 %"),
        money("Netto 0 %"),
      ],
      events
        .filter(
          (event) => event.type === "invoice" || event.type === "correction",
        )
        .map((event) => [
          event.day,
          event.type === "invoice" ? "Rechnung" : "Korrektur",
          event.reference,
          event.type === "correction" ? event.family.number : "",
          SOURCE_NAMES[event.family.source],
          event.family.buyerName,
          event.family.country,
          event.family.taxTreatment,
          event.family.orderNumber ?? "",
          sums(event.document).net,
          sums(event.document).vat,
          sums(event.document).gross,
          partOf(event.document, 700)?.net ?? 0,
          partOf(event.document, 700)?.vat ?? 0,
          partOf(event.document, 1900)?.net ?? 0,
          partOf(event.document, 1900)?.vat ?? 0,
          partOf(event.document, 0)?.net ?? 0,
        ]),
    );
  } else if (type === "income") {
    content = writeCsv(
      [
        { label: "Datum" },
        { label: "Art" },
        { label: "Rechnung" },
        { label: "Herkunft" },
        { label: "Kunde" },
        { label: "Zahlungsart" },
        money("Betrag"),
        money("Netto"),
        money("USt"),
      ],
      events
        .filter((event) => event.type === "payment" || event.type === "refund")
        .map((event) => [
          event.day,
          event.type === "payment" ? "Zahlung" : "Erstattung",
          event.family.number,
          SOURCE_NAMES[event.family.source],
          event.family.buyerName,
          event.method ?? "",
          event.cash,
          sums(event.received).net,
          sums(event.received).vat,
        ]),
    );
  } else if (type === "expenses") {
    content = writeCsv(
      [
        { label: "Datum" },
        { label: "Art" },
        { label: "Lieferant" },
        { label: "Belegnummer" },
        { label: "Beschreibung" },
        { label: "Kategorie" },
        { label: "Konto" },
        money("Bezahlt"),
        money("Netto"),
        money("Vorsteuer"),
      ],
      paidEntries(db, range).map(({ entry, cash }) => {
        const category = settings.categories.find(
          (item) => item.key === entry.category,
        );
        return [
          entry.date,
          entry.type === "expense" ? "Ausgabe" : "Einnahme",
          entry.partyName,
          entry.number ?? "",
          entry.description,
          category?.name.de ?? entry.category,
          category?.account ?? "",
          cash.paid,
          cash.net,
          cash.vat,
        ];
      }),
    );
  } else {
    const figures = figuresOf(db, events, range);
    content = writeCsv(
      [
        { label: "Kennzahl" },
        { label: "Bezeichnung" },
        money("Bemessungsgrundlage"),
        money("Steuer"),
      ],
      figures.lines.map((line) => [
        line.code,
        line.label.de,
        line.base ?? "",
        line.tax ?? "",
      ]),
    );
  }
  return { name: `billing-${type}-${range.from}-${range.to}.csv`, content };
}

/** The bookings of a DATEV batch: money of sales, and the payments of the entries. */
function datevBookings(db: Db, range: DayRange) {
  const settings = db.billing.settings;
  const bookings: {
    day: string;
    amount: number;
    account: string;
    text: string;
  }[] = [];
  const skipped: BillingDatevPreview["skipped"] = [];
  for (const event of ledger(db)) {
    if (!within(event.day, range)) continue;
    if (event.type !== "payment" && event.type !== "refund") continue;
    bookings.push({
      day: event.day,
      amount: event.cash,
      account:
        event.family.source === "shop"
          ? settings.datev.shopClearing
          : event.method === "cash"
            ? settings.datev.cash
            : settings.datev.bank,
      text: event.family.number,
    });
  }
  for (const { entry, cash } of paidEntries(db, range)) {
    const account =
      settings.categories.find((item) => item.key === entry.category)
        ?.account ?? "";
    const label = `${entry.partyName}${entry.number ? ` ${entry.number}` : ""}`;
    if (!account) {
      skipped.push({ reason: "no_account", label, amount: cash.paid });
      continue;
    }
    bookings.push({
      day: entry.date,
      amount: entry.type === "expense" ? -cash.paid : cash.paid,
      account,
      text: label,
    });
  }
  return { bookings, skipped };
}

export function datevPreview(db: Db, range: DayRange): BillingDatevPreview {
  const settings = db.billing.settings;
  const { bookings, skipped } = datevBookings(db, range);
  const missingSettings = [
    ...(settings.datev.consultantNumber ? [] : ["datev.consultantNumber"]),
    ...(settings.datev.clientNumber ? [] : ["datev.clientNumber"]),
  ];
  return {
    from: range.from,
    to: range.to,
    bookings: bookings.length,
    skipped,
    missingSettings,
    ready: skipped.length === 0 && missingSettings.length === 0,
  };
}

/** A small stand-in for the DATEV booking batch (EXTF): a header line and one line per booking. */
export function datevExport(
  db: Db,
  range: DayRange,
): { name: string; content: string } {
  const settings = db.billing.settings;
  const { bookings } = datevBookings(db, range);
  const amount = (cents: number) =>
    `${Math.floor(Math.abs(cents) / 100)},${String(Math.abs(cents) % 100).padStart(2, "0")}`;
  const lines = [
    `"EXTF";700;21;"Buchungsstapel";13;;;;;;"${settings.datev.consultantNumber}";"${settings.datev.clientNumber}";${range.from.slice(0, 4)}0101;${settings.datev.accountLength};${range.from.replace(/-/g, "")};${range.to.replace(/-/g, "")};"Billing ${range.from} ${range.to}"`,
    "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;Konto;Belegdatum;Buchungstext",
    ...bookings.map(
      (booking) =>
        `${amount(booking.amount)};"${booking.amount < 0 ? "H" : "S"}";${booking.account};${booking.day.slice(8, 10)}${booking.day.slice(5, 7)};"${booking.text.replace(/"/g, "'")}"`,
    ),
  ];
  return {
    name: `EXTF_Buchungsstapel_${range.from}_${range.to}.csv`,
    content: `${lines.join("\r\n")}\r\n`,
  };
}
