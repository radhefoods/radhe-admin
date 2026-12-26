// Section 46: cookie consent. The API holds what the cookie banner of the
// shop asks (required cookies, and three kinds a visitor can refuse), keeps
// every decision as its proof, and counts them. A record holds no account,
// no email address and no IP address: only the random id the browser keeps.

import { z } from "zod";
import type {
  CookieAction,
  CookieCategory,
  CookieConsentRecord,
  CookieConsentSettings,
  CookieConsentStats,
  CookieText,
  Locale,
} from "../../src/lib/api/types/index.ts";
import type { Db } from "../db.ts";
import { fail, json, newId, validationFailed } from "../http.ts";
import type { Router } from "../router.ts";
import { berlinDay, DAY, HOUR, iso } from "../time.ts";
import { resolveRange } from "./analytics.ts";

const CATEGORIES: readonly CookieCategory[] = [
  "personalization",
  "marketing",
  "analytics",
];
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A decision as stored; the newest of an id is the one that counts. */
export interface CookieConsentStored {
  id: string;
  consentId: string;
  version: number;
  action: CookieAction;
  source: "banner" | "preferences";
  choices: Record<CookieCategory, boolean>;
  locale: Locale;
  createdAt: string;
}

export const DEFAULT_COOKIE_CONSENT: CookieConsentSettings = {
  enabled: true,
  version: 1,
  renewAfterDays: 180,
  keepRecordsDays: 1095,
  required: {
    title: { en: "Required", de: "Erforderlich" },
    description: {
      en: "These cookies are needed for the shop to work: your session, your cart, the checkout and your cookie choice.",
      de: "Diese Cookies sind für den Betrieb des Shops nötig: Ihre Sitzung, Ihr Warenkorb, die Kasse und Ihre Cookie-Auswahl.",
    },
  },
  categories: {
    personalization: {
      enabled: true,
      title: { en: "Personalization", de: "Personalisierung" },
      description: {
        en: "These cookies remember your settings, such as your language and the products you looked at.",
        de: "Diese Cookies merken sich Ihre Einstellungen, etwa Ihre Sprache und zuletzt angesehene Produkte.",
      },
    },
    marketing: {
      enabled: true,
      title: { en: "Marketing", de: "Marketing" },
      description: {
        en: "These cookies help us show offers that fit your interests, here and on other websites.",
        de: "Diese Cookies helfen uns, Ihnen passende Angebote zu zeigen, hier und auf anderen Websites.",
      },
    },
    analytics: {
      enabled: true,
      title: { en: "Analytics", de: "Statistik" },
      description: {
        en: "These cookies tell us how the shop is used, so that we can improve it.",
        de: "Diese Cookies zeigen uns, wie der Shop genutzt wird, damit wir ihn verbessern können.",
      },
    },
  },
};

const zText = z.strictObject({
  en: z.string().min(1).max(600),
  de: z.string().max(600).optional(),
});
const zTexts = { title: zText.optional(), description: zText.optional() };
const zCategory = z.strictObject({
  enabled: z.boolean().optional(),
  ...zTexts,
});
const settingsBody = z.strictObject({
  enabled: z.boolean().optional(),
  renewAfterDays: z.number().int().min(1).max(730).optional(),
  keepRecordsDays: z.number().int().min(30).max(3650).optional(),
  required: z.strictObject(zTexts).optional(),
  categories: z
    .strictObject({
      personalization: zCategory.optional(),
      marketing: zCategory.optional(),
      analytics: zCategory.optional(),
    })
    .optional(),
  askAgain: z.boolean().optional(),
});

/** A text as stored: an empty German text is no German text. */
const clean = (text: CookieText): CookieText =>
  text.de ? { en: text.en, de: text.de } : { en: text.en };

function recordView(
  db: Db,
  record: CookieConsentStored,
  now: number,
): Omit<CookieConsentRecord, "source" | "locale" | "latest"> {
  const settings = db.cookieConsent;
  const decided = Date.parse(record.createdAt);
  const expires = decided + settings.renewAfterDays * DAY;
  return {
    consentId: record.consentId,
    version: record.version,
    action: record.action,
    choices: { required: true, ...record.choices },
    decidedAt: record.createdAt,
    expiresAt: iso(expires),
    valid: record.version === settings.version && now < expires,
  };
}

function statsOf(
  db: Db,
  query: URLSearchParams,
  now: number,
): CookieConsentStats {
  const range = resolveRange(query, now);
  // A visitor who decided more than once counts once, with the last decision.
  const last = new Map<string, CookieConsentStored>();
  let decisions = 0;
  for (const record of [...db.cookieConsents].sort((a, b) =>
    a.id < b.id ? -1 : 1,
  )) {
    const day = berlinDay(Date.parse(record.createdAt));
    if (day < range.from || day > range.to) continue;
    decisions += 1;
    last.set(record.consentId, record);
  }
  const visitors = last.size;
  const figure = (count: number) => ({
    count,
    share: visitors === 0 ? 0 : Math.round((count / visitors) * 1000) / 10,
  });
  const records = [...last.values()];
  const by = (action: CookieAction) =>
    figure(records.filter((record) => record.action === action).length);
  const allows = (category: CookieCategory) =>
    figure(records.filter((record) => record.choices[category]).length);
  return {
    range,
    visitors,
    decisions,
    actions: {
      acceptAll: by("accept_all"),
      declineAll: by("decline_all"),
      custom: by("custom"),
    },
    categories: {
      personalization: allows("personalization"),
      marketing: allows("marketing"),
      analytics: allows("analytics"),
    },
  };
}

export function registerCookieConsent(router: Router): void {
  const base = "/v1/admin/cookie-consent";

  router.get(base, { permission: "settings.read" }, (ctx) =>
    json({ cookieConsent: ctx.db.cookieConsent }),
  );

  router.put(base, { permission: "settings.manage" }, async (ctx) => {
    const input = await ctx.body(settingsBody);
    const before = ctx.db.cookieConsent;
    const after: CookieConsentSettings = {
      enabled: input.enabled ?? before.enabled,
      version: before.version,
      renewAfterDays: input.renewAfterDays ?? before.renewAfterDays,
      keepRecordsDays: input.keepRecordsDays ?? before.keepRecordsDays,
      required: {
        title: input.required?.title
          ? clean(input.required.title)
          : before.required.title,
        description: input.required?.description
          ? clean(input.required.description)
          : before.required.description,
      },
      categories: Object.fromEntries(
        CATEGORIES.map((category) => {
          const own = input.categories?.[category];
          const kept = before.categories[category];
          return [
            category,
            {
              enabled: own?.enabled ?? kept.enabled,
              title: own?.title ? clean(own.title) : kept.title,
              description: own?.description
                ? clean(own.description)
                : kept.description,
            },
          ];
        }),
      ) as CookieConsentSettings["categories"],
    };
    // Nobody decided about a kind that was not offered: ask again.
    const offersMore = CATEGORIES.some(
      (category) =>
        after.categories[category].enabled &&
        !before.categories[category].enabled,
    );
    if (input.askAgain === true || offersMore) {
      after.version = before.version + 1;
    }
    ctx.db.cookieConsent = after;
    return json({ cookieConsent: after });
  });

  router.get(`${base}/stats`, { permission: "analytics.read" }, (ctx) =>
    json(statsOf(ctx.db, ctx.query, ctx.now)),
  );

  router.get(`${base}/records`, { permission: "settings.read" }, (ctx) => {
    const consentId = ctx.query.get("consentId")?.trim() ?? "";
    if (!UUID.test(consentId)) {
      throw validationFailed([
        { field: "consentId", problems: ["consentId must be a UUID"] },
      ]);
    }
    const records = ctx.db.cookieConsents
      .filter((record) => record.consentId === consentId.toLowerCase())
      .sort((a, b) => (a.id < b.id ? 1 : -1));
    if (records.length === 0) {
      throw fail(
        404,
        "COOKIE_CONSENT_NOT_FOUND",
        "No cookie choice is recorded under this id.",
      );
    }
    return json({
      items: records.map((record, index) => ({
        ...recordView(ctx.db, record, ctx.now),
        source: record.source,
        locale: record.locale,
        latest: index === 0,
      })),
    });
  });
}

// --- Demo data ----------------------------------------------------------------

/** The consent ID of the demo visitor who changed their mind: two records. */
export const DEMO_CONSENT_ID = "0b7c1c0e-6f5a-4f0e-9d58-1f6d0f0f4a11";

const demoUuid = (index: number) =>
  `5e0c2a0e-4b6b-4c53-9b0a-${(0x7d2f6a1c9e10 + index).toString(16).padStart(12, "0")}`;

/**
 * Nine decisions of eight browsers over the last days: every button, both
 * places, both languages, and one visitor who decided twice.
 */
export function seedCookieConsent(db: Db, now: number): void {
  const decide = (
    at: number,
    consentId: string,
    action: CookieAction,
    choices: Partial<Record<CookieCategory, boolean>> = {},
    rest: Partial<Pick<CookieConsentStored, "source" | "locale">> = {},
  ) => {
    const all = action === "accept_all";
    db.cookieConsents.push({
      id: newId(at),
      consentId,
      version: db.cookieConsent.version,
      action,
      source: rest.source ?? "banner",
      locale: rest.locale ?? "de",
      choices: {
        personalization: all || choices.personalization === true,
        marketing: all || choices.marketing === true,
        analytics: all || choices.analytics === true,
      },
      createdAt: iso(at),
    });
  };
  decide(now - 6 * DAY, DEMO_CONSENT_ID, "accept_all");
  decide(
    now - 2 * DAY,
    DEMO_CONSENT_ID,
    "custom",
    { analytics: true },
    { source: "preferences" },
  );
  decide(now - 5 * DAY - 2 * HOUR, demoUuid(1), "accept_all");
  decide(now - 4 * DAY, demoUuid(2), "decline_all", {}, { locale: "en" });
  decide(now - 3 * DAY - 5 * HOUR, demoUuid(3), "accept_all");
  decide(
    now - 3 * DAY,
    demoUuid(4),
    "custom",
    { personalization: true, analytics: true },
    { source: "preferences", locale: "en" },
  );
  decide(now - 26 * HOUR, demoUuid(5), "decline_all");
  decide(now - 5 * HOUR, demoUuid(6), "accept_all", {}, { locale: "en" });
  decide(now - 40 * 60_000, demoUuid(7), "accept_all");
}
