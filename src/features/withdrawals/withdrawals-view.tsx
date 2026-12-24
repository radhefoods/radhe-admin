"use client";

import { FileX } from "lucide-react";
import { createContext, useContext } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { RequirePermission } from "@/components/domain/permission";
import { DateTime } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { useWithdrawalsWaiting } from "@/components/shell/sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import type { Withdrawal } from "@/lib/api/types";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { LinkedOrder } from "./parts";
import { useWithdrawalCount, useWithdrawals } from "./queries";
import {
  LINK_FILTERS,
  LINK_FILTER_OPTIONS,
  NO_ORDER_FOUND,
  isEmailAddress,
  linkedOf,
} from "./rules";
import { WithdrawalDialog } from "./withdrawal-dialog";

/**
 * Opens the details of a row. The columns are the same on every render,
 * so a row is never rebuilt under a click.
 */
const OpenRow = createContext<(withdrawal: Withdrawal) => void>(
  () => undefined,
);

function OpenButton({
  withdrawal,
  className,
}: {
  withdrawal: Withdrawal;
  className?: string;
}) {
  const open = useContext(OpenRow);
  return (
    <button
      type="button"
      onClick={() => open(withdrawal)}
      aria-label={`Open the declaration of ${withdrawal.name}`}
      className={className}
    >
      {withdrawal.name}
    </button>
  );
}

/** The linked order as a link to its page, or "No order". */
function OrderCell({ withdrawal }: { withdrawal: Withdrawal }) {
  return withdrawal.order ? (
    <LinkedOrder order={withdrawal.order} />
  ) : (
    <Badge tone="attention">No order</Badge>
  );
}

function WithdrawalCard({ withdrawal }: { withdrawal: Withdrawal }) {
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <OpenButton
            withdrawal={withdrawal}
            className="min-w-0 truncate text-left text-base font-semibold text-link hover:underline"
          />
          <span className="truncate text-13 text-ink-subtle">
            {withdrawal.email}
          </span>
        </span>
        <OrderCell withdrawal={withdrawal} />
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <DateTime value={withdrawal.receivedAt} />
        <span className="break-all">Wrote: {withdrawal.orderNumber}</span>
      </span>
    </div>
  );
}

const columns: Column<Withdrawal>[] = [
  {
    id: "received",
    header: "Received",
    cell: ({ row }) => <DateTime value={row.original.receivedAt} />,
    meta: { skeleton: "w-32" },
  },
  {
    id: "name",
    header: "Name",
    cell: ({ row }) => (
      <OpenButton
        withdrawal={row.original}
        className="block max-w-full truncate text-left font-semibold text-link hover:underline"
      />
    ),
    meta: { skeleton: "w-32", className: "max-w-56" },
  },
  {
    id: "orderNumber",
    header: "Order number as written",
    cell: ({ row }) => (
      <span className="block max-w-full truncate">
        {row.original.orderNumber}
      </span>
    ),
    meta: { from: "md", skeleton: "w-20", className: "max-w-48" },
  },
  {
    id: "email",
    header: "Email address",
    cell: ({ row }) => (
      <span className="block max-w-full truncate">{row.original.email}</span>
    ),
    meta: { from: "lg", skeleton: "w-44", className: "max-w-64" },
  },
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => <OrderCell withdrawal={row.original} />,
    meta: { skeleton: "w-20" },
  },
];

/**
 * The declarations of withdrawal customers sent from the shop
 * (`GET /withdrawals`), newest first. Most find their order by themselves
 * and are read on the page of that order. The ones without an order wait
 * here until an admin links them: they are the count at the menu entry.
 * A row opens the declaration with all its fields. Nothing here changes
 * an order.
 */
export function WithdrawalsView() {
  return (
    <RequirePermission permission="orders.read">
      <PageHeader
        title="Withdrawals"
        description="Customers declare in the shop that they withdraw from a contract. Every declaration is kept as written, with the moment it arrived, and the customer gets a confirmation of receipt. A declaration that names the order number and the email address of an order is linked to it and shows on the page of that order; the others are linked here by hand. Nothing here changes an order."
      />
      <WithdrawalsList />
    </RequirePermission>
  );
}

/** The list itself: nothing is asked of the API before the page may be opened. */
function WithdrawalsList() {
  const [state, setState] = useUrlState({
    order: param.oneOf(LINK_FILTERS),
    email: param.text(254),
    // The declaration whose details are open.
    withdrawal: param.id(),
  });
  const email = state.email.trim().toLowerCase();
  // The API takes a whole address and refuses anything less.
  const understood = email === "" || isEmailAddress(email);
  const filters = {
    linked: linkedOf(state.order),
    email: understood && email ? email : undefined,
  };
  const withdrawals = useWithdrawals(filters, understood);
  const total = useWithdrawalCount(filters, understood);
  const waiting = useWithdrawalsWaiting().data?.total ?? 0;

  const rows = withdrawals.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(state.order || state.email);
  const clear = () => setState({ order: undefined, email: "" });

  return (
    <PageBody className="gap-3">
      {waiting > 0 && state.order !== "without" ? (
        <Alert
          tone="warning"
          title={`${plural(waiting, "declaration")} without an order`}
          actions={
            <Button onClick={() => setState({ order: "without", email: "" })}>
              Show {waiting === 1 ? "it" : "them"}
            </Button>
          }
        >
          {NO_ORDER_FOUND} Open {waiting === 1 ? "it" : "each"} and link it to
          its order.
        </Alert>
      ) : null}

      <FilterBar
        active={filtered}
        onClear={clear}
        clearLabel="Clear the filters"
      >
        <SearchField
          label="Declarations of an email address"
          placeholder="Whole email address"
          value={state.email}
          onChange={(text) => setState({ email: text })}
        />
        <FilterSelect
          label="Order"
          value={state.order}
          options={LINK_FILTER_OPTIONS}
          onChange={(order) => setState({ order })}
        />
      </FilterBar>

      <OpenRow.Provider
        value={(withdrawal) => setState({ withdrawal: withdrawal.id })}
      >
        <DataTable
          caption="Withdrawal declarations, newest first"
          columns={columns}
          data={understood ? rows : []}
          getRowId={(withdrawal) => withdrawal.id}
          refreshing={withdrawals.isPlaceholderData}
          error={withdrawals.error}
          onRetry={() => void withdrawals.refetch()}
          card={(withdrawal) => <WithdrawalCard withdrawal={withdrawal} />}
          empty={
            <EmptyState
              icon={<FileX />}
              title={
                !understood
                  ? "This is not an email address"
                  : state.order === "without" && !state.email
                    ? "No declaration waits for an order"
                    : filtered
                      ? "No declaration matches"
                      : "No withdrawal was declared yet"
              }
              action={
                understood && filtered ? (
                  <Button onClick={clear}>Clear the filters</Button>
                ) : null
              }
            >
              {!understood
                ? "Declarations are found by the whole address the customer wrote, like anna@example.com."
                : state.order === "without" && !state.email
                  ? "Every declaration has its order."
                  : filtered
                    ? "Change the filters or clear them."
                    : "A declaration a customer sends from the shop appears here, with or without an order."}
            </EmptyState>
          }
          footer={
            <>
              {withdrawals.isFetchNextPageError ? (
                <Alert
                  tone="danger"
                  title="More declarations could not be loaded"
                  actions={
                    <Button onClick={() => void withdrawals.fetchNextPage()}>
                      Try again
                    </Button>
                  }
                >
                  {errorMessage(withdrawals.error)}
                </Alert>
              ) : null}
              <LoadMore
                shown={understood ? (rows?.length ?? 0) : 0}
                total={understood ? total.data?.total : 0}
                noun="declaration"
                hasMore={understood && withdrawals.hasNextPage}
                loading={withdrawals.isFetchingNextPage}
                onLoadMore={() => void withdrawals.fetchNextPage()}
              />
            </>
          }
        />
      </OpenRow.Provider>

      <WithdrawalDialog
        id={state.withdrawal}
        row={rows?.find((row) => row.id === state.withdrawal)}
        onClose={() => setState({ withdrawal: undefined })}
      />
    </PageBody>
  );
}
