// Section 40: billing and accounting (docs/reference/backend/billing.md).
// Reading needs `billing.read`, every change `billing.manage`.
//
// A call that changes one document answers the whole document object, so
// the page shows the answer and asks nothing again. Files (the PDF, the
// XRechnung, the exports, a receipt) come as the raw answer with the name
// of the API.

import { fileFrom, type ApiFile } from "../files";
import { pdfBlob, type Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  BillingAuditEntry,
  BillingAuditFilters,
  BillingCancelInput,
  BillingCancellationInvoiceResult,
  BillingContact,
  BillingContactFilters,
  BillingContactInput,
  BillingContactLookupRow,
  BillingConvertInput,
  BillingCorrectInput,
  BillingCsvQuery,
  BillingDashboard,
  BillingDashboardQuery,
  BillingDatevPreview,
  BillingDocumentFilters,
  BillingDocumentInput,
  BillingDocumentResult,
  BillingDocumentRow,
  BillingEInvoiceResult,
  BillingEntry,
  BillingEntryFilters,
  BillingEntryInput,
  BillingEntryPaymentInput,
  BillingEntryResult,
  BillingEur,
  BillingFile,
  BillingFromQuotationInput,
  BillingInvoiceCheck,
  BillingInvoiceCheckQuery,
  BillingIssueInput,
  BillingNumbering,
  BillingOss,
  BillingOssQuery,
  BillingPaymentInput,
  BillingPreview,
  BillingPreviewInput,
  BillingProductQuery,
  BillingProductRow,
  BillingQuoteStatusInput,
  BillingRangeQuery,
  BillingRegisterFilters,
  BillingRegisterPage,
  BillingReminderInput,
  BillingReopenInput,
  BillingSendInput,
  BillingSettingsInput,
  BillingSettingsResult,
  BillingShopOrderFilters,
  BillingShopOrdersPage,
  BillingThresholds,
  BillingVatIdCheckInput,
  BillingVatPeriods,
  BillingVatReturn,
  BillingVoidInput,
  BillingYearQuery,
  Id,
  PageResult,
} from "../types";

type Progress = (fraction: number) => void;

/** The API reads the file from the field `file`. */
function oneFile(file: File): FormData {
  const formData = new FormData();
  formData.append("file", file);
  return formData;
}

export function billingApi({ request, raw, upload }: SessionTransport) {
  const base = "/v1/admin/billing";
  const documents = `${base}/documents`;
  const entries = `${base}/entries`;
  const contacts = `${base}/contacts`;

  const post = <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body });

  const file = async (
    path: string,
    query?: Query,
    signal?: AbortSignal,
  ): Promise<ApiFile> => fileFrom(await raw(path, { query, signal }));

  return {
    // ---- Settings ------------------------------------------------------------
    settings: (signal?: AbortSignal) =>
      request<BillingSettingsResult>(`${base}/settings`, { signal }),
    /** The whole settings object; a wrong field is named by its dotted path. */
    saveSettings: (input: BillingSettingsInput) =>
      request<BillingSettingsResult>(`${base}/settings`, {
        method: "PUT",
        body: input,
      }),

    // ---- Contacts ------------------------------------------------------------
    contacts: (filters: BillingContactFilters = {}, signal?: AbortSignal) =>
      request<PageResult<BillingContact>>(contacts, {
        query: filters as Query,
        signal,
      }),
    /** Contacts of billing first, then customers of the webshop. */
    lookupContacts: (q: string, signal?: AbortSignal) =>
      request<BillingContactLookupRow[]>(`${contacts}/lookup`, {
        query: { q },
        signal,
      }),
    contact: (id: Id, signal?: AbortSignal) =>
      request<BillingContact>(`${contacts}/${id}`, { signal }),
    createContact: (input: BillingContactInput) =>
      post<BillingContact>(contacts, input),
    updateContact: (id: Id, input: BillingContactInput) =>
      request<BillingContact>(`${contacts}/${id}`, {
        method: "PUT",
        body: input,
      }),
    archiveContact: (id: Id) =>
      post<BillingContact>(`${contacts}/${id}/archive`),
    restoreContact: (id: Id) =>
      post<BillingContact>(`${contacts}/${id}/restore`),
    /** Asks the EU about the VAT id, or records a confirmation by hand. */
    checkVatId: (id: Id, input: BillingVatIdCheckInput = {}) =>
      post<BillingContact>(`${contacts}/${id}/vat-id-check`, input),

    // ---- Documents -----------------------------------------------------------
    documents: (filters: BillingDocumentFilters = {}, signal?: AbortSignal) =>
      request<PageResult<BillingDocumentRow>>(documents, {
        query: filters as Query,
        signal,
      }),
    /** Rows to pick a line from: the webshop at its price, wholesale without one. */
    lookupProducts: (query: BillingProductQuery, signal?: AbortSignal) =>
      request<BillingProductRow[]>(`${documents}/products`, {
        query: query as unknown as Query,
        signal,
      }),
    /** The bill of what the form holds. Nothing is stored. */
    preview: (input: BillingPreviewInput, signal?: AbortSignal) =>
      request<BillingPreview>(`${documents}/preview`, {
        method: "POST",
        body: input,
        signal,
      }),
    document: (id: Id, signal?: AbortSignal) =>
      request<BillingDocumentResult>(`${documents}/${id}`, { signal }),
    /** With `issue: true` the document is issued in the same request, or nothing is created. */
    createDocument: (input: BillingDocumentInput) =>
      post<BillingDocumentResult>(documents, input),
    /** A draft from a priced request of the wholesale site. */
    documentFromQuotation: (
      quotationId: Id,
      input: BillingFromQuotationInput = {},
    ) =>
      post<BillingDocumentResult>(
        `${documents}/from-quotation/${quotationId}`,
        input,
      ),
    /** A draft only (`409 BILLING_DOCUMENT_LOCKED`). */
    updateDocument: (id: Id, input: BillingDocumentInput) =>
      request<BillingDocumentResult>(`${documents}/${id}`, {
        method: "PUT",
        body: input,
      }),
    /** A draft only. */
    removeDocument: (id: Id) =>
      request<void>(`${documents}/${id}`, { method: "DELETE" }),
    issueDocument: (id: Id, input: BillingIssueInput = {}) =>
      post<BillingDocumentResult>(`${documents}/${id}/issue`, input),
    /** The answer is the new draft. */
    convertDocument: (id: Id, input: BillingConvertInput) =>
      post<BillingDocumentResult>(`${documents}/${id}/convert`, input),
    setQuoteStatus: (id: Id, input: BillingQuoteStatusInput) =>
      post<BillingDocumentResult>(`${documents}/${id}/status`, input),
    /** The answer is the cancellation invoice. */
    cancelDocument: (id: Id, input: BillingCancelInput) =>
      post<BillingDocumentResult>(`${documents}/${id}/cancel`, input),
    /** The answer is the invoice correction. */
    correctDocument: (id: Id, input: BillingCorrectInput) =>
      post<BillingDocumentResult>(`${documents}/${id}/correct`, input),
    recordPayment: (id: Id, input: BillingPaymentInput) =>
      post<BillingDocumentResult>(`${documents}/${id}/payments`, input),
    voidPayment: (paymentId: Id, input: BillingVoidInput) =>
      post<BillingDocumentResult>(
        `${documents}/payments/${paymentId}/void`,
        input,
      ),
    writeReminder: (id: Id, input: BillingReminderInput = {}) =>
      post<BillingDocumentResult>(`${documents}/${id}/reminders`, input),
    sendDocument: (id: Id, input: BillingSendInput = {}) =>
      post<BillingDocumentResult>(`${documents}/${id}/send`, input),
    /** The PDF; for a business customer it carries the invoice as XML (ZUGFeRD). */
    documentPdf: async (id: Id, signal?: AbortSignal): Promise<Blob> =>
      pdfBlob(await raw(`${documents}/${id}/pdf`, { signal })),
    reminderPdf: async (
      id: Id,
      level: number,
      signal?: AbortSignal,
    ): Promise<Blob> =>
      pdfBlob(
        await raw(`${documents}/${id}/reminders/${level}/pdf`, { signal }),
      ),
    /** The XRechnung (`409 BILLING_DOCUMENT_INCOMPLETE` names what it lacks). */
    documentXml: (id: Id, signal?: AbortSignal) =>
      file(`${documents}/${id}/xml`, undefined, signal),

    // ---- Expenses and other income -------------------------------------------
    entries: (filters: BillingEntryFilters = {}, signal?: AbortSignal) =>
      request<PageResult<BillingEntry>>(entries, {
        query: filters as Query,
        signal,
      }),
    entry: (id: Id, signal?: AbortSignal) =>
      request<BillingEntryResult>(`${entries}/${id}`, { signal }),
    createEntry: (input: BillingEntryInput) =>
      post<BillingEntryResult>(entries, input),
    updateEntry: (id: Id, input: BillingEntryInput) =>
      request<BillingEntryResult>(`${entries}/${id}`, {
        method: "PUT",
        body: input,
      }),
    voidEntry: (id: Id, input: BillingVoidInput) =>
      post<BillingEntryResult>(`${entries}/${id}/void`, input),
    recordEntryPayment: (id: Id, input: BillingEntryPaymentInput) =>
      post<BillingEntryResult>(`${entries}/${id}/payments`, input),
    voidEntryPayment: (id: Id, paymentId: Id, input: BillingVoidInput) =>
      post<BillingEntryResult>(
        `${entries}/${id}/payments/${paymentId}/void`,
        input,
      ),
    /** Reads an electronic invoice: the form filled in as far as it says. */
    readEInvoice: (picked: File, onProgress?: Progress, signal?: AbortSignal) =>
      upload<BillingEInvoiceResult>(`${entries}/e-invoice`, {
        method: "POST",
        formData: oneFile(picked),
        onProgress,
        signal,
      }),

    // ---- Receipts and the archive ----------------------------------------------
    uploadFile: (picked: File, onProgress?: Progress, signal?: AbortSignal) =>
      upload<BillingFile>(`${base}/files`, {
        method: "POST",
        formData: oneFile(picked),
        onProgress,
        signal,
      }),
    file: (id: Id, signal?: AbortSignal) =>
      file(`${base}/files/${id}`, undefined, signal),
    /** Refused while the file must be kept (`409 BILLING_RETENTION_ACTIVE`). */
    removeFile: (id: Id) =>
      request<void>(`${base}/files/${id}`, { method: "DELETE" }),

    // ---- Dashboard, VAT return, reports ------------------------------------------
    dashboard: (query: BillingDashboardQuery = {}, signal?: AbortSignal) =>
      request<BillingDashboard>(`${base}/dashboard`, {
        query: query as Query,
        signal,
      }),
    vatReturns: (query: BillingYearQuery = {}, signal?: AbortSignal) =>
      request<BillingVatPeriods>(`${base}/vat-returns`, {
        query: query as Query,
        signal,
      }),
    vatReturn: (period: string, signal?: AbortSignal) =>
      request<BillingVatReturn>(
        `${base}/vat-returns/${encodeURIComponent(period)}`,
        { signal },
      ),
    fileVatReturn: (period: string) =>
      post<BillingVatReturn>(
        `${base}/vat-returns/${encodeURIComponent(period)}/file`,
      ),
    reopenVatReturn: (period: string, input: BillingReopenInput) =>
      post<BillingVatReturn>(
        `${base}/vat-returns/${encodeURIComponent(period)}/reopen`,
        input,
      ),
    eur: (query: BillingRangeQuery, signal?: AbortSignal) =>
      request<BillingEur>(`${base}/reports/eur`, {
        query: query as unknown as Query,
        signal,
      }),
    oss: (query: BillingOssQuery = {}, signal?: AbortSignal) =>
      request<BillingOss>(`${base}/reports/oss`, {
        query: query as Query,
        signal,
      }),
    thresholds: (query: BillingYearQuery = {}, signal?: AbortSignal) =>
      request<BillingThresholds>(`${base}/reports/thresholds`, {
        query: query as Query,
        signal,
      }),
    exportCsv: (query: BillingCsvQuery, signal?: AbortSignal) =>
      file(`${base}/exports/csv`, query as unknown as Query, signal),
    datevPreview: (query: BillingRangeQuery, signal?: AbortSignal) =>
      request<BillingDatevPreview>(`${base}/exports/datev/preview`, {
        query: query as unknown as Query,
        signal,
      }),
    exportDatev: (query: BillingRangeQuery, signal?: AbortSignal) =>
      file(`${base}/exports/datev`, query as unknown as Query, signal),

    // ---- Register ------------------------------------------------------------------
    register: (filters: BillingRegisterFilters = {}, signal?: AbortSignal) =>
      request<BillingRegisterPage>(`${base}/register`, {
        query: filters as Query,
        signal,
      }),
    numbering: (query: BillingYearQuery = {}, signal?: AbortSignal) =>
      request<BillingNumbering>(`${base}/register/numbering`, {
        query: query as Query,
        signal,
      }),

    // ---- The webshop in the books ------------------------------------------------------
    shopOrders: (filters: BillingShopOrderFilters = {}, signal?: AbortSignal) =>
      request<BillingShopOrdersPage>(`${base}/shop/orders`, {
        query: filters as Query,
        signal,
      }),
    /** For an order cancelled before 2026-12-17 that has no cancellation invoice yet. */
    issueShopCancellationInvoice: (orderId: Id) =>
      post<BillingCancellationInvoiceResult>(
        `${base}/shop/orders/${orderId}/cancellation-invoice`,
      ),
    invoiceCheck: (
      query: BillingInvoiceCheckQuery = {},
      signal?: AbortSignal,
    ) =>
      request<BillingInvoiceCheck>(`${base}/shop/invoice-check`, {
        query: query as Query,
        signal,
      }),

    // ---- Audit log -----------------------------------------------------------------------
    audit: (filters: BillingAuditFilters = {}, signal?: AbortSignal) =>
      request<PageResult<BillingAuditEntry>>(`${base}/audit`, {
        query: filters as Query,
        signal,
      }),
  };
}
