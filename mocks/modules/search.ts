// Section 38: the names the search of the shop treats as one.
// docs/reference/backend/search.md, sections 7 and 9.

import { z } from "zod";
import type {
  BuiltInSynonym,
  SearchSynonym,
} from "../../src/lib/api/types/index.ts";
import type { Db } from "../db.ts";
import { fail, json, newId, noContent, readJson } from "../http.ts";
import type { Router } from "../router.ts";
import { DAY, HOUR, iso } from "../time.ts";

export type SearchSynonymRecord = SearchSynonym;

const MIN_TERMS = 2;
const MAX_TERMS = 20;

/**
 * Some of the groups that come with the API. The API has 127; the panel
 * takes the number from the answer, so the demo data holds a few of each
 * kind (pulses, grains, spices, vegetables, the pantry).
 */
export const BUILT_IN_SYNONYMS: readonly (readonly string[])[] = [
  ["chana", "chole", "chickpeas", "chickpea", "kichererbsen", "garbanzo"],
  ["kabuli chana", "white chickpeas", "helle kichererbsen"],
  ["toor", "tur", "tuvar", "arhar", "pigeon peas", "straucherbsen"],
  ["moong", "mung", "green gram", "mungbohnen", "mung beans"],
  ["masoor", "red lentils", "rote linsen"],
  ["rajma", "kidney beans", "kidneybohnen"],
  ["dal", "lentils", "linsen"],
  ["haldi", "turmeric", "kurkuma"],
  ["jeera", "cumin", "kreuzkümmel"],
  ["dhania", "coriander", "koriander"],
  ["bhindi", "bhinda", "okra", "lady finger", "ladyfinger"],
  ["baingan", "ringan", "brinjal", "eggplant", "aubergine", "auberginen"],
  ["ghee", "clarified butter", "butterschmalz"],
];

/** How the search reads a name: its letters and digits, word by word. */
function keyOf(term: string): string {
  return (term.match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
}

/**
 * The names as they are kept: trimmed, in lower case, with single spaces,
 * each once. A name without a letter or digit is refused, and so is a
 * group that is left with fewer than two different names.
 */
export function cleanTerms(terms: string[]): string[] {
  const kept = new Map<string, string>();
  for (const raw of terms) {
    const term = raw.trim().replace(/\s+/g, " ").toLowerCase();
    const key = keyOf(term);
    if (!key) {
      throw fail(
        400,
        "SEARCH_SYNONYM_INVALID",
        `"${raw}" has no letter or digit the search can read.`,
        { term: raw },
      );
    }
    if (!kept.has(key)) kept.set(key, term);
  }
  if (kept.size < MIN_TERMS) {
    throw fail(
      400,
      "SEARCH_SYNONYM_INVALID",
      "A group needs at least two different names.",
    );
  }
  return [...kept.values()];
}

function synonymById(db: Db, id: string): SearchSynonymRecord {
  const found = db.searchSynonyms.find((entry) => entry.id === id);
  if (!found) {
    throw fail(404, "SEARCH_SYNONYM_NOT_FOUND", "Synonym group not found.");
  }
  return found;
}

const zTerms = z.array(z.string().min(2).max(60)).min(MIN_TERMS).max(MAX_TERMS);
const zSynonymInput = z.strictObject({
  terms: zTerms,
  note: z.string().max(200).optional(),
  isActive: z.boolean().optional(),
});
const zSynonymPatch = z.strictObject({
  terms: zTerms.optional(),
  note: z.string().max(200).optional(),
  isActive: z.boolean().optional(),
});

export function registerSearch(router: Router): void {
  const base = "/v1/admin/search/synonyms";
  const read = { permission: "catalog.read" };
  const manage = { permission: "catalog.manage" };

  router.get(base, read, (ctx) => {
    const builtIn: BuiltInSynonym[] = BUILT_IN_SYNONYMS.map((terms) => ({
      terms: [...terms],
    }));
    // The newest first.
    return json({ items: [...ctx.db.searchSynonyms].reverse(), builtIn });
  });

  router.post(base, manage, async (ctx) => {
    const input = await ctx.body(zSynonymInput);
    const record: SearchSynonymRecord = {
      id: newId(ctx.now),
      terms: cleanTerms(input.terms),
      note: input.note ?? null,
      isActive: input.isActive ?? true,
      createdAt: iso(ctx.now),
      updatedAt: iso(ctx.now),
    };
    ctx.db.searchSynonyms.push(record);
    return json({ synonym: record }, 201);
  });

  router.patch(`${base}/:id`, manage, async (ctx) => {
    // An empty note is an instruction here, not a field left out: the
    // strict reading below drops empty texts, so it is looked at first.
    const sent = (await readJson(ctx.request.clone())) as { note?: unknown };
    const clearsNote =
      sent !== null &&
      typeof sent === "object" &&
      typeof sent.note === "string" &&
      sent.note.trim() === "";
    const input = await ctx.body(zSynonymPatch);
    const terms =
      input.terms === undefined ? undefined : cleanTerms(input.terms);
    const record = synonymById(ctx.db, ctx.params.id ?? "");
    if (terms) record.terms = terms;
    if (input.isActive !== undefined) record.isActive = input.isActive;
    if (clearsNote) record.note = null;
    else if (input.note !== undefined) record.note = input.note;
    record.updatedAt = iso(ctx.now);
    return json({ synonym: record });
  });

  router.delete(`${base}/:id`, manage, (ctx) => {
    const record = synonymById(ctx.db, ctx.params.id ?? "");
    ctx.db.searchSynonyms = ctx.db.searchSynonyms.filter(
      (entry) => entry !== record,
    );
    return noContent();
  });
}

/** Two groups of the admin: one in use, one switched off. */
export function seedSearchSynonyms(db: Db, now: number): void {
  const group = (
    terms: string[],
    note: string | null,
    isActive: boolean,
    at: number,
  ): void => {
    db.searchSynonyms.push({
      id: newId(at),
      terms,
      note,
      isActive,
      createdAt: iso(at),
      updatedAt: iso(at),
    });
  };
  group(
    ["sabudana", "sago", "tapioca pearls", "tapiokaperlen"],
    "Customers ask for it by all four names",
    true,
    now - 6 * DAY,
  );
  group(
    ["khakhra", "khakra", "crispy roti"],
    null,
    false,
    now - 2 * DAY - HOUR,
  );
}
