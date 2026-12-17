"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type { BillingSettingsInput } from "@/lib/api/types";

// The settings of billing (40; billing.md, section 2): one object, read
// whole and saved whole.

export function useBillingSettingsRecord() {
  return useQuery({
    queryKey: queryKeys.billing.settings(),
    queryFn: ({ signal }) => api.billing.settings(signal),
  });
}

/**
 * Replaces the settings. The answer is the settings as they are now, so
 * the page shows it at once; the rest of the area asks again, because the
 * rates, the limits and the due days follow the settings.
 */
export function useSaveBillingSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BillingSettingsInput) =>
      api.billing.saveSettings(input),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKeys.billing.settings(), result);
    },
    meta: { invalidates: invalidation.billing, silent: true },
  });
}
