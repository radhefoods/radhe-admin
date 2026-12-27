"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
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
import type { Id, NewsletterSubscriber } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { LOCALE_LABEL } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { reloadIfGone, useSubscriber } from "./queries";
import {
  SOURCE_LABEL,
  SUBSCRIPTION_SOURCE,
  unconfirmedText,
  unsubscribedHow,
} from "./rules";
import { SubscriptionSourceTag } from "./subscription-source-tag";

function Group({
  title,
  note,
  children,
}: {
  title: string;
  /** A sentence under the facts. */
  note?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <h3 className="text-xs font-semibold text-ink-subtle">{title}</h3>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>
      {note ? <p className="text-13 text-ink-muted">{note}</p> : null}
    </section>
  );
}

const NOT_RECORDED = <span className="text-ink-subtle">Not recorded</span>;

/**
 * The customer account of an entry, as a link to its page for an admin who
 * may read customers. An account without a name still gets its link.
 */
function CustomerLink({
  customer,
}: {
  customer: NonNullable<NewsletterSubscriber["customer"]>;
}) {
  const can = useCan();
  if (!can("customers.read")) {
    return (
      <>{customer.name ?? <span className="text-ink-subtle">No name</span>}</>
    );
  }
  return (
    <Link
      href={routes.customer(customer.id)}
      className="font-medium text-link hover:underline"
    >
      {customer.name ?? "Open the customer"}
    </Link>
  );
}

function Details({ subscriber }: { subscriber: NewsletterSubscriber }) {
  const { consent, customer } = subscriber;
  const how = unsubscribedHow(subscriber);
  const source = SUBSCRIPTION_SOURCE[subscriber.subscriptionSource];
  return (
    <>
      <Group title={customer ? "The customer" : "The address"}>
        <Fact label="Email address">
          <span className="break-all">{subscriber.email}</span>
        </Fact>
        {customer ? (
          <Fact label="Customer">
            <CustomerLink customer={customer} />
          </Fact>
        ) : null}
        <Fact label="Language of the emails">
          {LOCALE_LABEL[subscriber.locale] ?? subscriber.locale}
        </Fact>
        <Fact
          label={subscriber.status === "pending" ? "Asked on" : "Signed up"}
        >
          <DateTime value={subscriber.subscribedAt} />
        </Fact>
        {/* For an address its first sign-up; for a customer the account. */}
        <Fact label={customer ? "Account created" : "First signed up"}>
          <DateTime value={subscriber.createdAt} />
        </Fact>
      </Group>

      <Group
        title="Consent"
        note={
          subscriber.status === "pending"
            ? "The yes counts when the link of the confirmation email is used. Until then this address gets nothing."
            : "This is what was recorded with the yes. The whole proof, with the words of the box, is in the tab Consent records."
        }
      >
        <Fact label="Subscription source">
          <span className="flex flex-col items-start gap-1">
            <SubscriptionSourceTag value={subscriber.subscriptionSource} />
            {source ? (
              <span className="text-13 text-ink-muted">{source.hint}.</span>
            ) : null}
          </span>
        </Fact>
        <Fact label="Where">
          {SOURCE_LABEL[consent.source] ?? consent.source}
        </Fact>
        <Fact label="Agreed to the newsletter">
          <DateTime value={consent.at} />
        </Fact>
        {/* `undefined`: an API that does not send the field yet. */}
        {consent.confirmedAt !== undefined ? (
          <Fact label="Confirmed on">
            {consent.confirmedAt ? (
              <DateTime value={consent.confirmedAt} />
            ) : (
              <span className="text-ink-muted">
                {unconfirmedText(subscriber)}
              </span>
            )}
          </Fact>
        ) : null}
        <Fact label="IP address">
          {consent.ip ? (
            <span className="break-all tabular">{consent.ip}</span>
          ) : (
            NOT_RECORDED
          )}
        </Fact>
        <Fact label="Browser" className="sm:col-span-2">
          {consent.userAgent ? (
            <span className="break-words">{consent.userAgent}</span>
          ) : (
            NOT_RECORDED
          )}
        </Fact>
      </Group>

      {subscriber.status === "unsubscribed" ? (
        <Group title="Unsubscribed">
          <Fact label="When">
            <DateTime value={subscriber.unsubscribedAt} />
          </Fact>
          {how ? <Fact label="How">{how}</Fact> : null}
        </Group>
      ) : null}
    </>
  );
}

/**
 * What the details say under their title: what the entry is, and what it
 * gets.
 */
function describe(subscriber: NewsletterSubscriber | undefined): string {
  if (subscriber?.status === "pending") {
    return "This address ticked the box but has not used the link of the confirmation email yet. It gets nothing; the request deletes itself after 7 days.";
  }
  if (subscriber?.customer) {
    return subscriber.status === "unsubscribed"
      ? "The news of this customer account are switched off: it gets no announcements. The customer can switch them on again in the profile."
      : "A customer account with the news switched on. It gets your announcements.";
  }
  return subscriber?.status === "unsubscribed"
    ? "This address gets no announcements. The record is kept; the person can sign up again in the shop."
    : "An address without an account that said yes to news. It gets your announcements by email.";
}

/**
 * One entry (`GET /newsletter/subscribers/{id}`): the subscription source,
 * the consent, the link to the customer where the entry is an account, and
 * when and how it unsubscribed. Opened from the list, which hands over
 * what it already has while the entry loads.
 */
export function SubscriberDialog({
  id,
  row,
  onClose,
  onUnsubscribe,
  onDelete,
}: {
  /** The address to show; `undefined`: closed. */
  id: Id | undefined;
  /** The row of the list, shown until the address itself has loaded. */
  row?: NewsletterSubscriber;
  onClose: () => void;
  onUnsubscribe: (subscriber: NewsletterSubscriber) => void;
  onDelete: (subscriber: NewsletterSubscriber) => void;
}) {
  const query = useSubscriber(id, row);
  const subscriber = query.data;
  const client = useQueryClient();
  // The record is gone: the list is read again, so that its row goes too.
  useEffect(() => {
    if (query.error) reloadIfGone(client, query.error);
  }, [client, query.error]);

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
              Newsletter subscriber
              {subscriber ? (
                <StatusBadge kind="newsletter" value={subscriber.status} />
              ) : null}
            </span>
          }
          description={describe(subscriber)}
        />
        <DialogBody className="gap-5">
          {query.isError && !subscriber ? (
            <Alert
              tone="danger"
              title="The address could not be loaded"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {errorMessage(query.error)}
            </Alert>
          ) : subscriber ? (
            <Details subscriber={subscriber} />
          ) : (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-24 rounded-lg" />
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
          {subscriber ? (
            <>
              {/* A customer is not deleted here: the entry is the account. */}
              {subscriber.customer ? null : (
                <ActionButton
                  permission="notifications.manage"
                  variant="danger-outline"
                  size="lg"
                  onClick={() => onDelete(subscriber)}
                >
                  Delete
                </ActionButton>
              )}
              {subscriber.status === "subscribed" ||
              subscriber.status === "pending" ? (
                <ActionButton
                  permission="notifications.manage"
                  size="lg"
                  onClick={() => onUnsubscribe(subscriber)}
                >
                  Unsubscribe
                </ActionButton>
              ) : null}
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
