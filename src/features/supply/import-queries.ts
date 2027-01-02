"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  Id,
  SupplierItemPatch,
  SupplierItemQuery,
  SupplierItemResolution,
  SupplierPriceChangeQuery,
  SupplierPriceChangeStatus,
  SupplyImportInput,
  SupplyTaskQuery,
} from "@/lib/api/types";

// The supplier's file (51, 52): the preview and the upload, the history,
// the supplier price changes, the lists of an upload and the lines that
// wait for a decision.

/** How many supplier price changes, entries of a list and waiting lines one request brings. */
const PAGE_SIZE = 25;

/**
 * What an upload would do. It writes nothing, so nothing is read again
 * after it; it is sent once and never again by itself, however long the
 * API takes for a few thousand rows.
 */
export function usePreviewImport() {
  return useMutation({
    mutationFn: (input: SupplyImportInput) => api.supply.previewImport(input),
    retry: false,
    // The step shows the error itself, beside the file or the fields.
    meta: { silent: true },
  });
}

/** The upload itself: one request, never a second one by itself. */
export function useRunImport() {
  return useMutation({
    mutationFn: (input: SupplyImportInput) => api.supply.runImport(input),
    retry: false,
    meta: { invalidates: invalidation.supplyImport, silent: true },
  });
}

/** The last 60 uploads, newest first. */
export function useSupplyImports() {
  return useQuery({
    queryKey: queryKeys.supply.imports,
    queryFn: async ({ signal }) => (await api.supply.imports(signal)).items,
  });
}

/** Takes the newest upload back. The history is read again either way. */
export function useRevertImport() {
  return useMutation({
    mutationFn: (id: Id) => api.supply.revertImport(id),
    retry: false,
    meta: { invalidates: invalidation.supplyImport, silent: true },
  });
}

export type PriceChangeFilters = Pick<
  SupplierPriceChangeQuery,
  "status" | "q" | "importId"
>;

/**
 * The supplier price changes, newest first, by cursor: "load more". With
 * `importId`, the ones one upload found.
 */
export function usePriceChanges(filters: PriceChangeFilters) {
  const query: SupplierPriceChangeQuery = {
    status: filters.status,
    q: filters.q || undefined,
    importId: filters.importId,
    limit: PAGE_SIZE,
  };
  return useInfiniteQuery({
    queryKey: [...queryKeys.supply.priceChanges(query), "pages"] as const,
    queryFn: ({ pageParam, signal }) =>
      api.supply.priceChanges({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/** Sets the status of one entry by hand. Nothing else is sent or changed. */
export function useSetPriceChangeStatus() {
  return useMutation({
    mutationFn: (input: { id: Id; status: SupplierPriceChangeStatus }) =>
      api.supply.setPriceChangeStatus(input.id, input.status),
    retry: false,
    meta: { invalidates: [queryKeys.supply.priceChangesAll], silent: true },
  });
}

export type SupplyTaskFilters = Pick<
  SupplyTaskQuery,
  "kind" | "importId" | "status" | "q"
>;

/**
 * One list of an upload (52), newest first, by cursor. Every page carries
 * the counts of its kind and of all four kinds of the upload.
 */
export function useSupplyTasks(filters: SupplyTaskFilters) {
  const query: SupplyTaskQuery = {
    kind: filters.kind,
    importId: filters.importId,
    status: filters.status,
    q: filters.q || undefined,
    limit: PAGE_SIZE,
  };
  return useInfiniteQuery({
    queryKey: [...queryKeys.supply.tasks(query), "pages"] as const,
    queryFn: ({ pageParam, signal }) =>
      api.supply.tasks({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/**
 * Sets the status of one entry by hand. Nothing else is sent or changed;
 * the history is read again, because it counts the entries of an upload.
 */
export function useSetTaskStatus() {
  return useMutation({
    mutationFn: (input: { id: Id; status: SupplierPriceChangeStatus }) =>
      api.supply.setTaskStatus(input.id, input.status),
    retry: false,
    meta: {
      invalidates: [queryKeys.supply.tasksAll, queryKeys.supply.imports],
      silent: true,
    },
  });
}

/** How many lines wait, and why: the numbers on the tabs of the review list. */
export function useSupplierItemCounts() {
  return useQuery({
    queryKey: queryKeys.supply.itemCounts,
    queryFn: ({ signal }) => api.supply.itemCounts(signal),
  });
}

export type SupplierItemFilters = Pick<
  SupplierItemQuery,
  "state" | "problem" | "q" | "inStock"
>;

/** The lines of the supplier's file, by cursor. */
export function useSupplierItems(filters: SupplierItemFilters) {
  const query: SupplierItemQuery = {
    state: filters.state,
    problem: filters.problem,
    q: filters.q || undefined,
    inStock: filters.inStock,
    limit: PAGE_SIZE,
  };
  return useInfiniteQuery({
    queryKey: [...queryKeys.supply.items(query), "pages"] as const,
    queryFn: ({ pageParam, signal }) =>
      api.supply.items({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/** Fills in what a line does not say. */
export function useUpdateSupplierItem() {
  return useMutation({
    mutationFn: (input: { id: Id; patch: SupplierItemPatch }) =>
      api.supply.updateItem(input.id, input.patch),
    retry: false,
    meta: { invalidates: [queryKeys.supply.itemsAll], silent: true },
  });
}

/** Decides what a waiting line is. */
export function useResolveSupplierItem() {
  return useMutation({
    mutationFn: (input: { id: Id; resolution: SupplierItemResolution }) =>
      api.supply.resolveItem(input.id, input.resolution),
    retry: false,
    meta: { invalidates: invalidation.supplyItem, silent: true },
  });
}
