"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  Id,
  TrustpilotInvitation,
  TrustpilotInvitationQuery,
  TrustpilotSettings,
  TrustpilotStatus,
  TrustpilotTestInvitationInput,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/** How many invitations one request brings (the API allows 1 to 100). */
const PAGE_SIZE = 50;

export function useTrustpilotSettings() {
  return useQuery({
    queryKey: queryKeys.trustpilot.settings,
    queryFn: async ({ signal }) =>
      (await api.trustpilot.getSettings(signal)).settings,
  });
}

/** `PUT` replaces the whole setting; the status repeats its two switches. */
export function useSaveTrustpilotSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (settings: TrustpilotSettings) =>
      (await api.trustpilot.putSettings(settings)).settings,
    onSuccess: (settings) => {
      client.setQueryData(queryKeys.trustpilot.settings, settings);
    },
    meta: {
      invalidates: [
        queryKeys.trustpilot.status,
        queryKeys.trustpilot.statistics,
      ],
      silent: true,
    },
  });
}

/** How the integration stands. Asks Trustpilot nothing. */
export function useTrustpilotStatus() {
  return useQuery({
    queryKey: queryKeys.trustpilot.status,
    queryFn: ({ signal }) => api.trustpilot.status(signal),
  });
}

/** Tests the connection; the answer is the test the status then shows. */
export function useTrustpilotCheck() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.trustpilot.check()).check,
    onSuccess: (check) => {
      client.setQueryData<TrustpilotStatus>(
        queryKeys.trustpilot.status,
        (current) => (current ? { ...current, check } : current),
      );
    },
    meta: {
      // A test that found the account working makes the templates readable.
      invalidates: [
        queryKeys.trustpilot.status,
        queryKeys.trustpilot.templates,
      ],
      silent: true,
    },
  });
}

/** Finds the business unit of a domain: the id to set on the server. */
export function useTrustpilotLookup() {
  return useMutation({
    mutationFn: async (domain: string) =>
      (await api.trustpilot.lookup(domain)).businessUnit,
    meta: { silent: true },
  });
}

/**
 * The invitation templates of the account, read from Trustpilot. Asked
 * only when the account is on the server: without it the API answers
 * `503 TRUSTPILOT_NOT_CONFIGURED`, which is no news.
 */
export function useTrustpilotTemplates(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.trustpilot.templates,
    queryFn: async ({ signal }) =>
      (await api.trustpilot.templates(signal)).items,
    enabled,
    staleTime: 5 * 60_000,
    // Trustpilot refusing (502) or the account missing (503) is an answer,
    // not a hiccup: asking again at once does not help.
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useTrustpilotStatistics() {
  return useQuery({
    queryKey: queryKeys.trustpilot.statistics,
    queryFn: ({ signal }) => api.trustpilot.statistics(signal),
  });
}

/** Reads the figures from Trustpilot now; the answer is what was read. */
export function useRefreshTrustpilot() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.trustpilot.refresh(),
    onSuccess: (statistics) => {
      client.setQueryData(queryKeys.trustpilot.statistics, statistics);
    },
    // Also after a failure: the API kept why the reading failed.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.trustpilot.status });
      void client.invalidateQueries({
        queryKey: queryKeys.trustpilot.statistics,
      });
    },
    meta: { silent: true },
  });
}

export type InvitationFilters = Omit<
  TrustpilotInvitationQuery,
  "limit" | "cursor"
>;

/** The invitations, newest first, by cursor without a total (0.8): "load more". */
export function useTrustpilotInvitations(
  filters: InvitationFilters,
  enabled = true,
) {
  const query: TrustpilotInvitationQuery = { ...filters, limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: [...queryKeys.trustpilot.invitations(query), "pages"] as const,
    queryFn: ({ pageParam, signal }) =>
      api.trustpilot.listInvitations({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useTrustpilotInvitationCount(
  filters: Omit<InvitationFilters, "sort">,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.trustpilot.invitationCount(filters),
    queryFn: ({ signal }) => api.trustpilot.countInvitations(filters, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** One invitation with every attempt; `row` is what the list already has of it. */
export function useTrustpilotInvitation(
  id: Id | undefined,
  row?: TrustpilotInvitation,
) {
  return useQuery({
    queryKey: queryKeys.trustpilot.invitation(id ?? ""),
    queryFn: async ({ signal }) =>
      (await api.trustpilot.getInvitation(id as Id, signal)).invitation,
    enabled: Boolean(id),
    placeholderData: row,
  });
}

/**
 * The invitation of one order, for the line on the order page (36): one
 * per order, so the first item is the invitation. Needs `reviews.read`.
 */
export function useOrderTrustpilotInvitation(orderNumber: string) {
  const can = useCan();
  const query: TrustpilotInvitationQuery = { orderNumber };
  return useQuery({
    queryKey: queryKeys.trustpilot.invitations(query),
    queryFn: async ({ signal }) =>
      (await api.trustpilot.listInvitations(query, signal)).items[0] ?? null,
    enabled: can("reviews.read"),
  });
}

/** One real invitation of Trustpilot to an address of the admin. */
export function useTestInvitation() {
  return useMutation({
    mutationFn: (input: TrustpilotTestInvitationInput) =>
      api.trustpilot.testInvitation(input),
    meta: { silent: true },
  });
}

/**
 * "Send again" and "Withdraw" for one invitation at a time. Each answer
 * carries the invitation as it is now; the lists and the counts follow.
 */
export function useInvitationActions() {
  const client = useQueryClient();
  const keep = (invitation: TrustpilotInvitation) => {
    client.setQueryData(
      queryKeys.trustpilot.invitation(invitation.id),
      invitation,
    );
    return invitation;
  };
  const meta = {
    invalidates: invalidation.trustpilotInvitation,
    silent: true,
  } as const;
  return {
    retry: useMutation({
      mutationFn: async (id: Id) =>
        keep((await api.trustpilot.retryInvitation(id)).invitation),
      meta,
    }),
    withdraw: useMutation({
      mutationFn: async (id: Id) =>
        keep((await api.trustpilot.cancelInvitation(id)).invitation),
      meta,
    }),
  };
}
