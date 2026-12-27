"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Ellipsis,
  ExternalLink,
  MessageSquareWarning,
  ShoppingBag,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import {
  ActionButton,
  RequirePermission,
} from "@/components/domain/permission";
import { GuestBadge } from "@/components/domain/customer";
import { Stars } from "@/components/domain/stars";
import { StatusBadge } from "@/components/domain/status-badge";
import { Timeline, type TimelineEntry } from "@/components/domain/timeline";
import {
  CopyButton,
  DateTime,
  useAdminNames,
} from "@/components/domain/values";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
  Skeleton,
} from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AdminRef,
  BillingAddress,
  OrderDetail,
  OrderHistoryEntry,
  OrderLegalVersion,
  SettableOrderStatus,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { formatDeadline } from "@/lib/format/dates";
import {
  DELIVERY_METHOD_LABEL,
  LOCALE_LABEL,
  addressLines,
  isDeletedAccount,
  personEmail,
  personName,
} from "@/lib/format/names";
import { mailtoHref, telHref } from "@/lib/links";
import { pageFailed } from "@/lib/query/page-state";
import { routes, withQuery } from "@/lib/routes";
import {
  ORDER_STATUS,
  PAYMENT_STATUS,
  humanize,
  statusMeta,
  type Tone,
} from "@/lib/status";
import {
  ORDER_CHANGEABLE_IN,
  ORDER_PATH,
  orderActionLabel,
  sortTransitions,
} from "@/lib/status/transitions";
import {
  OrderCancelDialog,
  OrderDeliveryDialog,
  OrderStatusDialog,
} from "./order-dialogs";
import { OrderItemsCard } from "./order-items";
import { PackingListButton } from "./packing-list";
import { useOrderIssues } from "@/features/issues/queries";
import { versionName } from "@/features/legal/legal";
import { useOrderReview } from "@/features/reviews/queries";
import { OrderTrustpilotLine } from "@/features/trustpilot/order-line";
import { OrderWithdrawalsCard } from "@/features/withdrawals/order-withdrawals";
import { OrderPaymentCard, refundOnItsWay } from "./order-payment";
import { OrderProfitCard } from "./order-profit";
import { OrderBoxes } from "./order-shipping";
import {
  useOrder,
  useOrderActions,
  useOrderPayment,
  type OrderActions,
} from "./queries";

/** The facts of a card of the order page: two in a row, close together. */
const facts = "grid grid-cols-2 gap-x-4 gap-y-3";

/**
 * Versions of legal texts as an order points to them: "Type, version N",
 * each leading to that version for whoever may read legal texts.
 */
function LegalVersions({ versions }: { versions: OrderLegalVersion[] }) {
  const can = useCan();
  return (
    <ul className="flex flex-col gap-0.5">
      {versions.map((entry) => (
        <li key={entry.documentId}>
          {can("legal.read") ? (
            <Link
              href={routes.legalDocument(entry.documentId)}
              className="font-medium text-link hover:underline"
            >
              {versionName(entry)}
            </Link>
          ) : (
            versionName(entry)
          )}
        </li>
      ))}
    </ul>
  );
}

/** The payment events of the history that are not a payment status (9.2). */
const PAYMENT_EVENT: Record<string, { label: string; tone: Tone }> = {
  authorized: { label: "Payment approved by the bank", tone: "moving" },
  paid: { label: "Payment captured", tone: "success" },
  failed: { label: "Payment failed", tone: "danger" },
  credited: { label: "Credit note issued", tone: "planned" },
  refunded: { label: "Refund completed", tone: "neutral" },
};

/** One line of the order's history, in words. */
function describe(entry: OrderHistoryEntry): { title: string; tone: Tone } {
  if (entry.field === "order") {
    const meta = statusMeta("order", entry.to);
    return { title: meta.label, tone: meta.tone };
  }
  if (entry.field === "payment") {
    const event = PAYMENT_EVENT[entry.to];
    if (event) return { title: event.label, tone: event.tone };
    const meta = PAYMENT_STATUS[entry.to as keyof typeof PAYMENT_STATUS];
    return meta
      ? { title: `Payment ${meta.label.toLowerCase()}`, tone: meta.tone }
      : { title: `Payment: ${humanize(entry.to)}`, tone: "neutral" };
  }
  const method =
    DELIVERY_METHOD_LABEL[entry.to as keyof typeof DELIVERY_METHOD_LABEL];
  return {
    title: method ? `Delivery method: ${method}` : `Delivery: ${entry.to}`,
    tone: "neutral",
  };
}

/** The history of an order, newest first. */
export function orderTimeline(
  entries: OrderHistoryEntry[],
  adminName: (id: string | null, admin?: AdminRef | null) => string,
): TimelineEntry[] {
  return [...entries].reverse().map((entry, index) => {
    const { title, tone } = describe(entry);
    return {
      key: `${entry.at}-${index}`,
      at: entry.at,
      title,
      tone,
      by:
        entry.by === "admin"
          ? adminName(entry.adminId, entry.admin)
          : entry.by === "customer"
            ? "The customer"
            : "The system",
      note: entry.note,
    };
  });
}

function Actions({
  order,
  actions,
}: {
  order: OrderDetail;
  actions: OrderActions;
}) {
  const can = useCan();
  const [target, setTarget] = useState<SettableOrderStatus | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const steps = sortTransitions<SettableOrderStatus>(
    ORDER_PATH as readonly SettableOrderStatus[],
    order.status as SettableOrderStatus,
    order.allowedStatuses,
  );
  const [next, ...alternatives] = steps.forward;
  const manage = can("orders.manage");
  const menu = manage && (steps.back.length > 0 || order.canCancel);

  return (
    <>
      {menu ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" aria-label="More actions for this order">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {steps.back.map((status) => (
              <DropdownMenuItem key={status} onSelect={() => setTarget(status)}>
                {orderActionLabel(order.status, status)}
              </DropdownMenuItem>
            ))}
            {order.canCancel ? (
              <DropdownMenuItem danger onSelect={() => setCancelling(true)}>
                Cancel the order
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {[...steps.aside, ...alternatives].map((status) => (
        <ActionButton
          key={status}
          permission="orders.manage"
          variant="secondary"
          className="max-sm:h-12 max-sm:flex-1 max-sm:text-base"
          onClick={() => setTarget(status)}
        >
          {orderActionLabel(order.status, status)}
        </ActionButton>
      ))}
      {next ? (
        <ActionButton
          permission="orders.manage"
          variant="primary"
          className="max-sm:h-12 max-sm:flex-1 max-sm:text-base"
          onClick={() => setTarget(next)}
        >
          {orderActionLabel(order.status, next)}
        </ActionButton>
      ) : order.status === "pending_payment" ? (
        <span className="text-13 text-ink-muted">
          Waiting for the payment: it confirms the order.
        </span>
      ) : null}

      <OrderStatusDialog
        order={order}
        to={target}
        actions={actions}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      />
      <OrderCancelDialog
        order={order}
        open={cancelling}
        actions={actions}
        onOpenChange={setCancelling}
      />
    </>
  );
}

/** An address of the order (45), a line under a line. */
function AddressLines({ address }: { address: BillingAddress }) {
  return addressLines(address).map((line, index) => (
    <span key={`${line}-${index}`} className="block">
      {line}
    </span>
  ));
}

function DeliveryCard({
  order,
  actions,
}: {
  order: OrderDetail;
  actions: OrderActions;
}) {
  const [editing, setEditing] = useState(false);
  const { delivery } = order;
  const changeable = ORDER_CHANGEABLE_IN.includes(order.status);
  return (
    <Card>
      <CardHeader
        title="Delivery"
        actions={
          changeable ? (
            <ActionButton
              permission="orders.manage"
              size="sm"
              onClick={() => setEditing(true)}
            >
              Change
            </ActionButton>
          ) : null
        }
      />
      <CardBody className="@container flex flex-col gap-3">
        {/* Where the goods go and who the invoice is made out to (45): side
            by side, one under the other where the card is narrow. Neither
            can be changed: the API has no call for it. */}
        <dl className="grid gap-x-4 gap-y-3 @xs:grid-cols-2">
          <Fact label="Shipping address">
            <address className="not-italic">
              <AddressLines address={order.deliveryAddress} />
              {order.deliveryAddress.phone ? (
                <a
                  href={telHref(order.deliveryAddress.phone)}
                  className="mt-1 block text-link hover:underline"
                >
                  {order.deliveryAddress.phone}
                </a>
              ) : null}
            </address>
          </Fact>
          {order.billingSameAsDelivery ? (
            <Fact label="Billing address">
              <span className="text-ink-muted">Same as shipping address</span>
            </Fact>
          ) : order.billingAddress ? (
            // A billing address has no phone number.
            <Fact label="Billing address">
              <address className="not-italic">
                <AddressLines address={order.billingAddress} />
              </address>
            </Fact>
          ) : null}
        </dl>
        <dl className={facts}>
          <Fact label="Method">
            {DELIVERY_METHOD_LABEL[delivery.method]}
            {delivery.trackingNumber ? (
              <span className="mt-0.5 flex flex-wrap items-center gap-1 text-13 text-ink-muted">
                <span className="tabular">{delivery.trackingNumber}</span>
                <CopyButton
                  value={delivery.trackingNumber}
                  label="Copy the tracking number"
                />
                {delivery.trackingUrl ? (
                  <a
                    href={delivery.trackingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-link hover:underline"
                  >
                    Track
                    <ExternalLink aria-hidden="true" className="size-3" />
                  </a>
                ) : null}
              </span>
            ) : null}
          </Fact>
          {delivery.dispatchedAt ? (
            <Fact label="Dispatched">
              <DateTime value={delivery.dispatchedAt} />
            </Fact>
          ) : null}
          {delivery.deliveredAt ? (
            <Fact label="Delivered">
              <DateTime value={delivery.deliveredAt} />
            </Fact>
          ) : null}
          {order.note ? (
            <Fact label="Note of the customer" className="col-span-2">
              <span className="whitespace-pre-line">“{order.note}”</span>
            </Fact>
          ) : null}
        </dl>
      </CardBody>
      {/* Priced by the box (34): the boxes and the fee as they were recorded. */}
      {order.shipping ? (
        <OrderBoxes shipping={order.shipping} items={order.items} />
      ) : null}
      <OrderDeliveryDialog
        order={order}
        open={editing}
        actions={actions}
        onOpenChange={setEditing}
      />
    </Card>
  );
}

/**
 * The customer's review of the order (28): stars and words, written once
 * after the delivery, published or not. Nothing is shown without a review.
 */
function OrderReviewCard({ order }: { order: OrderDetail }) {
  const can = useCan();
  const review = useOrderReview(order.orderNumber, can("reviews.read")).data;
  if (!review) return null;
  return (
    <Card>
      <CardHeader
        title="Review"
        description="What the customer wrote about this order, for the shop."
        actions={
          <Link
            href={routes.review(review.id)}
            className="text-13 font-medium text-link hover:underline"
          >
            Open the review
          </Link>
        }
      />
      <CardBody className="flex flex-col gap-3">
        <span className="flex flex-wrap items-center gap-3">
          <Stars value={review.rating} size="md" />
          <StatusBadge kind="review" value={review.status} />
        </span>
        <p className="text-sm whitespace-pre-line text-ink">“{review.text}”</p>
        <p className="text-13 text-ink-muted">
          {review.authorName}, <DateTime value={review.writtenAt} />
          {review.reply ? ". Answered by Radhe Foods." : "."}
        </p>
      </CardBody>
    </Card>
  );
}

/** The problem reports of the order (29), next to its returns. */
function IssuesCard({ order }: { order: OrderDetail }) {
  const issues = useOrderIssues(order.orderNumber).data;
  if (!issues || issues.items.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title="Problem reports"
        actions={
          <Link
            href={withQuery(routes.issues, {
              orderNumber: order.orderNumber,
              status: "all",
            })}
            className="text-13 font-medium text-link hover:underline"
          >
            All
          </Link>
        }
      />
      <ul className="divide-y divide-line">
        {issues.items.map((issue) => (
          <li key={issue.id}>
            <Link
              href={routes.issue(issue.id)}
              className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-sunken/70 sm:px-5"
            >
              <MessageSquareWarning
                aria-hidden="true"
                className="size-4 shrink-0 text-ink-subtle"
              />
              <span className="font-semibold text-link">
                {issue.issueNumber}
              </span>
              <StatusBadge kind="issue" value={issue.status} />
              <span className="truncate text-13 text-ink-muted">
                {issue.problems.map((problem) => humanize(problem)).join(", ")}
              </span>
              <DateTime
                value={issue.reportedAt}
                short
                className="ml-auto text-13 text-ink-muted"
              />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Returns, problem reports and messages that belong to the order. */
function Related({ order }: { order: OrderDetail }) {
  const can = useCan();
  const returns = useQuery({
    queryKey: queryKeys.returns.list({ orderNumber: order.orderNumber }),
    queryFn: ({ signal }) =>
      api.returns.list({ orderNumber: order.orderNumber }, signal),
  }).data;
  const messages = useQuery({
    queryKey: queryKeys.notifications.list({ orderId: order.id, limit: 8 }),
    queryFn: ({ signal }) =>
      api.notifications.list({ orderId: order.id, limit: 8 }, signal),
    enabled: can("notifications.read"),
  }).data;

  return (
    <>
      {returns && returns.items.length > 0 ? (
        <Card>
          <CardHeader title="Returns" />
          <ul className="divide-y divide-line">
            {returns.items.map((entry) => (
              <li key={entry.id}>
                <Link
                  href={routes.return(entry.id)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-sunken/70 sm:px-5"
                >
                  <span className="font-semibold text-link">
                    {entry.returnNumber}
                  </span>
                  <StatusBadge kind="return" value={entry.status} />
                  <DateTime
                    value={entry.requestedAt}
                    short
                    className="ml-auto text-13 text-ink-muted"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <OrderReviewCard order={order} />
      <OrderTrustpilotLine orderNumber={order.orderNumber} />
      <IssuesCard order={order} />

      {messages ? (
        <Card>
          <CardHeader
            title="Messages to the customer"
            actions={
              <Link
                href={withQuery(routes.notifications, { orderId: order.id })}
                className="text-13 font-medium text-link hover:underline"
              >
                All
              </Link>
            }
          />
          {messages.items.length === 0 ? (
            <CardBody>
              <p className="text-13 text-ink-muted">
                No message was sent for this order.
              </p>
            </CardBody>
          ) : (
            <ul className="divide-y divide-line">
              {messages.items.map((message) => (
                <li key={message.id}>
                  <Link
                    href={routes.notification(message.id)}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-sunken/70 sm:px-5"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-ink">
                        {humanize(message.type)}
                      </span>
                      <span className="text-13 text-ink-subtle">
                        {message.channel === "whatsapp" ? "WhatsApp" : "Email"}{" "}
                        · <DateTime value={message.createdAt} short />
                      </span>
                    </span>
                    <StatusBadge
                      kind="notification"
                      value={message.status}
                      className="ml-auto"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </>
  );
}

export function OrderView() {
  const { id } = useParams<{ id: string }>();
  const order = useOrder(id);
  const actions = useOrderActions(id);
  // The same answer the payment card reads (one request); needs "Payments: read".
  const refundable = useOrderPayment(id).data?.refundable;
  const can = useCan();
  const adminName = useAdminNames();
  const back = { href: routes.orders, label: "Orders" };

  if (pageFailed(order)) {
    return (
      <RequirePermission permission="orders.read">
        <PageHeader title="Order" back={back} />
        <div className={gutter}>
          {hasErrorCode(order.error, "ORDER_NOT_FOUND", "VALIDATION_FAILED") ? (
            <EmptyState
              icon={<ShoppingBag />}
              title="This order does not exist"
            >
              Check the address, or find the order by its number in the list.
            </EmptyState>
          ) : (
            <Alert
              tone="danger"
              title="The order could not be loaded"
              actions={
                <Button onClick={() => void order.refetch()}>Try again</Button>
              }
            >
              {errorMessage(order.error)}
            </Alert>
          )}
        </div>
      </RequirePermission>
    );
  }

  const data = order.data;
  if (!data) {
    return (
      <RequirePermission permission="orders.read">
        <PageHeader title={<Skeleton className="h-9 w-36" />} back={back} />
        <PageBody>
          <Skeleton className="h-72 rounded-lg" />
          <Skeleton className="h-40 rounded-lg" />
        </PageBody>
      </RequirePermission>
    );
  }

  const history = orderTimeline(data.statusHistory, adminName);
  const pending = data.status === "pending_payment";

  return (
    <RequirePermission permission="orders.read">
      <PageHeader
        back={back}
        title={
          <span className="flex items-center gap-1.5">
            {data.orderNumber}
            <CopyButton
              value={data.orderNumber}
              label="Copy the order number"
            />
          </span>
        }
        badges={
          <>
            <StatusBadge kind="order" value={data.status} />
            <StatusBadge kind="payment" value={data.paymentStatus} />
            <GuestBadge isGuest={data.isGuest} />
          </>
        }
        description={
          <>
            {personName(data.customer)} · placed{" "}
            <DateTime value={data.placedAt} />
          </>
        }
        actions={
          <>
            <PackingListButton
              order={data}
              className="max-sm:h-12 max-sm:flex-1 max-sm:text-base"
            />
            <Actions order={data} actions={actions} />
          </>
        }
      />
      <PageBody className="gap-4">
        {/* What the customer declared in the shop about this order (43).
            Nothing is shown, and nothing more is asked, without one. */}
        <OrderWithdrawalsCard orderId={data.id} />
        {data.cancellation ? (
          <Alert
            tone="info"
            title={`Cancelled: ${humanize(data.cancellation.reason).toLowerCase()}`}
          >
            {data.cancellation.by === "admin"
              ? `By ${adminName(data.cancellation.adminId, data.cancellation.admin)}`
              : data.cancellation.by === "customer"
                ? "By the customer"
                : "By the shop"}{" "}
            on <DateTime value={data.cancellation.at} />.
            {data.cancellation.text ? ` “${data.cancellation.text}”` : ""}
            {/* The order counts as waiting until its refund is complete
                (11); once one is decided, nothing waits for a decision. */}
            {!data.payment.needsRefund
              ? ""
              : refundable && refundOnItsWay(refundable)
                ? " The refund of what was paid is on its way: see the payment."
                : " What was paid waits for a refund: see the payment."}
          </Alert>
        ) : null}
        {pending ? (
          <Alert
            tone="time"
            title={
              data.payment.checkout
                ? `Waiting for the payment: the page is open until ${formatDeadline(data.payment.checkout.expiresAt)}`
                : "Waiting for the payment"
            }
          >
            The payment confirms the order; nothing is set by hand and nothing
            is reserved meanwhile. The order can still be cancelled.
          </Alert>
        ) : null}

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <OrderItemsCard order={data} actions={actions} />
            <OrderPaymentCard order={data} actions={actions} />
            <Related order={data} />
          </div>

          {/* Beside the order where the page is wide; two by two under it
              where it is not, so that the width is used. */}
          <div className="grid min-w-0 grid-cols-1 items-start gap-4 sm:max-xl:grid-cols-2">
            <Card>
              <CardHeader
                title="Customer"
                description={
                  isDeletedAccount(data.customer)
                    ? "The customer closed the account: the personal details are gone. The order stays for the books."
                    : data.isGuest
                      ? "Ordered without an account. The emails about the order carry the link that opens it."
                      : undefined
                }
              />
              <CardBody>
                <dl className={facts}>
                  <Fact label="Name">
                    {can("customers.read") ? (
                      <Link
                        href={routes.customer(data.customer.id)}
                        className="font-medium text-link hover:underline"
                      >
                        {personName(data.customer)}
                      </Link>
                    ) : (
                      personName(data.customer)
                    )}
                  </Fact>
                  <Fact label="Language">{LOCALE_LABEL[data.language]}</Fact>
                  {personEmail(data.customer) ? (
                    <Fact label="Email" className="col-span-2">
                      <span className="flex min-w-0 items-center gap-1">
                        <a
                          href={mailtoHref(personEmail(data.customer))}
                          className="truncate hover:underline"
                        >
                          {personEmail(data.customer)}
                        </a>
                        <CopyButton
                          value={personEmail(data.customer) ?? ""}
                          label="Copy the email address"
                        />
                      </span>
                    </Fact>
                  ) : null}
                  {data.customer.phone && !isDeletedAccount(data.customer) ? (
                    <Fact label="Phone">
                      <a
                        href={telHref(data.customer.phone)}
                        className="hover:underline"
                      >
                        {data.customer.phone}
                      </a>
                    </Fact>
                  ) : null}
                </dl>
              </CardBody>
            </Card>

            <DeliveryCard order={data} actions={actions} />

            <Card>
              <CardHeader title="History" />
              <CardBody>
                <Timeline entries={history} />
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Legal texts of this order"
                description="Recorded at checkout: the versions the customer accepted, and the versions of the other legal pages that were in force. A published version never changes."
              />
              <CardBody>
                <dl className={facts}>
                  <Fact label="Accepted at checkout" className="col-span-2">
                    <LegalVersions versions={data.consent.documents} />
                    <span className="mt-0.5 block text-13 text-ink-muted">
                      on <DateTime value={data.consent.acceptedAt} />
                    </span>
                  </Fact>
                  <Fact label="In force at that moment" className="col-span-2">
                    {data.consent.applicable?.length ? (
                      <LegalVersions versions={data.consent.applicable} />
                    ) : (
                      <span className="text-ink-muted">
                        None recorded. An order placed before 26 Dec 2026 has no
                        record: the history of a legal text shows which version
                        was valid on that day.
                      </span>
                    )}
                  </Fact>
                  {data.consent.ip ? (
                    <Fact label="From" className="col-span-2">
                      <span className={cn("font-mono text-xs text-ink-muted")}>
                        {data.consent.ip}
                        {data.consent.userAgent
                          ? ` · ${data.consent.userAgent}`
                          : ""}
                      </span>
                    </Fact>
                  ) : null}
                </dl>
              </CardBody>
            </Card>
          </div>
        </div>
        {/* Under the order, as wide as the page: thirteen figures a product
            need the room. Only with "Costs and profit: read"; nothing is
            asked without it. */}
        <OrderProfitCard orderId={data.id} />
        <p className="text-13 text-ink-subtle">
          Status: {ORDER_STATUS[data.status].label}. Last change{" "}
          <DateTime value={data.updatedAt} />.
        </p>
      </PageBody>
    </RequirePermission>
  );
}
