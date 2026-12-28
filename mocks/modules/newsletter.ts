// Section 41: the newsletter. Since 2026-12-28 a yes counts at once in
// every place: an address signed up without a sign-in is subscribed from
// that moment (proof `single_opt_in`). `pending` is only a request of
// 2026-12-26 to 2026-12-28 that still waits for its link (7 days at
// most). The admin's list holds everybody who said yes, each once and read
// from where it is kept: the addresses without an account, and the
// customers whose news are on or were switched off again. Every entry says
// how its yes was given (`subscriptionSource`). The admin unsubscribes an
// entry for a person who asks (a pending request is deleted by it), deletes
// an address for good (never a customer: the entry is the account), and
// switches the sign-up of the shop on or off. An announcement (14) goes to
// the customers who switched the news on and to every subscribed address.
// Every yes leaves a proof record (`…/consents`), read only: an unsubscribe
// or a deletion marks it as withdrawn, and it is kept three more years.

import { z } from "zod";
import type {
  Customer,
  Locale,
  NewsletterConsent,
  NewsletterConsentPlace,
  NewsletterConsentProof,
  NewsletterConsentWithdrawnBy,
  NewsletterSettings,
  NewsletterSource,
  NewsletterStatus,
  NewsletterSubscriber,
  NewsletterSummary,
  NewsletterUnsubscribedBy,
  NotificationDetail,
  SubscriptionSource,
} from "../../src/lib/api/types/index.ts";
import type { Db } from "../db.ts";
import {
  enumParam,
  fail,
  json,
  idParam,
  newId,
  noContent,
  page,
  sortedCursorPage,
  validationFailed,
} from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";

/** An address as stored: the admin who unsubscribed it is named on reading. */
export interface NewsletterSubscriberRecord {
  id: string;
  /** Trimmed and in lower case: one record per address. */
  email: string;
  locale: Locale;
  status: NewsletterStatus;
  /** The sign-up in force. */
  subscribedAt: string;
  /**
   * What was recorded with the yes. `confirmedAt`: when the link of the
   * confirmation email was used; `null` while it waits and for a yes of
   * before 2026-12-26, which no email confirmed.
   */
  consent: {
    source: NewsletterSource;
    at: string;
    ip: string | null;
    userAgent: string | null;
    confirmedAt: string | null;
  };
  unsubscribedAt: string | null;
  unsubscribedBy: NewsletterUnsubscribedBy | null;
  unsubscribedByAdmin: string | null;
  /** The first sign-up of the address. */
  createdAt: string;
  updatedAt: string;
}

/**
 * What an account keeps of its yes and its no, next to the switch of the
 * customer (`communication.marketingOptIn`, `…OptInAt`, `…OptOutAt`). The
 * API keeps it in `communication` too: `marketingConsent`,
 * `marketingOptOutBy`, `marketingOptOutByAdmin`.
 */
export interface CustomerNewsRecord {
  /**
   * What was recorded with the yes. Absent for a yes from before
   * 2026-12-20 that left none: it was given in the profile.
   */
  consent?: {
    source: NewsletterSource;
    at: string;
    ip: string | null;
    userAgent: string | null;
    /**
     * Whether the customer was signed in to the account. Absent for a yes
     * in the footer from before the session was looked at.
     */
    signedIn?: boolean;
    /** When the link was used, for a yes given without the session. */
    confirmedAt?: string | null;
  };
  /** How the news were switched off; absent where it was not kept. */
  optOutBy?: NewsletterUnsubscribedBy;
  optOutByAdmin?: string;
}

/**
 * A consent record as stored: the admin who ended it is named on reading,
 * and whether the yes allows reminders of a cart follows from its status.
 */
export interface NewsletterConsentRecord extends Omit<
  NewsletterConsent,
  "withdrawnByAdmin" | "coversCartReminders"
> {
  withdrawnByAdmin: string | null;
}

/** The words beside the box, version 1 (until 2026-12-27). */
const WORDING: Record<Locale, string> = {
  en: "Send me news and offers from Radhe Foods by email. I can unsubscribe at any time.",
  de: "Ich möchte Neuigkeiten und Angebote von Radhe Foods per E-Mail erhalten. Die Abmeldung ist jederzeit möglich.",
};

/** Version 2, 2026-12-27 to 2026-12-28: it named reminders of a cart. */
const SECOND_WORDING_VERSION = 2;
const SECOND_WORDING: Record<Locale, string> = {
  en: "Send me news, offers and reminders of products left in my cart from Radhe Foods by email. I can unsubscribe at any time.",
  de: "Ich möchte Neuigkeiten, Angebote und Erinnerungen an Produkte in meinem Warenkorb von Radhe Foods per E-Mail erhalten. Die Abmeldung ist jederzeit möglich.",
};

/**
 * Version 3, since 2026-12-28, the owner's words (`marketingConsent` of
 * the shop settings), with the heading above the box.
 */
export const MARKETING_WORDING_VERSION = 3;
export const MARKETING_WORDING: Record<Locale, string> = {
  en: "I agree to receive exclusive deals and special promotions. I can unsubscribe at any time.",
  de: "Ich stimme zu, exklusive Angebote und Sonderaktionen zu erhalten. Ich kann mich jederzeit abmelden.",
};
export const MARKETING_LABEL: Record<Locale, string> = {
  en: "Marketing emails",
  de: "Marketing-E-Mails",
};

/**
 * Whether a yes allows reminders of a cart: since 2026-12-28 every record
 * that is in force, whichever words it was given to.
 */
function coversCartReminders(
  record: Pick<NewsletterConsentRecord, "status">,
): boolean {
  return record.status === "active";
}

/**
 * A signed-in customer agreed to newer words in the account (the demo
 * data: to version 2, while it was in force): the record took the new
 * words, time and place, and keeps what it said before under `earlier`.
 * Without a yes in force, nothing.
 */
export function renewConsent(db: Db, email: string, at: string): void {
  const record = db.newsletterConsents.find(
    (found) => found.email === email && found.status === "active",
  );
  if (!record) return;
  record.earlier.push({
    wording: record.wording ? { ...record.wording } : null,
    place: record.place,
    proof: record.proof,
    givenAt: record.givenAt,
  });
  record.wording = {
    version: SECOND_WORDING_VERSION,
    label: null,
    text: SECOND_WORDING[record.locale],
  };
  record.place = "profile";
  record.proof = "account";
  record.signedIn = true;
  record.givenAt = at;
}

/**
 * When a withdrawn record deletes itself: three years after the end of the
 * year of the withdrawal, so on the 1 January after those.
 */
function keptUntil(withdrawnAt: string): string {
  return iso(Date.UTC(new Date(withdrawnAt).getUTCFullYear() + 4, 0, 1));
}

/**
 * Ends the yes in force of an address: the record stays, with when and how
 * it ended and the day it deletes itself. Without one in force, nothing.
 */
function withdrawConsent(
  db: Db,
  email: string,
  by: NewsletterConsentWithdrawnBy,
  at: string,
  adminId?: string,
): void {
  const record = db.newsletterConsents.find(
    (found) => found.email === email && found.status === "active",
  );
  if (!record) return;
  record.status = "withdrawn";
  record.withdrawnAt = at;
  record.withdrawnBy = by;
  record.withdrawnByAdmin = by === "admin" ? (adminId ?? null) : null;
  record.deleteAfter = keptUntil(at);
}

function consentView(
  db: Db,
  record: NewsletterConsentRecord,
): NewsletterConsent {
  const admin = record.withdrawnByAdmin
    ? db.admins.find((found) => found.id === record.withdrawnByAdmin)
    : undefined;
  return {
    ...record,
    wording: record.wording ? { ...record.wording } : null,
    coversCartReminders: coversCartReminders(record),
    earlier: record.earlier.map((entry) => ({
      ...entry,
      wording: entry.wording ? { ...entry.wording } : null,
    })),
    withdrawnByAdmin: admin ? { id: admin.id, name: admin.name } : null,
  };
}

/** One line of the list, wherever it is kept. */
interface NewsletterEntry {
  /** The id of the address record, or of the customer. */
  id: string;
  kind: "address" | "customer";
  email: string;
  locale: Locale;
  status: NewsletterStatus;
  subscriptionSource: SubscriptionSource;
  subscribedAt: string;
  consent: NewsletterSubscriber["consent"];
  unsubscribedAt: string | null;
  unsubscribedBy: NewsletterUnsubscribedBy | null;
  unsubscribedByAdmin: string | null;
  /** The name of the customer, where there is one. */
  name: string | null;
  createdAt: string;
  updatedAt: string;
}

const STATUSES = ["pending", "subscribed", "unsubscribed"] as const;
const CONSENT_STATUSES = ["active", "withdrawn"] as const;
const SOURCES = ["signed_in", "guest", "unknown"] as const;
const LOCALES = ["en", "de"] as const;

/** The default in the code: the shop takes sign-ups. */
export const DEFAULT_NEWSLETTER_SETTINGS: NewsletterSettings = {
  enabled: true,
};

const settingsBody = z.strictObject({ enabled: z.boolean() });

/** An address without an account cannot have been signed in to one: a guest. */
function addressEntry(record: NewsletterSubscriberRecord): NewsletterEntry {
  return {
    id: record.id,
    kind: "address",
    email: record.email,
    locale: record.locale,
    status: record.status,
    subscriptionSource: "guest",
    subscribedAt: record.subscribedAt,
    consent: { ...record.consent },
    unsubscribedAt: record.unsubscribedAt,
    unsubscribedBy: record.unsubscribedBy,
    unsubscribedByAdmin: record.unsubscribedByAdmin,
    name: null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * Whether a customer is an entry: an active account whose news are on, or
 * were on once and are off. A customer who never said yes is none; an
 * account that is blocked or closed gets no news and is not listed, and
 * neither is a guest, who has no switch.
 */
function listed(customer: Customer): boolean {
  const { marketingOptIn, marketingOptOutAt } = customer.communication;
  return (
    customer.status === "active" &&
    customer.kind !== "guest" &&
    (marketingOptIn || marketingOptOutAt !== null)
  );
}

function customerEntry(db: Db, customer: Customer): NewsletterEntry {
  const news = db.newsletterCustomerNews.get(customer.id);
  const { marketingOptIn, marketingOptInAt, marketingOptOutAt } =
    customer.communication;
  const subscribedAt = marketingOptInAt ?? customer.createdAt;
  const consent = news?.consent;
  return {
    id: customer.id,
    kind: "customer",
    email: customer.email.toLowerCase(),
    locale: customer.locale,
    status: marketingOptIn ? "subscribed" : "unsubscribed",
    // No record of the yes: it is from before 2026-12-20 and was given in
    // the profile, which needs a sign-in. The footer, before it kept
    // whether there was a session, cannot be told any more.
    subscriptionSource:
      !consent || consent.signedIn === true
        ? "signed_in"
        : consent.signedIn === false
          ? "guest"
          : "unknown",
    subscribedAt,
    consent: {
      source: consent?.source ?? "profile",
      at: consent?.at ?? subscribedAt,
      ip: consent?.ip ?? null,
      userAgent: consent?.userAgent ?? null,
      confirmedAt: consent?.confirmedAt ?? null,
    },
    // Only an unsubscribed customer shows how the news went off.
    unsubscribedAt: marketingOptIn ? null : marketingOptOutAt,
    unsubscribedBy: marketingOptIn ? null : (news?.optOutBy ?? null),
    unsubscribedByAdmin: marketingOptIn ? null : (news?.optOutByAdmin ?? null),
    name:
      [customer.firstName, customer.lastName].filter(Boolean).join(" ") || null,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  };
}

/** Everybody who said yes: the addresses without an account, then the customers. */
function entries(db: Db): NewsletterEntry[] {
  return [
    ...db.newsletterSubscribers.map(addressEntry),
    ...db.customers
      .filter(listed)
      .map((customer) => customerEntry(db, customer)),
  ];
}

function subscriberView(db: Db, entry: NewsletterEntry): NewsletterSubscriber {
  const admin = entry.unsubscribedByAdmin
    ? db.admins.find((found) => found.id === entry.unsubscribedByAdmin)
    : undefined;
  return {
    id: entry.id,
    email: entry.email,
    locale: entry.locale,
    status: entry.status,
    subscriptionSource: entry.subscriptionSource,
    customer:
      entry.kind === "customer" ? { id: entry.id, name: entry.name } : null,
    source: entry.consent.source,
    subscribedAt: entry.subscribedAt,
    consent: { ...entry.consent },
    unsubscribedAt: entry.unsubscribedAt,
    unsubscribedBy: entry.unsubscribedBy,
    unsubscribedByAdmin: admin ? { id: admin.id, name: admin.name } : null,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

/** One entry, by the id of its address record or of its customer. */
function entryById(db: Db, id: string): NewsletterEntry {
  const found = entries(db).find((entry) => entry.id === id);
  if (!found) {
    throw fail(
      404,
      "NEWSLETTER_SUBSCRIBER_NOT_FOUND",
      "Newsletter subscriber not found.",
    );
  }
  return found;
}

/** How many addresses are subscribed: what an announcement by email adds to the customers. */
export function countNewsletterRecipients(db: Db): number {
  return db.newsletterSubscribers.filter(
    (record) => record.status === "subscribed",
  ).length;
}

/**
 * The addresses an announcement is sent to. An address that has an account,
 * or that belongs to a customer the announcement already reaches, is left
 * out: nobody gets the news twice.
 */
export function newsletterRecipients(db: Db): NewsletterSubscriberRecord[] {
  const served = new Set(
    db.customers
      .filter(
        (customer) =>
          customer.kind === "registered" ||
          customer.communication.marketingOptIn,
      )
      .map((customer) => customer.email.toLowerCase()),
  );
  return db.newsletterSubscribers.filter(
    (record) => record.status === "subscribed" && !served.has(record.email),
  );
}

/**
 * Queues the email of an announcement for an address without an account:
 * the address in `to`, no customer, in the language of the sign-up.
 */
export function queueNewsletterEmail(
  db: Db,
  subscriber: NewsletterSubscriberRecord,
  announcement: {
    id: string;
    productId?: string;
    subject: { en: string; de?: string | null };
    data: Record<string, unknown>;
  },
  now: number,
): void {
  const at = iso(now);
  const record: NotificationDetail = {
    id: newId(now),
    type: "announcement",
    channel: "email",
    to: subscriber.email,
    customerId: null,
    orderId: null,
    orderNumber: null,
    productId: announcement.productId ?? null,
    returnId: null,
    refundId: null,
    announcementId: announcement.id,
    quotationId: null,
    emailId: null,
    from: null,
    cc: [],
    bcc: [],
    locale: subscriber.locale,
    subject:
      (subscriber.locale === "de" ? announcement.subject.de : null) ||
      announcement.subject.en,
    attachments: [],
    // Queued first, as for a customer: an announcement can be withdrawn while it waits.
    status: "queued",
    attempts: 0,
    maxAttempts: 6,
    nextAttemptAt: at,
    sentAt: null,
    providerMessageId: null,
    delivery: null,
    lastError: null,
    reason: null,
    history: [],
    createdAt: at,
    updatedAt: at,
    data: announcement.data,
  };
  db.notifications.push(record);
}

// --- Demo data ---------------------------------------------------------------

const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const FIREFOX =
  "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

/**
 * Addresses in all three statuses and both languages: two that wait for
 * their confirmation, one unsubscribed by the link of an email, one by an
 * admin, one that signed up again after it had unsubscribed, and one whose
 * request carried no browser. And the yes of a few customers, so that the
 * list has all three subscription sources and customers who switched the
 * news off again. Each yes that counts has its consent record: given
 * without a confirmation link, confirmed by the link, given signed in, or
 * taken over from before 2026-12-26.
 */
export function seedNewsletter(db: Db, now: number, adminId: string): void {
  db.newsletterSettings = { ...DEFAULT_NEWSLETTER_SETTINGS };

  /** The proof of one yes, written when it starts to count. */
  const prove = (input: {
    email: string;
    customerId?: string;
    locale: Locale;
    place: NewsletterConsentPlace;
    proof: NewsletterConsentProof;
    signedIn?: boolean;
    at: string;
    ip: string | null;
    userAgent: string | null;
    confirmedAt?: string | null;
    /** The words of version 2, which named reminders of a cart; left out: version 1. */
    reminders?: boolean;
  }): NewsletterConsentRecord => {
    const confirmed = input.confirmedAt ?? null;
    const record: NewsletterConsentRecord = {
      id: newId(Date.parse(confirmed ?? input.at)),
      email: input.email,
      customerId: input.customerId ?? null,
      status: "active",
      place: input.place,
      proof: input.proof,
      signedIn: input.signedIn ?? false,
      locale: input.locale,
      // A yes of before 2026-12-26 kept no words. One without a
      // confirmation link is of 2026-12-28 or later: the words of today,
      // with their heading.
      wording:
        input.proof === "recorded_earlier"
          ? null
          : input.proof === "single_opt_in"
            ? {
                version: MARKETING_WORDING_VERSION,
                label: MARKETING_LABEL[input.locale],
                text: MARKETING_WORDING[input.locale],
              }
            : input.reminders
              ? {
                  version: SECOND_WORDING_VERSION,
                  label: null,
                  text: SECOND_WORDING[input.locale],
                }
              : { version: 1, label: null, text: WORDING[input.locale] },
      earlier: [],
      givenAt: input.at,
      ip: input.ip,
      userAgent: input.userAgent,
      confirmedAt: confirmed,
      confirmedIp: confirmed ? input.ip : null,
      confirmedUserAgent: confirmed ? input.userAgent : null,
      withdrawnAt: null,
      withdrawnBy: null,
      withdrawnByAdmin: null,
      deleteAfter: null,
      createdAt: confirmed ?? input.at,
    };
    db.newsletterConsents.push(record);
    return record;
  };

  /**
   * An address without an account. `confirmed`: minutes until the link was
   * used; `null`: a yes of before 2026-12-26, which no email confirmed;
   * `"waiting"`: the link was not used yet (`pending`, no proof record);
   * `"at_once"`: subscribed without a link, as since 2026-12-28.
   */
  const signUp = (
    email: string,
    locale: Locale,
    at: number,
    consent: {
      ip?: string | null;
      userAgent?: string | null;
      source?: NewsletterSource;
      confirmed?: number | null | "waiting" | "at_once";
    } = {},
  ): NewsletterSubscriberRecord => {
    const confirmed = consent.confirmed ?? null;
    const confirmedAt =
      typeof confirmed === "number" ? iso(at + confirmed * 60_000) : null;
    const record: NewsletterSubscriberRecord = {
      id: newId(at),
      email,
      locale,
      status: confirmed === "waiting" ? "pending" : "subscribed",
      subscribedAt: iso(at),
      consent: {
        source: consent.source ?? "footer",
        at: iso(at),
        ip: consent.ip === undefined ? "203.0.113.7" : consent.ip,
        userAgent: consent.userAgent === undefined ? CHROME : consent.userAgent,
        confirmedAt,
      },
      unsubscribedAt: null,
      unsubscribedBy: null,
      unsubscribedByAdmin: null,
      createdAt: iso(at),
      updatedAt: iso(at),
    };
    db.newsletterSubscribers.push(record);
    if (confirmed !== "waiting") {
      prove({
        email,
        locale,
        place: record.consent.source,
        proof:
          confirmed === "at_once"
            ? "single_opt_in"
            : confirmedAt
              ? "double_opt_in"
              : "recorded_earlier",
        at: record.consent.at,
        ip: record.consent.ip,
        userAgent: record.consent.userAgent,
        confirmedAt,
      });
    }
    return record;
  };
  const leave = (
    record: NewsletterSubscriberRecord,
    by: NewsletterUnsubscribedBy,
    at: number,
  ) => {
    record.status = "unsubscribed";
    record.unsubscribedAt = iso(at);
    record.unsubscribedBy = by;
    record.unsubscribedByAdmin = by === "admin" ? adminId : null;
    record.updatedAt = iso(at);
    withdrawConsent(db, record.email, by, iso(at), adminId);
  };

  // Two requests of before 2026-12-28 that ticked the box and have not used
  // the link yet: in the footer, and as a guest at checkout. They get
  // nothing.
  signUp("jonas.weber@example.com", "de", now - 2 * HOUR, {
    ip: "198.51.100.201",
    confirmed: "waiting",
  });
  signUp("priya.nair@example.com", "en", now - 3 * DAY, {
    source: "checkout",
    userAgent: SAFARI,
    confirmed: "waiting",
  });

  // Confirmed by the link of the email: in the footer, at checkout.
  signUp("gita.sharma@example.com", "de", now - 3 * HOUR, {
    ip: "198.51.100.24",
    userAgent: SAFARI,
    confirmed: 4,
  });
  signUp("oliver.klein@example.org", "de", now - 26 * HOUR, {
    source: "checkout",
    confirmed: 35,
  });
  // Subscribed at once, without a link, and told so by the notice.
  signUp("amara.okafor@example.com", "en", now - 4 * DAY, {
    ip: "192.0.2.61",
    userAgent: FIREFOX,
    confirmed: "at_once",
  });
  // The rest said yes under the old rule: never confirmed by email.
  signUp("farid.rahimi@example.net", "en", now - 9 * DAY, {
    userAgent: SAFARI,
  });
  // The request carried neither an address nor a browser.
  signUp("helga.vogt@example.org", "de", now - 15 * DAY, {
    ip: null,
    userAgent: null,
  });
  signUp("tanvi.desai@example.com", "en", now - 22 * DAY, {
    ip: "198.51.100.140",
  });

  // Signed up, unsubscribed by the link, and signed up again: the first
  // sign-up stays as `createdAt`, the yes in force is the new one.
  const again = signUp("mateo.alvarez@example.com", "en", now - 60 * DAY, {
    userAgent: FIREFOX,
  });
  withdrawConsent(db, again.email, "link", iso(now - 20 * DAY));
  again.subscribedAt = iso(now - 6 * DAY);
  again.consent = {
    source: "footer",
    at: iso(now - 6 * DAY),
    ip: "192.0.2.118",
    userAgent: CHROME,
    confirmedAt: iso(now - 6 * DAY + 9 * 60_000),
  };
  again.updatedAt = iso(now - 6 * DAY);
  // The new sign-up agreed to the words of version 2, which named the reminders.
  prove({
    email: again.email,
    locale: again.locale,
    place: "footer",
    proof: "double_opt_in",
    at: again.consent.at,
    ip: again.consent.ip,
    userAgent: again.consent.userAgent,
    confirmedAt: again.consent.confirmedAt,
    reminders: true,
  });

  leave(
    signUp("sophie.lang@example.org", "de", now - 34 * DAY, {
      userAgent: SAFARI,
    }),
    "link",
    now - 11 * DAY,
  );
  leave(
    signUp("ravi.menon@example.com", "en", now - 48 * DAY, {
      ip: "198.51.100.9",
    }),
    "admin",
    now - 2 * DAY,
  );

  // --- Customers ---------------------------------------------------------------
  // A customer with the news on and no record here said yes in the profile
  // before 2026-12-20: "Signed in", nothing else recorded. These say more.
  const accounts = db.customers.filter(
    (customer) => customer.status === "active" && customer.kind !== "guest",
  );
  const on = accounts.filter(
    (customer) => customer.communication.marketingOptIn,
  );
  const off = accounts.filter(
    (customer) =>
      !customer.communication.marketingOptIn &&
      customer.communication.marketingOptOutAt === null,
  );
  const yes = (
    customer: Customer | undefined,
    consent: Omit<NonNullable<CustomerNewsRecord["consent"]>, "at">,
    at?: number,
  ) => {
    if (!customer) return;
    if (at !== undefined) customer.communication.marketingOptInAt = iso(at);
    const given = customer.communication.marketingOptInAt ?? customer.createdAt;
    // Without the session of the account the yes counts by the link.
    const confirmedAt =
      at !== undefined && consent.signedIn === false
        ? iso(at + 6 * 60_000)
        : null;
    db.newsletterCustomerNews.set(customer.id, {
      consent: { ...consent, at: given, confirmedAt },
    });
    prove({
      email: customer.email.toLowerCase(),
      customerId: customer.id,
      locale: customer.locale,
      place: consent.source,
      // A yes with no date here is one of before 2026-12-26.
      proof:
        at === undefined
          ? "recorded_earlier"
          : consent.signedIn
            ? "account"
            : "double_opt_in",
      signedIn: consent.signedIn === true,
      at: given,
      ip: consent.ip,
      userAgent: consent.userAgent,
      confirmedAt,
    });
  };
  const no = (
    customer: Customer | undefined,
    at: number,
    by?: NewsletterUnsubscribedBy,
  ) => {
    if (!customer) return;
    const { communication } = customer;
    // The news were on once: a day after the account was created.
    communication.marketingOptInAt ??= iso(
      Date.parse(customer.createdAt) + DAY,
    );
    communication.marketingOptOutAt = iso(at);
    customer.updatedAt = iso(at);
    // A no from before the way was kept left no proof record either.
    if (!by) return;
    const email = customer.email.toLowerCase();
    if (!db.newsletterConsents.some((found) => found.email === email)) {
      // The yes it ends: given in the profile, taken over as it was.
      prove({
        email,
        customerId: customer.id,
        locale: customer.locale,
        place: "profile",
        proof: "recorded_earlier",
        signedIn: true,
        at: communication.marketingOptInAt,
        ip: null,
        userAgent: null,
      });
    }
    withdrawConsent(db, email, by, iso(at), adminId);
    db.newsletterCustomerNews.set(customer.id, {
      ...db.newsletterCustomerNews.get(customer.id),
      optOutBy: by,
      ...(by === "admin" ? { optOutByAdmin: adminId } : {}),
    });
  };

  // The address of the account, typed into the footer before the session
  // was looked at: it cannot be told any more ("Unknown").
  yes(on[0], { source: "footer", ip: "192.0.2.201", userAgent: CHROME });
  // Typed into the footer without the session of the account ("Guest").
  yes(
    on[1],
    {
      source: "footer",
      ip: "198.51.100.77",
      userAgent: SAFARI,
      signedIn: false,
    },
    now - 30 * HOUR,
  );
  // In the footer, signed in to the account of the address.
  yes(
    on[2],
    { source: "footer", ip: "203.0.113.90", userAgent: CHROME, signedIn: true },
    now - 12 * HOUR,
  );
  // The switch of the profile, since the yes is recorded there too.
  yes(
    on[3],
    {
      source: "profile",
      ip: "192.0.2.14",
      userAgent: FIREFOX,
      signedIn: true,
    },
    now - 2 * DAY,
  );

  // Switched off again: in the profile, before the way was kept, by the
  // link of an email (after a yes in the footer as a guest), by an admin.
  no(off[0], now - 5 * DAY, "profile");
  no(off[1], now - 40 * DAY);
  yes(off[2], {
    source: "footer",
    ip: null,
    userAgent: null,
    signedIn: false,
  });
  no(off[2], now - 8 * DAY, "link");
  no(off[3], now - 3 * DAY, "admin");

  // The box at sign-up: the account starts with the news on.
  yes(
    on[4],
    {
      source: "registration",
      ip: "203.0.113.45",
      userAgent: SAFARI,
      signedIn: true,
    },
    now - 20 * HOUR,
  );
  // Every other customer with the news on said yes in the profile before
  // 2026-12-26: taken over as it was, with nothing else recorded.
  for (const customer of on) {
    if (db.newsletterCustomerNews.has(customer.id)) continue;
    prove({
      email: customer.email.toLowerCase(),
      customerId: customer.id,
      locale: customer.locale,
      place: "profile",
      proof: "recorded_earlier",
      signedIn: true,
      at: customer.communication.marketingOptInAt ?? customer.createdAt,
      ip: null,
      userAgent: null,
    });
  }
}

// --- Routes --------------------------------------------------------------------

export function registerNewsletter(router: Router): void {
  const base = "/v1/admin/newsletter";
  const read = { permission: "notifications.read" };
  const manage = { permission: "notifications.manage" };

  router.get(`${base}/settings`, read, (ctx) =>
    json({ settings: ctx.db.newsletterSettings }),
  );

  router.put(`${base}/settings`, manage, async (ctx) => {
    ctx.db.newsletterSettings = await ctx.body(settingsBody);
    return json({ settings: ctx.db.newsletterSettings });
  });

  router.get(`${base}/summary`, read, (ctx) => {
    const subscribers: Record<NewsletterStatus, number> = {
      pending: 0,
      subscribed: 0,
      unsubscribed: 0,
    };
    const consents = { active: 0, withdrawn: 0 };
    for (const record of ctx.db.newsletterConsents) {
      consents[record.status] += 1;
    }
    for (const record of ctx.db.newsletterSubscribers) {
      subscribers[record.status] += 1;
    }
    // The customers with the news switched on in their account.
    const customers = ctx.db.customers.filter(
      (customer) =>
        customer.status === "active" && customer.communication.marketingOptIn,
    ).length;
    // The same recipients by how they said yes.
    const sources: NewsletterSummary["sources"] = {
      signed_in: 0,
      guest: 0,
      unknown: 0,
    };
    for (const entry of entries(ctx.db)) {
      if (entry.status === "subscribed") sources[entry.subscriptionSource] += 1;
    }
    const summary: NewsletterSummary = {
      enabled: ctx.db.newsletterSettings.enabled,
      subscribers,
      customers,
      // Pending addresses are not in it.
      recipients: subscribers.subscribed + customers,
      sources,
      consents,
    };
    return json(summary);
  });

  const filtered = (ctx: { db: Db; query: URLSearchParams }) => {
    const status = enumParam(ctx.query, "status", STATUSES);
    const source = enumParam(ctx.query, "subscriptionSource", SOURCES);
    const locale = enumParam(ctx.query, "locale", LOCALES);
    const q = ctx.query.get("q")?.trim() || undefined;
    if (q !== undefined && (q.length < 2 || q.length > 100)) {
      throw validationFailed([
        {
          field: "q",
          problems: [
            q.length < 2
              ? "q must be longer than or equal to 2 characters"
              : "q must be shorter than or equal to 100 characters",
          ],
        },
      ]);
    }
    return entries(ctx.db).filter(
      (entry) =>
        (!status || entry.status === status) &&
        (!source || entry.subscriptionSource === source) &&
        (!locale || entry.locale === locale) &&
        // The beginning of the address.
        (!q || entry.email.startsWith(q.toLowerCase())),
    );
  };

  router.get(`${base}/subscribers/count`, read, (ctx) =>
    json({ total: filtered(ctx).length }),
  );

  router.get(`${base}/subscribers`, read, (ctx) => {
    // The latest yes first unless sorted.
    const query = new URLSearchParams(ctx.query);
    if (!query.get("sort")) query.set("sort", "subscribedAt:desc");
    const result = sortedCursorPage(filtered(ctx), query, {
      createdAt: (entry) => entry.createdAt,
      subscribedAt: (entry) => entry.subscribedAt,
      email: (entry) => entry.email,
      status: (entry) => entry.status,
    });
    return json({
      ...result,
      items: result.items.map((entry) => subscriberView(ctx.db, entry)),
    });
  });

  router.get(`${base}/subscribers/:id`, read, (ctx) =>
    json({
      subscriber: subscriberView(
        ctx.db,
        entryById(ctx.db, ctx.params.id ?? ""),
      ),
    }),
  );

  router.post(`${base}/subscribers/:id/unsubscribe`, manage, (ctx) => {
    const id = ctx.params.id ?? "";
    const entry = entryById(ctx.db, id);
    if (entry.status === "pending") {
      // Nothing is subscribed yet: the request is given up and deleted.
      ctx.db.newsletterSubscribers = ctx.db.newsletterSubscribers.filter(
        (found) => found.id !== id,
      );
      return json({
        subscriber: subscriberView(ctx.db, {
          ...entry,
          status: "unsubscribed",
          unsubscribedAt: iso(ctx.now),
        }),
      });
    }
    // Who is unsubscribed already stays as it is.
    if (entry.status === "subscribed") {
      const at = iso(ctx.now);
      if (entry.kind === "customer") {
        // The news of the account are switched off.
        const customer = ctx.db.customers.find((found) => found.id === id);
        if (customer) {
          customer.communication.marketingOptIn = false;
          customer.communication.marketingOptOutAt = at;
          customer.updatedAt = at;
          ctx.db.newsletterCustomerNews.set(id, {
            ...ctx.db.newsletterCustomerNews.get(id),
            optOutBy: "admin",
            optOutByAdmin: ctx.admin.id,
          });
        }
      } else {
        const record = ctx.db.newsletterSubscribers.find(
          (found) => found.id === id,
        );
        if (record) {
          record.status = "unsubscribed";
          record.unsubscribedAt = at;
          record.unsubscribedBy = "admin";
          record.unsubscribedByAdmin = ctx.admin.id;
          record.updatedAt = at;
        }
      }
      // The proof of the yes gets its end.
      withdrawConsent(ctx.db, entry.email, "admin", at, ctx.admin.id);
    }
    return json({ subscriber: subscriberView(ctx.db, entryById(ctx.db, id)) });
  });

  router.delete(`${base}/subscribers/:id`, manage, (ctx) => {
    const entry = entryById(ctx.db, ctx.params.id ?? "");
    // A customer is not removed here: the entry is the account.
    if (entry.kind === "customer") {
      throw fail(
        409,
        "NEWSLETTER_SUBSCRIBER_IS_CUSTOMER",
        "This subscriber is a customer account. Unsubscribe it instead; the account itself is closed by the customer.",
      );
    }
    // The address record is gone for good. A yes that was in force ends
    // with it; its proof stays for the three years.
    ctx.db.newsletterSubscribers = ctx.db.newsletterSubscribers.filter(
      (found) => found.id !== entry.id,
    );
    withdrawConsent(ctx.db, entry.email, "admin", iso(ctx.now), ctx.admin.id);
    return noContent();
  });

  // --- Consent records: read only --------------------------------------------

  router.get(`${base}/consents`, read, (ctx) => {
    const status = enumParam(ctx.query, "status", CONSENT_STATUSES);
    const customerId = idParam(ctx.query, "customerId");
    const q = ctx.query.get("q")?.trim().toLowerCase() || undefined;
    if (q !== undefined && q.length > 254) {
      throw validationFailed([
        {
          field: "q",
          problems: ["q must be shorter than or equal to 254 characters"],
        },
      ]);
    }
    const rows = ctx.db.newsletterConsents
      .filter(
        (record) =>
          (!status || record.status === status) &&
          (!customerId || record.customerId === customerId) &&
          // The beginning of the address.
          (!q || record.email.startsWith(q)),
      )
      // Newest first.
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const result = page(rows, ctx.query, 25);
    return json({
      ...result,
      items: result.items.map((record) => consentView(ctx.db, record)),
    });
  });

  router.get(`${base}/consents/:id`, read, (ctx) => {
    const record = ctx.db.newsletterConsents.find(
      (found) => found.id === ctx.params.id,
    );
    if (!record) {
      throw fail(
        404,
        "NEWSLETTER_SUBSCRIBER_NOT_FOUND",
        "Consent record not found.",
      );
    }
    return json({ consent: consentView(ctx.db, record) });
  });
}
