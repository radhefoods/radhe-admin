"use client";

import { useCallback } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  Id,
  SearchSynonym,
  SearchSynonymInput,
  SearchSynonymList,
  SearchSynonymPatch,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/** The groups of the admin, the newest first, and the built-in ones (38). */
export function useSearchSynonyms() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.searchSynonyms.list(),
    queryFn: ({ signal }) => api.searchSynonyms.list(signal),
    enabled: can("catalog.read"),
  });
}

// The view or the form that asked shows the error itself.
const META = {
  invalidates: [queryKeys.searchSynonyms.all],
  silent: true,
} as const;

export function useCreateSearchSynonym() {
  return useMutation({
    mutationFn: async (input: SearchSynonymInput) =>
      (await api.searchSynonyms.create(input)).synonym,
    meta: META,
  });
}

/** The answer is the group as the API keeps it: the list shows it at once. */
function keepSynonym(client: QueryClient, synonym: SearchSynonym): void {
  client.setQueryData<SearchSynonymList>(
    queryKeys.searchSynonyms.list(),
    (list) =>
      list
        ? {
            ...list,
            items: list.items.map((entry) =>
              entry.id === synonym.id ? synonym : entry,
            ),
          }
        : list,
  );
}

/** Any of the names, the note and the switch. */
export function useUpdateSearchSynonym() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...input }: SearchSynonymPatch & { id: Id }) =>
      (await api.searchSynonyms.update(id, input)).synonym,
    onSuccess: (synonym) => keepSynonym(client, synonym),
    meta: META,
  });
}

export function useDeleteSearchSynonym() {
  return useMutation({
    mutationFn: (id: Id) => api.searchSynonyms.remove(id),
    meta: META,
  });
}

/** Loads the groups again: after the API said that one of them is gone. */
export function useReloadSearchSynonyms() {
  const client = useQueryClient();
  return useCallback(
    () => client.invalidateQueries({ queryKey: queryKeys.searchSynonyms.all }),
    [client],
  );
}
