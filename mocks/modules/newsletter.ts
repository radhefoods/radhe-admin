// Section 41: the newsletter for visitors. A visitor signs up in the footer
// of the shop with an email address and is subscribed at once: no account,
// no confirmation email. The admin lists these addresses, unsubscribes one
// for a person who asks, deletes one for good, and switches the sign-up of
// the shop on or off. An announcement (14) goes to the customers who
// switched the news on and to every subscribed address.

import { z } from "zod";
import type {
  Locale,
  NewsletterSettings,
  NewsletterStatus,
  NewsletterSubscriber,
  NewsletterSummary,
  NewsletterUnsubscribedBy,
  NotificationDetail,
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

const STATUSES = ["subscribed", "unsubscribed"] as const;
const LOCALES = ["en", "de"] as const;

/** The default in the code: the shop takes sign-ups. */
export const DEFAULT_NEWSLETTER_SETTINGS: NewsletterSettings = {
  enabled: true,
};

const settingsBody = z.strictObject({ enabled: z.boolean() });

function subscriberView(
  db: Db,
  record: NewsletterSubscriberRecord,
): NewsletterSubscriber {
  const admin = record.unsubscribedByAdmin
    ? db.admins.find((entry) => entry.id === record.unsubscribedByAdmin)
    : undefined;
  return {
    id: record.id,
    email: record.email,
    locale: record.locale,
    status: record.status,
    source: record.consent.source,
    subscribedAt: record.subscribedAt,
    consent: { ...record.consent },
    unsubscribedAt: record.unsubscribedAt,
    unsubscribedBy: record.unsubscribedBy,
    unsubscribedByAdmin: admin ? { id: admin.id, name: admin.name } : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function subscriberById(db: Db, id: string): NewsletterSubscriberRecord {
  const found = db.newsletterSubscribers.find((entry) => entry.id === id);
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
 * unsubscribed, and one whose request carried no browser.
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
    const summary: NewsletterSummary = {
      enabled: ctx.db.newsletterSettings.enabled,
      subscribers,
      customers,
      recipients: subscribers.subscribed + customers,
    };
    return json(summary);
  });

  const filtered = (ctx: { db: Db; query: URLSearchParams }) => {
    const status = enumParam(ctx.query, "status", STATUSES);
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
    return ctx.db.newsletterSubscribers.filter(
      (record) =>
        (!status || record.status === status) &&
        (!locale || record.locale === locale) &&
        // The beginning of the address.
        (!q || record.email.startsWith(q.toLowerCase())),
    );
  };

  router.get(`${base}/subscribers/count`, read, (ctx) =>
    json({ total: filtered(ctx).length }),
  );

  router.get(`${base}/subscribers`, read, (ctx) => {
    const result = sortedCursorPage(filtered(ctx), ctx.query, {
      createdAt: (record) => record.createdAt,
      subscribedAt: (record) => record.subscribedAt,
      email: (record) => record.email,
      status: (record) => record.status,
    });
    return json({
      ...result,
      items: result.items.map((record) => subscriberView(ctx.db, record)),
    });
  });

  router.get(`${base}/subscribers/:id`, read, (ctx) =>
    json({
      subscriber: subscriberView(
        ctx.db,
        subscriberById(ctx.db, ctx.params.id ?? ""),
      ),
    }),
  );

  router.post(`${base}/subscribers/:id/unsubscribe`, manage, (ctx) => {
    const record = subscriberById(ctx.db, ctx.params.id ?? "");
    // An address that is unsubscribed already stays as it is.
    if (record.status === "subscribed") {
      record.status = "unsubscribed";
      record.unsubscribedAt = iso(ctx.now);
      record.unsubscribedBy = "admin";
      record.unsubscribedByAdmin = ctx.admin.id;
      record.updatedAt = iso(ctx.now);
    }
    return json({ subscriber: subscriberView(ctx.db, record) });
  });

  router.delete(`${base}/subscribers/:id`, manage, (ctx) => {
    const record = subscriberById(ctx.db, ctx.params.id ?? "");
    // The record and its consent are gone for good.
    ctx.db.newsletterSubscribers = ctx.db.newsletterSubscribers.filter(
      (entry) => entry.id !== record.id,
    );
    return noContent();
  });
}
