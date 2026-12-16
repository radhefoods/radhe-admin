"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  AutomaticDiscount,
  AutomaticDiscountInput,
  AutomaticDiscountPatch,
  AutomaticDiscountQuery,
  AutomaticDiscountSaved,
  Id,
  PageResult,
  PreviewInput,
  PreviewQuery,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

// Automatic discounts (39): every read and every change. A change loads
// the rules, their previews and the products again: the prices of the shop
// follow a rule before the request answers.

const META = {
  invalidates: invalidation.automaticDiscount,
  silent: true,
} as const;

export function useAutomaticDiscounts(query: AutomaticDiscountQuery) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.automaticDiscounts.list(query),
    queryFn: ({ signal }) => api.automaticDiscounts.list(query, signal),
    placeholderData: keepPreviousData,
    enabled: can("discounts.read"),
  });
}

/** One rule. `enabled: false` keeps what is loaded: a rule being deleted is not asked for again. */
export function useAutomaticDiscount(id: Id, enabled = true) {
  return useQuery({
    queryKey: queryKeys.automaticDiscounts.detail(id),
    queryFn: async ({ signal }) =>
      (await api.automaticDiscounts.get(id, signal)).automaticDiscount,
    enabled,
  });
}

/** What is previewed: a rule as it is saved, or what a form holds. */
export type PreviewSubject = { saved: Id } | { draft: PreviewInput } | null;

/**
 * The products and prices of a rule (the preview). Nothing is saved and
 * no price changes. `null`: there is nothing to preview yet.
 */
export function useRulePreview(subject: PreviewSubject, query: PreviewQuery) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.automaticDiscounts.preview(subject, query),
    queryFn: ({ signal }) => {
      if (subject && "saved" in subject) {
        return api.automaticDiscounts.previewOf(subject.saved, query, signal);
      }
      return api.automaticDiscounts.preview(
        (subject as { draft: PreviewInput }).draft,
        query,
        signal,
      );
    },
    placeholderData: keepPreviousData,
    enabled: subject !== null && can("discounts.read"),
  });
}

/** The answer of a change is the rule as it is now: the page and the lists show it at once. */
function keepRule(client: QueryClient, rule: AutomaticDiscount): void {
  client.setQueryData(queryKeys.automaticDiscounts.detail(rule.id), rule);
  client.setQueriesData<PageResult<AutomaticDiscount>>(
    { queryKey: ["automatic-discounts", "list"] },
    (list) =>
      list
        ? {
            ...list,
            items: list.items.map((entry) =>
              entry.id === rule.id ? rule : entry,
            ),
          }
        : list,
  );
}

export function useCreateAutomaticDiscount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AutomaticDiscountInput) =>
      api.automaticDiscounts.create(input),
    onSuccess: (saved: AutomaticDiscountSaved) =>
      keepRule(client, saved.automaticDiscount),
    meta: META,
  });
}

/** Any field; the switch of the list sends `isActive` alone. */
export function useUpdateAutomaticDiscount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: AutomaticDiscountPatch & { id: Id }) =>
      api.automaticDiscounts.update(id, input),
    onSuccess: (saved: AutomaticDiscountSaved) =>
      keepRule(client, saved.automaticDiscount),
    meta: META,
  });
}

export function useDeleteAutomaticDiscount() {
  return useMutation({
    mutationFn: (id: Id) => api.automaticDiscounts.remove(id),
    meta: META,
  });
}

/** Loads the rules again: one of them is gone (`AUTOMATIC_DISCOUNT_NOT_FOUND`). */
export function useReloadAutomaticDiscounts() {
  const client = useQueryClient();
  return () =>
    client.invalidateQueries({ queryKey: queryKeys.automaticDiscounts.all });
}
