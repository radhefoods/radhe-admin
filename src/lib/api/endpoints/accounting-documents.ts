// Section 38: Tax & Accounting, Invoices & Documents
// (docs/reference/backend/tax-accounting.md, section 5). Every call can
// also answer `403 ACCOUNTING_ACCESS_DENIED` (neither the owner nor a tax
// adviser) and `403 ADMIN_PERMISSION_DENIED`. Every step on one document
// answers the whole document, not wrapped in anything.

import { fileFrom, type ApiFile } from "../files";
import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  AccountingDocument,
  AccountingDocumentApproveInput,
  AccountingDocumentClassificationInput,
  AccountingDocumentCommentInput,
  AccountingDocumentCounts,
  AccountingDocumentDetail,
  AccountingDocumentManualInput,
  AccountingDocumentNoteInput,
  AccountingDocumentQuery,
  AccountingDocumentUpdateInput,
  AccountingDocumentUploadInput,
} from "../types/accounting-documents";
import type { CursorResult, Id, ListResult } from "../types/common";

type Progress = (fraction: number) => void;

export function accountingDocumentsApi({
  request,
  raw,
  upload,
}: SessionTransport) {
  const base = "/v1/admin/accounting/documents";
  return {
    documents: {
      /** `accounting.read`. Newest first; `limit` 1 to 100 (25 when left out). A `sort` field the list does not know: `400 VALIDATION_FAILED`. */
      list: (query: AccountingDocumentQuery = {}, signal?: AbortSignal) =>
        request<CursorResult<AccountingDocument>>(base, {
          query: query as Query,
          signal,
        }),
      /** `accounting.read`. The badges: all documents, whatever the list is filtered by. */
      counts: (signal?: AbortSignal) =>
        request<AccountingDocumentCounts>(`${base}/counts`, { signal }),
      /** `accounting.read` (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`). */
      get: (id: Id, signal?: AbortSignal) =>
        request<AccountingDocumentDetail>(`${base}/${id}`, { signal }),
      /**
       * `accounting.read`. The file as it was uploaded
       * (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `404 ACCOUNTING_DOCUMENT_FILE_MISSING`,
       * `503 STORAGE_UNAVAILABLE`). `download` asks for `attachment` in place
       * of `inline`; the bytes are the same. XML arrives as
       * `text/plain; charset=utf-8`. The API does not expose
       * `Content-Disposition` to another origin, so `filename` is `null` in
       * the browser: the name is `file.name` of the document.
       */
      file: async (
        id: Id,
        download = false,
        signal?: AbortSignal,
      ): Promise<ApiFile> =>
        fileFrom(
          await raw(`${base}/${id}/file`, {
            query: { download: download ? true : undefined },
            headers: { Accept: "*/*" },
            signal,
          }),
        ),
      /**
       * `accounting.upload`. Taken whole or not at all; each file becomes a
       * document that is read at once and answered as a row of the list
       * (`400 ACCOUNTING_DOCUMENT_FILE_MISSING` without a file,
       * `400 ACCOUNTING_DOCUMENT_FILE_INVALID`, `413 FILE_TOO_LARGE` above
       * 15 MB, `400 BAD_REQUEST` above 20 files,
       * `404 ACCOUNTING_CATEGORY_NOT_FOUND`, `404 ACCOUNTING_SUBCATEGORY_NOT_FOUND`,
       * `409 ACCOUNTING_CATEGORY_INACTIVE`, `404 ACCOUNTING_CAMPAIGN_NOT_FOUND`).
       */
      upload: (
        input: AccountingDocumentUploadInput,
        onProgress?: Progress,
        signal?: AbortSignal,
      ) => {
        const form = new FormData();
        form.append("categoryId", input.categoryId);
        if (input.subcategoryId) {
          form.append("subcategoryId", input.subcategoryId);
        }
        if (input.campaignId) form.append("campaignId", input.campaignId);
        if (input.kind) form.append("kind", input.kind);
        for (const file of input.files) form.append("files", file);
        return upload<ListResult<AccountingDocument>>(base, {
          method: "POST",
          formData: form,
          onProgress,
          signal,
        });
      },
      /**
       * `accounting.records`. A record entered by hand; it waits in
       * `pending_review` (`400 VALIDATION_FAILED` for an incoming record
       * without a category, and the category and campaign errors of an upload).
       */
      createManual: (input: AccountingDocumentManualInput) =>
        request<AccountingDocumentDetail>(`${base}/manual`, {
          method: "POST",
          body: input,
        }),
      /**
       * `accounting.correct`. Corrects the fields of a document that is not
       * approved (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`,
       * `409 ACCOUNTING_DOCUMENT_STATUS_INVALID` when approved, and the
       * category and campaign errors for a line).
       */
      update: (id: Id, input: AccountingDocumentUpdateInput) =>
        request<AccountingDocumentDetail>(`${base}/${id}`, {
          method: "PATCH",
          body: input,
        }),
      /**
       * `accounting.classify`. Files the document or single lines elsewhere
       * (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `409 ACCOUNTING_DOCUMENT_STATUS_INVALID`
       * when approved, `400 VALIDATION_FAILED` for a line the document does
       * not have or a subcategory without a category,
       * `404 ACCOUNTING_CATEGORY_NOT_FOUND`, `404 ACCOUNTING_SUBCATEGORY_NOT_FOUND`,
       * `409 ACCOUNTING_CATEGORY_INACTIVE`, `404 ACCOUNTING_CAMPAIGN_NOT_FOUND`).
       */
      classify: (id: Id, input: AccountingDocumentClassificationInput) =>
        request<AccountingDocumentDetail>(`${base}/${id}/classification`, {
          method: "PUT",
          body: input,
        }),
      /**
       * `accounting.upload`. Adds the paper to a record that has none. A
       * file that is there is never replaced
       * (`409 ACCOUNTING_DOCUMENT_STATUS_INVALID`); the new file is stored,
       * not read (`400 ACCOUNTING_DOCUMENT_FILE_MISSING`,
       * `400 ACCOUNTING_DOCUMENT_FILE_INVALID`, `413 FILE_TOO_LARGE`,
       * `404 ACCOUNTING_DOCUMENT_NOT_FOUND`).
       */
      replaceFile: (
        id: Id,
        file: File,
        onProgress?: Progress,
        signal?: AbortSignal,
      ) => {
        const form = new FormData();
        form.append("file", file);
        return upload<AccountingDocumentDetail>(`${base}/${id}/file`, {
          method: "POST",
          formData: form,
          onProgress,
          signal,
        });
      },
      /**
       * `accounting.correct`. Reads the file again; the values go into
       * `data` only when nobody corrected the document yet
       * (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `409 ACCOUNTING_DOCUMENT_STATUS_INVALID`
       * when approved, `409 ACCOUNTING_DOCUMENT_FILE_MISSING`,
       * `503 STORAGE_UNAVAILABLE`).
       */
      extract: (id: Id) =>
        request<AccountingDocumentDetail>(`${base}/${id}/extract`, {
          method: "POST",
        }),
      /** `accounting.correct`. Sends it back with the reason (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `409 ACCOUNTING_DOCUMENT_STATUS_INVALID` when approved). */
      needsCorrection: (id: Id, input: AccountingDocumentNoteInput) =>
        request<AccountingDocumentDetail>(`${base}/${id}/needs-correction`, {
          method: "POST",
          body: input,
        }),
      /**
       * `accounting.approve`. Writes the lines into the books
       * (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `409 ACCOUNTING_DOCUMENT_STATUS_INVALID`
       * when approved already, `400 ACCOUNTING_DOCUMENT_INVALID` with
       * `details.issues`, `409 ACCOUNTING_DOCUMENT_DUPLICATE` with the other
       * document until `acceptDuplicate` is sent).
       */
      approve: (id: Id, input: AccountingDocumentApproveInput = {}) =>
        request<AccountingDocumentDetail>(`${base}/${id}/approve`, {
          method: "POST",
          body: input,
        }),
      /**
       * `accounting.edit`. Takes an approved document out of the books
       * (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `409 ACCOUNTING_DOCUMENT_STATUS_INVALID`
       * when not approved, `409 ACCOUNTING_DOCUMENT_HAS_PAYMENTS` with
       * `details.transactions`, `409 ACCOUNTING_PERIOD_CLOSED` with
       * `details.months`).
       */
      reopen: (id: Id, input: AccountingDocumentNoteInput) =>
        request<AccountingDocumentDetail>(`${base}/${id}/reopen`, {
          method: "POST",
          body: input,
        }),
      /** `accounting.comment`. A note, or a request that stays open until resolved; in any status (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`). */
      comment: (id: Id, input: AccountingDocumentCommentInput) =>
        request<AccountingDocumentDetail>(`${base}/${id}/comments`, {
          method: "POST",
          body: input,
        }),
      /** `accounting.comment`. Marks it as dealt with; a second time changes nothing (`404 ACCOUNTING_DOCUMENT_NOT_FOUND` for the document and for the comment). */
      resolveComment: (id: Id, commentId: Id) =>
        request<AccountingDocumentDetail>(
          `${base}/${id}/comments/${commentId}/resolve`,
          { method: "POST" },
        ),
      /** `accounting.edit`. Only a document that never was approved; answers 204 (`404 ACCOUNTING_DOCUMENT_NOT_FOUND`, `409 ACCOUNTING_DOCUMENT_STATUS_INVALID`). */
      remove: (id: Id) => request<void>(`${base}/${id}`, { method: "DELETE" }),
      /**
       * `accounting.export`. The files of 1 to 200 documents as one ZIP,
       * each named by the reference of its document. A document without a
       * file, or an id that names none, is left out without an error
       * (`400 VALIDATION_FAILED`, `503 STORAGE_UNAVAILABLE`). `filename` is
       * `null` in the browser, as for `file`; the API names it
       * `documents.zip`.
       */
      download: async (
        ids: readonly Id[],
        signal?: AbortSignal,
      ): Promise<ApiFile> =>
        fileFrom(
          await raw(`${base}/download`, {
            method: "POST",
            body: { ids },
            headers: { Accept: "application/zip" },
            signal,
          }),
        ),
    },
  };
}
