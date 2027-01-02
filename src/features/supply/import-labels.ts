import type {
  FineCents,
  PackUnit,
  SupplierItem,
  SupplyReportRow,
  VatRate,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";

// The words of the supplier's file (51, 52): what a note, a reason of the
// review list and a hint are called, and how a buying price is written.

/** What never holds a row up and is worth knowing. */
export const NOTE_LABEL: Record<string, string> = {
  sku_assigned: "Matched by name, SKU saved",
  name_changed: "Supplier renamed this article; linked to the existing product",
  size_replaced: "Supplier changed the pack size; ours is updated",
  sold_by_piece: "No pack size stated; sold by the piece",
  multipack_total: "Multipack; pack size is the total content",
  size_converted: "Pack size converted from oz / lb / fl oz",
  cost_entered: "Buying price entered by hand",
  barcode_differs: "Supplier's barcode differs; ours is kept",
  barcode_invalid: "Supplier's barcode is not valid; left empty",
  barcode_shared: "Barcode is used for two rows of the file; left empty",
  barcode_taken: "Barcode belongs to another product; left empty",
  size_differs: "The name states another pack size; ours is kept, please check",
  vat_differs: "VAT of the file differs from the product's VAT; not changed",
  no_cost: "No buying price in the file; the last one is kept",
};

/** Why a line waits for a person. */
export const PROBLEM_LABEL: Record<string, string> = {
  multipack: "Multipack: content of the packs is not clear",
  size_ambiguous: "Several pack sizes in the name",
  weight_mismatch: "Weight does not match the unit",
  uom_unknown: "Unknown unit of measure",
  no_cost: "No buying price",
  no_vat: "No VAT rate",
  duplicate_name: "Name under more than one SKU",
  possible_rename: "May be a new name",
  product_removed: "Product was removed",
  conflict: "Pack size exists already",
  duplicate_listing: "Second listing",
  create_failed: "Could not be created",
  duplicate_sku: "SKU more than once in the file",
};

/** Goods that may need special handling, read from words in the name. */
export const HINT_LABEL: Record<string, string> = {
  alcohol: "Alcohol",
  tobacco: "Tobacco",
  deposit: "Deposit",
  frozen: "Frozen",
  per_kilogram: "Sold per kilogram",
};

const words = (key: string) => {
  const text = key.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export const noteLabel = (note: string) => NOTE_LABEL[note] ?? words(note);
export const problemLabel = (problem: string) =>
  PROBLEM_LABEL[problem] ?? words(problem);
export const hintLabel = (hint: string) => HINT_LABEL[hint] ?? words(hint);

/**
 * The line of the file a row of the report stands in: the header row is
 * line 1, so the first data row (`row: 1`) is line 2.
 */
export const lineInFile = (row: number) => row + 1;

/**
 * A buying price: cents that may have decimals. Whole cents read as every
 * amount of the panel; a finer one keeps up to four decimals of a euro.
 */
export function formatCost(cents: FineCents | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) {
    return "—";
  }
  if (Number.isInteger(cents)) return formatMoney(cents);
  const parts = Math.round(Math.abs(cents) * 100);
  const digits = parts.toString().padStart(5, "0");
  const euros = digits.slice(0, -4).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = digits.slice(-4).replace(/0{1,2}$/, "");
  return `${cents < 0 ? "−" : ""}€${euros}.${fraction}`;
}

/** `700` becomes `7 %`, `1900` becomes `19 %`, `550` becomes `5.5 %`. */
export function formatVat(rate: VatRate | null | undefined): string {
  if (rate === null || rate === undefined) return "—";
  return `${(rate / 100).toLocaleString("en", { maximumFractionDigits: 2 })} %`;
}

/** `100 g`, `1 kg`, `6 pcs`; a dash where a line states none. */
export function formatPack(
  pack: { value: number; unit: PackUnit } | null | undefined,
): string {
  if (!pack) return "—";
  return `${pack.value.toLocaleString("en", { maximumFractionDigits: 3 })} ${pack.unit}`;
}

/** Whether a row of a preview matches what was typed into its search: SKU and name. */
export function matchesRow(
  row: Pick<SupplyReportRow, "supplierSku" | "name" | "sku">,
  search: string,
): boolean {
  const text = search.trim().toLowerCase();
  if (text === "") return true;
  return [row.supplierSku, row.name, row.sku].some((value) =>
    value?.toLowerCase().includes(text),
  );
}

/** What was read from a line: brand, title and pack size, in one line. */
export function readOf(item: SupplierItem): string {
  return [item.brand ?? "No brand", item.title, formatPack(item.packSize)].join(
    " · ",
  );
}

/** A quantity as the supplier stated it: 0, or a negative number where it wrote one. */
export function formatQuantity(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "–";
  }
  return value.toLocaleString("en", { maximumFractionDigits: 3 });
}

/** A buying price of a list: the amount, or a dash where there is none. */
export const costOrDash = (cents: FineCents | null | undefined) =>
  cents === null || cents === undefined ? "–" : formatCost(cents);
