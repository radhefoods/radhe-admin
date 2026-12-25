import {
  EMAIL_CATEGORIES,
  type ComposedEmailSummary,
  type EmailCategory,
  type EmailMessageStatus,
  type EmailRecipient,
} from "@/lib/api/types";
import { plural } from "@/lib/format/names";

// The words of the email composer (44), and the small rules its pages share.

export const CATEGORY_LABEL: Record<EmailCategory, string> = {
  customer_service: "Customer service",
  transactional: "Transactional",
  marketing: "Marketing",
};

/** What a category means, and what it changes. */
export const CATEGORY_HELP: Record<EmailCategory, string> = {
  customer_service: "An answer or a note to a customer.",
  transactional: "About an order, a payment or a delivery.",
  marketing:
    "News, offers, anything that advertises. It goes only to addresses that asked for news, to each on its own, with an unsubscribe link.",
};

export const CATEGORY_OPTIONS = EMAIL_CATEGORIES.map((value) => ({
  value,
  label: CATEGORY_LABEL[value],
}));

/** What a status of a message says (email-composer.md, section 2). */
export const MESSAGE_STATUS_MEANING: Record<EmailMessageStatus, string> = {
  queued: "Waits to be sent, or is tried again after a failure.",
  sent: "The mail provider took it. Nothing more is known unless the provider reports.",
  delivered: "The mail server of the recipient took it.",
  delayed: "The provider could not hand it over yet and keeps trying.",
  bounced: "The mail server of the recipient refused it.",
  complained: "The recipient marked it as spam.",
  failed: "It was not sent after all attempts, or the provider rejected it.",
  cancelled: "An admin withdrew it while it was queued.",
};

/** Said once where statuses are shown, while the server gets no delivery reports. */
export const NO_DELIVERY_REPORTS =
  "The server gets no delivery reports from the mail provider yet, so the status of an email ends at “Sent”: the provider took it. Whether it arrived or bounced is not known.";

/** A message with this status can be sent again (`POST /notifications/{id}/retry`). */
export const RETRYABLE: readonly EmailMessageStatus[] = ["failed"];

/** `1.2 MB`, `340 KB`, `12 B`. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The name of a recipient, or the address when there is none. */
export function recipientName(recipient: EmailRecipient): string {
  return recipient.customer?.name?.trim() || recipient.email;
}

/** "Anna Schmidt", "Anna Schmidt and 2 more", "Nobody yet". */
export function recipientsLine(recipients: readonly EmailRecipient[]): string {
  const first = recipients[0];
  if (!first) return "Nobody yet";
  const rest = recipients.length - 1;
  return rest > 0
    ? `${recipientName(first)} and ${rest} more`
    : recipientName(first);
}

/** How many emails leave when this one is sent. */
export function messageCount(
  email: Pick<ComposedEmailSummary, "individual" | "to">,
): number {
  return email.individual ? email.to.length : Math.min(1, email.to.length);
}

/** "3 recipients", with the copies named when there are some. */
export function recipientCount(
  email: Pick<ComposedEmailSummary, "to" | "cc" | "bcc">,
): string {
  const copies = email.cc.length + email.bcc.length;
  const to = plural(email.to.length, "recipient");
  return copies > 0 ? `${to} and ${plural(copies, "copy", "copies")}` : to;
}

/** The subject of an email, or the words for one that has none yet. */
export function subjectOf(email: { subject: string }): string {
  return email.subject.trim() || "No subject yet";
}

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether a text reads as one email address. The API decides in the end. */
export function isEmailAddress(text: string): boolean {
  return text.length <= 254 && ADDRESS.test(text);
}

/** The addresses of a typed or pasted text: split at commas, semicolons and spaces. */
export function splitAddresses(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}
