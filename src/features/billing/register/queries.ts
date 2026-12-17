"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { BillingRegisterFilters } from "@/lib/api/types";

// The invoice register (40; billing.md, section 9): every invoice of the
// webshop and of billing in one list with the sums of what the filters
// match, and the numbering check of a year. Both are read only.

export function useRegister(filters: BillingRegisterFilters) {
  return useQuery({
    queryKey: queryKeys.billing.register(filters),
    queryFn: ({ signal }) => api.billing.register(filters, signal),
    placeholderData: keepPreviousData,
  });
}

/** The series of a year. `undefined`: this year, as the API has it. */
export function useNumbering(year: number | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.billing.numbering(year),
    queryFn: ({ signal }) => api.billing.numbering({ year }, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}
