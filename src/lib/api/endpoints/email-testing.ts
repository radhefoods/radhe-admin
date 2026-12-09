// Section 37: email testing. TEMPORARY: deleted together with
// src/features/email-testing once the design of the emails is chosen.

import type {
  EmailTestChoice,
  EmailTestOptions,
  EmailTestPreview,
  EmailTestSendInput,
  EmailTestSendResult,
} from "../../../features/email-testing/types";
import type { SessionTransport } from "../session";

export function emailTestingApi({ request }: SessionTransport) {
  const base = "/v1/admin/email-testing";
  return {
    /** The types, the designs, the languages and the mail service of the server. */
    options: (signal?: AbortSignal) =>
      request<EmailTestOptions>(`${base}/options`, { signal }),
    /** The email as a page, without sending it. 60 per minute. */
    preview: (choice: EmailTestChoice) =>
      request<EmailTestPreview>(`${base}/preview`, {
        method: "POST",
        body: choice,
      }),
    /**
     * Sends the test email. `200` whether or not the mail service took it:
     * `status` says which. 10 per minute (`429 RATE_LIMITED`).
     */
    send: (input: EmailTestSendInput) =>
      request<EmailTestSendResult>(`${base}/send`, {
        method: "POST",
        body: input,
      }),
  };
}
