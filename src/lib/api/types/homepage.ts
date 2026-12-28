// Section 42: the homepage of the shop as sections of products, categories
// or brands. docs/reference/backend/homepage.md has the full description.

import type {
  Category,
  ImageSizes,
  PackUnit,
  ProductSummary,
  StorageType,
} from "./catalog";
import type { Cents, Id, IsoDateTime, Locale, VatRate } from "./common";

/** The limits of the API (42; `homepage.md`, sections 1.2 and 3). */
export const HOMEPAGE_RULES = {
  /** At most this many sections can be kept. */
  maxSections: 100,
  /** At most this many entries can be picked for one section. */
  maxEntries: 100,
  titleMaxLength: 160,
  linkMaxLength: 2000,
  /** `maxItems`: the most entries the shop shows of a section. */
  shown: { min: 1, max: 100, default: 8 },
  /** `salesPeriodDays`: the days of sales the bestsellers count. */
  salesPeriod: { min: 1, max: 365, default: 30 },
} as const;

/** What a section shows. Fixed when the section is created. */
export const SECTION_TYPES = ["products", "categories", "brands"] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

/**
 * Where the content comes from: `manual` is what the admin picked, in the
 * admin's order; every other source follows the catalogue by itself.
 */
export type SectionSource =
  | "manual"
  | "bestsellers"
  | "deals"
  | "new_arrivals"
  | "featured"
  | "category"
  | "main"
  | "all";

/** The sources a type takes (`homepage.md`, 1.3); another one is refused. */
export const SECTION_SOURCES: Record<SectionType, readonly SectionSource[]> = {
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

/**
 * How the shop lays the entries of a section out (`homepage.md`, 1.4; since
 * 2026-12-20). `horizontal_scroll`: one row that moves sideways, with
 * arrows. `full_grid`: every entry at once, in rows, without arrows. Every
 * type and source takes both; the entries are the same in either.
 */
export const DISPLAY_LAYOUTS = ["horizontal_scroll", "full_grid"] as const;
export type DisplayLayout = (typeof DISPLAY_LAYOUTS)[number];

/**
 * Computed by the API: whether the shop would show the section right now.
 * `scheduled` starts in the future, `expired` ended, `inactive` is switched
 * off. A live section reaches the shop once the homepage is switched on.
 */
export type SectionStatus = "live" | "inactive" | "scheduled" | "expired";

/** A product, as the pack size that stands for it (`null`) or as exactly one. */
export interface ProductItem {
  productId: Id;
  variantId: Id | null;
}
export interface CategoryItem {
  categoryId: Id;
}
/** The brand by the name the products carry. */
export interface BrandItem {
  brand: string;
}
/** One entry the admin picked. It names one thing and copies nothing. */
export type SectionItem = ProductItem | CategoryItem | BrandItem;

export interface HomepageSection {
  id: Id;
  /** The heading. German falls back to English. */
  title: { en: string; de?: string | null };
  type: SectionType;
  source: SectionSource;
  /** Read while `source` is `manual`; kept while it is not. */
  items: SectionItem[];
  itemCount: number;
  /** The category of the source `category`. */
  categoryId: Id | null;
  /** 1 to 365, for the source `bestsellers`. */
  salesPeriodDays: number;
  /** The most entries the shop shows, 1 to 100. */
  maxItems: number;
  /** A section created before the field existed answers `horizontal_scroll`. */
  displayLayout: DisplayLayout;
  /**
   * `true`: the shop marks the products of the section as bestsellers.
   * The switch as it is stored: `false` for a section from before the field
   * existed and for categories and brands. The shop marks a section with
   * the source `bestsellers` whatever the switch says.
   */
  bestsellerTag: boolean;
  /** `true`: products that cannot be ordered at the moment are left out. */
  hideSoldOut: boolean;
  showSeeAll: boolean;
  /** A path of the shop (`/categories/rice`) or an `https://` address; `null`: the list behind the section. */
  seeAllUrl: string | null;
  isActive: boolean;
  status: SectionStatus;
  /** The place on the page, 0 first. */
  sortOrder: number;
  startsAt: IsoDateTime | null;
  endsAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/**
 * What is the matter with an entry (`homepage.md`, 3.3). `sold_out` and
 * `product_unavailable` are shown as not for sale unless the section hides
 * what is sold out; none of the others is shown.
 */
export const ENTRY_ISSUES = [
  "sold_out",
  "product_unavailable",
  "deleted",
  "inactive",
  "category_hidden",
  "not_offered",
  "pack_size_deleted",
  "pack_size_disabled",
  "duplicate",
  "no_products",
  "over_limit",
] as const;
export type EntryIssue = (typeof ENTRY_ISSUES)[number];

interface EntryState {
  /** Whether the shop shows the entry at the moment. */
  shown: boolean;
  issue: EntryIssue | null;
}

export interface ProductEntry extends EntryState, ProductItem {
  /** As the product list answers it; `null` when the product was deleted. */
  product: ProductSummary | null;
}
export interface CategoryEntry extends EntryState, CategoryItem {
  /** As the category list answers it; `null` when the category was deleted. */
  category: Category | null;
}
export interface BrandEntry extends EntryState, BrandItem {
  /** The products of the brand the shop offers. */
  productCount: number;
}
/** An entry of `items` with what it names and what the shop makes of it. */
export type SectionEntry = ProductEntry | CategoryEntry | BrandEntry;

/** Every answer with one section carries its `entries`, in the order of `items`. */
export interface HomepageSectionDetail extends HomepageSection {
  entries: SectionEntry[];
}

/** `GET /homepage`: the switch of the page and every section in display order. */
export interface HomepageOverview {
  /** `false`: the shop shows its built-in homepage, whatever the sections say. */
  enabled: boolean;
  sections: HomepageSection[];
}

/** A brand a product names, with the number of products of any status. */
export interface HomepageBrand {
  name: string;
  productCount: number;
}

/** What a section can be given when it is created and changed later. */
interface SectionFields {
  source?: SectionSource;
  /** Required with the source `category`; `null` removes it. */
  categoryId?: Id | null;
  salesPeriodDays?: number;
  maxItems?: number;
  /** `horizontal_scroll` when left out of a creation. */
  displayLayout?: DisplayLayout;
  /** Only a `products` section may send `true`; `false` when left out of a creation. */
  bestsellerTag?: boolean;
  hideSoldOut?: boolean;
  showSeeAll?: boolean;
  /** `null` removes it. */
  seeAllUrl?: string | null;
  isActive?: boolean;
  /** ISO 8601 instants; `null` removes one; the end must come after the start. */
  startsAt?: IsoDateTime | null;
  endsAt?: IsoDateTime | null;
}

/** `POST /homepage/sections`. The section starts last and, unless told otherwise, switched off. */
export interface SectionInput extends SectionFields {
  title: { en: string; de?: string };
  type: SectionType;
  items?: SectionItem[];
}

/** `PATCH /homepage/sections/{id}`: any of these; never `type` or `items`. */
export interface SectionPatch extends SectionFields {
  title?: { en: string; de?: string };
}

// --- The preview: the sections as the shop is answered ----------------------------

export const PREVIEW_SCOPES = ["all", "live"] as const;
/** `all`: every section, also what is off, scheduled, over or empty. `live`: what customers get. */
export type PreviewScope = (typeof PREVIEW_SCOPES)[number];

export interface HomepagePreviewQuery {
  locale?: Locale;
  scope?: PreviewScope;
}

/** A picture as the shop is told about it: one language, three widths. */
export interface StoreImage {
  id: Id;
  alt: string | null;
  url: string;
  sizes: ImageSizes;
}

/** Whether a customer can order a pack size right now, and why not. */
export interface StoreOrdering {
  canOrder: boolean;
  reason: "product_unavailable" | "sold_out" | null;
  minQuantity: number;
  maxQuantity: number;
  remaining: number;
}

/** The prices of a pack size as the shop shows them. Every figure is the API's. */
export interface StorePricing {
  currency: "EUR";
  /** What the customer pays. */
  price: Cents;
  regularPrice: Cents;
  onSale: boolean;
  discountPercent: number | null;
  discountAmount: Cents | null;
  lowestPriorPrice: Cents | null;
  vatIncluded: boolean;
  vatRate: VatRate;
  basePrice: { amount: Cents; per: "kg" | "l" | "pcs" } | null;
}

/**
 * A product of the preview: one card of the shop's product lists, as one
 * pack size (`variantId`), in the language of the answer. Only what the
 * panel reads is named here; the answer holds more.
 */
export interface StoreProductCard {
  id: Id;
  variantId: Id;
  sku: string;
  name: string;
  /** The name with the pack size: "Basmati Rice (1 kg)". */
  displayName: string;
  brand: string | null;
  packSize: { value: number; unit: PackUnit; label: string };
  pricing: StorePricing;
  ordering: StoreOrdering | null;
  storageType: StorageType | null;
  /** The main picture of the pack size; `null`: the shop shows its placeholder. */
  image: StoreImage | null;
  variantCount: number;
}

/** A category of the preview, as the shop's category list answers it. */
export interface StoreCategoryCard {
  id: Id;
  slug: string;
  name: string;
  tagline: string | null;
  image: StoreImage | null;
  productCount: number;
}

/** A brand of the preview. Brands have no logo: the picture is one of a product, or `null`. */
export interface StoreBrandTile {
  name: string;
  productCount: number;
  image: StoreImage | null;
}

/** Where "See all" leads when the admin named no address (`homepage.md`, 4.2). */
export type SeeAllTarget =
  "products" | "deals" | "new_arrivals" | "category" | "categories";

export interface PreviewSeeAll {
  linkUrl: string | null;
  /** `true`: an `https://` address for a new tab. */
  isExternal: boolean;
  target: SeeAllTarget;
}

interface PreviewSectionBase {
  id: Id;
  source: SectionSource;
  /** In the language of the answer. */
  title: string;
  /** How the shop lays `items` out. Always present. */
  displayLayout: DisplayLayout;
  /** `null`: the section offers no "See all". */
  seeAll: PreviewSeeAll | null;
  /** The category of a `category` section; else `null`. */
  category: { id: Id; slug: string; name: string } | null;
  status: SectionStatus;
}

/** A section of the preview. `items` are in the order to show them, never more than the section allows. */
export type PreviewSection =
  | (PreviewSectionBase & { type: "products"; items: StoreProductCard[] })
  | (PreviewSectionBase & { type: "categories"; items: StoreCategoryCard[] })
  | (PreviewSectionBase & { type: "brands"; items: StoreBrandTile[] });

/** `GET /homepage/preview`: the homepage as the shop would show it, read now. */
export interface HomepagePreview {
  enabled: boolean;
  sections: PreviewSection[];
}
