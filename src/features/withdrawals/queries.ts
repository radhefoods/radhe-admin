"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  Id,
  Withdrawal,
  WithdrawalAcceptInput,
  WithdrawalCompleteInput,
  WithdrawalDetail,
  WithdrawalFilters,
  WithdrawalQuery,
  WithdrawalRejectInput,
} from "@/lib/api/types";

/** How many declarations one request brings (the API's default; it allows 1 to 100). */
const PAGE_SIZE = 25;
/** An order has a handful at most: one request brings them all. */
const ORDER_PAGE_SIZE = 100;

/** The declarations, newest first, by cursor: "load more". */
export function useWithdrawals(filters: WithdrawalFilters, enabled = true) {
  const query: WithdrawalQuery = { ...filters, limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: queryKeys.withdrawals.list(query),
    queryFn: ({ pageParam, signal }) =>
      api.withdrawals.list({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** How many declarations the filters match (`GET /withdrawals/count`). */
export function useWithdrawalCount(filters: WithdrawalFilters, enabled = true) {
  return useQuery({
    queryKey: queryKeys.withdrawals.count(filters),
    queryFn: ({ signal }) => api.withdrawals.count(filters, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/**
 * One declaration with its order, its return, its dates and what can be
 * done; `row` is what the list already has of it.
 */
export function useWithdrawal(id: Id | undefined, row?: Withdrawal) {
  return useQuery({
    queryKey: queryKeys.withdrawals.detail(id ?? ""),
    queryFn: async ({ signal }) =>
      (await api.withdrawals.get(id as Id, signal)).withdrawal,
    enabled: Boolean(id),
    placeholderData: row as WithdrawalDetail | undefined,
  });
}

/** The declarations of one order (`?orderId=`), for the page of the order. */
export function useOrderWithdrawals(orderId: Id) {
  return useQuery({
    queryKey: queryKeys.withdrawals.ofOrder(orderId),
    queryFn: async ({ signal }) =>
      (await api.withdrawals.list({ orderId, limit: ORDER_PAGE_SIZE }, signal))
        .items,
  });
}

/**
 * Links a declaration to an order by hand, moves it to another one, or
 * takes the link away (`orderId: null`). The answer is the declaration as
 * it is now, and its details take it over at once. The lists, the cards of
 * the orders and the counts (the badge of the menu among them) are read
 * again, also after a refusal that says the declaration is not what the
 * panel showed.
 */
export function useLinkWithdrawal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, orderId }: { id: Id; orderId: Id | null }) =>
      (await api.withdrawals.setOrder(id, { orderId })).withdrawal,
    onSuccess: (withdrawal) => {
      client.setQueryData(
        queryKeys.withdrawals.detail(withdrawal.id),
        withdrawal,
      );
    },
    onError: (error) => {
      if (
        hasErrorCode(
          error,
          "WITHDRAWAL_NOT_FOUND",
          "WITHDRAWAL_LINK_FIXED",
          "WITHDRAWAL_ALREADY_DECIDED",
        )
      ) {
        void client.invalidateQueries({ queryKey: queryKeys.withdrawals.all });
      }
    },
    meta: { invalidates: [queryKeys.withdrawals.all], silent: true },
  });
}

/**
 * The order of a declaration, for the goods of a return: the same answer
 * and the same place in the cache as the page of the order.
 */
export function useOrderLines(orderId: Id | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.orders.detail(orderId ?? ""),
    queryFn: async ({ signal }) =>
      (await api.orders.get(orderId as Id, signal)).order,
    enabled: enabled && Boolean(orderId),
  });
}

/** The refusals that say the declaration is not what the panel showed. */
const STALE = [
  "WITHDRAWAL_NOT_FOUND",
  "WITHDRAWAL_ALREADY_DECIDED",
  "WITHDRAWAL_NOT_ACCEPTED",
  "WITHDRAWAL_ORDER_MISSING",
] as const;

/**
 * The three steps of the shop on a declaration (43.1): accept it with a
 * way to settle, say why there is no right of withdrawal, or mark an
 * accepted one as completed. The answer is the declaration as it is now,
 * and its details take it over at once. An acceptance can cancel the order
 * or open a return, and the first two send an email: all of that is read
 * again. After a refusal that says the declaration changed meanwhile, the
 * declarations are read again, so that the page shows it as it is.
 */
export function useDecideWithdrawal() {
  const client = useQueryClient();
  type Step =
    | { id: Id; step: "accept"; input: WithdrawalAcceptInput }
    | { id: Id; step: "reject"; input: WithdrawalRejectInput }
    | { id: Id; step: "complete"; input: WithdrawalCompleteInput };
  return useMutation({
    mutationFn: async (decision: Step) => {
      const answer =
        decision.step === "accept"
          ? await api.withdrawals.accept(decision.id, decision.input)
          : decision.step === "reject"
            ? await api.withdrawals.reject(decision.id, decision.input)
            : await api.withdrawals.complete(decision.id, decision.input);
      return answer.withdrawal;
    },
    onSuccess: (withdrawal) => {
      client.setQueryData(
        queryKeys.withdrawals.detail(withdrawal.id),
        withdrawal,
      );
    },
    onError: (error) => {
      if (hasErrorCode(error, ...STALE)) {
        void client.invalidateQueries({ queryKey: queryKeys.withdrawals.all });
      }
    },
    meta: { invalidates: invalidation.withdrawalDecided, silent: true },
  });
}
