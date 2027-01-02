// Sections 31, 51 and 52: the supplier's file as the API takes it since
// 2027-01-02 (docs/reference/backend/supplier-import.md). A line is
// recognised by the supplier's SKU; an upload writes stock, buying price
// and an empty barcode of the pack sizes the shop has and never a selling
// price; a pack size the file lacks gets the stock the admin types; where
// the supplier's price moved, an entry is added to the supplier price
// changes. Only what the supplier has in stock is listed; a row without a
// buying price takes the one the admin types; and an upload keeps four
// lists of what it found (new, back in stock, missing, without a buying
// price), each entry pending until a person marks it. The mock reads a
// name more simply than the API does (brand before the colon, then a size
// where the name states one), which is enough to show every kind of row.

import { z } from "zod";
import type {
  PackUnit,
  SupplierItem,
  SupplierItemOverrides,
  SupplierPriceChange,
  SupplierPriceChangeStatus,
  SupplyDuplicate,
  SupplyImport,
  SupplyReport,
  SupplyReportRow,
  SupplyRowChanges,
  SupplySummary,
  SupplyTask,
  SupplyTaskCounts,
  SupplyTaskKind,
} from "../../src/lib/api/types/index.ts";
import type {
  CategoryRecord,
  Db,
  ProductRecord,
  VariantRecord,
} from "../db.ts";
import { packLabel } from "../domain.ts";
import {
  cursorPage,
  enumParam,
  fail,
  idParam,
  json,
  newId,
  searchParam,
  zId,
} from "../http.ts";
import { priceFromCost, ruleOf } from "../pricing.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";
import {
  PACK_UNITS,
  createVariant,
  nextProductPosition,
  slugify,
} from "./catalog.ts";
import { recordMovement } from "./stock.ts";

// --- Records ------------------------------------------------------------------

/** One line of the supplier's file, remembered between two files. */
export interface SupplierItemRecord {
  id: string;
  /** Upper case; `null` on a line of the files of before 2027-01-01. */
  supplierSku: string | null;
  /** The barcode cell of the last file, as the supplier wrote it. */
  barcode: string | null;
  name: string;
  brand: string | null;
  title: string;
  packSize: { value: number; unit: PackUnit } | null;
  unitOfMeasure: string;
  perKilogram: boolean;
  /** Cents; `null` when the last file stated none. */
  cost: number | null;
  quantity: number;
  vatRate: number | null;
  state: "review" | "linked";
  /** What the file left open, before the admin's additions are laid over. */
  problems: string[];
  hints: string[];
  overrides: SupplierItemOverrides | null;
  /** The line this one resembles, or the one the shop follows instead. */
  renameOf: string | null;
  productId: string | null;
  variantId: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  missingSince: string | null;
}

/** What an upload changed on one pack size, kept so that it can be taken back. */
interface VariantBackup {
  productId: string;
  variantId: string;
  stockDelta: number;
  cost: [number | null, number | null] | null;
  costVatRate: [number | null, number | null] | null;
  gtin: [string | null, string | null] | null;
  supplierSku: [string | null, string | null] | null;
  /** The pack before and after, where it took the supplier's new size. */
  packSize: [Pack, Pack] | null;
}

export interface SupplierImportRecord {
  id: string;
  fileName: string | null;
  rows: number;
  summary: Partial<SupplySummary>;
  durationMs: number;
  adminId: string;
  createdAt: string;
  revertedAt: string | null;
  /** Kept for the newest upload only; the next upload replaces it. */
  backup: {
    variants: VariantBackup[];
    /** The lines as they were before the upload. */
    items: SupplierItemRecord[];
  } | null;
}

export interface SupplierPriceChangeRecord {
  id: string;
  createdAt: string;
  /** `null`: found by a decision in the review list. */
  importId: string | null;
  supplierSku: string | null;
  supplierName: string;
  productId: string;
  variantId: string;
  /** The article number of the shop when the change was found. */
  sku: string | null;
  oldCost: number;
  newCost: number;
  status: SupplierPriceChangeStatus;
  statusChangedAt: string | null;
  statusChangedBy: string | null;
}

/**
 * One entry of a list of an upload (52): what the upload found, as it
 * found it. Only the status ever changes.
 */
export interface SupplierImportTaskRecord {
  id: string;
  createdAt: string;
  importId: string;
  kind: SupplyTaskKind;
  /** The line of the supplier's file; it says where the product is now. */
  itemId: string;
  supplierSku: string | null;
  supplierName: string;
  /** The pack size when the upload found it; `null` for a line that waited. */
  productId: string | null;
  variantId: string | null;
  sku: string | null;
  supplierStock: number | null;
  previousSupplierStock: number | null;
  cost: number | null;
  shopStock: number | null;
  enteredStock: number | null;
  status: SupplierPriceChangeStatus;
  statusChangedAt: string | null;
  statusChangedBy: string | null;
}

type Pack = { value: number; unit: PackUnit };

// --- Reading a row ---------------------------------------------------------------

const REQUIRED_COLUMNS = ["sku", "product", "on_hand"] as const;
const MAX_ROWS = 20_000;
const SUPPLIER_SKU_MAX = 64;
const MISSING_NOTE = "Not in the supplier's file: stock set by the admin";

type Row = Record<string, unknown>;

const tidy = (text: string) =>
  text.normalize("NFKC").replace(/\s+/g, " ").trim();

/** The cell of a column, whatever the case of its name; empty when the row has none. */
function cellOf(row: Row, name: string): string {
  for (const [key, value] of Object.entries(row)) {
    if (key.trim().toLowerCase() === name) {
      return value === undefined || value === null ? "" : tidy(String(value));
    }
  }
  return "";
}

function missingColumnsOf(rows: Row[]): string[] {
  const columns = new Set<string>();
  for (const row of rows) {
    for (const name of Object.keys(row)) columns.add(name.trim().toLowerCase());
  }
  return REQUIRED_COLUMNS.filter((name) => !columns.has(name));
}

/** Letters and digits only, lower case: what two spellings of one name share. */
const nameKey = (text: string) =>
  tidy(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** 8, 12, 13 or 14 digits with the right check digit (GS1), or `null`. */
export function barcodeOf(text: string): string | null {
  const digits = text.replace(/\s+/g, "");
  if (!/^(\d{8}|\d{12,14})$/.test(digits)) return null;
  const numbers = [...digits].map(Number);
  const check = numbers.pop() as number;
  const sum = numbers
    .reverse()
    .reduce(
      (total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1),
      0,
    );
  return (10 - (sum % 10)) % 10 === check ? digits : null;
}

/** The supplier's quantity rounded down, never below 0, less the safety buffer. */
function sellableUnits(reported: number, safetyUnits: number): number {
  if (!Number.isFinite(reported)) return 0;
  return Math.max(0, Math.floor(Math.max(reported, 0)) - safetyUnits);
}

/** Whole cents before and after when they differ; a first price is no change. */
function priceChangeOf(
  before: number | null | undefined,
  after: number | null | undefined,
): [number, number] | null {
  if (typeof before !== "number" || typeof after !== "number") return null;
  const was = Math.round(before);
  const is = Math.round(after);
  if (!(was >= 1) || !(is >= 1) || was === is) return null;
  return [was, is];
}

const UNITS: Record<string, PackUnit> = {
  g: "g",
  gm: "g",
  kg: "kg",
  ml: "ml",
  l: "l",
  ltr: "l",
  pc: "pcs",
  pcs: "pcs",
  piece: "pcs",
  pieces: "pcs",
  st: "pcs",
  stk: "pcs",
};
const NUMBER = "(\\d+(?:[.,]\\d+)?)";
const UNIT = "(kg|gm|g|ml|ltr|l|pcs|pc|pieces|piece|stk|st)(?![a-z\\d])";
const LEADING_SIZE = new RegExp(`^${NUMBER}\\s*${UNIT}\\.?\\s*(.*)$`, "i");
const ANY_SIZE = new RegExp(`${NUMBER}\\s*${UNIT}`, "gi");
/** "5x70ml": several packs in one, and what is in each. */
const PACKS_OF = new RegExp(`(\\d+)\\s*[x×]\\s*${NUMBER}\\s*${UNIT}`, "i");
/** "100g x 4", "180gx6". */
const SIZE_TIMES = new RegExp(
  `${NUMBER}\\s*(kg|gm|g|ml|ltr|l)\\s*[x×]\\s*(\\d+)(?![a-z\\d])`,
  "i",
);
/** "(5er pack) 70g": 70 g each, or 70 g in all? */
const PACK_COUNT = /\b\d+er\b/i;
/** Ounces, pounds and fluid ounces; a plain "oz" is always a weight. */
const IMPERIAL = new RegExp(
  `${NUMBER}\\s*(fl\\.?\\s?oz|floz|oz|lbs?)(?![a-z\\d])`,
  "i",
);
const PER_KG = /\bp\.\s?kg\b\.?/i;

const number = (text: string) => Number(text.replace(",", "."));
const unitOf = (text: string) => UNITS[text.toLowerCase()]!;
const samePack = (a: Pack | null | undefined, b: Pack | null | undefined) =>
  Boolean(a && b && a.value === b.value && a.unit === b.unit);
/** Weight, volume or pieces: a pack size only follows a size of its own kind. */
const kindOf = (unit: PackUnit) =>
  unit === "g" || unit === "kg"
    ? "weight"
    : unit === "ml" || unit === "l"
      ? "volume"
      : "pieces";

const HINT_WORDS: [string, RegExp][] = [
  ["alcohol", /\b(beer|wine|whisky|whiskey|rum|vodka|bier|wein)\b/i],
  ["tobacco", /\b(tobacco|tabak|cigarettes?|bidi)\b/i],
  ["deposit", /\b(pfand|deposit)\b/i],
  ["frozen", /\b(frozen|tk|tiefk)/i],
];

interface SizeFacts {
  /** The name after its brand, without a size that stood right after it. */
  title: string;
  /** `null`: the name states none, or none that can be decided. */
  packSize: Pack | null;
  /** The size as the supplier wrote it: "5x70ml", "12 oz". */
  statedSize: string | null;
  /** The name states no size: the article is sold as it is, one piece. */
  soldByPiece: boolean;
  perKilogram: boolean;
  /** What a row that is no pack size of the shop yet says about its size. */
  notes: string[];
  problems: string[];
}

interface NameFacts extends SizeFacts {
  brand: string | null;
  hints: string[];
}

/**
 * The size a name states, by the rules of 2027-01-02: right after the
 * brand, in the middle or at the end; several packs in one are their
 * content together; ounces and pounds are converted to whole grams and
 * millilitres; no size at all is an article sold by the piece.
 */
function readSize(name: string, unit: string): SizeFacts {
  const colon = name.indexOf(":");
  let title = colon > 0 ? name.slice(colon + 1).trim() : name;
  const facts: SizeFacts = {
    title,
    packSize: null,
    statedSize: null,
    soldByPiece: false,
    perKilogram: unit.toLowerCase() === "kg" || PER_KG.test(title),
    notes: [],
    problems: [],
  };
  const packs = PACKS_OF.exec(title);
  const times = SIZE_TIMES.exec(title);
  const imperial = IMPERIAL.exec(title);
  if (facts.perKilogram) {
    facts.packSize = { value: 1, unit: "kg" };
    title = title.replace(PER_KG, "").trim();
  } else if (packs || times) {
    // The words of the supplier stay in the name; the pack is all of it.
    const [count, each, of] = packs
      ? [Number(packs[1]), number(packs[2]!), unitOf(packs[3]!)]
      : [Number(times![3]), number(times![1]!), unitOf(times![2]!)];
    facts.packSize = { value: count * each, unit: of };
    facts.statedSize = (packs ?? times)![0];
    facts.notes.push("multipack_total");
  } else if (PACK_COUNT.test(title)) {
    facts.problems.push("multipack");
  } else if (imperial) {
    const amount = number(imperial[1]!);
    const word = imperial[2]!.toLowerCase();
    facts.packSize = word.startsWith("fl")
      ? { value: Math.round(amount * 29.5735), unit: "ml" }
      : {
          value: Math.round(amount * (word === "oz" ? 28.3495 : 453.592)),
          unit: "g",
        };
    facts.statedSize = imperial[0];
    facts.notes.push("size_converted");
  } else {
    const leading = LEADING_SIZE.exec(title);
    const stated = [...title.matchAll(ANY_SIZE)];
    const sizes = new Set(
      stated.map((match) => `${number(match[1]!)} ${unitOf(match[2]!)}`),
    );
    if (leading) {
      // The size right after the brand counts where a name states more.
      facts.packSize = {
        value: number(leading[1]!),
        unit: unitOf(leading[2]!),
      };
      facts.statedSize = stated[0]![0];
      title = leading[3]!.trim();
    } else if (sizes.size === 1) {
      const only = stated[0]!;
      facts.packSize = { value: number(only[1]!), unit: unitOf(only[2]!) };
      facts.statedSize = only[0];
    } else if (sizes.size > 1) {
      facts.problems.push("size_ambiguous");
    } else {
      // Nothing is made up: no weight and no volume.
      facts.soldByPiece = true;
      facts.notes.push("sold_by_piece");
    }
  }
  facts.title = title || name;
  return facts;
}

/** What a name says: the brand before the colon, its size, the rest. */
function readName(db: Db, name: string, unit: string): NameFacts {
  const colon = name.indexOf(":");
  const prefix = colon > 0 ? name.slice(0, colon).trim() : null;
  const size = readSize(name, unit);
  // The settings say which brand a prefix stands for; an empty name: no brand.
  let brand = prefix;
  if (prefix) {
    const known = db.supplySettings.brands.find(
      (entry) => nameKey(entry.prefix) === nameKey(prefix),
    );
    if (known) brand = known.name === "" ? null : known.name;
  }
  const hints = HINT_WORDS.filter(([, words]) => words.test(name)).map(
    ([hint]) => hint,
  );
  if (size.perKilogram) hints.push("per_kilogram");
  return { ...size, brand, hints };
}

/** The pack a line without a size gets when it becomes a product: one piece. */
const PIECE: Pack = { value: 1, unit: "pcs" };

interface ReadRow {
  /** 1 for the first data row. */
  row: number;
  supplierSku: string;
  name: string;
  quantity: number;
  unit: string;
  /**
   * Cents with up to four decimals: the file's, or the one the admin
   * typed where the file states none. `null` when there is neither.
   */
  cost: number | null;
  /** The file states no buying price: `cost` is what was typed, if anything. */
  costMissing: boolean;
  /** `cost` was typed with this upload. */
  costTyped: boolean;
  vatRate: number | null;
  barcodeCell: string;
  error: string | null;
}

function readRow(raw: Row, row: number): ReadRow {
  const supplierSku = cellOf(raw, "sku").toUpperCase();
  let name = cellOf(raw, "product");
  const prefix = `[${supplierSku}]`;
  if (supplierSku && name.toUpperCase().startsWith(prefix)) {
    name = name.slice(prefix.length).trim();
  }
  const onHand = cellOf(raw, "on_hand");
  const quantity =
    onHand === "" ? Number.NaN : Number(onHand.replace(",", "."));
  const costText = cellOf(raw, "cost_eur");
  const costEuros =
    costText === "" ? Number.NaN : Number(costText.replace(",", "."));
  const cost =
    Number.isFinite(costEuros) && costEuros > 0
      ? Math.round(costEuros * 100 * 10_000) / 10_000
      : null;
  const vat = /(\d+(?:[.,]\d+)?)/.exec(cellOf(raw, "vat_rate_pct"));
  const vatRate = vat
    ? Math.round(Number(vat[1]!.replace(",", ".")) * 100)
    : null;
  const error =
    supplierSku === ""
      ? "sku: is required"
      : supplierSku.length > SUPPLIER_SKU_MAX
        ? `sku: is longer than ${SUPPLIER_SKU_MAX} characters`
        : name === ""
          ? "product: is required"
          : !Number.isFinite(quantity)
            ? "on_hand: is not a number"
            : null;
  return {
    row,
    supplierSku,
    name,
    quantity,
    unit: cellOf(raw, "unit") || "Units",
    cost,
    costMissing: cost === null,
    costTyped: false,
    vatRate,
    barcodeCell: cellOf(raw, "barcode"),
    error,
  };
}

// --- Lines -------------------------------------------------------------------------

const SIZE_PROBLEMS = [
  "multipack",
  "size_ambiguous",
  "weight_mismatch",
  "uom_unknown",
];
/** Decisions that do not keep "create as draft" from working. */
const DECISIONS = [
  "possible_rename",
  "duplicate_name",
  "product_removed",
  "conflict",
];

/** What a line says with the admin's additions laid over it. */
function factsOf(item: SupplierItemRecord) {
  const added = item.overrides ?? {};
  const size = readSize(item.name, item.unitOfMeasure);
  const piece = size.soldByPiece && !added.packSize && !item.packSize;
  const packSize = added.packSize ?? item.packSize ?? (piece ? PIECE : null);
  const cost = item.cost ?? added.cost ?? null;
  const vatRate = item.vatRate ?? added.vatRate ?? null;
  const problems = item.problems.filter((problem) => {
    if (SIZE_PROBLEMS.includes(problem)) return !added.packSize;
    if (problem === "no_cost") return cost === null;
    if (problem === "no_vat") return vatRate === null;
    return true;
  });
  return {
    brand: added.brand ?? item.brand,
    title: added.title ?? item.title,
    packSize,
    statedSize: size.statedSize,
    piece,
    cost,
    vatRate,
    problems,
  };
}

function variantAt(
  db: Db,
  variantId: string | null,
): { product: ProductRecord; variant: VariantRecord } | null {
  if (!variantId) return null;
  for (const product of db.products) {
    const variant = product.variants.find((entry) => entry.id === variantId);
    if (variant) return { product, variant };
  }
  return null;
}

function itemView(db: Db, item: SupplierItemRecord): SupplierItem {
  const facts = factsOf(item);
  const other = item.renameOf
    ? db.supplierItems.find((entry) => entry.id === item.renameOf)
    : undefined;
  return {
    id: item.id,
    supplierSku: item.supplierSku,
    barcode: item.barcode,
    name: item.name,
    brand: facts.brand,
    title: facts.title,
    packSize: facts.packSize,
    statedSize: facts.statedSize,
    soldByPiece: facts.piece,
    inStock: item.quantity > 0,
    unitOfMeasure: item.unitOfMeasure,
    perKilogram: item.perKilogram,
    cost: facts.cost,
    quantity: item.quantity,
    vatRate: facts.vatRate,
    state: item.state,
    problems: facts.problems,
    hints: item.hints,
    overrides: item.overrides,
    ready:
      item.state === "review" &&
      facts.problems.every((problem) => DECISIONS.includes(problem)),
    renameOf: other
      ? {
          id: other.id,
          supplierSku: other.supplierSku,
          name: other.name,
          productId: other.productId,
          variantId: other.variantId,
          sku: variantAt(db, other.variantId)?.variant.sku ?? null,
        }
      : null,
    productId: item.productId,
    variantId: item.variantId,
    sku: variantAt(db, item.variantId)?.variant.sku ?? null,
    firstSeenAt: item.firstSeenAt,
    lastSeenAt: item.lastSeenAt,
    missingSince: item.missingSince,
  };
}

function itemById(db: Db, id: string): SupplierItemRecord {
  const item = db.supplierItems.find((entry) => entry.id === id);
  if (!item) {
    throw fail(
      404,
      "SUPPLIER_ITEM_NOT_FOUND",
      "No such line of the supplier's file.",
    );
  }
  return item;
}

// --- The plan of an upload -----------------------------------------------------------

/** What an upload marks on a row, and keeps as an entry of one of its lists. */
interface Marks {
  /** An article in stock the shop meets for the first time. */
  isNew: boolean;
  /** The supplier's quantity of the file before (0 or below), where it has some again. */
  backFrom: number | null;
  /** A row in stock for which the file states no buying price. */
  missingCost: boolean;
}

type Step =
  | {
      kind: "update";
      read: ReadRow;
      marks: Marks;
      item: SupplierItemRecord;
      product: ProductRecord;
      variant: VariantRecord;
      stock: number;
      gtin: string | null;
      /** The supplier's new size, where the pack size takes it. */
      packSize: Pack | null;
      /** The line of before took its SKU from this row, by name. */
      adopted: boolean;
      priceChange: [number, number] | null;
    }
  | {
      kind: "create";
      read: ReadRow;
      marks: Marks;
      /** The line that waited under this SKU, if there was one. */
      item: SupplierItemRecord | null;
      facts: NameFacts;
      packSize: Pack;
      cost: number;
      vatRate: number;
      stock: number;
      price: number;
      gtin: string | null;
      /** The product of the shop the pack size joins; `null`: a new draft. */
      product: ProductRecord | null;
      productKey: string;
    }
  | {
      kind: "review";
      read: ReadRow;
      marks: Marks;
      item: SupplierItemRecord | null;
      facts: NameFacts;
      problems: string[];
    }
  | {
      kind: "missing";
      item: SupplierItemRecord;
      product: ProductRecord;
      variant: VariantRecord;
      entered: number | null;
    };

interface Plan {
  steps: Step[];
  report: SupplyReport;
  unansweredIds: string[];
}

interface ImportRequest {
  rows: Row[];
  missingStock: { itemId: string; quantity: number }[];
  buyingPrices: { supplierSku: string; cost: number }[];
  includeOutOfStock: boolean;
}

const productNameOf = (brand: string | null, title: string) =>
  brand ? `${brand} ${title}` : title;

const ALWAYS_LISTED: SupplyReportRow["action"][] = [
  "missing",
  "skipped",
  "error",
];

function planImport(db: Db, request: ImportRequest): Plan {
  const reads = request.rows.map((raw, index) => readRow(raw, index + 1));
  // A buying price the admin typed counts where the file states none.
  const typedCosts = new Map(
    request.buyingPrices.map((entry) => [
      entry.supplierSku.trim().toUpperCase(),
      entry.cost,
    ]),
  );
  for (const read of reads) {
    const typed = read.costMissing
      ? typedCosts.get(read.supplierSku)
      : undefined;
    if (typed === undefined) continue;
    read.cost = typed;
    read.costTyped = true;
  }
  /** Every row that has something to say, in stock or not. */
  const rows: SupplyReportRow[] = [];
  const steps: Step[] = [];
  const blank = {
    itemId: null,
    productId: null,
    variantId: null,
    sku: null,
    changes: {},
    problems: [] as string[],
    notes: [] as string[],
    hints: [] as string[],
    renameOf: null,
  };

  // A SKU that is in the file more than once: none of its rows is read.
  const rowsBySku = new Map<string, number[]>();
  for (const read of reads) {
    if (read.supplierSku === "") continue;
    rowsBySku.set(read.supplierSku, [
      ...(rowsBySku.get(read.supplierSku) ?? []),
      read.row,
    ]);
  }
  const duplicates: SupplyDuplicate[] = [...rowsBySku]
    .filter(([, list]) => list.length > 1)
    .map(([supplierSku, list]) => ({ supplierSku, rows: list }));
  const duplicated = new Set(duplicates.map((entry) => entry.supplierSku));

  // A barcode that two rows of the file state is used for neither.
  const barcodeUses = new Map<string, number>();
  for (const read of reads) {
    const barcode = barcodeOf(read.barcodeCell);
    if (barcode) barcodeUses.set(barcode, (barcodeUses.get(barcode) ?? 0) + 1);
  }
  const takenBarcodes = new Set(
    db.products.flatMap((product) =>
      product.variants.flatMap((variant) =>
        variant.gtin ? [variant.gtin] : [],
      ),
    ),
  );
  /** The barcode a pack size without one would take, and why not. */
  const barcodeFor = (read: ReadRow, notes: string[]): string | null => {
    if (read.barcodeCell === "") return null;
    const barcode = barcodeOf(read.barcodeCell);
    if (!barcode) notes.push("barcode_invalid");
    else if ((barcodeUses.get(barcode) ?? 0) > 1) notes.push("barcode_shared");
    else if (takenBarcodes.has(barcode)) notes.push("barcode_taken");
    else return barcode;
    return null;
  };

  const bySku = new Map(
    db.supplierItems
      .filter((item) => item.supplierSku)
      .map((item) => [item.supplierSku as string, item]),
  );
  // Lines of the files of before, by name; a name several rows carry is
  // taken over by none of them.
  const legacy = new Map(
    db.supplierItems
      .filter((item) => !item.supplierSku && item.state === "linked")
      .map((item) => [nameKey(item.name), item]),
  );
  const nameUses = new Map<string, number>();
  for (const read of reads) {
    if (read.error || duplicated.has(read.supplierSku)) continue;
    if (bySku.has(read.supplierSku)) continue;
    const key = nameKey(read.name);
    nameUses.set(key, (nameUses.get(key) ?? 0) + 1);
  }
  /** Rows that change nothing and have nothing to say: counted, not listed. */
  let quiet = 0;
  /** Rows that are read, with a quantity above zero. */
  let inStock = 0;
  const adoptedIds = new Set<string>();
  const newProducts = new Set<string>();

  for (const read of reads) {
    const available = Number.isFinite(read.quantity) && read.quantity > 0;
    const base = {
      ...blank,
      row: read.row,
      name: read.name,
      supplierStock: Number.isFinite(read.quantity) ? read.quantity : null,
      inStock: available,
      cost: read.cost,
      statedSize: readSize(read.name, read.unit).statedSize,
    };
    const supplierSku = read.supplierSku || null;
    if (read.error) {
      rows.push({
        ...base,
        supplierSku,
        action: "error",
        problems: [read.error],
      });
      continue;
    }
    if (duplicated.has(read.supplierSku)) {
      rows.push({
        ...base,
        supplierSku,
        action: "skipped",
        problems: ["duplicate_sku"],
        duplicateRows: rowsBySku.get(read.supplierSku) ?? [],
      });
      continue;
    }
    if (available) inStock += 1;

    let item = bySku.get(read.supplierSku) ?? null;
    let adopted = false;
    const key = nameKey(read.name);
    if (!item && legacy.has(key)) {
      if ((nameUses.get(key) ?? 0) > 1) {
        const facts = readName(db, read.name, read.unit);
        steps.push({
          kind: "review",
          read,
          // The name is one the shop knows: the article is not new.
          marks: { isNew: false, backFrom: null, missingCost: false },
          item: null,
          facts,
          problems: ["duplicate_name"],
        });
        rows.push({
          ...base,
          supplierSku,
          action: "review",
          problems: ["duplicate_name"],
          hints: facts.hints,
        });
        continue;
      }
      item = legacy.get(key) ?? null;
      adopted = item !== null;
      if (item) adoptedIds.add(item.id);
    }

    const linked =
      item?.state === "linked" ? variantAt(db, item.variantId) : null;
    // A buying price typed with an earlier upload is kept with the line.
    const kept = item?.overrides?.cost ?? null;
    const entered = read.costTyped ? read.cost : kept;
    const marks: Marks = {
      // The shop has no line of this SKU, and none of before has its name.
      isNew: available && item === null,
      // The file before has to have said that there was none.
      backFrom:
        available && item && !item.missingSince && !(item.quantity > 0)
          ? item.quantity
          : null,
      missingCost: available && read.costMissing,
    };
    const marked = {
      ...(marks.isNew ? { isNew: true as const } : {}),
      ...(marks.backFrom !== null
        ? { backInStock: true as const, previousSupplierStock: marks.backFrom }
        : {}),
      ...(marks.missingCost
        ? {
            missingCost: true as const,
            enteredCost: entered,
            currentCost:
              linked && (linked.variant.cost ?? 0) > 0
                ? linked.variant.cost
                : null,
          }
        : {}),
    };

    if (item && linked) {
      const { product, variant } = linked;
      const notes: string[] = [];
      const changes: SupplyRowChanges = {};
      if (adopted) notes.push("sku_assigned");
      const stock = sellableUnits(read.quantity, db.supplySettings.safetyUnits);
      if (stock !== variant.stock.quantity) {
        changes.stock = [variant.stock.quantity, stock];
      }
      // The price typed now or before is the buying price of the row.
      const cost = read.cost ?? kept;
      if (cost === null) notes.push("no_cost");
      else {
        if (read.costMissing) notes.push("cost_entered");
        if (cost !== variant.cost) changes.cost = [variant.cost, cost];
      }
      if (
        read.vatRate !== null &&
        read.vatRate !== (variant.costVatRate ?? null)
      ) {
        changes.costVatRate = [variant.costVatRate ?? null, read.vatRate];
      }
      if (read.vatRate !== null && read.vatRate !== product.vatRate) {
        notes.push("vat_differs");
      }
      let gtin: string | null = null;
      if (variant.gtin) {
        const stated = barcodeOf(read.barcodeCell);
        if (read.barcodeCell !== "" && stated !== variant.gtin) {
          notes.push("barcode_differs");
        }
      } else {
        gtin = barcodeFor(read, notes);
        if (gtin) changes.gtin = [null, gtin];
      }
      const facts = readName(db, read.name, read.unit);
      const own: Pack = {
        value: variant.packSize.value,
        unit: variant.packSize.unit,
      };
      let packSize: Pack | null = null;
      if (facts.packSize && !samePack(facts.packSize, own)) {
        // The pack size follows when it is the one the supplier's name
        // stated until now, the new size is read without any doubt, is of
        // the same kind, and no other pack size of the product has it.
        const follows =
          samePack(item.packSize, own) &&
          facts.notes.length === 0 &&
          !facts.perKilogram &&
          kindOf(facts.packSize.unit) === kindOf(own.unit) &&
          !product.variants.some(
            (other) =>
              other.id !== variant.id &&
              samePack(other.packSize, facts.packSize),
          );
        if (follows) {
          packSize = facts.packSize;
          changes.packSize = [
            packLabel(own.value, own.unit),
            packLabel(packSize.value, packSize.unit),
          ];
          notes.push("size_replaced");
        } else {
          notes.push("size_differs");
        }
      }
      // The supplier's price of the file before, or the buying price the
      // pack size has where the line stated none.
      const priceChange = priceChangeOf(item.cost ?? variant.cost, cost);
      const changed = Object.keys(changes).length > 0;
      steps.push({
        kind: "update",
        read: { ...read, cost },
        marks,
        item,
        product,
        variant,
        stock,
        gtin,
        packSize,
        adopted,
        priceChange,
      });
      // An article that is back is listed also where the safety buffer
      // leaves the stock of the shop at what it was.
      if (
        changed ||
        notes.length > 0 ||
        priceChange ||
        marks.backFrom !== null
      ) {
        rows.push({
          ...base,
          cost,
          supplierSku,
          action: changed ? "update" : "unchanged",
          itemId: item.id,
          productId: product.id,
          variantId: variant.id,
          sku: variant.sku,
          ...marked,
          changes,
          notes,
          hints: item.hints,
          ...(priceChange ? { supplierPriceChange: priceChange } : {}),
        });
      } else {
        // Counted, not listed.
        quiet += 1;
      }
      continue;
    }

    // A line that waits already, or a SKU the shop does not know.
    const facts = readName(db, read.name, read.unit);
    const laid = item?.overrides ?? {};
    // An article without a size is sold by the piece: one piece is its pack.
    const packSize =
      laid.packSize ?? facts.packSize ?? (facts.soldByPiece ? PIECE : null);
    const cost = read.cost ?? laid.cost ?? null;
    const vatRate = read.vatRate ?? laid.vatRate ?? null;
    const brand = laid.brand ?? facts.brand;
    const title = laid.title ?? facts.title;
    const problems = facts.problems.filter(
      (problem) => !(laid.packSize && SIZE_PROBLEMS.includes(problem)),
    );
    if (cost === null) problems.push("no_cost");
    if (vatRate === null) problems.push("no_vat");
    // What the admin has to decide stays with the line.
    for (const flag of item?.problems ?? []) {
      if (
        ["possible_rename", "duplicate_listing", "product_removed"].includes(
          flag,
        )
      ) {
        problems.push(flag);
      }
    }
    const existing = db.products.find(
      (product) =>
        nameKey(product.name.en) === nameKey(productNameOf(brand, title)),
    );
    if (
      packSize &&
      existing?.variants.some((variant) => samePack(variant.packSize, packSize))
    ) {
      problems.push("conflict");
    }
    // What the name says about its size, while the admin has typed none.
    const notes = laid.packSize ? [] : [...facts.notes];
    if (read.costMissing && cost !== null) notes.push("cost_entered");
    if (problems.length > 0 || !packSize || cost === null || vatRate === null) {
      const other = item?.renameOf
        ? db.supplierItems.find((entry) => entry.id === item?.renameOf)
        : undefined;
      steps.push({ kind: "review", read, marks, item, facts, problems });
      rows.push({
        ...base,
        cost,
        supplierSku,
        action: "review",
        itemId: item?.id ?? null,
        ...marked,
        problems,
        notes,
        hints: facts.hints,
        renameOf: other ? { id: other.id, name: other.name } : null,
      });
      continue;
    }
    const gtin = barcodeFor(read, notes);
    const stock = sellableUnits(read.quantity, db.supplySettings.safetyUnits);
    const price = priceFromCost(
      cost,
      existing ? ruleOf(db, existing).rule : db.supplySettings.pricing,
      existing?.vatRate ?? vatRate,
    ).price;
    const productKey = nameKey(productNameOf(brand, title));
    if (!existing) newProducts.add(productKey);
    steps.push({
      kind: "create",
      read,
      marks,
      item,
      facts: { ...facts, brand, title },
      packSize,
      cost,
      vatRate,
      stock,
      price,
      gtin,
      product: existing ?? null,
      productKey,
    });
    rows.push({
      ...base,
      cost,
      supplierSku,
      action: "create",
      itemId: item?.id ?? null,
      productId: existing?.id ?? null,
      ...marked,
      changes: {
        stock: [0, stock],
        price: [0, price],
        ...(gtin ? { gtin: [null, gtin] as [null, string] } : {}),
      },
      notes,
      hints: facts.hints,
    });
  }

  // Every pack size of the shop whose SKU is not in the file. One whose SKU
  // is in the file twice is not asked about: the file says something about
  // it that cannot be read.
  const entered = new Map(
    request.missingStock.map((entry) => [entry.itemId, entry.quantity]),
  );
  const unansweredIds: string[] = [];
  let suppliers = 0;
  for (const item of db.supplierItems) {
    if (item.state !== "linked") continue;
    const linked = variantAt(db, item.variantId);
    if (!linked) continue;
    suppliers += 1;
    if (item.supplierSku && rowsBySku.has(item.supplierSku)) continue;
    if (adoptedIds.has(item.id)) continue;
    const typed = entered.get(item.id) ?? null;
    if (typed === null) unansweredIds.push(item.id);
    const { product, variant } = linked;
    steps.push({ kind: "missing", item, product, variant, entered: typed });
    rows.push({
      ...blank,
      row: null,
      supplierSku: item.supplierSku,
      name: item.name,
      action: "missing",
      itemId: item.id,
      productId: product.id,
      variantId: variant.id,
      sku: variant.sku,
      supplierStock: null,
      inStock: false,
      cost: null,
      statedSize: null,
      changes:
        typed !== null && typed !== variant.stock.quantity
          ? { stock: [variant.stock.quantity, typed] }
          : {},
      hints: item.hints,
      currentStock: variant.stock.quantity,
      enteredStock: typed,
      // The quantity of the last file that had the line, as stated.
      previousSupplierStock: item.quantity,
    });
  }

  // Only what the supplier has in stock is listed. The rest is read and
  // written as every row, and counted.
  const listed = rows.filter(
    (row) =>
      request.includeOutOfStock ||
      row.inStock ||
      ALWAYS_LISTED.includes(row.action),
  );
  const count = (action: SupplyReportRow["action"]) =>
    rows.filter((row) => row.action === action).length;
  const missing = count("missing");
  const costless = rows.filter((row) => row.missingCost);
  const summary: SupplySummary = {
    rows: reads.length,
    inStock,
    hidden: rows.length - listed.length,
    soldOut: rows.filter(
      (row) =>
        row.action === "update" &&
        !row.inStock &&
        row.changes.stock !== undefined &&
        row.changes.stock[1] === 0,
    ).length,
    newArticles: rows.filter((row) => row.isNew).length,
    backInStock: rows.filter((row) => row.backInStock).length,
    missingCost: costless.length,
    missingCostUnanswered: costless.filter((row) => row.enteredCost === null)
      .length,
    create: count("create"),
    newProducts: newProducts.size,
    update: count("update"),
    unchanged: count("unchanged") + quiet,
    review: count("review"),
    missing,
    missingUnanswered: unansweredIds.length,
    skipped: count("skipped"),
    duplicateSkus: duplicates.length,
    error: count("error"),
    adopted: adoptedIds.size,
    stockChanges: rows.filter(
      (row) => row.action !== "create" && row.changes.stock,
    ).length,
    costChanges: rows.filter((row) => row.changes.cost).length,
    supplierPriceChanges: rows.filter((row) => row.supplierPriceChange).length,
    barcodeChanges: rows.filter(
      (row) => row.action !== "create" && row.changes.gtin,
    ).length,
    sizeChanges: rows.filter((row) => row.changes.packSize).length,
    manyMissing: suppliers >= 20 && missing > suppliers / 2,
  };
  return {
    steps,
    report: {
      summary,
      rows: listed,
      duplicates,
      applied: false,
      importId: null,
    },
    unansweredIds,
  };
}

// --- Writing ------------------------------------------------------------------------

/** The hidden category new drafts go to, created by the first upload that needs it. */
function unsortedCategory(db: Db, now: number): CategoryRecord {
  const found = db.categories.find((entry) => entry.slug.en === "unsorted");
  if (found) return found;
  const category: CategoryRecord = {
    id: newId(now),
    name: { en: "Unsorted", de: "Unsortiert" },
    slug: { en: "unsorted", de: "unsortiert" },
    tagline: null,
    description: null,
    parentId: null,
    sortOrder:
      Math.max(
        -1,
        ...db.categories
          .filter((entry) => entry.parentId === null)
          .map((entry) => entry.sortOrder),
      ) + 1,
    isVisible: false,
    listingView: "variants_by_size",
    image: null,
    nonFood: false,
    pricing: null,
    seo: null,
    createdAt: iso(now),
    updatedAt: iso(now),
  };
  db.categories.push(category);
  return category;
}

function freeSlug(db: Db, name: string): string {
  const base = slugify(name) || "product";
  let slug = base;
  for (let n = 2; db.products.some((entry) => entry.slug.en === slug); n += 1) {
    slug = `${base}-${n}`;
  }
  return slug;
}

/** A draft in "Unsorted", without a pack size yet. */
function draftProduct(
  db: Db,
  brand: string | null,
  title: string,
  vatRate: number,
  now: number,
): ProductRecord {
  const category = unsortedCategory(db, now);
  const name = productNameOf(brand, title);
  const product: ProductRecord = {
    id: newId(now),
    name: { en: name, de: null },
    slug: { en: freeSlug(db, name), de: null },
    brand,
    vatRate,
    status: "draft",
    isAvailable: true,
    isFeatured: false,
    sortOrder: nextProductPosition(db, category.id),
    subtitle: null,
    shortDescription: null,
    description: null,
    highlights: null,
    uses: null,
    categoryId: category.id,
    minOrderQuantity: 1,
    maxOrderQuantity: null,
    storageType: "ambient",
    variants: [],
    food: null,
    tags: [],
    searchKeywords: [],
    seo: null,
    pricing: null,
    publishedAt: null,
    createdAt: iso(now),
    updatedAt: iso(now),
  };
  db.products.push(product);
  return product;
}

/** The pack size a complete line becomes: `auto`, with the price its buying price gives. */
function draftVariant(
  db: Db,
  product: ProductRecord,
  input: {
    packSize: { value: number; unit: PackUnit };
    cost: number;
    vatRate: number;
    price: number;
    gtin: string | null;
    supplierSku: string | null;
    stock: number;
  },
  adminId: string,
  now: number,
): VariantRecord {
  const variant = createVariant(
    db,
    product,
    {
      packSize: input.packSize,
      regularPrice: Math.max(1, input.price),
      cost: input.cost,
      costVatRate: input.vatRate,
      priceMode: "auto",
      gtin: input.gtin,
    },
    adminId,
    now,
  );
  variant.supplierSku = input.supplierSku;
  if (input.stock > 0) {
    recordMovement(
      db,
      product,
      variant,
      "import",
      input.stock,
      { adminId, note: "Supplier's file" },
      now,
    );
  }
  return variant;
}

function listPriceChange(
  db: Db,
  input: {
    importId: string | null;
    item: SupplierItemRecord;
    product: ProductRecord;
    variant: VariantRecord;
    change: [number, number];
  },
  now: number,
): void {
  db.supplierPriceChanges.push({
    id: newId(now),
    createdAt: iso(now),
    importId: input.importId,
    supplierSku: input.item.supplierSku,
    supplierName: input.item.name,
    productId: input.product.id,
    variantId: input.variant.id,
    sku: input.variant.sku,
    oldCost: input.change[0],
    newCost: input.change[1],
    status: "pending",
    statusChangedAt: null,
    statusChangedBy: null,
  });
}

function newItem(
  read: ReadRow,
  facts: NameFacts,
  state: SupplierItemRecord["state"],
  problems: string[],
  now: number,
): SupplierItemRecord {
  return {
    id: newId(now + read.row),
    supplierSku: read.supplierSku,
    barcode: read.barcodeCell || null,
    name: read.name,
    brand: facts.brand,
    title: facts.title,
    packSize: facts.packSize,
    unitOfMeasure: read.unit,
    perKilogram: facts.perKilogram,
    // What the file states; a price that was typed is the admin's addition.
    cost: read.costMissing ? null : read.cost,
    quantity: read.quantity,
    vatRate: read.vatRate,
    state,
    problems,
    hints: facts.hints,
    overrides:
      read.costTyped && read.cost !== null ? { cost: read.cost } : null,
    renameOf: null,
    productId: null,
    variantId: null,
    firstSeenAt: iso(now),
    lastSeenAt: iso(now),
    missingSince: null,
  };
}

/** What a line remembers of the row it stood in. */
function remember(item: SupplierItemRecord, read: ReadRow, now: number): void {
  item.supplierSku = read.supplierSku;
  item.name = read.name;
  item.barcode = read.barcodeCell || null;
  item.quantity = read.quantity;
  item.cost = read.costMissing ? null : read.cost;
  // A price typed with the upload is kept for the files to come.
  if (read.costTyped && read.cost !== null) {
    item.overrides = { ...item.overrides, cost: read.cost };
  }
  item.vatRate = read.vatRate;
  item.unitOfMeasure = read.unit;
  item.lastSeenAt = iso(now);
  item.missingSince = null;
}

function applyImport(
  db: Db,
  plan: Plan,
  fileName: string | null,
  adminId: string,
  now: number,
): SupplierImportRecord {
  const record: SupplierImportRecord = {
    id: newId(now),
    fileName,
    rows: plan.report.summary.rows,
    summary: plan.report.summary,
    durationMs: 40 + plan.report.summary.rows,
    adminId,
    createdAt: iso(now),
    revertedAt: null,
    backup: { variants: [], items: structuredClone(db.supplierItems) },
  };
  const backup = record.backup!.variants;
  const drafts = new Map<string, ProductRecord>();
  let found = 0;
  /** Keeps an entry of one of the four lists of the upload, as pending. */
  const list = (
    kind: SupplyTaskKind,
    item: SupplierItemRecord,
    facts: Partial<SupplierImportTaskRecord>,
  ) => {
    found += 1;
    const at = variantAt(db, item.variantId);
    db.supplierImportTasks.push({
      id: newId(now + found),
      createdAt: iso(now),
      importId: record.id,
      kind,
      itemId: item.id,
      supplierSku: item.supplierSku,
      supplierName: item.name,
      productId: at?.product.id ?? null,
      variantId: at?.variant.id ?? null,
      sku: at?.variant.sku ?? null,
      supplierStock: null,
      previousSupplierStock: null,
      cost: null,
      shopStock: null,
      enteredStock: null,
      status: "pending",
      statusChangedAt: null,
      statusChangedBy: null,
      ...facts,
    });
  };
  /** The marks of a row as entries: new, back in stock, without a buying price. */
  const listMarks = (item: SupplierItemRecord, read: ReadRow, marks: Marks) => {
    if (marks.isNew) {
      list("new_product", item, {
        supplierStock: read.quantity,
        cost: read.cost,
      });
    }
    if (marks.backFrom !== null) {
      list("back_in_stock", item, {
        supplierStock: read.quantity,
        previousSupplierStock: marks.backFrom,
        cost: read.cost,
      });
    }
    if (marks.missingCost) {
      list("missing_buying_price", item, {
        supplierStock: read.quantity,
        // The price typed with this upload; none: nothing was typed.
        cost: read.costTyped ? read.cost : null,
      });
    }
  };

  for (const step of plan.steps) {
    if (step.kind === "update") {
      const { read, item, product, variant } = step;
      const kept: VariantBackup = {
        productId: product.id,
        variantId: variant.id,
        stockDelta: step.stock - variant.stock.quantity,
        cost: null,
        costVatRate: null,
        gtin: null,
        supplierSku: null,
        packSize: null,
      };
      if (kept.stockDelta !== 0) {
        recordMovement(
          db,
          product,
          variant,
          "import",
          kept.stockDelta,
          { adminId, note: "Supplier's file" },
          now,
        );
      }
      // The buying price, never the selling price: a calculated price stays
      // as it is until the admin brings it up to date.
      if (read.cost !== null && read.cost !== variant.cost) {
        kept.cost = [variant.cost, read.cost];
        variant.cost = read.cost;
      }
      if (
        read.vatRate !== null &&
        read.vatRate !== (variant.costVatRate ?? null)
      ) {
        kept.costVatRate = [variant.costVatRate ?? null, read.vatRate];
        variant.costVatRate = read.vatRate;
      }
      if (step.gtin) {
        kept.gtin = [variant.gtin, step.gtin];
        variant.gtin = step.gtin;
      }
      if ((variant.supplierSku ?? null) !== read.supplierSku) {
        kept.supplierSku = [variant.supplierSku ?? null, read.supplierSku];
        variant.supplierSku = read.supplierSku;
      }
      // The supplier's new size: the pack changes, and nothing else of the
      // pack size does. Its id, article number and prices stay.
      if (step.packSize) {
        kept.packSize = [
          { value: variant.packSize.value, unit: variant.packSize.unit },
          step.packSize,
        ];
        variant.packSize = {
          ...step.packSize,
          label: packLabel(step.packSize.value, step.packSize.unit),
        };
        item.packSize = step.packSize;
      }
      product.updatedAt = iso(now);
      backup.push(kept);
      if (step.priceChange) {
        listPriceChange(
          db,
          {
            importId: record.id,
            item,
            product,
            variant,
            change: step.priceChange,
          },
          now,
        );
      }
      remember(item, read, now);
      listMarks(item, read, step.marks);
    } else if (step.kind === "create") {
      const product =
        step.product ??
        drafts.get(step.productKey) ??
        draftProduct(db, step.facts.brand, step.facts.title, step.vatRate, now);
      drafts.set(step.productKey, product);
      const variant = draftVariant(
        db,
        product,
        {
          packSize: step.packSize,
          cost: step.cost,
          vatRate: step.vatRate,
          price: step.price,
          gtin: step.gtin,
          supplierSku: step.read.supplierSku,
          stock: step.stock,
        },
        adminId,
        now,
      );
      // The line that waited under this SKU is the line of the pack size now.
      const item =
        step.item ?? newItem(step.read, step.facts, "linked", [], now);
      if (step.item) {
        remember(item, step.read, now);
        item.state = "linked";
        item.problems = [];
        item.renameOf = null;
      } else db.supplierItems.push(item);
      item.productId = product.id;
      item.variantId = variant.id;
      listMarks(item, step.read, step.marks);
    } else if (step.kind === "review") {
      const item =
        step.item ??
        newItem(step.read, step.facts, "review", step.problems, now);
      if (step.item) {
        remember(item, step.read, now);
        item.problems = step.problems;
      } else db.supplierItems.push(item);
      listMarks(item, step.read, step.marks);
    } else {
      const { item, product, variant } = step;
      // Exactly the number typed: the safety buffer is not taken off.
      const delta =
        (step.entered ?? variant.stock.quantity) - variant.stock.quantity;
      if (delta !== 0) {
        recordMovement(
          db,
          product,
          variant,
          "import",
          delta,
          { adminId, note: MISSING_NOTE },
          now,
        );
        backup.push({
          productId: product.id,
          variantId: variant.id,
          stockDelta: delta,
          cost: null,
          costVatRate: null,
          gtin: null,
          supplierSku: null,
          packSize: null,
        });
      }
      list("missing_product", item, {
        supplierStock: item.quantity,
        shopStock: variant.stock.quantity - delta,
        enteredStock: step.entered,
      });
      item.missingSince ??= iso(now);
    }
  }
  // Only the newest upload can be taken back.
  for (const older of db.supplierImports) older.backup = null;
  db.supplierImports.push(record);
  return record;
}

function revertImport(
  db: Db,
  record: SupplierImportRecord,
  adminId: string,
  now: number,
) {
  const backup = record.backup!;
  let stock = 0;
  let costs = 0;
  let sizes = 0;
  for (const kept of backup.variants) {
    const at = variantAt(db, kept.variantId);
    if (!at) continue;
    const { product, variant } = at;
    if (kept.stockDelta !== 0) {
      // What was sold since stays sold; never below 0.
      const back = Math.max(-variant.stock.quantity, -kept.stockDelta);
      if (back !== 0) {
        recordMovement(
          db,
          product,
          variant,
          "adjustment",
          back,
          { adminId, note: "Supplier's file taken back" },
          now,
        );
      }
      stock += 1;
    }
    // Each only if it is still what the upload made it.
    if (kept.cost && variant.cost === kept.cost[1]) {
      variant.cost = kept.cost[0];
      costs += 1;
    }
    if (
      kept.costVatRate &&
      (variant.costVatRate ?? null) === kept.costVatRate[1]
    ) {
      variant.costVatRate = kept.costVatRate[0];
    }
    if (kept.gtin && variant.gtin === kept.gtin[1]) variant.gtin = kept.gtin[0];
    if (
      kept.supplierSku &&
      (variant.supplierSku ?? null) === kept.supplierSku[1]
    ) {
      variant.supplierSku = kept.supplierSku[0];
    }
    // The size of before, if it still has the size the upload gave it.
    if (kept.packSize && samePack(variant.packSize, kept.packSize[1])) {
      const was = kept.packSize[0];
      variant.packSize = { ...was, label: packLabel(was.value, was.unit) };
      sizes += 1;
    }
  }
  const before = new Map(backup.items.map((item) => [item.id, item]));
  let lines = 0;
  let linesKept = 0;
  let linesRemoved = 0;
  const next: SupplierItemRecord[] = [];
  for (const item of db.supplierItems) {
    const was = before.get(item.id);
    if (was) {
      if (was.variantId === item.variantId) {
        next.push(was);
        lines += 1;
      } else {
        next.push(item);
        linesKept += 1;
      }
    } else if (item.state === "review" && !item.overrides) {
      linesRemoved += 1;
    } else {
      // A draft the upload made of it: removing it is the admin's decision.
      next.push(item);
      linesKept += 1;
    }
  }
  db.supplierItems = next;
  const kept = db.supplierPriceChanges.filter(
    (entry) => entry.importId !== record.id,
  );
  const priceChangesRemoved = db.supplierPriceChanges.length - kept.length;
  db.supplierPriceChanges = kept;
  // Its lists go with it, whatever their status.
  const tasks = db.supplierImportTasks.filter(
    (entry) => entry.importId !== record.id,
  );
  const tasksRemoved = db.supplierImportTasks.length - tasks.length;
  db.supplierImportTasks = tasks;
  record.revertedAt = iso(now);
  record.backup = null;
  return {
    importId: record.id,
    stock,
    costs,
    sizes,
    priceChangesRemoved,
    tasksRemoved,
    lines,
    linesKept,
    linesRemoved,
  };
}

// --- Views ----------------------------------------------------------------------------

function importView(
  db: Db,
  record: SupplierImportRecord,
  index: number,
): SupplyImport {
  const admin = db.admins.find((entry) => entry.id === record.adminId);
  return {
    id: record.id,
    fileName: record.fileName,
    rows: record.rows,
    summary: record.summary,
    durationMs: record.durationMs,
    admin: admin ? { id: admin.id, name: admin.name } : null,
    createdAt: record.createdAt,
    revertedAt: record.revertedAt,
    revertible: index === 0 && !record.revertedAt && record.backup !== null,
    tasks: taskCounts(
      db.supplierImportTasks.filter((entry) => entry.importId === record.id),
    ),
  };
}

function taskCounts(records: SupplierImportTaskRecord[]): SupplyTaskCounts {
  return {
    pending: records.filter((entry) => entry.status === "pending").length,
    completed: records.filter((entry) => entry.status === "completed").length,
  };
}

/** An entry as the upload found it, with the product its line is now. */
function taskView(db: Db, record: SupplierImportTaskRecord): SupplyTask {
  const line = db.supplierItems.find((entry) => entry.id === record.itemId);
  const at = variantAt(db, line?.variantId ?? record.variantId);
  const upload = db.supplierImports.find(
    (entry) => entry.id === record.importId,
  );
  const by = record.statusChangedBy
    ? db.admins.find((entry) => entry.id === record.statusChangedBy)
    : undefined;
  return {
    id: record.id,
    kind: record.kind,
    detectedAt: record.createdAt,
    importId: record.importId,
    fileName: upload?.fileName ?? null,
    itemId: record.itemId,
    supplierSku: record.supplierSku,
    supplierName: record.supplierName,
    lineState: line?.state ?? null,
    productId: at?.product.id ?? null,
    variantId: at?.variant.id ?? null,
    productExists: at !== null,
    productName: at?.product.name ?? null,
    productStatus: at?.product.status ?? null,
    sku: at?.variant.sku ?? record.sku,
    packSize: at
      ? {
          value: at.variant.packSize.value,
          unit: at.variant.packSize.unit,
          label: packLabel(at.variant.packSize.value, at.variant.packSize.unit),
        }
      : null,
    supplierStock: record.supplierStock,
    previousSupplierStock: record.previousSupplierStock,
    cost: record.cost,
    shopStock: record.shopStock,
    enteredStock: record.enteredStock,
    currentStock: at ? at.variant.stock.quantity : null,
    currentCost: at && (at.variant.cost ?? 0) > 0 ? at.variant.cost : null,
    status: record.status,
    statusChangedAt: record.statusChangedAt,
    statusChangedBy: by ? { id: by.id, name: by.name } : null,
  };
}

function priceChangeView(
  db: Db,
  record: SupplierPriceChangeRecord,
): SupplierPriceChange {
  const at = variantAt(db, record.variantId);
  const upload = record.importId
    ? db.supplierImports.find((entry) => entry.id === record.importId)
    : undefined;
  const by = record.statusChangedBy
    ? db.admins.find((entry) => entry.id === record.statusChangedBy)
    : undefined;
  return {
    id: record.id,
    detectedAt: record.createdAt,
    importId: record.importId,
    fileName: upload?.fileName ?? null,
    supplierSku: record.supplierSku,
    supplierName: record.supplierName,
    productId: record.productId,
    variantId: record.variantId,
    productExists: at !== null,
    productName: at?.product.name ?? null,
    productStatus: at?.product.status ?? null,
    sku: at?.variant.sku ?? record.sku,
    packSize: at
      ? {
          value: at.variant.packSize.value,
          unit: at.variant.packSize.unit,
          label: packLabel(at.variant.packSize.value, at.variant.packSize.unit),
        }
      : null,
    oldCost: record.oldCost,
    newCost: record.newCost,
    difference: record.newCost - record.oldCost,
    status: record.status,
    statusChangedAt: record.statusChangedAt,
    statusChangedBy: by ? { id: by.id, name: by.name } : null,
  };
}

// --- Requests --------------------------------------------------------------------------

const importBody = z.strictObject({
  rows: z.array(z.record(z.string(), z.unknown())).max(MAX_ROWS),
  fileName: z.string().max(200).optional(),
  missingStock: z
    .array(
      z.strictObject({
        itemId: zId,
        quantity: z.number().int().min(0).max(1_000_000),
      }),
    )
    .max(MAX_ROWS)
    .optional(),
  buyingPrices: z
    .array(
      z.strictObject({
        supplierSku: z.string().min(1).max(SUPPLIER_SKU_MAX),
        // Cents without VAT: above 0, with up to four decimals.
        cost: z
          .number()
          .min(0.0001)
          .max(10_000_000)
          .refine((cost) => Number.isInteger(Math.round(cost * 1e6) / 100)),
      }),
    )
    .max(MAX_ROWS)
    .optional(),
  includeOutOfStock: z.boolean().optional(),
});

const itemPatch = z.strictObject({
  brand: z.string().max(80).nullish(),
  title: z.string().min(1).max(200).nullish(),
  packSize: z
    .strictObject({
      value: z.number().min(0.001).max(1_000_000),
      unit: z.enum(PACK_UNITS),
    })
    .nullish(),
  cost: z.number().min(0.0001).max(10_000_000).nullish(),
  vatRate: z.number().int().min(0).max(10_000).nullish(),
});

const resolveBody = z.strictObject({
  as: z.enum(["new", "same"]),
  variantId: zId.optional(),
});

const statusBody = z.strictObject({
  status: z.enum(["pending", "completed"]),
});

const TASK_KINDS = [
  "new_product",
  "back_in_stock",
  "missing_product",
  "missing_buying_price",
] as const;

function readImport(db: Db, input: z.output<typeof importBody>): Plan {
  const missingColumns = missingColumnsOf(input.rows);
  if (missingColumns.length > 0) {
    throw fail(
      400,
      "SUPPLY_FILE_FORMAT",
      `The file is not the supplier's file: it has no column ${missingColumns.join(", ")}.`,
      { missingColumns, requiredColumns: [...REQUIRED_COLUMNS] },
    );
  }
  return planImport(db, {
    rows: input.rows,
    missingStock: input.missingStock ?? [],
    buyingPrices: input.buyingPrices ?? [],
    includeOutOfStock: input.includeOutOfStock === true,
  });
}

const containsText = (q: string | undefined, texts: (string | null)[]) =>
  !q ||
  texts.some((text) => text?.toLowerCase().includes(q.toLowerCase()) ?? false);

export function registerSupplyImport(router: Router): void {
  const base = "/v1/admin/supply";

  router.post(
    `${base}/import/preview`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(importBody);
      return json(readImport(ctx.db, input).report);
    },
  );

  router.post(
    `${base}/import`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(importBody);
      const plan = readImport(ctx.db, input);
      if (plan.unansweredIds.length > 0) {
        throw fail(
          409,
          "SUPPLY_MISSING_STOCK_REQUIRED",
          "Pack sizes the file lacks have no stock typed for them.",
          {
            missing: plan.report.summary.missing,
            unanswered: plan.unansweredIds.length,
            itemIds: plan.unansweredIds.slice(0, 100),
          },
        );
      }
      const record = applyImport(
        ctx.db,
        plan,
        input.fileName ?? null,
        ctx.admin.id,
        ctx.now,
      );
      return json({ ...plan.report, applied: true, importId: record.id });
    },
  );

  router.get(`${base}/imports`, { permission: "catalog.read" }, (ctx) => {
    const newest = [...ctx.db.supplierImports]
      .sort((a, b) => (a.id < b.id ? 1 : -1))
      .slice(0, 60);
    return json({
      items: newest.map((record, index) => importView(ctx.db, record, index)),
    });
  });

  router.post(
    `${base}/imports/:id/revert`,
    { permission: "catalog.manage" },
    (ctx) => {
      const newest = [...ctx.db.supplierImports].sort((a, b) =>
        a.id < b.id ? 1 : -1,
      );
      const record = newest.find((entry) => entry.id === ctx.params.id);
      if (!record) {
        throw fail(404, "SUPPLY_IMPORT_NOT_FOUND", "No such upload.");
      }
      if (newest[0] !== record || record.revertedAt || !record.backup) {
        throw fail(
          409,
          "SUPPLY_IMPORT_NOT_REVERTIBLE",
          "Only the newest upload can be taken back, and only once.",
        );
      }
      return json(revertImport(ctx.db, record, ctx.admin.id, ctx.now));
    },
  );

  router.get(`${base}/price-changes`, { permission: "catalog.read" }, (ctx) => {
    const status = enumParam(ctx.query, "status", ["pending", "completed"]);
    const importId = idParam(ctx.query, "importId");
    const q = searchParam(ctx.query);
    const all = ctx.db.supplierPriceChanges;
    const rows = all.filter(
      (entry) =>
        (!status || entry.status === status) &&
        (!importId || entry.importId === importId) &&
        containsText(q, [
          entry.supplierSku,
          entry.supplierName,
          variantAt(ctx.db, entry.variantId)?.variant.sku ?? entry.sku,
        ]),
    );
    const page = cursorPage(rows, ctx.query);
    return json({
      items: page.items.map((entry) => priceChangeView(ctx.db, entry)),
      nextCursor: page.nextCursor,
      counts: {
        pending: all.filter((entry) => entry.status === "pending").length,
        completed: all.filter((entry) => entry.status === "completed").length,
      },
    });
  });

  router.patch(
    `${base}/price-changes/:id`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(statusBody);
      const entry = ctx.db.supplierPriceChanges.find(
        (candidate) => candidate.id === ctx.params.id,
      );
      if (!entry) {
        throw fail(
          404,
          "SUPPLY_PRICE_CHANGE_NOT_FOUND",
          "No such change of the supplier's price.",
        );
      }
      // The status, the time and the admin: no price is read or written.
      entry.status = input.status;
      entry.statusChangedAt = iso(ctx.now);
      entry.statusChangedBy = ctx.admin.id;
      return json(priceChangeView(ctx.db, entry));
    },
  );

  router.get(`${base}/tasks`, { permission: "catalog.read" }, (ctx) => {
    const kind = enumParam(ctx.query, "kind", TASK_KINDS);
    const status = enumParam(ctx.query, "status", ["pending", "completed"]);
    const importId = idParam(ctx.query, "importId");
    const q = searchParam(ctx.query);
    const scope = ctx.db.supplierImportTasks.filter(
      (entry) => !importId || entry.importId === importId,
    );
    const rows = scope.filter(
      (entry) =>
        (!kind || entry.kind === kind) &&
        (!status || entry.status === status) &&
        containsText(q, [entry.supplierSku, entry.supplierName, entry.sku]),
    );
    const page = cursorPage(rows, ctx.query);
    const of = (one: SupplyTaskKind) =>
      taskCounts(scope.filter((entry) => entry.kind === one));
    return json({
      items: page.items.map((entry) => taskView(ctx.db, entry)),
      nextCursor: page.nextCursor,
      // Of the kind and the upload asked for, whatever status and search say.
      counts: kind ? of(kind) : taskCounts(scope),
      byKind: Object.fromEntries(TASK_KINDS.map((one) => [one, of(one)])),
    });
  });

  router.patch(
    `${base}/tasks/:id`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(statusBody);
      const entry = ctx.db.supplierImportTasks.find(
        (candidate) => candidate.id === ctx.params.id,
      );
      if (!entry) {
        throw fail(
          404,
          "SUPPLY_TASK_NOT_FOUND",
          "No such product of an upload.",
        );
      }
      // The status, the time and the admin: no stock and no price is read
      // or written.
      entry.status = input.status;
      entry.statusChangedAt = iso(ctx.now);
      entry.statusChangedBy = ctx.admin.id;
      return json(taskView(ctx.db, entry));
    },
  );

  router.get(`${base}/items/counts`, { permission: "catalog.read" }, (ctx) => {
    const items = ctx.db.supplierItems;
    const problems: Record<string, number> = {};
    const hints: Record<string, number> = {};
    for (const item of items) {
      if (item.state === "review") {
        for (const problem of factsOf(item).problems) {
          problems[problem] = (problems[problem] ?? 0) + 1;
        }
      }
      for (const hint of item.hints) hints[hint] = (hints[hint] ?? 0) + 1;
    }
    return json({
      review: items.filter((item) => item.state === "review").length,
      reviewInStock: items.filter(
        (item) => item.state === "review" && item.quantity > 0,
      ).length,
      linked: items.filter((item) => item.state === "linked").length,
      missing: items.filter(
        (item) => item.state === "linked" && item.missingSince,
      ).length,
      problems,
      hints,
    });
  });

  router.get(`${base}/items`, { permission: "catalog.read" }, (ctx) => {
    const state = enumParam(ctx.query, "state", [
      "review",
      "linked",
      "missing",
    ]);
    const problem = ctx.query.get("problem")?.trim() || undefined;
    const q = searchParam(ctx.query);
    const inStock = ctx.query.get("inStock") === "true";
    const rows = ctx.db.supplierItems.filter((item) => {
      // The supplier had the article in the last file that had the line.
      if (inStock && !(item.quantity > 0)) return false;
      if (state === "missing") {
        if (item.state !== "linked" || !item.missingSince) return false;
      } else if (state && item.state !== state) return false;
      if (
        problem &&
        !factsOf(item).problems.includes(problem) &&
        !item.hints.includes(problem)
      ) {
        return false;
      }
      return containsText(q, [item.name, item.supplierSku]);
    });
    const page = cursorPage(rows, ctx.query);
    return json({
      items: page.items.map((item) => itemView(ctx.db, item)),
      nextCursor: page.nextCursor,
    });
  });

  router.patch(
    `${base}/items/:id`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(itemPatch);
      const item = itemById(ctx.db, ctx.params.id ?? "");
      const overrides: Record<string, unknown> = { ...item.overrides };
      for (const field of [
        "brand",
        "title",
        "packSize",
        "cost",
        "vatRate",
      ] as const) {
        if (!(field in input)) continue;
        const value = input[field];
        if (value === null || value === undefined) delete overrides[field];
        else overrides[field] = value;
      }
      item.overrides =
        Object.keys(overrides).length > 0
          ? (overrides as SupplierItemOverrides)
          : null;
      return json(itemView(ctx.db, item));
    },
  );

  router.post(
    `${base}/items/:id/resolve`,
    { permission: "catalog.manage" },
    async (ctx) => {
      const input = await ctx.body(resolveBody);
      const item = itemById(ctx.db, ctx.params.id ?? "");
      if (item.state === "linked") {
        throw fail(
          409,
          "SUPPLIER_ITEM_LINKED",
          "The line belongs to a pack size already.",
        );
      }
      const facts = factsOf(item);
      if (input.as === "new") {
        const open = facts.problems.filter(
          (problem) => !DECISIONS.includes(problem),
        );
        if (
          open.length > 0 ||
          !facts.packSize ||
          facts.cost === null ||
          facts.vatRate === null
        ) {
          throw fail(
            409,
            "SUPPLIER_ITEM_INCOMPLETE",
            "The line is not complete yet.",
            { problems: open },
          );
        }
        const name = productNameOf(facts.brand, facts.title);
        const product =
          ctx.db.products.find(
            (entry) => nameKey(entry.name.en) === nameKey(name),
          ) ??
          draftProduct(
            ctx.db,
            facts.brand,
            facts.title,
            facts.vatRate,
            ctx.now,
          );
        const barcode = barcodeOf(item.barcode ?? "");
        const taken = ctx.db.products.some((entry) =>
          entry.variants.some((variant) => variant.gtin === barcode),
        );
        const variant = draftVariant(
          ctx.db,
          product,
          {
            packSize: facts.packSize,
            cost: facts.cost,
            vatRate: facts.vatRate,
            price: priceFromCost(
              facts.cost,
              ruleOf(ctx.db, product).rule,
              product.vatRate,
            ).price,
            gtin: barcode && !taken ? barcode : null,
            supplierSku: item.supplierSku,
            stock: sellableUnits(
              item.quantity,
              ctx.db.supplySettings.safetyUnits,
            ),
          },
          ctx.admin.id,
          ctx.now,
        );
        item.productId = product.id;
        item.variantId = variant.id;
      } else {
        const other = item.renameOf
          ? ctx.db.supplierItems.find((entry) => entry.id === item.renameOf)
          : undefined;
        const at = variantAt(
          ctx.db,
          input.variantId ?? other?.variantId ?? null,
        );
        if (!at) {
          throw fail(
            404,
            "PRODUCT_VARIANT_NOT_FOUND",
            "The pack size was not found.",
          );
        }
        const { product, variant } = at;
        // Stock and buying price of the line, never the selling price.
        const stock = sellableUnits(
          item.quantity,
          ctx.db.supplySettings.safetyUnits,
        );
        if (stock !== variant.stock.quantity) {
          recordMovement(
            ctx.db,
            product,
            variant,
            "import",
            stock - variant.stock.quantity,
            { adminId: ctx.admin.id, note: "Supplier's line linked" },
            ctx.now,
          );
        }
        const change = priceChangeOf(variant.cost, facts.cost);
        if (facts.cost !== null) variant.cost = facts.cost;
        if (change) {
          listPriceChange(
            ctx.db,
            { importId: null, item, product, variant, change },
            ctx.now,
          );
        }
        variant.supplierSku = item.supplierSku;
        // The line the pack size followed before waits as a second listing.
        for (const entry of ctx.db.supplierItems) {
          if (entry.id !== item.id && entry.variantId === variant.id) {
            entry.state = "review";
            entry.problems = ["duplicate_listing"];
            entry.renameOf = item.id;
            entry.productId = null;
            entry.variantId = null;
          }
        }
        item.productId = product.id;
        item.variantId = variant.id;
        product.updatedAt = iso(ctx.now);
      }
      item.state = "linked";
      item.problems = [];
      item.renameOf = null;
      return json(itemView(ctx.db, item));
    },
  );
}

// --- Demo data -------------------------------------------------------------------------

const BRAND_PREFIX: Record<string, string> = {
  AliBaba: "AB",
  Britannia: "Britania",
};

/** The supplier's way of writing a pack size of the shop: "TRS: 500g Toor Dal". */
function supplierNameOf(
  product: ProductRecord,
  variant: VariantRecord,
): string {
  const brand = product.brand ?? "";
  const prefix = BRAND_PREFIX[brand] ?? brand;
  const title =
    brand && product.name.en.startsWith(`${brand} `)
      ? product.name.en.slice(brand.length + 1)
      : product.name.en;
  const size = `${variant.packSize.value}${variant.packSize.unit}`;
  return prefix ? `${prefix}: ${size} ${title}` : `${size} ${title}`;
}

/**
 * The lines behind the first pack sizes of the catalogue, a few lines that
 * wait for a decision, three uploads (one taken back), the supplier price
 * changes they found and the lists of the newest one.
 */
export function seedSupply(db: Db, now: number): void {
  const owner = db.admins[0];
  if (!owner) return;
  const linked: SupplierItemRecord[] = [];
  let number = 7000;
  for (const product of db.products.slice(0, 12)) {
    for (const variant of product.variants) {
      if (variant.cost === null) continue;
      number += 1;
      variant.supplierSku = `ID${number}`;
      linked.push({
        id: newId(now - 40 * DAY + number * 1000),
        supplierSku: variant.supplierSku,
        barcode: variant.gtin,
        name: supplierNameOf(product, variant),
        brand: product.brand,
        title: product.name.en,
        packSize: {
          value: variant.packSize.value,
          unit: variant.packSize.unit,
        },
        unitOfMeasure: "Units",
        perKilogram: false,
        cost: variant.cost,
        quantity: variant.stock.quantity + db.supplySettings.safetyUnits,
        vatRate: product.vatRate,
        state: "linked",
        problems: [],
        hints: [],
        overrides: null,
        renameOf: null,
        productId: product.id,
        variantId: variant.id,
        firstSeenAt: iso(now - 40 * DAY),
        lastSeenAt: iso(now - DAY),
        missingSince: null,
      });
    }
  }
  db.supplierItems.push(...linked);

  const waiting = (
    at: number,
    supplierSku: string,
    name: string,
    problems: string[],
    extra: Partial<SupplierItemRecord> = {},
  ): SupplierItemRecord => {
    const facts = readName(db, name, "Units");
    return {
      id: newId(at),
      supplierSku,
      barcode: null,
      name,
      brand: facts.brand,
      title: facts.title,
      packSize: facts.packSize,
      unitOfMeasure: "Units",
      perKilogram: false,
      cost: 99,
      quantity: 10,
      vatRate: 700,
      state: "review",
      problems,
      hints: facts.hints,
      overrides: null,
      renameOf: null,
      productId: null,
      variantId: null,
      firstSeenAt: iso(at),
      lastSeenAt: iso(now - DAY),
      missingSince: null,
      ...extra,
    };
  };
  const first = linked[0];
  const second = linked[1];
  db.supplierItems.push(
    waiting(
      now - 9 * DAY,
      "ID1007",
      "Prestige: Idli Stand For 3 ltr Cooker (12 piece)",
      ["size_ambiguous"],
    ),
    waiting(now - 8 * DAY, "ID1012", "Haldiram: (6er pack) 200g Soan Papdi", [
      "multipack",
    ]),
    waiting(
      now - 7 * DAY,
      "ID1020",
      "Heera: 400g Urad Dal Whole",
      ["no_cost"],
      {
        cost: null,
        barcode: "No Barcode",
      },
    ),
    waiting(
      now - 6 * DAY,
      "ID1031",
      "Kingfisher: 330ml Beer Premium",
      ["no_vat"],
      // The supplier has none at the moment.
      { vatRate: null, quantity: 0 },
    ),
    // No size in the name: sold by the piece once its VAT rate is known.
    waiting(now - 6 * DAY + 1000, "ID1038", "Bakul: Topi", ["no_vat"], {
      vatRate: null,
    }),
    waiting(now - 5 * DAY, "ID1044", "Annam: 1kg Idli Rice", [
      "duplicate_name",
    ]),
    waiting(now - 5 * DAY + 1000, "ID1045", "Annam: 1kg Idli Rice", [
      "duplicate_name",
    ]),
  );
  if (first) {
    db.supplierItems.push(
      waiting(
        now - 4 * DAY,
        "ID1050",
        `${first.name} New`,
        ["possible_rename"],
        { renameOf: first.id, cost: Math.round(first.cost ?? 100) + 12 },
      ),
    );
  }
  if (second) {
    db.supplierItems.push(
      waiting(now - 3 * DAY, "ID1061", second.name, ["duplicate_listing"], {
        renameOf: second.id,
      }),
    );
  }

  const upload = (
    at: number,
    fileName: string,
    summary: Partial<SupplySummary>,
    extra: Partial<SupplierImportRecord> = {},
  ): SupplierImportRecord => ({
    id: newId(at),
    fileName,
    rows: summary.rows ?? 0,
    summary,
    durationMs: 8200,
    adminId: owner.id,
    createdAt: iso(at),
    revertedAt: null,
    backup: null,
    ...extra,
  });
  const day = (offset: number) =>
    new Date(now - offset * DAY).toISOString().slice(0, 10);
  // An upload of before 2027-01-01: its summary has no supplier price changes.
  const old = upload(now - 3 * DAY, `namaste_stock_${day(3)}.csv`, {
    rows: 5402,
    create: 0,
    update: 388,
    unchanged: 4330,
    review: 684,
    error: 0,
  });
  const taken = upload(
    now - 2 * DAY,
    `namaste_stock_${day(2)}.csv`,
    {
      rows: 5588,
      create: 14,
      newProducts: 11,
      update: 402,
      unchanged: 4489,
      review: 681,
      missing: 90,
      missingUnanswered: 0,
      skipped: 2,
      duplicateSkus: 1,
      error: 0,
      adopted: 0,
      stockChanges: 390,
      costChanges: 12,
      supplierPriceChanges: 9,
      barcodeChanges: 3,
      manyMissing: false,
    },
    { revertedAt: iso(now - 2 * DAY + 2 * HOUR) },
  );
  const newest = upload(
    now - DAY,
    `namaste_stock_${day(1)}.csv`,
    {
      rows: 5591,
      create: 3,
      newProducts: 2,
      update: 410,
      unchanged: 4492,
      review: 683,
      missing: 2,
      missingUnanswered: 0,
      skipped: 2,
      duplicateSkus: 1,
      error: 1,
      adopted: 0,
      stockChanges: 396,
      costChanges: 4,
      supplierPriceChanges: 4,
      barcodeChanges: 0,
      inStock: 2661,
      hidden: 2930,
      soldOut: 168,
      newArticles: 4,
      backInStock: 2,
      missingCost: 2,
      missingCostUnanswered: 1,
      sizeChanges: 0,
      manyMissing: false,
    },
    { backup: { variants: [], items: structuredClone(db.supplierItems) } },
  );
  db.supplierImports.push(old, taken, newest);

  const change = (
    at: number,
    item: SupplierItemRecord,
    delta: number,
    extra: Partial<SupplierPriceChangeRecord> = {},
  ): SupplierPriceChangeRecord => {
    const at_ = variantAt(db, item.variantId);
    const cost = Math.round(item.cost ?? 100);
    return {
      id: newId(at),
      createdAt: iso(at),
      importId: newest.id,
      supplierSku: item.supplierSku,
      supplierName: item.name,
      productId: item.productId ?? "",
      variantId: item.variantId ?? "",
      sku: at_?.variant.sku ?? null,
      oldCost: cost - delta,
      newCost: cost,
      status: "pending",
      statusChangedAt: null,
      statusChangedBy: null,
      ...extra,
    };
  };
  const done = {
    importId: old.id,
    status: "completed" as const,
    statusChangedAt: iso(now - 2 * DAY),
    statusChangedBy: owner.id,
  };
  linked.slice(0, 4).forEach((item, index) => {
    db.supplierPriceChanges.push(
      change(now - DAY + index * 1000, item, index % 2 === 0 ? 12 : -7),
    );
  });
  linked.slice(4, 7).forEach((item, index) => {
    db.supplierPriceChanges.push(
      change(now - 3 * DAY + index * 1000, item, 5 + index, done),
    );
  });
  // A decision in the review list, and a product that was deleted since.
  const fifth = linked[7];
  if (fifth) {
    db.supplierPriceChanges.push(
      change(now - 2 * DAY + 5000, fifth, 9, { importId: null }),
    );
  }
  db.supplierPriceChanges.push({
    id: newId(now - 3 * DAY + 9000),
    createdAt: iso(now - 3 * DAY + 9000),
    importId: old.id,
    supplierSku: "ID6990",
    supplierName: "Deep: 340g Mango Pickle Mild",
    productId: newId(now - 90 * DAY),
    variantId: newId(now - 90 * DAY + 1000),
    sku: "RF-00900",
    oldCost: 189,
    newCost: 205,
    status: "pending",
    statusChangedAt: null,
    statusChangedBy: null,
  });

  // The lists of the newest upload: what it found for a person to look at.
  let found = 0;
  const task = (
    kind: SupplierImportTaskRecord["kind"],
    item: Pick<SupplierItemRecord, "id" | "supplierSku" | "name" | "variantId">,
    facts: Partial<SupplierImportTaskRecord>,
  ): void => {
    found += 1;
    const at = variantAt(db, item.variantId);
    db.supplierImportTasks.push({
      id: newId(now - DAY + found * 1000),
      createdAt: iso(now - DAY),
      importId: newest.id,
      kind,
      itemId: item.id,
      supplierSku: item.supplierSku,
      supplierName: item.name,
      productId: at?.product.id ?? null,
      variantId: at?.variant.id ?? null,
      sku: at?.variant.sku ?? null,
      supplierStock: null,
      previousSupplierStock: null,
      cost: null,
      shopStock: null,
      enteredStock: null,
      status: "pending",
      statusChangedAt: null,
      statusChangedBy: null,
      ...facts,
    });
  };
  const line = (supplierSku: string) =>
    db.supplierItems.find((item) => item.supplierSku === supplierSku);
  const costOf = (item: SupplierItemRecord) => Math.round(item.cost ?? 100);
  // New products: two that are drafts by now (one of them dealt with), one
  // that waits in the review list, one whose line is gone.
  linked.slice(8, 10).forEach((item, index) => {
    task("new_product", item, {
      supplierStock: item.quantity,
      cost: costOf(item),
      ...(index === 1
        ? {
            status: "completed",
            statusChangedAt: iso(now - 12 * HOUR),
            statusChangedBy: owner.id,
          }
        : {}),
    });
  });
  const ambiguous = line("ID1007");
  if (ambiguous) {
    task("new_product", ambiguous, { supplierStock: 10, cost: 99 });
  }
  task(
    "new_product",
    {
      id: newId(now - 30 * DAY),
      supplierSku: "ID6995",
      name: "Deep: 200g Khakhra Plain",
      variantId: null,
    },
    { supplierStock: 6, cost: 145 },
  );
  // Back in stock: from none, and from what the supplier writes for less.
  linked.slice(2, 4).forEach((item, index) => {
    task("back_in_stock", item, {
      supplierStock: item.quantity,
      previousSupplierStock: index === 0 ? 0 : -3,
      cost: costOf(item),
    });
  });
  // Missing products: the stock before the upload and the one typed.
  linked.slice(10, 12).forEach((item, index) => {
    const stock = variantAt(db, item.variantId)?.variant.stock.quantity ?? 0;
    task("missing_product", item, {
      supplierStock: item.quantity,
      shopStock: stock + 4 * index,
      enteredStock: stock,
    });
  });
  // Missing buying prices: one typed with the upload, one without an answer.
  const priced = linked[5];
  if (priced) {
    task("missing_buying_price", priced, {
      supplierStock: priced.quantity,
      cost: costOf(priced),
    });
  }
  const unpriced = line("ID1020");
  if (unpriced) {
    task("missing_buying_price", unpriced, { supplierStock: 10, cost: null });
  }
}
