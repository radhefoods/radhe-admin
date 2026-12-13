// Section 38: Tax & Accounting, what every part of it shares
// (docs/reference/backend/tax-accounting.md, "The date filter").
// Amounts are whole cents, rates hundredths of a percent, days `YYYY-MM-DD`
// of the business time zone. The panel works none of them out.

import type { Cents } from "./common";

/** A calendar day of the business time zone, `YYYY-MM-DD`. */
export type AccountingDay = string;
/** A month of the books, `YYYY-MM`. */
export type AccountingMonth = string;
/** A calendar period of the tax office: `2026`, `2026-Q4` or `2026-11`. */
export type AccountingPeriodKey = string;
/** Plain percent (`margin`, `roi`, `utilization`, `change`, `completion`). */
export type AccountingPercent = number;

export const ACCOUNTING_RANGES = [
  "today",
  "yesterday",
  "week",
  "two_weeks",
  "month",
  "quarter",
  "custom",
] as const;
export type AccountingRange = (typeof ACCOUNTING_RANGES)[number];

/** The date filter of every screen. Left out: `month`. */
export interface AccountingRangeQuery {
  range?: AccountingRange;
  /** With `custom`: the first day. */
  from?: AccountingDay;
  /** With `custom`: the last day, included. */
  to?: AccountingDay;
}

/** The date filter of the screens with figures: a calendar period wins. */
export interface AccountingSpanQuery extends AccountingRangeQuery {
  period?: AccountingPeriodKey;
}

/** What an answer to a range covers; the panel prints these days. */
export interface AccountingRangeView {
  range: AccountingRange;
  from: AccountingDay;
  to: AccountingDay;
  days: number;
  timeZone: string;
  /** The same number of days right before. */
  previous: { from: AccountingDay; to: AccountingDay };
}

/** What an answer to a span covers: `range` is `period` when one was named. */
export interface AccountingSpanView extends Omit<AccountingRangeView, "range"> {
  range: AccountingRange | "period";
  period: AccountingPeriodKey | null;
}

/** An amount without VAT, its VAT and both together. */
export interface AccountingAmounts {
  net: Cents;
  vat: Cents;
  gross: Cents;
}

/** How many records, and what they add up to. */
export interface AccountingCountAmount {
  count: number;
  amount: Cents;
}

/** `change` is percent against the span before; `null`: nothing to compare. */
export interface AccountingComparison {
  value: Cents;
  previous: Cents;
  change: AccountingPercent | null;
}

/** The 20 permissions of Tax & Accounting (tax-accounting.md, section 1). */
export const ACCOUNTING_PERMISSIONS = [
  "accounting.read",
  "accounting.export",
  "accounting.upload",
  "accounting.records",
  "accounting.edit",
  "accounting.correct",
  "accounting.approve",
  "accounting.classify",
  "accounting.categories_create",
  "accounting.categories_edit",
  "accounting.categories_deactivate",
  "accounting.categories_delete",
  "accounting.payments",
  "accounting.reconcile",
  "accounting.tax",
  "accounting.comment",
  "accounting.close",
  "accounting.reopen",
  "accounting.settings",
  "accounting.access",
] as const;
export type AccountingPermission = (typeof ACCOUNTING_PERMISSIONS)[number];
