"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { PackageCheck } from "lucide-react";
import { useId, useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { SectionTitle } from "@/components/shell/page";
import { Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_PROFITABILITY_GROUPS,
  type AccountingProfitabilityGroup,
  type AccountingProfitabilityRow,
  type AccountingSpanQuery,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { cents, count, percent } from "../shared/format";
import { Tile, Tiles } from "../shared/parts";

// What was sold, ranked by profit (38, 11): `GET profitability` by
// product, category or brand, from the paid orders of the span. Every
// figure is the API's, also the totals above the table.

const GROUP_LABEL: Record<AccountingProfitabilityGroup, string> = {
  product: "By product",
  category: "By category",
  brand: "By brand",
};

const NAME_HEADER: Record<AccountingProfitabilityGroup, string> = {
  product: "Product",
  category: "Category",
  brand: "Brand",
};

const GROUP_PARAMS = {
  by: param.oneOfOr(ACCOUNTING_PROFITABILITY_GROUPS, "product"),
};

function columnsOf(
  by: AccountingProfitabilityGroup,
): Column<AccountingProfitabilityRow>[] {
  return [
    {
      id: "name",
      header: NAME_HEADER[by],
      cell: ({ row }) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-ink">
            {row.original.name}
          </span>
          {row.original.detail ? (
            <span className="truncate text-xs text-ink-subtle">
              {row.original.detail}
            </span>
          ) : null}
        </span>
      ),
      meta: { className: "max-w-72", skeleton: "w-44" },
    },
    {
      id: "units",
      header: "Units",
      cell: ({ row }) => count(row.original.units),
      meta: { align: "right", skeleton: "w-10" },
    },
    {
      id: "revenue",
      header: "Revenue, without VAT",
      cell: ({ row }) => cents(row.original.revenue),
      meta: { align: "right", skeleton: "w-16" },
    },
    {
      id: "cost",
      header: "Cost",
      cell: ({ row }) => cents(row.original.cost),
      meta: { align: "right", skeleton: "w-16" },
    },
    {
      id: "profit",
      header: "Profit",
      cell: ({ row }) => (
        <span className="font-semibold text-ink">
          {cents(row.original.profit)}
        </span>
      ),
      meta: { align: "right", skeleton: "w-16" },
    },
    {
      id: "margin",
      header: "Margin",
      cell: ({ row }) => percent(row.original.margin),
      meta: { align: "right", skeleton: "w-12" },
    },
    {
      id: "unitsWithoutCost",
      header: "Units without buying price",
      cell: ({ row }) =>
        row.original.unitsWithoutCost > 0 ? (
          <span className="text-gold">
            {count(row.original.unitsWithoutCost)}
          </span>
        ) : (
          count(row.original.unitsWithoutCost)
        ),
      meta: { align: "right", skeleton: "w-10" },
    },
  ];
}

export function Profitability({ query }: { query: AccountingSpanQuery }) {
  const id = useId();
  const [state, setState] = useUrlState(GROUP_PARAMS);
  const by = state.by;
  const request = { ...query, by };
  const answer = useQuery({
    queryKey: queryKeys.accounting.part("profitability", request),
    queryFn: ({ signal }) => api.accounting.profitability(request, signal),
    placeholderData: keepPreviousData,
  });
  const data = answer.data;
  // The columns follow the answer that is shown, not the choice on its way.
  const shown = data?.by ?? by;
  const columns = useMemo(() => columnsOf(shown), [shown]);

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle
        description="The goods of the paid orders of these days, the largest profit first."
        actions={
          <>
            <label htmlFor={`${id}-by`} className="sr-only">
              Group the goods
            </label>
            <Select
              id={`${id}-by`}
              value={by}
              onChange={(event) =>
                setState({
                  by: event.target.value as AccountingProfitabilityGroup,
                })
              }
              className="h-8 w-40 text-13"
            >
              {ACCOUNTING_PROFITABILITY_GROUPS.map((group) => (
                <option key={group} value={group}>
                  {GROUP_LABEL[group]}
                </option>
              ))}
            </Select>
          </>
        }
      >
        Profitability
      </SectionTitle>

      {data ? (
        <Tiles className="xl:grid-cols-5">
          <Tile compact label="Orders" value={count(data.orders)} />
          <Tile compact label="Units" value={count(data.totals.units)} />
          <Tile
            compact
            label="Revenue, without VAT"
            value={cents(data.totals.revenue)}
          />
          <Tile compact label="Cost" value={cents(data.totals.cost)} />
          <Tile compact label="Profit" value={cents(data.totals.profit)} />
        </Tiles>
      ) : null}

      <DataTable
        caption={`Profitability, ${GROUP_LABEL[shown].toLowerCase()}`}
        columns={columns}
        data={data?.items}
        getRowId={(row) => row.key || "none"}
        refreshing={answer.isPlaceholderData}
        error={answer.error}
        onRetry={() => void answer.refetch()}
        empty={
          <EmptyState icon={<PackageCheck />} title="Nothing was sold">
            No paid order falls into these days.
          </EmptyState>
        }
      />
      <p className="text-13 text-ink-muted">
        Units without a buying price count with a cost of zero, so the profit of
        their row reads higher than it is.
      </p>
    </section>
  );
}
