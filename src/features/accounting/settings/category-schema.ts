import { z } from "zod";
import {
  ACCOUNTING_CATEGORY_RULES,
  type AccountingCategory,
  type AccountingCategoryInput,
  type AccountingCategoryUpdate,
  type AccountingClassification,
  type AccountingTreatment,
} from "@/lib/api/types";
import { parseVatRate, rateToInput } from "@/lib/format/money";

// The form of a cost category (38, section 18). The fields are named as
// the API names them, so that a `400 VALIDATION_FAILED` lands on its field.

const RULES = ACCOUNTING_CATEGORY_RULES;

/** A VAT rate in percent that may be left empty (`null`: none is assumed). */
const zOptionalRate = z.string().transform((value, context) => {
  if (value.trim() === "") return null;
  const rate = parseVatRate(value);
  if (rate === null) {
    context.addIssue({
      code: "custom",
      message: "Enter the rate in percent, 0 to 100. Example: 7",
    });
    return z.NEVER;
  }
  return rate;
});

/** One name per line; empty lines do not count. */
const zLines = z.string().transform((value, context) => {
  const names = value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (names.length > RULES.subcategoriesMax) {
    context.addIssue({
      code: "custom",
      message: `At most ${RULES.subcategoriesMax} subcategories at once.`,
    });
    return z.NEVER;
  }
  if (names.some((name) => name.length > RULES.nameMax)) {
    context.addIssue({
      code: "custom",
      message: `Each name has at most ${RULES.nameMax} characters.`,
    });
    return z.NEVER;
  }
  return names;
});

export const categorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(RULES.nameMin, `At least ${RULES.nameMin} characters.`)
    .max(RULES.nameMax, `At most ${RULES.nameMax} characters.`),
  description: z
    .string()
    .trim()
    .max(RULES.descriptionMax, `At most ${RULES.descriptionMax} characters.`),
  classification: z.string().min(1, "Choose what its amounts count as."),
  defaultTreatment: z.string().min(1, "Choose one."),
  defaultVatRate: zOptionalRate,
  accountCode: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || RULES.accountCode.test(value),
      "3 to 10 digits, or empty.",
    ),
  /** Only when a category is created. */
  subcategories: zLines,
});

export type CategoryFormValues = z.input<typeof categorySchema>;
export type CategoryFormOutput = z.output<typeof categorySchema>;

/** A category as the form holds it; a new one starts empty, with the treatment given. */
export function categoryDefaults(
  category: AccountingCategory | undefined,
  firstTreatment: string,
): CategoryFormValues {
  return {
    name: category?.name ?? "",
    description: category?.description ?? "",
    classification: category?.classification ?? "",
    defaultTreatment: category?.defaultTreatment ?? firstTreatment,
    defaultVatRate: rateToInput(category?.defaultVatRate),
    accountCode: category?.accountCode ?? "",
    subcategories: "",
  };
}

/** `POST categories`: what is empty is left out. */
export function toCategoryInput(
  values: CategoryFormOutput,
): AccountingCategoryInput {
  const input: AccountingCategoryInput = {
    name: values.name,
    classification: values.classification as AccountingClassification,
    defaultTreatment: values.defaultTreatment as AccountingTreatment,
  };
  if (values.description !== "") input.description = values.description;
  if (values.defaultVatRate !== null) {
    input.defaultVatRate = values.defaultVatRate;
  }
  if (values.accountCode !== "") input.accountCode = values.accountCode;
  if (values.subcategories.length > 0) {
    input.subcategories = values.subcategories;
  }
  return input;
}

/** `PATCH categories/{id}`: only what differs from the category; empty removes. */
export function toCategoryUpdate(
  values: CategoryFormOutput,
  category: AccountingCategory,
): AccountingCategoryUpdate {
  const update: AccountingCategoryUpdate = {};
  if (values.name !== category.name) update.name = values.name;
  const description = values.description === "" ? null : values.description;
  if (description !== category.description) update.description = description;
  if (values.classification !== category.classification) {
    update.classification = values.classification as AccountingClassification;
  }
  if (values.defaultTreatment !== category.defaultTreatment) {
    update.defaultTreatment = values.defaultTreatment as AccountingTreatment;
  }
  if (values.defaultVatRate !== category.defaultVatRate) {
    update.defaultVatRate = values.defaultVatRate;
  }
  const accountCode = values.accountCode === "" ? null : values.accountCode;
  if (accountCode !== category.accountCode) update.accountCode = accountCode;
  return update;
}

/** What each VAT treatment means (the API's own words, shortened). */
export const TREATMENT_HINT: Record<AccountingTreatment, string> = {
  taxable: "VAT as the invoice states it, deductible in full.",
  zero_rated: "Taxable at 0 %.",
  exempt: "Free of VAT by law.",
  reverse_charge:
    "The supplier charged none; the business owes the VAT itself and deducts it in the same return.",
  non_deductible: "The VAT on the invoice cannot be deducted and is a cost.",
  partially_deductible: "A part of the VAT can be deducted.",
  no_vat: "Outside VAT altogether: wages, taxes, a small trader's invoice.",
};
