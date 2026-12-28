import { z } from "zod";
import { hasErrorCode } from "@/lib/api/errors";
import {
  DISPLAY_LAYOUTS,
  HOMEPAGE_RULES,
  SECTION_SOURCES,
  SECTION_TYPES,
  type HomepageSection,
  type SectionInput,
  type SectionPatch,
  type SectionSource,
  type SectionType,
} from "@/lib/api/types";
import { berlinToIso, toLocalInput } from "@/lib/format/dates";
import { translatedDefaults, zInt } from "@/lib/validation";
import { bestsellerTagOf, layoutOf } from "./rules";

// The rules of the API for a section (docs/reference/backend/homepage.md,
// section 3): a heading, a type that is fixed once created, a source that
// fits the type, the fields of the source, a limit, a layout, "See all"
// with an optional address, the switch, and a period whose end comes after
// its start.

const { titleMaxLength, linkMaxLength, shown, salesPeriod } = HOMEPAGE_RULES;

/**
 * A path with one leading slash, or an https address; no spaces. A
 * backslash after the slash is refused like a second slash: a browser reads
 * `/\host` as `//host`, which is another site.
 */
const LINK = /^(\/(?![/\\])\S*|https:\/\/\S+)$/;

const ALL_SOURCES = [
  "manual",
  "bestsellers",
  "deals",
  "new_arrivals",
  "featured",
  "category",
  "main",
  "all",
] as const satisfies readonly SectionSource[];

/** A German date and time as typed, or nothing. */
const moment = z
  .string()
  .refine(
    (value) => value === "" || berlinToIso(value) !== null,
    "Enter a date and a time, or leave it empty.",
  );

const heading = z
  .string()
  .trim()
  .max(titleMaxLength, `At most ${titleMaxLength} characters.`);

export const sectionSchema = z
  .object({
    title: z.object({
      en: heading.min(1, "The English heading is required."),
      de: heading,
    }),
    type: z.enum(SECTION_TYPES),
    source: z.enum(ALL_SOURCES),
    categoryId: z.string(),
    salesPeriodDays: zInt(salesPeriod),
    maxItems: zInt(shown),
    displayLayout: z.enum(DISPLAY_LAYOUTS),
    bestsellerTag: z.boolean(),
    hideSoldOut: z.boolean(),
    showSeeAll: z.boolean(),
    seeAllUrl: z
      .string()
      .trim()
      .max(
        linkMaxLength,
        `At most ${linkMaxLength.toLocaleString("en")} characters.`,
      )
      .refine(
        (value) => value === "" || LINK.test(value),
        "A path of the shop starting with one slash (for example /categories/rice), or an https:// address. No spaces.",
      ),
    isActive: z.boolean(),
    startsAt: moment,
    endsAt: moment,
  })
  .superRefine((values, context) => {
    if (!SECTION_SOURCES[values.type].includes(values.source)) {
      context.addIssue({
        code: "custom",
        path: ["source"],
        message: "Choose a source of this type.",
      });
    }
    if (values.source === "category" && values.categoryId === "") {
      context.addIssue({
        code: "custom",
        path: ["categoryId"],
        message: "Choose the category the section follows.",
      });
    }
    const start = values.startsAt && berlinToIso(values.startsAt);
    const end = values.endsAt && berlinToIso(values.endsAt);
    if (start && end && Date.parse(end) <= Date.parse(start)) {
      context.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "The end must come after the start.",
      });
    }
  });

export type SectionFormValues = z.input<typeof sectionSchema>;
export type SectionFormOutput = z.output<typeof sectionSchema>;

/** A new section: products picked by hand in one row, switched off, the defaults of the API. */
export function newSectionDefaults(): SectionFormValues {
  return {
    title: { en: "", de: "" },
    type: "products",
    source: "manual",
    categoryId: "",
    salesPeriodDays: String(salesPeriod.default),
    maxItems: String(shown.default),
    displayLayout: "horizontal_scroll",
    bestsellerTag: false,
    hideSoldOut: false,
    showSeeAll: false,
    seeAllUrl: "",
    isActive: false,
    startsAt: "",
    endsAt: "",
  };
}

export function sectionDefaults(section: HomepageSection): SectionFormValues {
  return {
    title: translatedDefaults(section.title),
    type: section.type,
    source: section.source,
    categoryId: section.categoryId ?? "",
    salesPeriodDays: String(section.salesPeriodDays),
    maxItems: String(section.maxItems),
    displayLayout: layoutOf(section),
    bestsellerTag: bestsellerTagOf(section),
    hideSoldOut: section.hideSoldOut,
    showSeeAll: section.showSeeAll,
    seeAllUrl: section.seeAllUrl ?? "",
    isActive: section.isActive,
    startsAt: toLocalInput(section.startsAt),
    endsAt: toLocalInput(section.endsAt),
  };
}

/** The heading as the API takes it: German only when there is one. */
function titleOf(title: SectionFormOutput["title"]): SectionInput["title"] {
  return { en: title.en, ...(title.de ? { de: title.de } : {}) };
}

/** A typed moment as the API wants it; nothing typed is no moment. */
function instantOf(value: string): string | null {
  return value ? berlinToIso(value) : null;
}

/**
 * What `POST /homepage/sections` gets. Only the fields that belong to the
 * type and the source go along; what was left empty is left out, and the
 * API applies its defaults.
 */
export function toSectionInput(values: SectionFormOutput): SectionInput {
  const input: SectionInput = {
    title: titleOf(values.title),
    type: values.type,
    source: values.source,
    maxItems: values.maxItems,
    displayLayout: values.displayLayout,
    showSeeAll: values.showSeeAll,
    isActive: values.isActive,
  };
  if (values.source === "category") input.categoryId = values.categoryId;
  if (values.source === "bestsellers") {
    input.salesPeriodDays = values.salesPeriodDays;
  }
  if (values.type === "products") {
    input.bestsellerTag = values.bestsellerTag;
    input.hideSoldOut = values.hideSoldOut;
  }
  if (values.showSeeAll && values.seeAllUrl) input.seeAllUrl = values.seeAllUrl;
  const startsAt = instantOf(values.startsAt);
  const endsAt = instantOf(values.endsAt);
  if (startsAt) input.startsAt = startsAt;
  if (endsAt) input.endsAt = endsAt;
  return input;
}

/**
 * What `PATCH /homepage/sections/{id}` gets: only what changed, and never
 * the type. An emptied address or date is sent as `null`. The category and
 * the days of sales are sent only while their source is the chosen one;
 * the API keeps what a section does not use at the moment.
 */
export function toSectionPatch(
  values: SectionFormOutput,
  section: HomepageSection,
): SectionPatch {
  const patch: SectionPatch = {};
  const title = titleOf(values.title);
  if (
    title.en !== section.title.en ||
    (title.de ?? "") !== (section.title.de ?? "")
  ) {
    patch.title = title;
  }
  if (values.source !== section.source) patch.source = values.source;
  if (
    values.source === "category" &&
    values.categoryId !== (section.categoryId ?? "")
  ) {
    patch.categoryId = values.categoryId;
  }
  if (
    values.source === "bestsellers" &&
    values.salesPeriodDays !== section.salesPeriodDays
  ) {
    patch.salesPeriodDays = values.salesPeriodDays;
  }
  if (values.maxItems !== section.maxItems) patch.maxItems = values.maxItems;
  if (values.displayLayout !== layoutOf(section)) {
    patch.displayLayout = values.displayLayout;
  }
  if (
    section.type === "products" &&
    values.bestsellerTag !== bestsellerTagOf(section)
  ) {
    patch.bestsellerTag = values.bestsellerTag;
  }
  if (
    section.type === "products" &&
    values.hideSoldOut !== section.hideSoldOut
  ) {
    patch.hideSoldOut = values.hideSoldOut;
  }
  if (values.showSeeAll !== section.showSeeAll) {
    patch.showSeeAll = values.showSeeAll;
  }
  if (values.showSeeAll && values.seeAllUrl !== (section.seeAllUrl ?? "")) {
    patch.seeAllUrl = values.seeAllUrl || null;
  }
  if (values.isActive !== section.isActive) patch.isActive = values.isActive;
  if (values.startsAt !== toLocalInput(section.startsAt)) {
    patch.startsAt = instantOf(values.startsAt);
  }
  if (values.endsAt !== toLocalInput(section.endsAt)) {
    patch.endsAt = instantOf(values.endsAt);
  }
  return patch;
}

/** The field a documented refusal of the API belongs to. */
export function sectionErrorField(
  error: unknown,
): "endsAt" | "categoryId" | "source" | null {
  if (hasErrorCode(error, "HOMEPAGE_SCHEDULE_INVALID")) return "endsAt";
  if (hasErrorCode(error, "HOMEPAGE_SECTION_INVALID")) {
    return error.details && "categoryId" in error.details
      ? "categoryId"
      : "source";
  }
  return null;
}

/** The sources a type takes, for the select of the form. */
export function sourcesOf(type: SectionType): readonly SectionSource[] {
  return SECTION_SOURCES[type];
}
