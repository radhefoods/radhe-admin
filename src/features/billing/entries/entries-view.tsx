"use client";

import { Plus, ReceiptText, X } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
  chipClass,
  chipRemoveClass,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { ActionButton } from "@/components/domain/permission";
import { TwoLine } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/surface";
import {
  BILLING_ENTRY_STATES,
  BILLING_ENTRY_TYPES,
  BILLING_LIMITS,
  type BillingEntry,
  type BillingEntryType,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { useBillingContact } from "../contacts/queries";
import { Amount, EntryStateBadge, ReadOnlyNote } from "../parts";
import { useBilling } from "../use-billing";
import { useEntryCategories } from "./category";
import { DayFilter, dayParam } from "../blocks";
import { useBillingEntries } from "./queries";

/** The form of a new entry of one type. */
export function newEntryHref(type: BillingEntryType): Route {
  return (
    type === "expense"
      ? routes.billingEntryNew
      : `${routes.billingEntryNew}?type=${type}`
  ) as Route;
}

function EntryParty({ entry }: { entry: BillingEntry }) {
  return (
    <Link
      href={routes.billingEntry(entry.id)}
      className="text-sm font-semibold text-link hover:underline"
    >
      {entry.partyName}
    </Link>
  );
}

function EntryCard({
  entry,
  categoryName,
}: {
  entry: BillingEntry;
  categoryName: (key: string) => string;
}) {
  const { t, f } = useBilling();
  return (
    <div className="glass-inset flex flex-col gap-1.5 rounded-lg p-3">
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <EntryParty entry={entry} />
          <span className="truncate text-13 text-ink-subtle">
            {entry.description}
          </span>
        </span>
        <Amount value={entry.gross} strong signed />
      </div>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <EntryStateBadge state={entry.state} />
        <span className="text-13 text-ink-muted">
          {t.common.entryType[entry.type]}
        </span>
      </span>
      <span className="flex flex-wrap gap-x-3 text-13 text-ink-subtle">
        <span>{f.day(entry.date)}</span>
        {entry.number ? <span className="tabular">{entry.number}</span> : null}
        <span>{categoryName(entry.category)}</span>
        {entry.state === "open" ? (
          <span>
            {t.entries.columnOutstanding}: <Amount value={entry.outstanding} />
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** Expenses and other income (40): the list, with the API's filters and pages. */
export function BillingEntriesView() {
  const { t, f, manage } = useBilling();
  const e = t.entries;
  const [state, setState, clear] = useUrlState({
    type: param.oneOf(BILLING_ENTRY_TYPES),
    category: param.text(BILLING_LIMITS.entry.categoryMaxLength),
    state: param.oneOf(BILLING_ENTRY_STATES),
    q: param.text(BILLING_LIMITS.searchMaxLength),
    from: dayParam(),
    to: dayParam(),
    contactId: param.id(),
    page: param.page(),
  });
  const entries = useBillingEntries({
    type: state.type,
    category: state.category || undefined,
    state: state.state,
    contactId: state.contactId,
    q: state.q || undefined,
    from: state.from || undefined,
    to: state.to || undefined,
    page: state.page,
    limit: BILLING_LIMITS.pageLimit,
  });
  const categories = useEntryCategories();
  const contact = useBillingContact(state.contactId);
  const filtered = Boolean(
    state.type ||
    state.category ||
    state.state ||
    state.q ||
    state.from ||
    state.to ||
    state.contactId,
  );

  const categoryName = categories.name;
  const categoryOptions = useMemo(
    () =>
      (categories.categories ?? [])
        .filter((category) => !state.type || category.type === state.type)
        .map((category) => ({
          value: category.key,
          label: categoryName(category.key),
        })),
    [categories.categories, categoryName, state.type],
  );

  const columns = useMemo<Column<BillingEntry>[]>(
    () => [
      {
        id: "date",
        header: e.columnDate,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {f.day(row.original.date)}
          </span>
        ),
        meta: { skeleton: "w-20" },
      },
      {
        id: "party",
        header: e.columnParty,
        cell: ({ row }) => (
          <TwoLine
            primary={<EntryParty entry={row.original} />}
            secondary={row.original.description}
          />
        ),
        meta: { skeleton: "w-44", className: "max-w-72" },
      },
      {
        id: "number",
        header: e.columnNumber,
        cell: ({ row }) => (
          <span className="text-ink-muted tabular">
            {row.original.number ?? "—"}
          </span>
        ),
        meta: { from: "lg", skeleton: "w-24", className: "max-w-40 truncate" },
      },
      {
        id: "category",
        header: e.columnCategory,
        cell: ({ row }) => (
          <span className="text-ink-muted">
            {categoryName(row.original.category)}
          </span>
        ),
        meta: { from: "md", skeleton: "w-28", className: "max-w-48 truncate" },
      },
      {
        id: "type",
        header: e.columnType,
        cell: ({ row }) => (
          <span className="text-ink-muted">
            {t.common.entryType[row.original.type] ?? row.original.type}
          </span>
        ),
        meta: { from: "xl", skeleton: "w-16" },
      },
      {
        id: "state",
        header: e.columnState,
        cell: ({ row }) => <EntryStateBadge state={row.original.state} />,
        meta: { skeleton: "w-16" },
      },
      {
        id: "gross",
        header: e.columnGross,
        cell: ({ row }) => <Amount value={row.original.gross} strong signed />,
        meta: { align: "right", skeleton: "w-20" },
      },
      {
        id: "outstanding",
        header: e.columnOutstanding,
        cell: ({ row }) => <Amount value={row.original.outstanding} />,
        meta: { align: "right", from: "sm", skeleton: "w-20" },
      },
    ],
    [e, f, t, categoryName],
  );

  const create = (type: BillingEntryType, label: string, primary: boolean) =>
    manage ? (
      <Button asChild variant={primary ? "primary" : "secondary"}>
        <Link href={newEntryHref(type)}>
          <Plus />
          {label}
        </Link>
      </Button>
    ) : (
      <ActionButton
        permission="billing.manage"
        variant={primary ? "primary" : "secondary"}
        icon={<Plus />}
      >
        {label}
      </ActionButton>
    );

  return (
    <>
      <PageHeader
        title={e.title}
        description={e.description}
        actions={
          <>
            {create("income", e.newIncome, false)}
            {create("expense", e.newExpense, true)}
          </>
        }
      />
      <PageBody className="gap-3">
        <ReadOnlyNote />
        <FilterBar
          active={filtered}
          onClear={clear}
          clearLabel={t.common.clearFilters}
        >
          <SearchField
            label={e.searchLabel}
            placeholder={e.searchPlaceholder}
            value={state.q}
            onChange={(q) => setState({ q })}
          />
          <FilterSelect
            label={e.filterType}
            value={state.type}
            options={BILLING_ENTRY_TYPES.map((type) => ({
              value: type,
              label: t.common.entryType[type],
            }))}
            // A category belongs to one type: it goes with the type.
            onChange={(type) => setState({ type, category: "" })}
          />
          <FilterSelect
            label={e.filterCategory}
            value={state.category || undefined}
            options={categoryOptions}
            onChange={(category) => setState({ category: category ?? "" })}
          />
          <FilterSelect
            label={e.filterState}
            value={state.state}
            options={BILLING_ENTRY_STATES.map((value) => ({
              value,
              label: t.common.entryState[value],
            }))}
            onChange={(next) => setState({ state: next })}
          />
          <DayFilter
            label={e.filterFrom}
            value={state.from}
            onChange={(from) => setState({ from })}
          />
          <DayFilter
            label={e.filterTo}
            value={state.to}
            onChange={(to) => setState({ to })}
          />
          {state.contactId ? (
            <span className={chipClass(true, "gap-1.5 pl-2.5")}>
              <span className="font-medium opacity-80">{e.filterContact}</span>
              {contact.data ? (
                <span className="truncate">{contact.data.name}</span>
              ) : null}
              <button
                type="button"
                onClick={() => setState({ contactId: undefined })}
                aria-label={e.removeContactFilter}
                className={chipRemoveClass}
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </span>
          ) : null}
        </FilterBar>
        {state.state === undefined ? (
          <p className="text-xs text-ink-subtle">{e.voidHint}</p>
        ) : null}

        <DataTable
          caption={e.caption}
          columns={columns}
          data={entries.data?.items}
          getRowId={(entry) => entry.id}
          refreshing={entries.isPlaceholderData}
          error={entries.error}
          onRetry={() => void entries.refetch()}
          card={(entry) => (
            <EntryCard entry={entry} categoryName={categoryName} />
          )}
          empty={
            <EmptyState
              icon={<ReceiptText />}
              title={filtered ? e.emptyFilteredTitle : e.emptyTitle}
              action={
                filtered ? (
                  <Button onClick={clear}>{t.common.clearFilters}</Button>
                ) : manage ? (
                  <Button asChild variant="primary">
                    <Link href={newEntryHref("expense")}>{e.createFirst}</Link>
                  </Button>
                ) : null
              }
            >
              {filtered ? e.emptyFilteredText : e.emptyText}
            </EmptyState>
          }
          footer={
            entries.data ? (
              <Pagination
                {...entries.data}
                noun={e.pageNoun(entries.data.total)}
                onPage={(page) => setState({ page })}
              />
            ) : null
          }
        />
      </PageBody>
    </>
  );
}
