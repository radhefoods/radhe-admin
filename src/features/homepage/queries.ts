"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  HomepageOverview,
  HomepagePreviewQuery,
  HomepageSection,
  HomepageSectionDetail,
  Id,
  SectionInput,
  SectionItem,
  SectionPatch,
} from "@/lib/api/types";

const overviewKey = queryKeys.homepage.overview();

/** What a change of a section touches besides itself: the list and every preview. */
const AFTER_A_WRITE = [overviewKey, queryKeys.homepage.previews];

/** The switch of the page and every section in display order (42). */
export function useHomepage() {
  return useQuery({
    queryKey: overviewKey,
    queryFn: ({ signal }) => api.homepage.overview(signal),
  });
}

/** One section with its entries: what they name and what the shop makes of them. */
export function useSection(id: Id | null) {
  return useQuery({
    queryKey: queryKeys.homepage.section(id ?? ""),
    queryFn: async ({ signal }) =>
      (await api.homepage.get(id as Id, signal)).section,
    enabled: id !== null,
  });
}

/** The brands a product names: the choices of a brands section. */
export function useHomepageBrands(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.homepage.brands(),
    queryFn: async ({ signal }) => (await api.homepage.brands(signal)).items,
    enabled,
    staleTime: 60_000,
  });
}

/**
 * The homepage as the shop would show it. The API reads it at the moment
 * of the call, so the panel does not keep it either: opening the preview
 * asks again.
 */
export function useHomepagePreview(
  query: HomepagePreviewQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.homepage.preview(query),
    queryFn: ({ signal }) => api.homepage.preview(query, signal),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

/**
 * The record is gone (another admin deleted it): the list is loaded
 * again, as the API reference asks.
 */
export function reloadIfGone(client: QueryClient, error: unknown): boolean {
  if (!hasErrorCode(error, "HOMEPAGE_SECTION_NOT_FOUND")) return false;
  void client.invalidateQueries({ queryKey: overviewKey });
  return true;
}

/** The answer of a change is the section as it is now: the list and its entries show it at once. */
function keepSection(
  client: QueryClient,
  section: HomepageSectionDetail,
): void {
  client.setQueryData(queryKeys.homepage.section(section.id), section);
  // The list holds the section without its entries.
  const copy: Partial<HomepageSectionDetail> = { ...section };
  delete copy.entries;
  const row = copy as HomepageSection;
  client.setQueryData<HomepageOverview>(overviewKey, (overview) => {
    if (!overview) return overview;
    const known = overview.sections.some((entry) => entry.id === row.id);
    return {
      ...overview,
      sections: known
        ? overview.sections.map((entry) => (entry.id === row.id ? row : entry))
        : [...overview.sections, row],
    };
  });
}

/** Switches the homepage of the shop on or off (`PUT /homepage/status`). */
export function useSetHomepageStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) =>
      (await api.homepage.setStatus(enabled)).enabled,
    onSuccess: (enabled) => {
      client.setQueryData<HomepageOverview>(overviewKey, (overview) =>
        overview ? { ...overview, enabled } : overview,
      );
    },
    meta: { invalidates: [queryKeys.homepage.previews], silent: true },
  });
}

/** A new section, last in the order. */
export function useCreateSection() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: SectionInput) =>
      (await api.homepage.create(input)).section,
    onSuccess: (section) => keepSection(client, section),
    meta: { invalidates: AFTER_A_WRITE, silent: true },
  });
}

export function useUpdateSection() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...input }: SectionPatch & { id: Id }) =>
      (await api.homepage.update(id, input)).section,
    onSuccess: (section) => keepSection(client, section),
    onError: (error) => void reloadIfGone(client, error),
    meta: { invalidates: AFTER_A_WRITE, silent: true },
  });
}

/**
 * The entries of a section, all at once and in their order: adding,
 * removing and moving an entry are all this call.
 */
export function useSetSectionItems(id: Id) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (items: SectionItem[]) =>
      (await api.homepage.setItems(id, items)).section,
    onSuccess: (section) => keepSection(client, section),
    onError: (error) => {
      if (reloadIfGone(client, error)) return;
      // An entry the catalogue no longer has: the entries are read again.
      if (hasErrorCode(error, "HOMEPAGE_ITEMS_INVALID")) {
        void client.invalidateQueries({
          queryKey: queryKeys.homepage.section(id),
        });
      }
    },
    meta: { invalidates: AFTER_A_WRITE, silent: true },
  });
}

/**
 * The new order of all sections. The API wants every section exactly
 * once; the list follows at once and is loaded again afterwards.
 */
export function useReorderSections() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: Id[]) => api.homepage.reorder(orderedIds),
    // The view that asked reports a failure, once.
    meta: { silent: true },
    onMutate: async (orderedIds) => {
      await client.cancelQueries({ queryKey: overviewKey });
      const before = client.getQueryData<HomepageOverview>(overviewKey);
      if (before) {
        const byId = new Map(before.sections.map((entry) => [entry.id, entry]));
        client.setQueryData<HomepageOverview>(overviewKey, {
          ...before,
          sections: orderedIds
            .map((id, index) => {
              const entry = byId.get(id);
              return entry ? { ...entry, sortOrder: index } : null;
            })
            .filter((entry): entry is HomepageSection => entry !== null),
        });
      }
      return { before };
    },
    onError: (error, _input, context) => {
      // The order the API has is the truth; the stale list is not put back
      // when the API said that it changed.
      if (context?.before && !hasErrorCode(error, "HOMEPAGE_ORDER_INVALID")) {
        client.setQueryData(overviewKey, context.before);
      }
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: overviewKey });
      void client.invalidateQueries({ queryKey: queryKeys.homepage.previews });
    },
  });
}

export function useDeleteSection() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: Id) => api.homepage.remove(id),
    onSuccess: (_answer, id) => {
      client.removeQueries({ queryKey: queryKeys.homepage.section(id) });
    },
    onError: (error) => void reloadIfGone(client, error),
    meta: { invalidates: AFTER_A_WRITE, silent: true },
  });
}
