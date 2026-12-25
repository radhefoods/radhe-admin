// Section 44: the email composer. Drafts, the history of what was sent,
// the files and pictures of an email, and the senders and the signature.

import { fileFrom, type ApiFile } from "../files";
import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  ComposedEmail,
  ComposedEmailInput,
  ComposedEmailSummary,
  CountResult,
  CursorResult,
  EmailComposerSettings,
  EmailComposerSettingsInput,
  EmailFilters,
  EmailImage,
  EmailPreview,
  EmailQuery,
  EmailTestResult,
  Id,
} from "../types";

type Progress = (fraction: number) => void;

export function emailsApi({ request, raw, upload }: SessionTransport) {
  const base = "/v1/admin/emails";
  return {
    /** The senders, the signature and the limits. Needs `notifications.read`. */
    settings: (signal?: AbortSignal) =>
      request<{ settings: EmailComposerSettings }>(`${base}/settings`, {
        signal,
      }),
    /**
     * The whole setting at once; needs `settings.manage`.
     * `400 EMAIL_SENDER_INVALID`: another domain, an address twice, a
     * default that is not an active sender.
     */
    putSettings: (input: EmailComposerSettingsInput) =>
      request<{ settings: EmailComposerSettings }>(`${base}/settings`, {
        method: "PUT",
        body: input,
      }),
    /** Drafts and sent emails, newest first unless sorted. */
    list: (query: EmailQuery = {}, signal?: AbortSignal) =>
      request<CursorResult<ComposedEmailSummary>>(base, {
        query: query as Query,
        signal,
      }),
    count: (query: EmailFilters = {}, signal?: AbortSignal) =>
      request<CountResult>(`${base}/count`, {
        query: query as Query,
        signal,
      }),
    /** Starts a draft. `400 EMAIL_RECIPIENT_INVALID`, `400 EMAIL_SENDER_INVALID`. */
    create: (input: ComposedEmailInput = {}) =>
      request<{ email: ComposedEmail }>(base, { method: "POST", body: input }),
    /** `404 EMAIL_NOT_FOUND`. */
    get: (id: Id, signal?: AbortSignal) =>
      request<{ email: ComposedEmail }>(`${base}/${id}`, { signal }),
    /** Only what is sent changes. `409 EMAIL_NOT_DRAFT` for a sent email. */
    update: (id: Id, input: ComposedEmailInput) =>
      request<{ email: ComposedEmail }>(`${base}/${id}`, {
        method: "PATCH",
        body: input,
      }),
    /** Discards a draft with its files. `409 EMAIL_NOT_DRAFT`. */
    discard: (id: Id) => request<void>(`${base}/${id}`, { method: "DELETE" }),
    /** The finished email, as its readers get it. Nothing is sent. */
    preview: (id: Id, signal?: AbortSignal) =>
      request<{ preview: EmailPreview }>(`${base}/${id}/preview`, { signal }),
    /**
     * Attaches files (field `files`). `400 EMAIL_FILE_INVALID` names what
     * was refused; nothing of the request is kept then. `413` for one file
     * above the upload limit of the server.
     */
    attach: (
      id: Id,
      files: readonly File[],
      onProgress?: Progress,
      signal?: AbortSignal,
    ) => {
      const formData = new FormData();
      for (const file of files) formData.append("files", file);
      return upload<{ email: ComposedEmail }>(`${base}/${id}/attachments`, {
        method: "POST",
        formData,
        onProgress,
        signal,
      });
    },
    /** A file of a draft or of a sent email. `404 EMAIL_FILE_NOT_FOUND`. */
    attachment: async (
      id: Id,
      attachmentId: Id,
      signal?: AbortSignal,
    ): Promise<ApiFile> =>
      fileFrom(
        await raw(`${base}/${id}/attachments/${attachmentId}`, { signal }),
      ),
    detach: (id: Id, attachmentId: Id) =>
      request<{ email: ComposedEmail }>(
        `${base}/${id}/attachments/${attachmentId}`,
        { method: "DELETE" },
      ),
    /**
     * A picture for the text (field `file`: JPEG, PNG or WebP). Its `url`
     * is the `src` of an `<img>` in the body; no other picture stays.
     */
    addImage: (
      id: Id,
      file: File,
      onProgress?: Progress,
      signal?: AbortSignal,
    ) => {
      const formData = new FormData();
      formData.append("file", file);
      return upload<{ image: EmailImage }>(`${base}/${id}/images`, {
        method: "POST",
        formData,
        onProgress,
        signal,
      });
    },
    /**
     * Sends the email to one address at once, outside the queue. Without
     * `to`: the address of the admin who asks. `503 EMAIL_TEST_FAILED`
     * carries the reason of the mail provider. 10 per minute.
     */
    test: (id: Id, to?: string) =>
      request<{ test: EmailTestResult }>(`${base}/${id}/test`, {
        method: "POST",
        body: to ? { to } : {},
      }),
    /**
     * Fixes the email and queues it. `409 EMAIL_NOT_READY`
     * (`details.problems`), `409 EMAIL_MARKETING_CONSENT_MISSING`
     * (`details.addresses`), `409 EMAIL_NOT_DRAFT`, `409 CONFLICT` (changed
     * in the same moment), `503 SERVICE_UNAVAILABLE` (still a draft).
     */
    send: (id: Id) =>
      request<{ email: ComposedEmail }>(`${base}/${id}/send`, {
        method: "POST",
      }),
  };
}
