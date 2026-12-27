"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Can } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import { Alert, Fact } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import type { Id, Withdrawal } from "@/lib/api/types";
import { plural } from "@/lib/format/names";
import { ReceivedAt, RemoveLinkDialog } from "./parts";
import { useOrderWithdrawals } from "./queries";
import { NOTHING_CHANGED, linkedHow, statusOf, withdrawalRoute } from "./rules";

/**
 * "Withdrawal declared", at the top of an order
 * (`GET /withdrawals?orderId=`): what the customer declared in the shop,
 * as written, with the moment it arrived and its status, and a link that
 * opens the declaration, where it is decided. Nothing is shown for an
 * order without a declaration. A link made by hand can be a mistake, so
 * an admin with "Orders: manage" can take it away while the declaration
 * is undecided.
 */
export function OrderWithdrawalsCard({ orderId }: { orderId: Id }) {
  const query = useOrderWithdrawals(orderId);
  const [removing, setRemoving] = useState<Withdrawal | null>(null);
  const declarations = query.data ?? [];

  if (query.isError && !query.data) {
    return (
      <Alert
        tone="danger"
        title="Whether a withdrawal was declared for this order could not be loaded"
        actions={
          <Button onClick={() => void query.refetch()}>Try again</Button>
        }
      >
        {errorMessage(query.error)}
      </Alert>
    );
  }
  if (declarations.length === 0) return null;

  return (
    <section
      aria-label="Withdrawal declared"
      className="rounded-xl border border-gold-line bg-gold-soft"
    >
      <div className="flex items-start gap-2.5 px-4 py-3 sm:px-5">
        <TriangleAlert
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-gold"
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-sm leading-snug font-semibold text-ink">
            Withdrawal declared
          </h2>
          <p className="text-13 leading-snug text-ink-muted">
            {declarations.length === 1
              ? "The customer declared in the shop to withdraw from the contract. This is the declaration as written."
              : `${plural(declarations.length, "declaration")} of withdrawal reached the shop for this order, the newest first, as written.`}
          </p>
        </div>
      </div>
      <ul aria-label="Declarations of withdrawal for this order">
        {declarations.map((withdrawal) => (
          <li
            key={withdrawal.id}
            className="border-t border-gold-line px-4 py-3 sm:px-5"
          >
            <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <StatusBadge kind="withdrawal" value={statusOf(withdrawal)} />
              <Link
                href={withdrawalRoute(withdrawal.id)}
                aria-label={`Open the declaration of ${withdrawal.name}`}
                className="text-13 font-semibold text-link hover:underline"
              >
                {statusOf(withdrawal) === "received"
                  ? "Open the declaration to decide it"
                  : "Open the declaration"}
              </Link>
            </p>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
              <Fact label="Received">
                <ReceivedAt value={withdrawal.receivedAt} />
              </Fact>
              <Fact label="Name">{withdrawal.name}</Fact>
              <Fact label="Order number as written">
                {withdrawal.orderNumber}
              </Fact>
              <Fact label="Email address">
                <span className="break-all">{withdrawal.email}</span>
              </Fact>
              {withdrawal.items ? (
                <Fact label="Goods" className="sm:col-span-2">
                  <span className="whitespace-pre-line">
                    {withdrawal.items}
                  </span>
                </Fact>
              ) : null}
              {withdrawal.order ? (
                <Fact label="Link to this order" className="sm:col-span-2">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {linkedHow(withdrawal.order)}
                    {withdrawal.order.how === "manual" &&
                    statusOf(withdrawal) === "received" ? (
                      <Can permission="orders.manage">
                        <Button
                          size="sm"
                          aria-label={`Remove the link of the declaration of ${withdrawal.name}`}
                          onClick={() => setRemoving(withdrawal)}
                        >
                          Remove link
                        </Button>
                      </Can>
                    ) : null}
                  </span>
                </Fact>
              ) : null}
            </dl>
          </li>
        ))}
      </ul>
      <p className="border-t border-gold-line px-4 py-3 text-13 text-ink-muted sm:px-5">
        {NOTHING_CHANGED}
      </p>
      <RemoveLinkDialog
        withdrawal={removing}
        onClose={() => setRemoving(null)}
      />
    </section>
  );
}
