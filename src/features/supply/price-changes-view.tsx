"use client";

import { ArrowRight, TrendingUp } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Column } from "@/components/data/data-table";
import { RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type { Id, SupplierPriceChange } from "@/lib/api/types";
import { formatDate } from "@/lib/format/dates";
import { formatMoney } from "@/lib/format/money";
import { translated } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { usePriceChanges, useSetPriceChangeStatus } from "./import-queries";
import {
  STATUS_TABS,
  STATUS_TAB_LABEL,
  StatusCell,
  StatusList,
  statusOf,
  useStatusActions,
  type StatusTab,
} from "./status-list";

// Supplier Price Changes (51): the products whose supplier price changed in
// an upload. The page has no price field and no way to apply anything: a
// price is edited on the product page, and an entry is marked as completed
// by hand, one at a time. The same list, of one upload, is the fifth list
// of that upload (52).

/** The name of the product with its pack size, or what the supplier called it. */
function productLabel(change: SupplierPriceChange): string {
  if (!change.productExists || !change.productName) return change.supplierName;
  const name = translated(change.productName);
  return change.packSize ? `${name}, ${change.packSize.label}` : name;
}

function ProductCell({ change }: { change: SupplierPriceChange }) {
  const facts = [
    change.sku,
    change.supplierSku ? `Supplier SKU ${change.supplierSku}` : null,
    `found on ${formatDate(change.detectedAt)}${
      change.fileName ? ` in ${change.fileName}` : ""
    }`,
  ].filter(Boolean);
  return (
    <span className="flex max-w-xl min-w-56 flex-col gap-0.5 whitespace-normal">
      {change.productExists ? (
        <Link
          href={routes.product(change.productId)}
          className="font-semibold text-link hover:underline"
        >
          {productLabel(change)}
        </Link>
      ) : (
        <span className="font-semibold text-ink">{change.supplierName}</span>
      )}
      {change.productExists ? null : (
        <span className="text-13 text-danger-fg">Product no longer exists</span>
      )}
      <span className="text-13 break-words text-ink-subtle">
        {facts.join(" · ")}
      </span>
    </span>
  );
}

/** One entry on a phone: the product, both prices, the status with its control. */
function ChangeCard({ change }: { change: SupplierPriceChange }) {
  return (
    <div className="glass-card flex flex-col gap-2.5 rounded-xl p-3.5">
      <ProductCell change={change} />
      <span className="flex items-center gap-2 text-sm tabular">
        <span className="text-ink-muted">{formatMoney(change.oldCost)}</span>
        <ArrowRight aria-label="became" className="size-3.5 text-ink-subtle" />
        <span className="font-semibold text-ink">
          {formatMoney(change.newCost)}
        </span>
      </span>
      <StatusCell entry={change} label={productLabel(change)} />
    </div>
  );
}

const columns: Column<SupplierPriceChange>[] = [
  {
    id: "product",
    header: "Product Name",
    cell: ({ row }) => <ProductCell change={row.original} />,
    meta: { skeleton: "w-64" },
  },
  {
    id: "oldCost",
    header: "Old Supplier Price",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-ink-muted tabular">
        {formatMoney(row.original.oldCost)}
      </span>
    ),
    meta: { align: "right", skeleton: "w-14" },
  },
  {
    id: "newCost",
    header: "New Supplier Price",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap text-ink tabular">
        <ArrowRight aria-hidden="true" className="size-3.5 text-ink-subtle" />
        {formatMoney(row.original.newCost)}
      </span>
    ),
    meta: { align: "right", skeleton: "w-14" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusCell entry={row.original} label={productLabel(row.original)} />
    ),
    meta: { skeleton: "w-28" },
  },
];

const EMPTY: Record<StatusTab, string> = {
  pending: "No pending supplier price changes.",
  completed: "No completed supplier price changes yet.",
  all: "No supplier price changes yet.",
};

type Changes = ReturnType<typeof usePriceChanges>;

/**
 * The list itself: the tabs with their counts, the search, the table and
 * the control of a row. The page shows all changes; an upload shows the
 * ones it found.
 */
function PriceChangesList({
  tab,
  onTab,
  q,
  onSearch,
  changes,
  counted,
  onLoadMore,
}: {
  tab: StatusTab;
  onTab: (tab: StatusTab) => void;
  q: string;
  onSearch: (q: string) => void;
  changes: Changes;
  /** Whether the counts of the API are those of this list. */
  counted: boolean;
  onLoadMore?: () => void;
}) {
  const setStatus = useSetPriceChangeStatus();
  const queryClient = useQueryClient();
  const actions = useStatusActions({
    mutation: setStatus,
    gone: (error) => hasErrorCode(error, "SUPPLY_PRICE_CHANGE_NOT_FOUND"),
    onGone: () =>
      void queryClient.invalidateQueries({
        queryKey: queryKeys.supply.priceChangesAll,
      }),
  });
  return (
    <StatusList
      tab={tab}
      onTab={onTab}
      q={q}
      onSearch={onSearch}
      counts={counted ? changes.data?.pages[0]?.counts : undefined}
      list={changes}
      columns={columns}
      card={(change) => <ChangeCard change={change} />}
      actions={actions}
      tabsLabel="Supplier price changes by status"
      caption={(entry) =>
        `Supplier price changes, ${STATUS_TAB_LABEL[entry].toLowerCase()}, newest first`
      }
      searchLabel="Search the supplier price changes"
      searchPlaceholder="Supplier SKU, supplier's name or article number"
      noun="supplier price change"
      icon={<TrendingUp />}
      emptyTitle={EMPTY}
      matchTitle="No supplier price change matches"
      emptyText="An import lists a product here when the supplier's price of the file differs from the one before."
      onLoadMore={onLoadMore}
    />
  );
}

/**
 * The supplier price changes one upload found: the fifth list of an
 * upload. The API counts the entries of all uploads together, so the tabs
 * carry no number here.
 */
export function UploadPriceChanges({ importId }: { importId: Id }) {
  const [tab, setTab] = useState<StatusTab>("pending");
  const [q, setQ] = useState("");
  const changes = usePriceChanges({ status: statusOf(tab), q, importId });
  return (
    <PriceChangesList
      tab={tab}
      onTab={setTab}
      q={q}
      onSearch={setQ}
      changes={changes}
      counted={false}
    />
  );
}

export function PriceChangesView() {
  // Nothing is asked of the API for a role the page is closed to.
  return (
    <RequirePermission permission="catalog.read">
      <PriceChangesPage />
    </RequirePermission>
  );
}

function PriceChangesPage() {
  const [state, setState] = useUrlState({
    tab: param.oneOfOr(STATUS_TABS, "pending"),
    q: param.text(100),
    // How far the list was loaded: the position comes back with the address.
    page: param.page(),
  });
  const changes = usePriceChanges({ status: statusOf(state.tab), q: state.q });

  // The address says how many pages were shown: they are loaded again, one
  // after the other, when the page is opened on it.
  const loaded = changes.data?.pages.length ?? 0;
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } =
    changes;
  useEffect(() => {
    if (
      loaded > 0 &&
      loaded < state.page &&
      hasNextPage &&
      !isFetching &&
      !isFetchNextPageError
    ) {
      void fetchNextPage();
    }
  }, [
    loaded,
    state.page,
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    fetchNextPage,
  ]);

  return (
    <>
      <PageHeader
        title="Supplier Price Changes"
        description="Products whose supplier price changed in an import. Selling prices are not changed automatically: open the product, adjust what you want, then mark the entry as Completed."
      />
      <PageBody>
        <PriceChangesList
          tab={state.tab}
          onTab={(tab) => setState({ tab })}
          q={state.q}
          onSearch={(q) => setState({ q })}
          changes={changes}
          counted
          onLoadMore={() => setState({ page: loaded + 1 })}
        />
      </PageBody>
    </>
  );
}
