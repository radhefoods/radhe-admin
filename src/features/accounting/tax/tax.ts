// What the two tax screens (VAT / Umsatzsteuer, Tax Calendar & Payments)
// share: the names of the API's values, the year and the period in the
// address, and reading an amount that may be negative. Nothing here works
// a figure out.

import {
  ACCOUNTING_MONEY_MAX_CENTS,
  type AccountingObligationSource,
  type AccountingObligationStatus,
  type AccountingObligationType,
  type AccountingPeriodKey,
  type AccountingTaxGroup,
  type AccountingVatMethod,
  type Cents,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { parseEuros } from "@/lib/format/money";
import type { Param } from "@/lib/hooks/use-url-state";
import { readable } from "../shared/format";

// --- The names of the API's values -------------------------------------------

const OBLIGATION_TYPE_LABEL: Record<AccountingObligationType, string> = {
  vat_advance: "Umsatzsteuer-Voranmeldung",
  vat_annual: "Umsatzsteuer-Jahreserklärung",
  trade_tax_prepayment: "Gewerbesteuer prepayment",
  trade_tax_annual: "Gewerbesteuererklärung",
  income_tax_prepayment: "Income tax prepayment",
  income_tax_annual: "Income tax return",
  euer: "EÜR",
  other: "Other",
};

const TAX_GROUP_LABEL: Record<AccountingTaxGroup, string> = {
  vat: "Umsatzsteuer",
  trade_tax: "Gewerbesteuer",
  income_tax: "Income tax",
  other: "Other",
};

const OBLIGATION_STATUS_LABEL: Record<AccountingObligationStatus, string> = {
  open: "Open: still to do",
  filed: "Filed: the return is handed in",
  done: "Done: nothing is left to do",
};

const OBLIGATION_SOURCE_LABEL: Record<AccountingObligationSource, string> = {
  system: "Put on the calendar by the system",
  manual: "Entered by hand",
};

const VAT_METHOD_LABEL: Record<AccountingVatMethod, string> = {
  ist: "Ist-Versteuerung",
  soll: "Soll-Versteuerung",
};

/** A value of the API by its table; one the panel does not know yet is made readable. */
function named(table: Record<string, string>, value: string): string {
  return table[value] ?? readable(value);
}

export const obligationTypeLabel = (value: string) =>
  named(OBLIGATION_TYPE_LABEL, value);
export const taxGroupLabel = (value: string) => named(TAX_GROUP_LABEL, value);
export const obligationStatusLabel = (value: string) =>
  named(OBLIGATION_STATUS_LABEL, value);
export const obligationSourceLabel = (value: string) =>
  named(OBLIGATION_SOURCE_LABEL, value);
export const vatMethodLabel = (value: string) => named(VAT_METHOD_LABEL, value);

/**
 * The days until a deadline in words, as the API counts them (`daysLeft`,
 * negative once the deadline has passed). It says nothing about the state:
 * a return can be filed after its deadline.
 */
export function daysText(daysLeft: number): string {
  if (!Number.isFinite(daysLeft)) return "";
  if (daysLeft === 0) return "today";
  const days = Math.abs(daysLeft);
  const unit = days === 1 ? "day" : "days";
  return daysLeft > 0 ? `in ${days} ${unit}` : `${days} ${unit} ago`;
}

// --- The year and the period in the address ------------------------------------

/** A calendar period of the tax office: `2026`, `2026-Q4` or `2026-11`. */
export const PERIOD_KEY = /^\d{4}(-(0[1-9]|1[0-2])|-Q[1-4])?$/;

/** `period` in the address; empty: the period the API answers by itself. */
export const periodParam: Param<AccountingPeriodKey | ""> = {
  parse: (raw) => (raw !== null && PERIOD_KEY.test(raw) ? raw : ""),
  serialize: (value) => (PERIOD_KEY.test(value) ? value : null),
};

/** A year in the address; `undefined`: the year the API answers by itself. */
export const yearParam: Param<number | undefined> = {
  parse: (raw) =>
    raw !== null && /^\d{4}$/.test(raw) ? Number(raw) : undefined,
  serialize: (value) => (value === undefined ? null : String(value)),
};

/** The year that runs in German time, to start a select from. */
export function runningYear(): number {
  return Number(berlinDay().slice(0, 4));
}

/**
 * The years a select offers: the one after the running year down to ten
 * before it (the books are kept for ten years), and whatever year is chosen
 * or answered besides. Newest first.
 */
export function yearChoices(...also: Array<number | undefined>): number[] {
  const current = runningYear();
  const years = new Set<number>();
  for (let back = -1; back <= 10; back += 1) years.add(current - back);
  for (const year of also) {
    if (year !== undefined && Number.isInteger(year)) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

// --- An amount that may be negative --------------------------------------------

/**
 * Reads a euro amount a person typed, as integer cents. A leading minus is
 * understood (`-300.00`): an obligation the tax office pays back and an
 * adjustment that takes off are negative. `null`: not an amount, or beyond
 * what the API takes.
 */
export function parseSignedEuros(input: string): Cents | null {
  const text = input.trim();
  const negative = /^[-−]/.test(text);
  const amount = parseEuros(negative ? text.slice(1) : text);
  if (amount === null || amount > ACCOUNTING_MONEY_MAX_CENTS) return null;
  return negative && amount !== 0 ? -amount : amount;
}

export const SIGNED_AMOUNT_PROBLEM =
  "This is not an amount. Examples: 1250.00 or -300.00";
