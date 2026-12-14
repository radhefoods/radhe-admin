// Section 39: the names the search of the shop treats as one.
// docs/reference/backend/search.md has the rules (7) and the calls (9).

import type { Id, IsoDateTime } from "./common";

/** What the API takes for a group (39). */
export const SEARCH_SYNONYM_RULES = {
  minTerms: 2,
  maxTerms: 20,
  termMinLength: 2,
  termMaxLength: 60,
  noteMaxLength: 200,
} as const;

/**
 * A group the admin added: a search for one of its names also finds the
 * products that carry another one.
 */
export interface SearchSynonym {
  id: Id;
  /** As the API keeps them: trimmed, in lower case, single spaces, each once. */
  terms: string[];
  /** Why the group exists, for the admin only. */
  note: string | null;
  /** `false` keeps the group in the list and switches it off for the search. */
  isActive: boolean;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** A group that comes with the API: to read only, it has no id. */
export interface BuiltInSynonym {
  terms: string[];
}

export interface SearchSynonymList {
  /** The groups of the admin, the newest first. */
  items: SearchSynonym[];
  builtIn: BuiltInSynonym[];
}

export interface SearchSynonymInput {
  terms: string[];
  note?: string;
  /** Left out: on. */
  isActive?: boolean;
}

export interface SearchSynonymPatch {
  terms?: string[];
  /** An empty text removes the note. */
  note?: string;
  isActive?: boolean;
}
