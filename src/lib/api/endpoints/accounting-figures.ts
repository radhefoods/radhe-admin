// Section 38: Tax & Accounting, the screens with figures, the taxes, the
// monthly closing and the reports (docs/reference/backend/tax-accounting.md,
// sections 4, 8 to 11 and 14 to 16). Every route also answers `403
// ACCOUNTING_ACCESS_DENIED` and `403 ADMIN_PERMISSION_DENIED`, and `400
// VALIDATION_FAILED` for a parameter the route does not know: a span
// (`range`, `from`, `to`, `period`) goes only where the type of the query
// has one, `GET vat` takes only `period`, the yearly routes only `year`.

import { fileFrom, type ApiFile } from "../files";
import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  AccountingMonth,
  AccountingSpanQuery,
} from "../types/accounting-common";
import type {
  AccountingCashFlow,
  AccountingCostSummary,
  AccountingDashboard,
  AccountingDeliveryCosts,
  AccountingEntryList,
  AccountingEntryQuery,
  AccountingExportInput,
  AccountingNotification,
  AccountingObligationInput,
  AccountingObligationPatch,
  AccountingPeriodCloseInput,
  AccountingPeriodConfirmInput,
  AccountingPeriodDetail,
  AccountingPeriodList,
  AccountingPeriodReopenInput,
  AccountingProfitLoss,
  AccountingProfitLossManagement,
  AccountingProfitLossQuery,
  AccountingProfitLossTax,
  AccountingProfitability,
  AccountingProfitabilityQuery,
  AccountingRefunds,
  AccountingReportList,
  AccountingReportPreview,
  AccountingSupplierCosts,
  AccountingTaxCalendar,
  AccountingTaxCalendarQuery,
  AccountingTaxObligation,
  AccountingTaxYearQuery,
  AccountingTradeTax,
  AccountingTradeTaxAdjustmentsInput,
  AccountingTradeTaxHistory,
  AccountingVat,
  AccountingVatHistory,
  AccountingVatQuery,
} from "../types/accounting-figures";
import type { Id, ListResult } from "../types/common";

export function accountingFiguresApi({ request, raw }: SessionTransport) {
  const base = "/v1/admin/accounting";
  const calendar = `${base}/tax-calendar`;
  const periods = `${base}/periods`;
  const reports = `${base}/reports`;

  /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`). `view` left out: `management`. */
  function profitLoss(
    query: AccountingSpanQuery & { view: "tax" },
    signal?: AbortSignal,
  ): Promise<AccountingProfitLossTax>;
  function profitLoss(
    query?: AccountingSpanQuery & { view?: "management" },
    signal?: AbortSignal,
  ): Promise<AccountingProfitLossManagement>;
  function profitLoss(
    query: AccountingProfitLossQuery,
    signal?: AbortSignal,
  ): Promise<AccountingProfitLoss>;
  function profitLoss(
    query: AccountingProfitLossQuery = {},
    signal?: AbortSignal,
  ): Promise<AccountingProfitLoss> {
    return request<AccountingProfitLoss>(`${base}/profit-loss`, {
      query: query as Query,
      signal,
    });
  }

  return {
    /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`). The whole dashboard in one answer. */
    dashboard: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
      request<AccountingDashboard>(`${base}/dashboard`, {
        query: query as Query,
        signal,
      }),
    /** `accounting.read`. No query. What needs attention, most pressing first. */
    notifications: (signal?: AbortSignal) =>
      request<ListResult<AccountingNotification>>(`${base}/notifications`, {
        signal,
      }),
    /** `accounting.read`. A cursor list with the totals of all that match; span optional (`400 ACCOUNTING_RANGE_INVALID`). */
    entries: (query: AccountingEntryQuery = {}, signal?: AbortSignal) =>
      request<AccountingEntryList>(`${base}/entries`, {
        query: query as Query,
        signal,
      }),
    profitLoss,
    /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`). `by` left out: `product`. */
    profitability: (
      query: AccountingProfitabilityQuery = {},
      signal?: AbortSignal,
    ) =>
      request<AccountingProfitability>(`${base}/profitability`, {
        query: query as Query,
        signal,
      }),

    /** All five: `accounting.read`, span (`400 ACCOUNTING_RANGE_INVALID`). */
    summaries: {
      /** Purchase Invoices. The same answer as `supplier`, also in `section`. */
      purchases: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
        request<AccountingSupplierCosts>(`${base}/purchases/summary`, {
          query: query as Query,
          signal,
        }),
      /** Business Expenses: every expense by category, supplier and payment status. */
      expenses: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
        request<AccountingCostSummary>(`${base}/expenses/summary`, {
          query: query as Query,
          signal,
        }),
      /** Delivery revenue against what the carriers charged. */
      delivery: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
        request<AccountingDeliveryCosts>(`${base}/costs/delivery`, {
          query: query as Query,
          signal,
        }),
      /** Goods bought, goods of the orders sold, the suppliers' service charges. */
      supplier: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
        request<AccountingSupplierCosts>(`${base}/costs/supplier`, {
          query: query as Query,
          signal,
        }),
      /** Packaging costs by subcategory and supplier. */
      packaging: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
        request<AccountingCostSummary>(`${base}/costs/packaging`, {
          query: query as Query,
          signal,
        }),
    },

    /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`). Read only: a refund is made on the order. */
    refunds: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
      request<AccountingRefunds>(`${base}/refunds`, {
        query: query as Query,
        signal,
      }),
    /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`). Actual money, the position of now and a forecast. */
    cashFlow: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
      request<AccountingCashFlow>(`${base}/cash-flow`, {
        query: query as Query,
        signal,
      }),

    vat: {
      /** `accounting.read`. Only `period`; left out, the period that is running. */
      get: (query: AccountingVatQuery = {}, signal?: AbortSignal) =>
        request<AccountingVat>(`${base}/vat`, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. Only `year`. One row per period the business files for. */
      history: (query: AccountingTaxYearQuery = {}, signal?: AbortSignal) =>
        request<AccountingVatHistory>(`${base}/vat/history`, {
          query: query as Query,
          signal,
        }),
    },

    tradeTax: {
      /** `accounting.read`. Only `year`. The Gewerbesteuer estimate, step by step. */
      get: (query: AccountingTaxYearQuery = {}, signal?: AbortSignal) =>
        request<AccountingTradeTax>(`${base}/trade-tax`, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. No query. The last years, five at most, the newest first. */
      history: (signal?: AbortSignal) =>
        request<AccountingTradeTaxHistory>(`${base}/trade-tax/history`, {
          signal,
        }),
      /** `accounting.tax`. The list replaces the one before; answers the new estimate. */
      setAdjustments: (
        year: number,
        input: AccountingTradeTaxAdjustmentsInput,
      ) =>
        request<AccountingTradeTax>(`${base}/trade-tax/${year}/adjustments`, {
          method: "PUT",
          body: input,
        }),
    },

    taxCalendar: {
      /** `accounting.read`. Only `year` and `type`. Not a cursor list: all of the year. */
      list: (query: AccountingTaxCalendarQuery = {}, signal?: AbortSignal) =>
        request<AccountingTaxCalendar>(calendar, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read` (`404 ACCOUNTING_OBLIGATION_NOT_FOUND`). */
      get: (id: Id, signal?: AbortSignal) =>
        request<AccountingTaxObligation>(`${calendar}/${id}`, { signal }),
      /** `accounting.tax`. An obligation entered by hand; the source throws no code of its own. */
      create: (input: AccountingObligationInput) =>
        request<AccountingTaxObligation>(calendar, {
          method: "POST",
          body: input,
        }),
      /** `accounting.tax` (`404 ACCOUNTING_OBLIGATION_NOT_FOUND`). Paid only by a money movement, never here. */
      update: (id: Id, input: AccountingObligationPatch) =>
        request<AccountingTaxObligation>(`${calendar}/${id}`, {
          method: "PATCH",
          body: input,
        }),
      /** `accounting.tax` (`404 ACCOUNTING_OBLIGATION_NOT_FOUND`, `409 ACCOUNTING_PERIOD_STATUS_INVALID`: put there by the system, or paid on). */
      remove: (id: Id) =>
        request<void>(`${calendar}/${id}`, { method: "DELETE" }),
    },

    periods: {
      /** `accounting.read`. Only `year`. Always the twelve months. */
      list: (query: AccountingTaxYearQuery = {}, signal?: AbortSignal) =>
        request<AccountingPeriodList>(periods, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read` (`400 ACCOUNTING_RANGE_INVALID`: not a month `2026-11`). */
      get: (month: AccountingMonth, signal?: AbortSignal) =>
        request<AccountingPeriodDetail>(`${periods}/${month}`, { signal }),
      /** `accounting.close` (`400 ACCOUNTING_RANGE_INVALID`, `409 ACCOUNTING_PERIOD_CLOSED` with `details.months`). */
      confirm: (month: AccountingMonth, input: AccountingPeriodConfirmInput) =>
        request<AccountingPeriodDetail>(`${periods}/${month}/confirmations`, {
          method: "POST",
          body: input,
        }),
      /** `accounting.close` (`400 ACCOUNTING_RANGE_INVALID`, `409 ACCOUNTING_PERIOD_NOT_READY` with `AccountingPeriodNotReadyDetails`, `409 ACCOUNTING_PERIOD_CLOSED`). */
      close: (month: AccountingMonth, input: AccountingPeriodCloseInput = {}) =>
        request<AccountingPeriodDetail>(`${periods}/${month}/close`, {
          method: "POST",
          body: input,
        }),
      /** `accounting.reopen` (`400 ACCOUNTING_RANGE_INVALID`, `409 ACCOUNTING_PERIOD_STATUS_INVALID`: the month is not closed). */
      reopen: (month: AccountingMonth, input: AccountingPeriodReopenInput) =>
        request<AccountingPeriodDetail>(`${periods}/${month}/reopen`, {
          method: "POST",
          body: input,
        }),
    },

    reports: {
      /** `accounting.read`. No query. The reports there are, and the formats of an export. */
      list: (signal?: AbortSignal) =>
        request<AccountingReportList>(reports, { signal }),
      /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`, `400 ACCOUNTING_REPORT_UNKNOWN` with `AccountingReportUnknownDetails`). */
      preview: (
        id: string,
        query: AccountingSpanQuery = {},
        signal?: AbortSignal,
      ) =>
        request<AccountingReportPreview>(`${reports}/${id}`, {
          query: query as Query,
          signal,
        }),
      /** `accounting.export`. Answers the file itself; the span goes in the body (`400 ACCOUNTING_RANGE_INVALID`, `400 ACCOUNTING_REPORT_UNKNOWN`). */
      export: async (
        input: AccountingExportInput,
        signal?: AbortSignal,
      ): Promise<ApiFile> =>
        fileFrom(
          await raw(`${reports}/export`, {
            method: "POST",
            body: input,
            headers: { Accept: "*/*" },
            signal,
          }),
        ),
    },
  };
}
