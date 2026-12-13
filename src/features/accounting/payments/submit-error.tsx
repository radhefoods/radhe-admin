"use client";

import { FormError, type SubmitState } from "@/components/form/form";
import { ChangeError } from "../shared/parts";

/**
 * What the API refused and no field of the form could show. A closed month
 * is named as what it is; field problems without a field are listed.
 */
export function SubmitError({ state }: { state: SubmitState | null }) {
  if (!state) return null;
  if (Object.keys(state.unplaced).length > 0) {
    return <FormError state={state} />;
  }
  return <ChangeError error={state.error} />;
}
