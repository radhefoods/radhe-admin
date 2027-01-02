// Sections 31, 51 and 52: the supplier's file, stock and calculated prices
// (docs/reference/backend/supplier-import.md). Admin only: no customer
// endpoint answers a buying price, a margin or a supplier's line.
//
// Money is cents; a buying price may have up to four decimals, and every
// step of a calculation is rounded to the cent. Percentages of the price
// rule are plain numbers with up to two decimals (40 is 40 %); VAT is
// hundredths of a percent (700 is 7 %).

import type { Cents, Id, IsoDateTime, Translated, VatRate } from "./common";
import type { PackSize, PackUnit, ProductStatus } from "./catalog";

/** An amount of cents that may have up to four decimals. */
export type FineCents = number;

// --- The price rule ----------------------------------------------------------------

/**
 * How a selling price comes from a buying price, since 2026-12-07: two
 * margins, each a share of the result and not a percentage on top.
 * Buying price ÷ (1 − `fulfilmentPercent` / 100) is what the pack costs;
 * that ÷ (1 − `marginPercent` / 100) is the price without VAT; plus the
 * VAT of the product. Every step is rounded to the cent.
 */
export interface PriceRule {
  /** The fulfilment charge, in percent of the buying cost it leads to. */
  fulfilmentPercent: number;
  /** The profit, in percent of the price without VAT. A margin, not a markup. */
  marginPercent: number;
}

export const PRICE_RULE_FIELDS = [
  "fulfilmentPercent",
  "marginPercent",
] as const;
export type PriceRuleField = (typeof PRICE_RULE_FIELDS)[number];

/**
 * The rule of before 2026-12-07: percentages added on top of the buying
 * price. Only an order placed then still answers one (32); no request
 * takes it any more.
 */
export interface MarkupRule {
  fulfilmentPercent: number;
  extraPercent: number;
  /** A fixed amount per pack, cents. */
  extraAmount: Cents;
  markupPercent: number;
}

/** The limits of the API: both values of the rule from 0 to 99.99 with two decimals. */
export const PRICE_RULE_LIMITS = {
  /** A share of 100 % has no price. */
  percent: 99.99,
  safetyUnits: 1000,
  brands: 2000,
  brandPrefix: 60,
  brandName: 80,
  /** A buying price: 0 to 10,000,000 cents, four decimals. */
  cost: 10_000_000,
  /** The VAT rate of the supplier: hundredths of a percent, whole. */
  costVatRate: 10_000,
} as const;

/**
 * The values of the rule a category, a product or a pack size sets
 * differently (`pricing` on a category and on a product, `priceRule` on a
 * pack size). As the API answers it, only the values that are set are
 * there; `null` in a request removes one. The whole object is replaced on
 * every write, and `null` (or nothing set) removes the override.
 */
export type PricingOverride = Partial<Record<PriceRuleField, number | null>>;

/**
 * Where a value of a rule is set. The nearest level that sets a value wins
 * for that value: the pack size itself (`variant`), then its product, then
 * the category, then the shop.
 */
export type RuleSource = "shop" | "category" | "product" | "variant";

/** `auto`: the regular price follows the calculation. `manual`: only the admin changes it. */
export type PriceMode = "auto" | "manual";

/** From the buying price to the price the rule gives, step by step. */
export interface PriceCalculation {
  /** The buying price, as the supplier's file states it. */
  cost: FineCents;
  /** The fulfilment charge: what the buying cost has more than the buying price. */
  fulfilment: FineCents;
  /** Buying price and fulfilment: what the pack costs, without VAT. */
  buyingTotal: FineCents;
  /** The VAT the supplier adds to the buying cost (Vorsteuer). */
  supplierVat: FineCents;
  /** What the supplier is paid: the buying cost and its VAT. */
  supplierPayment: FineCents;
  /** The profit: what the price without VAT has more than the buying cost. */
  margin: FineCents;
  /** The price before VAT. */
  net: FineCents;
  /** The VAT of the customer (Umsatzsteuer). */
  vat: FineCents;
  /** What the rule gives: whole cents, VAT included. */
  price: Cents;
  /** The VAT left to pay (Zahllast): `vat` less `supplierVat`. */
  netVat: FineCents;
}

// --- Settings ------------------------------------------------------------------------

/** A prefix of the supplier's names and the brand it stands for; an empty name says "not a brand". */
export interface SupplierBrand {
  /** The text before the colon in the supplier's names: 1 to 60 characters. */
  prefix: string;
  /** At most 80 characters; empty: the prefix is not a brand. */
  name: string;
}

/**
 * `GET` / `PUT /supply/settings`. The `PUT` needs `safetyUnits` and
 * `pricing`; `brands` and `publishCheck` left out stay as they are. The
 * calculated prices are calculated again only when `pricing` itself changed.
 */
export interface SupplySettings {
  /** Units of the supplier's stock that are never offered: 0 to 1000. Applies from the next upload. */
  safetyUnits: number;
  pricing: PriceRule;
  /** Up to 2000 rows. */
  brands: SupplierBrand[];
  /** Whether a product must be complete before it can be activated. */
  publishCheck: boolean;
}

export interface SupplySettingsInput {
  safetyUnits: number;
  pricing: PriceRule;
  brands?: SupplierBrand[];
  publishCheck?: boolean;
}

export interface SupplySettingsResult {
  settings: SupplySettings;
  /** How many calculated prices changed. */
  repriced: number;
}

// --- The pricing of a product ------------------------------------------------------------

/** What a selling price earns, whoever set it. */
export interface PriceProfit {
  /** The selling price without its VAT. */
  net: Cents;
  /** The buying cost: buying price and fulfilment. */
  costs: FineCents;
  /** What is left of the net price after the costs. Negative for a loss. */
  profit: FineCents;
  /** The profit in percent of the net price: the margin really made. */
  marginPercent: number | null;
  /** The VAT in the selling price. */
  vat: Cents;
  /** The VAT the supplier adds to the costs. */
  supplierVat: Cents;
  /** The VAT left to pay: the one less the other. */
  netVat: Cents;
}

/** The line of the supplier's file a pack size follows. */
export interface PricingSupplierLine {
  itemId: Id;
  /** The supplier's SKU of the line ("ID7547"); `null` for a line of the files of before. */
  supplierSku?: string | null;
  /** The supplier's name of the line: "AB: 100g Black Pepper Powder". */
  name: string;
  quantity: number;
  cost: FineCents | null;
  vatRate: VatRate | null;
  hints: string[];
  lastSeenAt: IsoDateTime;
  /** Set while the line is not in the supplier's file any more. */
  missingSince: IsoDateTime | null;
}

export interface VariantPricing {
  variantId: Id;
  sku: string;
  /** Without a label. */
  packSize: { value: number; unit: PackUnit };
  priceMode: PriceMode;
  /** `null`: no buying price. */
  cost: FineCents | null;
  /**
   * The VAT rate of the supplier for this pack size; `null`: none on
   * record, and the rate of the product is used.
   */
  costVatRate: VatRate | null;
  /** The rule this pack size is calculated by: its own values, and those of the product where it has none. */
  rule: PriceRule;
  /** Where each value of `rule` is set; `variant` for one the pack size sets itself. */
  sources: Record<PriceRuleField, RuleSource>;
  /** The values the pack size itself sets (its `priceRule`); `null` when it sets none. */
  override: PricingOverride | null;
  /** What the rule of the pack size gives, whatever the price mode; `null` without a buying price. */
  calculated: PriceCalculation | null;
  regularPrice: Cents;
  salePrice: Cents | null;
  /** What customers pay now. */
  price: Cents;
  /** What `price` earns; `null` without a buying price. */
  profit: PriceProfit | null;
  stock: number;
  supplier: PricingSupplierLine | null;
}

/** `GET /supply/products/{id}/pricing`: how the price of each pack size comes about. */
export interface ProductPricing {
  productId: Id;
  vatRate: VatRate;
  vatPercent: number;
  /**
   * The rule of the product, every value resolved: what its pack sizes
   * follow where they set nothing themselves.
   */
  rule: PriceRule;
  /** Where each value of `rule` is set: `shop`, `category` or `product`. */
  sources: Record<PriceRuleField, RuleSource>;
  /** The values the product itself sets; `null` when it sets none. */
  override: PricingOverride | null;
  variants: VariantPricing[];
}

// --- The supplier's file: upload, preview, history (51) --------------------------------

/**
 * One data row of the supplier's CSV: the column names of the file as keys,
 * every cell as the text it is in the file. Nothing is converted, trimmed,
 * dropped or reordered: the row numbers of the report count the rows as
 * sent, from 1.
 */
export type SupplyFileRow = Record<string, string>;

/** The limits of an upload (`POST /supply/import/preview`, `POST /supply/import`). */
export const SUPPLY_IMPORT_LIMITS = {
  /** Data rows of one file. */
  rows: 20_000,
  /** The stock typed for a pack size the file lacks: a whole number from 0. */
  missingStock: 1_000_000,
  /** What the panel reads: the file of a day is well below one megabyte. */
  fileBytes: 7 * 1024 * 1024,
  fileName: 200,
  /** A buying price typed for a row: above 0, up to 10,000,000 cents. */
  buyingPrice: 10_000_000,
} as const;

/** The columns a file must have, whatever the case of their names. */
export const SUPPLY_REQUIRED_COLUMNS = ["sku", "product", "on_hand"] as const;

/** The stock the admin typed for a pack size whose SKU is not in the file. */
export interface SupplyMissingStock {
  /** `itemId` of the `missing` row of the preview. */
  itemId: Id;
  /** The exact stock from now on: a whole number from 0 to 1,000,000. */
  quantity: number;
}

/** The buying price the admin typed for a row whose file states none (52). */
export interface SupplyBuyingPrice {
  /** `supplierSku` of the row of the preview. */
  supplierSku: string;
  /** Cents without VAT: above 0, up to four decimals. */
  cost: FineCents;
}

/** The body of the preview and of the import. Unknown fields are refused. */
export interface SupplyImportInput {
  rows: SupplyFileRow[];
  fileName?: string;
  missingStock?: SupplyMissingStock[];
  /** Only the prices the admin typed; one for a row whose file states a price is ignored. */
  buyingPrices?: SupplyBuyingPrice[];
  /**
   * `true` lists the rows of articles the supplier has no stock of too.
   * The panel never sends it: only what is in stock is listed.
   */
  includeOutOfStock?: boolean;
}

export const SUPPLY_ROW_ACTIONS = [
  "create",
  "update",
  "unchanged",
  "review",
  "missing",
  "skipped",
  "error",
] as const;
export type SupplyRowAction = (typeof SUPPLY_ROW_ACTIONS)[number];

/** What never holds a row up and is worth knowing. */
export const SUPPLY_ROW_NOTES = [
  "sku_assigned",
  "name_changed",
  "size_replaced",
  "sold_by_piece",
  "multipack_total",
  "size_converted",
  "cost_entered",
  "barcode_differs",
  "barcode_invalid",
  "barcode_shared",
  "barcode_taken",
  "size_differs",
  "vat_differs",
  "no_cost",
] as const;
export type SupplyRowNote = (typeof SUPPLY_ROW_NOTES)[number];

/**
 * Why a line waits for a person (31, "Problems of a waiting line").
 * `no_size`, `size_guessed` and `size_unit_unsupported` are gone since
 * 2027-01-02: an article without a size is sold by the piece, a size is
 * read anywhere in a name, and ounces and pounds are converted.
 */
export const SUPPLIER_ITEM_PROBLEMS = [
  "multipack",
  "size_ambiguous",
  "weight_mismatch",
  "uom_unknown",
  "no_cost",
  "no_vat",
  "duplicate_name",
  "possible_rename",
  "product_removed",
  "conflict",
  "duplicate_listing",
] as const;
export type SupplierItemProblem = (typeof SUPPLIER_ITEM_PROBLEMS)[number];

/** Goods that may need special handling, read from words in the name. */
export const SUPPLIER_ITEM_HINTS = [
  "alcohol",
  "tobacco",
  "deposit",
  "frozen",
  "per_kilogram",
] as const;
export type SupplierItemHint = (typeof SUPPLIER_ITEM_HINTS)[number];

/** `[before, after]`. */
export type Change<Before, After = Before> = [Before, After];

/**
 * What an upload writes to a pack size. The selling price of a pack size
 * the shop has is never among them: `price` stands only on a `create` row,
 * as `[0, price]`, the price a new pack size starts with.
 */
export interface SupplyRowChanges {
  stock?: Change<number>;
  /** The buying price, cents with decimals. */
  cost?: Change<FineCents | null, FineCents>;
  /** The VAT rate of the supplier, hundredths of a percent. */
  costVatRate?: Change<VatRate | null, VatRate>;
  /** A barcode for a pack size that had none. */
  gtin?: Change<null, string>;
  /**
   * Two ready-made labels ("50 g", "45 g"): the supplier changed the size
   * of the article under its SKU, and the pack size of the shop takes it.
   * Its id, article number and prices stay.
   */
  packSize?: Change<string>;
  price?: Change<Cents>;
}

/** One row of the report of a preview or of an import. */
export interface SupplyReportRow {
  /** 1 for the first data row of the file; `null` for a line the file lacks. */
  row: number | null;
  /** The supplier's SKU; `null` for a row without one and for a missing line of the files of before. */
  supplierSku: string | null;
  name: string;
  action: SupplyRowAction;
  itemId: Id | null;
  productId: Id | null;
  variantId: Id | null;
  /** The article number of the shop, or `null`. */
  sku: string | null;
  /** The supplier's quantity as the file states it; `null` on a `missing` row. */
  supplierStock: number | null;
  /** The quantity is above 0. */
  inStock: boolean;
  /** The buying price of the row in cents: the file's, or the one typed. */
  cost: FineCents | null;
  /** The size as the supplier wrote it ("5x70ml", "12 oz"); `null` when the name states none. */
  statedSize: string | null;
  /** An article in stock that the shop meets for the first time. Never with `backInStock`. */
  isNew?: true;
  /**
   * An article the shop knows that the supplier had none of in the file
   * before and has again; `previousSupplierStock` says what it had.
   */
  backInStock?: true;
  /** A row in stock for which the file states no buying price. */
  missingCost?: true;
  /** `missingCost`: the price typed, now or with an earlier upload; `null` without. */
  enteredCost?: FineCents | null;
  /** `missingCost`: the buying price the product has now; `null` without. */
  currentCost?: FineCents | null;
  changes: SupplyRowChanges;
  /**
   * `review`: the reasons of the review list. `skipped`: `duplicate_sku`.
   * `error`: one sentence ("sku: is required").
   */
  problems: string[];
  notes: string[];
  hints: string[];
  /** The line this one may be a new name of. */
  renameOf: { id: Id; name: string } | null;
  /**
   * The supplier's price in the file before and in this one, in whole
   * cents, where they differ: the upload lists the pack size among the
   * supplier price changes. No selling price follows from it.
   */
  supplierPriceChange?: Change<Cents>;
  /** `skipped`: every row of the file that states this SKU. */
  duplicateRows?: number[];
  /** `missing`: the stock of the pack size now. */
  currentStock?: number;
  /** `missing`: the stock typed for it; `null` while there is none. */
  enteredStock?: number | null;
  /**
   * `missing`: the supplier's quantity in the last file that had the line.
   * `backInStock`: its quantity in the file before, 0 or below.
   */
  previousSupplierStock?: number;
}

/**
 * The numbers of a report. `create`, `update`, `review` and the like
 * count all rows of the file; `rows` of the report lists only what the
 * supplier has in stock, and what is missing, skipped or in error.
 */
export interface SupplySummary {
  rows: number;
  /** Rows of articles the supplier has in stock. */
  inStock: number;
  /** Rows that are imported as usual and not listed: the supplier has no stock. */
  hidden: number;
  /** Products of the shop whose stock goes to 0 because the supplier has none. */
  soldOut: number;
  /** Articles in stock that the shop meets for the first time. */
  newArticles: number;
  /** Articles the shop knows that the supplier has again. */
  backInStock: number;
  /** Rows in stock without a buying price in the file. */
  missingCost: number;
  /** Of those, the ones nobody typed a price for. */
  missingCostUnanswered: number;
  /** New pack sizes. */
  create: number;
  /** The products those pack sizes form. */
  newProducts: number;
  update: number;
  unchanged: number;
  review: number;
  /** Pack sizes of the shop whose SKU is not in the file. */
  missing: number;
  /** Of those, the ones without a stock typed for them. */
  missingUnanswered: number;
  /** Rows that were not read because their SKU is in the file more than once. */
  skipped: number;
  /** The SKUs those rows share. */
  duplicateSkus: number;
  error: number;
  /** Lines of the files of before that took their SKU from this file, by name. */
  adopted: number;
  stockChanges: number;
  costChanges: number;
  supplierPriceChanges: number;
  barcodeChanges: number;
  /** Pack sizes that take the supplier's new size. */
  sizeChanges: number;
  /** More than half of the shop's supplier products are not in the file. */
  manyMissing: boolean;
}

/** A SKU that is in the file more than once, with its rows (the first data row is 1). */
export interface SupplyDuplicate {
  supplierSku: string;
  rows: number[];
}

/** The answer of the preview (`applied: false`) and of the import (`applied: true`). */
export interface SupplyReport {
  summary: SupplySummary;
  rows: SupplyReportRow[];
  duplicates: SupplyDuplicate[];
  applied: boolean;
  importId: Id | null;
}

/**
 * One upload of the history (`GET /supply/imports`). The summary of an
 * upload of before 2027-01-01 lacks the figures that came since.
 */
export interface SupplyImport {
  id: Id;
  fileName: string | null;
  rows: number;
  summary: Partial<SupplySummary>;
  durationMs: number;
  admin: { id: Id; name: string } | null;
  createdAt: IsoDateTime;
  /** When the upload was taken back; `null` for one that stands. */
  revertedAt: IsoDateTime | null;
  /** True for the newest upload while it can be taken back. */
  revertible: boolean;
  /**
   * The entries of its four lists together (52): how many wait and how
   * many are done. An upload of before 2027-01-02 has none.
   */
  tasks?: Record<SupplierPriceChangeStatus, number>;
}

/** The answer of `POST /supply/imports/{id}/revert`. */
export interface SupplyRevertResult {
  importId: Id;
  /** Pack sizes whose stock went back. */
  stock: number;
  /** Pack sizes whose buying price went back. */
  costs: number;
  /** Pack sizes that have their previous size again. */
  sizes?: number;
  /** Entries the upload had added to the supplier price changes. */
  priceChangesRemoved: number;
  /** Entries of its lists of new, back-in-stock and missing products and missing buying prices. */
  tasksRemoved?: number;
  lines: number;
  linesKept: number;
  linesRemoved: number;
}

// --- Supplier price changes (51) ---------------------------------------------------------

export const SUPPLIER_PRICE_CHANGE_STATUSES = ["pending", "completed"] as const;
export type SupplierPriceChangeStatus =
  (typeof SUPPLIER_PRICE_CHANGE_STATUSES)[number];

/**
 * One change of what the supplier charges for a pack size of the shop.
 * Every change is an entry of its own and stays; only its status changes,
 * and only by hand.
 */
export interface SupplierPriceChange {
  id: Id;
  detectedAt: IsoDateTime;
  /** The upload that found it; `null` for a decision in the review list. */
  importId: Id | null;
  fileName: string | null;
  supplierSku: string | null;
  /** The name of the article in the supplier's file, at that time. */
  supplierName: string;
  productId: Id;
  variantId: Id;
  /** `false`: the product or the pack size was deleted since. */
  productExists: boolean;
  /** Of the product now; `null` when it is gone. */
  productName: Translated | null;
  productStatus: ProductStatus | null;
  /** The article number of the shop: now, or as it was when found. */
  sku: string | null;
  packSize: PackSize | null;
  /** The supplier's price before and after, without VAT, in whole cents. */
  oldCost: Cents;
  newCost: Cents;
  difference: Cents;
  status: SupplierPriceChangeStatus;
  statusChangedAt: IsoDateTime | null;
  statusChangedBy: { id: Id; name: string } | null;
}

export interface SupplierPriceChangeQuery {
  /** Left out: all. */
  status?: SupplierPriceChangeStatus;
  /** Part of the supplier SKU, of the supplier's name or of the article number of the shop. */
  q?: string;
  importId?: Id;
  /** 1 to 100, default 25. */
  limit?: number;
  cursor?: string;
}

export interface SupplierPriceChangePage {
  items: SupplierPriceChange[];
  nextCursor: string | null;
  /** The totals, whatever the filter. */
  counts: Record<SupplierPriceChangeStatus, number>;
}

// --- The lists of an upload (52) ----------------------------------------------------------

/**
 * What an upload found for a person to look at afterwards. They work as
 * the supplier price changes do: `pending` until the admin says
 * `completed`, by hand, one entry at a time.
 */
export const SUPPLY_TASK_KINDS = [
  "new_product",
  "back_in_stock",
  "missing_product",
  "missing_buying_price",
] as const;
export type SupplyTaskKind = (typeof SUPPLY_TASK_KINDS)[number];

/** Pending and completed entries. */
export type SupplyTaskCounts = Record<SupplierPriceChangeStatus, number>;

/** One entry of a list of an upload. Only its status ever changes. */
export interface SupplyTask {
  id: Id;
  kind: SupplyTaskKind;
  detectedAt: IsoDateTime;
  importId: Id;
  fileName: string | null;
  itemId: Id;
  supplierSku: string | null;
  /** The name of the article in the supplier's file, at that time. */
  supplierName: string;
  /** `review`: the line waits in the review list. `null`: the line is gone. */
  lineState: SupplierItemState | null;
  /** The pack size the line belongs to now; all `null` while it is no product. */
  productId: Id | null;
  variantId: Id | null;
  productExists: boolean;
  productName: Translated | null;
  productStatus: ProductStatus | null;
  /** The article number of the shop: now, or as it was when found. */
  sku: string | null;
  packSize: PackSize | null;
  /**
   * The supplier's quantity, as stated: of this file, or for
   * `missing_product` of the last file that had the line.
   */
  supplierStock: number | null;
  /** `back_in_stock`: the quantity of the file before, 0 or below. */
  previousSupplierStock: number | null;
  /**
   * Cents without VAT. The buying price of the file; for
   * `missing_buying_price` the price typed with the upload. `null`: none.
   */
  cost: FineCents | null;
  /** `missing_product`: the stock before the upload, and the stock typed. */
  shopStock: number | null;
  enteredStock: number | null;
  /** The stock and the buying price of the product now. */
  currentStock: number | null;
  currentCost: FineCents | null;
  status: SupplierPriceChangeStatus;
  statusChangedAt: IsoDateTime | null;
  statusChangedBy: { id: Id; name: string } | null;
}

export interface SupplyTaskQuery {
  /** Left out: all kinds. */
  kind?: SupplyTaskKind;
  /** Left out: of all uploads. */
  importId?: Id;
  /** Left out: all. */
  status?: SupplierPriceChangeStatus;
  /** Part of the supplier SKU, of the supplier's name or of the article number of the shop. */
  q?: string;
  /** 1 to 100, default 25. */
  limit?: number;
  cursor?: string;
}

export interface SupplyTaskPage {
  items: SupplyTask[];
  nextCursor: string | null;
  /** Of the kind and the upload asked for, whatever `status` and `q` say. */
  counts: SupplyTaskCounts;
  /** The same for each kind. */
  byKind: Record<SupplyTaskKind, SupplyTaskCounts>;
}

// --- The lines that wait for a decision (31) ----------------------------------------------

/** `review`: a person has to look at the line. `linked`: it belongs to a pack size of the shop. */
export type SupplierItemState = "review" | "linked";

/** What the admin filled in where the supplier's line says too little. */
export interface SupplierItemOverrides {
  brand?: string;
  title?: string;
  packSize?: { value: number; unit: PackUnit };
  cost?: FineCents;
  vatRate?: VatRate;
}

/** The line a waiting line resembles, or the one the shop follows instead. */
export interface SupplierItemRef {
  id: Id;
  supplierSku: string | null;
  name: string;
  productId: Id | null;
  variantId: Id | null;
  sku: string | null;
}

/** One line of the supplier's file, as the shop remembers it between two files. */
export interface SupplierItem {
  id: Id;
  /** `null` for a line of the files of before that no row has taken over. */
  supplierSku: string | null;
  /** The barcode cell as the supplier wrote it, valid or not. */
  barcode: string | null;
  /** The supplier's name of the line, as written. */
  name: string;
  /** What was read from it, with the admin's additions laid over. */
  brand: string | null;
  title: string;
  packSize: { value: number; unit: PackUnit } | null;
  /** The size as the supplier wrote it ("5x70ml", "12 oz"); `null` for none. */
  statedSize?: string | null;
  /** The name states no size: the product it becomes is sold by the piece. */
  soldByPiece?: boolean;
  /** Whether the supplier had the article in the last file that had the line. */
  inStock?: boolean;
  unitOfMeasure: string;
  perKilogram: boolean;
  /** Cents; `null`: the file states none and the admin typed none. */
  cost: FineCents | null;
  /** The supplier's quantity of the last file, as stated. */
  quantity: number;
  vatRate: VatRate | null;
  state: SupplierItemState;
  problems: string[];
  hints: string[];
  overrides: SupplierItemOverrides | null;
  /** True when "create as draft" would work now. */
  ready: boolean;
  renameOf: SupplierItemRef | null;
  productId: Id | null;
  variantId: Id | null;
  sku: string | null;
  firstSeenAt: IsoDateTime;
  lastSeenAt: IsoDateTime;
  missingSince: IsoDateTime | null;
}

/** `missing`: linked lines the last file did not contain. */
export type SupplierItemFilter = "review" | "linked" | "missing";

export interface SupplierItemQuery {
  state?: SupplierItemFilter;
  /** A problem or a hint. */
  problem?: string;
  /** Part of the supplier's name or of the supplier's SKU. */
  q?: string;
  /** `true`: only lines the supplier had in stock in the last file that had them. */
  inStock?: true;
  limit?: number;
  cursor?: string;
}

/** `GET /supply/items/counts`: the numbers on the tabs of the review list. */
export interface SupplierItemCounts {
  review: number;
  /** Of those, the lines the supplier had in stock in the last file. */
  reviewInStock?: number;
  linked: number;
  missing: number;
  problems: Record<string, number>;
  hints: Record<string, number>;
}

/** `PATCH /supply/items/{id}`: every field optional; `null` removes a value. */
export interface SupplierItemPatch {
  packSize?: { value: number; unit: PackUnit } | null;
  brand?: string | null;
  title?: string | null;
  /** Cents, up to four decimals; used while the file states none. */
  cost?: FineCents | null;
  /** Hundredths of a percent; used while the file states none. */
  vatRate?: VatRate | null;
}

/**
 * `POST /supply/items/{id}/resolve`. `new`: the line becomes a draft
 * product. `same`: it is a pack size the shop has; without `variantId`,
 * the pack size of `renameOf`.
 */
export type SupplierItemResolution =
  { as: "new" } | { as: "same"; variantId?: Id };

/** The limits of the form of a waiting line. */
export const SUPPLIER_ITEM_LIMITS = {
  brand: 80,
  title: 200,
  searchMax: 100,
} as const;
