import { z } from "zod";
import {
  SEARCH_SYNONYM_RULES as RULES,
  type BuiltInSynonym,
  type SearchSynonym,
  type SearchSynonymInput,
  type SearchSynonymPatch,
} from "@/lib/api/types";

// The rules of the API for a synonym group (39). What a name is made of
// (a letter or a digit) is the API's to judge: it answers
// `SEARCH_SYNONYM_INVALID` and the form shows its reason at the names.

/** The one sentence for every rule on the count and the length of the names. */
export const NAMES_RULE = `A group needs ${RULES.minTerms} to ${RULES.maxTerms} names of ${RULES.termMinLength} to ${RULES.termMaxLength} characters.`;

export const synonymSchema = z.object({
  terms: z
    .array(z.string())
    .min(RULES.minTerms, NAMES_RULE)
    .max(RULES.maxTerms, NAMES_RULE)
    .refine(
      (terms) =>
        terms.every(
          (term) =>
            term.trim().length >= RULES.termMinLength &&
            term.trim().length <= RULES.termMaxLength,
        ),
      NAMES_RULE,
    ),
  note: z
    .string()
    .trim()
    .max(RULES.noteMaxLength, `At most ${RULES.noteMaxLength} characters.`),
  isActive: z.boolean(),
});
export type SynonymFormValues = z.input<typeof synonymSchema>;
export type SynonymFormOutput = z.output<typeof synonymSchema>;

export function synonymDefaults(group?: SearchSynonym): SynonymFormValues {
  return {
    terms: [...(group?.terms ?? [])],
    note: group?.note ?? "",
    isActive: group?.isActive ?? true,
  };
}

export function toSynonymInput(values: SynonymFormOutput): SearchSynonymInput {
  return {
    terms: values.terms,
    ...(values.note ? { note: values.note } : {}),
    isActive: values.isActive,
  };
}

/** Only what changed. An empty note is sent as an empty text: that removes it. */
export function toSynonymPatch(
  values: SynonymFormOutput,
  group: SearchSynonym,
): SearchSynonymPatch {
  const patch: SearchSynonymPatch = {};
  const sameTerms =
    values.terms.length === group.terms.length &&
    values.terms.every((term, index) => term === group.terms[index]);
  if (!sameTerms) patch.terms = values.terms;
  if (values.note !== (group.note ?? "")) patch.note = values.note;
  if (values.isActive !== group.isActive) patch.isActive = values.isActive;
  return patch;
}

/** A name as the lists hold it: lower case, trimmed, single spaces. */
export function plainName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The groups that carry the typed text in one of their names. */
export function matchingGroups<T extends { terms: string[] }>(
  groups: readonly T[],
  typed: string,
): T[] {
  const needle = plainName(typed);
  if (!needle) return [...groups];
  return groups.filter((group) =>
    group.terms.some((term) => term.toLowerCase().includes(needle)),
  );
}

export interface BuiltInHit {
  /** The name as it was typed. */
  name: string;
  /** The other names of the built-in group it stands in. */
  others: string[];
}

/** The typed names that already stand in a built-in group, each with the first group that has it. */
export function builtInHits(
  names: readonly string[],
  builtIn: readonly BuiltInSynonym[],
): BuiltInHit[] {
  const hits: BuiltInHit[] = [];
  for (const name of names) {
    const plain = plainName(name);
    if (!plain) continue;
    const group = builtIn.find((entry) =>
      entry.terms.some((term) => plainName(term) === plain),
    );
    if (!group) continue;
    hits.push({
      name,
      others: group.terms.filter((term) => plainName(term) !== plain),
    });
  }
  return hits;
}
