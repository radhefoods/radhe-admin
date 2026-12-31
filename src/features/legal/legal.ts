import { z } from "zod";
import { env } from "@/config/env";
import { formatDate } from "@/lib/format/dates";
import type {
  LegalDiffLine,
  LegalDocument,
  LegalDocumentSummary,
  LegalPage,
  LegalPageInput,
  LegalType,
  Locale,
  PreparedLegalPage,
  Translated,
  TranslatedOptional,
} from "@/lib/api/types";

// The legal pages of the shop (documentation, 6; doc/LEGAL_PAGES.md): nine
// types, each in versions. A version is a draft until it is published, and
// never changes afterwards. Only the terms and the privacy policy are
// accepted at checkout: both must be published before anyone can check out.
// The others inform, and never stand between a customer and an order.

/** The order the API answers the types in (`types`). */
export const LEGAL_TYPES: readonly LegalType[] = [
  "imprint",
  "shipping",
  "refund",
  "terms",
  "privacy",
  "withdrawal",
  "guarantee",
  "accessibility",
  "cookies",
];

/** What the panel says about a legal page. */
export interface LegalTypeMeta {
  label: string;
  short: string;
  description: string;
  /** The title a first version starts with: English always, German where it is set. */
  defaultTitle: Translated;
}

export const LEGAL_TYPE: Record<LegalType, LegalTypeMeta> = {
  imprint: {
    label: "Imprint",
    short: "imprint",
    description: "Who runs the shop (Impressum).",
    defaultTitle: { en: "Imprint" },
  },
  shipping: {
    label: "Shipping information",
    short: "shipping information",
    description: "How and where the shop delivers.",
    defaultTitle: { en: "Shipping Information" },
  },
  refund: {
    label: "Refund policy",
    short: "refund policy",
    description: "How money is given back.",
    defaultTitle: { en: "Refund Policy" },
  },
  terms: {
    label: "Terms and conditions",
    short: "terms",
    description: "What customers agree to at checkout.",
    defaultTitle: { en: "Terms and Conditions" },
  },
  privacy: {
    label: "Privacy policy",
    short: "privacy policy",
    description: "How the data of customers is handled.",
    defaultTitle: { en: "Privacy Policy" },
  },
  withdrawal: {
    label: "Right of withdrawal",
    short: "right of withdrawal",
    description: "How a customer withdraws from a contract.",
    defaultTitle: { en: "Right of Withdrawal" },
  },
  // The key is the API's. The page is the customer's statutory rights for
  // defective goods, not a guarantee given by the shop: the shop gives none.
  guarantee: {
    label: "Statutory liability for defects",
    short: "statutory liability for defects",
    description:
      "The customer's legal rights when goods are defective (Gesetzliche Gewährleistung). Not a guarantee of the shop.",
    defaultTitle: {
      en: "Statutory liability for defects (legal guarantee)",
      de: "Gesetzliche Gewährleistung (Mängelhaftung)",
    },
  },
  accessibility: {
    label: "Accessibility statement",
    short: "accessibility statement",
    description: "How accessible the shop is (Erklärung zur Barrierefreiheit).",
    defaultTitle: { en: "Accessibility Statement" },
  },
  // Since 2026-12-31. The policy, not the banner: that one is set in the
  // shop settings ("Cookie consent").
  cookies: {
    label: "Cookie policy",
    short: "cookie policy",
    description:
      "What the shop stores in the browser, and why (Cookie-Richtlinie).",
    defaultTitle: { en: "Cookie policy", de: "Cookie-Richtlinie" },
  },
};

export const TITLE_MAX = 160;
export const CONTENT_MAX = 300_000;
export const NOTE_MAX = 1000;

/** The versions of each type, newest first. */
export function groupByType(
  items: readonly LegalDocumentSummary[],
): Record<LegalType, LegalDocumentSummary[]> {
  const groups = Object.fromEntries(
    LEGAL_TYPES.map((type) => [type, [] as LegalDocumentSummary[]]),
  ) as Record<LegalType, LegalDocumentSummary[]>;
  for (const item of items) groups[item.type]?.push(item);
  for (const type of LEGAL_TYPES)
    groups[type].sort((a, b) => b.version - a.version);
  return groups;
}

/**
 * The types accepted at checkout that have no published version: checkout
 * is refused meanwhile. The pages that only inform are never among them.
 */
export function unpublishedRequiredTypes(
  pages: readonly Pick<LegalPage, "type" | "current">[],
  requiredTypes: readonly LegalType[],
): LegalType[] {
  return requiredTypes.filter(
    (type) => !pages.some((page) => page.type === type && page.current),
  );
}

/** The version before this one, of the same type: what it is compared with. */
export function previousVersion(
  items: readonly LegalDocumentSummary[],
  document: Pick<LegalDocument, "id" | "type" | "version">,
): LegalDocumentSummary | null {
  const earlier = items
    .filter(
      (item) =>
        item.type === document.type &&
        item.id !== document.id &&
        item.version < document.version,
    )
    .sort((a, b) => b.version - a.version);
  return earlier[0] ?? null;
}

/**
 * What publishing the prepared texts would do to a page, in words: its
 * first version, a version that replaces the live one, or nothing.
 */
export function preparedStatusText(
  page: Pick<PreparedLegalPage, "outcome" | "currentVersion">,
): string {
  const { outcome, currentVersion } = page;
  if (outcome === "unchanged") {
    return currentVersion === null
      ? "Live already"
      : `Live already (version ${currentVersion})`;
  }
  return currentVersion === null
    ? "New: first version"
    : `New version (replaces version ${currentVersion})`;
}

/** What "Valid until" says for the version that applies now. */
export const STILL_IN_FORCE = "Still in force";

/** From when until when a version applies or applied, in one line. */
export function validityText(
  version: Pick<LegalDocumentSummary, "state" | "validFrom" | "validUntil">,
): string {
  if (version.state === "draft") return "Not published";
  if (version.state === "active") {
    return `Valid from ${formatDate(version.validFrom)}, still in force`;
  }
  return `Valid from ${formatDate(version.validFrom)} until ${formatDate(version.validUntil)}`;
}

/** The languages a version has a text in, in words. */
export function languagesText(languages: readonly Locale[]): string {
  const en = languages.includes("en");
  const de = languages.includes("de");
  if (en && de) return "English and German";
  if (en) return "English only";
  if (de) return "German only";
  return "No text yet";
}

/**
 * The name a downloaded version is saved under when the API names none:
 * `terms-v2-de.md`, as the API names its files.
 */
export function downloadName(
  document: Pick<LegalDocument, "type" | "version">,
  locale: Locale,
): string {
  return `${document.type}-v${document.version}-${locale}.md`;
}

/** The earlier of two versions first: a comparison reads `from` as the earlier one. */
export function inOrder<T extends { version: number }>(a: T, b: T): [T, T] {
  return a.version <= b.version ? [a, b] : [b, a];
}

/** A stretch of a comparison: lines to show, or unchanged lines folded away. */
export type DiffStretch =
  | { kind: "lines"; lines: LegalDiffLine[] }
  | { kind: "folded"; key: number; lines: LegalDiffLine[] };

/** How many unchanged lines stay visible next to a change. */
export const DIFF_CONTEXT = 3;

/**
 * The lines of a comparison with long unchanged passages folded away: the
 * lines next to a change stay, so that a change is read in its place. A
 * passage is folded only when that hides more than it costs to say so.
 */
export function foldUnchanged(
  lines: readonly LegalDiffLine[],
  open: ReadonlySet<number> = new Set(),
): DiffStretch[] {
  const stretches: DiffStretch[] = [];
  const show = (shown: LegalDiffLine[]) => {
    if (shown.length === 0) return;
    const last = stretches[stretches.length - 1];
    if (last?.kind === "lines") last.lines.push(...shown);
    else stretches.push({ kind: "lines", lines: [...shown] });
  };
  let index = 0;
  while (index < lines.length) {
    const start = index;
    if (lines[index]!.op !== "equal") {
      show([lines[index]!]);
      index += 1;
      continue;
    }
    while (index < lines.length && lines[index]!.op === "equal") index += 1;
    const run = lines.slice(start, index);
    // Context is kept towards a change only: not at the very start or end.
    const head = start === 0 ? 0 : DIFF_CONTEXT;
    const tail = index === lines.length ? 0 : DIFF_CONTEXT;
    const hidden = run.length - head - tail;
    if (hidden < 4 || open.has(start)) {
      show(run);
      continue;
    }
    show(run.slice(0, head));
    stretches.push({
      kind: "folded",
      key: start,
      lines: run.slice(head, run.length - tail),
    });
    show(run.slice(run.length - tail));
  }
  return stretches;
}

/**
 * The words for a page. The API decides which pages there are: one that
 * this version of the panel has no words for (a newer API) goes by its key,
 * so that the screens show it like every other page instead of failing.
 */
export function legalTypeMeta(type: LegalType): LegalTypeMeta {
  const known: LegalTypeMeta | undefined = LEGAL_TYPE[type];
  return (
    known ?? {
      label: type,
      short: type,
      description:
        "This version of the panel has no name for this page yet: it is shown by its key.",
      defaultTitle: { en: type },
    }
  );
}

/** `Terms and conditions, version 3` */
export function versionName(
  document: Pick<LegalDocument, "type" | "version">,
): string {
  return `${legalTypeMeta(document.type).label}, version ${document.version}`;
}

function filled(text: string | null | undefined): string | undefined {
  return text && text.trim() !== "" ? text : undefined;
}

/** A title as the API takes it: English always, German only when there is one. */
export function toTitle(value: { en: string; de?: string | null }): Translated {
  const de = filled(value.de)?.trim();
  return de ? { en: value.en.trim(), de } : { en: value.en.trim() };
}

/** A content as the API takes it: a language without text is left out. */
export function toContent(value: {
  en?: string | null;
  de?: string | null;
}): TranslatedOptional {
  const content: TranslatedOptional = {};
  const en = filled(value.en);
  const de = filled(value.de);
  if (en) content.en = en;
  if (de) content.de = de;
  return content;
}

export function hasText(value: string | null | undefined): boolean {
  return Boolean(value && value.trim() !== "");
}

/**
 * The language a text is written in when it is written in one only: the
 * shop then shows that text to readers of the other language. `null` when
 * both languages have a text, or neither has.
 */
export function onlyLanguage(content: {
  en?: string | null;
  de?: string | null;
}): Locale | null {
  const en = hasText(content.en);
  const de = hasText(content.de);
  if (en === de) return null;
  return en ? "en" : "de";
}

// --- The page of a type: its address and its texts for search engines --------

/**
 * Where the website keeps its legal pages, per language: `/en/legal/terms`,
 * `/de/rechtliches/agb` (`src/i18n/routing.ts` of the website; the language
 * is always part of the address there).
 */
const LEGAL_SECTION: Record<Locale, string> = {
  en: "legal",
  de: "rechtliches",
};

/** The full address of a legal page in the shop, in one language. */
export function legalPageUrl(locale: Locale, slug: string): string {
  return `${env.shopUrl}/${locale}/${LEGAL_SECTION[locale]}/${slug}`;
}

export const PAGE_RULES = {
  slugMaxLength: 120,
  seoMaxLength: 300,
} as const;

/** Lower-case letters, digits and single hyphens (the API's rule). */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const atMost = (max: number) => `At most ${max} characters.`;

const zAddress = z
  .string()
  .trim()
  .max(PAGE_RULES.slugMaxLength, atMost(PAGE_RULES.slugMaxLength))
  .refine(
    (value) => value === "" || SLUG.test(value),
    "Lower-case letters, digits and single hyphens only: shipping-information",
  );
const zSeoLine = z
  .string()
  .trim()
  .max(PAGE_RULES.seoMaxLength, atMost(PAGE_RULES.seoMaxLength));

/** The form of a page. An empty field means the default. */
export const pageSchema = z.object({
  slug: z.object({ en: zAddress, de: zAddress }),
  seoTitle: z.object({ en: zSeoLine, de: zSeoLine }),
  seoDescription: z.object({ en: zSeoLine, de: zSeoLine }),
});

export type PageFormValues = z.input<typeof pageSchema>;

export const EMPTY_PAGE: PageFormValues = {
  slug: { en: "", de: "" },
  seoTitle: { en: "", de: "" },
  seoDescription: { en: "", de: "" },
};

/**
 * The page as its form holds it. The API answers the address that applies;
 * one that equals the default is shown as an empty field, which means the
 * same.
 */
export function pageDefaults(
  page: Pick<LegalPage, "slug" | "defaultSlug" | "seo">,
): PageFormValues {
  const own = (locale: Locale) =>
    page.slug[locale] === page.defaultSlug[locale] ? "" : page.slug[locale];
  return {
    slug: { en: own("en"), de: own("de") },
    seoTitle: {
      en: page.seo.title?.en ?? "",
      de: page.seo.title?.de ?? "",
    },
    seoDescription: {
      en: page.seo.description?.en ?? "",
      de: page.seo.description?.de ?? "",
    },
  };
}

function pair(value: { en: string; de: string }): TranslatedOptional | null {
  const en = value.en.trim();
  const de = value.de.trim();
  if (!en && !de) return null;
  return { ...(en && { en }), ...(de && { de }) };
}

/**
 * The page as `PUT …/pages/{type}` takes it: everything the page keeps,
 * since the call replaces the whole page. What is empty is left out and
 * goes back to the default.
 */
export function toPageInput(values: PageFormValues): LegalPageInput {
  const input: LegalPageInput = {};
  const slug = pair(values.slug);
  if (slug) input.slug = slug;
  const title = pair(values.seoTitle);
  const description = pair(values.seoDescription);
  if (title || description) {
    input.seo = {
      ...(title && { title }),
      ...(description && { description }),
    };
  }
  return input;
}

export function samePage(a: PageFormValues, b: PageFormValues): boolean {
  return JSON.stringify(toPageInput(a)) === JSON.stringify(toPageInput(b));
}
