"use client";

import { useMutation } from "@tanstack/react-query";
import { ReceiptText } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select } from "@/components/ui/input";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { invalidation } from "@/lib/api/query-keys";
import type { BillingWritableKind, QuotationDetail } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { routes } from "@/lib/routes";

const KINDS: { value: BillingWritableKind; label: string }[] = [
  { value: "quote", label: "Quotation" },
  { value: "delivery_note", label: "Delivery note" },
  { value: "invoice", label: "Invoice" },
];

/**
 * "Create in Billing" on a priced request of the wholesale site (billing.md,
 * section 17): a draft in Billing & Accounting with one line per pack size,
 * by the carton, at the net prices of the quotation. The request and its
 * stock are not touched. The request names only a town, so the admin lands
 * on the draft to complete the address.
 */
export function CreateInBilling({
  quotation,
  dirty,
}: {
  quotation: QuotationDetail;
  /** Prices typed and not saved: the draft would be made from other numbers. */
  dirty: boolean;
}) {
  const can = useCan();
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<BillingWritableKind>("quote");
  const create = useMutation({
    mutationFn: () => api.billing.documentFromQuotation(quotation.id, { kind }),
    meta: { invalidates: invalidation.billingFromQuotation, silent: true },
  });

  // The API makes a draft from a priced request only; an unpriced one answers 409.
  if (!can("billing.manage") || !quotation.totals) return null;

  return (
    <>
      <Button
        icon={<ReceiptText />}
        disabled={dirty}
        title={dirty ? "Save the prices first." : undefined}
        onClick={() => setOpen(true)}
      >
        Create in Billing
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Create a document in Billing?"
        description="A draft is made in Billing & Accounting from this request: one line per pack size, by the carton, at the net prices of the quotation. The request and its stock stay as they are. The request names only a town: complete the customer's address on the draft."
        facts={[{ label: "Quotation", value: quotation.number }]}
        confirmLabel="Create the draft"
        onConfirm={async () => {
          const result = await create.mutateAsync();
          notify.success("Draft created in Billing");
          router.push(routes.billingDocumentEdit(result.document.id));
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-13 font-medium text-ink">
            Document
          </label>
          <Select
            id={id}
            value={kind}
            onChange={(event) =>
              setKind(event.target.value as BillingWritableKind)
            }
          >
            {KINDS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </ConfirmDialog>
    </>
  );
}
