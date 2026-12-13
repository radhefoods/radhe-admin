// Section 38: Tax & Accounting, the money that moved
// (docs/reference/backend/tax-accounting.md, sections 6, 7, 12 and 13):
// sales invoices, the sync with the shop, accounts, movements of money,
// marketing and inventory. Every route also answers `403
// ACCOUNTING_ACCESS_DENIED` and `403 ADMIN_PERMISSION_DENIED`, an id that is
// not one `400 VALIDATION_FAILED`, and a parameter the route does not know
// `400 VALIDATION_FAILED` (so `period` only where the comment says "span").

import { fileFrom, type ApiFile } from "../files";
import { pdfBlob, type Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  AccountingAccount,
  AccountingAccountInput,
  AccountingAccountPatch,
  AccountingAccountView,
  AccountingAllocationInput,
  AccountingAutoMatchResult,
  AccountingCampaign,
  AccountingCampaignInput,
  AccountingCampaignList,
  AccountingCampaignPatch,
  AccountingCampaignQuery,
  AccountingImportResult,
  AccountingInventory,
  AccountingInventorySnapshot,
  AccountingInventorySnapshotDetail,
  AccountingInventorySnapshotInput,
  AccountingMarketingOverview,
  AccountingRangeQuery,
  AccountingSalesDownloadInput,
  AccountingSalesInvoiceList,
  AccountingSalesInvoiceQuery,
  AccountingSalesSummary,
  AccountingSpanQuery,
  AccountingSuggestion,
  AccountingSync,
  AccountingSyncInput,
  AccountingSyncResult,
  AccountingTransaction,
  AccountingTransactionDetail,
  AccountingTransactionInput,
  AccountingTransactionPatch,
  AccountingTransactionQuery,
  AccountingTransactionSummary,
  AccountingTransferInput,
  AccountingTransferResult,
  CursorResult,
  Id,
  ListResult,
} from "../types";

type Progress = (fraction: number) => void;

export function accountingMoneyApi({ request, raw, upload }: SessionTransport) {
  const base = "/v1/admin/accounting";
  const invoices = `${base}/sales-invoices`;
  const accounts = `${base}/accounts`;
  const transactions = `${base}/transactions`;
  const campaigns = `${base}/marketing/campaigns`;
  const snapshots = `${base}/inventory/snapshots`;

  return {
    sales: {
      /** `accounting.read`. A cursor list, newest first; the rows differ by `channel`. */
      list: (query: AccountingSalesInvoiceQuery = {}, signal?: AbortSignal) =>
        request<AccountingSalesInvoiceList>(invoices, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. Range, no `period` (`400 ACCOUNTING_RANGE_INVALID`). */
      summary: (query: AccountingRangeQuery = {}, signal?: AbortSignal) =>
        request<AccountingSalesSummary>(`${invoices}/summary`, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. The PDF the customer has (`404 INVOICE_NOT_FOUND`); only invoices of the shop. */
      pdf: async (number: string, signal?: AbortSignal): Promise<Blob> => {
        const response = await raw(`${invoices}/${number}/pdf`, {
          headers: { Accept: "application/pdf" },
          signal,
        });
        return pdfBlob(response);
      },
      /**
       * `accounting.export`. A ZIP of PDFs, `sales-invoices.zip` (`400
       * VALIDATION_FAILED` without numbers and without both days, `400
       * ACCOUNTING_RANGE_INVALID` beyond 200 invoices).
       */
      download: async (
        input: AccountingSalesDownloadInput,
        signal?: AbortSignal,
      ): Promise<ApiFile> => {
        const response = await raw(`${invoices}/download`, {
          method: "POST",
          body: input,
          headers: { Accept: "application/zip" },
          signal,
        });
        return fileFrom(response);
      },
    },

    sync: {
      /** `accounting.read`. When the sales of the shop were last read into the books. */
      status: (signal?: AbortSignal) =>
        request<AccountingSync>(`${base}/sync`, { signal }),
      /** `accounting.records`. Reads the shop now; nothing is booked twice. */
      run: (input: AccountingSyncInput = {}) =>
        request<AccountingSyncResult>(`${base}/sync`, {
          method: "POST",
          body: input,
        }),
    },

    accounts: {
      /** `accounting.read`. Every account with its balance; not a cursor list. */
      list: (signal?: AbortSignal) =>
        request<ListResult<AccountingAccount>>(accounts, { signal }),
      /** `accounting.payments`. Answers the account without its balance. */
      create: (input: AccountingAccountInput) =>
        request<AccountingAccountView>(accounts, {
          method: "POST",
          body: input,
        }),
      /** `accounting.payments` (`404 ACCOUNTING_ACCOUNT_NOT_FOUND`). Answers the account without its balance. */
      update: (id: Id, patch: AccountingAccountPatch) =>
        request<AccountingAccountView>(`${accounts}/${id}`, {
          method: "PATCH",
          body: patch,
        }),
      /**
       * `accounting.payments` (`404 ACCOUNTING_ACCOUNT_NOT_FOUND`, `409
       * ACCOUNTING_ACCOUNT_IN_USE`: an account of the system, or one with
       * movements).
       */
      remove: (id: Id) =>
        request<void>(`${accounts}/${id}`, { method: "DELETE" }),
    },

    transactions: {
      /** `accounting.read`. A cursor list (`400 VALIDATION_FAILED` on a `sort` it does not know). */
      list: (query: AccountingTransactionQuery = {}, signal?: AbortSignal) =>
        request<CursorResult<AccountingTransaction>>(transactions, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. Range, no `period` (`400 ACCOUNTING_RANGE_INVALID`). */
      summary: (query: AccountingRangeQuery = {}, signal?: AbortSignal) =>
        request<AccountingTransactionSummary>(`${transactions}/summary`, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read` (`404 ACCOUNTING_TRANSACTION_NOT_FOUND`). */
      get: (id: Id, signal?: AbortSignal) =>
        request<AccountingTransactionDetail>(`${transactions}/${id}`, {
          signal,
        }),
      /** `accounting.read` (`404 ACCOUNTING_TRANSACTION_NOT_FOUND`). Up to five, best first. */
      suggestions: (id: Id, signal?: AbortSignal) =>
        request<ListResult<AccountingSuggestion>>(
          `${transactions}/${id}/suggestions`,
          { signal },
        ),
      /**
       * `accounting.payments` (`404 ACCOUNTING_ACCOUNT_NOT_FOUND`, `409
       * ACCOUNTING_ACCOUNT_IN_USE`: the account is switched off, `409
       * ACCOUNTING_PERIOD_CLOSED`, `404 ACCOUNTING_OPTION_NOT_FOUND`: the
       * method, `400 ACCOUNTING_ALLOCATION_INVALID`, `404
       * ACCOUNTING_DOCUMENT_NOT_FOUND`, `404 ACCOUNTING_OBLIGATION_NOT_FOUND`).
       */
      create: (input: AccountingTransactionInput) =>
        request<AccountingTransactionDetail>(transactions, {
          method: "POST",
          body: input,
        }),
      /**
       * `accounting.payments`. Two movements, one out and one in (`400
       * VALIDATION_FAILED`: the same account twice, `404
       * ACCOUNTING_ACCOUNT_NOT_FOUND`, `409 ACCOUNTING_ACCOUNT_IN_USE`: an
       * account is switched off, `409 ACCOUNTING_PERIOD_CLOSED`).
       */
      transfer: (input: AccountingTransferInput) =>
        request<AccountingTransferResult>(`${transactions}/transfer`, {
          method: "POST",
          body: input,
        }),
      /**
       * `accounting.payments` (`404 ACCOUNTING_TRANSACTION_NOT_FOUND`, `409
       * ACCOUNTING_ALLOCATION_INVALID`: a transfer stays one, or the
       * movement pays documents, `409 ACCOUNTING_PERIOD_CLOSED` on a change
       * of the type, `404 ACCOUNTING_OPTION_NOT_FOUND`: the method).
       */
      update: (id: Id, patch: AccountingTransactionPatch) =>
        request<AccountingTransactionDetail>(`${transactions}/${id}`, {
          method: "PATCH",
          body: patch,
        }),
      /**
       * `accounting.payments`. What it paid is open again; a transfer goes
       * with its other half (`404 ACCOUNTING_TRANSACTION_NOT_FOUND`, `409
       * ACCOUNTING_PERIOD_CLOSED`).
       */
      remove: (id: Id) =>
        request<void>(`${transactions}/${id}`, { method: "DELETE" }),
      /**
       * `accounting.reconcile`. The list replaces the one before; empty
       * frees the movement (`404 ACCOUNTING_TRANSACTION_NOT_FOUND`, `400` or
       * `409 ACCOUNTING_ALLOCATION_INVALID`, `409 ACCOUNTING_PERIOD_CLOSED`,
       * `404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `404
       * ACCOUNTING_OBLIGATION_NOT_FOUND`).
       */
      setAllocations: (id: Id, allocations: AccountingAllocationInput[]) =>
        request<AccountingTransactionDetail>(
          `${transactions}/${id}/allocations`,
          { method: "PUT", body: { allocations } },
        ),
      /**
       * `accounting.reconcile`. A statement of the bank, form fields `file`
       * and `accountId` (`400 ACCOUNTING_IMPORT_INVALID`: no file, or one
       * that cannot be read, `413 FILE_TOO_LARGE` beyond 5 MB, `404
       * ACCOUNTING_ACCOUNT_NOT_FOUND`, `409 ACCOUNTING_ACCOUNT_IN_USE`: the
       * account is switched off).
       */
      importStatement: (
        accountId: Id,
        file: File,
        onProgress?: Progress,
        signal?: AbortSignal,
      ) => {
        const form = new FormData();
        form.append("file", file);
        form.append("accountId", accountId);
        return upload<AccountingImportResult>(`${transactions}/import`, {
          method: "POST",
          formData: form,
          onProgress,
          signal,
        });
      },
      /** `accounting.reconcile`. Assigns what is beyond doubt, at most 500 movements a call; no body. */
      autoMatch: () =>
        request<AccountingAutoMatchResult>(`${transactions}/auto-match`, {
          method: "POST",
        }),
    },

    marketing: {
      /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`); send a range or a period. */
      overview: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
        request<AccountingMarketingOverview>(`${base}/marketing/overview`, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`); without one the figures cover everything. Not a cursor list. */
      campaigns: (query: AccountingCampaignQuery = {}, signal?: AbortSignal) =>
        request<AccountingCampaignList>(campaigns, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read` (`404 ACCOUNTING_CAMPAIGN_NOT_FOUND`). The figures cover everything. */
      campaign: (id: Id, signal?: AbortSignal) =>
        request<AccountingCampaign>(`${campaigns}/${id}`, { signal }),
      /**
       * `accounting.records` (`404 ACCOUNTING_OPTION_NOT_FOUND`: the
       * channel, `400 ACCOUNTING_RANGE_INVALID`: it ends before it starts,
       * `409 ACCOUNTING_CAMPAIGN_IN_USE`: a code or an order of another
       * campaign, `details { campaignId, taken }`).
       */
      createCampaign: (input: AccountingCampaignInput) =>
        request<AccountingCampaign>(campaigns, {
          method: "POST",
          body: input,
        }),
      /** `accounting.records` (`404 ACCOUNTING_CAMPAIGN_NOT_FOUND`, and the errors of creating one). */
      updateCampaign: (id: Id, patch: AccountingCampaignPatch) =>
        request<AccountingCampaign>(`${campaigns}/${id}`, {
          method: "PATCH",
          body: patch,
        }),
      /**
       * `accounting.records` (`404 ACCOUNTING_CAMPAIGN_NOT_FOUND`, `409
       * ACCOUNTING_CAMPAIGN_IN_USE`: documents name it, `details
       * { documents }`).
       */
      removeCampaign: (id: Id) =>
        request<void>(`${campaigns}/${id}`, { method: "DELETE" }),
    },

    inventory: {
      /** `accounting.read`. Span (`400 ACCOUNTING_RANGE_INVALID`). */
      overview: (query: AccountingSpanQuery = {}, signal?: AbortSignal) =>
        request<AccountingInventory>(`${base}/inventory`, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. The last 200 inventories, newest first, without their rows; not a cursor list. */
      snapshots: (signal?: AbortSignal) =>
        request<ListResult<AccountingInventorySnapshot>>(snapshots, {
          signal,
        }),
      /** `accounting.read` (`404 ACCOUNTING_ENTRY_NOT_FOUND`). */
      snapshot: (id: Id, signal?: AbortSignal) =>
        request<AccountingInventorySnapshotDetail>(`${snapshots}/${id}`, {
          signal,
        }),
      /** `accounting.records`. Keeps the stock of now with the buying prices of now. */
      takeSnapshot: (input: AccountingInventorySnapshotInput = {}) =>
        request<AccountingInventorySnapshotDetail>(snapshots, {
          method: "POST",
          body: input,
        }),
    },
  };
}
