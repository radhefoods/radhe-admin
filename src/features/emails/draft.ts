import type {
  ComposedEmail,
  ComposedEmailInput,
  CustomerRef,
  EmailCategory,
  EmailProblem,
  EmailProblemCode,
  EmailRecipientInput,
  EmailToRecipient,
  Locale,
} from "@/lib/api/types";

// What the composer holds of a draft between two saves, and the rules that
// need no API: what a save sends, what changed since the last one, and
// which of the API's problems still stand.

/** A recipient in the form: a customer of the shop, or a typed address. */
export interface Recipient {
  email: string;
  customer: CustomerRef | null;
  /**
   * A marketing draft, as saved: whether the address asked for news.
   * `null`: not known (another category, or added since the last save).
   */
  marketingConsent: boolean | null;
}

/**
 * The lines an email ends with:
 *
 *   standard  the signature of the settings, in the language of the email
 *   own       lines written for this email only (`signatureText`)
 *   stored    lines of its own that the API keeps and does not show while
 *             the signature is switched off; a save leaves them alone
 */
export type SignatureKind = "standard" | "own" | "stored";

export interface Draft {
  senderId: string;
  category: EmailCategory;
  locale: Locale;
  to: Recipient[];
  cc: Recipient[];
  bcc: Recipient[];
  individual: boolean;
  subject: string;
  signatureEnabled: boolean;
  signatureKind: SignatureKind;
  /** With `own`: the lines. */
  signatureText: string;
}

/** A part of the form, or the text of the editor. */
export type DraftField = keyof Draft | "body";

const LISTS = ["to", "cc", "bcc"] as const;
type ListField = (typeof LISTS)[number];

const isList = (field: keyof Draft): field is ListField =>
  (LISTS as readonly string[]).includes(field);

function recipientOf(
  recipient: Omit<EmailToRecipient, "marketingConsent"> & {
    marketingConsent?: boolean | null;
  },
): Recipient {
  return {
    email: recipient.email,
    customer: recipient.customer,
    marketingConsent: recipient.marketingConsent ?? null,
  };
}

/** The form of a draft as the API has it. */
export function draftOf(email: ComposedEmail): Draft {
  const own = email.signature.custom;
  return {
    senderId: email.senderId,
    category: email.category,
    locale: email.locale,
    to: email.to.map(recipientOf),
    cc: email.cc.map(recipientOf),
    bcc: email.bcc.map(recipientOf),
    individual: email.individual,
    subject: email.subject,
    signatureEnabled: email.signature.enabled,
    signatureKind: !own
      ? "standard"
      : email.signature.text === null
        ? "stored"
        : "own",
    signatureText: own ? (email.signature.text ?? "") : "",
  };
}

const inputOfRecipient = (recipient: Recipient): EmailRecipientInput =>
  recipient.customer
    ? { customerId: recipient.customer.id }
    : { email: recipient.email };

/**
 * What a save sends: the whole form, so that the draft of the API is the
 * one on the screen. A marketing email has no copies and always goes to
 * each address on its own: its copies are sent empty, and the switch is
 * left as it is stored.
 */
export function inputOf(draft: Draft, body: string): ComposedEmailInput {
  const marketing = draft.category === "marketing";
  const own = draft.signatureText.trim();
  return {
    senderId: draft.senderId,
    category: draft.category,
    locale: draft.locale,
    to: draft.to.map(inputOfRecipient),
    cc: marketing ? [] : draft.cc.map(inputOfRecipient),
    bcc: marketing ? [] : draft.bcc.map(inputOfRecipient),
    ...(marketing ? {} : { individual: draft.individual }),
    subject: draft.subject,
    body,
    signature: {
      enabled: draft.signatureEnabled,
      ...(draft.signatureKind === "stored"
        ? {}
        : { text: draft.signatureKind === "own" && own ? own : null }),
    },
  };
}

const identity = (list: readonly Recipient[]): string =>
  list
    .map((recipient) => `${recipient.email}|${recipient.customer?.id ?? ""}`)
    .join("\n");

function sameField(field: keyof Draft, a: Draft, b: Draft): boolean {
  if (isList(field)) return identity(a[field]) === identity(b[field]);
  if (field === "signatureText") {
    // The lines count only while the email has lines of its own.
    return (
      (a.signatureKind !== "own" && b.signatureKind !== "own") ||
      a.signatureText === b.signatureText
    );
  }
  return a[field] === b[field];
}

const FIELDS: readonly (keyof Draft)[] = [
  "senderId",
  "category",
  "locale",
  "to",
  "cc",
  "bcc",
  "individual",
  "subject",
  "signatureEnabled",
  "signatureKind",
  "signatureText",
];

/** The parts of the form that differ from the saved draft. */
export function changedFields(form: Draft, saved: Draft): Set<keyof Draft> {
  return new Set(FIELDS.filter((field) => !sameField(field, form, saved)));
}

/**
 * The form after the API answered with another state of the draft: a part
 * the admin did not change since `base` takes the answer; a part that was
 * changed stays as typed.
 */
export function mergedDraft(form: Draft, base: Draft, next: Draft): Draft {
  const merged = { ...form };
  const take = <K extends keyof Draft>(field: K) => {
    if (sameField(field, form, base)) merged[field] = next[field];
  };
  for (const field of FIELDS) take(field);
  return merged;
}

/** The parts of the form each problem of the API speaks of. */
const PROBLEM_FIELDS: Record<EmailProblemCode, readonly DraftField[]> = {
  sender: ["senderId"],
  recipient: ["to"],
  subject: ["subject"],
  body: ["body"],
  copies: ["cc", "bcc", "individual", "category"],
  consent: ["to", "category"],
};

/**
 * The problems of the saved draft that still stand: one whose part of the
 * form was changed since is asked of the API again with the next save.
 */
export function openProblems(
  problems: readonly EmailProblem[],
  changed: ReadonlySet<DraftField>,
): EmailProblem[] {
  return problems.filter(
    (problem) =>
      !(PROBLEM_FIELDS[problem.code] ?? []).some((field) => changed.has(field)),
  );
}

/** Where a problem is shown in the form. */
export const PROBLEM_PLACE: Record<
  EmailProblemCode,
  "senderId" | "to" | "subject" | "body" | "copies"
> = {
  sender: "senderId",
  recipient: "to",
  subject: "subject",
  body: "body",
  copies: "copies",
  consent: "to",
};

/** The form without some addresses of `to` (the ones without consent). */
export function withoutAddresses(
  draft: Draft,
  addresses: readonly string[],
): Draft {
  const gone = new Set(addresses.map((address) => address.toLowerCase()));
  return {
    ...draft,
    to: draft.to.filter(
      (recipient) => !gone.has(recipient.email.toLowerCase()),
    ),
  };
}
