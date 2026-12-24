"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { SearchField } from "@/components/data/filter-bar";
import { ActionButton } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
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
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type { Id, OrderSummary, Withdrawal } from "@/lib/api/types";
import { LOCALE_LABEL, personEmail, personName } from "@/lib/format/names";
import { LinkedOrder, ReceivedAt, RemoveLinkDialog } from "./parts";
import { useLinkWithdrawal, useWithdrawal } from "./queries";
import {
  LINK_CHANGES_NOTHING,
  NO_ORDER_FOUND,
  declarationOf,
  linkActions,
} from "./rules";

/** How many orders the search of the dialog shows. */
const SEARCH_LIMIT = 8;
/** The shortest text the search asks the API for. */
const SEARCH_MIN = 2;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <h3 className="text-xs font-semibold text-ink-subtle">{title}</h3>
      {children}
    </section>
  );
}

const factGrid = "grid gap-x-6 gap-y-3 sm:grid-cols-2";

/** Every field of a declaration, and the order it belongs to. */
function Details({ withdrawal }: { withdrawal: Withdrawal }) {
  const { order } = withdrawal;
  return (
    <>
      <Group title="The declaration">
        <dl className={factGrid}>
          <Fact label="Received">
            <ReceivedAt value={withdrawal.receivedAt} />
          </Fact>
          <Fact label="Language of the confirmation of receipt">
            {LOCALE_LABEL[withdrawal.locale] ?? withdrawal.locale}
          </Fact>
          <Fact label="Name">{withdrawal.name}</Fact>
          <Fact label="Email address">
            <span className="break-all">{withdrawal.email}</span>
          </Fact>
          <Fact label="Order number as written">{withdrawal.orderNumber}</Fact>
          <Fact label="Goods" className="sm:col-span-2">
            {withdrawal.items ? (
              <span className="whitespace-pre-line">{withdrawal.items}</span>
            ) : (
              <span className="text-ink-subtle">Not said</span>
            )}
          </Fact>
        </dl>
        <p className="text-13 text-ink-muted">
          Everything is kept as the customer wrote it. The customer was sent a
          confirmation of receipt with this content and this time.
        </p>
      </Group>

      <Group title="The order">
        {order ? (
          <>
            <dl className={factGrid}>
              <Fact label="Order">
                <LinkedOrder order={order} />
              </Fact>
              <Fact label="How it was linked">
                {order.how === "automatic"
                  ? "Automatically, by the order number and the email address the customer gave"
                  : order.linkedByAdmin
                    ? `By hand, by ${order.linkedByAdmin.name}`
                    : "By hand, by an admin"}
              </Fact>
              <Fact label="Linked">
                <DateTime value={order.linkedAt} />
              </Fact>
            </dl>
            <p className="text-13 text-ink-muted">
              {order.how === "automatic"
                ? "This link cannot be changed: the customer named this order. "
                : "A link made by hand can be changed or removed. "}
              Nothing about the order was changed; cancelling, returning and
              refunding are done on the page of the order.
            </p>
          </>
        ) : (
          <Alert tone="warning" title="No order">
            {NO_ORDER_FOUND} Find the order and link the declaration to it by
            hand.
          </Alert>
        )}
      </Group>
    </>
  );
}

/** One order of the search, with the button that links the declaration to it. */
function OrderChoice({
  order,
  current,
  pending,
  onChoose,
}: {
  order: OrderSummary;
  /** The declaration is linked to this order already. */
  current: boolean;
  pending: boolean;
  onChoose: (order: OrderSummary) => void;
}) {
  const email = personEmail(order.customer);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">{order.orderNumber}</span>
          <StatusBadge kind="order" value={order.status} />
        </span>
        <span className="text-13 break-words text-ink-muted">
          {personName(order.customer)}
          {email ? ` · ${email}` : ""}
        </span>
        <span className="text-13 text-ink-subtle">
          Placed <DateTime value={order.placedAt} />
        </span>
      </span>
      {current ? (
        <Badge tone="success">Linked now</Badge>
      ) : (
        <Button
          size="sm"
          variant="primary"
          disabled={pending}
          aria-label={`Link to ${order.orderNumber}`}
          onClick={() => onChoose(order)}
        >
          Link
        </Button>
      )}
    </li>
  );
}

/**
 * "Link to an order" and "Change order": the admin finds the order with
 * the search of the orders list (`GET /orders?q=`: number, name, email or
 * phone) and the panel sends its id with `PUT /withdrawals/{id}/order`.
 * The search starts with the order number the customer wrote.
 */
function LinkOrder({
  withdrawal,
  onDone,
  onRefused,
}: {
  withdrawal: Withdrawal;
  /** The link is saved: back to the details, which show the answer. */
  onDone: () => void;
  /**
   * The API refused because the declaration is not what the panel showed
   * (linked by itself meanwhile, or gone): back to the details, which are
   * read again and say why.
   */
  onRefused: (error: unknown) => void;
}) {
  const [text, setText] = useState(withdrawal.orderNumber);
  const link = useLinkWithdrawal();
  const q = text.trim();
  const searching = q.length >= SEARCH_MIN;
  const orders = useQuery({
    queryKey: [
      ...queryKeys.orders.list({ q, limit: SEARCH_LIMIT }),
      "withdrawal-link",
    ] as const,
    queryFn: ({ signal }) =>
      api.orders.list({ q, limit: SEARCH_LIMIT }, signal),
    enabled: searching,
  });
  const found = searching ? orders.data?.items : undefined;

  const choose = (order: OrderSummary) => {
    link.mutate(
      { id: withdrawal.id, orderId: order.id },
      {
        onSuccess: () => {
          notify.success(
            `Linked to ${order.orderNumber}`,
            declarationOf(withdrawal),
          );
          onDone();
        },
        onError: (error) => {
          if (
            hasErrorCode(error, "WITHDRAWAL_LINK_FIXED", "WITHDRAWAL_NOT_FOUND")
          ) {
            onRefused(error);
          }
        },
      },
    );
  };

  return (
    <>
      <dl className="glass-inset grid gap-x-6 gap-y-3 rounded-lg p-3 sm:grid-cols-3">
        <Fact label="Declared by">{withdrawal.name}</Fact>
        <Fact label="Order number as written">{withdrawal.orderNumber}</Fact>
        <Fact label="Email address">
          <span className="break-all">{withdrawal.email}</span>
        </Fact>
      </dl>
      <div className="flex flex-col gap-2">
        <SearchField
          label="Search the orders"
          placeholder="Order number, name or email"
          value={text}
          minLength={SEARCH_MIN}
          onChange={setText}
          className="sm:w-full"
        />
        {link.isError ? (
          <Alert tone="danger" title="The declaration was not linked">
            {errorMessage(link.error)}
          </Alert>
        ) : null}
        {!searching ? (
          <p className="pt-1 text-13 text-ink-muted">
            Type at least two characters of the order number, the name or the
            email address of the customer.
          </p>
        ) : orders.isError ? (
          <Alert
            tone="danger"
            title="The orders could not be searched"
            actions={
              <Button onClick={() => void orders.refetch()}>Try again</Button>
            }
          >
            {errorMessage(orders.error)}
          </Alert>
        ) : !found ? (
          <div className="flex flex-col gap-2 pt-1">
            <Skeleton className="h-14 rounded-lg" />
            <Skeleton className="h-14 rounded-lg" />
          </div>
        ) : found.length === 0 ? (
          <p className="pt-1 text-13 text-ink-muted">
            No order matches “{q}”. Try the name or the email address of the
            customer.
          </p>
        ) : (
          <ul
            aria-label="Orders found"
            className="glass-inset divide-y divide-line overflow-hidden rounded-lg"
          >
            {found.map((order) => (
              <OrderChoice
                key={order.id}
                order={order}
                current={order.id === withdrawal.order?.id}
                pending={link.isPending}
                onChoose={choose}
              />
            ))}
          </ul>
        )}
      </div>
      <p className="text-13 text-ink-muted">{LINK_CHANGES_NOTHING}</p>
    </>
  );
}

/** What stands in the dialog: the declaration, or the search for its order. */
function Content({
  withdrawal,
  loading,
  error,
  onRetry,
}: {
  withdrawal: Withdrawal | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const [linking, setLinking] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Why the last attempt to link was refused, said on the details.
  const [refused, setRefused] = useState<unknown>(null);
  const actions = withdrawal ? linkActions(withdrawal) : "fixed";

  if (withdrawal && linking && actions !== "fixed") {
    return (
      <>
        <DialogHeader
          title={actions === "change" ? "Change order" : "Link to an order"}
          description={
            actions === "change"
              ? `The declaration is linked to ${withdrawal.order?.orderNumber}. Find the order it belongs to instead.`
              : "Find the order this declaration belongs to."
          }
        />
        <DialogBody className="gap-4">
          <LinkOrder
            withdrawal={withdrawal}
            onDone={() => {
              setRefused(null);
              setLinking(false);
            }}
            onRefused={(error) => {
              setRefused(error);
              setLinking(false);
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="lg" onClick={() => setLinking(false)}>
            Back to the declaration
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            Withdrawal declaration
            {withdrawal && !withdrawal.order ? (
              <Badge tone="attention">No order</Badge>
            ) : null}
          </span>
        }
        description="A customer declared in the shop to withdraw from a contract."
      />
      <DialogBody className="gap-5">
        {refused ? (
          <Alert tone="danger" title="The declaration was not linked">
            {errorMessage(refused)}
          </Alert>
        ) : null}
        {error && !withdrawal ? (
          <Alert
            tone="danger"
            title="The declaration could not be loaded"
            actions={
              hasErrorCode(error, "WITHDRAWAL_NOT_FOUND") ? null : (
                <Button onClick={onRetry}>Try again</Button>
              )
            }
          >
            {errorMessage(error)}
          </Alert>
        ) : withdrawal ? (
          <Details withdrawal={withdrawal} />
        ) : loading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-28 rounded-lg" />
            <Skeleton className="h-20 rounded-lg" />
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost" size="lg">
            Close
          </Button>
        </DialogClose>
        {withdrawal && actions === "link" ? (
          <ActionButton
            permission="orders.manage"
            variant="primary"
            size="lg"
            onClick={() => setLinking(true)}
          >
            Link to an order
          </ActionButton>
        ) : null}
        {withdrawal && actions === "change" ? (
          <>
            <ActionButton
              permission="orders.manage"
              size="lg"
              onClick={() => setRemoving(true)}
            >
              Remove link
            </ActionButton>
            <ActionButton
              permission="orders.manage"
              size="lg"
              onClick={() => setLinking(true)}
            >
              Change order
            </ActionButton>
          </>
        ) : null}
      </DialogFooter>
      <RemoveLinkDialog
        withdrawal={removing && withdrawal ? withdrawal : null}
        onClose={() => setRemoving(false)}
      />
    </>
  );
}

/**
 * One declaration (`GET /withdrawals/{id}`) with all its fields, opened
 * from the list, which hands over what it already has while the
 * declaration loads. An admin with "Orders: manage" links a declaration
 * without an order to its order, and changes or removes a link made by
 * hand. A link the API made by what the customer wrote offers neither.
 */
export function WithdrawalDialog({
  id,
  row,
  onClose,
}: {
  /** The declaration to show; `undefined`: closed. */
  id: Id | undefined;
  /** The row of the list, shown until the declaration itself has loaded. */
  row?: Withdrawal;
  onClose: () => void;
}) {
  const query = useWithdrawal(id, row);
  const client = useQueryClient();
  // The declaration is gone: the list is read again, so that its row goes too.
  useEffect(() => {
    if (hasErrorCode(query.error, "WITHDRAWAL_NOT_FOUND")) {
      void client.invalidateQueries({ queryKey: queryKeys.withdrawals.all });
    }
  }, [client, query.error]);

  return (
    <Dialog
      open={Boolean(id)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        {/* A new declaration starts on its details, never in the search of another. */}
        <Content
          key={id}
          withdrawal={query.data}
          loading={query.isPending}
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      </DialogContent>
    </Dialog>
  );
}
