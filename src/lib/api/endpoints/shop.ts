// Sections 4 (customers), 5 (settings) and 6 (legal pages).

import { fileFrom, type ApiFile } from "../files";
import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  CompanyInput,
  CompanySettings,
  CreateLegalDocumentInput,
  CountResult,
  CursorResult,
  Customer,
  CustomerCancellation,
  CustomerQuery,
  CustomerStatusInput,
  DeliveryFeeTier,
  DeliverySettings,
  FooterInput,
  FooterResult,
  Id,
  LegalComparison,
  LegalDocument,
  LegalDocumentList,
  LegalDocumentQuery,
  LegalPage,
  LegalPageInput,
  LegalPageList,
  LegalType,
  Locale,
  PaymentSettings,
  PreparedLegalText,
  PreparedLegalTexts,
  PublishedLegalTexts,
  PaymentsInput,
  ReturnPolicyInput,
  Settings,
  ShippingSettings,
  UpdateLegalDocumentInput,
} from "../types";

export function customersApi({ request }: SessionTransport) {
  const base = "/v1/admin/customers";
  return {
    list: (query: CustomerQuery = {}, signal?: AbortSignal) =>
      request<CursorResult<Customer>>(base, { query: query as Query, signal }),
    count: (query: CustomerQuery = {}, signal?: AbortSignal) =>
      request<CountResult>(`${base}/count`, {
        query: query as Query,
        signal,
      }),
    get: (id: Id, signal?: AbortSignal) =>
      request<{ customer: Customer }>(`${base}/${id}`, { signal }),
    /** Blocks or unblocks the account. */
    setStatus: (id: Id, input: CustomerStatusInput) =>
      request<{ customer: Customer }>(`${base}/${id}/status`, {
        method: "PATCH",
        body: input,
      }),
  };
}

export function settingsApi({ request }: SessionTransport) {
  const base = "/v1/admin/settings";
  return {
    get: (signal?: AbortSignal) => request<Settings>(base, { signal }),
    putDeliveryFee: (tiers: DeliveryFeeTier[]) =>
      request<Pick<Settings, "deliveryFee">>(`${base}/delivery-fee`, {
        method: "PUT",
        body: { tiers },
      }),
    /** The rules of delivery by the box (34): the whole document, every time. */
    putShipping: (rules: ShippingSettings) =>
      request<{ shipping: ShippingSettings }>(`${base}/shipping`, {
        method: "PUT",
        body: rules,
      }),
    putOrderPolicy: (customerCancellation: CustomerCancellation) =>
      request<Pick<Settings, "orderPolicy">>(`${base}/order-policy`, {
        method: "PUT",
        body: { customerCancellation },
      }),
    /** The default method of new orders and the delivery estimate in both languages. */
    putDelivery: (input: DeliverySettings) =>
      request<Pick<Settings, "delivery">>(`${base}/delivery`, {
        method: "PUT",
        body: input,
      }),
    /** The return window and the window for problem reports, in days (0 switches either off). */
    putReturnPolicy: (input: ReturnPolicyInput) =>
      request<Pick<Settings, "returnPolicy">>(`${base}/return-policy`, {
        method: "PUT",
        body: input,
      }),
    putCompany: (input: CompanyInput) =>
      request<{ company: CompanySettings }>(`${base}/company`, {
        method: "PUT",
        body: input,
      }),
    /**
     * What the footer of the shop shows. A part that is left out stays;
     * `company` writes four fields of the company details themselves.
     */
    putFooter: (input: FooterInput) =>
      request<FooterResult>(`${base}/footer`, {
        method: "PUT",
        body: input,
      }),
    /** How long a Stripe payment page stays open. */
    putPayments: (input: PaymentsInput) =>
      request<{ payments: PaymentSettings }>(`${base}/payments`, {
        method: "PUT",
        body: input,
      }),
  };
}

export function legalApi({ request, raw }: SessionTransport) {
  const base = "/v1/admin/legal-documents";
  return {
    /** Every version without its text: the history. */
    list: (query?: LegalDocumentQuery, signal?: AbortSignal) =>
      request<LegalDocumentList>(base, {
        query: {
          type: query?.type,
          status: query?.status,
          state: query?.state,
        },
        signal,
      }),
    /**
     * Two versions of one type, line by line and per language. `from` is
     * read as the earlier one. `400 LEGAL_COMPARE_MISMATCH` for two types.
     */
    compare: (from: Id, to: Id, signal?: AbortSignal) =>
      request<LegalComparison>(`${base}/compare`, {
        query: { from, to },
        signal,
      }),
    /**
     * One version as a Markdown file for the records, with its record at
     * the top. Without `locale` the file has every language the version
     * has. `404 LEGAL_DOCUMENT_NOT_FOUND` when it has no text in the
     * language asked for.
     */
    download: async (id: Id, locale?: Locale): Promise<ApiFile> =>
      fileFrom(await raw(`${base}/${id}/download`, { query: { locale } })),
    /** One page per type, also for a type nobody has written yet. */
    pages: (signal?: AbortSignal) =>
      request<LegalPageList>(`${base}/pages`, { signal }),
    /** Address and search-engine texts of one page, as a whole; no version is created. */
    setPage: (type: LegalType, input: LegalPageInput) =>
      request<{ page: LegalPage }>(`${base}/pages/${type}`, {
        method: "PUT",
        body: input,
      }),
    get: (id: Id, signal?: AbortSignal) =>
      request<{ document: LegalDocument }>(`${base}/${id}`, { signal }),
    create: (input: CreateLegalDocumentInput) =>
      request<{ document: LegalDocument }>(base, {
        method: "POST",
        body: input,
      }),
    update: (id: Id, input: UpdateLegalDocumentInput) =>
      request<{ document: LegalDocument }>(`${base}/${id}`, {
        method: "PATCH",
        body: input,
      }),
    publish: (id: Id) =>
      request<{ document: LegalDocument }>(`${base}/${id}/publish`, {
        method: "POST",
      }),
    remove: (id: Id) => request<void>(`${base}/${id}`, { method: "DELETE" }),
    /** What publishing the prepared texts would do. Writes nothing. */
    prepared: (signal?: AbortSignal) =>
      request<PreparedLegalTexts>(`${base}/prepared`, { signal }),
    /** One prepared page with its texts. `400` for a name that is no page. */
    preparedText: (type: LegalType, signal?: AbortSignal) =>
      request<{ page: PreparedLegalText }>(`${base}/prepared/${type}`, {
        signal,
      }),
    /**
     * Publishes every prepared page that is not live already, each as a new
     * version. No body. `409 LEGAL_TEXTS_NOT_READY` publishes nothing.
     */
    publishPrepared: () =>
      request<PublishedLegalTexts>(`${base}/prepared/publish`, {
        method: "POST",
      }),
  };
}
