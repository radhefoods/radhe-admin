// Section 35: back-in-stock emails ("Notify me"). The long version is
// docs/reference/backend/stock-alerts.md. A request is for one pack size;
// a run looks for the pack sizes that are back and queues one email per
// request. The emails are records of the notifications (13). A request
// counts as told only when the provider has taken its email: until then it
// stays `active` and remembers the email.

import { z } from "zod";
import type {
  Locale,
  NotificationDelivery,
  NotificationDetail,
  NotificationStatus,
  StockAlert,
  StockAlertCloser,
  StockAlertDemandRow,
  StockAlertNotifyResult,
  StockAlertProduct,
  StockAlertRun,
  StockAlertSettings,
  StockAlertSource,
  StockAlertStatus,
  StockAlertTrigger,
} from "../../src/lib/api/types/index.ts";
import type { Db, ProductRecord, VariantRecord } from "../db.ts";
import { takenByProvider } from "../domain.ts";
import {
  boolParam,
  enumParam,
  fail,
  idParam,
  json,
  newId,
  page,
  sortedCursorPage,
  validationFailed,
} from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";
import { customerRef } from "./accounts.ts";

/** A request as stored: the pack size, the person and the email are named on reading. */
export interface StockAlertRecord {
  id: string;
  productId: string;
  variantId: string;
  /** What the request remembers of the pack size, for when it leaves the catalogue. */
  sku: string;
  email: string;
  customerId: string | null;
  locale: Locale;
  status: StockAlertStatus;
  consent: {
    source: StockAlertSource;
    at: string;
    confirmedAt: string | null;
    ip: string | null;
  };
  requestedAt: string;
  /** The round: how often this address asked for this pack size. */
  cycle: number;
  notifiedAt: string | null;
  trigger: StockAlertTrigger | null;
  notifiedBy: string | null;
  notificationId: string | null;
  closedAt: string | null;
  closedByRole: StockAlertCloser | null;
  closedByAdmin: string | null;
  closeReason: string | null;
  /** While unconfirmed: when the request deletes itself. */
  purgeAt: string | null;
  createdAt: string;
}

const STATUSES = [
  "unconfirmed",
  "active",
  "notified",
  "cancelled",
  "expired",
] as const;
const WAITING: readonly StockAlertStatus[] = ["unconfirmed", "active"];
const SOURCES = ["account", "guest"] as const;

/** The defaults in the code: the feature is off. */
export const DEFAULT_STOCK_ALERT_SETTINGS: StockAlertSettings = {
  enabled: false,
  automatic: true,
  guestConfirmation: true,
  minStock: 1,
  perUnit: 0,
  expireAfterDays: 180,
};

/** One run queues at most this many emails. */
const MAX_EMAILS_PER_RUN = 2000;

/**
 * How long a queued back-in-stock email waits before the stand-in for the
 * provider takes it. The real queue sends at once; the two seconds leave
 * the moment visible in which a request still waits with its email queued.
 */
const SEND_AFTER_MS = 2000;

const settingsBody = z.strictObject({
  enabled: z.boolean(),
  automatic: z.boolean(),
  // Answered `true` whatever is sent since 2026-12-26.
  guestConfirmation: z.boolean(),
  minStock: z.number().int().min(1).max(10_000),
  perUnit: z.number().int().min(0).max(1000),
  expireAfterDays: z.number().int().min(1).max(365),
});

const cancelBody = z.strictObject({
  reason: z.string().max(200).optional(),
});

// --- The rules ---------------------------------------------------------------

interface Article {
  product: ProductRecord;
  variant: VariantRecord;
}

function articleOf(db: Db, variantId: string): Article | undefined {
  for (const product of db.products) {
    const variant = product.variants.find((entry) => entry.id === variantId);
    if (variant) return { product, variant };
  }
  return undefined;
}

/** The rule of the cart: switched on, and the stock covers the smallest order. */
function canOrder({ product, variant }: Article): boolean {
  if (!product.isAvailable || !variant.isEnabled) return false;
  return variant.stock.quantity >= product.minOrderQuantity;
}

/** Back: the shop shows it, it can be ordered, and it has the units asked for. */
function isBack(article: Article, minStock: number): boolean {
  const { product, variant } = article;
  if (product.status !== "active" || !variant.isEnabled) return false;
  if (!canOrder(article)) return false;
  return variant.stock.quantity >= Math.max(1, minStock);
}

/** How many customers one run tells about a pack size. */
function waveSize(stock: number, perUnit: number): number {
  if (perUnit <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(1, Math.floor(stock) * perUnit);
}

// --- What the API answers ----------------------------------------------------

function packOf(
  remembered: { productId: string; variantId: string; sku: string },
  article: Article | undefined,
): StockAlertProduct {
  if (!article) {
    return {
      productId: remembered.productId,
      variantId: remembered.variantId,
      sku: remembered.sku,
      name: null,
      displayName: null,
      packSize: null,
      brand: null,
      inCatalogue: false,
    };
  }
  const { product, variant } = article;
  return {
    productId: product.id,
    variantId: variant.id,
    sku: variant.sku,
    name: product.name,
    displayName: `${product.name.en} (${variant.packSize.label})`,
    packSize: variant.packSize,
    brand: product.brand ?? null,
    inCatalogue: true,
  };
}

function adminRef(db: Db, id: string | null) {
  if (!id) return null;
  const found = db.admins.find((admin) => admin.id === id);
  return found ? { id: found.id, name: found.name } : null;
}

function alertView(db: Db, record: StockAlertRecord): StockAlert {
  const notification = record.notificationId
    ? db.notifications.find((entry) => entry.id === record.notificationId)
    : undefined;
  return {
    id: record.id,
    status: record.status,
    email: record.email,
    source: record.consent.source,
    customerId: record.customerId,
    customer: record.customerId ? customerRef(db, record.customerId) : null,
    locale: record.locale,
    product: packOf(record, articleOf(db, record.variantId)),
    requestedAt: record.requestedAt,
    requests: record.cycle,
    consent: {
      at: record.consent.at,
      confirmedAt: record.consent.confirmedAt,
      ip: record.consent.ip,
    },
    notifiedAt: record.notifiedAt,
    trigger: record.trigger,
    notifiedBy: adminRef(db, record.notifiedBy),
    notification: notification
      ? {
          id: notification.id,
          status: notification.status,
          sentAt: notification.sentAt,
          delivery: notification.delivery,
          attempts: notification.attempts,
          lastError: notification.lastError,
        }
      : null,
    closedAt: record.closedAt,
    closedBy: record.closedByRole,
    closedByAdmin: adminRef(db, record.closedByAdmin),
    closeReason: record.closeReason,
    expiresAt: record.purgeAt,
    createdAt: record.createdAt,
  };
}

function alertById(db: Db, id: string): StockAlertRecord {
  const found = db.stockAlerts.find((entry) => entry.id === id);
  if (!found) throw fail(404, "STOCK_ALERT_NOT_FOUND", "Request not found.");
  return found;
}

function countsOfType(
  db: Db,
  type: "back_in_stock" | "back_in_stock_confirm",
): Record<NotificationStatus, number> {
  const counts: Record<NotificationStatus, number> = {
    queued: 0,
    sending: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    cancelled: 0,
  };
  for (const entry of db.notifications) {
    if (entry.type === type) counts[entry.status] += 1;
  }
  return counts;
}

function demandRows(
  db: Db,
  filter: { productId?: string; waitingOnly: boolean },
): StockAlertDemandRow[] {
  const groups = new Map<
    string,
    {
      productId: string;
      variantId: string;
      sku: string;
      active: number;
      unconfirmed: number;
      notified: number;
      total: number;
      first: string;
      last: string;
    }
  >();
  for (const alert of db.stockAlerts) {
    if (filter.productId && alert.productId !== filter.productId) continue;
    const group = groups.get(alert.variantId) ?? {
      productId: alert.productId,
      variantId: alert.variantId,
      sku: alert.sku,
      active: 0,
      unconfirmed: 0,
      notified: 0,
      total: 0,
      first: alert.requestedAt,
      last: alert.requestedAt,
    };
    if (alert.status === "active") group.active += 1;
    if (alert.status === "unconfirmed") group.unconfirmed += 1;
    if (alert.status === "notified") group.notified += 1;
    group.total += 1;
    if (alert.requestedAt < group.first) group.first = alert.requestedAt;
    if (alert.requestedAt > group.last) group.last = alert.requestedAt;
    groups.set(alert.variantId, group);
  }
  const { minStock } = db.stockAlertSettings;
  return [...groups.values()]
    .filter((group) => !filter.waitingOnly || group.active > 0)
    .sort(
      (a, b) =>
        b.active - a.active ||
        b.total - a.total ||
        (a.last < b.last ? 1 : a.last > b.last ? -1 : 0) ||
        (a.variantId < b.variantId ? -1 : 1),
    )
    .map((group) => {
      const article = articleOf(db, group.variantId);
      return {
        ...packOf(group, article),
        waiting: group.active,
        unconfirmed: group.unconfirmed,
        notified: group.notified,
        total: group.total,
        firstRequestedAt: group.first,
        lastRequestedAt: group.last,
        stock: article ? article.variant.stock.quantity : null,
        productStatus: article?.product.status ?? null,
        isAvailable: article?.product.isAvailable ?? null,
        isEnabled: article?.variant.isEnabled ?? null,
        canOrder: article ? canOrder(article) : false,
        isBack: article ? isBack(article, minStock) : false,
      };
    });
}

// --- The email, and the run ---------------------------------------------------

/**
 * The email of one request, as a record of the notifications. `queued` is
 * what the API does; the demo data also holds emails that were sent or
 * that failed for good.
 */
function queueEmail(
  db: Db,
  alert: StockAlertRecord,
  article: Article,
  now: number,
  outcome: "queued" | "sent" | "failed" = "queued",
  delivery: NotificationDelivery | null = null,
): NotificationDetail {
  const at = iso(now);
  const german = alert.locale === "de";
  const name =
    (german ? article.product.name.de : null) ?? article.product.name.en;
  const title = `${name} (${article.variant.packSize.label})`;
  const error = "550 5.1.1 The email account does not exist";
  const record: NotificationDetail = {
    id: newId(now),
    type: "back_in_stock",
    channel: "email",
    to: alert.email,
    customerId: alert.customerId,
    orderId: null,
    orderNumber: null,
    productId: article.product.id,
    returnId: null,
    refundId: null,
    announcementId: null,
    quotationId: null,
    emailId: null,
    from: null,
    cc: [],
    bcc: [],
    locale: alert.locale,
    subject: german ? `Wieder da: ${title}` : `Back in stock: ${title}`,
    attachments: [],
    status: outcome,
    attempts: outcome === "sent" ? 1 : outcome === "failed" ? 6 : 0,
    maxAttempts: 6,
    nextAttemptAt: outcome === "queued" ? at : null,
    sentAt: outcome === "sent" ? at : null,
    providerMessageId:
      outcome === "sent"
        ? `0100018${newId(now).slice(-12)}@email.amazonses.com`
        : null,
    delivery: outcome === "sent" ? delivery : null,
    lastError: outcome === "failed" ? error : null,
    reason: null,
    history:
      outcome === "sent"
        ? [{ at, ok: true }]
        : outcome === "failed"
          ? [{ at, ok: false, error }]
          : [],
    createdAt: at,
    updatedAt: at,
    data: {
      product: title,
      sku: article.variant.sku,
      brand: article.product.brand ?? null,
      productUrl: `https://www.radhefoods.de/products/${article.product.slug.en}`,
    },
  };
  db.notifications.push(record);
  return record;
}

function emailOf(db: Db, alert: StockAlertRecord) {
  return alert.notificationId
    ? db.notifications.find((entry) => entry.id === alert.notificationId)
    : undefined;
}

/**
 * What the queue reports back: a queued back-in-stock email that is due is
 * taken by the stand-in for the provider, and a request whose email was
 * taken (here, by "Run the queue now" or by a retry in the list of
 * messages) is deleted at once (2026-12-26): the email stays in the list
 * of messages. Called before anything of the feature is read.
 */
export function settleStockAlerts(db: Db, now: number): void {
  for (const alert of [...db.stockAlerts]) {
    if (alert.status !== "active") continue;
    const email = emailOf(db, alert);
    if (!email) continue;
    if (
      email.status === "queued" &&
      email.nextAttemptAt !== null &&
      Date.parse(email.nextAttemptAt) + SEND_AFTER_MS <= now
    ) {
      takenByProvider(email, now);
    }
    if (email.status === "sent") remove(db, alert);
  }
}

/** Deletes a request: for a visitor, the only place the address was kept. */
function remove(db: Db, alert: StockAlertRecord): void {
  const index = db.stockAlerts.indexOf(alert);
  if (index >= 0) db.stockAlerts.splice(index, 1);
}

/** The ends of requests of before 2026-12-26, which the next run deletes. */
const ENDED: StockAlertStatus[] = ["notified", "cancelled", "expired"];

type Told = Pick<StockAlertNotifyResult, "queued" | "retried" | "pending">;

/**
 * Tells the customers who wait for a pack size, the ones who asked first.
 * A request whose email is still in the queue is counted as `pending` and
 * gets no second one. A request whose email failed is left alone by the
 * run (the queue has tried it six times) and sent again by hand (`retried`).
 */
function tell(
  db: Db,
  article: Article,
  how: { trigger: StockAlertTrigger; adminId?: string; limit: number },
  now: number,
): Told {
  const told: Told = { queued: 0, retried: 0, pending: 0 };
  const waiting = db.stockAlerts
    .filter(
      (alert) =>
        alert.variantId === article.variant.id && alert.status === "active",
    )
    .sort((a, b) => (a.requestedAt < b.requestedAt ? -1 : 1));
  for (const alert of waiting) {
    const email = emailOf(db, alert);
    if (email) {
      if (email.status === "queued" || email.status === "sending") {
        told.pending += 1;
        continue;
      }
      // Failed, skipped or withdrawn: a full round of attempts, by hand only.
      if (how.trigger !== "manual") continue;
      email.status = "queued";
      email.attempts = 0;
      email.nextAttemptAt = iso(now);
      email.lastError = null;
      email.reason = null;
      email.updatedAt = iso(now);
      alert.trigger = how.trigger;
      alert.notifiedBy = how.adminId ?? null;
      told.retried += 1;
      continue;
    }
    if (told.queued >= how.limit) continue;
    const queued = queueEmail(db, alert, article, now);
    alert.trigger = how.trigger;
    alert.notifiedBy = how.adminId ?? null;
    alert.notificationId = queued.id;
    told.queued += 1;
  }
  return told;
}

function close(
  alert: StockAlertRecord,
  how: {
    by: StockAlertCloser;
    reason?: string;
    adminId?: string;
    status?: "cancelled" | "expired";
  },
  now: number,
): void {
  alert.status = how.status ?? "cancelled";
  alert.closedAt = iso(now);
  alert.closedByRole = how.by;
  alert.closeReason = how.reason ?? null;
  alert.closedByAdmin = how.adminId ?? null;
  alert.purgeAt = null;
}

/**
 * What the scheduled run does every five minutes. With the feature or the
 * rule "automatic" off it looks at no pack size and says why (`skipped`);
 * requests that waited too long are deleted all the same, and so are the
 * requests that had ended before 2026-12-26 (`purged`).
 */
export function runStockAlerts(db: Db, now: number): StockAlertRun {
  settleStockAlerts(db, now);
  const settings = db.stockAlertSettings;
  const run: StockAlertRun = {
    checked: 0,
    back: 0,
    queued: 0,
    expired: 0,
    removed: 0,
    purged: 0,
  };
  for (const alert of [...db.stockAlerts]) {
    if (ENDED.includes(alert.status)) {
      remove(db, alert);
      run.purged = (run.purged ?? 0) + 1;
    }
  }
  // A stored 0 ("never") or more than a year is read as 365 days.
  const days =
    settings.expireAfterDays < 1 || settings.expireAfterDays > 365
      ? 365
      : settings.expireAfterDays;
  const cutoff = iso(now - days * DAY);
  for (const alert of [...db.stockAlerts]) {
    if (alert.status === "active" && alert.requestedAt < cutoff) {
      remove(db, alert);
      run.expired += 1;
    }
  }
  if (!settings.enabled) return { ...run, skipped: "disabled" };
  if (!settings.automatic) return { ...run, skipped: "automatic_off" };

  const variantIds = [
    ...new Set(
      db.stockAlerts
        .filter((alert) => alert.status === "active")
        .map((alert) => alert.variantId),
    ),
  ];
  for (const variantId of variantIds) {
    run.checked += 1;
    const article = articleOf(db, variantId);
    if (!article) {
      for (const alert of [...db.stockAlerts]) {
        if (alert.variantId === variantId && WAITING.includes(alert.status)) {
          remove(db, alert);
          run.removed += 1;
        }
      }
      continue;
    }
    if (!isBack(article, settings.minStock)) continue;
    run.back += 1;
    run.queued += tell(
      db,
      article,
      {
        trigger: "automatic",
        limit: Math.min(
          MAX_EMAILS_PER_RUN - run.queued,
          waveSize(article.variant.stock.quantity, settings.perUnit),
        ),
      },
      now,
    ).queued;
    if (run.queued >= MAX_EMAILS_PER_RUN) return run;
  }
  return run;
}

// --- Demo data -----------------------------------------------------------------

/**
 * Requests in every status: customers and visitors who wait for a pack size
 * that is sold out, two who wait for one that came back (the next run tells
 * them), some who were told (one email delivered, one bounced, one without
 * a report), two who still wait although their email was tried (one failed
 * for good, one is in the queue for another attempt), and what was taken
 * back, lapsed or left the catalogue. The feature is switched on in the
 * demo, as the coins are.
 */
export function seedStockAlerts(db: Db, now: number, adminId: string): void {
  db.stockAlertSettings = { ...DEFAULT_STOCK_ALERT_SETTINGS, enabled: true };

  const articles = db.products
    .filter((product) => product.status === "active" && product.isAvailable)
    .flatMap((product) =>
      product.variants
        .filter((variant) => variant.isEnabled)
        .map((variant) => ({ product, variant })),
    );
  const soldOut = articles.find(({ variant }) => variant.stock.quantity === 0);
  const inStock = articles.filter(({ variant }) => variant.stock.quantity >= 5);
  const back = inStock[0];
  const told = inStock[1];
  const customers = db.customers.filter(
    (customer) =>
      customer.status === "active" && customer.kind === "registered",
  );
  const guests = [
    "meera.joshi@example.com",
    "lukas.brandt@example.org",
    "sana.qureshi@example.com",
    "jonas.weber@example.net",
    "priya.nair@example.com",
  ];

  let counter = 0;
  const ask = (
    article: Article | { productId: string; variantId: string; sku: string },
    who: { customerId: string } | { email: string },
    at: number,
    extra: Partial<StockAlertRecord> = {},
  ): StockAlertRecord => {
    counter += 1;
    const remembered =
      "variant" in article
        ? {
            productId: article.product.id,
            variantId: article.variant.id,
            sku: article.variant.sku,
          }
        : article;
    const customer =
      "customerId" in who
        ? db.customers.find((entry) => entry.id === who.customerId)
        : undefined;
    const isGuest = !customer;
    const moment = at + counter * 1000;
    const record: StockAlertRecord = {
      id: newId(moment),
      ...remembered,
      email: customer ? customer.email : (who as { email: string }).email,
      customerId: customer?.id ?? null,
      locale: customer?.locale ?? (counter % 2 === 0 ? "de" : "en"),
      status: "active",
      consent: {
        source: isGuest ? "guest" : "account",
        at: iso(moment),
        confirmedAt: isGuest ? iso(moment + 12 * 60_000) : null,
        ip: isGuest ? `203.0.113.${20 + counter}` : null,
      },
      requestedAt: iso(moment),
      cycle: 1,
      notifiedAt: null,
      trigger: null,
      notifiedBy: null,
      notificationId: null,
      closedAt: null,
      closedByRole: null,
      closedByAdmin: null,
      closeReason: null,
      purgeAt: null,
      createdAt: iso(moment),
      ...extra,
    };
    db.stockAlerts.push(record);
    return record;
  };

  if (soldOut) {
    customers.slice(0, 4).forEach((customer, index) => {
      ask(soldOut, { customerId: customer.id }, now - (9 - index * 2) * DAY);
    });
    ask(soldOut, { email: guests[0]! }, now - 6 * DAY);
    ask(soldOut, { email: guests[1]! }, now - 3 * DAY, { cycle: 2 });
    // A visitor who has not used the confirmation link yet.
    const unconfirmed = ask(soldOut, { email: guests[2]! }, now - 5 * HOUR, {
      status: "unconfirmed",
    });
    unconfirmed.consent.confirmedAt = null;
    unconfirmed.purgeAt = iso(Date.parse(unconfirmed.requestedAt) + 7 * DAY);
    // A request the customer took back in the account is deleted at once:
    // nothing of it is on record.
  }

  if (back) {
    const first = customers[5] ?? customers[0];
    if (first) ask(back, { customerId: first.id }, now - 2 * DAY);
    ask(back, { email: guests[3]! }, now - 30 * HOUR);
  }

  if (told) {
    const tellOne = (
      who: { customerId: string } | { email: string },
      asked: number,
      sent: number,
      how: {
        trigger: StockAlertTrigger;
        outcome?: "queued" | "sent" | "failed";
        delivery?: NotificationDelivery;
      },
    ) => {
      const record = ask(told, who, asked);
      const outcome = how.outcome ?? "sent";
      const email = queueEmail(db, record, told, sent, outcome, how.delivery);
      record.trigger = how.trigger;
      record.notifiedBy = how.trigger === "manual" ? adminId : null;
      record.notificationId = email.id;
      // Told when the provider has taken the email: the request is deleted
      // at once, and the email stays in the list of messages.
      if (outcome === "sent") remove(db, record);
      return email;
    };
    const [a, b, c] = [customers[6], customers[7], customers[8]];
    if (a) {
      tellOne({ customerId: a.id }, now - 20 * DAY, now - 8 * DAY, {
        trigger: "automatic",
        delivery: {
          status: "delivered",
          at: iso(now - 8 * DAY + 2000),
          detail: "250 2.0.0 OK",
        },
      });
    }
    if (b) {
      // Taken by the provider, then refused by the mail server of the customer.
      tellOne({ customerId: b.id }, now - 18 * DAY, now - 8 * DAY, {
        trigger: "automatic",
        delivery: {
          status: "bounced",
          at: iso(now - 8 * DAY + 4000),
          detail: "Permanent · General · smtp; 550 5.1.1 user unknown",
        },
      });
    }
    if (c) {
      // No report: the request is told all the same.
      tellOne({ customerId: c.id }, now - 15 * DAY, now - 8 * DAY, {
        trigger: "manual",
      });
    }
    // The email failed after six attempts: the request keeps waiting, and
    // "Notify now" sends it again.
    tellOne(
      { email: "old.address@example.invalid" },
      now - 14 * DAY,
      now - 8 * DAY,
      {
        trigger: "automatic",
        outcome: "failed",
      },
    );
    // Still in the queue: one attempt timed out, the next is due later.
    const waitingEmail = tellOne(
      { email: guests[4]! },
      now - 26 * HOUR,
      now - 20 * 60_000,
      { trigger: "automatic", outcome: "queued" },
    );
    const timeout = "Timeout: the email service did not answer";
    waitingEmail.attempts = 2;
    waitingEmail.lastError = timeout;
    waitingEmail.nextAttemptAt = iso(now + 10 * 60_000);
    waitingEmail.history = [
      { at: iso(now - 20 * 60_000), ok: false, error: timeout },
      { at: iso(now - 19 * 60_000), ok: false, error: timeout },
    ];
  }

  // A pack size that left the catalogue: the request remembers its SKU
  // until the next run deletes it.
  ask(
    {
      productId: "66aa00000000000000000001",
      variantId: "66aa00000000000000000002",
      sku: "RF-GONE-250G",
    },
    { email: "anita.rao@example.com" },
    now - 40 * DAY,
  );
}

// --- Routes --------------------------------------------------------------------

export function registerStockAlerts(router: Router): void {
  const base = "/v1/admin/stock-alerts";
  const read = { permission: "notifications.read" };
  const manage = { permission: "notifications.manage" };

  router.get(`${base}/settings`, read, (ctx) =>
    json({ settings: ctx.db.stockAlertSettings }),
  );

  router.put(`${base}/settings`, manage, async (ctx) => {
    ctx.db.stockAlertSettings = {
      ...(await ctx.body(settingsBody)),
      guestConfirmation: true,
    };
    return json({ settings: ctx.db.stockAlertSettings });
  });

  router.get(`${base}/summary`, read, (ctx) => {
    settleStockAlerts(ctx.db, ctx.now);
    const alerts: Record<StockAlertStatus, number> = {
      unconfirmed: 0,
      active: 0,
      notified: 0,
      cancelled: 0,
      expired: 0,
    };
    for (const alert of ctx.db.stockAlerts) alerts[alert.status] += 1;
    return json({
      enabled: ctx.db.stockAlertSettings.enabled,
      automatic: ctx.db.stockAlertSettings.automatic,
      alerts,
      waiting: alerts.active,
      emails: countsOfType(ctx.db, "back_in_stock"),
      confirmations: countsOfType(ctx.db, "back_in_stock_confirm"),
    });
  });

  router.get(`${base}/demand`, read, (ctx) => {
    settleStockAlerts(ctx.db, ctx.now);
    return json(
      page(
        demandRows(ctx.db, {
          productId: idParam(ctx.query, "productId"),
          waitingOnly: boolParam(ctx.query, "waitingOnly") ?? true,
        }),
        ctx.query,
        20,
      ),
    );
  });

  const filtered = (ctx: { db: Db; query: URLSearchParams; now: number }) => {
    settleStockAlerts(ctx.db, ctx.now);
    const status = enumParam(ctx.query, "status", STATUSES);
    const source = enumParam(ctx.query, "source", SOURCES);
    const variantId = idParam(ctx.query, "variantId");
    const productId = idParam(ctx.query, "productId");
    const customerId = idParam(ctx.query, "customerId");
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
    return ctx.db.stockAlerts.filter(
      (alert) =>
        (!status || alert.status === status) &&
        (!source || alert.consent.source === source) &&
        (!variantId || alert.variantId === variantId) &&
        (!productId || alert.productId === productId) &&
        (!customerId || alert.customerId === customerId) &&
        (!q ||
          alert.email.toLowerCase().startsWith(q.toLowerCase()) ||
          alert.sku.toUpperCase().startsWith(q.toUpperCase())),
    );
  };

  router.get(`${base}/count`, read, (ctx) =>
    json({ total: filtered(ctx).length }),
  );

  router.get(base, read, (ctx) => {
    const result = sortedCursorPage(filtered(ctx), ctx.query, {
      createdAt: (alert) => alert.createdAt,
      requestedAt: (alert) => alert.requestedAt,
      status: (alert) => alert.status,
    });
    return json({
      ...result,
      items: result.items.map((alert) => alertView(ctx.db, alert)),
    });
  });

  router.post(`${base}/run`, manage, (ctx) =>
    json({ run: runStockAlerts(ctx.db, ctx.now) }),
  );

  router.post(`${base}/variants/:variantId/notify`, manage, (ctx) => {
    const variantId = ctx.params.variantId ?? "";
    const article = articleOf(ctx.db, variantId);
    if (!article) {
      throw fail(404, "PRODUCT_VARIANT_NOT_FOUND", "Pack size not found.");
    }
    // By hand, one unit that can be ordered is enough.
    if (!isBack(article, 1)) {
      throw fail(
        409,
        "STOCK_ALERT_NOT_IN_STOCK",
        "This pack size cannot be ordered at the moment, so nobody is told about it.",
        {
          variantId,
          status: article.product.status,
          isEnabled: article.variant.isEnabled,
        },
      );
    }
    settleStockAlerts(ctx.db, ctx.now);
    const waiting = ctx.db.stockAlerts.filter(
      (alert) => alert.variantId === variantId && alert.status === "active",
    ).length;
    const told = tell(
      ctx.db,
      article,
      { trigger: "manual", adminId: ctx.admin.id, limit: MAX_EMAILS_PER_RUN },
      ctx.now,
    );
    const result: StockAlertNotifyResult = { waiting, ...told };
    return json(result);
  });

  router.get(`${base}/:id`, read, (ctx) => {
    settleStockAlerts(ctx.db, ctx.now);
    return json({
      alert: alertView(ctx.db, alertById(ctx.db, ctx.params.id ?? "")),
    });
  });

  router.post(`${base}/:id/cancel`, manage, async (ctx) => {
    const { reason } = await ctx.body(cancelBody);
    // A request that is gone already answers `404 STOCK_ALERT_NOT_FOUND`.
    const alert = alertById(ctx.db, ctx.params.id ?? "");
    // The answer is the request as it was, `cancelled`; the request itself
    // is deleted (2026-12-26).
    close(alert, { by: "admin", reason, adminId: ctx.admin.id }, ctx.now);
    const answered = alertView(ctx.db, alert);
    remove(ctx.db, alert);
    return json({ alert: answered });
  });
}
