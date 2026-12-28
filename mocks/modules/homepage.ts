// Section 42: the homepage of the shop as the admin arranges it: sections
// of products, categories or brands, picked by hand or following the
// catalogue, in an order, each with a switch and a period, and one switch
// for the whole page. docs/reference/backend/homepage.md.
//
// Nothing of the catalogue is stored with a section: names, prices,
// pictures and stock are read every time an answer is put together.

import { z } from "zod";
import type {
  EntryIssue,
  HomepageSection,
  HomepageSectionDetail,
  Locale,
  PreviewSection,
  SectionEntry,
  SectionItem,
  SectionSource,
  SectionStatus,
  SectionType,
  SeeAllTarget,
  StoreBrandTile,
  StoreCategoryCard,
  StoreImage,
  StoreOrdering,
  StoreProductCard,
} from "../../src/lib/api/types/index.ts";
import type {
  AdminImage,
  CategoryRecord,
  Db,
  ProductRecord,
  VariantRecord,
} from "../db.ts";
import {
  categoryView,
  defaultVariantOf,
  descendantIds,
  orderedCategories,
  priceView,
  productSummary,
  sortedVariants,
  variantImages,
} from "../domain.ts";
import { fail, json, newId, noContent, zId } from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, iso } from "../time.ts";
import { brandChoices } from "./automatic-discounts.ts";

export const MAX_SECTIONS = 100;
export const MAX_SECTION_ITEMS = 100;
const DEFAULT_MAX_ITEMS = 8;
/** What a section created before the field existed answers (1.4). */
const DISPLAY_LAYOUTS = ["horizontal_scroll", "full_grid"] as const;
const DEFAULT_DISPLAY_LAYOUT = "horizontal_scroll";
const DEFAULT_SALES_PERIOD_DAYS = 30;

const TYPES = ["products", "categories", "brands"] as const;
const SOURCES: Record<SectionType, readonly SectionSource[]> = {
  products: [
    "manual",
    "bestsellers",
    "deals",
    "new_arrivals",
    "featured",
    "category",
  ],
  categories: ["manual", "main", "all"],
  brands: ["manual"],
};
const ALL_SOURCES = [
  "manual",
  "bestsellers",
  "deals",
  "new_arrivals",
  "featured",
  "category",
  "main",
  "all",
] as const;

/** A section as stored: its status and the count of its entries are worked out on reading. */
export type HomepageSectionRecord = Omit<
  HomepageSection,
  "status" | "itemCount"
>;

/** The switch of the page starts off: the shop keeps its built-in homepage. */
export const DEFAULT_HOMEPAGE_SETTINGS = { enabled: false };

// --- Rules ---------------------------------------------------------------------

function statusOf(record: HomepageSectionRecord, now: number): SectionStatus {
  if (!record.isActive) return "inactive";
  if (record.startsAt && Date.parse(record.startsAt) > now) return "scheduled";
  if (record.endsAt && Date.parse(record.endsAt) <= now) return "expired";
  return "live";
}

/** In display order. */
export function orderedSections(db: Db): HomepageSectionRecord[] {
  return [...db.homepageSections].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
  );
}

function sectionById(db: Db, id: string): HomepageSectionRecord {
  const found = db.homepageSections.find((entry) => entry.id === id);
  if (!found) {
    throw fail(
      404,
      "HOMEPAGE_SECTION_NOT_FOUND",
      "Homepage section not found.",
    );
  }
  return found;
}

function sectionView(
  record: HomepageSectionRecord,
  now: number,
): HomepageSection {
  return {
    ...record,
    itemCount: record.items.length,
    status: statusOf(record, now),
  };
}

/** Only a section of products can mark what it shows as bestsellers. */
function assertBestsellerTag(
  type: SectionType,
  bestsellerTag: boolean | undefined,
): void {
  if (bestsellerTag === true && type !== "products") {
    throw fail(
      400,
      "HOMEPAGE_SECTION_INVALID",
      `A ${type} section cannot carry the bestseller tag: only a section of products can.`,
      { type, bestsellerTag },
    );
  }
}

/** The source must fit the type, and the source `category` needs its category. */
function assertSource(
  db: Db,
  type: SectionType,
  source: SectionSource,
  categoryId: string | null,
): void {
  if (!SOURCES[type].includes(source)) {
    throw fail(
      400,
      "HOMEPAGE_SECTION_INVALID",
      `A ${type} section cannot take its content from "${source}".`,
      { type, source },
    );
  }
  if (source !== "category") return;
  if (!categoryId || !db.categories.some((entry) => entry.id === categoryId)) {
    throw fail(
      400,
      "HOMEPAGE_SECTION_INVALID",
      categoryId
        ? "The category of the section is not in the catalogue."
        : "A section that shows a category needs categoryId.",
      { source, categoryId },
    );
  }
}

function assertPeriod(startsAt: string | null, endsAt: string | null): void {
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    throw fail(
      400,
      "HOMEPAGE_SCHEDULE_INVALID",
      "The end must come after the start.",
    );
  }
}

interface ItemInput {
  productId?: string;
  variantId?: string | null;
  categoryId?: string;
  brand?: string;
}

const itemKey = (item: ItemInput): string =>
  item.productId
    ? `p:${item.productId}:${item.variantId ?? ""}`
    : item.categoryId
      ? `c:${item.categoryId}`
      : `b:${item.brand ?? ""}`;

/**
 * The entries of a request as they are stored: of the kind the section
 * shows, none twice, and every one of them in the catalogue.
 */
function itemsOf(db: Db, type: SectionType, input: ItemInput[]): SectionItem[] {
  const clean: SectionItem[] = [];
  const seen = new Set<string>();
  for (const [index, item] of input.entries()) {
    const brand = item.brand?.trim();
    const named = {
      products: Boolean(item.productId),
      categories: Boolean(item.categoryId),
      brands: Boolean(brand),
    };
    const others = TYPES.some((kind) => kind !== type && named[kind]);
    if (!named[type] || others || (type !== "products" && item.variantId)) {
      const what =
        type === "products"
          ? "a product"
          : type === "categories"
            ? "a category"
            : "a brand";
      throw fail(
        400,
        "HOMEPAGE_ITEMS_INVALID",
        `Every entry of a ${type} section names ${what} and nothing else.`,
        { reason: "wrong_kind", index },
      );
    }
    const entry: SectionItem =
      type === "products"
        ? {
            productId: item.productId as string,
            variantId: item.variantId ?? null,
          }
        : type === "categories"
          ? { categoryId: item.categoryId as string }
          : { brand: brand as string };
    const key = itemKey(entry);
    if (seen.has(key)) {
      throw fail(400, "HOMEPAGE_ITEMS_INVALID", "An entry is named twice.", {
        reason: "duplicate",
        index,
      });
    }
    seen.add(key);
    clean.push(entry);
  }

  const brands = new Set(brandChoices(db).map((brand) => brand.name));
  const unknown = clean.filter((item) => {
    if ("productId" in item) {
      const product = db.products.find((entry) => entry.id === item.productId);
      // A pack size must belong to its product.
      return (
        !product ||
        (item.variantId !== null &&
          !product.variants.some((variant) => variant.id === item.variantId))
      );
    }
    if ("categoryId" in item) {
      return !db.categories.some((entry) => entry.id === item.categoryId);
    }
    return !brands.has(item.brand);
  });
  if (unknown.length > 0) {
    throw fail(
      400,
      "HOMEPAGE_ITEMS_INVALID",
      "An entry is not in the catalogue.",
      { reason: "unknown", items: unknown },
    );
  }
  return clean;
}

// --- What the shop offers ---------------------------------------------------------

/** The categories the shop does not show: hidden ones and everything below them. */
function hiddenCategories(db: Db): Set<string> {
  return new Set(
    db.categories
      .filter((category) => !category.isVisible)
      .flatMap((category) => descendantIds(db, category.id)),
  );
}

const enabledVariants = (product: ProductRecord): VariantRecord[] =>
  sortedVariants(product).filter((variant) => variant.isEnabled);

/** Active, with a pack size switched on, in a category the shop shows. */
function offered(product: ProductRecord, hidden: Set<string>): boolean {
  return (
    product.status === "active" &&
    enabledVariants(product).length > 0 &&
    !hidden.has(product.categoryId)
  );
}

/** Whether a customer can order a pack size right now, and how many packs. */
function orderingOf(
  product: ProductRecord,
  variant: VariantRecord,
): StoreOrdering {
  const remaining = variant.stock.quantity;
  const base = {
    minQuantity: product.minOrderQuantity,
    maxQuantity:
      product.maxOrderQuantity === null
        ? remaining
        : Math.min(product.maxOrderQuantity, remaining),
    remaining,
  };
  if (!product.isAvailable || !variant.isEnabled) {
    return { canOrder: false, reason: "product_unavailable", ...base };
  }
  if (remaining < product.minOrderQuantity) {
    return { canOrder: false, reason: "sold_out", ...base };
  }
  return { canOrder: true, reason: null, ...base };
}

/** The products in the order of the shop: categories in display order, then positions. */
function inShopOrder(db: Db, products: ProductRecord[]): ProductRecord[] {
  const place = new Map(
    orderedCategories(db).map((category, index) => [category.id, index]),
  );
  return [...products].sort(
    (a, b) =>
      (place.get(a.categoryId) ?? 0) - (place.get(b.categoryId) ?? 0) ||
      a.sortOrder - b.sortOrder ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

interface Card {
  product: ProductRecord;
  variant: VariantRecord;
}

interface Picked {
  item: Extract<SectionItem, { productId: string }>;
  card?: Card;
  issue: EntryIssue | null;
}

/**
 * The entries of a manual products section in the admin's order, each as
 * the card the shop shows or with the reason it shows none. One pack size
 * is shown once, and no more cards than the section allows.
 */
function pick(db: Db, section: HomepageSectionRecord): Picked[] {
  const hidden = hiddenCategories(db);
  const shown = new Set<string>();
  return section.items.flatMap((item): Picked[] => {
    if (!("productId" in item)) return [];
    const product = db.products.find((entry) => entry.id === item.productId);
    if (!product) return [{ item, issue: "deleted" }];
    if (product.status !== "active") return [{ item, issue: "inactive" }];
    if (hidden.has(product.categoryId)) {
      return [{ item, issue: "category_hidden" }];
    }
    if (enabledVariants(product).length === 0) {
      return [{ item, issue: "not_offered" }];
    }
    const variant = item.variantId
      ? enabledVariants(product).find((size) => size.id === item.variantId)
      : defaultVariantOf(product);
    if (!variant) {
      const kept = product.variants.some((size) => size.id === item.variantId);
      return [
        { item, issue: kept ? "pack_size_disabled" : "pack_size_deleted" },
      ];
    }
    if (shown.has(variant.id)) return [{ item, issue: "duplicate" }];
    const blocked = orderingOf(product, variant).reason;
    if (blocked && section.hideSoldOut) return [{ item, issue: blocked }];
    if (shown.size >= section.maxItems) return [{ item, issue: "over_limit" }];
    shown.add(variant.id);
    return [{ item, card: { product, variant }, issue: blocked }];
  });
}

/** The brands the shop offers a product of, with one product to stand for each. */
function brandTiles(
  db: Db,
): Map<string, { productCount: number; first: ProductRecord }> {
  const hidden = hiddenCategories(db);
  const tiles = new Map<
    string,
    { productCount: number; first: ProductRecord }
  >();
  const pictured = (product: ProductRecord) =>
    enabledVariants(product).some((variant) => variant.images.length > 0);
  const products = inShopOrder(
    db,
    db.products.filter((product) => offered(product, hidden) && product.brand),
  ).sort((a, b) => Number(pictured(b)) - Number(pictured(a)));
  for (const product of products) {
    const brand = product.brand as string;
    const tile = tiles.get(brand);
    if (tile) tile.productCount += 1;
    else tiles.set(brand, { productCount: 1, first: product });
  }
  return tiles;
}

/** The entries the admin picked, with what they name and what the shop makes of them. */
function entriesOf(db: Db, section: HomepageSectionRecord): SectionEntry[] {
  if (section.type === "products") {
    return pick(db, section).map(({ item, card, issue }) => {
      const product = db.products.find((entry) => entry.id === item.productId);
      return {
        productId: item.productId,
        variantId: item.variantId,
        product: product ? productSummary(db, product) : null,
        shown: Boolean(card),
        issue,
      };
    });
  }
  if (section.type === "categories") {
    const hidden = hiddenCategories(db);
    let shown = 0;
    return section.items.flatMap((item): SectionEntry[] => {
      if (!("categoryId" in item)) return [];
      const category = db.categories.find(
        (entry) => entry.id === item.categoryId,
      );
      const issue: EntryIssue | null = !category
        ? "deleted"
        : hidden.has(category.id)
          ? "category_hidden"
          : shown >= section.maxItems
            ? "over_limit"
            : null;
      if (!issue) shown += 1;
      return [
        {
          categoryId: item.categoryId,
          category: category ? categoryView(db, category) : null,
          shown: !issue,
          issue,
        },
      ];
    });
  }
  const tiles = brandTiles(db);
  let shown = 0;
  return section.items.flatMap((item): SectionEntry[] => {
    if (!("brand" in item)) return [];
    const tile = tiles.get(item.brand);
    const issue: EntryIssue | null = !tile
      ? "no_products"
      : shown >= section.maxItems
        ? "over_limit"
        : null;
    if (!issue) shown += 1;
    return [
      {
        brand: item.brand,
        productCount: tile?.productCount ?? 0,
        shown: !issue,
        issue,
      },
    ];
  });
}

function detailOf(
  db: Db,
  record: HomepageSectionRecord,
  now: number,
): HomepageSectionDetail {
  return { ...sectionView(record, now), entries: entriesOf(db, record) };
}

// --- The preview: the sections as the shop is answered ----------------------------

const localize = (
  text: { en?: string | null; de?: string | null } | null | undefined,
  locale: Locale,
): string | null => text?.[locale] || text?.en || null;

function storeImage(
  image: AdminImage,
  locale: Locale,
  fallback: string,
): StoreImage {
  return {
    id: image.id,
    alt: localize(image.alt, locale) ?? fallback,
    url: image.url,
    sizes: image.sizes,
  };
}

function packLabelIn(variant: VariantRecord, locale: Locale): string {
  if (locale === "en") return variant.packSize.label;
  const amount = new Intl.NumberFormat("de", {
    maximumFractionDigits: 3,
  }).format(variant.packSize.value);
  return `${amount} ${variant.packSize.unit === "pcs" ? "Stück" : variant.packSize.unit}`;
}

/** A product as the lists of the shop show it: as one pack size. */
function storeProduct(
  { product, variant }: Card,
  locale: Locale,
): StoreProductCard {
  const name = localize(product.name, locale) ?? product.name.en;
  const label = packLabelIn(variant, locale);
  const displayName = `${name} (${label})`;
  const pricing = priceView(variant, product.vatRate);
  const main = variantImages(variant).find((image) => image.isPrimary) ?? null;
  return {
    id: product.id,
    variantId: variant.id,
    sku: variant.sku,
    name,
    displayName,
    brand: product.brand,
    packSize: {
      value: variant.packSize.value,
      unit: variant.packSize.unit,
      label,
    },
    pricing: {
      currency: "EUR",
      price: pricing.price,
      regularPrice: pricing.regularPrice,
      onSale: pricing.onSale,
      discountPercent: pricing.discountPercent,
      discountAmount: pricing.discountAmount,
      lowestPriorPrice: pricing.lowestPriorPrice,
      vatIncluded: true,
      vatRate: pricing.vatRate,
      basePrice: pricing.basePrice,
    },
    ordering: orderingOf(product, variant),
    storageType: product.storageType,
    image: main ? storeImage(main, locale, displayName) : null,
    variantCount: enabledVariants(product).length,
  };
}

/** The products the shop offers in a category and below, by category. */
function offeredCounts(db: Db): Map<string, number> {
  const hidden = hiddenCategories(db);
  const counts = new Map<string, number>();
  for (const category of db.categories) {
    const inside = new Set(descendantIds(db, category.id));
    counts.set(
      category.id,
      db.products.filter(
        (product) => inside.has(product.categoryId) && offered(product, hidden),
      ).length,
    );
  }
  return counts;
}

function storeCategory(
  category: CategoryRecord,
  locale: Locale,
  counts: Map<string, number>,
): StoreCategoryCard {
  const name = localize(category.name, locale) ?? category.name.en;
  return {
    id: category.id,
    slug: localize(category.slug, locale) ?? category.slug.en,
    name,
    tagline: localize(category.tagline, locale),
    image: category.image ? storeImage(category.image, locale, name) : null,
    productCount: counts.get(category.id) ?? 0,
  };
}

const asDefault = (product: ProductRecord): Card => ({
  product,
  variant: defaultVariantOf(product),
});

/** The cards of a products section that follows the catalogue by itself. */
function automaticCards(
  db: Db,
  section: HomepageSectionRecord,
  now: number,
): Card[] {
  const hidden = hiddenCategories(db);
  const all = db.products.filter((product) => offered(product, hidden));
  let cards: Card[];
  switch (section.source) {
    case "bestsellers": {
      // An order counts from the moment it was paid, and not when cancelled.
      const since = now - section.salesPeriodDays * DAY;
      const units = new Map<string, number>();
      for (const order of db.orders) {
        const paidAt = order.payment.paidAt;
        if (!paidAt || Date.parse(paidAt) < since) continue;
        if (order.status === "cancelled") continue;
        for (const item of order.items) {
          units.set(
            item.productId,
            (units.get(item.productId) ?? 0) + item.quantity,
          );
        }
      }
      cards = all
        .filter((product) => units.has(product.id))
        .sort(
          (a, b) =>
            (units.get(b.id) ?? 0) - (units.get(a.id) ?? 0) ||
            a.id.localeCompare(b.id),
        )
        .map(asDefault);
      break;
    }
    case "deals":
      // Each product as its most reduced pack size, the largest reduction first.
      cards = all
        .flatMap((product): Card[] => {
          const reduced = enabledVariants(product)
            .map((variant) => ({
              variant,
              percent: priceView(variant, product.vatRate).discountPercent ?? 0,
            }))
            .filter((entry) => entry.percent > 0)
            .sort((a, b) => b.percent - a.percent)[0];
          return reduced ? [{ product, variant: reduced.variant }] : [];
        })
        .sort(
          (a, b) =>
            (priceView(b.variant, b.product.vatRate).discountPercent ?? 0) -
            (priceView(a.variant, a.product.vatRate).discountPercent ?? 0),
        );
      break;
    case "new_arrivals":
      cards = [...all]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(asDefault);
      break;
    case "featured":
      cards = inShopOrder(
        db,
        all.filter((product) => product.isFeatured),
      ).map(asDefault);
      break;
    case "category": {
      const category = db.categories.find(
        (entry) => entry.id === section.categoryId,
      );
      if (!category || hidden.has(category.id)) return [];
      const inside = new Set(descendantIds(db, category.id));
      const products = inShopOrder(
        db,
        all.filter((product) => inside.has(product.categoryId)),
      );
      // As the page of the category lists it.
      if (category.listingView === "product") {
        cards = products.map(asDefault);
      } else if (category.listingView === "variants_by_product") {
        cards = products.flatMap((product) =>
          enabledVariants(product).map((variant) => ({ product, variant })),
        );
      } else {
        // In rounds: the smallest size of every product first.
        const rounds = Math.max(
          0,
          ...products.map((product) => enabledVariants(product).length),
        );
        cards = Array.from({ length: rounds }, (_, round) =>
          products.flatMap((product): Card[] => {
            const variant = enabledVariants(product)[round];
            return variant ? [{ product, variant }] : [];
          }),
        ).flat();
      }
      break;
    }
    default:
      return [];
  }
  if (section.hideSoldOut) {
    cards = cards.filter(
      ({ product, variant }) => orderingOf(product, variant).canOrder,
    );
  }
  return cards.slice(0, section.maxItems);
}

function seeAllTargetOf(
  type: SectionType,
  source: SectionSource,
): SeeAllTarget {
  if (type === "categories") return "categories";
  if (type === "brands") return "products";
  if (source === "deals") return "deals";
  if (source === "new_arrivals") return "new_arrivals";
  if (source === "category") return "category";
  return "products";
}

function previewOf(
  db: Db,
  section: HomepageSectionRecord,
  locale: Locale,
  now: number,
): PreviewSection {
  const hidden = hiddenCategories(db);
  const category =
    section.source === "category"
      ? db.categories.find((entry) => entry.id === section.categoryId)
      : undefined;
  const base = {
    id: section.id,
    source: section.source,
    title: localize(section.title, locale) ?? section.title.en,
    displayLayout: section.displayLayout,
    seeAll: section.showSeeAll
      ? {
          linkUrl: section.seeAllUrl,
          isExternal: section.seeAllUrl?.startsWith("https://") ?? false,
          target: seeAllTargetOf(section.type, section.source),
        }
      : null,
    category:
      category && !hidden.has(category.id)
        ? {
            id: category.id,
            slug: localize(category.slug, locale) ?? category.slug.en,
            name: localize(category.name, locale) ?? category.name.en,
          }
        : null,
    status: statusOf(section, now),
  };

  if (section.type === "products") {
    const cards =
      section.source === "manual"
        ? pick(db, section).flatMap(({ card }) => (card ? [card] : []))
        : automaticCards(db, section, now);
    return {
      ...base,
      type: "products",
      items: cards.map((card) => storeProduct(card, locale)),
    };
  }

  if (section.type === "categories") {
    const counts = offeredCounts(db);
    const visible = (entry: CategoryRecord) => !hidden.has(entry.id);
    const categories =
      section.source === "manual"
        ? section.items.flatMap((item) => {
            const found =
              "categoryId" in item
                ? db.categories.find((entry) => entry.id === item.categoryId)
                : undefined;
            return found && visible(found) ? [found] : [];
          })
        : // By themselves only the categories that hold a product.
          orderedCategories(db).filter(
            (entry) =>
              visible(entry) &&
              (counts.get(entry.id) ?? 0) > 0 &&
              (section.source === "all" || entry.parentId === null),
          );
    return {
      ...base,
      type: "categories",
      items: categories
        .slice(0, section.maxItems)
        .map((entry) => storeCategory(entry, locale, counts)),
    };
  }

  const tiles = brandTiles(db);
  const items = section.items
    .flatMap((item): StoreBrandTile[] => {
      const tile = "brand" in item ? tiles.get(item.brand) : undefined;
      if (!tile || !("brand" in item)) return [];
      const picture = enabledVariants(tile.first)
        .flatMap((variant) => variantImages(variant))
        .find((image) => image.isPrimary);
      return [
        {
          name: item.brand,
          productCount: tile.productCount,
          image: picture ? storeImage(picture, locale, item.brand) : null,
        },
      ];
    })
    .slice(0, section.maxItems);
  return { ...base, type: "brands", items };
}

// --- Requests ---------------------------------------------------------------------

// A path of the shop with one leading slash, or an https address; no spaces.
const LINK = /^(\/(?!\/)\S*|https:\/\/\S+)$/;
const zInstant = z.iso.datetime({ offset: true });

const zItem = z.strictObject({
  productId: zId.optional(),
  variantId: zId.nullish(),
  categoryId: zId.optional(),
  brand: z.string().max(120).optional(),
});

const zTitle = z.strictObject({
  en: z.string().min(1).max(160),
  de: z.string().max(160).optional(),
});

const fields = {
  source: z.enum(ALL_SOURCES).optional(),
  categoryId: zId.nullable().optional(),
  salesPeriodDays: z.number().int().min(1).max(365).optional(),
  maxItems: z.number().int().min(1).max(MAX_SECTION_ITEMS).optional(),
  displayLayout: z.enum(DISPLAY_LAYOUTS).optional(),
  bestsellerTag: z.boolean().optional(),
  hideSoldOut: z.boolean().optional(),
  showSeeAll: z.boolean().optional(),
  seeAllUrl: z
    .string()
    .max(2000)
    .regex(
      LINK,
      "seeAllUrl must be a path of the shop starting with / or an https:// address",
    )
    .nullable()
    .optional(),
  isActive: z.boolean().optional(),
  startsAt: zInstant.nullable().optional(),
  endsAt: zInstant.nullable().optional(),
};

const zCreate = z.strictObject({
  title: zTitle,
  type: z.enum(TYPES),
  items: z.array(zItem).max(MAX_SECTION_ITEMS).optional(),
  ...fields,
});
// `type` is not a field of a change: sending it is refused.
const zPatch = z.strictObject({ title: zTitle.optional(), ...fields });
const zItems = z.strictObject({
  items: z.array(zItem).max(MAX_SECTION_ITEMS),
});
const zOrder = z.strictObject({
  orderedIds: z.array(zId).min(1).max(MAX_SECTIONS),
});
const zStatus = z.strictObject({ enabled: z.boolean() });

/** Stored as the API stores an instant: in UTC. */
const utc = (value: string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

const titleOf = (title: z.output<typeof zTitle>) => ({
  en: title.en,
  ...(title.de ? { de: title.de } : {}),
});

// --- Routes -----------------------------------------------------------------------

export function registerHomepage(router: Router): void {
  const base = "/v1/admin/homepage";
  const sections = `${base}/sections`;
  const read = { permission: "catalog.read" };
  const manage = { permission: "catalog.manage" };

  router.get(base, read, (ctx) =>
    json({
      enabled: ctx.db.homepageSettings.enabled,
      sections: orderedSections(ctx.db).map((entry) =>
        sectionView(entry, ctx.now),
      ),
    }),
  );

  router.put(`${base}/status`, manage, async (ctx) => {
    const { enabled } = await ctx.body(zStatus);
    ctx.db.homepageSettings = { enabled };
    return json({ enabled });
  });

  router.get(`${base}/preview`, read, (ctx) => {
    const locale = ctx.query.get("locale") === "de" ? "de" : "en";
    const onlyLive = ctx.query.get("scope") === "live";
    const wanted = orderedSections(ctx.db).filter(
      (entry) => !onlyLive || statusOf(entry, ctx.now) === "live",
    );
    return json({
      enabled: ctx.db.homepageSettings.enabled,
      sections: wanted.map((entry) =>
        previewOf(ctx.db, entry, locale, ctx.now),
      ),
    });
  });

  router.get(`${base}/brands`, read, (ctx) =>
    json({ items: brandChoices(ctx.db) }),
  );

  router.post(sections, manage, async (ctx) => {
    const input = await ctx.body(zCreate);
    if (ctx.db.homepageSections.length >= MAX_SECTIONS) {
      throw fail(
        400,
        "HOMEPAGE_SECTION_LIMIT_REACHED",
        `At most ${MAX_SECTIONS} sections can be kept. Delete one first.`,
        { maximum: MAX_SECTIONS },
      );
    }
    const source = input.source ?? "manual";
    assertSource(ctx.db, input.type, source, input.categoryId ?? null);
    assertBestsellerTag(input.type, input.bestsellerTag);
    const startsAt = utc(input.startsAt);
    const endsAt = utc(input.endsAt);
    assertPeriod(startsAt, endsAt);
    const items = itemsOf(ctx.db, input.type, input.items ?? []);
    const last = Math.max(
      -1,
      ...ctx.db.homepageSections.map((entry) => entry.sortOrder),
    );
    const record: HomepageSectionRecord = {
      id: newId(ctx.now),
      title: titleOf(input.title),
      type: input.type,
      source,
      items,
      categoryId: input.categoryId ?? null,
      salesPeriodDays: input.salesPeriodDays ?? DEFAULT_SALES_PERIOD_DAYS,
      maxItems: input.maxItems ?? DEFAULT_MAX_ITEMS,
      displayLayout: input.displayLayout ?? DEFAULT_DISPLAY_LAYOUT,
      bestsellerTag: input.bestsellerTag ?? false,
      hideSoldOut: input.hideSoldOut ?? false,
      showSeeAll: input.showSeeAll ?? false,
      seeAllUrl: input.seeAllUrl ?? null,
      isActive: input.isActive ?? false,
      sortOrder: last + 1,
      startsAt,
      endsAt,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    ctx.db.homepageSections.push(record);
    return json({ section: detailOf(ctx.db, record, ctx.now) }, 201);
  });

  // Before `:id`: "order" is not an id.
  router.put(`${sections}/order`, manage, async (ctx) => {
    const { orderedIds } = await ctx.body(zOrder);
    const expected = orderedSections(ctx.db).map((entry) => entry.id);
    const complete =
      expected.length === orderedIds.length &&
      new Set(orderedIds).size === orderedIds.length &&
      orderedIds.every((id) => expected.includes(id));
    if (!complete) {
      throw fail(
        400,
        "HOMEPAGE_ORDER_INVALID",
        "The list must contain every section exactly once.",
        { expected },
      );
    }
    orderedIds.forEach((id, index) => {
      sectionById(ctx.db, id).sortOrder = index;
    });
    return noContent();
  });

  router.get(`${sections}/:id`, read, (ctx) =>
    json({
      section: detailOf(
        ctx.db,
        sectionById(ctx.db, ctx.params.id ?? ""),
        ctx.now,
      ),
    }),
  );

  router.patch(`${sections}/:id`, manage, async (ctx) => {
    const input = await ctx.body(zPatch);
    const record = sectionById(ctx.db, ctx.params.id ?? "");
    const source = input.source ?? record.source;
    const categoryId =
      input.categoryId === undefined ? record.categoryId : input.categoryId;
    if (input.source !== undefined || input.categoryId !== undefined) {
      assertSource(ctx.db, record.type, source, categoryId);
    }
    const startsAt =
      input.startsAt === undefined ? record.startsAt : utc(input.startsAt);
    const endsAt =
      input.endsAt === undefined ? record.endsAt : utc(input.endsAt);
    assertPeriod(startsAt, endsAt);
    assertBestsellerTag(record.type, input.bestsellerTag);

    record.source = source;
    record.categoryId = categoryId;
    if (input.title !== undefined) record.title = titleOf(input.title);
    if (input.salesPeriodDays !== undefined) {
      record.salesPeriodDays = input.salesPeriodDays;
    }
    if (input.maxItems !== undefined) record.maxItems = input.maxItems;
    if (input.displayLayout !== undefined) {
      record.displayLayout = input.displayLayout;
    }
    if (input.bestsellerTag !== undefined) {
      record.bestsellerTag = input.bestsellerTag;
    }
    if (input.hideSoldOut !== undefined) record.hideSoldOut = input.hideSoldOut;
    if (input.showSeeAll !== undefined) record.showSeeAll = input.showSeeAll;
    if (input.seeAllUrl !== undefined) record.seeAllUrl = input.seeAllUrl;
    if (input.isActive !== undefined) record.isActive = input.isActive;
    record.startsAt = startsAt;
    record.endsAt = endsAt;
    record.updatedAt = iso(ctx.now);
    return json({ section: detailOf(ctx.db, record, ctx.now) });
  });

  router.put(`${sections}/:id/items`, manage, async (ctx) => {
    const input = await ctx.body(zItems);
    const record = sectionById(ctx.db, ctx.params.id ?? "");
    record.items = itemsOf(ctx.db, record.type, input.items);
    record.updatedAt = iso(ctx.now);
    return json({ section: detailOf(ctx.db, record, ctx.now) });
  });

  router.delete(`${sections}/:id`, manage, (ctx) => {
    const record = sectionById(ctx.db, ctx.params.id ?? "");
    ctx.db.homepageSections = ctx.db.homepageSections.filter(
      (entry) => entry !== record,
    );
    return noContent();
  });
}

// --- Demo data --------------------------------------------------------------------

/**
 * A page in the making: the switch is off, and the sections show every
 * source and status and both layouts, with a manual section whose entries
 * have something the matter with them. Reads the catalogue of the demo by what the
 * products are, not by their names, and draws no random number.
 */
export function seedHomepage(db: Db, now: number): void {
  const hidden = hiddenCategories(db);
  const sale = db.products.filter((product) => offered(product, hidden));
  const fine = sale.filter(
    (product) =>
      product.isAvailable &&
      orderingOf(product, defaultVariantOf(product)).canOrder,
  );
  const mains = orderedCategories(db).filter(
    (category) => category.parentId === null,
  );
  const section = (
    at: number,
    title: [string, string | null],
    type: SectionType,
    source: SectionSource,
    rest: Partial<HomepageSectionRecord> = {},
  ): void => {
    db.homepageSections.push({
      id: newId(at),
      title: { en: title[0], ...(title[1] ? { de: title[1] } : {}) },
      type,
      source,
      items: [],
      categoryId: null,
      salesPeriodDays: DEFAULT_SALES_PERIOD_DAYS,
      maxItems: DEFAULT_MAX_ITEMS,
      displayLayout: DEFAULT_DISPLAY_LAYOUT,
      bestsellerTag: false,
      hideSoldOut: false,
      showSeeAll: false,
      seeAllUrl: null,
      isActive: true,
      sortOrder: db.homepageSections.length,
      startsAt: null,
      endsAt: null,
      createdAt: iso(at),
      updatedAt: iso(at),
      ...rest,
    });
  };

  // The main categories by hand; one of them is hidden in the shop.
  section(
    now - 6 * DAY,
    ["Top Categories", "Top-Kategorien"],
    "categories",
    "manual",
    {
      items: [
        ...mains.filter((category) => category.isVisible).slice(0, 4),
        ...mains.filter((category) => !category.isVisible).slice(0, 1),
      ].map((category) => ({ categoryId: category.id })),
      maxItems: 6,
      // Every category at once, as the example of the backend's document.
      displayLayout: "full_grid",
      showSeeAll: true,
    },
  );
  section(
    now - 6 * DAY + 1000,
    ["Bestsellers", "Bestseller"],
    "products",
    "bestsellers",
    {
      showSeeAll: true,
    },
  );
  section(now - 5 * DAY, ["Deals & Offers", "Angebote"], "products", "deals", {
    showSeeAll: true,
    hideSoldOut: true,
    displayLayout: "full_grid",
  });

  // Picked by hand, with every kind of trouble an entry can have.
  const draft = db.products.find((product) => product.status === "draft");
  const unavailable = sale.find((product) => !product.isAvailable);
  const disabled = sale
    .flatMap((product) =>
      product.variants.map((variant) => ({ product, variant })),
    )
    .find(({ variant }) => !variant.isEnabled);
  const soldOut = sale
    .flatMap((product) =>
      enabledVariants(product).map((variant) => ({ product, variant })),
    )
    .find(
      ({ product, variant }) =>
        product.isAvailable && variant.stock.quantity === 0,
    );
  const trending: SectionItem[] = [
    ...fine.slice(0, 2).map((product) => ({
      productId: product.id,
      variantId: null,
    })),
    ...(soldOut
      ? [{ productId: soldOut.product.id, variantId: soldOut.variant.id }]
      : []),
    ...(draft ? [{ productId: draft.id, variantId: null }] : []),
    ...(unavailable ? [{ productId: unavailable.id, variantId: null }] : []),
    ...(disabled
      ? [{ productId: disabled.product.id, variantId: disabled.variant.id }]
      : []),
    ...fine.slice(2, 5).map((product) => ({
      productId: product.id,
      variantId: null,
    })),
  ];
  section(
    now - 4 * DAY,
    ["Trending now", "Jetzt im Trend"],
    "products",
    "manual",
    { items: trending, maxItems: 5, showSeeAll: true, seeAllUrl: "/products" },
  );

  const brands = brandChoices(db).map((brand) => brand.name);
  const tiles = brandTiles(db);
  section(
    now - 3 * DAY,
    ["Featured Brands", "Unsere Marken"],
    "brands",
    "manual",
    {
      items: [
        ...brands.filter((brand) => tiles.has(brand)).slice(0, 5),
        // A brand whose only products the shop does not offer.
        ...brands.filter((brand) => !tiles.has(brand)).slice(0, 1),
      ].map((brand) => ({ brand })),
      isActive: false,
    },
  );

  const spices = mains.find((category) => category.name.en === "Spices");
  if (spices) {
    section(
      now - 2 * DAY,
      ["Winter spices", "Wintergewürze"],
      "products",
      "category",
      {
        categoryId: spices.id,
        maxItems: 6,
        startsAt: iso(now + 5 * DAY),
        endsAt: iso(now + 40 * DAY),
        showSeeAll: true,
      },
    );
  }
  section(now - 30 * DAY, ["Diwali picks", null], "products", "manual", {
    items: fine.slice(5, 8).map((product) => ({
      productId: product.id,
      variantId: null,
    })),
    endsAt: iso(now - 9 * DAY),
  });
}
