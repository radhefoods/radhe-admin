"use client";

import { useQueryClient } from "@tanstack/react-query";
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
import { LOCALE_LABEL } from "@/lib/format/names";
import { reloadIfGone, useSubscriber } from "./queries";
import { SOURCE_LABEL, unsubscribedHow } from "./rules";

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

function Details({ subscriber }: { subscriber: NewsletterSubscriber }) {
  const { consent } = subscriber;
  const how = unsubscribedHow(subscriber);
  return (
    <>
      <Group title="The address">
        <Fact label="Email address">
          <span className="break-all">{subscriber.email}</span>
        </Fact>
        <Fact label="Language of the emails">
          {LOCALE_LABEL[subscriber.locale] ?? subscriber.locale}
        </Fact>
        <Fact label="Signed up">
          <DateTime value={subscriber.subscribedAt} />
        </Fact>
        <Fact label="First signed up">
          <DateTime value={subscriber.createdAt} />
        </Fact>
      </Group>

      <Group
        title="Consent"
        note="This is all there is to show for the yes: no email confirmed the address."
      >
        <Fact label="Where">
          {SOURCE_LABEL[consent.source] ?? consent.source}
        </Fact>
        <Fact label="Agreed to the newsletter">
          <DateTime value={consent.at} />
        </Fact>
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
 * One address (`GET /newsletter/subscribers/{id}`): the consent, the first
 * sign-up, and when and how it unsubscribed. Opened from the list, which
 * hands over what it already has while the address loads.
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
          description={
            subscriber?.status === "unsubscribed"
              ? "This address gets no announcements. The record is kept; the person can sign up again in the shop."
              : "An address that signed up in the shop without an account. It gets your announcements by email."
          }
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
              <ActionButton
                permission="notifications.manage"
                variant="danger-outline"
                size="lg"
                onClick={() => onDelete(subscriber)}
              >
                Delete
              </ActionButton>
              {subscriber.status === "subscribed" ? (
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
