"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type { AccountingDocumentDetail, Id } from "@/lib/api/types";

/** Where one document with everything about it is kept. */
export function documentKey(id: Id) {
  return queryKeys.accounting.record("documents", id);
}

/** `GET documents/{id}` */
export function useDocument(id: Id) {
  return useQuery({
    queryKey: documentKey(id),
    queryFn: ({ signal }) => api.accounting.documents.get(id, signal),
  });
}

/**
 * One step on a document. Every step answers the whole document, which
 * takes the place of the one on the screen at once; the lists and figures
 * of Tax & Accounting are read again. The caller shows the error itself.
 */
export function useDocumentStep<Input = void>(
  id: Id,
  step: (input: Input) => Promise<AccountingDocumentDetail>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: step,
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (detail) => {
      queryClient.setQueryData(documentKey(id), detail);
    },
  });
}
