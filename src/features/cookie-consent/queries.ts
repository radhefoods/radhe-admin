"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { CookieConsentInput, CookieStatsQuery } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/** What the cookie banner of the shop asks (`GET /cookie-consent`). */
export function useCookieConsent() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.cookieConsent.settings,
    queryFn: async ({ signal }) =>
      (await api.cookieConsent.get(signal)).cookieConsent,
    enabled: can("settings.read"),
  });
}

/** Saves any part of the settings, or asks every visitor again (`askAgain`). */
export function useSaveCookieConsent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CookieConsentInput) => api.cookieConsent.put(input),
    onSuccess: ({ cookieConsent }) => {
      client.setQueryData(queryKeys.cookieConsent.settings, cookieConsent);
    },
  });
}

/** How visitors decided in a period. Needs `analytics.read`. */
export function useCookieConsentStats(query: CookieStatsQuery, enabled = true) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.cookieConsent.stats(query),
    queryFn: ({ signal }) => api.cookieConsent.stats(query, signal),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: enabled && can("analytics.read"),
  });
}

/** The decisions recorded under one consent ID, newest first. Asked for on demand. */
export function useCookieConsentRecords(consentId: string | null) {
  return useQuery({
    queryKey: queryKeys.cookieConsent.records(consentId ?? ""),
    queryFn: async ({ signal }) =>
      (await api.cookieConsent.records(consentId as string, signal)).items,
    enabled: consentId !== null,
    retry: false,
  });
}
