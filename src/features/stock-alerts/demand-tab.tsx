"use client";

import { BellRing, Send } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { Pagination } from "@/components/data/pagination";
import { ActionButton } from "@/components/domain/permission";
import { TwoLine } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import type { StockAlertDemandRow } from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes, withQuery } from "@/lib/routes";
import {
  DEMAND_PAGE_SIZE,
  useNotifyNow,
  useStockAlertDemand,
  useStockAlertSummary,
} from "./queries";
import {
  DEMAND_STATE,
  demandMeaning,
  demandState,
  notifiedText,
  notifyBlocked,
  notifySentSomething,
  packName,
} from "./rules";

const count = (value: number) => value.toLocaleString("en");

/** The requests of one pack size: the ones that wait, or all when nobody waits. */
function requestsHref(row: StockAlertDemandRow): Route {
  return withQuery(routes.backInStock, {
    tab: "requests",
    variantId: row.variantId,
    status: row.waiting > 0 ? undefined : "all",
  });
}

/**
 * How the pack size stands. What "back" means for the emails follows the
 * rule "automatic", which the summary of the page carries.
 */
function StateBadge({ row }: { row: StockAlertDemandRow }) {
  const automatic = useStockAlertSummary().data?.automatic;
  const key = demandState(row);
  const state = DEMAND_STATE[key];
  return (
    <Badge tone={state.tone} title={demandMeaning(key, automatic)}>
      {state.label}
    </Badge>
  );
}

function NotifyButton({
  row,
  onNotify,
}: {
  row: StockAlertDemandRow;
  onNotify: (row: StockAlertDemandRow) => void;
}) {
  return (
    <ActionButton
      permission="notifications.manage"
      size="sm"
      icon={<Send />}
      blocked={notifyBlocked(row)}
      aria-label={`Notify now: ${packName(row)}`}
      onClick={() => onNotify(row)}
    >
      Notify now
    </ActionButton>
  );
}

/**
 * The pack size by its full name, which no other row has: two sizes of one
 * product are two rows. A pack size that left the catalogue keeps its SKU.
 */
function ProductCell({ row }: { row: StockAlertDemandRow }) {
  return (
    <TwoLine
      primary={
        <Link
          href={requestsHref(row)}
          className="font-semibold text-link hover:underline"
        >
          {packName(row)}
        </Link>
      }
      secondary={
        row.inCatalogue ? (
          <span className="tabular">{row.sku}</span>
        ) : (
          "No longer in the catalogue"
        )
      }
    />
  );
}

function DemandCard({
  row,
  onNotify,
}: {
  row: StockAlertDemandRow;
  onNotify: (row: StockAlertDemandRow) => void;
}) {
  return (
    <div className="glass-card flex flex-col gap-2 rounded-xl p-3.5">
      <span className="flex items-start justify-between gap-3">
        <Link
          href={requestsHref(row)}
          className="min-w-0 text-base font-semibold text-link hover:underline"
        >
          {packName(row)}
        </Link>
        <StateBadge row={row} />
      </span>
      <span className="flex flex-wrap gap-x-3 gap-y-1 text-13 text-ink-muted">
        <span className="tabular">{row.sku}</span>
        {row.brand ? <span>{row.brand}</span> : null}
        <span className="tabular">
          {row.stock === null
            ? "Not in the catalogue"
            : `${count(row.stock)} in stock`}
        </span>
      </span>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-ink">
          <span className="font-semibold tabular">{count(row.waiting)}</span>{" "}
          waiting,{" "}
          <span className="font-semibold tabular">{count(row.notified)}</span>{" "}
          told
        </span>
        <NotifyButton row={row} onNotify={onNotify} />
      </span>
    </div>
  );
}

/**
 * What customers wait for (`GET /stock-alerts/demand`): one row per pack
 * size, the most wanted first. A row leads to the requests of the pack
 * size; "Notify now" tells its customers without waiting for the run.
 */
export function DemandTab() {
  const [state, setState] = useUrlState({
    page: param.page(),
    // `false`: also the pack sizes nobody waits for any more.
    waitingOnly: param.flag(),
  });
  const everything = state.waitingOnly === false;
  const demand = useStockAlertDemand({
    page: state.page,
    limit: DEMAND_PAGE_SIZE,
    ...(everything ? { waitingOnly: false } : {}),
  });
  const notifyNow = useNotifyNow();
  const [target, setTarget] = useState<StockAlertDemandRow | null>(null);
  const switchId = useId();

  const columns = useMemo<Column<StockAlertDemandRow>[]>(
    () => [
      {
        id: "product",
        header: "Pack size",
        cell: ({ row }) => <ProductCell row={row.original} />,
        meta: {
          skeleton: "w-40",
          className: "max-w-56 min-[1440px]:max-w-72",
        },
      },
      {
        id: "brand",
        header: "Brand",
        cell: ({ row }) =>
          row.original.brand ?? <span className="text-ink-subtle">—</span>,
        meta: { from: "xl", skeleton: "w-16" },
      },
      {
        id: "waiting",
        header: "Waiting",
        cell: ({ row }) => (
          <span className="font-semibold text-ink tabular">
            {count(row.original.waiting)}
          </span>
        ),
        meta: { align: "right", skeleton: "w-8" },
      },
      {
        id: "notified",
        header: "Told",
        cell: ({ row }) => (
          <span className="tabular">{count(row.original.notified)}</span>
        ),
        meta: { align: "right", from: "md", skeleton: "w-8" },
      },
      {
        id: "stock",
        header: "Stock",
        cell: ({ row }) =>
          row.original.stock === null ? (
            <span className="text-ink-subtle">—</span>
          ) : (
            <span className="tabular">{count(row.original.stock)}</span>
          ),
        meta: { align: "right", from: "sm", skeleton: "w-8" },
      },
      {
        id: "state",
        header: "Now",
        cell: ({ row }) => <StateBadge row={row.original} />,
        meta: { skeleton: "w-24" },
      },
      {
        id: "notify",
        header: () => <span className="sr-only">Notify now</span>,
        cell: ({ row }) => (
          <NotifyButton row={row.original} onNotify={setTarget} />
        ),
        meta: { align: "right", skeleton: "w-24" },
      },
    ],
    [],
  );

  const result = demand.data;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <Switch
          id={switchId}
          checked={everything}
          onCheckedChange={(checked) =>
            setState({ waitingOnly: checked ? false : undefined })
          }
        />
        <label htmlFor={switchId} className="text-13 font-medium text-ink">
          Show pack sizes nobody waits for any more
        </label>
      </div>

      <DataTable
        caption="What customers wait for, the most wanted first"
        columns={columns}
        data={result?.items}
        getRowId={(row) => row.variantId}
        refreshing={demand.isPlaceholderData}
        error={demand.error}
        onRetry={() => void demand.refetch()}
        rowHref={requestsHref}
        card={(row) => <DemandCard row={row} onNotify={setTarget} />}
        empty={
          <EmptyState
            icon={<BellRing />}
            title={
              everything
                ? "Nobody has asked for a product yet"
                : "Nobody is waiting for a product."
            }
            action={
              everything ? null : (
                <Button onClick={() => setState({ waitingOnly: false })}>
                  Show what was asked for before
                </Button>
              )
            }
          >
            {everything
              ? "A pack size appears here once a customer asks to be told when it is back."
              : "Every pack size somebody asked for is in stock again, or its customers were told."}
          </EmptyState>
        }
        footer={
          result ? (
            <Pagination
              page={result.page}
              limit={result.limit}
              total={result.total}
              totalPages={result.totalPages}
              onPage={(page) => setState({ page })}
              noun="pack size"
            />
          ) : null
        }
      />

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        title="Tell these customers now?"
        description="Everybody who waits for this pack size gets the back-in-stock email now, also while the emails do not go out by themselves. An email that failed before is sent again. Nobody is told twice."
        facts={
          target
            ? [
                { label: "Pack size", value: packName(target) },
                { label: "Customers waiting", value: count(target.waiting) },
                {
                  label: "In stock",
                  value: target.stock === null ? "—" : count(target.stock),
                },
              ]
            : []
        }
        confirmLabel="Notify now"
        onConfirm={async () => {
          if (!target) return;
          const result = await notifyNow.mutateAsync(target.variantId);
          // Nothing new went out: said, but not as a success.
          (notifySentSomething(result) ? notify.success : notify.info)(
            notifiedText(result),
            packName(target),
          );
        }}
      />
    </div>
  );
}
