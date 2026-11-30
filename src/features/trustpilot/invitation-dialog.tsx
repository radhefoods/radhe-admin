"use client";

import { CircleCheck, CircleX } from "lucide-react";
import Link from "next/link";
import { CustomerName, customerOf } from "@/components/domain/customer";
import { ActionButton } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Alert, Fact, Skeleton } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import type { Id, TrustpilotInvitation } from "@/lib/api/types";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { useTrustpilotInvitation } from "./queries";
import { STATUS_MEANING, canRetry, canWithdraw, reasonText } from "./rules";

/** Who the invitation is for: the customer with a link, or a guest. */
export function Invitee({ invitation }: { invitation: TrustpilotInvitation }) {
  if (invitation.isGuest || !invitation.customerId) return <>Guest</>;
  return (
    <CustomerName
      customer={customerOf(invitation.customerId, invitation.customer)}
    />
  );
}

/** Every attempt to hand the invitation to Trustpilot, the oldest first. */
function Attempts({ invitation }: { invitation: TrustpilotInvitation }) {
  if (invitation.history.length === 0) {
    return (
      <p className="text-13 text-ink-muted">
        Trustpilot was not asked yet.
        {invitation.status === "scheduled"
          ? " The invitation goes out with the first run after it is due."
          : ""}
      </p>
    );
  }
  return (
    <ol className="glass-inset divide-y divide-line overflow-hidden rounded-lg">
      {invitation.history.map((attempt, index) => (
        <li key={index} className="flex items-start gap-3 px-3.5 py-2.5">
          {attempt.ok ? (
            <CircleCheck
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-success-fg"
            />
          ) : (
            <CircleX
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-danger-fg"
            />
          )}
          <span className="flex min-w-0 flex-col">
            <span className="text-sm text-ink">
              Attempt {index + 1}: {attempt.ok ? "accepted" : "failed"}
              {attempt.status ? ` (${attempt.status})` : ""}
            </span>
            <DateTime value={attempt.at} className="text-13 text-ink-subtle" />
            {attempt.error ? (
              <span className="text-13 break-words text-danger-fg">
                {attempt.error}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Details({ invitation }: { invitation: TrustpilotInvitation }) {
  const reason = reasonText(invitation.reason);
  return (
    <>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <Fact label="Order">
          <Link
            href={routes.order(invitation.orderId)}
            className="font-medium text-accent-text tabular hover:underline"
          >
            {invitation.orderNumber}
          </Link>
        </Fact>
        <Fact label="Customer">
          <Invitee invitation={invitation} />
        </Fact>
        <Fact label="Email address">
          {invitation.email ? (
            <span className="break-all">{invitation.email}</span>
          ) : (
            "Removed with the account"
          )}
        </Fact>
        <Fact label="Language">
          {LOCALE_LABEL[invitation.locale] ?? invitation.locale}
        </Fact>
        <Fact label="Delivered">
          <DateTime value={invitation.deliveredAt} />
        </Fact>
        <Fact label="Due">
          <DateTime value={invitation.sendAt} />
        </Fact>
        {invitation.nextAttemptAt ? (
          <Fact label="Next attempt">
            <DateTime value={invitation.nextAttemptAt} />
          </Fact>
        ) : null}
        {invitation.sentAt ? (
          <Fact label="Sent">
            <DateTime value={invitation.sentAt} />
          </Fact>
        ) : null}
        {reason ? <Fact label="Reason">{reason}</Fact> : null}
        {invitation.changedBy ? (
          <Fact label="Changed by">{invitation.changedBy.name}</Fact>
        ) : null}
        {invitation.templateId ? (
          <Fact label="Template">
            <span className="font-mono text-xs break-all">
              {invitation.templateId}
            </span>
          </Fact>
        ) : null}
        {invitation.lastError ? (
          <Fact label="Last error" className="sm:col-span-2">
            <span className="break-words text-danger-fg">
              {invitation.lastError}
            </span>
          </Fact>
        ) : null}
      </dl>
      <section aria-label="Attempts" className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold text-ink-subtle">
          {invitation.history.length > 0
            ? plural(invitation.history.length, "attempt")
            : "Attempts"}
        </h3>
        <Attempts invitation={invitation} />
      </section>
    </>
  );
}

/**
 * One invitation with every attempt (`GET /trustpilot/invitations/{id}`).
 * A failed one can be sent again, one that waits can be withdrawn; both
 * are confirmed by the list, one invitation at a time.
 */
export function InvitationDialog({
  id,
  row,
  onClose,
  onRetry,
  onWithdraw,
}: {
  /** The invitation to show; `undefined`: closed. */
  id: Id | undefined;
  /** The row of the list, shown until the invitation itself has loaded. */
  row?: TrustpilotInvitation;
  onClose: () => void;
  onRetry: (invitation: TrustpilotInvitation) => void;
  onWithdraw: (invitation: TrustpilotInvitation) => void;
}) {
  const query = useTrustpilotInvitation(id, row);
  const invitation = query.data;
  return (
    <Dialog
      open={Boolean(id)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        <DialogHeader
          title={
            <span className="flex flex-wrap items-center gap-2.5">
              Invitation
              {invitation ? (
                <StatusBadge
                  kind="trustpilotInvitation"
                  value={invitation.status}
                />
              ) : null}
            </span>
          }
          description={
            invitation
              ? STATUS_MEANING[invitation.status]
              : "An invitation to review Radhe Foods on Trustpilot."
          }
        />
        <DialogBody className="gap-5">
          {query.isError && !invitation ? (
            <Alert
              tone="danger"
              title="The invitation could not be loaded"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {errorMessage(query.error)}
            </Alert>
          ) : invitation ? (
            <Details invitation={invitation} />
          ) : (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-32 rounded-lg" />
              <Skeleton className="h-20 rounded-lg" />
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" size="lg">
              Close
            </Button>
          </DialogClose>
          {invitation && canWithdraw(invitation.status) ? (
            <ActionButton
              permission="reviews.manage"
              variant="danger-outline"
              size="lg"
              onClick={() => onWithdraw(invitation)}
            >
              Withdraw
            </ActionButton>
          ) : null}
          {invitation && canRetry(invitation.status) ? (
            <ActionButton
              permission="reviews.manage"
              variant="primary"
              size="lg"
              onClick={() => onRetry(invitation)}
            >
              Send again
            </ActionButton>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
