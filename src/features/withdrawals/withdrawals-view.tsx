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
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { useWithdrawalsWaiting } from "@/components/shell/sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import { WITHDRAWAL_STATUSES, type Withdrawal } from "@/lib/api/types";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { WITHDRAWAL_STATUS, statusOptions } from "@/lib/status";
import { LinkedOrder } from "./parts";
import { useWithdrawalCount, useWithdrawals } from "./queries";
import {
  LINK_FILTERS,
  LINK_FILTER_OPTIONS,
  NO_ORDER_FOUND,
  isEmailAddress,
  linkedOf,
  statusOf,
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
        <StatusBadge kind="withdrawal" value={statusOf(withdrawal)} />
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <OrderCell withdrawal={withdrawal} />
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
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge kind="withdrawal" value={statusOf(row.original)} />
    ),
    meta: { skeleton: "w-20" },
  },
];

/**
 * The declarations of withdrawal customers sent from the shop
 * (`GET /withdrawals`), newest first, each with its status. The ones that
 * wait for a decision ("To decide") are the number at the menu entry. Most
 * find their order by themselves; the ones without an order are linked
 * here by hand. A row opens the declaration with its dates, where the
 * shop accepts or rejects it and marks an accepted one as completed.
 */
export function WithdrawalsView() {
  return (
    <RequirePermission permission="orders.read">
      <PageHeader
        title="Withdrawals"
        description="Customers declare in the shop that they withdraw from a contract. Every declaration is kept as written, with the moment it arrived, and the customer gets a confirmation of receipt. Open one to decide it: accept it and choose how it is settled, or reject it with the reason. A declaration that names the order number and the email address of an order is linked to it; the others are linked here by hand."
      />
      <WithdrawalsList />
    </RequirePermission>
  );
}

/** The list itself: nothing is asked of the API before the page may be opened. */
function WithdrawalsList() {
  const [state, setState] = useUrlState({
    status: param.oneOf(WITHDRAWAL_STATUSES),
    order: param.oneOf(LINK_FILTERS),
    email: param.text(254),
    // The declaration whose details are open.
    withdrawal: param.id(),
  });
  const email = state.email.trim().toLowerCase();
  // The API takes a whole address and refuses anything less.
  const understood = email === "" || isEmailAddress(email);
  const filters = {
    status: state.status,
    linked: linkedOf(state.order),
    email: understood && email ? email : undefined,
  };
  const withdrawals = useWithdrawals(filters, understood);
  const total = useWithdrawalCount(filters, understood);
  // The number of the menu: the declarations that wait for a decision.
  const toDecide = useWithdrawalsWaiting().data?.total ?? 0;
  // Of those, the ones that cannot be accepted before somebody links them.
  const unlinked =
    useWithdrawalCount({ status: "received", linked: false }).data?.total ?? 0;

  const rows = withdrawals.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(state.status || state.order || state.email);
  const clear = () =>
    setState({ status: undefined, order: undefined, email: "" });
  const showingToDecide = state.status === "received";
  const showingUnlinked = showingToDecide && state.order === "without";

  return (
    <PageBody className="gap-3">
      {toDecide > 0 && !showingToDecide ? (
        <Alert
          tone="warning"
          title={`${plural(toDecide, "declaration")} to decide`}
          actions={
            <Button
              onClick={() =>
                setState({ status: "received", order: undefined, email: "" })
              }
            >
              Show {toDecide === 1 ? "it" : "them"}
            </Button>
          }
        >
          {toDecide === 1 ? "It waits" : "They wait"} for the decision of the
          shop: accept the withdrawal, or reject it with the reason.
        </Alert>
      ) : null}
      {unlinked > 0 && !showingUnlinked ? (
        <Alert
          tone="warning"
          title={`${plural(unlinked, "declaration")} to decide without an order`}
          actions={
            <Button
              onClick={() =>
                setState({ status: "received", order: "without", email: "" })
              }
            >
              Show {unlinked === 1 ? "it" : "them"}
            </Button>
          }
        >
          {NO_ORDER_FOUND} Open {unlinked === 1 ? "it" : "each"} and link it to
          its order: an acceptance needs one.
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
          label="Status"
          value={state.status}
          options={statusOptions(WITHDRAWAL_STATUS)}
          onChange={(status) => setState({ status })}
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
                  : showingUnlinked && !state.email
                    ? "No declaration waits for an order"
                    : showingToDecide && !state.order && !state.email
                      ? "No declaration waits for a decision"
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
                : showingUnlinked && !state.email
                  ? "Every declaration that waits has its order."
                  : showingToDecide && !state.order && !state.email
                    ? "Every declaration is decided."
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
