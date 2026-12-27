"use client";

import { BellRing } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
  SortSelect,
  type SortOption,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { Can } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime, TwoLine } from "@/components/domain/values";
import { ReasonField } from "@/components/form/reason-field";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { DeliveryBadge } from "@/features/notifications/delivery";
import { FilterChip } from "@/features/notifications/filter-chip";
import { errorMessage } from "@/lib/api/error-text";
import {
  STOCK_ALERT_RULES,
  STOCK_ALERT_SOURCES,
  STOCK_ALERT_WAITING_STATUSES,
  type SortParam,
  type StockAlert,
  type StockAlertSortField,
} from "@/lib/api/types";
import { shortId } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { STOCK_ALERT_STATUS } from "@/lib/status";
import {
  useCancelStockAlert,
  useStockAlertCount,
  useStockAlerts,
} from "./queries";
import { RequestDialog, Requester } from "./request-dialog";
import {
  FAILED_EMAIL_HINT,
  SOURCE_OPTIONS,
  WAITING_STATUS_OPTIONS,
  canCancel,
  cancelText,
  emailFailed,
  packName,
} from "./rules";

/** The orders of the list the API offers (35). */
const SORTS: readonly SortOption<SortParam<StockAlertSortField>>[] = [
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "requestedAt:asc", label: "Asked first" },
  { value: "requestedAt:desc", label: "Asked last" },
  { value: "status:asc", label: "By status" },
];
const SORT_VALUES = SORTS.map((option) => option.value);

/**
 * The status filter: only requests that wait are on record (a request is
 * deleted when its email was sent, when it is taken back and when it
 * waited too long). It starts on the confirmed ones; "all" adds the
 * visitors who have not confirmed yet.
 */
const STATUS_CHOICES = [...STOCK_ALERT_WAITING_STATUSES, "all"] as const;

/**
 * How the email of a request went: its status, what became of it where the
 * provider reports that, and a link to it in the log of messages. A request
 * that still waits after a failed email says what sends it again.
 */
function EmailCell({ alert }: { alert: StockAlert }) {
  const email = alert.notification;
  if (!email) return <span className="text-ink-subtle">—</span>;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusBadge kind="notification" value={email.status} />
        <DeliveryBadge delivery={email.delivery} />
        <Link
          href={routes.notification(email.id)}
          className="text-13 font-medium text-link hover:underline"
        >
          Open
        </Link>
      </span>
      {email.status === "failed" && email.lastError ? (
        <span
          className="truncate text-13 text-danger-fg"
          title={email.lastError}
        >
          {email.lastError}
        </span>
      ) : null}
      {emailFailed(alert) ? (
        <span className="text-13 whitespace-normal text-ink-muted">
          {FAILED_EMAIL_HINT}
        </span>
      ) : null}
    </span>
  );
}

function PackCell({ alert }: { alert: StockAlert }) {
  return (
    <TwoLine
      primary={packName(alert.product)}
      secondary={
        alert.product.inCatalogue ? (
          <span className="tabular">{alert.product.sku}</span>
        ) : (
          "No longer in the catalogue"
        )
      }
    />
  );
}

/**
 * What a row can do, handed to its buttons from the list. The columns are
 * the same on every render, so a row is never rebuilt under a click.
 */
const RowActions = createContext<{
  open: (alert: StockAlert) => void;
  cancel: (alert: StockAlert) => void;
}>({ open: () => undefined, cancel: () => undefined });

function OpenButton({
  alert,
  className,
}: {
  alert: StockAlert;
  className?: string;
}) {
  const { open } = useContext(RowActions);
  return (
    <button
      type="button"
      onClick={() => open(alert)}
      aria-label={`Open the request of ${alert.email}`}
      className={className}
    >
      {alert.email}
    </button>
  );
}

function CancelButton({ alert }: { alert: StockAlert }) {
  const { cancel } = useContext(RowActions);
  if (!canCancel(alert.status)) return null;
  return (
    <Can permission="notifications.manage">
      <Button
        size="sm"
        variant="danger-outline"
        aria-label={`Cancel the request of ${alert.email}`}
        onClick={() => cancel(alert)}
      >
        Cancel
      </Button>
    </Can>
  );
}

function RequestCard({ alert }: { alert: StockAlert }) {
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <OpenButton
          alert={alert}
          className="min-w-0 truncate text-left text-base font-semibold text-link hover:underline"
        />
        <StatusBadge kind="stockAlert" value={alert.status} />
      </span>
      <span className="text-sm text-ink">{packName(alert.product)}</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
        <Requester alert={alert} />
        <DateTime value={alert.requestedAt} short />
        {alert.notification ? (
          <>
            <StatusBadge
              kind="notification"
              value={alert.notification.status}
            />
            <DeliveryBadge delivery={alert.notification.delivery} />
          </>
        ) : null}
        <span className="ml-auto">
          <CancelButton alert={alert} />
        </span>
      </span>
      {emailFailed(alert) ? (
        <span className="text-13 text-ink-muted">{FAILED_EMAIL_HINT}</span>
      ) : null}
    </div>
  );
}

const columns: Column<StockAlert>[] = [
  {
    id: "email",
    header: "Email address",
    cell: ({ row }) => (
      <OpenButton
        alert={row.original}
        className="block max-w-full truncate text-left font-semibold text-link hover:underline"
      />
    ),
    meta: {
      skeleton: "w-44",
      className: "max-w-52 min-[1440px]:max-w-64",
    },
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row }) => <Requester alert={row.original} />,
    meta: { from: "lg", skeleton: "w-28" },
  },
  {
    id: "pack",
    header: "Pack size",
    cell: ({ row }) => <PackCell alert={row.original} />,
    meta: {
      from: "md",
      skeleton: "w-36",
      className: "max-w-48 min-[1440px]:max-w-64",
    },
  },
  {
    id: "asked",
    header: "Asked",
    cell: ({ row }) => <DateTime value={row.original.requestedAt} short />,
    meta: { from: "sm", skeleton: "w-24" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge kind="stockAlert" value={row.original.status} />
    ),
  },
  {
    id: "notification",
    header: "Email",
    cell: ({ row }) => <EmailCell alert={row.original} />,
    meta: { from: "xl", skeleton: "w-20", className: "max-w-56" },
  },
  {
    id: "cancel",
    header: () => <span className="sr-only">Cancel</span>,
    cell: ({ row }) => <CancelButton alert={row.original} />,
    meta: { align: "right", skeleton: "w-14" },
  },
];

/**
 * The requests (`GET /stock-alerts`): who asked for which pack size, how
 * the request stands and how its email went. Only requests that wait are
 * on record; the list starts on the confirmed ones. Taking a request back
 * deletes it.
 */
export function RequestsTab() {
  const [state, setState] = useUrlState({
    status: param.oneOfOr(STATUS_CHOICES, "active"),
    source: param.oneOf(STOCK_ALERT_SOURCES),
    variantId: param.id(),
    q: param.text(STOCK_ALERT_RULES.searchMax),
    sort: param.oneOf(SORT_VALUES),
    // The request whose detail is open.
    request: param.id(),
  });
  const status = state.status === "all" ? undefined : state.status;
  const q = state.q.length >= STOCK_ALERT_RULES.searchMin ? state.q : undefined;
  const filters = {
    status,
    source: state.source,
    variantId: state.variantId,
    q,
  };
  const requests = useStockAlerts({ ...filters, sort: state.sort });
  const total = useStockAlertCount(filters);
  const cancel = useCancelStockAlert();
  const [cancelling, setCancelling] = useState<StockAlert | null>(null);
  const [reason, setReason] = useState("");

  const rows = requests.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(
    state.status !== "active" || state.source || state.variantId || state.q,
  );
  const waiting = status === "active" && !state.source && !state.q;
  const sortLabel =
    SORTS.find((option) => option.value === state.sort)?.label ??
    "newest first";
  const clear = () =>
    setState({
      status: "active",
      source: undefined,
      variantId: undefined,
      q: "",
      sort: undefined,
    });
  const actions = {
    open: (alert: StockAlert) => setState({ request: alert.id }),
    cancel: (alert: StockAlert) => {
      // One dialog at a time: the detail closes, the confirmation opens.
      setState({ request: undefined });
      setReason("");
      setCancelling(alert);
    },
  };
  const packOfFilter = state.variantId
    ? rows?.find((row) => row.product.variantId === state.variantId)?.product
    : undefined;

  return (
    <RowActions.Provider value={actions}>
      <div className="flex flex-col gap-3">
        <FilterBar
          active={filtered || Boolean(state.sort)}
          onClear={clear}
          clearLabel="Clear the filters"
        >
          <SearchField
            label="Search the requests"
            placeholder="Beginning of the address or SKU"
            value={state.q}
            minLength={STOCK_ALERT_RULES.searchMin}
            hint="At least two characters: the beginning of the email address or of the SKU."
            onChange={(text) => setState({ q: text })}
          />
          <FilterSelect
            label="Status"
            value={state.status}
            options={[
              ...WAITING_STATUS_OPTIONS,
              { value: "all" as const, label: "All" },
            ]}
            onChange={(next) => setState({ status: next ?? "all" })}
          />
          <FilterSelect
            label="Asked as"
            value={state.source}
            options={SOURCE_OPTIONS}
            onChange={(source) => setState({ source })}
          />
          {state.variantId ? (
            <FilterChip
              label="Pack size"
              value={
                packOfFilter ? packName(packOfFilter) : shortId(state.variantId)
              }
              onRemove={() => setState({ variantId: undefined })}
            />
          ) : null}
          <SortSelect
            value={state.sort}
            options={SORTS}
            onChange={(sort) => setState({ sort })}
          />
        </FilterBar>

        <DataTable
          caption={`Requests to be told when a pack size is back, ${sortLabel.toLowerCase()}`}
          columns={columns}
          data={rows}
          getRowId={(alert) => alert.id}
          refreshing={requests.isPlaceholderData}
          error={requests.error}
          onRetry={() => void requests.refetch()}
          card={(alert) => <RequestCard alert={alert} />}
          empty={
            <EmptyState
              icon={<BellRing />}
              title={
                waiting
                  ? state.variantId
                    ? "Nobody is waiting for this pack size."
                    : "Nobody is waiting for a product."
                  : status && !state.q
                    ? `No request is ${STOCK_ALERT_STATUS[status].label.toLowerCase()}`
                    : "No request matches"
              }
              action={
                filtered ? (
                  <Button onClick={clear}>Clear the filters</Button>
                ) : (
                  <Button onClick={() => setState({ status: "all" })}>
                    Show every request
                  </Button>
                )
              }
            >
              {waiting
                ? "A customer who finds a pack size sold out asks in the shop to be told when it is back. The request appears here."
                : "Change the filters or clear them."}
            </EmptyState>
          }
          footer={
            <>
              {requests.isFetchNextPageError ? (
                <Alert
                  tone="danger"
                  title="More requests could not be loaded"
                  actions={
                    <Button onClick={() => void requests.fetchNextPage()}>
                      Try again
                    </Button>
                  }
                >
                  {errorMessage(requests.error)}
                </Alert>
              ) : null}
              <LoadMore
                shown={rows?.length ?? 0}
                total={total.data?.total}
                noun="request"
                hasMore={requests.hasNextPage}
                loading={requests.isFetchingNextPage}
                onLoadMore={() => void requests.fetchNextPage()}
              />
            </>
          }
        />

        <RequestDialog
          id={state.request}
          row={rows?.find((row) => row.id === state.request)}
          onClose={() => setState({ request: undefined })}
          onCancel={actions.cancel}
        />

        <ConfirmDialog
          open={cancelling !== null}
          onOpenChange={(next) => {
            if (!next) setCancelling(null);
          }}
          title="Cancel and delete this request?"
          description={cancelling ? cancelText(cancelling) : undefined}
          facts={
            cancelling
              ? [
                  {
                    label: "Email address",
                    value: (
                      <span className="break-all">{cancelling.email}</span>
                    ),
                  },
                  { label: "Pack size", value: packName(cancelling.product) },
                ]
              : []
          }
          tone="danger"
          confirmLabel="Cancel and delete"
          cancelLabel="Keep it waiting"
          onConfirm={async () => {
            if (!cancelling) return;
            const { gone } = await cancel.mutateAsync({
              id: cancelling.id,
              reason: reason.trim() || undefined,
            });
            // The row leaves the list either way: the lists are read again.
            if (gone) {
              notify.info(
                "The request was gone already",
                "Its email was sent, or it was taken back or deleted meanwhile.",
              );
            } else {
              notify.success(
                "The request is cancelled and deleted",
                cancelling.email,
              );
            }
          }}
        >
          <ReasonField
            label="Reason"
            value={reason}
            onChange={setReason}
            maxLength={STOCK_ALERT_RULES.reasonMax}
            rows={2}
            hint="Sent with the cancellation. The request itself is deleted."
          />
        </ConfirmDialog>
      </div>
    </RowActions.Provider>
  );
}
