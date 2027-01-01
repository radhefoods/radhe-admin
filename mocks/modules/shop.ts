// Sections 4 (customers), 5 (settings) and 6 (legal pages).

import { z } from "zod";
import type {
  Customer,
  FooterText,
  LegalComparison,
  LegalDiffLine,
  LegalDiffOp,
  LegalDocument,
  LegalDocumentSummary,
  LegalPage,
  LegalSlugs,
  LegalTextDiff,
  LegalType,
  Locale,
  PreparedLegalPage,
  PublishedLegalPage,
} from "../../src/lib/api/types/index.ts";
import { sendFile } from "../billing/common.ts";
import type { Db, LegalRecord } from "../db.ts";
import { companyMissing } from "../domain.ts";
import {
  PREPARED_LEGAL_FILES,
  type PreparedLegalFile,
} from "../legal-prepared.ts";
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
  zCents,
  zTranslated,
} from "../http.ts";
import type { Router } from "../router.ts";
import { shippingSettingsFrom, zShippingRules } from "../shipping.ts";
import { iso } from "../time.ts";

function customerById(db: Db, id: string): Customer {
  const customer = db.customers.find((entry) => entry.id === id);
  if (!customer)
    throw fail(404, "CUSTOMER_NOT_FOUND", "The customer was not found.");
  return customer;
}

const statusBody = z.strictObject({
  status: z.enum(["active", "blocked"]),
  reason: z.string().max(500).optional(),
});

const tiersBody = z.strictObject({
  tiers: z
    .array(z.strictObject({ minOrderValue: zCents(0), fee: zCents(0) }))
    .min(1)
    .max(10),
});
const companyBody = z.strictObject({
  name: z.string().min(1).max(120),
  addressLines: z.array(z.string().min(1).max(120)).min(1).max(5),
  email: z.email(),
  phone: z.string().max(40).optional(),
  website: z.url().optional(),
  vatId: z
    .string()
    .regex(
      /^[A-Z]{2}[A-Z0-9]{2,13}$/,
      "vatId must be a VAT id like DE123456789",
    )
    .optional(),
  taxNumber: z.string().max(40).optional(),
  registration: z.string().max(160).optional(),
  logoUrl: z
    .url()
    .regex(/^https:\/\//, "logoUrl must be an https URL")
    .optional(),
  invoiceFooter: z.string().max(1000).optional(),
});
// The footer of the shop (docs/reference/backend/footer.md, section 3).
const SOCIAL_NETWORKS = [
  "instagram",
  "facebook",
  "x",
  "reddit",
  "youtube",
] as const;
const footerText = z.strictObject({
  en: z.string().min(1).max(120),
  de: z.string().max(120).optional(),
});
const footerBody = z.strictObject({
  socialLinks: z
    .array(
      z.strictObject({
        network: z.enum(SOCIAL_NETWORKS),
        url: z
          .url()
          .max(2000)
          .regex(/^https:\/\/\S+$/, "url must be an https:// address"),
        isActive: z.boolean().optional(),
      }),
    )
    .max(SOCIAL_NETWORKS.length)
    .refine(
      (links) =>
        new Set(links.map((link) => link.network)).size === links.length,
      "socialLinks must name each network once at most",
    )
    .optional(),
  openingDays: footerText.nullable().optional(),
  openingHours: footerText.nullable().optional(),
  // When sent, with all of its fields; only the phone number may be missing.
  company: z
    .strictObject({
      name: z.string().min(1).max(120),
      email: z.email(),
      phone: z.string().max(40).nullable().optional(),
      addressLines: z.array(z.string().min(1).max(120)).min(1).max(5),
    })
    .optional(),
});
/** As the panel is answered: `de` is `null` while no German text was typed. */
const footerTextOf = (
  sent: z.output<typeof footerText> | null,
): FooterText | null => sent && { en: sent.en, de: sent.de || null };

const paymentsBody = z.strictObject({
  checkoutMinutes: z.number().int().min(30).max(1440),
});
const deliveryBody = z.strictObject({
  defaultMethod: z.enum(["radhe_delivery", "dhl", "hermes"]),
  estimate: z.strictObject({
    en: z.string().min(1).max(120),
    de: z.string().min(1).max(120),
  }),
});

/**
 * The seven legal pages, in the order the API answers them. Until
 * 2027-01-01 there were two more, `shipping` and `refund`: every route
 * answers `400` for them now, as for any name that is no type.
 */
const LEGAL_TYPES = [
  "imprint",
  "terms",
  "privacy",
  "withdrawal",
  // Since 2026-12-24. Both start without a version: the admin writes them.
  "guarantee",
  "accessibility",
  // Since 2026-12-31: the cookie policy, last in every list.
  "cookies",
] as const;
/** Accepted at checkout; the others inform and never hold an order up. */
const REQUIRED_LEGAL_TYPES: readonly LegalType[] = ["terms", "privacy"];
const LEGAL_STATUSES = ["draft", "published"] as const;
const LEGAL_STATES = ["draft", "active", "archived"] as const;
const LEGAL_LOCALES: readonly Locale[] = ["en", "de"];
/** The address of each page until the admin sets another one. */
const DEFAULT_LEGAL_SLUGS: Record<LegalType, LegalSlugs> = {
  imprint: { en: "imprint", de: "impressum" },
  terms: { en: "terms", de: "agb" },
  privacy: { en: "privacy", de: "datenschutz" },
  withdrawal: { en: "withdrawal", de: "widerruf" },
  guarantee: { en: "guarantee", de: "garantie" },
  accessibility: { en: "accessibility", de: "barrierefreiheit" },
  cookies: { en: "cookies", de: "cookies" },
};
const zLegalSlug = z
  .string()
  .max(120)
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    "slug may contain lower-case letters, digits and single hyphens",
  )
  .nullish();
const zLegalLine = z.strictObject({
  en: z.string().max(300).nullish(),
  de: z.string().max(300).nullish(),
});
/** The page as a whole: what is left out or null goes back to the default. */
const legalPageBody = z.strictObject({
  slug: z.strictObject({ en: zLegalSlug, de: zLegalSlug }).nullish(),
  seo: z
    .strictObject({
      title: zLegalLine.nullish(),
      description: zLegalLine.nullish(),
    })
    .nullish(),
});
const legalContent = z.strictObject({
  en: z.string().max(300_000).nullish(),
  de: z.string().max(300_000).nullish(),
});
const createLegal = z.strictObject({
  type: z.enum(LEGAL_TYPES),
  title: zTranslated(160),
  content: legalContent,
  note: z.string().max(1000).optional(),
});
const updateLegal = z.strictObject({
  title: zTranslated(160).optional(),
  content: legalContent.optional(),
  note: z.string().max(1000).nullable().optional(),
});

function legalById(db: Db, id: string): LegalRecord {
  const document = db.legal.find((entry) => entry.id === id);
  if (!document) {
    throw fail(
      404,
      "LEGAL_DOCUMENT_NOT_FOUND",
      "The legal text was not found.",
    );
  }
  return document;
}

type LegalValidity = Pick<
  LegalDocument,
  "state" | "validFrom" | "validUntil" | "supersededBy"
>;

/**
 * Where a version stands in the history of its text. The published
 * version with the highest number applies now; every other published one
 * is archived, from the moment the next one was published. A version
 * archived before that moment was stored ended when the next one began.
 */
function legalValidity(db: Db, record: LegalRecord): LegalValidity {
  if (record.status !== "published") {
    return {
      state: "draft",
      validFrom: null,
      validUntil: null,
      supersededBy: null,
    };
  }
  const published = db.legal
    .filter(
      (entry) => entry.type === record.type && entry.status === "published",
    )
    .sort((a, b) => a.version - b.version);
  const next = published[published.indexOf(record) + 1];
  return {
    state: next ? "archived" : "active",
    validFrom: record.publishedAt,
    validUntil: next ? (record.endedAt ?? next.publishedAt) : null,
    supersededBy: next ? { id: next.id, version: next.version } : null,
  };
}

/** A version as the lists and the pages answer it: without its text. */
function legalSummary(
  db: Db,
  record: LegalRecord,
): Omit<LegalDocumentSummary, "isCurrent"> {
  const { content: _content, endedAt: _endedAt, ...stored } = record;
  return {
    ...stored,
    ...legalValidity(db, record),
    // Whoever started a version changed it last, until somebody else does.
    modifiedByAdmin: record.modifiedByAdmin ?? record.createdByAdmin,
  };
}

/** A version with its text, and the languages it has a text in. */
function legalDetail(db: Db, record: LegalRecord): LegalDocument {
  return {
    ...legalSummary(db, record),
    content: record.content,
    languages: LEGAL_LOCALES.filter((locale) => record.content[locale]?.trim()),
  };
}

/**
 * The lines of two texts side by side, in reading order: what stayed, what
 * was taken out, what was put in. The kind of line ending and spaces at
 * the end of a line are no change.
 */
function legalDiff(
  from: string | null | undefined,
  to: string | null | undefined,
): LegalTextDiff {
  const linesOf = (text: string | null | undefined) =>
    text ? text.replace(/\r\n?/g, "\n").split("\n") : [];
  const a = linesOf(from);
  const b = linesOf(to);
  const same = (i: number, j: number) => a[i]!.trimEnd() === b[j]!.trimEnd();
  // run[i][j]: the longest common run of the lines from i and from j on.
  const run = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      run[i]![j] = same(i, j)
        ? run[i + 1]![j + 1]! + 1
        : Math.max(run[i + 1]![j]!, run[i]![j + 1]!);
    }
  }
  const lines: LegalDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(i, j)) {
      lines.push({ op: "equal", text: b[j]!, fromLine: i + 1, toLine: j + 1 });
      i += 1;
      j += 1;
    } else if (
      i < a.length &&
      (j >= b.length || run[i + 1]![j]! >= run[i]![j + 1]!)
    ) {
      lines.push({ op: "removed", text: a[i]!, fromLine: i + 1, toLine: null });
      i += 1;
    } else {
      lines.push({ op: "added", text: b[j]!, fromLine: null, toLine: j + 1 });
      j += 1;
    }
  }
  const count = (op: LegalDiffOp) =>
    lines.filter((line) => line.op === op).length;
  return {
    changed: count("added") + count("removed") > 0,
    added: count("added"),
    removed: count("removed"),
    unchanged: count("equal"),
    lines,
  };
}

const LEGAL_LANGUAGE: Record<Locale, string> = { en: "English", de: "Deutsch" };
const LEGAL_STATE_NAME = {
  draft: "Draft",
  active: "Active",
  archived: "Archived",
} as const;

/** Date and time in the calendar of the shop, with the zone named. */
function legalMoment(value: string | null): string {
  if (!value) return "-";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")} (Europe/Berlin)`;
}

/**
 * One version as a file for the records: what the version is, when it
 * applied and who changed it, in a comment, and below it the text exactly
 * as it was stored. `null`: no text in the language asked for.
 */
function legalFile(
  db: Db,
  record: LegalRecord,
  locale: Locale | undefined,
): { name: string; text: string } | null {
  const languages = (locale ? [locale] : LEGAL_LOCALES).filter((language) =>
    record.content[language]?.trim(),
  );
  const [first] = languages;
  if (!first) return null;
  const view = legalSummary(db, record);
  const title = (language: Locale) =>
    record.title[language]?.trim() || record.title.en;
  const header = [
    `Document: ${title(first)} (${record.type})`,
    `Version: ${record.version}`,
    `Status: ${LEGAL_STATE_NAME[view.state]}`,
    `Language: ${languages.map((language) => LEGAL_LANGUAGE[language]).join(", ")}`,
    `Created: ${legalMoment(record.createdAt)}`,
    `Valid from: ${legalMoment(view.validFrom)}`,
    `Valid until: ${
      view.validUntil
        ? legalMoment(view.validUntil)
        : view.state === "active"
          ? "still in force"
          : "-"
    }`,
    ...(view.supersededBy
      ? [`Replaced by: version ${view.supersededBy.version}`]
      : []),
    `Modified by: ${view.modifiedByAdmin?.name ?? "-"}`,
    `Published by: ${view.publishedByAdmin?.name ?? "-"}`,
    `Summary of changes: ${record.note?.trim() || "-"}`,
    `Record: ${record.id}`,
  ];
  const sections = languages.map((language) => {
    const text = (record.content[language] ?? "").replace(/\r\n?/g, "\n");
    return languages.length > 1
      ? `===== ${LEGAL_LANGUAGE[language]}: ${title(language)} =====\n\n${text}`
      : text;
  });
  return {
    name: `${record.type}-v${record.version}-${locale ?? languages.join("-")}.md`,
    text: [
      "<!--",
      // Nothing a name or a summary holds may end the comment early.
      ...header.map((line) => line.replace(/-->/g, "-- >")),
      "-->",
      "",
      sections.join("\n\n\n"),
      "",
    ].join("\n"),
  };
}

/** The languages of a text that have one, or undefined when none has. */
function filledPair(
  text: { en?: string | null; de?: string | null } | null | undefined,
): { en?: string; de?: string } | undefined {
  const en = text?.en?.trim();
  const de = text?.de?.trim();
  if (!en && !de) return undefined;
  return { ...(en && { en }), ...(de && { de }) };
}

/** The address of a page in each language: what the admin set, else the default. */
function legalSlugs(db: Db, type: LegalType): LegalSlugs {
  const own = db.legalPages[type]?.slug;
  const fallback = DEFAULT_LEGAL_SLUGS[type];
  return { en: own?.en || fallback.en, de: own?.de || fallback.de };
}

/** The page of one type as the admin manages it. */
function legalPage(db: Db, type: LegalType): LegalPage {
  const versions = db.legal
    .filter((entry) => entry.type === type)
    .sort((a, b) => b.version - a.version);
  const summary = (document: LegalRecord | undefined) =>
    document ? legalSummary(db, document) : null;
  const record = db.legalPages[type];
  return {
    type,
    requiresConsent: REQUIRED_LEGAL_TYPES.includes(type),
    slug: legalSlugs(db, type),
    defaultSlug: DEFAULT_LEGAL_SLUGS[type],
    seo: {
      title: record?.seo?.title ?? null,
      description: record?.seo?.description ?? null,
    },
    current: summary(versions.find((entry) => entry.status === "published")),
    draft: summary(versions.find((entry) => entry.status === "draft")),
    versions: versions.length,
    archivedVersions: versions.filter(
      (entry) => legalValidity(db, entry).state === "archived",
    ).length,
    updatedAt: record?.updatedAt ?? null,
  };
}

// --- The prepared texts (since 2026-12-31) -----------------------------------

/** The published version of a type that applies now. */
function liveLegal(db: Db, type: LegalType): LegalRecord | null {
  return (
    db.legal
      .filter((entry) => entry.type === type && entry.status === "published")
      .sort((a, b) => b.version - a.version)[0] ?? null
  );
}

/** Line endings and spaces at the end of a text are no difference. */
const sameLegalText = (a: string | null | undefined, b: string) =>
  (a ?? "").replace(/\r\n?/g, "\n").trimEnd() ===
  b.replace(/\r\n?/g, "\n").trimEnd();

/** The live version has this title and these texts already. */
function isLiveLegal(live: LegalRecord | null, file: PreparedLegalFile) {
  return (
    live !== null &&
    live.title.en === file.title.en &&
    live.title.de === file.title.de &&
    sameLegalText(live.content.en, file.content.en) &&
    sameLegalText(live.content.de, file.content.de)
  );
}

/** What publishing would do to one prepared page. Writes nothing. */
function preparedLegalPage(db: Db, file: PreparedLegalFile): PreparedLegalPage {
  const live = liveLegal(db, file.type);
  return {
    type: file.type,
    title: file.title,
    note: file.note,
    outcome: isLiveLegal(live, file) ? "unchanged" : "would_publish",
    currentVersion: live?.version ?? null,
    characters: { de: file.content.de.length, en: file.content.en.length },
  };
}

export function registerShop(router: Router): void {
  // --- Customers ------------------------------------------------------------
  const customers = "/v1/admin/customers";

  const filteredCustomers = (ctx: { db: Db; query: URLSearchParams }) => {
    const status = enumParam(ctx.query, "status", [
      "active",
      "blocked",
      "deleted",
    ] as const);
    const kind = enumParam(ctx.query, "kind", ["registered", "guest"] as const);
    const email = ctx.query.get("email")?.trim().toLowerCase();
    const q = searchParam(ctx.query);
    if (
      email !== undefined &&
      email !== "" &&
      (email.length < 2 || email.length > 254)
    ) {
      throw validationFailed([
        {
          field: "email",
          problems: ["email must be longer than or equal to 2 characters"],
        },
      ]);
    }
    return ctx.db.customers.filter(
      (customer) =>
        (!status || customer.status === status) &&
        (!kind || customer.kind === kind) &&
        (!email || customer.email.startsWith(email)) &&
        wordsMatch(q, [
          `${customer.firstName ?? ""} ${customer.lastName ?? ""}`,
          customer.email,
          customer.phone,
        ]),
    );
  };

  router.get(`${customers}/count`, { permission: "customers.read" }, (ctx) =>
    json({ total: filteredCustomers(ctx).length }),
  );

  router.get(customers, { permission: "customers.read" }, (ctx) =>
    json(
      sortedCursorPage(filteredCustomers(ctx), ctx.query, {
        createdAt: (customer) => customer.createdAt,
        email: (customer) => customer.email,
        status: (customer) => customer.status,
      }),
    ),
  );

  router.get(`${customers}/:id`, { permission: "customers.read" }, (ctx) =>
    json({ customer: customerById(ctx.db, ctx.params.id ?? "") }),
  );

  router.patch(
    `${customers}/:id/status`,
    { permission: "customers.manage" },
    async (ctx) => {
      const input = await ctx.body(statusBody);
      const customer = customerById(ctx.db, ctx.params.id ?? "");
      if (customer.status === "deleted") {
        throw fail(
          409,
          "CUSTOMER_DELETED",
          "The customer closed this account; it cannot be changed.",
        );
      }
      customer.status = input.status;
      customer.blockedReason =
        input.status === "blocked" ? (input.reason ?? null) : null;
      customer.blockedAt = input.status === "blocked" ? iso(ctx.now) : null;
      customer.updatedAt = iso(ctx.now);
      return json({ customer });
    },
  );

  // --- Settings -------------------------------------------------------------
  const settings = "/v1/admin/settings";
  const company = (db: Db) => ({
    ...db.settings.company,
    missingForInvoices: companyMissing(db),
  });

  router.get(settings, { permission: "settings.read" }, (ctx) =>
    json({
      ...ctx.db.settings,
      company: company(ctx.db),
      payments: {
        ...ctx.db.settings.payments,
        stripeConnected: ctx.db.config.stripe,
      },
      integrations: {
        stripeConnected: ctx.db.config.stripe,
        whatsappConfigured: ctx.db.config.whatsapp,
      },
    }),
  );

  router.put(
    `${settings}/delivery-fee`,
    { permission: "settings.manage" },
    async (ctx) => {
      const input = await ctx.body(tiersBody);
      const starts = input.tiers.map((tier) => tier.minOrderValue);
      const problems: string[] = [];
      if (!starts.includes(0)) problems.push("one tier must start at 0");
      if (new Set(starts).size !== starts.length) {
        problems.push("no two tiers may start at the same value");
      }
      if (problems.length > 0)
        throw validationFailed([{ field: "tiers", problems }]);
      ctx.db.settings.deliveryFee = {
        tiers: [...input.tiers].sort(
          (a, b) => a.minOrderValue - b.minOrderValue,
        ),
      };
      return json({ deliveryFee: ctx.db.settings.deliveryFee });
    },
  );

  // The rules of delivery by the box (34): the whole document. What the
  // optional part leaves out keeps its value; the tiers come back sorted.
  router.put(
    `${settings}/shipping`,
    { permission: "settings.manage" },
    async (ctx) => {
      const input = await ctx.body(zShippingRules);
      ctx.db.settings.shipping = shippingSettingsFrom(
        input,
        ctx.db.settings.shipping,
      );
      return json({ shipping: ctx.db.settings.shipping });
    },
  );

  router.put(
    `${settings}/order-policy`,
    { permission: "settings.manage" },
    async (ctx) => {
      ctx.db.settings.orderPolicy = await ctx.body(
        z.strictObject({
          customerCancellation: z.enum([
            "while_confirmed",
            "until_dispatched",
            "never",
          ]),
        }),
      );
      return json({ orderPolicy: ctx.db.settings.orderPolicy });
    },
  );

  router.put(
    `${settings}/delivery`,
    { permission: "settings.manage" },
    async (ctx) => {
      ctx.db.settings.delivery = await ctx.body(deliveryBody);
      return json({ delivery: ctx.db.settings.delivery });
    },
  );

  router.put(
    `${settings}/return-policy`,
    { permission: "settings.manage" },
    async (ctx) => {
      const input = await ctx.body(
        z.strictObject({
          windowDays: z.number().int().min(0).max(365),
          issueWindowDays: z.number().int().min(0).max(365).optional(),
        }),
      );
      // `issueWindowDays` defaults to `windowDays` (5).
      ctx.db.settings.returnPolicy = {
        windowDays: input.windowDays,
        issueWindowDays: input.issueWindowDays ?? input.windowDays,
      };
      return json({ returnPolicy: ctx.db.settings.returnPolicy });
    },
  );

  router.put(
    `${settings}/company`,
    { permission: "settings.manage" },
    async (ctx) => {
      const input = await ctx.body(companyBody);
      ctx.db.settings.company = { ...input, missingForInvoices: [] };
      return json({ company: company(ctx.db) });
    },
  );

  // Every part is optional: a part that is left out stays as it is. The
  // part `company` writes four fields of the company details themselves.
  router.put(
    `${settings}/footer`,
    { permission: "settings.manage" },
    async (ctx) => {
      const input = await ctx.body(footerBody);
      const stored = ctx.db.settings;
      if (input.company) {
        const { phone: _phone, ...rest } = stored.company;
        const { name, email, phone, addressLines } = input.company;
        stored.company = {
          ...rest,
          name,
          email,
          addressLines,
          ...(phone ? { phone } : {}),
        };
      }
      stored.footer = {
        socialLinks:
          input.socialLinks?.map(({ network, url, isActive }) => ({
            network,
            url,
            isActive: isActive ?? true,
          })) ?? stored.footer.socialLinks,
        openingDays:
          input.openingDays === undefined
            ? stored.footer.openingDays
            : footerTextOf(input.openingDays),
        openingHours:
          input.openingHours === undefined
            ? stored.footer.openingHours
            : footerTextOf(input.openingHours),
      };
      return json({ footer: stored.footer, company: company(ctx.db) });
    },
  );

  router.put(
    `${settings}/payments`,
    { permission: "settings.manage" },
    async (ctx) => {
      ctx.db.settings.payments = await ctx.body(paymentsBody);
      return json({ payments: ctx.db.settings.payments });
    },
  );

  // --- Legal texts ----------------------------------------------------------
  const legal = "/v1/admin/legal-documents";

  router.get(legal, { permission: "legal.read" }, (ctx) => {
    const type = enumParam(ctx.query, "type", LEGAL_TYPES);
    const status = enumParam(ctx.query, "status", LEGAL_STATUSES);
    const state = enumParam(ctx.query, "state", LEGAL_STATES);
    const items = ctx.db.legal
      .filter((entry) => !type || entry.type === type)
      .filter((entry) => !status || entry.status === status)
      .sort(
        (a, b) =>
          LEGAL_TYPES.indexOf(a.type) - LEGAL_TYPES.indexOf(b.type) ||
          b.version - a.version,
      )
      .map((entry) => {
        const summary = legalSummary(ctx.db, entry);
        return { ...summary, isCurrent: summary.state === "active" };
      })
      .filter((entry) => !state || entry.state === state);
    return json({
      items,
      types: LEGAL_TYPES,
      requiredTypes: REQUIRED_LEGAL_TYPES,
    });
  });

  // One page per type, also for a type nobody has written yet.
  router.get(`${legal}/pages`, { permission: "legal.read" }, (ctx) =>
    json({
      items: LEGAL_TYPES.map((type) => legalPage(ctx.db, type)),
      requiredTypes: REQUIRED_LEGAL_TYPES,
    }),
  );

  // Address and search-engine texts of one page, as a whole. No version.
  router.put(
    `${legal}/pages/:type`,
    { permission: "legal.manage" },
    async (ctx) => {
      const type = LEGAL_TYPES.find((entry) => entry === ctx.params.type);
      if (!type) {
        throw fail(
          400,
          "BAD_REQUEST",
          `Validation failed (enum string is expected)`,
        );
      }
      const input = await ctx.body(legalPageBody);
      const slug = filledPair(input.slug);
      const fallback = DEFAULT_LEGAL_SLUGS[type];
      const wanted = [
        ...new Set([slug?.en || fallback.en, slug?.de || fallback.de]),
      ];
      // Two pages with one address could not be told apart: an address
      // that is the type or the address of another page is refused.
      for (const address of wanted) {
        const other = LEGAL_TYPES.find((candidate) => {
          if (candidate === type) return false;
          const taken = legalSlugs(ctx.db, candidate);
          return (
            candidate === address ||
            taken.en === address ||
            taken.de === address
          );
        });
        if (other) {
          throw fail(
            409,
            "LEGAL_SLUG_TAKEN",
            `The address "${address}" belongs to another legal page already.`,
            { slug: address, type: other },
          );
        }
      }
      const title = filledPair(input.seo?.title);
      const description = filledPair(input.seo?.description);
      ctx.db.legalPages[type] = {
        ...(slug && { slug }),
        ...((title || description) && {
          seo: { ...(title && { title }), ...(description && { description }) },
        }),
        updatedAt: iso(ctx.now),
      };
      return json({ page: legalPage(ctx.db, type) });
    },
  );

  // What publishing the prepared texts would do. Writes nothing.
  router.get(`${legal}/prepared`, { permission: "legal.read" }, (ctx) => {
    const pages = PREPARED_LEGAL_FILES.map((file) =>
      preparedLegalPage(ctx.db, file),
    );
    const problems = ctx.db.legalPreparedProblems;
    return json({
      ready: problems.length === 0,
      problems,
      toPublish: pages.filter((page) => page.outcome === "would_publish")
        .length,
      pages,
    });
  });

  // Every prepared page that is not live already gets a new version, and
  // that version is published. All or nothing before the first write.
  router.post(
    `${legal}/prepared/publish`,
    { permission: "legal.manage" },
    (ctx) => {
      const problems = ctx.db.legalPreparedProblems;
      if (problems.length > 0) {
        throw fail(
          409,
          "LEGAL_TEXTS_NOT_READY",
          "The prepared legal texts are not ready to be published. Nothing was published.",
          { problems },
        );
      }
      const by = { id: ctx.admin.id, name: ctx.admin.name };
      const at = iso(ctx.now);
      const pages: PublishedLegalPage[] = PREPARED_LEGAL_FILES.map((file) => {
        const live = liveLegal(ctx.db, file.type);
        if (live && isLiveLegal(live, file)) {
          return {
            type: file.type,
            outcome: "unchanged",
            version: live.version,
          };
        }
        const version =
          Math.max(
            0,
            ...ctx.db.legal
              .filter((entry) => entry.type === file.type)
              .map((entry) => entry.version),
          ) + 1;
        // The end of what applied before. Nothing else of it is touched.
        for (const earlier of ctx.db.legal) {
          if (
            earlier.type === file.type &&
            earlier.status === "published" &&
            earlier.endedAt === undefined
          ) {
            earlier.endedAt = at;
          }
        }
        ctx.db.legal.push({
          id: newId(ctx.now),
          type: file.type,
          version,
          status: "published",
          title: { ...file.title },
          content: { ...file.content },
          note: file.note,
          publishedAt: at,
          publishedByAdmin: by,
          createdByAdmin: by,
          modifiedByAdmin: by,
          createdAt: at,
          updatedAt: at,
        });
        return {
          type: file.type,
          outcome: "published",
          version,
          ...(live && { replaced: live.version }),
        };
      });
      return json({
        published: pages.filter((page) => page.outcome === "published").length,
        pages,
      });
    },
  );

  // One prepared page with its two texts, to read before publishing.
  router.get(`${legal}/prepared/:type`, { permission: "legal.read" }, (ctx) => {
    const type = LEGAL_TYPES.find((entry) => entry === ctx.params.type);
    if (!type) {
      throw fail(
        400,
        "BAD_REQUEST",
        `Validation failed (enum string is expected)`,
      );
    }
    const file = PREPARED_LEGAL_FILES.find((entry) => entry.type === type);
    if (!file) {
      throw fail(
        404,
        "LEGAL_DOCUMENT_NOT_FOUND",
        "There is no prepared text for this legal page.",
      );
    }
    return json({
      page: { ...preparedLegalPage(ctx.db, file), content: file.content },
    });
  });

  router.post(legal, { permission: "legal.manage" }, async (ctx) => {
    const input = await ctx.body(createLegal);
    const version =
      Math.max(
        0,
        ...ctx.db.legal
          .filter((entry) => entry.type === input.type)
          .map((entry) => entry.version),
      ) + 1;
    const by = { id: ctx.admin.id, name: ctx.admin.name };
    const document: LegalRecord = {
      id: newId(ctx.now),
      type: input.type,
      version,
      status: "draft",
      title: input.title,
      content: filledPair(input.content) ?? {},
      note: input.note ?? null,
      publishedAt: null,
      publishedByAdmin: null,
      createdByAdmin: by,
      modifiedByAdmin: by,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    ctx.db.legal.push(document);
    return json({ document: legalDetail(ctx.db, document) }, 201);
  });

  // Two versions of one text side by side; `from` is read as the earlier.
  router.get(`${legal}/compare`, { permission: "legal.read" }, (ctx) => {
    const fromId = idParam(ctx.query, "from");
    const toId = idParam(ctx.query, "to");
    const missing = (["from", "to"] as const).filter(
      (field) => !(field === "from" ? fromId : toId),
    );
    if (!fromId || !toId) {
      throw validationFailed(
        missing.map((field) => ({
          field,
          problems: [`${field} must be the id of a version`],
        })),
      );
    }
    const from = legalById(ctx.db, fromId);
    const to = legalById(ctx.db, toId);
    if (from.type !== to.type) {
      throw fail(
        400,
        "LEGAL_COMPARE_MISMATCH",
        "Only two versions of the same legal text can be compared.",
        { from: from.type, to: to.type },
      );
    }
    const title = {} as LegalComparison["title"];
    const content = {} as LegalComparison["content"];
    for (const locale of LEGAL_LOCALES) {
      const before = from.title[locale]?.trim() || null;
      const after = to.title[locale]?.trim() || null;
      title[locale] = { from: before, to: after, changed: before !== after };
      content[locale] = legalDiff(from.content[locale], to.content[locale]);
    }
    const bare = (record: LegalRecord) => {
      const { content: _content, ...rest } = legalDetail(ctx.db, record);
      return rest;
    };
    const comparison: LegalComparison = {
      type: from.type,
      changed: LEGAL_LOCALES.some(
        (locale) => title[locale].changed || content[locale].changed,
      ),
      from: bare(from),
      to: bare(to),
      title,
      content,
    };
    return json(comparison);
  });

  router.get(`${legal}/:id`, { permission: "legal.read" }, (ctx) =>
    json({
      document: legalDetail(ctx.db, legalById(ctx.db, ctx.params.id ?? "")),
    }),
  );

  // One version as a Markdown file for the records.
  router.get(`${legal}/:id/download`, { permission: "legal.read" }, (ctx) => {
    const locale = enumParam(ctx.query, "locale", LEGAL_LOCALES);
    const file = legalFile(
      ctx.db,
      legalById(ctx.db, ctx.params.id ?? ""),
      locale,
    );
    if (!file) {
      throw fail(
        404,
        "LEGAL_DOCUMENT_NOT_FOUND",
        "This version has no text in the language asked for.",
      );
    }
    return sendFile(
      file.text,
      file.name,
      "text/markdown; charset=utf-8",
      "attachment",
    );
  });

  router.patch(`${legal}/:id`, { permission: "legal.manage" }, async (ctx) => {
    const input = await ctx.body(updateLegal);
    const document = legalById(ctx.db, ctx.params.id ?? "");
    if (document.status === "published") {
      throw fail(
        409,
        "LEGAL_DOCUMENT_PUBLISHED",
        "A published legal text cannot be changed.",
      );
    }
    if (input.title !== undefined) document.title = input.title;
    if (input.content !== undefined)
      document.content = filledPair(input.content) ?? {};
    if (input.note !== undefined) document.note = input.note;
    document.modifiedByAdmin = { id: ctx.admin.id, name: ctx.admin.name };
    document.updatedAt = iso(ctx.now);
    return json({ document: legalDetail(ctx.db, document) });
  });

  router.post(`${legal}/:id/publish`, { permission: "legal.manage" }, (ctx) => {
    const document = legalById(ctx.db, ctx.params.id ?? "");
    if (document.status !== "published") {
      // A draft a later version overtook would be archived in the same
      // breath: a new version is started from its text instead.
      const current = ctx.db.legal
        .filter(
          (entry) =>
            entry.type === document.type && entry.status === "published",
        )
        .sort((a, b) => b.version - a.version)[0];
      if (current && current.version > document.version) {
        throw fail(
          409,
          "LEGAL_VERSION_SUPERSEDED",
          `Version ${current.version} of this legal text is published already. Create a new version instead of publishing an older draft.`,
          { current: current.version, version: document.version },
        );
      }
      // One language is enough: the shop shows it to readers of the other.
      if (!filledPair(document.content)) {
        throw fail(
          400,
          "VALIDATION_FAILED",
          "A legal text needs its content, in English or in German, before it is published.",
        );
      }
      document.status = "published";
      document.publishedAt = iso(ctx.now);
      document.publishedByAdmin = { id: ctx.admin.id, name: ctx.admin.name };
      document.updatedAt = iso(ctx.now);
      // The end of what applied before. Nothing else of it is touched.
      for (const earlier of ctx.db.legal) {
        if (
          earlier.type === document.type &&
          earlier.status === "published" &&
          earlier.version < document.version &&
          earlier.endedAt === undefined
        ) {
          earlier.endedAt = iso(ctx.now);
        }
      }
    }
    return json({ document: legalDetail(ctx.db, document) });
  });

  router.delete(`${legal}/:id`, { permission: "legal.manage" }, (ctx) => {
    const document = legalById(ctx.db, ctx.params.id ?? "");
    if (document.status === "published") {
      throw fail(
        409,
        "LEGAL_DOCUMENT_PUBLISHED",
        "A published legal text cannot be deleted.",
      );
    }
    ctx.db.legal = ctx.db.legal.filter((entry) => entry.id !== document.id);
    return noContent();
  });
}
