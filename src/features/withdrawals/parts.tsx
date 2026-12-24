"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { notify } from "@/components/ui/toast";
import type { Withdrawal, WithdrawalOrder } from "@/lib/api/types";
import { formatDateTimeSeconds } from "@/lib/format/dates";
import { routes } from "@/lib/routes";
import { useLinkWithdrawal } from "./queries";
import { LINK_CHANGES_NOTHING, declarationOf } from "./rules";

/**
 * When a declaration reached the server, to the second and with the German
 * zone: the moment the confirmation of receipt names.
 */
export function ReceivedAt({ value }: { value: string }) {
  return (
    <time dateTime={value} className="tabular">
      {formatDateTimeSeconds(value)}
    </time>
  );
}

/** The order of a declaration as a link to its page; a link made by hand says so. */
export function LinkedOrder({ order }: { order: WithdrawalOrder }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Link
        href={routes.order(order.id)}
        className="font-semibold text-link hover:underline"
      >
        {order.orderNumber}
      </Link>
      {order.how === "manual" ? <Badge dot={false}>manual</Badge> : null}
    </span>
  );
}

/**
 * The question before a link made by hand is taken away
 * (`PUT /withdrawals/{id}/order` with `orderId: null`). The declaration
 * stays and waits for an order again.
 */
export function RemoveLinkDialog({
  withdrawal,
  onClose,
}: {
  /** The declaration whose link goes; `null`: closed. */
  withdrawal: Withdrawal | null;
  onClose: () => void;
}) {
  const link = useLinkWithdrawal();
  return (
    <ConfirmDialog
      open={withdrawal !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Remove the link to this order?"
      description={`The declaration is kept and goes back to the ones without an order, where it can be linked again. ${LINK_CHANGES_NOTHING}`}
      facts={
        withdrawal
          ? [
              { label: "Declared by", value: withdrawal.name },
              {
                label: "Order number as written",
                value: withdrawal.orderNumber,
              },
              ...(withdrawal.order
                ? [
                    {
                      label: "Linked order",
                      value: withdrawal.order.orderNumber,
                    },
                  ]
                : []),
            ]
          : []
      }
      confirmLabel="Remove the link"
      cancelLabel="Keep the link"
      onConfirm={async () => {
        if (!withdrawal) return;
        await link.mutateAsync({ id: withdrawal.id, orderId: null });
        notify.success("The link is removed", declarationOf(withdrawal));
      }}
    />
  );
}
