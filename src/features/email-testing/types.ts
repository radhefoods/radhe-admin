// Section 37: email testing. TEMPORARY: the owner chooses the design of the
// shop's emails with it, and then the backend removes its three calls. This
// folder goes with them; `docs/features/shop-settings.md` lists every place
// to delete. The long version is docs/reference/backend/email-testing.md.

import type { Locale } from "@/lib/api/types";

/** One email the shop can send, with the languages it exists in. */
export interface EmailTestType {
  /** `order_confirmed` */
  type: string;
  /** `Orders`: the heading it stands under in the form. */
  group: string;
  label: string;
  /** Four types exist in English only: `["en"]`. */
  locales: Locale[];
}

/** `current` (the design in use), then `01` to `20`. */
export interface EmailTestDesign {
  id: string;
  name: string;
  /** One sentence on what differs from the design in use. */
  summary: string;
}

/** `GET /email-testing/options`: what the form offers. */
export interface EmailTestOptions {
  types: EmailTestType[];
  designs: EmailTestDesign[];
  locales: Locale[];
  /** `ses`, `smtp` or `console`. With `console` the server delivers nothing. */
  provider: string;
}

/** What a preview and a send have in common. */
export interface EmailTestChoice {
  type: string;
  design: string;
  locale: Locale;
}

/** `POST /email-testing/preview`: the email as a page, without sending it. */
export interface EmailTestPreview extends EmailTestChoice {
  subject: string;
  /** The whole document, with its pictures written into it. */
  html: string;
  text: string;
}

export interface EmailTestSendInput extends EmailTestChoice {
  to: string;
}

interface EmailTestSendBase extends EmailTestSendInput {
  /** Starts with `[Test <design>]`. */
  subject: string;
  provider: string;
}

/** The mail service has taken the email. Not: it arrived in a mailbox. */
export interface EmailTestSent extends EmailTestSendBase {
  status: "sent";
  /** The id the mail service gave the email, or `null` when it gives none. */
  messageId: string | null;
  /** How many pictures travel inside the email. */
  pictures: number;
}

/** The mail service refused the email or could not be reached. */
export interface EmailTestFailed extends EmailTestSendBase {
  status: "failed";
  error: {
    /** What the mail service answered, in its words. */
    message: string;
    /** Whether sending again can help. */
    retryable: boolean;
  };
}

/** `POST /email-testing/send`: `200` in both cases; `status` says which. */
export type EmailTestSendResult = EmailTestSent | EmailTestFailed;
