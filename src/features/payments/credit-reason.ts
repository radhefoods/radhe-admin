import type { CreditReason } from "@/lib/api/types";

/**
 * Why a credit note was written. With `cancellation` it is the
 * cancellation invoice (Stornorechnung) of a cancelled order: it takes back
 * all that the invoice and its earlier credit notes left on the bill.
 */
export const CREDIT_REASON_LABELS: Record<CreditReason, string> = {
  return: "Return",
  adjustment: "Adjustment",
  cancellation: "Cancellation invoice",
};

/** The label of a credit reason; a credit note without one is an adjustment. */
export function creditReasonLabel(reason: CreditReason | null): string {
  return CREDIT_REASON_LABELS[reason ?? "adjustment"];
}
