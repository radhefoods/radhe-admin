// Section 6: the legal pages of the shop.

import type {
  AdminRef,
  Id,
  IsoDateTime,
  Locale,
  Translated,
  TranslatedOptional,
} from "./common";

/**
 * The legal pages, in the order the API answers them (`types`). The
 * guarantee and the accessibility statement were added on 2026-12-24.
 */
export type LegalType =
  | "imprint"
  | "shipping"
  | "refund"
  | "terms"
  | "privacy"
  | "withdrawal"
  | "guarantee"
  | "accessibility";
export type LegalStatus = "draft" | "published";

/**
 * Where a version stands in the history of its text (since 2026-12-26):
 * a `draft`, the `active` version that applies now (one per type at most),
 * or `archived`: published once and replaced by a later version, never
 * changed and never deleted. The API works it out from the history each
 * time, also for versions published before the field existed.
 */
export const LEGAL_STATES = ["draft", "active", "archived"] as const;
export type LegalState = (typeof LEGAL_STATES)[number];

export interface LegalDocumentSummary {
  id: Id;
  type: LegalType;
  version: number;
  /** As stored. `state` says more: which published version applies. */
  status: LegalStatus;
  state: LegalState;
  title: Translated;
  /** The summary of changes against the version before; internal. */
  note: string | null;
  publishedAt: IsoDateTime | null;
  /** From when the version applies: the moment it was published. `null` on a draft. */
  validFrom: IsoDateTime | null;
  /**
   * Until when it applied: the moment the next version was published.
   * `null` on a draft and on the active version.
   */
  validUntil: IsoDateTime | null;
  /** The version that replaced this one; `null` unless archived. */
  supersededBy: { id: Id; version: number } | null;
  /** Who published the version; `null` on a draft, or when the admin no longer exists. */
  publishedByAdmin: AdminRef | null;
  /** Who started the version; `null` when the admin no longer exists. */
  createdByAdmin: AdminRef | null;
  /** Who changed it last before it was published; `null`: nobody, or the admin is gone. */
  modifiedByAdmin: AdminRef | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  /** The published version that applies now. */
  isCurrent: boolean;
}

export interface LegalDocument extends Omit<LegalDocumentSummary, "isCurrent"> {
  /** Plain text or Markdown. One language is enough to publish. */
  content: TranslatedOptional;
  /** The languages the version has a text in. Only where `content` is answered. */
  languages: Locale[];
}

/** One line of a comparison: in both texts, only in the earlier, only in the later. */
export type LegalDiffOp = "equal" | "removed" | "added";

export interface LegalDiffLine {
  op: LegalDiffOp;
  text: string;
  /** The number of the line in the earlier text; `null` for an added line. */
  fromLine: number | null;
  /** The number of the line in the later text; `null` for a removed line. */
  toLine: number | null;
}

/** The text of one language, compared line by line. */
export interface LegalTextDiff {
  changed: boolean;
  added: number;
  removed: number;
  unchanged: number;
  /** Every line of both texts in reading order; empty when neither has a text. */
  lines: LegalDiffLine[];
}

/** A version as a comparison names it: without its text, with its languages. */
export type LegalComparedVersion = Omit<LegalDocumentSummary, "isCurrent"> & {
  languages: Locale[];
};

/**
 * `GET …/compare?from=&to=`: two versions of one type. `from` is read as
 * the earlier one. Line endings and spaces at the end of a line are no
 * change.
 */
export interface LegalComparison {
  type: LegalType;
  /** False: titles and texts are the same in both languages. */
  changed: boolean;
  from: LegalComparedVersion;
  to: LegalComparedVersion;
  title: Record<
    Locale,
    { from: string | null; to: string | null; changed: boolean }
  >;
  content: Record<Locale, LegalTextDiff>;
}

export interface LegalDocumentList {
  items: LegalDocumentSummary[];
  /** Every type there is, in the order to show them. */
  types: LegalType[];
  /** Accepted at checkout: both must be published before anyone can check out. */
  requiredTypes: LegalType[];
}

export interface LegalDocumentQuery {
  type?: LegalType;
  status?: LegalStatus;
  state?: LegalState;
}

export interface CreateLegalDocumentInput {
  type: LegalType;
  title: Translated;
  content: TranslatedOptional;
  /** `null` removes the note. */
  note?: string | null;
}

export interface UpdateLegalDocumentInput {
  title?: Translated;
  content?: TranslatedOptional;
  /** `null` removes the note. */
  note?: string | null;
}

/** A version as the page object carries it: without its text and without `isCurrent`. */
export type LegalPageVersion = Omit<LegalDocumentSummary, "isCurrent">;

/** The address of a page in both languages. */
export interface LegalSlugs {
  en: string;
  de: string;
}

/**
 * The page of one type in the shop: its address and its texts for search
 * engines belong to the page, not to a version.
 */
export interface LegalPage {
  type: LegalType;
  /** True for the texts a customer accepts at checkout (`terms`, `privacy`). */
  requiresConsent: boolean;
  /** The address that applies now: what the admin set, else the default. */
  slug: LegalSlugs;
  /** The address the page has when the admin sets none. */
  defaultSlug: LegalSlugs;
  seo: {
    /** `null`: the shop uses the title of the text. */
    title: TranslatedOptional | null;
    description: TranslatedOptional | null;
  };
  /** The published version that applies now; `null`: nothing is published. */
  current: LegalPageVersion | null;
  /** The newest draft; `null`: there is none. */
  draft: LegalPageVersion | null;
  /** How many versions the type has, drafts included. */
  versions: number;
  /** How many of them are archived: published once and replaced since. */
  archivedVersions: number;
  /** When address or search-engine texts were last changed; `null`: never. */
  updatedAt: IsoDateTime | null;
}

export interface LegalPageList {
  /** One per type, also for a type nobody has written yet. */
  items: LegalPage[];
  requiredTypes: LegalType[];
}

/**
 * `PUT …/pages/{type}`: the page as a whole. What is left out or `null`
 * goes back to the default.
 */
export interface LegalPageInput {
  slug?: TranslatedOptional | null;
  seo?: {
    title?: TranslatedOptional;
    description?: TranslatedOptional;
  } | null;
}
