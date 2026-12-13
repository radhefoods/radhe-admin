"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { AccountingMenu } from "@/components/shell/nav";
import { api, session } from "@/lib/api/client";
import { hasErrorCode, isApiError, isRetryable } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type { AccountingAccess, AccountingPermission } from "@/lib/api/types";
import { useAuth } from "./auth-provider";

// Who gets into Tax & Accounting (38) is not a matter of the role: the API
// says it with `GET accounting/access/me`. The owner and tax advisers get
// an answer; everyone else gets `403 ACCOUNTING_ACCESS_DENIED`, also with a
// role that lists every permission. The panel asks once after the sign-in
// and shows the menu and its buttons by that answer alone.

/** The key of the system role of a tax adviser (tax-accounting.md, section 1). */
export const ADVISER_ROLE_KEY = "steuerberater";

export type AccountingAccessState =
  /** The API has not answered yet. */
  | { status: "loading" }
  /** Neither the owner nor a tax adviser: the menu does not exist. */
  | { status: "none" }
  /** The API could not say (network, a server error). */
  | { status: "unknown"; error: unknown }
  | { status: "granted"; access: AccountingAccess };

/** A refusal: this person has no part in Tax & Accounting. */
function refused(error: unknown): boolean {
  return (
    hasErrorCode(
      error,
      "ACCOUNTING_ACCESS_DENIED",
      "ADMIN_PERMISSION_DENIED",
    ) ||
    (isApiError(error) && (error.status === 403 || error.status === 404))
  );
}

export interface AccountingAccessValue {
  state: AccountingAccessState;
  /** What the menu is to this person. */
  menu: AccountingMenu;
  /** The answer of the API, once it is there. */
  access: AccountingAccess | null;
  /** True until the API has answered for the first time, either way. */
  first: boolean;
  /** A tax adviser: Tax & Accounting is the whole panel. */
  adviser: boolean;
  /** Whether the API lists a permission for this person (`accounting.approve`). */
  can: (permission: AccountingPermission) => boolean;
  /** Asks the API again (a grant was given, or ran out). */
  reload: () => void;
}

/**
 * What the signed-in person may do in Tax & Accounting. Every caller
 * shares one request; a `403 ADMIN_PERMISSION_DENIED` anywhere asks again,
 * because a grant can end while the page is open.
 */
export function useAccountingAccess(): AccountingAccessValue {
  const { admin } = useAuth();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.accounting.access.me,
    queryFn: ({ signal }) => api.accounting.access.me(signal),
    enabled: admin !== null && !admin.mustChangePassword,
    staleTime: 60_000,
    // A refusal is an answer: it is not asked again by every part of the
    // shell that appears (the default would, and the gate would never rest).
    retryOnMount: false,
    retry: (failures, error) =>
      !refused(error) && isRetryable(error) && failures < 2,
  });

  useEffect(
    () =>
      session.onPermissionDenied(() => {
        // Only someone who is in the books can have lost a grant. For
        // everyone else a refusal elsewhere in the panel says nothing about
        // the books, and asking again would only empty the answer: the
        // gate would close and open the panel around the refused request.
        const key = queryKeys.accounting.access.me;
        if (queryClient.getQueryData(key) === undefined) return;
        void queryClient.invalidateQueries({ queryKey: key });
      }),
    [queryClient],
  );

  // A tax adviser is known by the role as well: when the API cannot be
  // asked, the rest of the panel still stays shut for them.
  const adviserByRole = admin?.role.key === ADVISER_ROLE_KEY;

  let state: AccountingAccessState;
  if (query.data) state = { status: "granted", access: query.data };
  else if (query.isError) {
    state = refused(query.error)
      ? { status: "none" }
      : { status: "unknown", error: query.error };
  } else state = { status: "loading" };

  const access = state.status === "granted" ? state.access : null;
  const adviser = access ? access.role === ADVISER_ROLE_KEY : adviserByRole;
  const menu: AccountingMenu = adviser ? "adviser" : access ? "owner" : "none";
  const permissions = access?.permissions ?? [];

  return {
    state,
    menu,
    access,
    first: query.dataUpdatedAt === 0 && query.errorUpdatedAt === 0,
    adviser,
    can: (permission) => permissions.includes(permission),
    reload: () => void query.refetch(),
  };
}
