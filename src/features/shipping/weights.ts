import {
  SHIPPING_LIMITS,
  type Grams,
  type Id,
  type ShippingWeightInput,
  type ShippingWeightList,
  type ShippingWeightRow,
  type ShippingWeightSummary,
  type WeightSort,
  type WeightState,
} from "@/lib/api/types";
import { translated } from "@/lib/format/names";
import {
  formatWeight,
  gramsToInput,
  parseKilograms,
} from "@/lib/format/weight";

// The shipping weights of the catalogue (documentation, 34): the list of
// pack sizes an admin works through, and what was changed in it and is not
// saved yet. A weight is typed in kilograms and sent in whole grams; an
// emptied field removes the weight (`null`).

export const WEIGHT_STATE_LABEL: Record<WeightState, string> = {
  all: "All",
  missing: "Without weight",
  recorded: "With weight",
  overweight: "Heavier than a box",
  separate: "Own parcel",
};

/** The count of a state in `summary`: it covers every pack size under the other filters. */
export function stateCount(
  summary: ShippingWeightSummary,
  state: WeightState,
): number {
  switch (state) {
    case "all":
      return summary.total;
    case "missing":
      return summary.estimated;
    case "recorded":
      return summary.recorded;
    case "overweight":
      return summary.overweight;
    case "separate":
      return summary.separate;
  }
}

export const WEIGHT_SORT_LABEL: Record<Exclude<WeightSort, "name">, string> = {
  sku: "Article number",
  weight_desc: "Heaviest first",
  weight_asc: "Lightest first",
};

/** "Basmati Rice 5 kg": what a row is called in a label or a message. */
export function rowLabel(
  row: Pick<ShippingWeightRow, "name" | "packSize">,
): string {
  return `${translated(row.name)} ${row.packSize.value} ${row.packSize.unit}`;
}

/** "A box may weigh 25 kg and holds 24.5 kg of goods. Without a weight: …" */
export function rulesText(
  list: Pick<ShippingWeightList, "box" | "estimate">,
): string {
  const { box, estimate } = list;
  const holds =
    box.capacity === box.maxWeight
      ? `A box may weigh ${formatWeight(box.maxWeight)}.`
      : `A box may weigh ${formatWeight(box.maxWeight)} and holds ${formatWeight(box.capacity)} of goods.`;
  return `${holds} A pack size without a weight counts with its pack size plus ${estimate.packagingPercent} %, or with ${formatWeight(estimate.defaultWeight)} when it is sold by the piece.`;
}

// --- What was changed and is not saved yet -------------------------------------------

/** What an admin changed in one row. */
export interface WeightEdit {
  /** The weight field as it is typed; `undefined`: not touched. */
  weight?: string;
  /** The "own parcel" mark; `undefined`: not touched. */
  separate?: boolean;
  /** The row as the API has it: a value typed again is no change. */
  saved: Pick<ShippingWeightRow, "shippingWeight" | "shipsSeparately">;
  /** For a message about a row that is not on the page shown. */
  label: string;
}

export type WeightEdits = Readonly<Record<Id, WeightEdit>>;

/** Why a typed weight cannot be saved, or `null`. An empty field removes the weight. */
export function weightProblem(text: string): string | null {
  if (text.trim() === "") return null;
  const grams = parseKilograms(text);
  if (grams === null) {
    return "Kilograms with at most three decimals. Example: 5.1";
  }
  if (grams < 1) {
    return "At least 0.001 kg. Leave the field empty for no weight.";
  }
  if (grams > SHIPPING_LIMITS.weightMax) {
    return `At most ${formatWeight(SHIPPING_LIMITS.weightMax)}.`;
  }
  return null;
}

/**
 * What the API gets for a changed row: only what differs from the row as
 * it is saved. `null` when nothing differs, or while the weight is not one.
 */
export function entryOf(
  variantId: Id,
  edit: WeightEdit,
): ShippingWeightInput | null {
  const entry: ShippingWeightInput = { variantId };
  if (edit.weight !== undefined) {
    if (weightProblem(edit.weight) !== null) return null;
    const grams: Grams | null =
      edit.weight.trim() === "" ? null : parseKilograms(edit.weight);
    if (grams !== edit.saved.shippingWeight) entry.shippingWeight = grams;
  }
  if (
    edit.separate !== undefined &&
    edit.separate !== edit.saved.shipsSeparately
  ) {
    entry.shipsSeparately = edit.separate;
  }
  return "shippingWeight" in entry || "shipsSeparately" in entry ? entry : null;
}

/** The entries to send, and the rows whose weight cannot be saved as typed. */
export function readEdits(edits: WeightEdits): {
  items: ShippingWeightInput[];
  invalid: Id[];
} {
  const items: ShippingWeightInput[] = [];
  const invalid: Id[] = [];
  for (const [variantId, edit] of Object.entries(edits)) {
    if (edit.weight !== undefined && weightProblem(edit.weight) !== null) {
      invalid.push(variantId);
      continue;
    }
    const entry = entryOf(variantId, edit);
    if (entry) items.push(entry);
  }
  return { items, invalid };
}

/**
 * The edits with a change to one row. A field brought back to exactly
 * what is saved is no edit any more, and a row without one is dropped.
 */
export function withEdit(
  edits: WeightEdits,
  row: ShippingWeightRow,
  patch: { weight?: string; separate?: boolean },
): WeightEdits {
  const current = edits[row.variantId];
  const next: WeightEdit = {
    saved: current?.saved ?? {
      shippingWeight: row.shippingWeight,
      shipsSeparately: row.shipsSeparately,
    },
    label: current?.label ?? rowLabel(row),
    weight: "weight" in patch ? patch.weight : current?.weight,
    separate: "separate" in patch ? patch.separate : current?.separate,
  };
  if (next.weight === gramsToInput(next.saved.shippingWeight)) {
    delete next.weight;
  }
  if (next.separate === next.saved.shipsSeparately) delete next.separate;
  const rest = { ...edits };
  if (next.weight === undefined && next.separate === undefined) {
    delete rest[row.variantId];
    return rest;
  }
  rest[row.variantId] = next;
  return rest;
}

/** The edits without the pack sizes named: they no longer exist. */
export function withoutRows(
  edits: WeightEdits,
  variantIds: readonly Id[],
): WeightEdits {
  const gone = new Set(variantIds);
  return Object.fromEntries(
    Object.entries(edits).filter(([variantId]) => !gone.has(variantId)),
  );
}
