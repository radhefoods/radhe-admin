// Sections 7 (categories) and 8 (products, stock and images).

import type {
  AdminRef,
  Cents,
  CursorQuery,
  Id,
  IsoDateTime,
  PageQuery,
  SortParam,
  Translated,
  TranslatedList,
  TranslatedOptional,
  VatRate,
} from "./common";
import type {
  PriceCalculation,
  PriceMode,
  PriceRule,
  PriceRuleField,
  PricingOverride,
  RuleSource,
} from "./supply";

// --- Images (8.1) -----------------------------------------------------------

export interface ImageSize {
  url: string;
  width: number;
  height: number;
}

export interface ImageSizes {
  small: ImageSize;
  medium: ImageSize;
  large: ImageSize;
}

/**
 * What the API did with the margins of a picture of a pack size (8,
 * "Images"): `normalised` (the margin was cut off and the product stands
 * in the middle of a white square), `unchanged` (no plain, nearly white
 * ground to cut off: stored as it came) or `kept` (the admin kept it as
 * uploaded).
 */
export type ImageFraming = "normalised" | "unchanged" | "kept";

/** WebP in three sizes under immutable URLs. The original is not kept. */
export interface AdminImage {
  id: Id;
  alt: TranslatedOptional;
  isPrimary: boolean;
  url: string;
  sizes: ImageSizes;
  bytes: number;
  uploadedAt: IsoDateTime;
  /**
   * Only on the pictures of a retail pack size; `null` on one stored before
   * 2026-12-20. Categories, banners, the blog and the wholesale catalogue
   * store a picture as uploaded and do not have the field.
   */
  framing?: ImageFraming | null;
}

/** The store-style image of a product summary: a plain `alt` string. */
export interface SummaryImage {
  id: Id;
  alt: string;
  isPrimary: boolean;
  url: string;
  sizes: ImageSizes;
}

export const IMAGE_RULES = {
  acceptedTypes: ["image/jpeg", "image/png", "image/webp"],
  acceptedFormats: ["jpeg", "png", "webp"],
  maxBytes: 10 * 1024 * 1024,
  minSidePx: 200,
  maxFilesPerRequest: 10,
} as const;

/**
 * How many pictures one record holds. A retail picture belongs to a pack
 * size (8, doc/VARIANT_IMAGES.md); a wholesale product holds its own (25).
 */
export const IMAGE_LIMITS = {
  variant: 8,
  wholesaleProduct: 12,
} as const;

// --- Categories (7) ---------------------------------------------------------

export interface CategorySeo {
  title: TranslatedOptional | null;
  description: TranslatedOptional | null;
}

/**
 * How the shop lists the products of a category on its page (7.1,
 * doc/PRODUCT_DISPLAY_ORDER.md): one card per product with a size chooser,
 * one card per pack size with the sizes of a product together, or one card
 * per pack size in rounds (the smallest size of every product first).
 */
export type ListingView =
  "product" | "variants_by_product" | "variants_by_size";
export const LISTING_VIEWS: readonly ListingView[] = [
  "product",
  "variants_by_product",
  "variants_by_size",
];
export const DEFAULT_LISTING_VIEW: ListingView = "variants_by_size";

/** The languages a long description is written in (7.1). */
export const RICH_DESCRIPTION_LOCALES = ["en", "de"] as const;
export type RichDescriptionLocale = (typeof RICH_DESCRIPTION_LOCALES)[number];

/**
 * The long description of a category (7.1, since 2026-12-24): the stored
 * HTML of each language, `null` for a language without one. Apart from
 * `description`, the short plain text.
 */
export type RichDescription = Record<RichDescriptionLocale, string | null>;

/**
 * `richDescription` of a request (7): a language that is left out stays as
 * it is; `null`, `""` or HTML without visible text removes it. Each text
 * is HTML of at most 50,000 characters.
 */
export type RichDescriptionInput = Partial<RichDescription>;

/** 7.1. A tree of at most three levels, returned as a flat list in order. */
export interface Category {
  id: Id;
  name: Translated;
  slug: Translated;
  tagline: TranslatedOptional | null;
  /** The short description: plain text. */
  description: TranslatedOptional | null;
  /**
   * Per language whether a long description is written. In every answer
   * with a category; the text itself is answered for one category only
   * (`CategoryDetail`).
   */
  hasRichDescription: Record<RichDescriptionLocale, boolean>;
  parentId: Id | null;
  ancestorIds: Id[];
  level: 1 | 2 | 3;
  sortOrder: number;
  isVisible: boolean;
  listingView: ListingView;
  image: AdminImage | null;
  /**
   * Goods that are not food (31): the checks of food before activation do
   * not apply. It counts for the categories below as well.
   */
  nonFood: boolean;
  /**
   * The values of the price rule this category sets differently (31), for
   * its products and the categories below; `null` when it sets none.
   */
  pricing: PricingOverride | null;
  /** Every product (all statuses; a product with several pack sizes counts once) in the category and below. */
  productCount: number;
  seo: CategorySeo | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/**
 * One category as `GET /categories/{id}` and the answers of create, change
 * and the three picture calls carry it: with the long description, which
 * the list and a category inside another answer leave out.
 */
export interface CategoryDetail extends Category {
  /** `null` as a whole when the category has none in any language. */
  richDescription: RichDescription | null;
}

export interface CategoryInput {
  name: Translated;
  slug?: TranslatedOptional;
  tagline?: TranslatedOptional;
  description?: TranslatedOptional;
  /**
   * The long description. Changes only the languages it names, also in a
   * `PATCH`; `null` removes it in both languages. Left out, it stays.
   */
  richDescription?: RichDescriptionInput | null;
  parentId?: Id | null;
  sortOrder?: number;
  isVisible?: boolean;
  listingView?: ListingView;
  seo?: { title?: TranslatedOptional; description?: TranslatedOptional };
  /** Default `false`. */
  nonFood?: boolean;
  /** Replaced as a whole; `null` removes it. The calculated prices below follow at once. */
  pricing?: PricingOverride | null;
}

export interface CategoryOrderInput {
  parentId: Id | null;
  orderedIds: Id[];
}

/**
 * `PUT /categories/{id}/products/order` (7): the products named come
 * first, in this order; every other product of the category follows in
 * the order it had.
 */
export interface CategoryProductOrderInput {
  orderedIds: Id[];
}

// --- Products (8) -----------------------------------------------------------

export type ProductStatus = "draft" | "active" | "archived";
export type PackUnit = "g" | "kg" | "ml" | "l" | "pcs";
export type StorageType = "ambient" | "chilled" | "frozen";
export type ProductSort =
  "newest" | "updated" | "name" | "sku" | "price_asc" | "price_desc";

export interface PackSize {
  value: number;
  unit: PackUnit;
  /** English, e.g. "5 kg". */
  label: string;
}

/**
 * The automatic discount that gives the price of a pack size at the
 * moment (39): the rule, its percentage, and since when a rule reduces the
 * pack size without a break.
 */
export interface AppliedAutomaticDiscount {
  ruleId: Id;
  percent: number;
  since: IsoDateTime;
}

/**
 * The prices of a pack size as the admin manages them. Since 2026-12-14
 * (39) `price` is what the customer pays, which an automatic discount may
 * have lowered, and `salePrice` is only the sale price typed on the pack
 * size: a form that saves it back saves what the admin entered.
 */
export interface PriceView {
  currency: "EUR";
  /** What the customer pays. */
  price: Cents;
  regularPrice: Cents;
  /** The sale price typed on the pack size, or `null`. Never the price of a rule. */
  salePrice: Cents | null;
  /** Of `price` against `regularPrice`, whoever reduced it. */
  onSale: boolean;
  discountPercent: number | null;
  discountAmount: Cents | null;
  /** The rule that gives the price, or `null` (39). */
  automaticDiscount: AppliedAutomaticDiscount | null;
  /**
   * The lowest price of the 30 days before an automatic discount began
   * (§ 11 PAngV); `null` when no automatic discount applies.
   */
  lowestPriorPrice: Cents | null;
  vatIncluded: boolean;
  vatRate: VatRate;
  vatPercent: number;
  vatAmount: Cents;
  basePrice: { amount: Cents; per: "kg" | "l" | "pcs" } | null;
}

/**
 * The stock of one pack size (8). `isLow` is true when a threshold is set
 * and the quantity is at or below it; a pack size without a threshold is
 * never low. Quantity 0 is sold out in the shop.
 */
export interface ProductStock {
  quantity: number;
  lowStockThreshold: number | null;
  isLow: boolean;
}

/**
 * The stock of a product over its pack sizes (8.1): the sum, the number of
 * pack sizes at or below their threshold, and whether there is at least one.
 */
export interface ProductStockOverview {
  quantity: number;
  lowVariants: number;
  isLow: boolean;
}

/**
 * A pack size of a product (8.1): its own article number, barcode, pack,
 * URL, prices, enabled switch, stock and pictures. `isDefault` marks the
 * one that stands for the product in lists; the API computes it.
 */
export interface ProductVariant {
  id: Id;
  sku: string;
  /**
   * The supplier's SKU of the pack size ("ID7547"), a second, internal
   * number beside the article number (51); `null`: none. Answered to the
   * admin only and never sent: the API refuses it in a request.
   */
  supplierSku?: string | null;
  gtin: string | null;
  packSize: PackSize;
  /** The URL of this pack size in each language: the base slug plus the pack. */
  slug: Translated;
  /** What customers see for it: "Basmati Rice (1 kg)". */
  displayName: Translated;
  pricing: PriceView;
  /** The buying price in cents, up to four decimals (31); `null`: not known. */
  cost: number | null;
  /**
   * The VAT rate the supplier charges on the buying price, in hundredths
   * of a percent (31); `null`: none on record, and the rate of the product
   * counts. An upload of the supplier's file sets it.
   */
  costVatRate: VatRate | null;
  /**
   * `auto`: the regular price follows the buying price and the price rule,
   * and is calculated again whenever one of them changes. `manual`: only
   * the admin changes it.
   */
  priceMode: PriceMode;
  /**
   * The values of the price rule this pack size sets itself, below its
   * product (31); `null`: it follows its product. Not to be mixed up with
   * `pricing`, which on a pack size is the price.
   */
  priceRule: PricingOverride | null;
  /** `false`: not listed, not orderable, its URL answers 404. */
  isEnabled: boolean;
  isDefault: boolean;
  stock: ProductStock;
  /**
   * Every pack travels as a parcel of its own and shares no box (34). What
   * a pack weighs for the delivery is its pack size: nothing is on record.
   */
  shipsSeparately: boolean;
  /**
   * The pictures of this pack size in the admin's order, at most 8;
   * `isPrimary` marks the main one. Without any, the shop shows its
   * placeholder, never the picture of another pack size. Two pack sizes
   * that show the same file have entries with different ids and the same
   * `url`.
   */
  images: AdminImage[];
  createdAt: IsoDateTime;
}

export interface ProductSummary {
  id: Id;
  name: Translated;
  /** The base of the URLs; each pack size adds its pack to it. */
  slug: Translated;
  brand: string | null;
  category: { id: Id; name: Translated };
  status: ProductStatus;
  isAvailable: boolean;
  isFeatured: boolean;
  /** The position among the products of its category, 0 first. */
  sortOrder: number;
  /** The same for every pack size. */
  vatRate: VatRate;
  /** The selling price of the default pack size. */
  priceFrom: Cents;
  defaultVariant: ProductVariant;
  /** Every pack size, smallest first, disabled ones included. */
  variants: ProductVariant[];
  variantCount: number;
  stock: ProductStockOverview;
  /** The pictures of all pack sizes together. */
  imageCount: number;
  /**
   * One picture for lists: the main picture of the default pack size, else
   * of the smallest pack size that has one, else `null`.
   */
  image: SummaryImage | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface ProductFood {
  ingredients: TranslatedOptional | null;
  allergens: TranslatedOptional | null;
  nutrition: TranslatedOptional | null;
  storageInstructions: TranslatedOptional | null;
  origin: string | null;
  manufacturer: string | null;
}

export interface ProductSeo {
  title?: TranslatedOptional | null;
  description?: TranslatedOptional | null;
}

export interface ProductDetail extends ProductSummary {
  /** Whether `DELETE` would succeed now; the reason when it would not. */
  deletable?: boolean;
  notDeletableReason?: {
    code: "PRODUCT_IS_ACTIVE" | "PRODUCT_IN_USE";
    message: string;
  } | null;
  subtitle: TranslatedOptional | null;
  shortDescription: TranslatedOptional | null;
  description: TranslatedOptional | null;
  highlights: TranslatedList | null;
  uses: TranslatedList | null;
  categoryId: Id;
  minOrderQuantity: number;
  maxOrderQuantity: number | null;
  storageType: StorageType | null;
  food: ProductFood | null;
  tags: string[];
  searchKeywords: string[];
  seo: ProductSeo | null;
  /** The values of the price rule this product sets differently (31); `null` when it sets none. */
  pricing: PricingOverride | null;
  publishedAt: IsoDateTime | null;
}

// --- Stock (8) ----------------------------------------------------------------

export const STOCK_MOVEMENT_REASONS = [
  "restock",
  "adjustment",
  "import",
  "order",
  "cancel",
  "return",
  "release",
] as const;
export type StockMovementReason = (typeof STOCK_MOVEMENT_REASONS)[number];

/** One line of the stock history of a pack size (8.1): `delta` positive for units that came in. */
export interface StockMovement {
  id: Id;
  variantId: Id;
  sku: string;
  reason: StockMovementReason;
  delta: number;
  quantityAfter: number;
  orderId: Id | null;
  orderNumber: string | null;
  adminId: Id | null;
  admin?: AdminRef | null;
  note: string | null;
  createdAt: IsoDateTime;
}

/** `POST …/variants/{variantId}/stock`: the counted number, or units to add or remove. */
export type StockChangeInput =
  { quantity: number; note?: string } | { delta: number; note?: string };

/** `movement` is `null` when nothing changed (the same count again). */
export interface StockChangeResult {
  product: ProductDetail;
  movement: StockMovement | null;
}

export interface StockMovementQuery extends CursorQuery {
  /** Default newest first. */
  sort?: SortParam<"createdAt">;
}

// --- Import and export of the catalogue (8.2) ---------------------------------

/** One row of a sheet: the header names as keys, the cells as the parser gives them. */
export type ImportRow = Record<string, string | number | boolean>;
export type ImportSheetType = "categories" | "products";
/** What happens to a row that matches a record: left alone, or changed. */
export type ImportExisting = "skip" | "update";
export type ImportAction = "create" | "update" | "skip" | "unchanged" | "error";
/** At most this many rows per sheet and request. */
export const IMPORT_MAX_ROWS = 2000;

export interface ImportBody {
  categories?: ImportRow[];
  products?: ImportRow[];
  existing?: ImportExisting;
}

export interface ImportRowResult {
  /** 1 for the first data row of the file. */
  row: number;
  key: string;
  name: string;
  action: ImportAction;
  /** The record the row matched, or after an import the record it created: the category, or the product. */
  id: Id | null;
  /** Product rows: the pack size the row matched, or after an import the one it created. */
  variantId?: Id | null;
  /** Wholesale product rows (25): the SKU instead of the pack size. */
  skuId?: Id | null;
  /** The fields an update changes; `variant` for a pack size added to a product. */
  changes: string[];
  /** Why the row is not written. */
  problems: string[];
}

export interface ImportSummary {
  total: number;
  create: number;
  update: number;
  skip: number;
  unchanged: number;
  error: number;
}

export interface ImportSheetResult {
  summary: ImportSummary;
  rows: ImportRowResult[];
  /** Headers of the file the import ignores. */
  unknownColumns: string[];
}

export interface ImportResult {
  categories?: ImportSheetResult;
  products?: ImportSheetResult;
  applied: boolean;
  /** The row that failed while writing; the rows before it are written. */
  stoppedAt: { type: ImportSheetType; row: number } | null;
}

/** Every cell a string in the writing of the import. */
export interface ExportResult {
  type: ImportSheetType;
  columns: string[];
  rows: Record<string, string>[];
}

export interface ProductQuery extends PageQuery {
  status?: ProductStatus;
  /** Sub-categories included. */
  categoryId?: Id;
  /** 2 to 80 characters; every article number of a product counts. */
  q?: string;
  isAvailable?: boolean;
  /** `true`: products with a reduced enabled pack size. */
  onSale?: boolean;
  /** `true`: only products with a pack size at or below its threshold. */
  lowStock?: boolean;
  /** `sku` by the smallest article number, the prices by `priceFrom`. */
  sort?: ProductSort;
}

export interface ProductFoodInput {
  ingredients?: TranslatedOptional;
  allergens?: TranslatedOptional;
  nutrition?: TranslatedOptional;
  storageInstructions?: TranslatedOptional;
  origin?: string;
  manufacturer?: string;
}

/** A pack size as `POST /products` and `POST …/variants` take it (8). */
export interface VariantInput {
  /** Generated (`RF-00001`, …) when left out. */
  sku?: string;
  gtin?: string | null;
  packSize: { value: number; unit: PackUnit };
  /**
   * Required also for a pack size in `auto`: the API keeps it and then
   * calculates over it when there is a buying price. In a `PATCH`, a new
   * regular price without `priceMode` makes the pack size `manual`.
   */
  regularPrice: Cents;
  /** The buying price in cents, up to four decimals; `null` removes it (31). */
  cost?: number | null;
  /** The VAT rate of the supplier: whole, 0 to 10000; `null` removes it (31). */
  costVatRate?: VatRate | null;
  /** Left out: `manual`. */
  priceMode?: PriceMode;
  /**
   * The values of the price rule the pack size sets itself. Replaces what
   * it had; `null` (or nothing set) removes it, and the pack size follows
   * its product again. A pack size in `auto` is calculated again at once.
   */
  priceRule?: PricingOverride | null;
  /** Below `regularPrice`; `null` ends a sale. Not together with `discountPercent`. */
  salePrice?: Cents | null;
  discountPercent?: number | null;
  /** Default `true`. */
  isEnabled?: boolean;
  /** The opening stock, 0 to 1,000,000 (default 0). Only when the pack size is created. */
  stockQuantity?: number;
  /** The admin is warned at or below this count; `null` removes it. */
  lowStockThreshold?: number | null;
  /** Default `false`. */
  shipsSeparately?: boolean;
}

/**
 * `PATCH …/variants/{variantId}`: the count itself changes only through the
 * stock endpoint. A `regularPrice` sent together with `priceMode: "auto"`
 * keeps the price following the buying price and sets the margin of the
 * pack size to the one that gives the price (31, "Regular price and margin").
 */
export type VariantPatch = Partial<Omit<VariantInput, "stockQuantity">>;

/**
 * `POST …/variants/{variantId}/price-calculation` (8): what a regular price
 * or a margin would make of a pack size whose price follows the buying
 * price. Each field as in the `PATCH`; one that is left out is as stored.
 */
export type PriceCalculationInput = Pick<
  VariantPatch,
  "regularPrice" | "priceRule" | "cost" | "costVatRate"
>;

/** The answer of the price calculation: nothing of it is saved. */
export interface PriceCalculationResult {
  productId: Id;
  variantId: Id;
  /** The VAT rate of the product. */
  vatRate: VatRate;
  /** The buying price the calculation starts from; `null`: none, nothing to calculate. */
  cost: number | null;
  /** The rule the pack size would be calculated by; `null` without a buying price. */
  rule: PriceRule | null;
  /** Where each value of `rule` comes from. */
  sources: Record<PriceRuleField, RuleSource> | null;
  /** The values the pack size would set itself: what a save stores. */
  priceRule: PricingOverride | null;
  /** The price the calculation gives, with VAT; `null` without a buying price. */
  regularPrice: Cents | null;
  /** The price the margin was worked out from; `null` when it was not worked out from a price. */
  requestedPrice: Cents | null;
  /** `false`: no margin gives the price asked for, and `regularPrice` is the nearest one. */
  exact: boolean;
  /** The steps, as in `GET /supply/products/{id}/pricing`. */
  calculated: PriceCalculation | null;
}

/** `POST /products`: the product with its pack sizes. */
export interface ProductInput {
  name: Translated;
  /** The base of the URLs; generated from the name when left out. */
  slug?: TranslatedOptional;
  subtitle?: TranslatedOptional;
  shortDescription?: TranslatedOptional;
  description?: TranslatedOptional;
  highlights?: TranslatedList;
  uses?: TranslatedList;
  brand?: string | null;
  categoryId: Id;
  /** 1 to 20, all of one unit family, no pack twice. */
  variants: VariantInput[];
  /** The same for every pack size. */
  vatRate: VatRate;
  status?: ProductStatus;
  isAvailable?: boolean;
  isFeatured?: boolean;
  sortOrder?: number;
  minOrderQuantity?: number;
  maxOrderQuantity?: number | null;
  storageType?: StorageType;
  food?: ProductFoodInput;
  tags?: string[];
  searchKeywords?: string[];
  seo?: { title?: TranslatedOptional; description?: TranslatedOptional };
  /** Replaced as a whole; `null` removes it. The calculated prices of the product follow at once (31). */
  pricing?: PricingOverride | null;
}

/** `PATCH /products/{id}`: the product fields only; the pack sizes have endpoints of their own. */
export type ProductPatch = Partial<Omit<ProductInput, "variants">>;

export interface PriceChange {
  regularPrice: Cents;
  salePrice: Cents | null;
  price: Cents;
  /** The automatic discount that gave the price (39), or `null`. */
  automaticDiscountId: Id | null;
  vatRate: VatRate;
  changedBy: Id | null;
  changedAt: IsoDateTime;
}

export interface ImagePatch {
  alt?: TranslatedOptional;
  /** May only be `true`. */
  isPrimary?: true;
}

/**
 * `POST …/variants/{variantId}/images/copy` (8): shows pictures of another
 * pack size of the same product on this one too, without storing a file
 * twice. Without `imageIds`, all of them; a picture this pack size shows
 * already is left out.
 */
export interface ImageCopyInput {
  fromVariantId: Id;
  /** 1 to 8 pictures of `fromVariantId`. */
  imageIds?: Id[];
}
