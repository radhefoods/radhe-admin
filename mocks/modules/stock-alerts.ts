// Section 35: back-in-stock emails ("Notify me"). The long version is
// docs/reference/backend/stock-alerts.md. A request is for one pack size;
// a run looks for the pack sizes that are back and queues one email per
// request. The emails are records of the notifications (13).

import { z } from "zod";
import type {
  Locale,
  NotificationDetail,
  NotificationStatus,
  StockAlert,
  StockAlertCloser,
  StockAlertDemandRow,
  StockAlertProduct,
  StockAlertRun,
  StockAlertSettings,
  StockAlertSource,
  StockAlertStatus,
  StockAlertTrigger,
} from "../../src/lib/api/types/index.ts";
import type { Db, ProductRecord, VariantRecord } from "../db.ts";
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

const settingsBody = z.strictObject({
  enabled: z.boolean(),
  automatic: z.boolean(),
  guestConfirmation: z.boolean(),
  minStock: z.number().int().min(1).max(10_000),
  perUnit: z.number().int().min(0).max(1000),
  expireAfterDays: z.number().int().min(0).max(3650),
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

/** The email of one request, as a record of the notifications. */
function queueEmail(
  db: Db,
  alert: StockAlertRecord,
  article: Article,
  now: number,
  outcome: "sent" | "failed" = "sent",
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
    locale: alert.locale,
    subject: german ? `Wieder da: ${title}` : `Back in stock: ${title}`,
    attachments: [],
    status: outcome,
    attempts: outcome === "sent" ? 1 : 6,
    maxAttempts: 6,
    nextAttemptAt: null,
    sentAt: outcome === "sent" ? at : null,
    providerMessageId:
      outcome === "sent"
        ? `0100018${newId(now).slice(-12)}@email.amazonses.com`
        : null,
    lastError: outcome === "failed" ? error : null,
    reason: null,
    history:
      outcome === "sent" ? [{ at, ok: true }] : [{ at, ok: false, error }],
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

/** Tells the customers who wait for a pack size, the ones who asked first. */
function tell(
  db: Db,
  article: Article,
  how: { trigger: StockAlertTrigger; adminId?: string; limit: number },
  now: number,
): number {
  const waiting = db.stockAlerts
    .filter(
      (alert) =>
        alert.variantId === article.variant.id && alert.status === "active",
    )
    .sort((a, b) => (a.requestedAt < b.requestedAt ? -1 : 1))
    .slice(0, how.limit);
  for (const alert of waiting) {
    const email = queueEmail(db, alert, article, now);
    alert.status = "notified";
    alert.notifiedAt = iso(now);
    alert.trigger = how.trigger;
    alert.notifiedBy = how.adminId ?? null;
    alert.notificationId = email.id;
    alert.closedAt = null;
    alert.closedByRole = null;
    alert.closedByAdmin = null;
    alert.closeReason = null;
  }
  return waiting.length;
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

/** What the scheduled run does every five minutes. */
export function runStockAlerts(db: Db, now: number): StockAlertRun {
  const settings = db.stockAlertSettings;
  const run: StockAlertRun = {
    checked: 0,
    back: 0,
    queued: 0,
    expired: 0,
    removed: 0,
  };
  if (settings.expireAfterDays > 0) {
    const cutoff = iso(now - settings.expireAfterDays * DAY);
    for (const alert of db.stockAlerts) {
      if (alert.status === "active" && alert.requestedAt < cutoff) {
        close(alert, { by: "system", status: "expired" }, now);
        run.expired += 1;
      }
    }
  }
  if (!settings.enabled || !settings.automatic) return run;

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
      for (const alert of db.stockAlerts) {
        if (alert.variantId === variantId && WAITING.includes(alert.status)) {
          close(
            alert,
            {
              by: "system",
              reason: "The pack size is no longer in the catalogue",
            },
            now,
          );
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
    );
    if (run.queued >= MAX_EMAILS_PER_RUN) return run;
  }
  return run;
}

// --- Demo data -----------------------------------------------------------------

/**
 * Requests in every status: customers and visitors who wait for a pack size
 * that is sold out, two who wait for one that came back (the next run tells
 * them), some who were told, and what was taken back, lapsed or left the
 * catalogue. The feature is switched on in the demo, as the coins are.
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
    // Taken back by the customer in the account.
    const withdrawn = customers[4];
    if (withdrawn) {
      const record = ask(soldOut, { customerId: withdrawn.id }, now - 12 * DAY);
      close(record, { by: "customer" }, now - 10 * DAY);
    }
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
      how: { trigger: StockAlertTrigger; outcome?: "sent" | "failed" },
    ) => {
      const record = ask(told, who, asked);
      const email = queueEmail(db, record, told, sent, how.outcome);
      record.status = "notified";
      record.notifiedAt = iso(sent);
      record.trigger = how.trigger;
      record.notifiedBy = how.trigger === "manual" ? adminId : null;
      record.notificationId = email.id;
    };
    const [a, b, c] = [customers[6], customers[7], customers[8]];
    if (a) {
      tellOne({ customerId: a.id }, now - 20 * DAY, now - 8 * DAY, {
        trigger: "automatic",
      });
    }
    if (b) {
      tellOne({ customerId: b.id }, now - 18 * DAY, now - 8 * DAY, {
        trigger: "automatic",
      });
    }
    if (c) {
      tellOne({ customerId: c.id }, now - 15 * DAY, now - 8 * DAY, {
        trigger: "manual",
      });
    }
    // An address that does not exist: the email failed after six attempts.
    tellOne(
      { email: "old.address@example.invalid" },
      now - 14 * DAY,
      now - 8 * DAY,
      {
        trigger: "automatic",
        outcome: "failed",
      },
    );
    // A request that waited longer than the rules allow.
    const lapsed = ask(told, { email: "lapsed@example.com" }, now - 260 * DAY);
    close(lapsed, { by: "system", status: "expired" }, now - 80 * DAY);
  }

  // A pack size that left the catalogue: the request remembers its SKU.
  const gone = ask(
    {
      productId: "66aa00000000000000000001",
      variantId: "66aa00000000000000000002",
      sku: "RF-GONE-250G",
    },
    { email: "anita.rao@example.com" },
    now - 40 * DAY,
  );
  close(
    gone,
    { by: "system", reason: "The pack size is no longer in the catalogue" },
    now - 25 * DAY,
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
    ctx.db.stockAlertSettings = await ctx.body(settingsBody);
    return json({ settings: ctx.db.stockAlertSettings });
  });

  router.get(`${base}/summary`, read, (ctx) => {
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

  router.get(`${base}/demand`, read, (ctx) =>
    json(
      page(
        demandRows(ctx.db, {
          productId: idParam(ctx.query, "productId"),
          waitingOnly: boolParam(ctx.query, "waitingOnly") ?? true,
        }),
        ctx.query,
        20,
      ),
    ),
  );

  const filtered = (ctx: { db: Db; query: URLSearchParams }) => {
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
    const waiting = ctx.db.stockAlerts.filter(
      (alert) => alert.variantId === variantId && alert.status === "active",
    ).length;
    const queued = tell(
      ctx.db,
      article,
      { trigger: "manual", adminId: ctx.admin.id, limit: MAX_EMAILS_PER_RUN },
      ctx.now,
    );
    return json({ waiting, queued });
  });

  router.get(`${base}/:id`, read, (ctx) =>
    json({ alert: alertView(ctx.db, alertById(ctx.db, ctx.params.id ?? "")) }),
  );

  router.post(`${base}/:id/cancel`, manage, async (ctx) => {
    const { reason } = await ctx.body(cancelBody);
    const alert = alertById(ctx.db, ctx.params.id ?? "");
    // Only a request that waits is changed; any other stays as it is.
    if (WAITING.includes(alert.status)) {
      close(alert, { by: "admin", reason, adminId: ctx.admin.id }, ctx.now);
    }
    return json({ alert: alertView(ctx.db, alert) });
  });
}
