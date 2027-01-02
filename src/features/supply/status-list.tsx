"use client";

import type { UseMutationResult } from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { FilterBar, SearchField } from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { Can } from "@/components/domain/permission";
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
import {
  SUPPLIER_PRICE_CHANGE_STATUSES,
  type Id,
  type IsoDateTime,
  type SupplierPriceChangeStatus,
} from "@/lib/api/types";
import { formatDateTime } from "@/lib/format/dates";

// A list a person works through (51, 52): the supplier price changes, and
// the new, back-in-stock and missing products and the missing buying
// prices of an upload. Every entry is Pending until the admin marks it as
// Completed, by hand and one at a time; marking sets the status and
// nothing else. The tabs with their counts, the search, the table, "load
// more" and the control of a row are the same for all of them, and here.

export const STATUS_TABS = [...SUPPLIER_PRICE_CHANGE_STATUSES, "all"] as const;
export type StatusTab = (typeof STATUS_TABS)[number];

export const STATUS_TAB_LABEL: Record<StatusTab, string> = {
  pending: "Pending",
  completed: "Completed",
  all: "All",
};

const STATUS_LABEL: Record<SupplierPriceChangeStatus, string> = {
  pending: "Pending",
  completed: "Completed",
};

/** The status a tab asks the API for; `all` asks for every entry. */
export const statusOf = (tab: StatusTab) => (tab === "all" ? undefined : tab);

/** What such a list holds: an entry whose status a person sets. */
export interface StatusEntry {
  id: Id;
  status: SupplierPriceChangeStatus;
  statusChangedAt: IsoDateTime | null;
  statusChangedBy: { id: Id; name: string } | null;
}

interface StatusActionsValue {
  /** The entry on its way. */
  busy: Id | null;
  /** `label` names the entry in the message that follows. */
  setStatus: (
    entry: StatusEntry,
    status: SupplierPriceChangeStatus,
    label: string,
  ) => void;
}

/** What a row can do: set its status. */
export const StatusActions = createContext<StatusActionsValue>({
  busy: null,
  setStatus: () => undefined,
});

/**
 * Sets a status by hand: the message when it worked, the API's sentence
 * when it did not, and the list read again where the entry is gone.
 */
export function useStatusActions(options: {
  mutation: UseMutationResult<
    unknown,
    unknown,
    { id: Id; status: SupplierPriceChangeStatus }
  >;
  /** The entry does not exist any more. */
  gone: (error: unknown) => boolean;
  onGone: () => void;
}): StatusActionsValue {
  const { mutation, gone, onGone } = options;
  return {
    busy: mutation.isPending ? (mutation.variables?.id ?? null) : null,
    setStatus: (entry, next, label) => {
      mutation.mutate(
        { id: entry.id, status: next },
        {
          onSuccess: () =>
            notify.success(
              next === "completed"
                ? "Marked as completed"
                : "Marked as pending",
              label,
            ),
          onError: (error) => {
            notify.error(error, "The status was not changed");
            // The entry is gone: the list says what is there now.
            if (gone(error)) onGone();
          },
        },
      );
    },
  };
}

/** The status of an entry, who set it and when, and the control that changes it. */
export function StatusCell({
  entry,
  label,
}: {
  entry: StatusEntry;
  /** What the entry is called: the product with its pack size. */
  label: string;
}) {
  const { busy, setStatus } = useContext(StatusActions);
  const next = entry.status === "pending" ? "completed" : "pending";
  const action = next === "completed" ? "Mark as completed" : "Mark as pending";
  return (
    <span className="flex flex-col items-start gap-1">
      <Badge tone={entry.status === "pending" ? "attention" : "success"}>
        {STATUS_LABEL[entry.status]}
      </Badge>
      {entry.statusChangedAt ? (
        <span className="text-13 whitespace-normal text-ink-subtle">
          {entry.statusChangedBy ? `by ${entry.statusChangedBy.name} ` : ""}
          on {formatDateTime(entry.statusChangedAt)}
        </span>
      ) : null}
      <Can permission="catalog.manage">
        <Button
          size="sm"
          loading={busy === entry.id}
          disabled={busy !== null && busy !== entry.id}
          aria-label={`${action}: ${label}`}
          onClick={() => setStatus(entry, next, label)}
        >
          {action}
        </Button>
      </Can>
    </span>
  );
}

/** The pages of a list that is loaded by cursor. */
interface PagedList<T> {
  data: { pages: { items: T[] }[] } | undefined;
  isPlaceholderData: boolean;
  error: unknown;
  isFetchNextPageError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  refetch: () => unknown;
  fetchNextPage: () => unknown;
}

/**
 * The tabs Pending, Completed and All with their counts, the search, the
 * table and "load more". Where it is (tab, search) is the caller's: the
 * page keeps it in the address.
 */
export function StatusList<T extends StatusEntry>({
  tab,
  onTab,
  q,
  onSearch,
  counts,
  list,
  columns,
  card,
  actions,
  tabsLabel,
  caption,
  searchLabel,
  searchPlaceholder,
  noun,
  icon,
  emptyTitle,
  matchTitle,
  emptyText,
  onLoadMore,
}: {
  tab: StatusTab;
  onTab: (tab: StatusTab) => void;
  q: string;
  onSearch: (q: string) => void;
  /** Left out: the tabs carry no number. */
  counts: Record<SupplierPriceChangeStatus, number> | undefined;
  list: PagedList<T>;
  columns: Column<T>[];
  /** On phones, a card per entry instead of the table. */
  card?: (entry: T) => ReactNode;
  actions: StatusActionsValue;
  tabsLabel: string;
  caption: (tab: StatusTab) => string;
  searchLabel: string;
  searchPlaceholder: string;
  /** What is counted: "supplier price change". */
  noun: string;
  icon: ReactNode;
  emptyTitle: Record<StatusTab, string>;
  /** When the search finds nothing. */
  matchTitle: string;
  emptyText: string;
  /** Before the next page is asked for. */
  onLoadMore?: () => void;
}) {
  const rows = list.data?.pages.flatMap((page) => page.items);
  const figure = (entry: StatusTab) =>
    counts
      ? entry === "all"
        ? counts.pending + counts.completed
        : counts[entry]
      : undefined;
  return (
    <StatusActions.Provider value={actions}>
      <Tabs
        value={tab}
        onValueChange={(next) =>
          onTab(STATUS_TABS.find((entry) => entry === next) ?? "pending")
        }
        className="flex flex-col gap-3"
      >
        <TabsList aria-label={tabsLabel}>
          {STATUS_TABS.map((entry) => {
            const total = figure(entry);
            return (
              <TabsTrigger key={entry} value={entry}>
                {STATUS_TAB_LABEL[entry]}
                {total !== undefined ? (
                  <span className="text-ink-subtle tabular">
                    {total.toLocaleString("en")}
                  </span>
                ) : null}
              </TabsTrigger>
            );
          })}
        </TabsList>
        <TabsContent value={tab} className="flex flex-col gap-3">
          <FilterBar active={Boolean(q)} onClear={() => onSearch("")}>
            <SearchField
              label={searchLabel}
              placeholder={searchPlaceholder}
              value={q}
              onChange={onSearch}
              className="sm:w-96"
            />
          </FilterBar>
          <DataTable
            caption={caption(tab)}
            columns={columns}
            data={rows}
            getRowId={(entry) => entry.id}
            card={card}
            refreshing={list.isPlaceholderData}
            error={list.isFetchNextPageError ? undefined : list.error}
            onRetry={() => void list.refetch()}
            empty={
              <EmptyState icon={icon} title={q ? matchTitle : emptyTitle[tab]}>
                {q ? "Change the search or empty it." : emptyText}
              </EmptyState>
            }
            footer={
              <LoadMore
                shown={rows?.length ?? 0}
                total={q ? undefined : figure(tab)}
                noun={noun}
                hasMore={list.hasNextPage}
                loading={list.isFetchingNextPage}
                onLoadMore={() => {
                  onLoadMore?.();
                  void list.fetchNextPage();
                }}
                error={list.isFetchNextPageError ? list.error : undefined}
              />
            }
          />
        </TabsContent>
      </Tabs>
    </StatusActions.Provider>
  );
}
