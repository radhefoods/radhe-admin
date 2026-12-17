// The arithmetic of billing (40): the bill of a document, what is left of an
// invoice after its corrections, and when the money of a sale counts. The
// same steps as the API takes, so that the panel sees the same cents.

import type {
  BillingRateTotals,
  BillingTotals,
} from "../../src/lib/api/types/index.ts";
import type { LineRecord } from "./store.ts";

// --- Money ---------------------------------------------------------------------

/** VAT on a net amount. Rates are in hundredths of a percent: 700 is 7 %. */
export const vatOnNet = (net: number, rate: number) =>
  Math.round((net * rate) / 10000);

/** The VAT that a gross amount contains. */
export const vatInGross = (gross: number, rate: number) =>
  Math.round((gross * rate) / (10000 + rate));

export function sum<T>(items: T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

/**
 * Splits an amount by weights without losing a cent: every share is
 * rounded down, and the cents left over go to the shares that lost the
 * most, earlier ones first.
 */
export function divide(amount: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const total = sum(weights, (weight) => weight);
  if (total === 0) return weights.map((_, index) => (index === 0 ? amount : 0));
  const exact = weights.map((weight) => (amount * weight) / total);
  const shares = exact.map((value) => Math.floor(value));
  let left = amount - sum(shares, (share) => share);
  const order = exact
    .map((value, index) => ({ index, lost: value - Math.floor(value) }))
    .sort((a, b) => b.lost - a.lost || a.index - b.index);
  for (const item of order) {
    if (left <= 0) break;
    shares[item.index] = (shares[item.index] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

/** The part of an amount that is settled when `settled` of `whole` is paid. */
export function settledShare(
  amount: number,
  settled: number,
  whole: number,
): number {
  if (whole === 0) return amount;
  if (Math.abs(settled) >= Math.abs(whole)) return amount;
  return Math.round((amount * settled) / whole);
}

// --- The bill of a document -------------------------------------------------------

export interface PricedLine {
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  vatRate: number;
}

/** Quantity times price, less the discount, rounded once per line. */
export function lineTotalOf(line: PricedLine): number {
  const full = line.quantity * line.unitPrice;
  return Math.round(full - (full * (line.discountPercent ?? 0)) / 100);
}

/**
 * Shipping split over the VAT rates by the net value of their goods. The
 * last rate takes what the rounding left. Without goods of any value the
 * whole shipping goes to `fallbackRate`.
 */
export function shareShipping(
  shipping: number,
  netByRate: { vatRate: number; net: number }[],
  fallbackRate: number,
): Map<number, number> {
  const shares = new Map<number, number>();
  if (shipping === 0) return shares;
  const weighted = netByRate.filter((part) => part.net > 0);
  const total = sum(weighted, (part) => part.net);
  if (total === 0) {
    shares.set(fallbackRate, shipping);
    return shares;
  }
  let left = shipping;
  weighted.forEach((part, index) => {
    const share =
      index === weighted.length - 1
        ? left
        : Math.round((shipping * part.net) / total);
    shares.set(part.vatRate, share);
    left -= share;
  });
  return shares;
}

function totalsFromParts(
  byRate: BillingRateTotals[],
  pricesIncludeVat: boolean,
): BillingTotals {
  return {
    currency: "EUR",
    pricesIncludeVat,
    goods: sum(byRate, (part) => part.goods),
    shipping: sum(byRate, (part) => part.shipping),
    net: sum(byRate, (part) => part.net),
    vat: sum(byRate, (part) => part.vat),
    gross: sum(byRate, (part) => part.gross),
    byRate,
  };
}

/**
 * The bill: VAT once per rate, never per line. For a business customer the
 * prices are net and the VAT is added; for a consumer they are gross and
 * the VAT is taken out of them. `byRate` runs from the lowest rate up.
 */
export function computeTotals(
  lines: PricedLine[],
  shipping: number,
  pricesIncludeVat: boolean,
  fallbackRate: number,
  shippingShares?: Map<number, number>,
): BillingTotals {
  const goodsByRate = new Map<number, number>();
  for (const line of lines) {
    goodsByRate.set(
      line.vatRate,
      (goodsByRate.get(line.vatRate) ?? 0) + lineTotalOf(line),
    );
  }
  const rates = [...goodsByRate.keys()].sort((a, b) => a - b);
  const netOfGoods = (vatRate: number) => {
    const goods = goodsByRate.get(vatRate) ?? 0;
    return pricesIncludeVat ? goods - vatInGross(goods, vatRate) : goods;
  };
  const shares =
    shippingShares ??
    shareShipping(
      shipping,
      rates.map((vatRate) => ({ vatRate, net: netOfGoods(vatRate) })),
      fallbackRate,
    );
  const allRates = [...new Set([...rates, ...shares.keys()])].sort(
    (a, b) => a - b,
  );
  const byRate = allRates.map((vatRate): BillingRateTotals => {
    const goods = goodsByRate.get(vatRate) ?? 0;
    const share = shares.get(vatRate) ?? 0;
    const priced = goods + share;
    if (pricesIncludeVat) {
      const vat = vatInGross(priced, vatRate);
      return {
        vatRate,
        goods,
        shipping: share,
        net: priced - vat,
        vat,
        gross: priced,
      };
    }
    const vat = vatOnNet(priced, vatRate);
    return {
      vatRate,
      goods,
      shipping: share,
      net: priced,
      vat,
      gross: priced + vat,
    };
  });
  return { ...totalsFromParts(byRate, pricesIncludeVat), shipping };
}

// --- What is left of an invoice ------------------------------------------------------

/** The part of a document that the arithmetic of corrections reads. */
export interface Bill {
  lines: LineRecord[];
  shipping: number;
  totals: BillingTotals;
}

const EPSILON = 1e-6;

/** What an invoice still asks for once its corrections are taken off. */
export function remainingOf(invoice: Bill, corrections: Bill[]): Bill {
  const lines: LineRecord[] = [];
  invoice.lines.forEach((line, index) => {
    const taken = corrections.flatMap((correction) =>
      correction.lines.filter((entry) => entry.originalLine === index),
    );
    const quantity = line.quantity - sum(taken, (entry) => entry.quantity);
    const lineTotal = line.lineTotal - sum(taken, (entry) => entry.lineTotal);
    if (quantity <= EPSILON && lineTotal === 0) return;
    lines.push({
      ...line,
      quantity: Number(Math.max(0, quantity).toFixed(3)),
      lineTotal,
      originalLine: index,
    });
  });
  const byRate = invoice.totals.byRate
    .map((part): BillingRateTotals => {
      const taken = corrections.flatMap((correction) =>
        correction.totals.byRate.filter(
          (entry) => entry.vatRate === part.vatRate,
        ),
      );
      return {
        vatRate: part.vatRate,
        goods: part.goods - sum(taken, (entry) => entry.goods),
        shipping: part.shipping - sum(taken, (entry) => entry.shipping),
        net: part.net - sum(taken, (entry) => entry.net),
        vat: part.vat - sum(taken, (entry) => entry.vat),
        gross: part.gross - sum(taken, (entry) => entry.gross),
      };
    })
    .filter(
      (part) =>
        part.goods !== 0 ||
        part.shipping !== 0 ||
        part.net !== 0 ||
        part.vat !== 0 ||
        part.gross !== 0,
    );
  return {
    lines,
    shipping:
      invoice.shipping - sum(corrections, (correction) => correction.shipping),
    totals: totalsFromParts(byRate, invoice.totals.pricesIncludeVat),
  };
}

export type CorrectionProblem =
  | { problem: "unknown_line"; line: number }
  | { problem: "quantity_exceeds"; line: number; remaining: number }
  | { problem: "shipping_exceeds"; remaining: number }
  | { problem: "empty" }
  | { problem: "takes_everything" };

/**
 * The bill of an invoice correction: so much of some lines, and perhaps
 * shipping, taken back from what is left. The amounts are positive; the
 * register shows them with a minus.
 */
export function correctionOf(
  remaining: Bill,
  invoiceLineCount: number,
  wanted: { line: number; quantity: number }[],
  shipping: number,
): { bill: Bill } | { error: CorrectionProblem } {
  const byLine = new Map<number, number>();
  for (const item of wanted) {
    byLine.set(item.line, (byLine.get(item.line) ?? 0) + item.quantity);
  }
  const lines: LineRecord[] = [];
  for (const [index, quantity] of byLine) {
    if (index < 0 || index >= invoiceLineCount) {
      return { error: { problem: "unknown_line", line: index } };
    }
    const left = remaining.lines.find((line) => line.originalLine === index);
    if (!left || quantity > left.quantity + EPSILON) {
      return {
        error: {
          problem: "quantity_exceeds",
          line: index,
          remaining: left?.quantity ?? 0,
        },
      };
    }
    const all = Math.abs(quantity - left.quantity) <= EPSILON;
    // The whole rest of a line takes the whole rest of its amount, so that
    // nothing is left over from rounding.
    const lineTotal = all
      ? left.lineTotal
      : Math.min(
          lineTotalOf({
            quantity,
            unitPrice: left.unitPrice,
            discountPercent: left.discountPercent,
            vatRate: left.vatRate,
          }),
          left.lineTotal,
        );
    lines.push({ ...left, quantity, lineTotal, originalLine: index });
  }
  lines.sort((a, b) => (a.originalLine ?? 0) - (b.originalLine ?? 0));
  if (shipping > remaining.shipping) {
    return {
      error: { problem: "shipping_exceeds", remaining: remaining.shipping },
    };
  }
  if (lines.length === 0 && shipping === 0) {
    return { error: { problem: "empty" } };
  }
  // Shipping goes back to the rates that still carry some, in their measure.
  const carrying = remaining.totals.byRate.filter((part) => part.shipping > 0);
  const shares = new Map<number, number>();
  divide(
    shipping,
    carrying.map((part) => part.shipping),
  ).forEach((share, index) => {
    const part = carrying[index];
    if (part && share !== 0) shares.set(part.vatRate, share);
  });
  const includeVat = remaining.totals.pricesIncludeVat;
  const fresh = computeTotals(
    lines.map((line) => ({
      quantity: 1,
      unitPrice: line.lineTotal,
      vatRate: line.vatRate,
    })),
    shipping,
    includeVat,
    remaining.totals.byRate[0]?.vatRate ?? 0,
    shares,
  );
  // Never more VAT than the rate still has: rounding may not turn a rate
  // of the invoice negative.
  const byRate = fresh.byRate.map((part): BillingRateTotals => {
    const left = remaining.totals.byRate.find(
      (entry) => entry.vatRate === part.vatRate,
    );
    const vat = Math.min(part.vat, left?.vat ?? 0);
    return includeVat
      ? { ...part, vat, net: part.gross - vat }
      : { ...part, vat, gross: part.net + vat };
  });
  const totals = { ...totalsFromParts(byRate, includeVat), shipping };
  if (totals.gross >= remaining.totals.gross) {
    return { error: { problem: "takes_everything" } };
  }
  return { bill: { lines, shipping, totals } };
}

// --- When a sale counts -----------------------------------------------------------------
// One sale is a family: an invoice, the documents that correct it, and the
// money that moved for it. Every event of a family says what it adds to
// the income on the cash basis (`received`) and to the turnover of the VAT
// return (`taxable`). The figures are differences of running totals, so the
// events of a family always add up exactly.

export interface RatePart {
  vatRate: number;
  net: number;
  vat: number;
  gross: number;
}

export interface FamilyDocument {
  kind: "invoice" | "correction";
  day: string;
  number: string;
  /** Net, VAT and gross per rate, positive on both kinds. */
  parts: RatePart[];
}

export interface FamilyCash {
  day: string;
  /** Cents. Positive: received. Negative: paid back. */
  amount: number;
  reference: string;
  method: string;
}

export interface FamilyEvent {
  type: "invoice" | "correction" | "payment" | "refund";
  day: string;
  reference: string;
  /** Money moved by the event, signed. Zero for a document. */
  cash: number;
  method: string | null;
  /** The amounts of the document, signed: a correction is negative. */
  document: RatePart[];
  received: RatePart[];
  taxable: RatePart[];
}

const ZERO = { net: 0, vat: 0, gross: 0 };

function byRateMap(parts: RatePart[]): Map<number, RatePart> {
  const map = new Map<number, RatePart>();
  for (const part of parts) {
    const kept = map.get(part.vatRate);
    map.set(part.vatRate, {
      vatRate: part.vatRate,
      net: (kept?.net ?? 0) + part.net,
      vat: (kept?.vat ?? 0) + part.vat,
      gross: (kept?.gross ?? 0) + part.gross,
    });
  }
  return map;
}

const filled = (part: RatePart) =>
  part.net !== 0 || part.vat !== 0 || part.gross !== 0;

/** The parts of several events added up per rate, lowest rate first. */
export function addParts(lists: RatePart[][]): RatePart[] {
  return [...byRateMap(lists.flat()).values()]
    .sort((a, b) => a.vatRate - b.vatRate)
    .filter(filled);
}

function difference(after: RatePart[], before: RatePart[]): RatePart[] {
  const earlier = byRateMap(before);
  const later = byRateMap(after);
  return [...new Set([...earlier.keys(), ...later.keys()])]
    .sort((a, b) => a - b)
    .map((vatRate) => {
      const a = later.get(vatRate) ?? ZERO;
      const b = earlier.get(vatRate) ?? ZERO;
      return {
        vatRate,
        net: a.net - b.net,
        vat: a.vat - b.vat,
        gross: a.gross - b.gross,
      };
    })
    .filter(filled);
}

const negated = (parts: RatePart[]): RatePart[] =>
  parts.map((part) => ({
    vatRate: part.vatRate,
    net: -part.net,
    vat: -part.vat,
    gross: -part.gross,
  }));

/**
 * The money of a family spread over the VAT rates: first over what the
 * invoice still asks for after its corrections, then, when more was paid
 * than that, over what the corrections took off (money that is owed back
 * and still carries its VAT).
 */
function allocate(
  invoiced: RatePart[],
  corrected: RatePart[],
  cash: number,
): RatePart[] {
  const invoice = byRateMap(invoiced);
  const taken = byRateMap(corrected);
  const open = [...new Set([...invoice.keys(), ...taken.keys()])]
    .sort((a, b) => a - b)
    .map((vatRate) => {
      const i = invoice.get(vatRate) ?? ZERO;
      const k = taken.get(vatRate) ?? ZERO;
      return {
        vatRate,
        gross: Math.max(0, i.gross - k.gross),
        vat: Math.max(0, i.vat - k.vat),
        takenGross: k.gross,
        takenVat: k.vat,
      };
    });
  const owed = sum(open, (part) => part.gross);
  const takenTotal = sum(open, (part) => part.takenGross);
  const money = Math.max(0, cash);
  const within = divide(
    Math.min(money, owed),
    open.map((part) => part.gross),
  );
  const beyond = divide(
    Math.min(Math.max(0, money - owed), takenTotal),
    open.map((part) => part.takenGross),
  );
  return open
    .map((part, index) => {
      const inside = within[index] ?? 0;
      const outside = beyond[index] ?? 0;
      const gross = inside + outside;
      const vat =
        (part.gross === 0 ? 0 : settledShare(part.vat, inside, part.gross)) +
        (part.takenGross === 0
          ? 0
          : settledShare(part.takenVat, outside, part.takenGross));
      return { vatRate: part.vatRate, net: gross - vat, vat, gross };
    })
    .filter((part) => part.gross !== 0 || part.vat !== 0);
}

/**
 * The events of one family in the order they happened. On one day the
 * documents come before the money.
 * @param taxedOnPayment whether the VAT of the sale counts when it is paid
 */
export function recognise(
  documents: FamilyDocument[],
  cash: FamilyCash[],
  taxedOnPayment: boolean,
): FamilyEvent[] {
  type Step =
    | { day: string; order: 0; document: FamilyDocument }
    | { day: string; order: 1; cash: FamilyCash };
  const steps: Step[] = [
    ...documents.map((document): Step => ({
      day: document.day,
      order: 0,
      document,
    })),
    ...cash.map((item): Step => ({ day: item.day, order: 1, cash: item })),
  ];
  // The sort is stable: what was entered first stays first within a day.
  steps.sort((a, b) =>
    a.day === b.day ? a.order - b.order : a.day < b.day ? -1 : 1,
  );

  const invoiced: RatePart[] = [];
  const corrected: RatePart[] = [];
  let money = 0;
  let allocated: RatePart[] = [];
  const events: FamilyEvent[] = [];
  for (const step of steps) {
    let type: FamilyEvent["type"];
    let document: RatePart[] = [];
    if (step.order === 0) {
      const isInvoice = step.document.kind === "invoice";
      (isInvoice ? invoiced : corrected).push(...step.document.parts);
      type = step.document.kind;
      document = isInvoice ? step.document.parts : negated(step.document.parts);
    } else {
      money += step.cash.amount;
      type = step.cash.amount < 0 ? "refund" : "payment";
    }
    const next = allocate(invoiced, corrected, money);
    const received = difference(next, allocated);
    allocated = next;
    events.push({
      type,
      day: step.day,
      reference: step.order === 0 ? step.document.number : step.cash.reference,
      cash: step.order === 1 ? step.cash.amount : 0,
      method: step.order === 1 ? step.cash.method : null,
      document,
      received,
      taxable: taxedOnPayment ? received : addParts([document]),
    });
  }
  return events;
}
