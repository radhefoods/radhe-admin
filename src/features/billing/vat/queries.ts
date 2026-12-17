"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type { BillingReopenInput } from "@/lib/api/types";

// The advance VAT return (40; billing.md, section 10): the periods of a
// year, one period with its figures, and the two changes. A filed return
// closes its period for every other record of the area, so both changes
// make the whole area stale.

const META = { invalidates: invalidation.billing, silent: true } as const;

/** The periods of a year. `undefined`: this year, as the API has it. */
export function useVatReturns(year: number | undefined) {
  return useQuery({
    queryKey: queryKeys.billing.vatReturns(year),
    queryFn: ({ signal }) => api.billing.vatReturns({ year }, signal),
    placeholderData: keepPreviousData,
  });
}

export function useVatReturn(period: string) {
  return useQuery({
    queryKey: queryKeys.billing.vatReturn(period),
    queryFn: ({ signal }) => api.billing.vatReturn(period, signal),
    enabled: period !== "",
  });
}

/** Marks the return as filed: its figures are kept and its period is closed. */
export function useFileVatReturn(period: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.billing.fileVatReturn(period),
    // The answer is the return as it stands now: the page shows it at once.
    onSuccess: (result) => {
      queryClient.setQueryData(queryKeys.billing.vatReturn(period), result);
    },
    meta: META,
  });
}

/** Opens the newest filed period again, with a reason. */
export function useReopenVatReturn(period: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BillingReopenInput) =>
      api.billing.reopenVatReturn(period, input),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKeys.billing.vatReturn(period), result);
    },
    meta: META,
  });
}
