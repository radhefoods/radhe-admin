"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { BillingAuditFilters } from "@/lib/api/types";

// The audit log of billing (40; billing.md, section 14): newest first,
// read only. The API has no call that changes or removes an entry.

export function useBillingAudit(filters: BillingAuditFilters) {
  return useQuery({
    queryKey: queryKeys.billing.audit(filters),
    queryFn: ({ signal }) => api.billing.audit(filters, signal),
    placeholderData: keepPreviousData,
  });
}
