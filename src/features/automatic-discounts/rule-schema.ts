import { z } from "zod";
import { hasErrorCode } from "@/lib/api/errors";
import {
  AUTOMATIC_DISCOUNT_RULES,
  type AutomaticDiscount,
  type AutomaticDiscountInput,
  type AutomaticDiscountPatch,
  type Id,
  type PreviewInput,
} from "@/lib/api/types";
import { berlinToIso, toLocalInput } from "@/lib/format/dates";
import { translated } from "@/lib/format/names";

// The rules of the API for an automatic discount (40; section 8 of
// automatic-discounts.md): a name, a whole percentage, what it is for,
// what it leaves out, a period. The form holds text and lists; the schema
// says what is wrong in the admin's words and the converters make what
// the API wants.

const RULES = AUTOMATIC_DISCOUNT_RULES;
const WHOLE = /^\d+$/;

export const SCOPE_NEEDED = "Choose at least one brand or category.";
export const DELETED_PRODUCT = "Deleted product";
export const DELETED_PACK_SIZE = "Deleted pack size";

/** A German date and time as typed, or nothing. */
const moment = z
  .string()
  .refine(
    (value) => value === "" || berlinToIso(value) !== null,
    "Enter a date and a time, or leave it empty.",
  );

/** A product the rule leaves out, with the name its chip shows. */
const excludedProduct = z.object({ id: z.string(), name: z.string() });

/** A pack size the rule leaves out: its product and its label, for the chip. */
const excludedVariant = z.object({
  id: z.string(),
  productId: z.string().nullable(),
  name: z.string(),
  label: z.string(),
});

export type ExcludedProductValue = z.infer<typeof excludedProduct>;
export type ExcludedVariantValue = z.infer<typeof excludedVariant>;

const fields = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name. Customers never see it.")
    .max(RULES.nameMaxLength, `At most ${RULES.nameMaxLength} characters.`),
  /** A whole percent as typed. */
  percent: z.string().trim(),
  brands: z.array(z.string()).max(RULES.scopeMax),
  categoryIds: z.array(z.string()).max(RULES.scopeMax),
  excludedProducts: z.array(excludedProduct).max(RULES.exclusionsMax),
  excludedVariants: z.array(excludedVariant).max(RULES.exclusionsMax),
  startsAt: moment,
  endsAt: moment,
  isActive: z.boolean(),
});

/** What is wrong with a percentage as typed, or `null`. */
export function percentProblem(text: string): string | null {
  const value = text.trim();
  if (value === "") return "Enter the percentage.";
  if (!WHOLE.test(value)) return "Enter a whole percentage. Example: 10";
  const percent = Number(value);
  return percent < RULES.percentMin || percent > RULES.percentMax
    ? `Between ${RULES.percentMin} and ${RULES.percentMax} percent.`
    : null;
}

function check(editing: boolean) {
  return fields.superRefine((values, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    const percent = percentProblem(values.percent);
    if (percent) issue("percent", percent);
    // A rule that exists has a start, and the API keeps it when none is
    // sent: "empty = now" is for a new rule only.
    if (editing && values.startsAt === "") {
      issue("startsAt", "Enter the start: the rule has one already.");
    }
    const start = values.startsAt && berlinToIso(values.startsAt);
    const end = values.endsAt && berlinToIso(values.endsAt);
    if (start && end && Date.parse(end) <= Date.parse(start)) {
      issue("endsAt", "The end must be after the start.");
    }
  });
}

/** A new rule: an empty start means now. */
export const ruleSchema = check(false);
/** A rule that exists: its start stays filled. */
export const ruleEditSchema = check(true);

export type RuleFormValues = z.input<typeof fields>;

export function ruleDefaults(rule?: AutomaticDiscount): RuleFormValues {
  return {
    name: rule?.name ?? "",
    percent: rule ? String(rule.percent) : "",
    brands: rule?.scope.brands ?? [],
    categoryIds: rule?.scope.categories.map((category) => category.id) ?? [],
    excludedProducts:
      rule?.exclusions.products.map((product) => ({
        id: product.id,
        name: translated(product.name) || DELETED_PRODUCT,
      })) ?? [],
    excludedVariants:
      rule?.exclusions.variants.map((variant) => ({
        id: variant.id,
        productId: variant.productId,
        name: translated(variant.name) || DELETED_PRODUCT,
        label: variant.packSize?.label ?? DELETED_PACK_SIZE,
      })) ?? [],
    startsAt: toLocalInput(rule?.startsAt ?? null),
    endsAt: toLocalInput(rule?.endsAt ?? null),
    isActive: rule?.isActive ?? true,
  };
}

/** A rule names at least one category or one brand (`AUTOMATIC_DISCOUNT_INVALID`, `scope`). */
export function hasScope(
  values: Pick<RuleFormValues, "brands" | "categoryIds">,
): boolean {
  return values.brands.length + values.categoryIds.length > 0;
}

/** The checked values as the API counts them. */
interface Complete {
  name: string;
  percent: number;
  categoryIds: Id[];
  brands: string[];
  excludedProductIds: Id[];
  excludedVariantIds: Id[];
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
}

function complete(values: RuleFormValues): Complete {
  return {
    name: values.name.trim(),
    percent: Number(values.percent.trim()),
    categoryIds: values.categoryIds,
    brands: values.brands,
    excludedProductIds: values.excludedProducts.map((product) => product.id),
    excludedVariantIds: values.excludedVariants.map((variant) => variant.id),
    startsAt: values.startsAt ? berlinToIso(values.startsAt) : null,
    endsAt: values.endsAt ? berlinToIso(values.endsAt) : null,
    isActive: values.isActive,
  };
}

/** The same entries, in whatever order: these lists are sets. */
function sameEntries(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry) => b.includes(entry));
}

/** What `POST /automatic-discounts` gets: what is empty is left out. */
export function toRuleInput(values: RuleFormValues): AutomaticDiscountInput {
  const all = complete(values);
  const input: AutomaticDiscountInput = {
    name: all.name,
    percent: all.percent,
    isActive: all.isActive,
  };
  if (all.categoryIds.length > 0) input.categoryIds = all.categoryIds;
  if (all.brands.length > 0) input.brands = all.brands;
  if (all.excludedProductIds.length > 0) {
    input.excludedProductIds = all.excludedProductIds;
  }
  if (all.excludedVariantIds.length > 0) {
    input.excludedVariantIds = all.excludedVariantIds;
  }
  if (all.startsAt) input.startsAt = all.startsAt;
  if (all.endsAt) input.endsAt = all.endsAt;
  return input;
}

/**
 * What `PATCH /automatic-discounts/{id}` gets: only what changed. A list
 * that is sent replaces the stored list, so a changed list goes whole; an
 * emptied end goes as `null`.
 */
export function toRulePatch(
  values: RuleFormValues,
  rule: AutomaticDiscount,
): AutomaticDiscountPatch {
  const next = complete(values);
  const before = complete(ruleDefaults(rule));
  const patch: AutomaticDiscountPatch = {};
  if (next.name !== before.name) patch.name = next.name;
  if (next.percent !== before.percent) patch.percent = next.percent;
  if (!sameEntries(next.categoryIds, before.categoryIds)) {
    patch.categoryIds = next.categoryIds;
  }
  if (!sameEntries(next.brands, before.brands)) patch.brands = next.brands;
  if (!sameEntries(next.excludedProductIds, before.excludedProductIds)) {
    patch.excludedProductIds = next.excludedProductIds;
  }
  if (!sameEntries(next.excludedVariantIds, before.excludedVariantIds)) {
    patch.excludedVariantIds = next.excludedVariantIds;
  }
  if (next.startsAt && next.startsAt !== before.startsAt) {
    patch.startsAt = next.startsAt;
  }
  if (next.endsAt !== before.endsAt) patch.endsAt = next.endsAt;
  if (next.isActive !== before.isActive) patch.isActive = next.isActive;
  return patch;
}

/**
 * What the preview gets of the form as it stands, or `null` while there is
 * nothing to preview: no brand and no category, or no valid percentage.
 */
export function toPreviewInput(
  values: Pick<
    RuleFormValues,
    | "percent"
    | "brands"
    | "categoryIds"
    | "excludedProducts"
    | "excludedVariants"
  >,
  ruleId?: Id,
): PreviewInput | null {
  if (!hasScope(values) || percentProblem(values.percent)) return null;
  return {
    percent: Number(values.percent.trim()),
    categoryIds: values.categoryIds,
    brands: values.brands,
    excludedProductIds: values.excludedProducts.map((product) => product.id),
    excludedVariantIds: values.excludedVariants.map((variant) => variant.id),
    ...(ruleId ? { ruleId } : {}),
  };
}

type RuleField =
  "brands" | "categoryIds" | "excludedProducts" | "excludedVariants" | "endsAt";

/** The field a documented refusal of the API belongs to (`details.field`). */
export function ruleErrorField(error: unknown): RuleField | null {
  if (!hasErrorCode(error, "AUTOMATIC_DISCOUNT_INVALID")) return null;
  switch (error.details?.field) {
    case "scope":
      return "brands";
    case "categoryIds":
      return "categoryIds";
    case "excludedProductIds":
      return "excludedProducts";
    case "excludedVariantIds":
      return "excludedVariants";
    case "endsAt":
      return "endsAt";
    default:
      return null;
  }
}
