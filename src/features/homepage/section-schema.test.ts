import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import type { HomepageSection } from "@/lib/api/types";
import {
  bestsellerTagOf,
  defaultSeeAllText,
  itemKey,
  itemOf,
  layoutOf,
  sourceText,
} from "./rules";
import {
  newSectionDefaults,
  sectionDefaults,
  sectionErrorField,
  sectionSchema,
  toSectionInput,
  toSectionPatch,
  type SectionFormValues,
} from "./section-schema";

const section: HomepageSection = {
  id: "66f3000000000000000000a1",
  title: { en: "Trending now", de: "Jetzt im Trend" },
  type: "products",
  source: "manual",
  items: [],
  itemCount: 0,
  categoryId: null,
  salesPeriodDays: 30,
  maxItems: 8,
  displayLayout: "horizontal_scroll",
  bestsellerTag: false,
  hideSoldOut: false,
  showSeeAll: true,
  seeAllUrl: "/products",
  isActive: true,
  status: "live",
  sortOrder: 0,
  startsAt: "2027-01-10T07:00:00.000Z",
  endsAt: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const parse = (values: SectionFormValues) => sectionSchema.parse(values);
const messages = (values: SectionFormValues) => {
  const result = sectionSchema.safeParse(values);
  return result.success
    ? {}
    : Object.fromEntries(
        result.error.issues.map((issue) => [
          issue.path.join("."),
          issue.message,
        ]),
      );
};
const valid = (change: Partial<SectionFormValues> = {}): SectionFormValues => ({
  ...newSectionDefaults(),
  title: { en: "Trending now", de: "" },
  ...change,
});

describe("the rules of a section", () => {
  it("takes a path of the shop or an https address for See all, and nothing else", () => {
    for (const address of [
      "/products",
      "/categories/rice?sort=new",
      "https://radhefoods.de/en/blog",
    ]) {
      expect(messages(valid({ showSeeAll: true, seeAllUrl: address }))).toEqual(
        {},
      );
    }
    for (const address of [
      "products",
      "//other.example",
      "/\\other.example",
      "http://radhefoods.de",
      "/with space",
      "javascript:alert(1)",
    ]) {
      expect(
        messages(valid({ showSeeAll: true, seeAllUrl: address })),
      ).toHaveProperty("seeAllUrl");
    }
  });

  it("holds the limits of the API", () => {
    expect(messages(valid({ maxItems: "0" }))).toHaveProperty("maxItems");
    expect(messages(valid({ maxItems: "101" }))).toHaveProperty("maxItems");
    expect(messages(valid({ maxItems: "100" }))).toEqual({});
    expect(
      messages(valid({ source: "bestsellers", salesPeriodDays: "366" })),
    ).toHaveProperty("salesPeriodDays");
    expect(messages(valid({ title: { en: "x".repeat(161), de: "" } }))).toEqual(
      { "title.en": "At most 160 characters." },
    );
  });

  it("refuses a source of another type, a category source without category, and an end before the start", () => {
    expect(messages(valid({ type: "brands", source: "deals" }))).toEqual({
      source: "Choose a source of this type.",
    });
    expect(messages(valid({ source: "category" }))).toEqual({
      categoryId: "Choose the category the section follows.",
    });
    expect(
      messages(
        valid({ startsAt: "2027-02-01T10:00", endsAt: "2027-02-01T10:00" }),
      ),
    ).toEqual({ endsAt: "The end must come after the start." });
  });
});

describe("what the API is sent", () => {
  it("creates with the fields of the type and source only", () => {
    expect(toSectionInput(parse(valid()))).toEqual({
      title: { en: "Trending now" },
      type: "products",
      source: "manual",
      maxItems: 8,
      displayLayout: "horizontal_scroll",
      bestsellerTag: false,
      hideSoldOut: false,
      showSeeAll: false,
      isActive: false,
    });
    // A category source left in the form does not travel with another source.
    expect(
      toSectionInput(
        parse(
          valid({
            type: "categories",
            source: "main",
            categoryId: "66f3000000000000000000c1",
            salesPeriodDays: "14",
            // The switches of a products section stay behind too.
            bestsellerTag: true,
            hideSoldOut: true,
            // An address without "See all" is not sent.
            seeAllUrl: "/categories",
            endsAt: "2027-03-01T00:00",
          }),
        ),
      ),
    ).toEqual({
      title: { en: "Trending now" },
      type: "categories",
      source: "main",
      maxItems: 8,
      displayLayout: "horizontal_scroll",
      showSeeAll: false,
      isActive: false,
      endsAt: "2027-03-01T00:00:00+01:00",
    });
  });

  it("sends the layout of a new section, whatever its type and source", () => {
    expect(newSectionDefaults().displayLayout).toBe("horizontal_scroll");
    for (const change of [
      { type: "products", source: "deals" },
      { type: "categories", source: "all" },
      { type: "brands", source: "manual" },
    ] as const) {
      expect(
        toSectionInput(parse(valid({ ...change, displayLayout: "full_grid" }))),
      ).toMatchObject({ ...change, displayLayout: "full_grid" });
    }
    expect(
      messages(valid({ displayLayout: "carousel" as "full_grid" })),
    ).toHaveProperty("displayLayout");
  });

  it("sends a changed layout alone, and nothing while it stays", () => {
    const grid = parse({
      ...sectionDefaults(section),
      displayLayout: "full_grid",
    });
    expect(toSectionPatch(grid, section)).toEqual({
      displayLayout: "full_grid",
    });
    const stored: HomepageSection = { ...section, displayLayout: "full_grid" };
    expect(sectionDefaults(stored).displayLayout).toBe("full_grid");
    expect(toSectionPatch(parse(sectionDefaults(stored)), stored)).toEqual({});
    expect(
      toSectionPatch(
        parse({
          ...sectionDefaults(stored),
          displayLayout: "horizontal_scroll",
        }),
        stored,
      ),
    ).toEqual({ displayLayout: "horizontal_scroll" });
  });

  it("reads a section without a layout, or with one it does not know, as one row", () => {
    const { displayLayout: _layout, ...before } = section;
    expect(layoutOf({})).toBe("horizontal_scroll");
    expect(sectionDefaults(before as HomepageSection).displayLayout).toBe(
      "horizontal_scroll",
    );
    expect(layoutOf({ displayLayout: "carousel" as "full_grid" })).toBe(
      "horizontal_scroll",
    );
    expect(layoutOf({ displayLayout: "full_grid" })).toBe("full_grid");
  });

  it("sends the Bestseller tag of a products section, and a change of it alone", () => {
    expect(newSectionDefaults().bestsellerTag).toBe(false);
    expect(toSectionInput(parse(valid({ bestsellerTag: true })))).toMatchObject(
      { type: "products", bestsellerTag: true },
    );
    // The source "Bestsellers" sends the switch as the form holds it.
    expect(
      toSectionInput(parse(valid({ source: "bestsellers" }))),
    ).toMatchObject({ source: "bestsellers", bestsellerTag: false });
    for (const type of ["categories", "brands"] as const) {
      expect(
        toSectionInput(
          parse(valid({ type, source: "manual", bestsellerTag: true })),
        ),
      ).not.toHaveProperty("bestsellerTag");
    }

    const on = parse({ ...sectionDefaults(section), bestsellerTag: true });
    expect(toSectionPatch(on, section)).toEqual({ bestsellerTag: true });
    const stored: HomepageSection = { ...section, bestsellerTag: true };
    expect(sectionDefaults(stored).bestsellerTag).toBe(true);
    expect(toSectionPatch(parse(sectionDefaults(stored)), stored)).toEqual({});
    expect(
      toSectionPatch(
        parse({ ...sectionDefaults(stored), bestsellerTag: false }),
        stored,
      ),
    ).toEqual({ bestsellerTag: false });
    // A categories section never sends it.
    const categories: HomepageSection = { ...section, type: "categories" };
    expect(
      toSectionPatch(
        parse({ ...sectionDefaults(categories), bestsellerTag: true }),
        categories,
      ),
    ).toEqual({});
  });

  it("reads a section from before the Bestseller tag as switched off", () => {
    const { bestsellerTag: _tag, ...before } = section;
    expect(bestsellerTagOf({})).toBe(false);
    expect(bestsellerTagOf({ bestsellerTag: true })).toBe(true);
    expect(sectionDefaults(before as HomepageSection).bestsellerTag).toBe(
      false,
    );
    expect(
      toSectionPatch(
        parse(sectionDefaults(before as HomepageSection)),
        before as HomepageSection,
      ),
    ).toEqual({});
  });

  it("changes nothing when nothing was changed", () => {
    expect(toSectionPatch(parse(sectionDefaults(section)), section)).toEqual(
      {},
    );
  });

  it("sends only what changed, null for what was emptied, and never the type", () => {
    const values = parse({
      ...sectionDefaults(section),
      title: { en: "Trending now", de: "" },
      source: "bestsellers",
      salesPeriodDays: "7",
      seeAllUrl: "",
      startsAt: "",
      isActive: false,
    });
    expect(toSectionPatch(values, section)).toEqual({
      title: { en: "Trending now" },
      source: "bestsellers",
      salesPeriodDays: 7,
      seeAllUrl: null,
      startsAt: null,
      isActive: false,
    });
  });

  it("keeps an address the section does not offer at the moment", () => {
    const values = parse({ ...sectionDefaults(section), showSeeAll: false });
    expect(toSectionPatch(values, section)).toEqual({ showSeeAll: false });
  });

  it("finds the field of a refusal", () => {
    const refusal = (code: string, details?: Record<string, unknown>) =>
      new ApiError({ status: 400, code, message: code, details });
    expect(sectionErrorField(refusal("HOMEPAGE_SCHEDULE_INVALID"))).toBe(
      "endsAt",
    );
    expect(
      sectionErrorField(
        refusal("HOMEPAGE_SECTION_INVALID", {
          source: "category",
          categoryId: null,
        }),
      ),
    ).toBe("categoryId");
    expect(
      sectionErrorField(
        refusal("HOMEPAGE_SECTION_INVALID", { type: "brands", source: "all" }),
      ),
    ).toBe("source");
    expect(sectionErrorField(refusal("VALIDATION_FAILED"))).toBeNull();
  });
});

describe("the words of a section", () => {
  it("tells the product from one of its pack sizes", () => {
    const product = { productId: "p1", variantId: null };
    const size = { productId: "p1", variantId: "v1" };
    expect(itemKey(product)).not.toBe(itemKey(size));
    expect(itemKey({ categoryId: "p1" })).not.toBe(itemKey(product));
    expect(
      itemOf({
        productId: "p1",
        variantId: "v1",
        product: null,
        shown: false,
        issue: "deleted",
      }),
    ).toEqual(size);
  });

  it("says what an automatic section follows", () => {
    expect(sourceText({ ...section, source: "bestsellers" })).toBe(
      "Follows the catalogue: the products that sold most in the last 30 days, most units first.",
    );
    expect(
      sourceText({ ...section, source: "bestsellers", salesPeriodDays: 1 }),
    ).toContain("in the last 1 day,");
    expect(sourceText({ ...section, source: "deals" })).toBe(
      "Follows the catalogue: the products reduced now, the largest reduction first.",
    );
    expect(defaultSeeAllText("products", "deals")).toBe("the reduced products");
    expect(defaultSeeAllText("brands", "manual")).toBe(
      "the list of all products",
    );
  });
});
