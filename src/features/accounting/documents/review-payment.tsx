"use client";

import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { Card, CardBody, CardHeader, Fact } from "@/components/ui/surface";
import { MovementDialog } from "@/features/accounting/payments/movement-dialog";
import type { AccountingDocumentDetail } from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { AccountingAction } from "../shared/access";
import { cents, day, moment } from "../shared/format";

/**
 * What is paid of the document, as the API states it: the status comes
 * from the money movements assigned to it and from nothing else. A
 * payment is recorded as a movement, never ticked off here.
 */
export function ReviewPayment({
  document,
}: {
  document: AccountingDocumentDetail;
}) {
  const [recording, setRecording] = useState(false);
  const { payment } = document;
  const approved = document.status === "approved";
  const open = payment.status === "unpaid" || payment.status === "partial";

  return (
    <Card>
      <CardHeader
        title="Payment"
        actions={
          approved && open ? (
            <AccountingAction
              permission="accounting.payments"
              quiet
              size="sm"
              onClick={() => setRecording(true)}
            >
              Record payment
            </AccountingAction>
          ) : null
        }
      />
      <CardBody className="flex flex-col gap-3">
        <div>
          <StatusBadge kind="accountingPayment" value={payment.status} />
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Fact label="Paid">
            <span className="tabular">{cents(payment.paidAmount)}</span>
          </Fact>
          <Fact label="Outstanding">
            <span className="tabular">{cents(payment.outstanding)}</span>
          </Fact>
          <Fact label="Due">{day(document.dueDate)}</Fact>
          <Fact label="Last paid">{moment(payment.lastPaidAt)}</Fact>
        </dl>
        {payment.status === "not_applicable" ? (
          <p className="text-13 text-ink-muted">
            {approved
              ? "Nothing of this document is to pay."
              : "A document counts as a bill to pay only once it is approved."}
          </p>
        ) : null}
        {document.kind === "credit_note" ? (
          <p className="text-13 text-ink-muted">
            A credit note counts negative: what is outstanding is money that
            comes back.
          </p>
        ) : null}
        {document.paidPrivately ? (
          <p className="text-13 text-ink-muted">
            Paid privately: it counts as paid on the invoice date and as money
            the owner put in. No movement on a business account is needed.
          </p>
        ) : null}
        <p className="text-13 text-ink-muted">
          The movements that pay it are in{" "}
          <Link
            href={routes.accountingPayments}
            className="font-medium text-link hover:underline"
          >
            Payments & Transactions
          </Link>
          .
        </p>
      </CardBody>
      {recording ? (
        <MovementDialog
          preset={{ type: "payment", documentId: document.id }}
          onClose={() => setRecording(false)}
        />
      ) : null}
    </Card>
  );
}
