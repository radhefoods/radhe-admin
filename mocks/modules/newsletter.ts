// Section 41: the newsletter. A visitor signs up in the footer of the shop
// with an email address and is subscribed at once: no account, no
// confirmation email. The admin's list holds everybody who said yes, each
// once and read from where it is kept: these addresses, and the customers
// whose news are on or were switched off again. Every entry says how its
// yes was given (`subscriptionSource`). The admin unsubscribes an entry for
// a person who asks, deletes an address for good (never a customer: the
// entry is the account), and switches the sign-up of the shop on or off.
// An announcement (14) goes to the customers who switched the news on and
// to every subscribed address.

import { z } from "zod";
import type {
  Customer,
  Locale,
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
  newId,
  noContent,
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
  /** What there is to show for the yes: no email confirmed the address. */
  consent: {
    source: "footer";
    at: string;
    ip: string | null;
    userAgent: string | null;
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
  };
  /** How the news were switched off; absent where it was not kept. */
  optOutBy?: NewsletterUnsubscribedBy;
  optOutByAdmin?: string;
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

const STATUSES = ["subscribed", "unsubscribed"] as const;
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
 * Addresses in both statuses and both languages: one unsubscribed by the
 * link of an email, one by an admin, one that signed up again after it had
 * unsubscribed, and one whose request carried no browser. And the yes of a
 * few customers, so that the list has all three subscription sources and
 * customers who switched the news off again.
 */
export function seedNewsletter(db: Db, now: number, adminId: string): void {
  db.newsletterSettings = { ...DEFAULT_NEWSLETTER_SETTINGS };

  const signUp = (
    email: string,
    locale: Locale,
    at: number,
    consent: { ip?: string | null; userAgent?: string | null } = {},
  ): NewsletterSubscriberRecord => {
    const record: NewsletterSubscriberRecord = {
      id: newId(at),
      email,
      locale,
      status: "subscribed",
      subscribedAt: iso(at),
      consent: {
        source: "footer",
        at: iso(at),
        ip: consent.ip === undefined ? "203.0.113.7" : consent.ip,
        userAgent: consent.userAgent === undefined ? CHROME : consent.userAgent,
      },
      unsubscribedAt: null,
      unsubscribedBy: null,
      unsubscribedByAdmin: null,
      createdAt: iso(at),
      updatedAt: iso(at),
    };
    db.newsletterSubscribers.push(record);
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
  };

  signUp("gita.sharma@example.com", "de", now - 3 * HOUR, {
    ip: "198.51.100.24",
    userAgent: SAFARI,
  });
  signUp("oliver.klein@example.org", "de", now - 26 * HOUR);
  signUp("amara.okafor@example.com", "en", now - 4 * DAY, {
    ip: "192.0.2.61",
    userAgent: FIREFOX,
  });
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
  again.subscribedAt = iso(now - 6 * DAY);
  again.consent = {
    source: "footer",
    at: iso(now - 6 * DAY),
    ip: "192.0.2.118",
    userAgent: CHROME,
  };
  again.updatedAt = iso(now - 6 * DAY);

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
    db.newsletterCustomerNews.set(customer.id, {
      consent: {
        ...consent,
        at: customer.communication.marketingOptInAt ?? customer.createdAt,
      },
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
    if (!by) return;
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
      subscribed: 0,
      unsubscribed: 0,
    };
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
      recipients: subscribers.subscribed + customers,
      sources,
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
    // The record and its consent are gone for good.
    ctx.db.newsletterSubscribers = ctx.db.newsletterSubscribers.filter(
      (found) => found.id !== entry.id,
    );
    return noContent();
  });
}
