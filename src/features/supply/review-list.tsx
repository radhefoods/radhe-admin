"use client";

import { ListChecks } from "lucide-react";
import { createContext, useContext, useId, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { FilterBar, SearchField } from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { Badge } from "@/components/ui/badge";
import { Checkbox, tabClass, tabListClass } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import {
  SUPPLIER_ITEM_LIMITS,
  type SupplierItem,
  type SupplierItemCounts,
} from "@/lib/api/types";
import {
  formatCost,
  formatVat,
  hintLabel,
  problemLabel,
  readOf,
} from "./import-labels";
import {
  useSupplierItemCounts,
  useSupplierItems,
  type SupplierItemFilters,
} from "./import-queries";
import { ReviewItemDialog } from "./review-item-dialog";

// The lines of the supplier's file that wait for a person (31): a name
// that could not be read, a name under two SKUs, a second listing. A row
// opens the line, where it is filled in and decided.

/** `all`, `problem:<reason>`, `missing` or `hint:<hint>`. */
export type ReviewFilter = string;

const filtersOf = (
  filter: ReviewFilter,
  q: string,
  inStock: boolean,
): SupplierItemFilters => {
  // Only the lines the supplier has in stock, while the filter is on.
  const stock = inStock ? { inStock: true as const } : {};
  if (filter === "missing") return { state: "missing", q, ...stock };
  if (filter.startsWith("problem:")) {
    return { state: "review", problem: filter.slice(8), q, ...stock };
  }
  if (filter.startsWith("hint:")) {
    return { problem: filter.slice(5), q, ...stock };
  }
  return { state: "review", q, ...stock };
};

/** The tabs the counts give: every waiting line, one per reason, the missing ones, one per hint. */
function tabsOf(counts: SupplierItemCounts | undefined) {
  const tabs: {
    value: ReviewFilter;
    label: string;
    count?: number;
    /** How many of them the supplier has in stock. */
    inStock?: number;
  }[] = [
    {
      value: "all",
      label: "Waiting",
      count: counts?.review,
      inStock: counts?.reviewInStock,
    },
  ];
  for (const [problem, total] of Object.entries(counts?.problems ?? {})) {
    if (total > 0) {
      tabs.push({
        value: `problem:${problem}`,
        label: problemLabel(problem),
        count: total,
      });
    }
  }
  tabs.push({ value: "missing", label: "Missing", count: counts?.missing });
  for (const [hint, total] of Object.entries(counts?.hints ?? {})) {
    if (total > 0) {
      tabs.push({
        value: `hint:${hint}`,
        label: hintLabel(hint),
        count: total,
      });
    }
  }
  return tabs;
}

const OpenLine = createContext<(item: SupplierItem) => void>(() => undefined);

function NameCell({ item }: { item: SupplierItem }) {
  const open = useContext(OpenLine);
  return (
    <button
      type="button"
      onClick={() => open(item)}
      aria-label={`Open the line ${item.name}`}
      className="block max-w-80 min-w-44 text-left font-semibold whitespace-normal text-link hover:underline"
    >
      {item.name}
    </button>
  );
}

const columns: Column<SupplierItem>[] = [
  {
    id: "supplierSku",
    header: "Supplier SKU",
    cell: ({ row }) => (
      <span className="tabular">{row.original.supplierSku ?? "–"}</span>
    ),
    meta: { skeleton: "w-16" },
  },
  {
    id: "name",
    header: "Name",
    cell: ({ row }) => <NameCell item={row.original} />,
    meta: { skeleton: "w-52" },
  },
  {
    id: "read",
    header: "What was read",
    cell: ({ row }) => (
      <span className="block min-w-40 whitespace-normal text-ink-muted">
        {readOf(row.original)}
      </span>
    ),
    meta: { from: "lg", skeleton: "w-44" },
  },
  {
    id: "cost",
    header: "Buying price",
    cell: ({ row }) => (
      <span className="tabular">{formatCost(row.original.cost)}</span>
    ),
    meta: { align: "right", skeleton: "w-14" },
  },
  {
    id: "quantity",
    header: "Quantity",
    cell: ({ row }) => (
      <span className="tabular">
        {row.original.quantity.toLocaleString("en")}
      </span>
    ),
    meta: { align: "right", from: "md", skeleton: "w-8" },
  },
  {
    id: "vat",
    header: "VAT",
    cell: ({ row }) => (
      <span className="tabular">{formatVat(row.original.vatRate)}</span>
    ),
    meta: { align: "right", from: "md", skeleton: "w-8" },
  },
  {
    id: "problems",
    header: "Problems",
    cell: ({ row }) => {
      const item = row.original;
      if (item.problems.length === 0 && item.hints.length === 0) {
        return <span className="text-ink-subtle">–</span>;
      }
      return (
        <span className="flex min-w-36 flex-wrap gap-1">
          {item.problems.map((problem) => (
            // A long reason breaks into lines and does not widen the table.
            <Badge
              key={problem}
              tone="attention"
              dot={false}
              className="whitespace-normal"
            >
              {problemLabel(problem)}
            </Badge>
          ))}
          {item.hints.map((hint) => (
            <Badge key={hint} tone="planned" dot={false}>
              {hintLabel(hint)}
            </Badge>
          ))}
        </span>
      );
    },
    meta: { skeleton: "w-32" },
  },
  {
    id: "barcode",
    header: "Barcode",
    cell: ({ row }) => (
      <span className="tabular">{row.original.barcode ?? "–"}</span>
    ),
    meta: { from: "xl", skeleton: "w-24" },
  },
];

export function ReviewList({
  filter,
  q,
  inStock,
  onFilter,
  onSearch,
  onInStock,
}: {
  filter: ReviewFilter;
  q: string;
  /** Only the lines the supplier has in stock. */
  inStock: boolean;
  onFilter: (filter: ReviewFilter) => void;
  onSearch: (q: string) => void;
  onInStock: (inStock: boolean) => void;
}) {
  const counts = useSupplierItemCounts();
  const lines = useSupplierItems(filtersOf(filter, q, inStock));
  const [openId, setOpenId] = useState<string | null>(null);
  const stockId = useId();
  const rows = lines.data?.pages.flatMap((page) => page.items);
  const tabs = tabsOf(counts.data);
  // The line as the list has it now, so that a save shows at once.
  const open = rows?.find((row) => row.id === openId) ?? null;
  // How many lines the list has in all: known where the API counts them.
  const tab = tabs.find((entry) => entry.value === filter);
  const total = inStock ? tab?.inStock : tab?.count;

  return (
    <OpenLine.Provider value={(item) => setOpenId(item.id)}>
      <div className="flex flex-col gap-3">
        <p className="max-w-3xl text-13 text-ink-muted">
          Rows of the supplier&apos;s file that were not imported because a
          person has to look at them. Open a line to fill in what its name does
          not say, and to decide what it is.
        </p>
        <nav aria-label="The lines by reason" className={tabListClass}>
          {tabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              aria-current={tab.value === filter ? "page" : undefined}
              onClick={() => onFilter(tab.value)}
              className={tabClass}
            >
              {tab.label}
              {tab.count !== undefined ? (
                <span className="text-ink-subtle tabular">
                  {tab.count.toLocaleString("en")}
                  {tab.inStock !== undefined
                    ? ` · ${tab.inStock.toLocaleString("en")} in stock`
                    : ""}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
        <FilterBar>
          <SearchField
            label="Search the lines"
            placeholder="Supplier SKU or name"
            value={q}
            onChange={onSearch}
          />
          <span className="flex items-center gap-2 text-13 text-ink">
            <Checkbox
              id={stockId}
              checked={inStock}
              onCheckedChange={(next) => onInStock(next === true)}
            />
            <label htmlFor={stockId}>In stock at supplier</label>
          </span>
        </FilterBar>
        <DataTable
          caption="Lines of the supplier's file"
          columns={columns}
          data={rows}
          getRowId={(item) => item.id}
          refreshing={lines.isPlaceholderData}
          error={lines.isFetchNextPageError ? undefined : lines.error}
          onRetry={() => void lines.refetch()}
          empty={
            <EmptyState
              icon={<ListChecks />}
              title={q ? "No line matches" : "No line waits here."}
            >
              {q
                ? "Change the search or empty it."
                : inStock
                  ? 'Lines the supplier has no stock of are hidden. Switch off "In stock at supplier" to see every line.'
                  : "A row of the supplier's file that needs a person appears here after an upload."}
            </EmptyState>
          }
          footer={
            <LoadMore
              shown={rows?.length ?? 0}
              total={q ? undefined : total}
              noun="line"
              hasMore={lines.hasNextPage}
              loading={lines.isFetchingNextPage}
              onLoadMore={() => void lines.fetchNextPage()}
              error={lines.isFetchNextPageError ? lines.error : undefined}
            />
          }
        />
      </div>
      <ReviewItemDialog item={open} onClose={() => setOpenId(null)} />
    </OpenLine.Provider>
  );
}

/** The longest search the API takes. */
export const REVIEW_SEARCH_MAX = SUPPLIER_ITEM_LIMITS.searchMax;
