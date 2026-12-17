"use client";

import { CalendarRange } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { PageBody, PageHeader } from "@/components/shell/page";
import { EmptyState } from "@/components/ui/surface";
import type { BillingVatPeriodRow } from "@/lib/api/types";
import { useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { Amount } from "../parts";
import { YearSwitch, yearParam } from "../blocks";
import { useBilling } from "../use-billing";
import { PeriodStateBadge } from "./parts";
import { useVatReturns } from "./queries";

function PeriodLink({ row }: { row: BillingVatPeriodRow }) {
  const { t } = useBilling();
  return (
    <Link
      href={routes.billingVatReturn(row.period)}
      aria-label={t.vat.open(row.period)}
      className="text-sm font-semibold text-link tabular hover:underline"
    >
      {row.period}
    </Link>
  );
}

/**
 * The advance VAT returns of a year (40; billing.md, section 10): each
 * period with its range, its due day and where it stands. Every value is
 * the API's; the page adds nothing up.
 */
export function BillingVatReturnsView() {
  const { t, f } = useBilling();
  const v = t.vat;
  const [state, setState] = useUrlState({ year: yearParam() });
  const returns = useVatReturns(state.year);
  // The year the API answered; while it has not, the one that was asked for.
  const year = returns.data?.year ?? state.year;

  const columns = useMemo<Column<BillingVatPeriodRow>[]>(
    () => [
      {
        id: "period",
        header: v.period,
        cell: ({ row }) => <PeriodLink row={row.original} />,
        meta: { skeleton: "w-16" },
      },
      {
        id: "range",
        header: t.common.date,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {v.range(f.day(row.original.from), f.day(row.original.to))}
          </span>
        ),
        meta: { from: "md", skeleton: "w-40" },
      },
      {
        id: "due",
        header: v.dueOn,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {f.day(row.original.dueDate)}
          </span>
        ),
        meta: { skeleton: "w-20" },
      },
      {
        id: "state",
        header: v.state,
        cell: ({ row }) => <PeriodStateBadge {...row.original} />,
        meta: { skeleton: "w-16" },
      },
      {
        id: "filed",
        header: v.filedOn,
        cell: ({ row }) =>
          row.original.filedAt ? (
            <span className="whitespace-nowrap tabular">
              {f.dateTime(row.original.filedAt)}
            </span>
          ) : null,
        meta: { from: "lg", skeleton: "w-28" },
      },
      {
        id: "payable",
        header: v.payableFiled,
        // `null` until the return is filed: nothing is shown, not a zero.
        cell: ({ row }) =>
          row.original.payable === null ? null : (
            <Amount value={row.original.payable} />
          ),
        meta: { align: "right", skeleton: "w-20" },
      },
    ],
    [v, t.common.date, f],
  );

  return (
    <>
      <PageHeader
        title={v.title}
        description={v.description}
        actions={
          <YearSwitch
            year={year}
            label={t.common.year}
            previousLabel={v.previousYear}
            nextLabel={v.nextYear}
            onChange={(next) => setState({ year: next })}
          />
        }
      />
      <PageBody className="gap-3">
        {returns.data ? (
          <p className="text-13 text-ink-muted">
            {v.interval[returns.data.interval] ?? null}
          </p>
        ) : null}
        <DataTable
          caption={v.caption(year === undefined ? "" : String(year))}
          columns={columns}
          data={returns.data?.periods}
          getRowId={(row) => row.period}
          refreshing={returns.isPlaceholderData}
          error={returns.error}
          onRetry={() => void returns.refetch()}
          rowHref={(row) => routes.billingVatReturn(row.period)}
          card={(row) => (
            <div className="glass-inset flex flex-col gap-1.5 rounded-lg p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <PeriodLink row={row} />
                <PeriodStateBadge {...row} />
              </div>
              <span className="text-13 text-ink-muted tabular">
                {v.range(f.day(row.from), f.day(row.to))}
              </span>
              <span className="text-13 text-ink-muted">
                {v.dueOn}: <span className="tabular">{f.day(row.dueDate)}</span>
              </span>
              {row.payable === null ? null : (
                <span className="text-13 text-ink-muted">
                  {v.payableFiled}: <Amount value={row.payable} strong />
                </span>
              )}
            </div>
          )}
          empty={
            <EmptyState icon={<CalendarRange />} title={v.empty}>
              {v.emptyText}
            </EmptyState>
          }
        />
      </PageBody>
    </>
  );
}
