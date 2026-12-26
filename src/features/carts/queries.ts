"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  CartAnalyticsQuery,
  CartFilters,
  CartQuery,
  CartSortField,
  Id,
  ShoppingCartSettings,
  SortParam,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/** How many carts one request brings (the API's default; it allows 1 to 100). */
const PAGE_SIZE = 25;
/**
 * A cart changes what it counts as with the time alone: the list and the
 * figures are asked again every 30 seconds while the page is open (47).
 */
export const CART_REFRESH_MS = 30_000;

/**
 * The carts by cursor: "load more". The first page carries `counts`, the
 * numbers of the tabs under the same filters.
 */
export function useCarts(
  filters: CartFilters,
  sort: SortParam<CartSortField> | undefined,
  enabled = true,
) {
  const can = useCan();
  const query: CartQuery = { ...filters, sort, limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: queryKeys.shoppingCarts.list(query),
    queryFn: ({ pageParam, signal }) =>
      api.shoppingCarts.list({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: CART_REFRESH_MS,
    enabled: enabled && can("carts.read"),
  });
}

/** One cart with its products and history. */
export function useCart(id: Id) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.shoppingCarts.detail(id),
    queryFn: async ({ signal }) =>
      (await api.shoppingCarts.get(id, signal)).cart,
    refetchInterval: CART_REFRESH_MS,
    enabled: can("carts.read"),
    // A deleted record stays deleted: do not ask for it again and again.
    retry: false,
  });
}

/** The figures of the carts created in a period. */
export function useCartAnalytics(query: CartAnalyticsQuery, enabled = true) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.shoppingCarts.analytics(query),
    queryFn: ({ signal }) => api.shoppingCarts.analytics(query, signal),
    placeholderData: keepPreviousData,
    refetchInterval: CART_REFRESH_MS,
    enabled: enabled && can("carts.read"),
  });
}

/** The switch and the three periods of the module. */
export function useCartSettings() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.shoppingCarts.settings,
    queryFn: async ({ signal }) =>
      (await api.shoppingCarts.settings(signal)).shoppingCarts,
    enabled: can("carts.read"),
  });
}

/**
 * Saves the periods. They count from the moment they are saved, for every
 * cart: the lists and the figures are asked again.
 */
export function useSaveCartSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<ShoppingCartSettings>) =>
      api.shoppingCarts.putSettings(input),
    onSuccess: ({ shoppingCarts }) => {
      client.setQueryData(queryKeys.shoppingCarts.settings, shoppingCarts);
      void client.invalidateQueries({ queryKey: queryKeys.shoppingCarts.all });
    },
  });
}
