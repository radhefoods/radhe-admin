// Section 44: the email composer. An admin writes an email to customers
// or to any address; the API adds the look of the shop's emails, the
// signature and the foot. An email is a draft until it is sent: then it is
// fixed, and every email that leaves is a notification of the type
// `composed_email` (13), which the queue sends, retries and reports on.
//
// The mock sends nothing. Its provider takes every message at once; an
// address ending in `.invalid` bounces, as in the rest of the mock. A
// sender whose address the provider does not know (`verified`) is
// `not_verified`, and a test email from it is refused, as Amazon SES does.

import { z } from "zod";
import type {
  ComposedEmail,
  ComposedEmailSummary,
  Customer,
  EmailCategory,
  EmailComposerSettings,
  EmailMessage,
  EmailMessageStatus,
  EmailProblem,
  Locale,
  NotificationDetail,
} from "../../src/lib/api/types/index.ts";
import { sendFile } from "../billing/common.ts";
import type { Db } from "../db.ts";
import { takenByProvider } from "../domain.ts";
import {
  enumParam,
  fail,
  idParam,
  json,
  newId,
  noContent,
  searchParam,
  sortedCursorPage,
  validationFailed,
  wordsMatch,
  zId,
} from "../http.ts";
import { imageSizeOf } from "../media.ts";
import {
  EMAIL_BODY_MAX_LENGTH,
  cleanEmailBody,
  picturesIn,
} from "../rich-description.ts";
import type { Ctx, Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";
import { customerRef } from "./accounts.ts";

// --- Records -----------------------------------------------------------------

/** A sender the admin added. The sender of the server is not stored. */
export interface EmailSenderRecord {
  id: string;
  name: string;
  address: string;
  replyTo?: string;
  isActive: boolean;
}

/** The setting `email_composer`, and what the mail provider knows. */
export interface EmailComposerRecord {
  senders: EmailSenderRecord[];
  defaultSenderId: string | null;
  signature: { enabled: boolean; logo: boolean; text: Record<Locale, string> };
  /** The addresses the mail provider may send as (verified identities). */
  verified: string[];
}

interface RecipientRecord {
  email: string;
  customerId?: string;
}

interface AttachmentRecord {
  id: string;
  name: string;
  contentType: string;
  size: number;
  /** The key of the bytes in `db.files`. */
  key: string;
}

interface ImageRecord {
  id: string;
  /** The key of the bytes in `db.files`, and of the public address. */
  key: string;
  width: number;
  height: number;
  bytes: number;
}

export interface ComposedEmailRecord {
  id: string;
  status: "draft" | "sent";
  category: EmailCategory;
  locale: Locale;
  senderId: string;
  /** Fixed when the email is sent. */
  from?: { name: string; address: string; replyTo?: string };
  to: RecipientRecord[];
  cc: RecipientRecord[];
  bcc: RecipientRecord[];
  individual: boolean;
  subject: string;
  body: string;
  signatureEnabled: boolean;
  /** Written for this email only; when sent, the lines it left with. */
  signatureText?: string;
  /** Set when the email is sent: it left with the logo above its signature. */
  signatureLogo?: boolean;
  attachments: AttachmentRecord[];
  images: ImageRecord[];
  createdBy: string;
  updatedBy: string | null;
  sentBy: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- Rules -------------------------------------------------------------------

/** The sender of the server (`MAIL_FROM`): always there, never stored. */
const BUILT_IN: EmailSenderRecord = {
  id: "default",
  name: "Radhe Foods",
  address: "info@radhefoods.de",
  isActive: true,
};
const SENDER_DOMAIN = "radhefoods.de";
const SHOP_URL = "https://www.radhefoods.de";

const MAX_TO = 50;
const MAX_COPIES = 10;
const MAX_SENDERS = 20;
const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** `MEDIA_MAX_UPLOAD_MB` of the server: one upload may not be larger. */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const STATUSES = ["draft", "sent"] as const;
const CATEGORIES = ["customer_service", "transactional", "marketing"] as const;
const MESSAGE_STATUSES = [
  "queued",
  "sent",
  "delivered",
  "delayed",
  "bounced",
  "complained",
  "failed",
  "cancelled",
] as const;

export const DEFAULT_EMAIL_SIGNATURE: Record<Locale, string> = {
  en: "Warm regards, Team Radhe\nwww.radhefoods.de",
  de: "Herzliche Grüße, Ihr Team Radhe\nwww.radhefoods.de",
};

export function emptyEmailComposer(): EmailComposerRecord {
  return {
    senders: [],
    defaultSenderId: null,
    signature: {
      enabled: true,
      logo: true,
      text: { ...DEFAULT_EMAIL_SIGNATURE },
    },
    verified: [BUILT_IN.address],
  };
}

type Kind = "pdf" | "jpeg" | "png" | "webp" | "gif" | "zip" | "ole" | "text";

/** What an email may carry, by the ending of the name. */
const FILE_TYPES: Record<string, { contentType: string; kind: Kind }> = {
  pdf: { contentType: "application/pdf", kind: "pdf" },
  jpg: { contentType: "image/jpeg", kind: "jpeg" },
  jpeg: { contentType: "image/jpeg", kind: "jpeg" },
  png: { contentType: "image/png", kind: "png" },
  webp: { contentType: "image/webp", kind: "webp" },
  gif: { contentType: "image/gif", kind: "gif" },
  txt: { contentType: "text/plain; charset=utf-8", kind: "text" },
  csv: { contentType: "text/csv; charset=utf-8", kind: "text" },
  docx: {
    contentType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "zip",
  },
  xlsx: {
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    kind: "zip",
  },
  pptx: {
    contentType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "zip",
  },
  odt: { contentType: "application/vnd.oasis.opendocument.text", kind: "zip" },
  ods: {
    contentType: "application/vnd.oasis.opendocument.spreadsheet",
    kind: "zip",
  },
  doc: { contentType: "application/msword", kind: "ole" },
  xls: { contentType: "application/vnd.ms-excel", kind: "ole" },
  ppt: { contentType: "application/vnd.ms-powerpoint", kind: "ole" },
};
const ATTACHMENT_ENDINGS = Object.keys(FILE_TYPES);

const starts = (bytes: Uint8Array, hex: string): boolean => {
  for (let index = 0; index < hex.length / 2; index += 1) {
    if (
      bytes[index] !== Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
    )
      return false;
  }
  return true;
};

/** The ending of the name and the content must agree. */
function isKind(bytes: Uint8Array, kind: Kind): boolean {
  switch (kind) {
    case "pdf":
      return starts(bytes, "255044462d");
    case "jpeg":
    case "png":
    case "webp":
      return imageSizeOf(bytes)?.type === `image/${kind}`;
    case "gif":
      return starts(bytes, "47494638");
    case "zip":
      return starts(bytes, "504b0304");
    case "ole":
      return starts(bytes, "d0cf11e0a1b11ae1");
    case "text":
      return !bytes.subarray(0, 8000).includes(0);
  }
}

function attachmentTypeOf(name: string, bytes: Uint8Array): string | null {
  const ending = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  const type = ending ? FILE_TYPES[ending] : undefined;
  if (!type || bytes.length === 0 || !isKind(bytes, type.kind)) return null;
  return type.contentType;
}

/** A name a header can carry: no path, no control character. */
function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  return [...base]
    .filter((sign) => sign.charCodeAt(0) >= 32 && sign.charCodeAt(0) !== 127)
    .join("")
    .trim()
    .slice(0, 200);
}

const domainOf = (address: string) =>
  address.slice(address.lastIndexOf("@") + 1);

// --- Request bodies ----------------------------------------------------------

const zAddress = z
  .string()
  .max(254)
  .transform((value) => value.toLowerCase())
  .pipe(z.email("must be an email"));

const zRecipient = z.union([
  z.strictObject({ customerId: zId }),
  z.strictObject({ email: zAddress }),
]);

const emailBody = z.strictObject({
  senderId: z.string().max(40).optional(),
  category: z.enum(CATEGORIES).optional(),
  locale: z.enum(["en", "de"]).optional(),
  to: z.array(zRecipient).max(MAX_TO).optional(),
  cc: z.array(zRecipient).max(MAX_COPIES).optional(),
  bcc: z.array(zRecipient).max(MAX_COPIES).optional(),
  individual: z.boolean().optional(),
  subject: z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(200))
    .optional(),
  body: z.string().max(EMAIL_BODY_MAX_LENGTH).optional(),
  signature: z
    .strictObject({
      enabled: z.boolean().optional(),
      text: z.string().max(1000).nullable().optional(),
    })
    .optional(),
});
type EmailBody = z.output<typeof emailBody>;

const testBody = z.strictObject({ to: zAddress.optional() });

const settingsBody = z.strictObject({
  senders: z
    .array(
      z.strictObject({
        id: z
          .string()
          .regex(/^[a-f0-9]{12}$/, "id is not the id of a sender")
          .optional(),
        name: z
          .string()
          .min(1)
          .max(80)
          .regex(
            /^[^<>"\\\r\n]+$/,
            'name must not contain < > " or a backslash',
          ),
        address: zAddress,
        replyTo: zAddress.nullable().optional(),
        isActive: z.boolean().optional(),
      }),
    )
    .max(MAX_SENDERS),
  defaultSender: z.string().max(254).nullable().optional(),
  signature: z.strictObject({
    enabled: z.boolean(),
    // Left out, the switch of the logo stays as it is.
    logo: z.boolean().optional(),
    // The mock's parser leaves an empty text out: a language may have none.
    text: z.strictObject({
      en: z.string().max(1000).optional(),
      de: z.string().max(1000).optional(),
    }),
  }),
});

// --- Senders -----------------------------------------------------------------

/** Every sender: the one of the server first, then the admin's. */
function sendersOf(db: Db): EmailSenderRecord[] {
  return [BUILT_IN, ...db.emailComposer.senders];
}

/** The sender a new email starts with. */
function defaultSenderId(db: Db): string {
  const chosen = db.emailComposer.senders.find(
    (sender) =>
      sender.id === db.emailComposer.defaultSenderId && sender.isActive,
  );
  return chosen?.id ?? BUILT_IN.id;
}

/** A sender an email can leave from, or null when it is gone or off. */
function senderOf(db: Db, id: string): EmailSenderRecord | null {
  const sender = sendersOf(db).find((item) => item.id === id);
  return sender?.isActive ? sender : null;
}

function verificationOf(db: Db, address: string) {
  if (!db.config.mailIdentities) return "unknown" as const;
  return db.emailComposer.verified.includes(address)
    ? ("verified" as const)
    : ("not_verified" as const);
}

function settingsView(db: Db): EmailComposerSettings {
  const defaultId = defaultSenderId(db);
  return {
    senders: sendersOf(db).map((sender) => ({
      id: sender.id,
      name: sender.name,
      address: sender.address,
      replyTo: sender.replyTo ?? null,
      isActive: sender.isActive,
      isDefault: sender.id === defaultId,
      builtIn: sender.id === BUILT_IN.id,
      verification: verificationOf(db, sender.address),
    })),
    senderDomain: SENDER_DOMAIN,
    signature: {
      enabled: db.emailComposer.signature.enabled,
      logo: db.emailComposer.signature.logo,
      text: { ...db.emailComposer.signature.text },
    },
    deliveryReports: db.config.deliveryReports,
    limits: {
      attachments: MAX_ATTACHMENTS,
      attachmentBytes: MAX_ATTACHMENT_BYTES,
      attachmentEndings: ATTACHMENT_ENDINGS,
      images: MAX_IMAGES,
      imageBytes: MAX_IMAGE_BYTES,
    },
  };
}

const senderInvalid = (message: string, details?: unknown) =>
  fail(400, "EMAIL_SENDER_INVALID", message, details);

function saveSettings(db: Db, input: z.output<typeof settingsBody>): void {
  const current = db.emailComposer;
  const known = new Set(current.senders.map((sender) => sender.id));
  const seen = new Set([BUILT_IN.address]);
  const senders: EmailSenderRecord[] = [];
  for (const sender of input.senders) {
    if (seen.has(sender.address)) {
      throw senderInvalid(
        sender.address === BUILT_IN.address
          ? `${sender.address} is the sender of the server and is always available.`
          : `${sender.address} is in the list twice.`,
        { address: sender.address },
      );
    }
    seen.add(sender.address);
    if (domainOf(sender.address) !== SENDER_DOMAIN) {
      throw senderInvalid(
        `A sender must be an address of ${SENDER_DOMAIN}: the mail provider sends for that domain only.`,
        { address: sender.address, domain: SENDER_DOMAIN },
      );
    }
    senders.push({
      id: sender.id && known.has(sender.id) ? sender.id : newId().slice(-12),
      name: sender.name,
      address: sender.address,
      ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
      isActive: sender.isActive ?? true,
    });
  }
  const wanted =
    input.defaultSender === undefined
      ? current.defaultSenderId
      : input.defaultSender;
  let chosenId: string | null = null;
  if (wanted && wanted !== BUILT_IN.id && wanted !== BUILT_IN.address) {
    const chosen = senders.find(
      (sender) => sender.id === wanted || sender.address === wanted,
    );
    if (chosen?.isActive) {
      chosenId = chosen.id;
    } else if (input.defaultSender !== undefined) {
      throw senderInvalid(
        "The default sender must be an active sender of the list.",
        { defaultSender: wanted },
      );
    }
  }
  current.senders = senders;
  current.defaultSenderId = chosenId;
  current.signature = {
    enabled: input.signature.enabled,
    logo: input.signature.logo ?? current.signature.logo,
    text: {
      en: (input.signature.text.en ?? "").trim(),
      de: (input.signature.text.de ?? "").trim(),
    },
  };
}

// --- Recipients and consent --------------------------------------------------

const customerByEmail = (db: Db, email: string): Customer | undefined =>
  db.customers.find(
    (customer) =>
      customer.status !== "deleted" && customer.email.toLowerCase() === email,
  );

/** Customers and typed addresses as recipients, each with its customer when it has one. */
function resolve(
  db: Db,
  inputs: NonNullable<EmailBody["to"]>,
  loaded: Map<string, Customer>,
): RecipientRecord[] {
  const recipients: RecipientRecord[] = [];
  for (const input of inputs) {
    if ("customerId" in input) {
      const customer = db.customers.find(
        (found) => found.id === input.customerId,
      );
      // A closed account has no address any more.
      if (!customer || customer.status === "deleted" || !customer.email) {
        throw fail(
          400,
          "EMAIL_RECIPIENT_INVALID",
          "A chosen customer does not exist or has closed the account.",
          { customerId: input.customerId },
        );
      }
      const email = customer.email.toLowerCase();
      loaded.set(email, customer);
      recipients.push({ email, customerId: customer.id });
      continue;
    }
    const customer = customerByEmail(db, input.email);
    if (customer) loaded.set(input.email, customer);
    recipients.push({
      email: input.email,
      ...(customer ? { customerId: customer.id } : {}),
    });
  }
  return recipients;
}

type Lists = Pick<ComposedEmailRecord, "to" | "cc" | "bcc">;

/**
 * The lists of a draft after a change: a list of the request replaces the
 * one of the draft. An address is named once: in `to` before `cc` before
 * `bcc`.
 */
function recipientLists(
  db: Db,
  input: Pick<EmailBody, "to" | "cc" | "bcc">,
  current: Lists,
): { lists: Lists; customers: Map<string, Customer> } {
  const customers = new Map<string, Customer>();
  const seen = new Set<string>();
  const lists: Lists = { to: [], cc: [], bcc: [] };
  for (const field of ["to", "cc", "bcc"] as const) {
    const given = input[field];
    const resolved = given ? resolve(db, given, customers) : current[field];
    for (const recipient of resolved) {
      if (seen.has(recipient.email)) continue;
      seen.add(recipient.email);
      lists[field].push(recipient);
    }
  }
  return { lists, customers };
}

/**
 * Which addresses asked for news: an active account whose news are on, or
 * an address without an account that signed up for the newsletter. The
 * same rule an announcement goes by.
 */
function marketingConsent(db: Db, emails: string[]): Map<string, boolean> {
  const subscribed = new Set(
    db.newsletterSubscribers
      .filter((record) => record.status === "subscribed")
      .map((record) => record.email),
  );
  return new Map(
    emails.map((email) => {
      const customer = db.customers.find(
        (found) => found.email.toLowerCase() === email,
      );
      if (!customer) return [email, subscribed.has(email)];
      if (customer.status !== "active") return [email, false];
      if (customer.communication.marketingOptIn) return [email, true];
      // With an account, its switch decides; a guest record holds orders only.
      return [email, customer.kind === "guest" && subscribed.has(email)];
    }),
  );
}

/** What stops a draft from being sent now. Empty: it can be sent. */
function problemsOf(db: Db, email: ComposedEmailRecord): EmailProblem[] {
  const problems: EmailProblem[] = [];
  const marketing = email.category === "marketing";
  if (!senderOf(db, email.senderId)) {
    problems.push({
      code: "sender",
      message: "The sender of this draft is not available: choose another.",
    });
  }
  if (email.to.length === 0) {
    problems.push({ code: "recipient", message: 'Nobody is in "To".' });
  }
  if (!email.subject.trim()) {
    problems.push({ code: "subject", message: "The subject is empty." });
  }
  if (!email.body) {
    problems.push({ code: "body", message: "The text is empty." });
  }
  if (
    (marketing || email.individual) &&
    email.cc.length + email.bcc.length > 0
  ) {
    problems.push({
      code: "copies",
      message: marketing
        ? "A marketing email goes to each address on its own: copies are not possible."
        : "An email that goes to each address on its own cannot have copies.",
    });
  }
  if (marketing && email.to.length > 0) {
    const consent = marketingConsent(
      db,
      email.to.map((recipient) => recipient.email),
    );
    const addresses = email.to
      .map((recipient) => recipient.email)
      .filter((address) => !consent.get(address));
    if (addresses.length > 0) {
      problems.push({
        code: "consent",
        message:
          "A marketing email goes only to addresses that asked for news. These did not, or unsubscribed.",
        addresses,
      });
    }
  }
  return problems;
}

// --- Views -------------------------------------------------------------------

function messagesOf(db: Db, emailId: string): NotificationDetail[] {
  return db.notifications
    .filter((record) => record.emailId === emailId)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** What became of one message of an email (email-composer.md, section 2). */
function messageStatusOf(record: NotificationDetail): EmailMessageStatus {
  switch (record.status) {
    case "queued":
    case "sending":
      return "queued";
    case "failed":
    case "skipped":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      break;
  }
  switch (record.delivery?.status) {
    case "delivered":
      return "delivered";
    case "delayed":
      return "delayed";
    case "bounced":
      return "bounced";
    case "complained":
      return "complained";
    case "rejected":
      return "failed";
    default:
      return "sent";
  }
}

/** One status for an email of several messages: the one that asks for attention first. */
function overallOf(statuses: EmailMessageStatus[]): EmailMessageStatus {
  if (statuses.length === 0) return "failed";
  for (const status of [
    "queued",
    "failed",
    "bounced",
    "complained",
    "delayed",
  ] as const) {
    if (statuses.includes(status)) return status;
  }
  if (statuses.every((status) => status === "cancelled")) return "cancelled";
  if (
    statuses.every((status) => status === "delivered" || status === "cancelled")
  ) {
    return "delivered";
  }
  return "sent";
}

function deliveryOf(messages: NotificationDetail[]) {
  const statuses = messages.map(messageStatusOf);
  const counts = Object.fromEntries(
    MESSAGE_STATUSES.map((status) => [
      status,
      statuses.filter((item) => item === status).length,
    ]),
  ) as Record<EmailMessageStatus, number>;
  return { status: overallOf(statuses), messages: messages.length, counts };
}

function messageView(record: NotificationDetail): EmailMessage {
  return {
    id: record.id,
    to: record.to,
    cc: record.cc,
    bcc: record.bcc,
    status: messageStatusOf(record),
    attempts: record.attempts,
    sentAt: record.sentAt,
    delivery: record.delivery,
    error: record.lastError ?? record.reason ?? null,
  };
}

const adminRef = (db: Db, id: string | null) => {
  const found = id ? db.admins.find((admin) => admin.id === id) : undefined;
  return found ? { id: found.id, name: found.name } : null;
};

const recipientView = (db: Db, recipient: RecipientRecord) => ({
  email: recipient.email,
  customer: recipient.customerId ? customerRef(db, recipient.customerId) : null,
});

const imageUrl = (db: Db, image: Pick<ImageRecord, "key">): string =>
  `${db.config.publicUrl}/media/upload/${image.key}`;

/** An email in a list: everything but its text. */
function emailView(db: Db, record: ComposedEmailRecord): ComposedEmailSummary {
  const from =
    record.status === "sent"
      ? (record.from ?? null)
      : senderOf(db, record.senderId);
  return {
    id: record.id,
    status: record.status,
    category: record.category,
    locale: record.locale,
    senderId: record.senderId,
    from: from
      ? {
          name: from.name,
          address: from.address,
          replyTo: from.replyTo ?? null,
        }
      : null,
    to: record.to.map((recipient) => recipientView(db, recipient)),
    cc: record.cc.map((recipient) => recipientView(db, recipient)),
    bcc: record.bcc.map((recipient) => recipientView(db, recipient)),
    individual: record.individual || record.category === "marketing",
    subject: record.subject,
    attachments: record.attachments.map((file) => ({
      id: file.id,
      name: file.name,
      contentType: file.contentType,
      size: file.size,
    })),
    delivery:
      record.status === "sent" ? deliveryOf(messagesOf(db, record.id)) : null,
    createdBy: adminRef(db, record.createdBy),
    updatedBy: adminRef(db, record.updatedBy),
    sentBy: adminRef(db, record.sentBy),
    sentAt: record.sentAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** The signature an email ends with, or nothing when it has none. */
function signatureOf(db: Db, record: ComposedEmailRecord): string | null {
  if (!record.signatureEnabled) return null;
  return (
    (
      record.signatureText ?? db.emailComposer.signature.text[record.locale]
    ).trim() || null
  );
}

/** One email with its text, its pictures and what became of each message. */
function emailDetail(db: Db, record: ComposedEmailRecord): ComposedEmail {
  const draft = record.status === "draft";
  const consent =
    draft && record.category === "marketing"
      ? marketingConsent(
          db,
          record.to.map((recipient) => recipient.email),
        )
      : null;
  const view = emailView(db, record);
  return {
    ...view,
    to: view.to.map((recipient) => ({
      ...recipient,
      marketingConsent: consent?.get(recipient.email) ?? null,
    })),
    body: record.body,
    signature: {
      enabled: record.signatureEnabled,
      text: signatureOf(db, record),
      custom: record.signatureText !== undefined && draft,
    },
    images: record.images.map((image) => ({
      id: image.id,
      url: imageUrl(db, image),
      width: image.width,
      height: image.height,
    })),
    problems: draft ? problemsOf(db, record) : [],
    messages: messagesOf(db, record.id).map(messageView),
  };
}

// --- Reading -----------------------------------------------------------------

function emailById(db: Db, id: string): ComposedEmailRecord {
  const found = db.composedEmails.find((record) => record.id === id);
  if (!found) throw fail(404, "EMAIL_NOT_FOUND", "Email not found.");
  return found;
}

const notDraft = () =>
  fail(
    409,
    "EMAIL_NOT_DRAFT",
    "This email was sent. It cannot be changed, sent again or discarded.",
  );

function draftById(db: Db, id: string): ComposedEmailRecord {
  const email = emailById(db, id);
  if (email.status !== "draft") throw notDraft();
  return email;
}

function assertSender(db: Db, id: string): void {
  if (!senderOf(db, id)) {
    throw senderInvalid("This sender does not exist or is switched off.", {
      senderId: id,
    });
  }
}

const fileInvalid = (message: string, details?: unknown) =>
  fail(400, "EMAIL_FILE_INVALID", message, details);

function filtered(ctx: Pick<Ctx, "db" | "query">): ComposedEmailRecord[] {
  const status = enumParam(ctx.query, "status", STATUSES);
  const category = enumParam(ctx.query, "category", CATEGORIES);
  const customerId = idParam(ctx.query, "customerId");
  const email = ctx.query.get("email")?.trim().toLowerCase() || undefined;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw validationFailed([
      { field: "email", problems: ["email must be an email"] },
    ]);
  }
  const q = searchParam(ctx.query);
  return ctx.db.composedEmails.filter((record) => {
    const all = [...record.to, ...record.cc, ...record.bcc];
    return (
      (!status || record.status === status) &&
      (!category || record.category === category) &&
      (!customerId ||
        all.some((recipient) => recipient.customerId === customerId)) &&
      (!email || all.some((recipient) => recipient.email === email)) &&
      (!q ||
        wordsMatch(q, [
          record.subject,
          ...all.map((recipient) => recipient.email),
        ]))
    );
  });
}

// --- What an email looks like ------------------------------------------------

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const LEGAL: {
  type: "imprint" | "privacy" | "terms";
  en: string;
  de: string;
}[] = [
  { type: "imprint", en: "Legal notice", de: "Impressum" },
  { type: "privacy", en: "Privacy policy", de: "Datenschutz" },
  { type: "terms", en: "Terms", de: "AGB" },
];

/**
 * A stand-in for the logo the API draws above the lines of a signature:
 * the logo of the shop on a small white plate, as a link to the shop.
 */
const SIGNATURE_LOGO = `<p style="margin:24px 0 0"><a href="${SHOP_URL}" data-signature-logo style="display:inline-block;padding:6px 10px;border-radius:8px;background:#ffffff;border:1px solid #e3e9e0;color:#1d2a20;font-weight:700;line-height:28px;text-decoration:none">Radhe Foods</a></p>`;

/** The lines of a signature with their web and email addresses as links. */
function linked(signature: string): string {
  return escapeHtml(signature).replace(
    /\b(?:www\.[\w-]+(?:\.[\w-]+)+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g,
    (found) =>
      `<a href="${found.includes("@") ? `mailto:${found}` : `https://${found}`}" style="color:inherit">${found}</a>`,
  );
}

/**
 * A stand-in for the finished email: the banner, the text as stored, the
 * signature and the foot. The real one is drawn by the API in the look of
 * the shop's emails; the panel shows either without styling it.
 */
function previewOf(db: Db, record: ComposedEmailRecord) {
  const german = record.locale === "de";
  const signature = signatureOf(db, record);
  const published = new Set(
    db.legal
      .filter((document) => document.status === "published")
      .map((document) => document.type),
  );
  const links = LEGAL.filter((entry) => published.has(entry.type)).map(
    (entry) =>
      `<a href="${SHOP_URL}/${german ? "de/rechtliches" : "en/legal"}/${entry.type}" style="color:#5b6b5e">${german ? entry.de : entry.en}</a>`,
  );
  if (record.category === "marketing") {
    links.push(
      `<a href="${SHOP_URL}" style="color:#5b6b5e">${german ? "Abbestellen" : "Unsubscribe"}</a>`,
    );
  }
  // A sent email keeps what it left with; a draft follows the setting.
  const logo =
    record.status === "sent"
      ? record.signatureLogo === true
      : db.emailComposer.signature.logo;
  const signed = signature
    ? `${logo ? SIGNATURE_LOGO : ""}<p style="margin:${logo ? 8 : 24}px 0 0;white-space:pre-line">${linked(signature)}</p>`
    : "";
  const html = `<!doctype html><html lang="${record.locale}"><head><meta charset="utf-8"><title>${escapeHtml(record.subject)}</title></head>
<body style="margin:0;background:#f3f6f1;font-family:Segoe UI,Arial,sans-serif;color:#1d2a20">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:0 16px 32px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td align="center" style="padding:28px 0;background:linear-gradient(90deg,#dfeedd,#faf6ea)"><span style="display:inline-block;padding:10px 18px;border-radius:12px;background:#ffffff;font-weight:700">Radhe Foods<br><span style="font-weight:400;font-size:12px">Bringing Home Closer.</span></span></td></tr>
<tr><td style="padding:28px 32px;background:#ffffff;font-size:15px;line-height:1.6">${record.body}${signed}</td></tr>
<tr><td align="center" style="padding:20px 32px;font-size:12px;line-height:1.6;color:#5b6b5e">Radhe Foods · Bringing Home Closer.<br><a href="${SHOP_URL}" style="color:#5b6b5e">www.radhefoods.de</a><br>${links.join(" · ")}</td></tr>
</table></td></tr></table></body></html>`;
  const words = record.body
    .replace(/<(?:br|\/p|\/h[234]|\/li|\/tr)[^>]*>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .trim();
  return {
    subject: record.subject,
    html,
    text: [words, signature].filter(Boolean).join("\n\n"),
  };
}

// --- Sending -----------------------------------------------------------------

const fromOf = (sender: { name: string; address: string }): string =>
  `"${sender.name.replace(/["\\<>\r\n]/g, "")}" <${sender.address}>`;

/** One message of the queue, as the composer hands it over. */
function messageRecord(
  db: Db,
  email: ComposedEmailRecord,
  group: RecipientRecord[],
  from: string,
  at: number,
): NotificationDetail {
  // A message to one customer is a message of that customer.
  const only = group.length === 1 ? group[0] : undefined;
  const customer = only?.customerId
    ? db.customers.find(
        (found) => found.id === only.customerId && found.status !== "deleted",
      )
    : undefined;
  const moment = iso(at);
  return {
    id: newId(at),
    type: "composed_email",
    channel: "email",
    to: group.map((recipient) => recipient.email).join(", "),
    customerId: customer?.id ?? null,
    orderId: null,
    orderNumber: null,
    productId: null,
    returnId: null,
    refundId: null,
    announcementId: null,
    quotationId: null,
    emailId: email.id,
    from,
    cc: email.cc.map((recipient) => recipient.email),
    bcc: email.bcc.map((recipient) => recipient.email),
    locale: email.locale,
    subject: email.subject,
    attachments: email.attachments.map((file) => ({
      kind: "composed_email_file",
      id: `${email.id}:${file.id}`,
    })),
    status: "queued",
    attempts: 0,
    maxAttempts: 6,
    nextAttemptAt: moment,
    sentAt: null,
    providerMessageId: null,
    delivery: null,
    lastError: null,
    reason: null,
    history: [],
    createdAt: moment,
    updatedAt: moment,
    data: { subject: email.subject },
  };
}

/**
 * Sends a draft: fixes it and queues its messages. One message to all of
 * `to` with the copies, or one per address when the email goes to each on
 * its own, as every marketing email does.
 */
function send(
  db: Db,
  email: ComposedEmailRecord,
  adminId: string,
  now: number,
) {
  const problems = problemsOf(db, email);
  const consent = problems.find((problem) => problem.code === "consent");
  if (consent && problems.length === 1) {
    throw fail(409, "EMAIL_MARKETING_CONSENT_MISSING", consent.message, {
      addresses: consent.addresses,
    });
  }
  if (problems.length > 0) {
    throw fail(409, "EMAIL_NOT_READY", "The email cannot be sent yet.", {
      problems,
    });
  }
  const sender = senderOf(db, email.senderId) as EmailSenderRecord;
  const signature = signatureOf(db, email);
  // Pictures that were uploaded and are not in the text any more stay behind.
  const shown = picturesIn(email.body);
  const kept = email.images.filter((image) => shown.has(imageUrl(db, image)));
  for (const image of email.images) {
    if (!kept.includes(image)) db.files.delete(image.key);
  }
  email.status = "sent";
  email.sentAt = iso(now);
  email.sentBy = adminId;
  email.updatedAt = iso(now);
  email.from = {
    name: sender.name,
    address: sender.address,
    ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
  };
  email.images = kept;
  email.signatureEnabled = Boolean(signature);
  if (signature) email.signatureText = signature;
  else delete email.signatureText;
  if (signature && db.emailComposer.signature.logo) email.signatureLogo = true;

  const groups =
    email.category === "marketing" || email.individual
      ? email.to.map((recipient) => [recipient])
      : [email.to];
  groups.forEach((group, index) => {
    const record = messageRecord(db, email, group, fromOf(sender), now + index);
    // The mock's provider takes every message at once.
    takenByProvider(record, now + index);
    if (!db.config.deliveryReports) record.delivery = null;
    db.notifications.unshift(record);
  });
}

// --- Routes ------------------------------------------------------------------

async function formOf(request: Request, message: string): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw fileInvalid(message);
  }
}

export function registerEmails(router: Router): void {
  const base = "/v1/admin/emails";
  const read = { permission: "notifications.read" };
  const manage = { permission: "notifications.manage" };

  const answer = (ctx: Pick<Ctx, "db">, record: ComposedEmailRecord) =>
    json({ email: emailDetail(ctx.db, record) });

  router.get(`${base}/settings`, read, (ctx) =>
    json({ settings: settingsView(ctx.db) }),
  );

  router.put(
    `${base}/settings`,
    { permission: "settings.manage" },
    async (ctx) => {
      saveSettings(ctx.db, await ctx.body(settingsBody));
      return json({ settings: settingsView(ctx.db) });
    },
  );

  router.get(base, read, (ctx) => {
    const page = sortedCursorPage(filtered(ctx), ctx.query, {
      createdAt: (record) => record.createdAt,
      updatedAt: (record) => record.updatedAt,
      sentAt: (record) => record.sentAt ?? "",
    });
    return json({
      items: page.items.map((record) => emailView(ctx.db, record)),
      nextCursor: page.nextCursor,
    });
  });

  router.get(`${base}/count`, read, (ctx) =>
    json({ total: filtered(ctx).length }),
  );

  router.post(base, manage, async (ctx) => {
    const input = await ctx.body(emailBody);
    const senderId = input.senderId ?? defaultSenderId(ctx.db);
    assertSender(ctx.db, senderId);
    const { lists, customers } = recipientLists(ctx.db, input, {
      to: [],
      cc: [],
      bcc: [],
    });
    // Written to one customer: in the language of that customer.
    const first = lists.to[0] && customers.get(lists.to[0].email);
    const signature = input.signature?.text?.trim();
    const at = iso(ctx.now);
    const record: ComposedEmailRecord = {
      id: newId(ctx.now),
      status: "draft",
      category: input.category ?? "customer_service",
      locale: input.locale ?? first?.locale ?? "en",
      senderId,
      ...lists,
      individual: input.individual ?? false,
      subject: input.subject ?? "",
      // A new draft has no pictures yet: they are uploaded to it.
      body: cleanEmailBody(input.body),
      signatureEnabled:
        input.signature?.enabled ?? ctx.db.emailComposer.signature.enabled,
      ...(signature ? { signatureText: signature } : {}),
      attachments: [],
      images: [],
      createdBy: ctx.admin.id,
      updatedBy: null,
      sentBy: null,
      sentAt: null,
      createdAt: at,
      updatedAt: at,
    };
    ctx.db.composedEmails.unshift(record);
    return json({ email: emailDetail(ctx.db, record) }, 201);
  });

  router.get(`${base}/:id`, read, (ctx) =>
    answer(ctx, emailById(ctx.db, ctx.params.id!)),
  );

  router.patch(`${base}/:id`, manage, async (ctx) => {
    const input = await ctx.body(emailBody);
    const email = draftById(ctx.db, ctx.params.id!);
    if (input.senderId !== undefined) assertSender(ctx.db, input.senderId);
    // Resolved first: a customer who is gone changes nothing.
    const { lists } = recipientLists(ctx.db, input, email);
    if (input.senderId !== undefined) email.senderId = input.senderId;
    if (input.category !== undefined) email.category = input.category;
    if (input.locale !== undefined) email.locale = input.locale;
    if (input.individual !== undefined) email.individual = input.individual;
    if (input.subject !== undefined) email.subject = input.subject;
    if (input.body !== undefined) {
      email.body = cleanEmailBody(
        input.body,
        email.images.map((image) => imageUrl(ctx.db, image)),
      );
    }
    if (input.signature?.enabled !== undefined) {
      email.signatureEnabled = input.signature.enabled;
    }
    if (input.signature?.text !== undefined) {
      const text = input.signature.text?.trim();
      if (text) email.signatureText = text;
      else delete email.signatureText;
    }
    Object.assign(email, lists);
    email.updatedBy = ctx.admin.id;
    email.updatedAt = iso(ctx.now);
    return answer(ctx, email);
  });

  router.delete(`${base}/:id`, manage, (ctx) => {
    const email = draftById(ctx.db, ctx.params.id!);
    for (const file of [...email.attachments, ...email.images]) {
      ctx.db.files.delete(file.key);
    }
    ctx.db.composedEmails = ctx.db.composedEmails.filter(
      (record) => record !== email,
    );
    return noContent();
  });

  router.get(`${base}/:id/preview`, read, (ctx) =>
    json({ preview: previewOf(ctx.db, emailById(ctx.db, ctx.params.id!)) }),
  );

  router.post(`${base}/:id/attachments`, manage, async (ctx) => {
    const email = draftById(ctx.db, ctx.params.id!);
    const hint = 'Send the files in the form field "files".';
    const uploads = (await formOf(ctx.request, hint))
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File)
      .filter((file) => file.size > 0);
    if (uploads.length === 0) throw fileInvalid(hint);
    if (uploads.some((file) => file.size > MAX_UPLOAD_BYTES)) {
      throw fail(413, "FILE_TOO_LARGE", "The file is larger than 10 MB.");
    }
    const accepted: { name: string; contentType: string; bytes: Uint8Array }[] =
      [];
    const refused: string[] = [];
    for (const upload of uploads) {
      const name = cleanFileName(upload.name) || "file";
      const bytes = new Uint8Array(await upload.arrayBuffer());
      const contentType = attachmentTypeOf(name, bytes);
      if (contentType) accepted.push({ name, contentType, bytes });
      else refused.push(name);
    }
    // When one file of an upload is refused, none of it is kept.
    if (refused.length > 0) {
      throw fileInvalid(
        `These files cannot be attached: ${refused.join(", ")}. An email carries files ending in ${ATTACHMENT_ENDINGS.join(", ")}, and the content must be what the ending says.`,
        { files: refused, allowed: ATTACHMENT_ENDINGS },
      );
    }
    if (email.attachments.length + accepted.length > MAX_ATTACHMENTS) {
      throw fileInvalid(`An email carries ${MAX_ATTACHMENTS} files at most.`, {
        maxFiles: MAX_ATTACHMENTS,
      });
    }
    const bytes =
      email.attachments.reduce((sum, file) => sum + file.size, 0) +
      accepted.reduce((sum, item) => sum + item.bytes.length, 0);
    if (bytes > MAX_ATTACHMENT_BYTES) {
      throw fileInvalid(
        `The files of one email may have ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB together.`,
        { maxBytes: MAX_ATTACHMENT_BYTES, bytes },
      );
    }
    for (const item of accepted) {
      const key = newId(ctx.now);
      ctx.db.files.set(key, { bytes: item.bytes, type: item.contentType });
      email.attachments.push({
        id: newId(ctx.now),
        name: item.name,
        contentType: item.contentType,
        size: item.bytes.length,
        key,
      });
    }
    email.updatedBy = ctx.admin.id;
    email.updatedAt = iso(ctx.now);
    return json({ email: emailDetail(ctx.db, email) }, 201);
  });

  const attachmentOf = (email: ComposedEmailRecord, id: string) => {
    const file = email.attachments.find((item) => item.id === id);
    if (!file) throw fail(404, "EMAIL_FILE_NOT_FOUND", "File not found.");
    return file;
  };

  // Of a draft and of a sent email. Never cached.
  router.get(`${base}/:id/attachments/:attachmentId`, read, (ctx) => {
    const email = emailById(ctx.db, ctx.params.id!);
    const file = attachmentOf(email, ctx.params.attachmentId!);
    const stored = ctx.db.files.get(file.key);
    if (!stored) throw fail(404, "EMAIL_FILE_NOT_FOUND", "File not found.");
    return sendFile(stored.bytes, file.name, file.contentType, "attachment");
  });

  router.delete(`${base}/:id/attachments/:attachmentId`, manage, (ctx) => {
    const email = draftById(ctx.db, ctx.params.id!);
    const file = attachmentOf(email, ctx.params.attachmentId!);
    email.attachments = email.attachments.filter((item) => item !== file);
    ctx.db.files.delete(file.key);
    email.updatedBy = ctx.admin.id;
    email.updatedAt = iso(ctx.now);
    return answer(ctx, email);
  });

  router.post(`${base}/:id/images`, manage, async (ctx) => {
    const email = draftById(ctx.db, ctx.params.id!);
    const hint = 'Send the picture in the form field "file".';
    const file = (await formOf(ctx.request, hint)).get("file");
    if (!(file instanceof File) || file.size === 0) throw fileInvalid(hint);
    if (email.images.length >= MAX_IMAGES) {
      throw fileInvalid(
        `The text of an email shows ${MAX_IMAGES} pictures at most.`,
        { maxImages: MAX_IMAGES },
      );
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const size = imageSizeOf(bytes);
    if (!size) {
      throw fileInvalid("A picture must be a JPEG, PNG or WebP file.");
    }
    const total =
      email.images.reduce((sum, image) => sum + image.bytes, 0) + bytes.length;
    if (total > MAX_IMAGE_BYTES) {
      throw fileInvalid(
        `The pictures of one email may have ${MAX_IMAGE_BYTES / (1024 * 1024)} MB together.`,
        { maxBytes: MAX_IMAGE_BYTES, bytes: total },
      );
    }
    // Stored at most 1024 pixels wide, as the API does.
    const factor = Math.min(1, 1024 / size.width);
    const image: ImageRecord = {
      id: newId(ctx.now),
      key: newId(ctx.now),
      width: Math.round(size.width * factor),
      height: Math.round(size.height * factor),
      bytes: bytes.length,
    };
    ctx.db.files.set(image.key, { bytes, type: size.type });
    email.images.push(image);
    email.updatedBy = ctx.admin.id;
    email.updatedAt = iso(ctx.now);
    return json(
      {
        image: {
          id: image.id,
          url: imageUrl(ctx.db, image),
          width: image.width,
          height: image.height,
        },
      },
      201,
    );
  });

  // At once and outside the queue; no part of the history.
  router.post(`${base}/:id/test`, manage, async (ctx) => {
    const { to } = await ctx.body(testBody);
    const email = emailById(ctx.db, ctx.params.id!);
    const sender =
      email.status === "sent" && email.from
        ? email.from
        : senderOf(ctx.db, email.senderId);
    if (!sender) {
      throw senderInvalid(
        "The sender of this draft is not available: choose another.",
      );
    }
    if (!email.subject.trim() || !email.body) {
      throw fail(409, "EMAIL_NOT_READY", "A test needs a subject and a text.", {
        problems: problemsOf(ctx.db, email).filter(
          (problem) => problem.code === "subject" || problem.code === "body",
        ),
      });
    }
    if (verificationOf(ctx.db, sender.address) === "not_verified") {
      throw fail(
        503,
        "EMAIL_TEST_FAILED",
        `The mail provider did not take the test email: Email address is not verified. The following identities failed the check in region EU-CENTRAL-1: ${sender.address}`,
      );
    }
    return json({
      test: {
        to: to ?? ctx.admin.email,
        messageId: `0100018${newId(ctx.now).slice(-12)}@email.amazonses.com`,
      },
    });
  });

  router.post(`${base}/:id/send`, manage, (ctx) => {
    const email = draftById(ctx.db, ctx.params.id!);
    send(ctx.db, email, ctx.admin.id, ctx.now);
    return answer(ctx, email);
  });
}

// --- Demo data ---------------------------------------------------------------

/**
 * Two more senders (one the provider does not know yet), three drafts and
 * four sent emails: one that arrived, one to several at once with a copy,
 * a marketing email of two messages of which one bounced, and one whose
 * message failed and can be sent again.
 */
export function seedEmails(db: Db, now: number, adminId: string): void {
  const support: EmailSenderRecord = {
    id: "3f9a1c0b7d2e",
    name: "Radhe Foods Support",
    address: "support@radhefoods.de",
    isActive: true,
  };
  const orders: EmailSenderRecord = {
    id: "8c2d4e6f1a0b",
    name: "Radhe Foods Orders",
    address: "orders@radhefoods.de",
    replyTo: "support@radhefoods.de",
    isActive: true,
  };
  db.emailComposer.senders = [support, orders];
  db.emailComposer.defaultSenderId = support.id;
  // The provider knows the sender of the server and the support address.
  db.emailComposer.verified = [BUILT_IN.address, support.address];

  const active = db.customers.filter(
    (customer) => customer.status === "active" && Boolean(customer.email),
  );
  const news = active.filter(
    (customer) => customer.communication.marketingOptIn,
  );
  const quiet = active.filter(
    (customer) =>
      !customer.communication.marketingOptIn && customer.kind === "registered",
  );
  const [first, second, third] = active;
  const recipient = (customer: Customer): RecipientRecord => ({
    email: customer.email.toLowerCase(),
    customerId: customer.id,
  });
  const fromOfSender = (sender: EmailSenderRecord) => ({
    name: sender.name,
    address: sender.address,
    ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
  });

  const write = (
    at: number,
    fields: Pick<ComposedEmailRecord, "subject" | "body" | "to"> &
      Partial<ComposedEmailRecord>,
  ): ComposedEmailRecord => {
    const record: ComposedEmailRecord = {
      id: newId(at),
      status: "draft",
      category: "customer_service",
      locale: "en",
      senderId: support.id,
      cc: [],
      bcc: [],
      individual: false,
      signatureEnabled: true,
      attachments: [],
      images: [],
      createdBy: adminId,
      updatedBy: null,
      sentBy: null,
      sentAt: null,
      createdAt: iso(at),
      updatedAt: iso(at),
      ...fields,
    };
    db.composedEmails.push(record);
    return record;
  };

  /** Fixes a seeded email as sent and adds its messages. */
  const sent = (
    record: ComposedEmailRecord,
    at: number,
    outcomes: ((message: NotificationDetail, at: number) => void)[],
  ) => {
    const sender = senderOf(db, record.senderId) ?? BUILT_IN;
    record.status = "sent";
    record.sentAt = iso(at);
    record.sentBy = adminId;
    record.updatedAt = iso(at);
    record.from = fromOfSender(sender);
    record.signatureText = signatureOf(db, record) ?? undefined;
    if (!record.signatureText) delete record.signatureText;
    else if (db.emailComposer.signature.logo) record.signatureLogo = true;
    const groups =
      record.category === "marketing" || record.individual
        ? record.to.map((entry) => [entry])
        : [record.to];
    groups.forEach((group, index) => {
      const message = messageRecord(
        db,
        record,
        group,
        fromOf(sender),
        at + index,
      );
      takenByProvider(message, at + index);
      (outcomes[index] ?? outcomes[0])?.(message, at + index);
      db.notifications.push(message);
    });
  };
  const delivered = (message: NotificationDetail, at: number) => {
    message.delivery = {
      status: "delivered",
      at: iso(at + 2000),
      detail: "250 2.0.0 OK",
    };
  };
  const bounced = (message: NotificationDetail, at: number) => {
    message.delivery = {
      status: "bounced",
      at: iso(at + 4000),
      detail: "Permanent · General · smtp; 550 5.1.1 user unknown",
    };
  };
  const failed = (message: NotificationDetail, at: number) => {
    message.status = "failed";
    message.attempts = 6;
    message.sentAt = null;
    message.providerMessageId = null;
    message.delivery = null;
    message.lastError = "Throttling: Maximum sending rate exceeded.";
    message.history = [
      {
        at: iso(at),
        ok: false,
        error: "Throttling: Maximum sending rate exceeded.",
      },
    ];
  };

  // --- Sent ---
  if (first) {
    sent(
      write(now - 6 * DAY, {
        subject: "Your question about the delivery",
        body: "<p>Dear customer,</p><p>thank you for your message. Your parcel left our warehouse on Monday and arrives within <strong>two working days</strong>.</p>",
        to: [recipient(first)],
        locale: first.locale,
      }),
      now - 6 * DAY + HOUR,
      [delivered],
    );
  }
  if (first && second) {
    sent(
      write(now - 3 * DAY, {
        subject: "Changed opening times of the pick-up point",
        body: "<h2>New opening times</h2><p>From January the pick-up point is open:</p><ul><li>Monday to Friday, 9:00 to 17:00</li><li>Saturday, 10:00 to 14:00</li></ul>",
        to: [recipient(first), recipient(second)],
        cc: [{ email: "office@example.org" }],
        category: "transactional",
        senderId: orders.id,
      }),
      now - 3 * DAY + 2 * HOUR,
      [delivered],
    );
  }
  if (news.length > 0) {
    sent(
      write(now - 2 * DAY, {
        subject: "Fresh mangoes are back",
        body: '<h2>Alphonso and Kesar</h2><p>The first mangoes of the season have arrived. <a href="https://www.radhefoods.de/en">Order them in the shop</a> while they last.</p>',
        to: [recipient(news[0]!), { email: "nobody@example.invalid" }],
        category: "marketing",
        individual: true,
      }),
      now - 2 * DAY + HOUR,
      [delivered, bounced],
    );
  }
  if (third) {
    sent(
      write(now - 20 * HOUR, {
        subject: "Your invoice copy",
        body: "<p>Hello,</p><p>as asked, here is the copy of your invoice.</p>",
        to: [recipient(third)],
        locale: third.locale,
        category: "transactional",
        senderId: BUILT_IN.id,
      }),
      now - 20 * HOUR + 10 * 60_000,
      [failed],
    );
  }

  // --- Drafts ---
  if (second) {
    write(now - 5 * HOUR, {
      subject: "About your return",
      body: "<p>Dear customer,</p><p>we have received your parcel.</p>",
      to: [recipient(second)],
      locale: second.locale,
      updatedBy: adminId,
    });
  }
  // A marketing draft with one address that did not ask for news.
  write(now - 2 * HOUR, {
    subject: "New in the shop: fresh curry leaves",
    body: "<p>Fresh curry leaves arrive every Thursday.</p>",
    to: [
      ...(news[0] ? [recipient(news[0])] : []),
      ...(quiet[0] ? [recipient(quiet[0])] : []),
    ],
    category: "marketing",
    individual: true,
  });
  // Just started: nothing in it yet.
  write(now - 30 * 60_000, { subject: "", body: "", to: [] });

  db.composedEmails.sort((a, b) => (a.id < b.id ? 1 : -1));
}
