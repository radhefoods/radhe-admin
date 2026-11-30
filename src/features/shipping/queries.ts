"use client";

import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  ShippingPreviewInput,
  ShippingSettings,
  ShippingWeightInput,
  ShippingWeightQuery,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { EXAMPLE_ORDERS, exampleInput } from "./rules";

// Box-based shipping (documentation, 34): the weights of the pack sizes
// and the calculator. The rules themselves are a group of the shop
// settings (`features/settings/queries.ts`).

/** Every pack size with its weight, by page, with the counts. Needs `catalog.read`. */
export function useShippingWeights(query: ShippingWeightQuery) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.shipping.weights(query),
    queryFn: ({ signal }) => api.shipping.weights(query, signal),
    enabled: can("catalog.read"),
    // The rows of the page before stay, dimmed, until the next ones are there.
    placeholderData: keepPreviousData,
  });
}

/** One row is asked for: the counts are what matters. */
const SUMMARY_QUERY: ShippingWeightQuery = { limit: 1 };

/**
 * How many pack sizes have no shipping weight and how many are heavier
 * than a box, for the settings page. Without `catalog.read` the API is not
 * asked and nothing is shown.
 */
export function useShippingWeightSummary() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.shipping.weights(SUMMARY_QUERY),
    queryFn: ({ signal }) => api.shipping.weights(SUMMARY_QUERY, signal),
    enabled: can("catalog.read"),
    select: (list) => list.summary,
  });
}

/** Sets the weight, the "own parcel" mark, or both, of the changed rows: all or none. */
export function useSaveShippingWeights() {
  return useMutation({
    mutationFn: (items: ShippingWeightInput[]) =>
      api.shipping.setWeights(items),
    // The page says what the API refused, next to its Save button.
    meta: { invalidates: invalidation.shippingWeights, silent: true },
  });
}

/**
 * The calculator answers for an order and a set of rules, and for nothing
 * else: an answer stays good for a while, and going back to values that
 * were tried costs no request. The API allows a limited number of requests
 * a minute, so a refusal is not asked again by itself.
 */
const previewOptions = {
  staleTime: 5 * 60_000,
  retry: false,
  refetchOnWindowFocus: false,
  placeholderData: keepPreviousData,
} as const;

/** The rules as the calculator gets them: whether they are switched on does not count for it. */
export function previewRules(rules: ShippingSettings): ShippingSettings {
  return { ...rules, enabled: true };
}

/**
 * What an order made up would cost to deliver under rules that are not
 * saved (`POST /shipping/preview`). `null` while the order or the rules are
 * not complete: nothing is asked then.
 */
export function useShippingPreview(input: ShippingPreviewInput | null) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.shipping.preview(input),
    queryFn: ({ signal }) =>
      api.shipping.preview(input as ShippingPreviewInput, signal),
    enabled: input !== null && can("settings.read"),
    ...previewOptions,
  });
}

/** The owner's example orders under the rules given: one request each. */
export function useShippingExamples(rules: ShippingSettings | null) {
  const can = useCan();
  const allowed = can("settings.read");
  return useQueries({
    queries: EXAMPLE_ORDERS.map((example) => {
      const input: ShippingPreviewInput | null = rules
        ? { ...exampleInput(example), rules }
        : null;
      return {
        queryKey: queryKeys.shipping.preview(input),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          api.shipping.preview(input as ShippingPreviewInput, signal),
        enabled: input !== null && allowed,
        ...previewOptions,
      };
    }),
  });
}
