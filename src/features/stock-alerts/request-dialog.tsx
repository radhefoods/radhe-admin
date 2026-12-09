"use client";

import Link from "next/link";
import type { ReactNode } from "react";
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
import { DeliveryBadge, DeliveryLine } from "@/features/notifications/delivery";
import { errorMessage } from "@/lib/api/error-text";
import type { Id, StockAlert } from "@/lib/api/types";
import { LOCALE_LABEL, plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { useStockAlert } from "./queries";
import {
  FAILED_EMAIL_HINT,
  SOURCE_LABEL,
  STATUS_MEANING,
  canCancel,
  closedByText,
  emailFailed,
  packName,
  triggerText,
} from "./rules";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <h3 className="text-xs font-semibold text-ink-subtle">{title}</h3>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

/** Who asked: the customer with a link, or a visitor without an account. */
export function Requester({ alert }: { alert: StockAlert }) {
  if (!alert.customerId) return <>Guest</>;
  return (
    <CustomerName customer={customerOf(alert.customerId, alert.customer)} />
  );
}

function Details({ alert }: { alert: StockAlert }) {
  const { product, consent, notification } = alert;
  const closedBy = closedByText(alert);
  const trigger = triggerText(alert);
  return (
    <>
      <Group title="The request">
        <Fact label="Email address">
          <span className="break-all">{alert.email}</span>
        </Fact>
        <Fact label="Customer">
          <Requester alert={alert} />
        </Fact>
        <Fact label="Pack size">
          {product.inCatalogue ? (
            <Link
              href={routes.product(product.productId)}
              className="font-medium text-link hover:underline"
            >
              {packName(product)}
            </Link>
          ) : (
            "No longer in the catalogue"
          )}
        </Fact>
        <Fact label="SKU">
          <span className="tabular">{product.sku}</span>
          {product.brand ? `, ${product.brand}` : ""}
        </Fact>
        <Fact label="Asked">
          <DateTime value={alert.requestedAt} />
        </Fact>
        <Fact label="How often">
          {alert.requests === 1
            ? "Once"
            : `${plural(alert.requests, "time")}: this address asked for this pack size before`}
        </Fact>
        <Fact label="Language of the email">
          {LOCALE_LABEL[alert.locale] ?? alert.locale}
        </Fact>
      </Group>

      <Group title="Consent">
        <Fact label="How">{SOURCE_LABEL[alert.source]}</Fact>
        <Fact label="Agreed to the email">
          <DateTime value={consent.at} />
        </Fact>
        <Fact label="Address confirmed">
          {consent.confirmedAt ? (
            <DateTime value={consent.confirmedAt} />
          ) : alert.source === "account" ? (
            "Not needed: the account proves the address"
          ) : alert.status === "unconfirmed" ? (
            "Not yet"
          ) : (
            "Not asked for: visitors did not have to confirm"
          )}
        </Fact>
        {alert.expiresAt ? (
          <Fact label="Deletes itself">
            <DateTime value={alert.expiresAt} />
          </Fact>
        ) : null}
      </Group>

      {emailFailed(alert) ? (
        <Alert tone="warning">{FAILED_EMAIL_HINT}</Alert>
      ) : null}

      {alert.notifiedAt || notification ? (
        <Group title="The email">
          <Fact label="Told">
            {alert.notifiedAt ? (
              <DateTime value={alert.notifiedAt} />
            ) : notification?.status === "queued" ||
              notification?.status === "sending" ? (
              "Not yet: the email is on its way"
            ) : notification?.status === "failed" ? (
              "No: the email failed"
            ) : (
              <DateTime value={null} />
            )}
          </Fact>
          {trigger ? <Fact label="How">{trigger}</Fact> : null}
          {notification ? (
            <>
              <Fact label="Email">
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    kind="notification"
                    value={notification.status}
                  />
                  <DeliveryBadge delivery={notification.delivery} />
                  <Link
                    href={routes.notification(notification.id)}
                    className="font-medium text-link hover:underline"
                  >
                    Open the message
                  </Link>
                </span>
              </Fact>
              <Fact label="Attempts">{notification.attempts}</Fact>
              <Fact label="Delivery" className="sm:col-span-2">
                <DeliveryLine
                  delivery={notification.delivery}
                  status={notification.status}
                />
              </Fact>
              {notification.lastError ? (
                <Fact label="Why it failed" className="sm:col-span-2">
                  <span className="text-danger-fg">
                    {notification.lastError}
                  </span>
                </Fact>
              ) : null}
            </>
          ) : null}
        </Group>
      ) : null}

      {alert.closedAt ? (
        <Group title="How it ended">
          <Fact label="Closed">
            <DateTime value={alert.closedAt} />
          </Fact>
          {closedBy ? <Fact label="By">{closedBy}</Fact> : null}
          {alert.closeReason ? (
            <Fact label="Reason" className="sm:col-span-2">
              {alert.closeReason}
            </Fact>
          ) : null}
        </Group>
      ) : null}
    </>
  );
}

/**
 * One request (`GET /stock-alerts/{id}`): the consent, how often the
 * address asked, how the email went and who closed it. Opened from the
 * list, which hands over what it already has while the request loads.
 */
export function RequestDialog({
  id,
  row,
  onClose,
  onCancel,
}: {
  /** The request to show; `undefined`: closed. */
  id: Id | undefined;
  /** The row of the list, shown until the request itself has loaded. */
  row?: StockAlert;
  onClose: () => void;
  /** The admin wants to take the request back. */
  onCancel: (alert: StockAlert) => void;
}) {
  const query = useStockAlert(id, row);
  const alert = query.data;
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
              Request
              {alert ? (
                <StatusBadge kind="stockAlert" value={alert.status} />
              ) : null}
            </span>
          }
          description={
            alert
              ? STATUS_MEANING[alert.status]
              : "A request to be told when a pack size is back."
          }
        />
        <DialogBody className="gap-5">
          {query.isError && !alert ? (
            <Alert
              tone="danger"
              title="The request could not be loaded"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {errorMessage(query.error)}
            </Alert>
          ) : alert ? (
            <Details alert={alert} />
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
          {alert && canCancel(alert.status) ? (
            <ActionButton
              permission="notifications.manage"
              variant="danger-outline"
              size="lg"
              onClick={() => onCancel(alert)}
            >
              Cancel the request
            </ActionButton>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
