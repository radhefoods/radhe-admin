// Section 36: Trustpilot. The long version is
// docs/reference/backend/trustpilot.md. The real API asks Trustpilot; the
// mock answers from a stand-in that never leaves the process. Which parts
// of the account are "on the server" is a switch of the mock
// (`config.trustpilot`); the mock holds no key and no secret, as the panel
// never sees one.

import { z } from "zod";
import type {
  Locale,
  TrustpilotBusinessUnit,
  TrustpilotCheck,
  TrustpilotConfigured,
  TrustpilotInvitation,
  TrustpilotInvitationReason,
  TrustpilotInvitationStatus,
  TrustpilotLinks,
  TrustpilotReview,
  TrustpilotSettings,
  TrustpilotStatistics,
  TrustpilotTemplate,
} from "../../src/lib/api/types/index.ts";
import type { Db } from "../db.ts";
import {
  enumParam,
  fail,
  idParam,
  json,
  newId,
  sortedCursorPage,
  validationFailed,
} from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";
import { customerRef } from "./accounts.ts";

/** An invitation as stored: the customer and the admin are named on reading. */
export type TrustpilotInvitationRecord = Omit<
  TrustpilotInvitation,
  "customer" | "changedBy"
> & { changedByAdmin: string | null };

/** The copy of the profile, and the last test of the connection. */
export interface TrustpilotSnapshotRecord {
  fetchedAt: string | null;
  businessUnit: TrustpilotBusinessUnit | null;
  links: Record<Locale, TrustpilotLinks> | null;
  reviews: TrustpilotReview[];
  error: string | null;
  errorAt: string | null;
  check: TrustpilotCheck | null;
}

const STATUSES = [
  "scheduled",
  "sending",
  "sent",
  "failed",
  "skipped",
  "cancelled",
] as const;

/** The defaults in the code: everything is off. */
export const DEFAULT_TRUSTPILOT_SETTINGS: TrustpilotSettings = {
  enabled: false,
  invitations: {
    enabled: false,
    delayDays: 3,
    repeatAfterDays: 30,
    templates: { en: null, de: null },
    senderName: null,
    replyTo: null,
  },
  display: { reviews: true, reviewCount: 6, cacheMinutes: 360 },
};

export const TRUSTPILOT_NOT_CONFIGURED: TrustpilotConfigured = {
  apiKey: false,
  apiSecret: false,
  businessUnitId: false,
  businessUserId: false,
};

/** What a part of the integration needs in the environment of the API. */
const NEEDED = {
  display: ["TRUSTPILOT_API_KEY", "TRUSTPILOT_BUSINESS_UNIT_ID"],
  invitations: [
    "TRUSTPILOT_API_KEY",
    "TRUSTPILOT_API_SECRET",
    "TRUSTPILOT_BUSINESS_UNIT_ID",
    "TRUSTPILOT_BUSINESS_USER_ID",
  ],
} as const;

function missing(db: Db, part: keyof typeof NEEDED): string[] {
  const has = db.config.trustpilot;
  const present: Record<string, boolean> = {
    TRUSTPILOT_API_KEY: has.apiKey,
    TRUSTPILOT_API_SECRET: has.apiSecret,
    TRUSTPILOT_BUSINESS_UNIT_ID: has.businessUnitId,
    TRUSTPILOT_BUSINESS_USER_ID: has.businessUserId,
  };
  return NEEDED[part].filter((name) => !present[name]);
}

function assertConfigured(db: Db, part: keyof typeof NEEDED): void {
  const names = missing(db, part);
  if (names.length > 0) {
    throw fail(
      503,
      "TRUSTPILOT_NOT_CONFIGURED",
      `Trustpilot is not set up on the server: ${names.join(", ")} ${names.length === 1 ? "is" : "are"} missing.`,
      { missing: names },
    );
  }
}

// --- The stand-in for Trustpilot ---------------------------------------------

const BUSINESS_UNIT: TrustpilotBusinessUnit = {
  id: "5f3c2a1b0000ff00059d7e42",
  displayName: "Radhe Foods",
  identifyingName: "radhefoods.de",
  websiteUrl: "https://www.radhefoods.de",
  country: "DE",
  status: "active",
  trustScore: 4.6,
  stars: 4.5,
  numberOfReviews: {
    total: 128,
    usedForTrustScoreCalculation: 121,
    oneStar: 3,
    twoStars: 2,
    threeStars: 7,
    fourStars: 26,
    fiveStars: 90,
  },
};

const LINKS: Record<Locale, TrustpilotLinks> = {
  en: {
    profileUrl: "https://uk.trustpilot.com/review/radhefoods.de",
    evaluateUrl: "https://uk.trustpilot.com/evaluate/radhefoods.de",
  },
  de: {
    profileUrl: "https://de.trustpilot.com/review/radhefoods.de",
    evaluateUrl: "https://de.trustpilot.com/evaluate/radhefoods.de",
  },
};

const TEMPLATES: TrustpilotTemplate[] = [
  {
    id: "529c0abfefb96008b894ad02",
    name: "Optimised service review invitation",
    isDefaultTemplate: true,
    locale: "en-GB",
    language: "en",
    type: "ServiceReview",
  },
  {
    id: "529c0abfefb96008b894ad1e",
    name: "Optimierte Einladung zur Servicebewertung",
    isDefaultTemplate: true,
    locale: "de-DE",
    language: "de",
    type: "ServiceReview",
  },
  {
    id: "64d1f3a2b7c8e9000a1b2c3d",
    name: "Radhe Foods: after the delivery",
    isDefaultTemplate: false,
    locale: "en-GB",
    language: "en",
    type: "ServiceReview",
  },
  // Not for the invitations this API sends: left out of the answer.
  {
    id: "64d1f3a2b7c8e9000a1b2c4f",
    name: "Product review invitation",
    isDefaultTemplate: false,
    locale: "en-GB",
    language: "en",
    type: "ProductReview",
  },
];

const serviceTemplates = () =>
  TEMPLATES.filter((item) => !item.type || item.type === "ServiceReview");

/** The newest reviews as Trustpilot has them, whatever their stars. */
function standInReviews(now: number): TrustpilotReview[] {
  const review = (
    index: number,
    stars: number,
    title: string,
    text: string,
    consumerName: string,
    language: string,
    extra: Partial<TrustpilotReview> = {},
  ): TrustpilotReview => ({
    id: `65a${String(index).padStart(2, "0")}b7c8e9000a1b2c3d4e`,
    stars,
    title,
    text,
    language,
    createdAt: iso(now - (index * 2 + 1) * DAY),
    consumerName,
    isVerified: true,
    reply: null,
    ...extra,
  });
  return [
    review(
      0,
      5,
      "Fresh and fast",
      "Ordered on Monday, the parcel was here on Wednesday. The paneer was cold and the mangoes ripe.",
      "Priya S.",
      "en",
    ),
    review(
      1,
      2,
      "Late delivery",
      "The parcel came four days later than promised. The goods themselves were fine.",
      "Tom",
      "en",
      {
        reply: {
          text: "We are sorry for the delay: the carrier lost a day at the depot. We have refunded the delivery fee.",
          createdAt: iso(now - 2 * DAY),
        },
      },
    ),
    review(
      2,
      5,
      "Endlich guter Basmati",
      "Große Auswahl, faire Preise und alles ordentlich verpackt. Gerne wieder.",
      "Katrin M.",
      "de",
    ),
    review(
      3,
      4,
      "Good shop, one item missing",
      "One pack of spices was missing; support answered within the hour and sent it the next day.",
      "Arjun",
      "en",
      { isVerified: false },
    ),
    review(
      4,
      5,
      "Schnelle Lieferung",
      "Bestellung kam nach zwei Tagen an, alles frisch.",
      "Michael B.",
      "de",
    ),
    review(
      5,
      3,
      "Okay",
      "Prices went up a little, otherwise as always.",
      "S. Kaur",
      "en",
    ),
    review(
      6,
      5,
      "Best Indian groceries in Germany",
      "I order every month. Never a problem.",
      "Deepa",
      "en",
    ),
    review(
      7,
      1,
      "Damaged box",
      "The box arrived crushed and a jar was broken.",
      "Felix",
      "en",
      {
        reply: {
          text: "That should not happen. We have sent a replacement jar and changed how glass is packed.",
          createdAt: iso(now - 14 * DAY),
        },
      },
    ),
  ];
}

/** What Trustpilot would say; a switch of the mock makes it refuse. */
function askTrustpilot(db: Db): void {
  if (db.config.trustpilotError) {
    throw fail(502, "TRUSTPILOT_ERROR", db.config.trustpilotError, {
      status: 401,
    });
  }
}

function readProfile(db: Db, now: number): void {
  const snapshot = snapshotOf(db);
  if (db.config.trustpilotError) {
    snapshot.error = db.config.trustpilotError;
    snapshot.errorAt = iso(now);
    askTrustpilot(db);
  }
  snapshot.fetchedAt = iso(now);
  snapshot.businessUnit = BUSINESS_UNIT;
  snapshot.links = LINKS;
  snapshot.reviews = db.trustpilotSettings.display.reviews
    ? standInReviews(now).slice(0, db.trustpilotSettings.display.reviewCount)
    : [];
  snapshot.error = null;
  snapshot.errorAt = null;
}

function snapshotOf(db: Db): TrustpilotSnapshotRecord {
  db.trustpilotSnapshot ??= {
    fetchedAt: null,
    businessUnit: null,
    links: null,
    reviews: [],
    error: null,
    errorAt: null,
    check: null,
  };
  return db.trustpilotSnapshot;
}

function runCheck(db: Db, now: number): TrustpilotCheck {
  const has = db.config.trustpilot;
  const refused = db.config.trustpilotError;
  const probe = (ok: boolean, error: string) =>
    ok && !refused
      ? { ok: true, error: null }
      : { ok: false, error: refused ?? error };
  const publicData = probe(has.apiKey && has.businessUnitId, "Unknown ApiKey");
  const authentication = probe(
    has.apiKey && has.apiSecret,
    "invalid_client: the key and the secret were not accepted",
  );
  const templates = authentication.ok ? serviceTemplates().length : 0;
  const invitations = !authentication.ok
    ? { ok: false, error: "Not tested: no access token." }
    : !has.businessUserId
      ? {
          ok: false,
          error:
            "TRUSTPILOT_BUSINESS_USER_ID is not set: invitations are created in the name of a business user.",
        }
      : { ok: true, error: null };
  const check: TrustpilotCheck = {
    at: iso(now),
    publicData,
    authentication,
    invitations,
    templates,
  };
  snapshotOf(db).check = check;
  return check;
}

// --- What the API answers ----------------------------------------------------

function statisticsOf(db: Db): TrustpilotStatistics {
  const snapshot = db.trustpilotSnapshot;
  const unit = snapshot?.businessUnit;
  const base = {
    enabled: db.trustpilotSettings.enabled,
    businessUnit: unit ?? null,
    links: snapshot?.links ?? null,
    error: snapshot?.error ?? null,
    errorAt: snapshot?.errorAt ?? null,
  };
  if (!snapshot?.fetchedAt || !unit) {
    return {
      ...base,
      available: false,
      trustScore: null,
      stars: null,
      reviewCount: null,
      distribution: null,
      profileUrl: null,
      reviewUrl: null,
      reviews: [],
      fetchedAt: null,
    };
  }
  const counts = unit.numberOfReviews;
  return {
    ...base,
    available: true,
    trustScore: unit.trustScore,
    stars: unit.stars,
    reviewCount: counts.total,
    distribution: {
      1: counts.oneStar,
      2: counts.twoStars,
      3: counts.threeStars,
      4: counts.fourStars,
      5: counts.fiveStars,
    },
    profileUrl: snapshot.links?.en.profileUrl ?? null,
    reviewUrl: snapshot.links?.en.evaluateUrl ?? null,
    // The admin sees what was read, up to 20, also while the shop shows none.
    reviews: snapshot.reviews.slice(0, 20),
    fetchedAt: snapshot.fetchedAt,
  };
}

function invitationView(
  db: Db,
  record: TrustpilotInvitationRecord,
): TrustpilotInvitation {
  const { changedByAdmin, ...rest } = record;
  const admin = changedByAdmin
    ? db.admins.find((entry) => entry.id === changedByAdmin)
    : undefined;
  return {
    ...rest,
    customer: record.customerId ? customerRef(db, record.customerId) : null,
    changedBy: admin ? { id: admin.id, name: admin.name } : null,
  };
}

function invitationById(db: Db, id: string): TrustpilotInvitationRecord {
  const found = db.trustpilotInvitations.find((entry) => entry.id === id);
  if (!found) {
    throw fail(404, "TRUSTPILOT_INVITATION_NOT_FOUND", "Invitation not found.");
  }
  return found;
}

function transitionRefused(
  record: TrustpilotInvitationRecord,
  message: string,
) {
  return fail(409, "TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED", message, {
    status: record.status,
  });
}

const TRUSTPILOT_LOCALE: Record<Locale, string> = {
  en: "en-GB",
  de: "de-DE",
};

/** The template of the settings for the language, else the default of the account. */
function templateFor(db: Db, locale: Locale): string {
  const chosen = db.trustpilotSettings.invitations.templates[locale];
  if (chosen) return chosen;
  const service = serviceTemplates();
  return (
    service.find((item) => item.isDefaultTemplate && item.language === locale)
      ?.id ??
    service.find((item) => item.isDefaultTemplate)?.id ??
    service[0]?.id ??
    ""
  );
}

// --- The settings --------------------------------------------------------------

const settingsBody = z.strictObject({
  enabled: z.boolean(),
  invitations: z.strictObject({
    enabled: z.boolean(),
    delayDays: z.number().int().min(0).max(90),
    repeatAfterDays: z.number().int().min(0).max(365),
    // An empty text field means "none": the mock drops it, the API reads null.
    templates: z.strictObject({
      en: z.string().max(64).nullish(),
      de: z.string().max(64).nullish(),
    }),
    senderName: z.string().max(80).nullish(),
    replyTo: z.email().max(254).nullish(),
  }),
  display: z.strictObject({
    reviews: z.boolean(),
    reviewCount: z.number().int().min(1).max(20),
    cacheMinutes: z.number().int().min(15).max(1440),
  }),
});

const lookupBody = z.strictObject({
  domain: z
    .string()
    .max(253)
    .regex(
      /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i,
      "domain must be a domain name such as radhefoods.de",
    ),
});

const testBody = z.strictObject({
  email: z.email().max(254),
  name: z.string().min(1).max(80).optional(),
  locale: z.enum(["en", "de"]),
});

// --- Demo data -----------------------------------------------------------------

/**
 * With the account on the server (`MOCK_TRUSTPILOT=on`): the connection was
 * tested, the integration and the invitations are on, the profile was read,
 * and the delivered orders have their invitations in every status. Without
 * it nothing can have happened: everything stays at the defaults.
 */
export function seedTrustpilot(db: Db, now: number, adminId: string): void {
  const has = db.config.trustpilot;
  if (!(
    has.apiKey &&
    has.apiSecret &&
    has.businessUnitId &&
    has.businessUserId
  )) {
    return;
  }
  runCheck(db, now - 9 * DAY);
  db.trustpilotSettings = {
    enabled: true,
    invitations: {
      ...DEFAULT_TRUSTPILOT_SETTINGS.invitations,
      enabled: true,
      templates: { en: null, de: null },
    },
    display: { ...DEFAULT_TRUSTPILOT_SETTINGS.display },
  };
  readProfile(db, now - 3 * HOUR);

  const delivered = db.orders
    .filter(
      (order) => order.status === "delivered" && order.delivery.deliveredAt,
    )
    .sort((a, b) =>
      (a.delivery.deliveredAt ?? "") < (b.delivery.deliveredAt ?? "") ? 1 : -1,
    );
  const delay = db.trustpilotSettings.invitations.delayDays * DAY;
  const invited = new Set<string>();

  delivered.forEach((order, index) => {
    const deliveredAt = Date.parse(order.delivery.deliveredAt ?? iso(now));
    const due = deliveredAt + delay;
    const email = order.customer.email;
    const name =
      [order.customer.firstName, order.customer.lastName]
        .filter(Boolean)
        .join(" ") || null;
    const record: TrustpilotInvitationRecord = {
      id: newId(deliveredAt + index),
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerId: order.customer.id,
      isGuest: order.isGuest,
      email,
      name,
      locale: order.language,
      status: "scheduled",
      reason: null,
      deliveredAt: iso(deliveredAt),
      sendAt: iso(due),
      nextAttemptAt: iso(due),
      sentAt: null,
      attempts: 0,
      templateId: null,
      lastError: null,
      changedByAdmin: null,
      history: [],
      createdAt: iso(deliveredAt),
    };
    const skip = (reason: TrustpilotInvitationReason) => {
      record.status = "skipped";
      record.reason = reason;
      record.nextAttemptAt = null;
    };

    if (!email) {
      skip("no_address");
    } else if (invited.has(email)) {
      // The same address was invited within the days of the settings.
      skip("recently_invited");
    } else if (index === 3) {
      // A test order: withdrawn by an admin before it went out.
      record.status = "cancelled";
      record.reason = "by_admin";
      record.nextAttemptAt = null;
      record.changedByAdmin = adminId;
    } else if (due > now) {
      invited.add(email);
    } else if (index === 0) {
      // Trustpilot was down when this one was due. Minutes after that at
      // which the six attempts are made: at once, then 5 min, 30 min, 2 h,
      // 12 h and 24 h later.
      const error = "503 Service Unavailable";
      const waits = [0, 5, 35, 155, 875, 2315];
      const made = waits.filter((minutes) => due + minutes * 60_000 <= now);
      record.templateId = templateFor(db, record.locale);
      record.lastError = error;
      record.history = made.map((minutes) => ({
        at: iso(due + minutes * 60_000),
        ok: false,
        status: 503,
        error,
      }));
      const next = waits[made.length];
      if (next === undefined) {
        // All six failed; an admin sent it again: a full round of attempts,
        // starting with the next run.
        record.attempts = 0;
        record.nextAttemptAt = iso(now);
        record.changedByAdmin = adminId;
      } else {
        record.attempts = made.length;
        record.nextAttemptAt = iso(due + next * 60_000);
      }
      invited.add(email);
    } else if (index === 5) {
      // Trustpilot refused the address: asking again cannot help by itself.
      const error =
        "400 Bad Request: consumerEmail is not a valid email address";
      record.status = "failed";
      record.attempts = 1;
      record.nextAttemptAt = null;
      record.templateId = templateFor(db, record.locale);
      record.lastError = error;
      record.history = [
        { at: iso(due + 60_000), ok: false, status: 400, error },
      ];
      invited.add(email);
    } else {
      const sentAt = due + 4 * 60_000;
      record.status = "sent";
      record.attempts = index === 7 ? 2 : 1;
      record.nextAttemptAt = null;
      record.sentAt = iso(sentAt);
      record.templateId = templateFor(db, record.locale);
      record.history =
        index === 7
          ? [
              {
                at: iso(sentAt - 5 * 60_000),
                ok: false,
                status: 503,
                error: "503 Service Unavailable",
              },
              { at: iso(sentAt), ok: true, status: 202, error: null },
            ]
          : [{ at: iso(sentAt), ok: true, status: 202, error: null }];
      invited.add(email);
    }
    db.trustpilotInvitations.push(record);
  });
}

// --- Routes --------------------------------------------------------------------

export function registerTrustpilot(router: Router): void {
  const base = "/v1/admin/trustpilot";
  const invitations = `${base}/invitations`;
  const read = { permission: "reviews.read" };
  const manage = { permission: "reviews.manage" };

  router.get(`${base}/settings`, read, (ctx) =>
    json({ settings: ctx.db.trustpilotSettings }),
  );

  router.put(`${base}/settings`, manage, async (ctx) => {
    const input = await ctx.body(settingsBody);
    if (input.invitations.enabled && !input.enabled) {
      throw fail(
        400,
        "TRUSTPILOT_SETTINGS_INVALID",
        "Invitations need the integration to be switched on.",
      );
    }
    if (input.enabled) assertConfigured(ctx.db, "display");
    if (input.invitations.enabled) {
      assertConfigured(ctx.db, "invitations");
      const check = ctx.db.trustpilotSnapshot?.check ?? null;
      if (!check?.invitations.ok) {
        throw fail(
          409,
          "TRUSTPILOT_SETTINGS_INVALID",
          "Test the connection first: invitations can be switched on once the test found the Invitation API working.",
          { check },
        );
      }
    }
    ctx.db.trustpilotSettings = {
      enabled: input.enabled,
      invitations: {
        enabled: input.invitations.enabled,
        delayDays: input.invitations.delayDays,
        repeatAfterDays: input.invitations.repeatAfterDays,
        templates: {
          en: input.invitations.templates.en ?? null,
          de: input.invitations.templates.de ?? null,
        },
        senderName: input.invitations.senderName ?? null,
        replyTo: input.invitations.replyTo ?? null,
      },
      display: input.display,
    };
    return json({ settings: ctx.db.trustpilotSettings });
  });

  router.get(`${base}/status`, read, (ctx) => {
    const snapshot = ctx.db.trustpilotSnapshot;
    const counts: Record<TrustpilotInvitationStatus, number> = {
      scheduled: 0,
      sending: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      cancelled: 0,
    };
    for (const entry of ctx.db.trustpilotInvitations) counts[entry.status] += 1;
    return json({
      enabled: ctx.db.trustpilotSettings.enabled,
      invitationsEnabled: ctx.db.trustpilotSettings.invitations.enabled,
      configured: ctx.db.config.trustpilot,
      missing: {
        display: missing(ctx.db, "display"),
        invitations: missing(ctx.db, "invitations"),
      },
      check: snapshot?.check ?? null,
      figures: {
        fetchedAt: snapshot?.fetchedAt ?? null,
        error: snapshot?.error ?? null,
        errorAt: snapshot?.errorAt ?? null,
      },
      invitations: counts,
    });
  });

  router.post(`${base}/check`, manage, (ctx) => {
    assertConfigured(ctx.db, "display");
    return json({ check: runCheck(ctx.db, ctx.now) });
  });

  router.post(`${base}/lookup`, manage, async (ctx) => {
    const { domain } = await ctx.body(lookupBody);
    if (!ctx.db.config.trustpilot.apiKey) {
      throw fail(
        503,
        "TRUSTPILOT_NOT_CONFIGURED",
        "Trustpilot is not set up on the server: TRUSTPILOT_API_KEY is missing.",
        { missing: ["TRUSTPILOT_API_KEY"] },
      );
    }
    askTrustpilot(ctx.db);
    const known = domain.toLowerCase().replace(/^www\./, "");
    return json({
      businessUnit:
        known === BUSINESS_UNIT.identifyingName ? BUSINESS_UNIT : null,
    });
  });

  router.get(`${base}/templates`, read, (ctx) => {
    assertConfigured(ctx.db, "invitations");
    askTrustpilot(ctx.db);
    return json({ items: serviceTemplates() });
  });

  router.get(`${base}/statistics`, read, (ctx) => json(statisticsOf(ctx.db)));

  router.post(`${base}/refresh`, manage, (ctx) => {
    assertConfigured(ctx.db, "display");
    readProfile(ctx.db, ctx.now);
    return json(statisticsOf(ctx.db));
  });

  const filtered = (ctx: { db: Db; query: URLSearchParams }) => {
    const status = enumParam(ctx.query, "status", STATUSES);
    const customerId = idParam(ctx.query, "customerId");
    const orderNumber = ctx.query.get("orderNumber")?.trim().toUpperCase();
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
    return ctx.db.trustpilotInvitations.filter(
      (entry) =>
        (!status || entry.status === status) &&
        (!customerId || entry.customerId === customerId) &&
        (!orderNumber || entry.orderNumber === orderNumber) &&
        (!q || (entry.email ?? "").toLowerCase().startsWith(q.toLowerCase())),
    );
  };

  router.get(`${invitations}/count`, read, (ctx) =>
    json({ total: filtered(ctx).length }),
  );

  router.get(invitations, read, (ctx) => {
    const result = sortedCursorPage(filtered(ctx), ctx.query, {
      createdAt: (entry) => entry.createdAt,
      sendAt: (entry) => entry.sendAt,
      status: (entry) => entry.status,
    });
    return json({
      ...result,
      items: result.items.map((entry) => invitationView(ctx.db, entry)),
    });
  });

  router.post(`${invitations}/test`, manage, async (ctx) => {
    const input = await ctx.body(testBody);
    assertConfigured(ctx.db, "invitations");
    askTrustpilot(ctx.db);
    // A real invitation of Trustpilot in the API; here nothing leaves the mock.
    return json({
      sent: true,
      templateId: templateFor(ctx.db, input.locale),
      locale: TRUSTPILOT_LOCALE[input.locale],
      referenceNumber: `TEST-${ctx.now}`,
    });
  });

  router.get(`${invitations}/:id`, read, (ctx) =>
    json({
      invitation: invitationView(
        ctx.db,
        invitationById(ctx.db, ctx.params.id ?? ""),
      ),
    }),
  );

  router.post(`${invitations}/:id/retry`, manage, (ctx) => {
    const record = invitationById(ctx.db, ctx.params.id ?? "");
    if (record.status !== "failed") {
      throw transitionRefused(
        record,
        "Only a failed invitation can be sent again.",
      );
    }
    record.status = "scheduled";
    record.attempts = 0;
    record.nextAttemptAt = iso(ctx.now);
    record.changedByAdmin = ctx.admin.id;
    return json({ invitation: invitationView(ctx.db, record) });
  });

  router.post(`${invitations}/:id/cancel`, manage, (ctx) => {
    const record = invitationById(ctx.db, ctx.params.id ?? "");
    if (record.status !== "cancelled") {
      if (record.status !== "scheduled") {
        throw transitionRefused(
          record,
          "Only an invitation that waits can be withdrawn.",
        );
      }
      record.status = "cancelled";
      record.reason = "by_admin";
      record.nextAttemptAt = null;
      record.changedByAdmin = ctx.admin.id;
    }
    return json({ invitation: invitationView(ctx.db, record) });
  });
}
