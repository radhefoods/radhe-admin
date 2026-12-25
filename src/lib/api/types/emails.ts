// Section 44: the email composer. An admin writes an email to customers or
// to any address; the API adds the look of the shop's emails, the signature
// and the foot. An email is a draft until it is sent; then it is the
// history. Every message that leaves is a notification of the type
// `composed_email` (13).

import type {
  AdminRef,
  CursorQuery,
  CustomerRef,
  Id,
  IsoDateTime,
  Locale,
  SortParam,
} from "./common";
import type { NotificationDelivery } from "./notifications";

export const EMAIL_STATUSES = ["draft", "sent"] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/**
 * What an email is, decided by the admin. `marketing` needs consent, goes
 * to each address on its own, has no copies and carries an unsubscribe link.
 */
export const EMAIL_CATEGORIES = [
  "customer_service",
  "transactional",
  "marketing",
] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

/**
 * What became of one message of an email, and of the email as a whole
 * (`delivery.status`). `delivered`, `delayed`, `bounced` and `complained`
 * exist only on a server with delivery reports (`deliveryReports`).
 */
export const EMAIL_MESSAGE_STATUSES = [
  "queued",
  "sent",
  "delivered",
  "delayed",
  "bounced",
  "complained",
  "failed",
  "cancelled",
] as const;
export type EmailMessageStatus = (typeof EMAIL_MESSAGE_STATUSES)[number];

/** What stops a draft from being sent. */
export const EMAIL_PROBLEM_CODES = [
  "sender",
  "recipient",
  "subject",
  "body",
  "copies",
  "consent",
] as const;
export type EmailProblemCode = (typeof EMAIL_PROBLEM_CODES)[number];

export interface EmailProblem {
  code: EmailProblemCode;
  /** In the words of the API. */
  message: string;
  /** With `consent`: the addresses that did not ask for news. */
  addresses?: string[];
}

/** Who an email is from, as it leaves. */
export interface EmailFrom {
  name: string;
  address: string;
  /** Where answers go; `null`: to the address itself. */
  replyTo: string | null;
}

export interface EmailRecipient {
  email: string;
  /** The customer of the address, for a link to the profile. */
  customer: CustomerRef | null;
}

/** An address of `to` in the detail of an email. */
export interface EmailToRecipient extends EmailRecipient {
  /**
   * A marketing draft: whether the address asked for news. `null` for
   * every other email, which says nothing about consent.
   */
  marketingConsent: boolean | null;
}

export interface EmailAttachment {
  id: Id;
  name: string;
  contentType: string;
  /** Bytes. */
  size: number;
}

/** A picture uploaded for the text; `url` is the `src` to write into the body. */
export interface EmailImage {
  id: Id;
  url: string;
  width: number;
  height: number;
}

/** How the sending of an email went, over all its messages. */
export interface EmailDelivery {
  /** The status that asks for attention first. */
  status: EmailMessageStatus;
  messages: number;
  counts: Record<EmailMessageStatus, number>;
}

/** One email that left. `id` is the id of its notification (13). */
export interface EmailMessage {
  id: Id;
  /** One address, or several separated by commas when one email went to all. */
  to: string;
  cc: string[];
  bcc: string[];
  status: EmailMessageStatus;
  attempts: number;
  sentAt: IsoDateTime | null;
  /** What the provider reported after it took the message; `null`: nothing. */
  delivery: NotificationDelivery | null;
  /** Why it failed or was withdrawn. */
  error: string | null;
}

/** An email in the list: everything but its text. */
export interface ComposedEmailSummary {
  id: Id;
  status: EmailStatus;
  category: EmailCategory;
  locale: Locale;
  /** `default` is the sender of the server. */
  senderId: string;
  /**
   * Fixed for a sent email. A draft: the chosen sender as the settings
   * have it now, `null` when it was removed or switched off.
   */
  from: EmailFrom | null;
  to: EmailRecipient[];
  cc: EmailRecipient[];
  bcc: EmailRecipient[];
  /** One email per address of `to`; always `true` for `marketing`. */
  individual: boolean;
  subject: string;
  attachments: EmailAttachment[];
  /** `null` for a draft. */
  delivery: EmailDelivery | null;
  createdBy: AdminRef | null;
  updatedBy: AdminRef | null;
  sentBy: AdminRef | null;
  sentAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface EmailSignature {
  enabled: boolean;
  /** The lines the email ends with; `null`: none are set. */
  text: string | null;
  /** Written for this email only. */
  custom: boolean;
}

/** One email with its text, its pictures and its messages. */
export interface ComposedEmail extends Omit<ComposedEmailSummary, "to"> {
  to: EmailToRecipient[];
  /** Cleaned HTML, as the editor gets it back. */
  body: string;
  signature: EmailSignature;
  images: EmailImage[];
  /** A draft: what is missing before it can be sent. Empty: it can be sent. */
  problems: EmailProblem[];
  /** One entry per email that left. Empty for a draft. */
  messages: EmailMessage[];
}

/** A customer of the shop, or an address typed in. */
export type EmailRecipientInput = { customerId: Id } | { email: string };

/**
 * `POST /emails` and `PATCH /emails/{id}`: every field optional. Only what
 * is sent changes; a list that is sent replaces the list.
 */
export interface ComposedEmailInput {
  senderId?: string;
  category?: EmailCategory;
  locale?: Locale;
  /** At most 50. */
  to?: EmailRecipientInput[];
  /** At most 10 each. */
  cc?: EmailRecipientInput[];
  bcc?: EmailRecipientInput[];
  individual?: boolean;
  /** At most 200 characters. */
  subject?: string;
  /** HTML of the editor, at most 100,000 characters. */
  body?: string;
  signature?: {
    enabled?: boolean;
    /** At most 1000 characters; `null`: back to the signature of the settings. */
    text?: string | null;
  };
}

export const EMAIL_SORT_FIELDS = ["createdAt", "updatedAt", "sentAt"] as const;
export type EmailSortField = (typeof EMAIL_SORT_FIELDS)[number];

export interface EmailFilters {
  status?: EmailStatus;
  category?: EmailCategory;
  /** The emails to one customer: in `to`, `cc` or `bcc`. */
  customerId?: Id;
  /** The emails to one address, copies included. */
  email?: string;
  /** Words of the subject, or an address (at most 100 characters). */
  q?: string;
}

export interface EmailQuery extends EmailFilters, CursorQuery {
  /** Default: newest first. */
  sort?: SortParam<EmailSortField>;
}

/** The finished email: `html` is ready for a frame, `text` is its plain twin. */
export interface EmailPreview {
  subject: string;
  html: string;
  text: string;
}

export interface EmailTestResult {
  /** The address the test went to. */
  to: string;
  messageId: string | null;
}

// --- Settings ---------------------------------------------------------------

export const EMAIL_SENDER_VERIFICATIONS = [
  "verified",
  "not_verified",
  "unknown",
] as const;
/** What the mail provider knows of an address; `unknown`: it cannot be asked. */
export type EmailSenderVerification =
  (typeof EMAIL_SENDER_VERIFICATIONS)[number];

export interface EmailSender {
  /** `default` for the sender of the server. */
  id: string;
  name: string;
  address: string;
  replyTo: string | null;
  isActive: boolean;
  /** The sender a new draft starts with. */
  isDefault: boolean;
  /** The sender of the server: always there, changed on the server only. */
  builtIn: boolean;
  verification: EmailSenderVerification;
}

export interface EmailSignatureSettings {
  /** Whether a new email starts with the signature switched on. */
  enabled: boolean;
  /**
   * Whether the API draws the small logo of the shop above the lines of
   * the signature (since 2026-12-25). It is no part of `text`.
   */
  logo: boolean;
  text: Record<Locale, string>;
}

/** `signature` of `PUT /emails/settings`: without `logo` the switch stays as it is. */
export interface EmailSignatureSettingsInput {
  enabled: boolean;
  logo?: boolean;
  text: Record<Locale, string>;
}

export interface EmailLimits {
  attachments: number;
  attachmentBytes: number;
  attachmentEndings: string[];
  images: number;
  imageBytes: number;
}

export interface EmailComposerSettings {
  /** The sender of the server first, then the ones the admin added. */
  senders: EmailSender[];
  /** The domain every sender must be of. */
  senderDomain: string;
  signature: EmailSignatureSettings;
  /** `false`: an email stays `sent` and never becomes `delivered` or `bounced`. */
  deliveryReports: boolean;
  limits: EmailLimits;
}

export interface EmailSenderInput {
  /** Of a sender that exists; left out for a new one. */
  id?: string;
  /** 1 to 80 characters, without `< > " \`. */
  name: string;
  address: string;
  replyTo?: string | null;
  isActive?: boolean;
}

/** `PUT /emails/settings`: the whole setting. */
export interface EmailComposerSettingsInput {
  /** The list beside the sender of the server, at most 20. */
  senders: EmailSenderInput[];
  /**
   * An `id`, the `address` of a sender of this request, `"default"` or
   * `null` (the sender of the server). Left out, it stays.
   */
  defaultSender?: string | null;
  signature: EmailSignatureSettingsInput;
}

/** The limits of the API that the forms repeat (44). */
export const EMAIL_RULES = {
  to: 50,
  copies: 10,
  subject: 200,
  body: 100_000,
  signature: 1000,
  senders: 20,
  senderName: 80,
  address: 254,
  search: 100,
} as const;
