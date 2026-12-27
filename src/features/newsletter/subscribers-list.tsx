"use client";

import { MailPlus } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
  SortSelect,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { Can } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { SectionTitle } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import {
  LOCALES,
  NEWSLETTER_RULES,
  NEWSLETTER_STATUSES,
  type NewsletterSubscriber,
} from "@/lib/api/types";
import { LOCALE_LABEL } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { NEWSLETTER_STATUS, statusOptions } from "@/lib/status";
import {
  useDeleteSubscriber,
  useSubscriberCount,
  useSubscribers,
  useUnsubscribe,
} from "./queries";
import {
  ALL_SUBSCRIBERS,
  LANGUAGE_OPTIONS,
  SORTS,
  SORT_VALUES,
  SOURCE_LABEL,
  SUBSCRIPTION_SOURCE_FILTERS,
  SUBSCRIPTION_SOURCE_OPTIONS,
} from "./rules";
import { SubscriberDialog } from "./subscriber-dialog";
import { SubscriptionSourceTag } from "./subscription-source-tag";

/**
 * What a row can do, handed to its buttons from the list. The columns are
 * the same on every render, so a row is never rebuilt under a click.
 */
const RowActions = createContext<{
  open: (subscriber: NewsletterSubscriber) => void;
  unsubscribe: (subscriber: NewsletterSubscriber) => void;
  remove: (subscriber: NewsletterSubscriber) => void;
}>({
  open: () => undefined,
  unsubscribe: () => undefined,
  remove: () => undefined,
});

function OpenButton({
  subscriber,
  className,
}: {
  subscriber: NewsletterSubscriber;
  className?: string;
}) {
  const { open } = useContext(RowActions);
  return (
    <button
      type="button"
      onClick={() => open(subscriber)}
      aria-label={`Open the details of ${subscriber.email}`}
      className={className}
    >
      {subscriber.email}
    </button>
  );
}

/** The name of the customer under the address, where the entry is an account with a name. */
function customerNameOf(subscriber: NewsletterSubscriber): string | null {
  return subscriber.customer?.name || null;
}

/**
 * "Unsubscribe" on a subscribed entry and on one that waits for its
 * confirmation (there it removes the request), "Delete" on an address
 * without an account: with `notifications.manage`. A customer has no
 * "Delete": the entry is the account, which the customer closes.
 */
function RowButtons({ subscriber }: { subscriber: NewsletterSubscriber }) {
  const { unsubscribe, remove } = useContext(RowActions);
  return (
    <Can permission="notifications.manage">
      <span className="inline-flex items-center justify-end gap-1.5">
        {subscriber.status === "subscribed" ||
        subscriber.status === "pending" ? (
          <Button
            size="sm"
            aria-label={`Unsubscribe ${subscriber.email}`}
            onClick={() => unsubscribe(subscriber)}
          >
            Unsubscribe
          </Button>
        ) : null}
        {subscriber.customer ? null : (
          <Button
            size="sm"
            variant="danger-outline"
            aria-label={`Delete ${subscriber.email}`}
            onClick={() => remove(subscriber)}
          >
            Delete
          </Button>
        )}
      </span>
    </Can>
  );
}

function SubscriberCard({ subscriber }: { subscriber: NewsletterSubscriber }) {
  const name = customerNameOf(subscriber);
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <OpenButton
            subscriber={subscriber}
            className="min-w-0 truncate text-left text-base font-semibold text-link hover:underline"
          />
          {name ? (
            <span className="truncate text-13 text-ink-subtle">{name}</span>
          ) : null}
        </span>
        <StatusBadge kind="newsletter" value={subscriber.status} />
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <SubscriptionSourceTag value={subscriber.subscriptionSource} />
        <span>{LOCALE_LABEL[subscriber.locale] ?? subscriber.locale}</span>
        <DateTime value={subscriber.subscribedAt} short />
        <span>{SOURCE_LABEL[subscriber.source] ?? subscriber.source}</span>
        <span className="ml-auto">
          <RowButtons subscriber={subscriber} />
        </span>
      </span>
    </div>
  );
}

const columns: Column<NewsletterSubscriber>[] = [
  {
    id: "email",
    header: "Email address",
    cell: ({ row }) => {
      const name = customerNameOf(row.original);
      return (
        <>
          <OpenButton
            subscriber={row.original}
            className="block max-w-full truncate text-left font-semibold text-link hover:underline"
          />
          {name ? (
            <span className="block truncate text-13 text-ink-subtle">
              {name}
            </span>
          ) : null}
        </>
      );
    },
    meta: {
      skeleton: "w-48",
      className: "max-w-64 min-[1440px]:max-w-96",
    },
  },
  {
    id: "language",
    header: "Language",
    cell: ({ row }) => LOCALE_LABEL[row.original.locale] ?? row.original.locale,
    meta: { from: "lg", skeleton: "w-16" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge kind="newsletter" value={row.original.status} />
    ),
  },
  {
    id: "date",
    header: "Date",
    cell: ({ row }) => <DateTime value={row.original.subscribedAt} short />,
    meta: { from: "sm", skeleton: "w-24" },
  },
  {
    id: "source",
    header: "Source",
    cell: ({ row }) => SOURCE_LABEL[row.original.source] ?? row.original.source,
    meta: { from: "xl", skeleton: "w-14" },
  },
  {
    id: "subscriptionSource",
    header: "Subscription source",
    cell: ({ row }) => (
      <SubscriptionSourceTag value={row.original.subscriptionSource} />
    ),
    meta: { from: "md", skeleton: "w-20" },
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => <RowButtons subscriber={row.original} />,
    meta: { align: "right", skeleton: "w-28" },
  },
];

/**
 * Everybody who said yes to the newsletter (`GET /newsletter/subscribers`),
 * each once: the addresses that signed up in the shop without an account,
 * and the customers whose news are on or were switched off again. The
 * total is the one of `…/count`. A row opens the details; an entry is
 * unsubscribed after a question, and an address without an account can be
 * deleted. There is no way to add or change an entry: only the person can
 * give the yes.
 */
export function SubscribersList() {
  const [state, setState] = useUrlState({
    status: param.oneOf(NEWSLETTER_STATUSES),
    subscriptionSource: param.oneOf(SUBSCRIPTION_SOURCE_FILTERS),
    locale: param.oneOf(LOCALES),
    q: param.text(NEWSLETTER_RULES.searchMax),
    sort: param.oneOf(SORT_VALUES),
    // The address whose details are open.
    subscriber: param.id(),
  });
  const q = state.q.length >= NEWSLETTER_RULES.searchMin ? state.q : undefined;
  const filters = {
    status: state.status,
    subscriptionSource: state.subscriptionSource,
    locale: state.locale,
    q,
  };
  const subscribers = useSubscribers({ ...filters, sort: state.sort });
  const total = useSubscriberCount(filters);
  const unsubscribe = useUnsubscribe();
  const remove = useDeleteSubscriber();
  const [unsubscribing, setUnsubscribing] =
    useState<NewsletterSubscriber | null>(null);
  const [deleting, setDeleting] = useState<NewsletterSubscriber | null>(null);

  const rows = subscribers.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(
    state.status || state.subscriptionSource || state.locale || state.q,
  );
  const sortLabel =
    SORTS.find((option) => option.value === state.sort)?.label ??
    "newest first";
  const clear = () =>
    setState({
      status: undefined,
      subscriptionSource: undefined,
      locale: undefined,
      q: "",
      sort: undefined,
    });
  const actions = {
    open: (subscriber: NewsletterSubscriber) =>
      setState({ subscriber: subscriber.id }),
    // One dialog at a time: the details close, the question opens.
    unsubscribe: (subscriber: NewsletterSubscriber) => {
      setState({ subscriber: undefined });
      setUnsubscribing(subscriber);
    },
    remove: (subscriber: NewsletterSubscriber) => {
      setState({ subscriber: undefined });
      setDeleting(subscriber);
    },
  };

  return (
    <RowActions.Provider value={actions}>
      <section className="flex flex-col gap-3">
        <SectionTitle description="Everybody who said yes to the newsletter, each once: addresses without an account, and customers. An address that waits for its confirmation gets nothing yet and deletes itself after 7 days.">
          Subscribers
        </SectionTitle>

        <FilterBar
          active={filtered || Boolean(state.sort)}
          onClear={clear}
          clearLabel="Clear the filters"
        >
          <SearchField
            label="Search the subscribers"
            placeholder="Beginning of the address"
            value={state.q}
            minLength={NEWSLETTER_RULES.searchMin}
            hint="At least two characters: the beginning of the email address."
            onChange={(text) => setState({ q: text })}
          />
          <FilterSelect
            label="Status"
            value={state.status}
            options={statusOptions(NEWSLETTER_STATUS)}
            onChange={(status) => setState({ status })}
          />
          <FilterSelect
            label="Subscription source"
            value={state.subscriptionSource}
            options={SUBSCRIPTION_SOURCE_OPTIONS}
            onChange={(source) =>
              setState({
                subscriptionSource:
                  source === ALL_SUBSCRIBERS ? undefined : source,
              })
            }
          />
          <FilterSelect
            label="Language"
            value={state.locale}
            options={LANGUAGE_OPTIONS}
            onChange={(locale) => setState({ locale })}
          />
          <SortSelect
            value={state.sort}
            options={SORTS}
            onChange={(sort) => setState({ sort })}
          />
        </FilterBar>

        <DataTable
          caption={`Newsletter subscribers, ${sortLabel.toLowerCase()}`}
          columns={columns}
          data={rows}
          getRowId={(subscriber) => subscriber.id}
          refreshing={subscribers.isPlaceholderData}
          error={subscribers.error}
          onRetry={() => void subscribers.refetch()}
          card={(subscriber) => <SubscriberCard subscriber={subscriber} />}
          empty={
            <EmptyState
              icon={<MailPlus />}
              title={
                filtered ? "No subscriber matches" : "Nobody has signed up yet."
              }
              action={
                filtered ? (
                  <Button onClick={clear}>Clear the filters</Button>
                ) : null
              }
            >
              {filtered
                ? "Change the filters or clear them."
                : "A visitor who ticks the newsletter box in the shop appears here, waiting until the link of the confirmation email is used, and so does a customer who switches the news on."}
            </EmptyState>
          }
          footer={
            <>
              {subscribers.isFetchNextPageError ? (
                <Alert
                  tone="danger"
                  title="More subscribers could not be loaded"
                  actions={
                    <Button onClick={() => void subscribers.fetchNextPage()}>
                      Try again
                    </Button>
                  }
                >
                  {errorMessage(subscribers.error)}
                </Alert>
              ) : null}
              <LoadMore
                shown={rows?.length ?? 0}
                total={total.data?.total}
                noun="subscriber"
                hasMore={subscribers.hasNextPage}
                loading={subscribers.isFetchingNextPage}
                onLoadMore={() => void subscribers.fetchNextPage()}
              />
            </>
          }
        />

        <SubscriberDialog
          id={state.subscriber}
          row={rows?.find((row) => row.id === state.subscriber)}
          onClose={() => setState({ subscriber: undefined })}
          onUnsubscribe={actions.unsubscribe}
          onDelete={actions.remove}
        />

        <ConfirmDialog
          open={unsubscribing !== null}
          onOpenChange={(next) => {
            if (!next) setUnsubscribing(null);
          }}
          title={
            unsubscribing?.status === "pending"
              ? "Remove this request?"
              : unsubscribing?.customer
                ? "Unsubscribe this customer?"
                : "Unsubscribe this address?"
          }
          description={
            unsubscribing?.status === "pending"
              ? "This address has not confirmed yet, so nothing is subscribed. The request is removed and leaves the list; the link of its confirmation email stops working. The person can sign up again in the shop."
              : unsubscribing?.customer
                ? "The news of this customer account are switched off: it will get no more announcements. It stays in the list as unsubscribed, and the customer can switch the news on again in the profile."
                : "This address will get no more announcements. It stays in the list as unsubscribed, and the person can sign up again in the shop."
          }
          facts={
            unsubscribing
              ? [
                  {
                    label: "Email address",
                    value: (
                      <span className="break-all">{unsubscribing.email}</span>
                    ),
                  },
                  ...(unsubscribing.customer?.name
                    ? [
                        {
                          label: "Customer",
                          value: unsubscribing.customer.name,
                        },
                      ]
                    : []),
                ]
              : []
          }
          tone="danger"
          confirmLabel={
            unsubscribing?.status === "pending"
              ? "Remove the request"
              : "Unsubscribe"
          }
          cancelLabel={
            unsubscribing?.status === "pending"
              ? "Keep it waiting"
              : "Keep it subscribed"
          }
          onConfirm={async () => {
            if (!unsubscribing) return;
            const pending = unsubscribing.status === "pending";
            await unsubscribe.mutateAsync({ id: unsubscribing.id, pending });
            notify.success(
              pending
                ? "The request is removed"
                : unsubscribing.customer
                  ? "The customer is unsubscribed"
                  : "The address is unsubscribed",
              unsubscribing.email,
            );
          }}
        />

        <ConfirmDialog
          open={deleting !== null}
          onOpenChange={(next) => {
            if (!next) setDeleting(null);
          }}
          title="Delete this address for good?"
          description={
            deleting?.status === "pending"
              ? "This cannot be undone. The address and its request are removed; nothing was subscribed yet."
              : "This cannot be undone. The address is removed from the list and gets no more news; news that wait in the queue for it are cancelled. Its consent record is marked as withdrawn and kept for three years, as the proof that news were sent with consent."
          }
          facts={
            deleting
              ? [
                  {
                    label: "Email address",
                    value: <span className="break-all">{deleting.email}</span>,
                  },
                  {
                    label: "Status",
                    value: NEWSLETTER_STATUS[deleting.status].label,
                  },
                ]
              : []
          }
          tone="danger"
          confirmLabel="Delete the address"
          cancelLabel="Keep it"
          onConfirm={async () => {
            if (!deleting) return;
            await remove.mutateAsync(deleting.id);
            notify.success("The address is deleted", deleting.email);
          }}
        />
      </section>
    </RowActions.Provider>
  );
}
