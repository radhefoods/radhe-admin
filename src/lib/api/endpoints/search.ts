// Section 38: the synonym groups of the shop's search.

import type { SessionTransport } from "../session";
import type {
  Id,
  SearchSynonym,
  SearchSynonymInput,
  SearchSynonymList,
  SearchSynonymPatch,
} from "../types";

export function searchSynonymsApi({ request }: SessionTransport) {
  const base = "/v1/admin/search/synonyms";
  return {
    /** The groups of the admin, the newest first, and the built-in ones to read. */
    list: (signal?: AbortSignal) =>
      request<SearchSynonymList>(base, { signal }),
    /** The names come back as the API keeps them: lower case, trimmed, each once. */
    create: (input: SearchSynonymInput) =>
      request<{ synonym: SearchSynonym }>(base, {
        method: "POST",
        body: input,
      }),
    /** Any of the names, the note (an empty text removes it) and the switch. */
    update: (id: Id, input: SearchSynonymPatch) =>
      request<{ synonym: SearchSynonym }>(`${base}/${id}`, {
        method: "PATCH",
        body: input,
      }),
    remove: (id: Id) => request<void>(`${base}/${id}`, { method: "DELETE" }),
  };
}
