"use client";

import { ArrowRight, TrendingUp } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { createContext, useContext, useEffect } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { FilterBar, SearchField } from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { Can, RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import {
  SUPPLIER_PRICE_CHANGE_STATUSES,
  type Id,
  type SupplierPriceChange,
  type SupplierPriceChangeStatus,
} from "@/lib/api/types";
import { formatDate, formatDateTime } from "@/lib/format/dates";
import { formatMoney } from "@/lib/format/money";
import { translated } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { usePriceChanges, useSetPriceChangeStatus } from "./import-queries";

// Supplier Price Changes (51): the products whose supplier price changed in
// an upload. The page has no price field and no way to apply anything: a
// price is edited on the product page, and an entry is marked as completed
// by hand, one at a time.

const TABS = [...SUPPLIER_PRICE_CHANGE_STATUSES, "all"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABEL: Record<Tab, string> = {
  pending: "Pending",
  completed: "Completed",
  all: "All",
};

const STATUS_LABEL: Record<SupplierPriceChangeStatus, string> = {
  pending: "Pending",
  completed: "Completed",
};

/** What a row can do: set its status. `busy` is the entry on its way. */
const RowActions = createContext<{
  busy: Id | null;
  setStatus: (
    change: SupplierPriceChange,
    status: SupplierPriceChangeStatus,
  ) => void;
}>({ busy: null, setStatus: () => undefined });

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

function StatusCell({ change }: { change: SupplierPriceChange }) {
  const { busy, setStatus } = useContext(RowActions);
  const next = change.status === "pending" ? "completed" : "pending";
  return (
    <span className="flex flex-col items-start gap-1">
      <Badge tone={change.status === "pending" ? "attention" : "success"}>
        {STATUS_LABEL[change.status]}
      </Badge>
      {change.statusChangedAt ? (
        <span className="text-13 whitespace-normal text-ink-subtle">
          {change.statusChangedBy ? `by ${change.statusChangedBy.name} ` : ""}
          on {formatDateTime(change.statusChangedAt)}
        </span>
      ) : null}
      <Can permission="catalog.manage">
        <Button
          size="sm"
          loading={busy === change.id}
          disabled={busy !== null && busy !== change.id}
          aria-label={`${next === "completed" ? "Mark as completed" : "Mark as pending"}: ${productLabel(change)}`}
          onClick={() => setStatus(change, next)}
        >
          {next === "completed" ? "Mark as completed" : "Mark as pending"}
        </Button>
      </Can>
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
      <StatusCell change={change} />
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
    cell: ({ row }) => <StatusCell change={row.original} />,
    meta: { skeleton: "w-28" },
  },
];

const EMPTY: Record<Tab, string> = {
  pending: "No pending supplier price changes.",
  completed: "No completed supplier price changes yet.",
  all: "No supplier price changes yet.",
};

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
    tab: param.oneOfOr(TABS, "pending"),
    q: param.text(100),
    // How far the list was loaded: the position comes back with the address.
    page: param.page(),
  });
  const status = state.tab === "all" ? undefined : state.tab;
  const changes = usePriceChanges({ status, q: state.q });
  const setStatus = useSetPriceChangeStatus();
  const queryClient = useQueryClient();

  const pages = changes.data?.pages;
  const rows = pages?.flatMap((page) => page.items);
  const counts = pages?.[0]?.counts;
  const total = counts
    ? state.tab === "all"
      ? counts.pending + counts.completed
      : counts[state.tab]
    : undefined;

  // The address says how many pages were shown: they are loaded again, one
  // after the other, when the page is opened on it.
  const loaded = pages?.length ?? 0;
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

  const actions = {
    busy: setStatus.isPending ? (setStatus.variables?.id ?? null) : null,
    setStatus: (
      change: SupplierPriceChange,
      next: SupplierPriceChangeStatus,
    ) => {
      setStatus.mutate(
        { id: change.id, status: next },
        {
          onSuccess: () =>
            notify.success(
              next === "completed"
                ? "Marked as completed"
                : "Marked as pending",
              productLabel(change),
            ),
          onError: (error) => {
            notify.error(error, "The status was not changed");
            // The entry is gone: the list says what is there now.
            if (hasErrorCode(error, "SUPPLY_PRICE_CHANGE_NOT_FOUND")) {
              void queryClient.invalidateQueries({
                queryKey: queryKeys.supply.priceChangesAll,
              });
            }
          },
        },
      );
    },
  };

  return (
    <>
      <PageHeader
        title="Supplier Price Changes"
        description="Products whose supplier price changed in an import. Selling prices are not changed automatically: open the product, adjust what you want, then mark the entry as Completed."
      />
      <PageBody>
        <RowActions.Provider value={actions}>
          <Tabs
            value={state.tab}
            onValueChange={(tab) =>
              setState({
                tab: TABS.find((entry) => entry === tab) ?? "pending",
              })
            }
            className="flex flex-col gap-3"
          >
            <TabsList aria-label="Supplier price changes by status">
              {TABS.map((tab) => {
                const figure = counts
                  ? tab === "all"
                    ? counts.pending + counts.completed
                    : counts[tab]
                  : undefined;
                return (
                  <TabsTrigger key={tab} value={tab}>
                    {TAB_LABEL[tab]}
                    {figure !== undefined ? (
                      <span className="text-ink-subtle tabular">
                        {figure.toLocaleString("en")}
                      </span>
                    ) : null}
                  </TabsTrigger>
                );
              })}
            </TabsList>
            <TabsContent value={state.tab} className="flex flex-col gap-3">
              <FilterBar
                active={Boolean(state.q)}
                onClear={() => setState({ q: "" })}
              >
                <SearchField
                  label="Search the supplier price changes"
                  placeholder="Supplier SKU, supplier's name or article number"
                  value={state.q}
                  onChange={(q) => setState({ q })}
                  className="sm:w-96"
                />
              </FilterBar>
              <DataTable
                caption={`Supplier price changes, ${TAB_LABEL[state.tab].toLowerCase()}, newest first`}
                columns={columns}
                data={rows}
                getRowId={(change) => change.id}
                card={(change) => <ChangeCard change={change} />}
                refreshing={changes.isPlaceholderData}
                error={changes.isFetchNextPageError ? undefined : changes.error}
                onRetry={() => void changes.refetch()}
                empty={
                  <EmptyState
                    icon={<TrendingUp />}
                    title={
                      state.q
                        ? "No supplier price change matches"
                        : EMPTY[state.tab]
                    }
                  >
                    {state.q
                      ? "Change the search or empty it."
                      : "An import lists a product here when the supplier's price of the file differs from the one before."}
                  </EmptyState>
                }
                footer={
                  <LoadMore
                    shown={rows?.length ?? 0}
                    total={state.q ? undefined : total}
                    noun="supplier price change"
                    hasMore={changes.hasNextPage}
                    loading={changes.isFetchingNextPage}
                    onLoadMore={() => {
                      setState({ page: loaded + 1 });
                      void changes.fetchNextPage();
                    }}
                    error={
                      changes.isFetchNextPageError ? changes.error : undefined
                    }
                  />
                }
              />
            </TabsContent>
          </Tabs>
        </RowActions.Provider>
      </PageBody>
    </>
  );
}
