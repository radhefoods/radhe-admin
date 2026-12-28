import type {
  Category,
  DisplayLayout,
  EntryIssue,
  HomepageSection,
  PreviewSeeAll,
  SectionEntry,
  SectionItem,
  SectionSource,
  SectionType,
} from "@/lib/api/types";
import { plural, translated } from "@/lib/format/names";

// The words of the homepage sections (42; docs/reference/backend/homepage.md):
// what a type and a source are called, what a section that follows the
// catalogue shows, and what is the matter with an entry.

export const TYPE_LABEL: Record<SectionType, string> = {
  products: "Products",
  categories: "Categories",
  brands: "Brands",
};

/** One thing a section of a type shows: "product", "category", "brand". */
export const TYPE_NOUN: Record<SectionType, string> = {
  products: "product",
  categories: "category",
  brands: "brand",
};

export const SOURCE_LABEL: Record<SectionSource, string> = {
  manual: "Picked by hand",
  bestsellers: "Bestsellers",
  deals: "Deals",
  new_arrivals: "New arrivals",
  featured: "Featured products",
  category: "One category",
  main: "Main categories",
  all: "All categories",
};

/** The two layouts as the panel names them (`homepage.md`, 1.4). */
export const LAYOUT_LABEL: Record<DisplayLayout, string> = {
  horizontal_scroll: "Horizontal Scroll",
  full_grid: "Full Grid",
};

/** What a layout does in the shop, in the words of the brief. */
export const LAYOUT_TEXT: Record<DisplayLayout, string> = {
  horizontal_scroll: "One row with arrows; moves one card per click.",
  full_grid: "All items at once in several rows, without arrows.",
};

/**
 * The layout of a section. A value this panel does not know, or none at
 * all, is the row: what the shop showed before the field existed, and
 * what the shop does with a value it does not know.
 */
export function layoutOf(section: {
  displayLayout?: DisplayLayout | null;
}): DisplayLayout {
  return section.displayLayout === "full_grid"
    ? "full_grid"
    : "horizontal_scroll";
}

/**
 * The switch "Bestseller tag" as the section stores it. A section from
 * before the field existed carries none and reads as off.
 */
export function bestsellerTagOf(section: {
  bestsellerTag?: boolean | null;
}): boolean {
  return section.bestsellerTag === true;
}

/** What a section is called in the interface: its English heading. */
export function sectionLabel(section: Pick<HomepageSection, "title">): string {
  return translated(section.title) || "Section";
}

/** The name of the category a section follows; one deleted since has none. */
export function categoryName(
  categoryId: string | null,
  categories: readonly Category[] | undefined,
): string | null {
  if (!categoryId) return null;
  const found = categories?.find((entry) => entry.id === categoryId);
  return found ? translated(found.name) : null;
}

/**
 * What a section shows, in a sentence. A manual one shows what was picked;
 * every other one follows the catalogue by itself (`homepage.md`, 1.3).
 */
export function sourceText(
  section: Pick<
    HomepageSection,
    "type" | "source" | "salesPeriodDays" | "categoryId"
  >,
  categories?: readonly Category[],
): string {
  switch (section.source) {
    case "manual":
      return section.type === "products"
        ? "The products and pack sizes you pick, in your order."
        : section.type === "categories"
          ? "The categories you pick, in your order."
          : "The brands you pick, in your order.";
    case "bestsellers":
      return `Follows the catalogue: the products that sold most in the last ${plural(section.salesPeriodDays, "day")}, most units first.`;
    case "deals":
      return "Follows the catalogue: the products reduced now, the largest reduction first.";
    case "new_arrivals":
      return "Follows the catalogue: the products added last, newest first.";
    case "featured":
      return "Follows the catalogue: the products marked as featured, in the order of the shop.";
    case "category": {
      const name = categoryName(section.categoryId, categories);
      return `Follows the catalogue: the products of ${name ?? (section.categoryId ? "its category" : "a category")} and its sub-categories, as the page of the category lists them.`;
    }
    case "main":
      return "Follows the catalogue: every main category the shop shows that holds a product.";
    case "all":
      return "Follows the catalogue: every category the shop shows that holds a product, sub-categories after their parent.";
  }
}

/** "Products · Bestsellers", "Products · Rice", "Brands · Picked by hand". */
export function contentText(
  section: Pick<HomepageSection, "type" | "source" | "categoryId">,
  categories?: readonly Category[],
): string {
  const source =
    section.source === "category"
      ? (categoryName(section.categoryId, categories) ??
        SOURCE_LABEL[section.source])
      : SOURCE_LABEL[section.source];
  return `${TYPE_LABEL[section.type]} · ${source}`;
}

/** What the homepage switch means for the shop, as the brief words it. */
export const SWITCH_TEXT =
  "On: the shop shows these sections. Off: the shop shows its built-in homepage.";

// --- Entries --------------------------------------------------------------------------

/** What tells two entries of a section apart; the API uses the same rule. */
export function itemKey(item: SectionItem): string {
  if ("productId" in item) return `p:${item.productId}:${item.variantId ?? ""}`;
  if ("categoryId" in item) return `c:${item.categoryId}`;
  return `b:${item.brand}`;
}

/** An entry of an answer as the request names it. */
export function itemOf(entry: SectionEntry | SectionItem): SectionItem {
  if ("productId" in entry) {
    return { productId: entry.productId, variantId: entry.variantId ?? null };
  }
  if ("categoryId" in entry) return { categoryId: entry.categoryId };
  return { brand: entry.brand };
}

/** The quiet note on a row, and the sentence behind it (`homepage.md`, 3.3). */
export const ISSUE_TEXT: Record<EntryIssue, { note: string; detail: string }> =
  {
    sold_out: {
      note: "Sold out",
      detail: "It cannot be ordered at the moment: the stock is used up.",
    },
    product_unavailable: {
      note: "Not available",
      detail:
        "It cannot be ordered at the moment: switched to not available, or held back.",
    },
    deleted: { note: "Deleted", detail: "It is no longer in the catalogue." },
    inactive: {
      note: "Not active",
      detail: "The product is a draft or archived.",
    },
    category_hidden: {
      note: "Category hidden",
      detail: "The category, or the category of the product, is hidden.",
    },
    not_offered: {
      note: "No pack size switched on",
      detail: "The product has no pack size switched on.",
    },
    pack_size_deleted: {
      note: "Pack size deleted",
      detail: "The picked pack size is gone.",
    },
    pack_size_disabled: {
      note: "Pack size switched off",
      detail: "The picked pack size is switched off.",
    },
    duplicate: {
      note: "Shown already",
      detail: "An earlier entry shows the same pack size.",
    },
    no_products: {
      note: "No products in the shop",
      detail: "The shop offers no product of the brand.",
    },
    over_limit: {
      note: "Beyond the limit",
      detail: "The section shows its most entries before this one.",
    },
  };

/** "4 of 6 entries are shown in the shop now." Counts the answers of the API. */
export function shownText(entries: readonly SectionEntry[]): string {
  if (entries.length === 0) return "Nothing is picked yet.";
  const shown = entries.filter((entry) => entry.shown).length;
  if (shown === entries.length) {
    return entries.length === 1
      ? "The entry would be shown in the shop now."
      : `All ${entries.length} entries would be shown in the shop now.`;
  }
  return `${shown === 0 ? "None" : shown} of ${plural(entries.length, "entry", "entries")} would be shown in the shop now.`;
}

// --- The preview ----------------------------------------------------------------------

const TARGET_TEXT: Record<PreviewSeeAll["target"], string> = {
  products: "the list of all products",
  deals: "the reduced products",
  new_arrivals: "all products, newest first",
  category: "the page of the category",
  categories: "the page of all categories",
};

/** Where "See all" of a section leads, as the shop will follow it. */
export function seeAllText(seeAll: PreviewSeeAll): string {
  if (seeAll.linkUrl) {
    return seeAll.isExternal ? `${seeAll.linkUrl} (new tab)` : seeAll.linkUrl;
  }
  return TARGET_TEXT[seeAll.target];
}

/**
 * Where "See all" leads while the admin names no address: the list behind
 * the section (`homepage.md`, 4.2).
 */
export function defaultSeeAllText(
  type: SectionType,
  source: SectionSource,
): string {
  if (type === "categories") return TARGET_TEXT.categories;
  if (type === "brands") return TARGET_TEXT.products;
  if (source === "deals") return TARGET_TEXT.deals;
  if (source === "new_arrivals") return TARGET_TEXT.new_arrivals;
  if (source === "category") return TARGET_TEXT.category;
  return TARGET_TEXT.products;
}

// --- What a status means for the shop -------------------------------------------------

/**
 * What the shop does with a section, from the status the API answered and
 * the switch of the page. A live section reaches the shop only once the
 * homepage itself is switched on.
 */
export function statusText(
  section: Pick<HomepageSection, "status">,
  enabled: boolean,
): string {
  switch (section.status) {
    case "live":
      return enabled
        ? "It is on the homepage of the shop."
        : "It is live: the shop shows it once the homepage is switched on.";
    case "scheduled":
      return "It appears when its period starts.";
    case "expired":
      return "Its period has ended: the shop does not show it.";
    default:
      return "It is switched off: the shop does not show it.";
  }
}
