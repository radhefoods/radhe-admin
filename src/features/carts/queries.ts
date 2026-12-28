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
  CartReminderDraft,
  CartReminderSettingsInput,
  CartReminderTestInput,
  CartSortField,
  Id,
  ShoppingCartPeriods,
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
    mutationFn: (input: Partial<ShoppingCartPeriods>) =>
      api.shoppingCarts.putSettings(input),
    onSuccess: ({ shoppingCarts }) => {
      client.setQueryData(queryKeys.shoppingCarts.settings, shoppingCarts);
      void client.invalidateQueries({ queryKey: queryKeys.shoppingCarts.all });
    },
  });
}

// --- Reminder emails (since 2026-12-27) ---------------------------------------

/** The settings of the reminder emails, with the fixed rules and the words of the consent. */
export function useCartReminderSettings() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.shoppingCarts.reminderSettings,
    queryFn: async ({ signal }) =>
      (await api.shoppingCarts.reminderSettings(signal)).reminders,
    enabled: can("carts.read"),
  });
}

/** Saves what changed of the reminder settings; the API answers them as stored. */
export function useSaveCartReminderSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CartReminderSettingsInput) =>
      api.shoppingCarts.putReminderSettings(input),
    onSuccess: ({ reminders }) => {
      client.setQueryData(queryKeys.shoppingCarts.reminderSettings, reminders);
      // The periods of the module show the reminders too.
      void client.invalidateQueries({
        queryKey: queryKeys.shoppingCarts.settings,
      });
    },
  });
}

/** The reminder email as a reader gets it, with the texts of the form. Nothing is sent. */
export function usePreviewCartReminder() {
  return useMutation({
    mutationFn: async (input: CartReminderDraft) =>
      (await api.shoppingCarts.previewReminder(input)).preview,
  });
}

/** Sends that email to one address at once. Nothing is recorded, no cart is touched. */
export function useTestCartReminder() {
  return useMutation({
    mutationFn: async (input: CartReminderTestInput) =>
      (await api.shoppingCarts.testReminder(input)).test,
  });
}

/**
 * The button "Send reminder" of an abandoned cart. Whether it went or was
 * refused, the carts are asked again: the answer about the next reminder
 * has changed, or the API knows better than the page did.
 */
export function useSendCartReminder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: Id) =>
      (await api.shoppingCarts.sendReminder(id)).reminder,
    onSettled: () =>
      client.invalidateQueries({ queryKey: queryKeys.shoppingCarts.all }),
  });
}
