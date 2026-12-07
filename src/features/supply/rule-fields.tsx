"use client";

import {
  useWatch,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from "react-hook-form";
import { UnitField } from "@/components/form/fields";
import { PRICE_RULE_FIELDS, type PriceRuleField } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import {
  RULE_FIELD_LABEL,
  RULE_SOURCE_LABEL,
  parseRulePercent,
  repeatsAbove,
  ruleValueText,
  type ResolvedRule,
} from "./pricing";

/**
 * The two values of the price rule a category, a product or a pack size
 * may set itself (31). Each may stay empty; under an empty field stands
 * the value that counts instead and who sets it.
 */
export function RuleOverrideFields<T extends FieldValues>({
  form,
  names,
  inherited,
  unknown = "Empty: the value of the category or the shop counts.",
  dropsRepeats = false,
  className,
}: {
  form: UseFormReturn<T, unknown, FieldValues>;
  /** The name of each field in the form. */
  names: Record<PriceRuleField, FieldPath<T>>;
  /** What counts for a value left empty; `null` while it is not known. */
  inherited: ResolvedRule | null;
  /** What stands under an empty field while `inherited` is not known. */
  unknown?: string;
  /**
   * The form does not store a value that only repeats the level above (a
   * product, a pack size): the field then says so.
   */
  dropsRepeats?: boolean;
  /** The grid of the two fields; two columns by default. */
  className?: string;
}) {
  const typed: unknown[] = useWatch({
    control: form.control,
    name: PRICE_RULE_FIELDS.map((field) => names[field]),
  });
  const hint = (field: PriceRuleField, index: number) => {
    if (!inherited) return unknown;
    const from = RULE_SOURCE_LABEL[inherited.sources[field]];
    const text = typed[index];
    const value = typeof text === "string" ? parseRulePercent(text) : null;
    return dropsRepeats && repeatsAbove(value, inherited.rule[field])
      ? `The same as ${from}: it is not stored, and the value keeps following.`
      : `Empty: ${ruleValueText(inherited.rule[field])} from ${from}.`;
  };
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2", className)}>
      {PRICE_RULE_FIELDS.map((field, index) => (
        <UnitField
          key={field}
          form={form}
          name={names[field]}
          label={RULE_FIELD_LABEL[field]}
          unit="%"
          decimal
          optional
          placeholder={
            inherited
              ? ruleValueText(inherited.rule[field]).replace(" %", "")
              : ""
          }
          hint={hint(field, index)}
        />
      ))}
    </div>
  );
}
