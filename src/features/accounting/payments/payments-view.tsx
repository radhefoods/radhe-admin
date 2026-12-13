"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { ArrowLeftRight, FileUp, Plus, WandSparkles, X } from "lucide-react";
import { useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  chipClass,
  chipRemoveClass,
  FilterBar,
  FilterSelect,
  SearchField,
  SortSelect,
  type FilterOption,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScrollX } from "@/components/ui/scroll-x";
import { Alert, Card, CardHeader, EmptyState } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_TRANSACTION_TYPES,
  type AccountingAutoMatchResult,
  type AccountingDay,
  type AccountingTransaction,
  type AccountingTransactionQuery,
  type AccountingTransactionSummary,
  type AccountingTransactionType,
  type Id,
} from "@/lib/api/types";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { AccountingAction, AccountingPage } from "../shared/access";
import { cents, count, day } from "../shared/format";
import { Loaded, Tile, Tiles } from "../shared/parts";
import {
  Coverage,
  CUSTOM_RANGE_HINT,
  SpanFilter,
  useSpan,
} from "../shared/span";
import { AccountsCard } from "./accounts-card";
import { ImportDialog } from "./import-dialog";
import { MovementDetailDialog } from "./movement-detail";
import { MovementDialog } from "./movement-dialog";
import {
  SORT_OPTIONS,
  SORT_VALUES,
  TRANSACTION_TYPE_LABEL,
  typeLabel,
} from "./payments";

// Payments & Transactions (38, section 7): the accounts with their
// balances, money in and out over the days of the date filter, what is
// still to assign and what is open, and the movements with what each pays.
// Every figure is the API's; the panel adds nothing up.

const PAGE = 50;

const ASSIGNMENTS = ["open", "assigned"] as const;
type Assignment = (typeof ASSIGNMENTS)[number];

const ASSIGNMENT_OPTIONS: readonly FilterOption<Assignment>[] = [
  { value: "open", label: "To assign" },
  { value: "assigned", label: "Assigned" },
];

const TYPE_OPTIONS: readonly FilterOption<AccountingTransactionType>[] =
  ACCOUNTING_TRANSACTION_TYPES.map((type) => ({
    value: type,
    label: TRANSACTION_TYPE_LABEL[type],
  }));

/** The filters of the list, in the address next to the date filter. */
const LIST_PARAMS = {
  account: param.id(),
  type: param.oneOf(ACCOUNTING_TRANSACTION_TYPES),
  assigned: param.oneOf(ASSIGNMENTS),
  q: param.text(120),
  importId: param.text(80),
  documentId: param.id(),
  obligationId: param.id(),
  sort: param.oneOf(SORT_VALUES),
  allDates: param.flag(),
};

export function PaymentsView() {
  return (
    <AccountingPage>
      <Payments />
    </AccountingPage>
  );
}

/** Money in and out over the days of the answer, and what is open as of now. */
function Summary({
  summary,
  onShowType,
  onShowUnassigned,
}: {
  summary: AccountingTransactionSummary;
  onShowType: (type: AccountingTransactionType) => void;
  onShowUnassigned: () => void;
}) {
  return (
    <>
      <div className="flex flex-col gap-3">
        {/* Money in and out carry no comparison: only the days are printed. */}
        <Coverage
          view={{ from: summary.from, to: summary.to, days: summary.days }}
        />
        <Tiles className="xl:grid-cols-2">
          <Tile
            label="Money in"
            value={cents(summary.moneyIn)}
            detail="Without transfers between your own accounts."
          />
          <Tile
            label="Money out"
            value={cents(summary.moneyOut)}
            detail="Without transfers between your own accounts."
          />
        </Tiles>
      </div>

      {summary.byType.length > 0 ? (
        <Card>
          <CardHeader
            title="By type"
            description="Every type that moved in these days, transfers included."
          />
          <ScrollX label="Money in and out by type">
            <table className="w-full min-w-[32rem] text-13">
              <caption className="sr-only">Money in and out by type</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs font-semibold text-ink-subtle">
                  <th scope="col" className="py-2 pr-3 pl-4 sm:pl-5">
                    Type
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Money in
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Money out
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right sm:pr-5">
                    Movements
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {summary.byType.map((row) => (
                  <tr key={row.type}>
                    <td className="py-2 pr-3 pl-4 sm:pl-5">
                      <button
                        type="button"
                        onClick={() => onShowType(row.type)}
                        className="font-medium text-link hover:underline"
                      >
                        {typeLabel(row.type)}
                      </button>
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                      {cents(row.in)}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                      {cents(row.out)}
                    </td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap tabular sm:pr-5">
                      {count(row.count)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3">
        <SectionTitle description="Whatever the date filter says.">
          As of now
        </SectionTitle>
        <Tiles>
          <Tile
            label="Still to assign"
            value={cents(summary.unreconciled.amount)}
            tone={summary.unreconciled.count > 0 ? "attention" : undefined}
            detail={
              <>
                <span>{plural(summary.unreconciled.count, "movement")}</span>
                {summary.unreconciled.count > 0 ? (
                  <button
                    type="button"
                    onClick={onShowUnassigned}
                    className="font-medium text-link hover:underline"
                  >
                    Show them
                  </button>
                ) : null}
              </>
            }
          />
          <Tile
            label="Bills to pay"
            value={cents(summary.payables.amount)}
            detail={`${plural(summary.payables.count, "bill")}, approved and not paid in full`}
          />
          <Tile
            label="Of them overdue"
            value={cents(summary.overduePayables.amount)}
            tone={summary.overduePayables.count > 0 ? "danger" : undefined}
            detail={`${plural(summary.overduePayables.count, "bill")} past the due date`}
          />
          <Tile
            label="Sales to collect"
            value={cents(summary.receivables.amount)}
            detail={`${plural(summary.receivables.count, "sale")} outside the shop, not paid in full`}
          />
        </Tiles>
      </div>
    </>
  );
}

function MovementCell({
  row,
  onOpen,
}: {
  row: AccountingTransaction;
  onOpen: (id: Id) => void;
}) {
  const title = row.counterparty ?? row.reference ?? typeLabel(row.type);
  const purpose = row.counterparty ? row.reference : null;
  const marks = [
    row.imported ? "from a bank statement" : null,
    row.automatic ? "made by the system" : null,
    row.refundNumber ? `refund ${row.refundNumber}` : null,
  ].filter(Boolean);
  return (
    <span className="flex min-w-0 flex-col items-start">
      <button
        type="button"
        onClick={() => onOpen(row.id)}
        className="max-w-full truncate text-left font-medium text-link hover:underline"
      >
        {title}
      </button>
      {purpose ? (
        <span className="max-w-full truncate text-xs text-ink-subtle">
          {purpose}
        </span>
      ) : null}
      {marks.length > 0 ? (
        <span className="text-xs text-ink-subtle">{marks.join(" · ")}</span>
      ) : null}
    </span>
  );
}

function AssignmentCell({ row }: { row: AccountingTransaction }) {
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      {row.reconciled ? (
        <Badge tone="success">Assigned</Badge>
      ) : (
        <Badge tone="attention">To assign</Badge>
      )}
      <span className="text-xs text-ink-subtle tabular">
        {row.reconciled ? null : <>open {cents(row.unassigned)}</>}
        {row.allocations.length > 0
          ? `${row.reconciled ? "" : " · "}pays ${plural(row.allocations.length, "record")}`
          : null}
      </span>
    </span>
  );
}

function Payments() {
  const span = useSpan();
  const [filters, setFilters] = useUrlState(LIST_PARAMS);
  const [recording, setRecording] = useState(false);
  const [importing, setImporting] = useState(false);
  const [matching, setMatching] = useState(false);
  const [matched, setMatched] = useState<AccountingAutoMatchResult | null>(
    null,
  );
  const [openId, setOpenId] = useState<Id | null>(null);

  const accounts = useQuery({
    queryKey: queryKeys.accounting.part("accounts"),
    queryFn: ({ signal }) => api.accounting.accounts.list(signal),
  });
  // The summary takes the range and never a period.
  const summary = useQuery({
    queryKey: queryKeys.accounting.part("transactions-summary", span.query),
    queryFn: ({ signal }) =>
      api.accounting.transactions.summary(span.query ?? {}, signal),
    enabled: span.query !== null,
    placeholderData: keepPreviousData,
  });

  // The list takes two days and no range: the days of a custom range are
  // the ones chosen, the days of every other range are the ones the answer
  // of the summary states. The panel works out neither.
  const allDates = filters.allDates === true;
  const covered =
    summary.data && !summary.isPlaceholderData
      ? { from: summary.data.from, to: summary.data.to }
      : null;
  let days: { from: AccountingDay; to: AccountingDay } | "all" | null;
  if (allDates) days = "all";
  else if (span.query === null) days = null;
  else if (span.state.range === "custom") {
    days = { from: span.state.from, to: span.state.to };
  } else days = covered;

  const query: AccountingTransactionQuery | null =
    days === null
      ? null
      : {
          limit: PAGE,
          ...(days === "all" ? {} : days),
          ...(filters.account ? { accountId: filters.account } : {}),
          ...(filters.type ? { type: filters.type } : {}),
          ...(filters.assigned
            ? { reconciled: filters.assigned === "assigned" }
            : {}),
          ...(filters.q ? { search: filters.q } : {}),
          ...(filters.importId ? { importId: filters.importId } : {}),
          ...(filters.documentId ? { documentId: filters.documentId } : {}),
          ...(filters.obligationId
            ? { obligationId: filters.obligationId }
            : {}),
          ...(filters.sort ? { sort: filters.sort } : {}),
        };

  const list = useInfiniteQuery({
    queryKey: [...queryKeys.accounting.part("transactions", query), "pages"],
    queryFn: ({ pageParam, signal }) =>
      api.accounting.transactions.list(
        { ...(query ?? {}), ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: query !== null,
    placeholderData: keepPreviousData,
  });

  const autoMatch = useMutation({
    mutationFn: () => api.accounting.transactions.autoMatch(),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const rows = list.data?.pages.flatMap((page) => page.items);
  // Without its days the list waits: for the two days of a custom range,
  // or for the summary to say what the range covers.
  const waitingForDays = query === null;
  const tableData = waitingForDays
    ? span.query === null
      ? []
      : undefined
    : rows;
  const tableError = waitingForDays
    ? span.query === null
      ? null
      : summary.error
    : list.isFetchNextPageError
      ? null
      : list.error;

  const filtered =
    Boolean(filters.account) ||
    Boolean(filters.type) ||
    Boolean(filters.assigned) ||
    filters.q !== "" ||
    filters.importId !== "" ||
    Boolean(filters.documentId) ||
    Boolean(filters.obligationId) ||
    Boolean(filters.sort) ||
    allDates;
  const clear = () =>
    setFilters({
      account: undefined,
      type: undefined,
      assigned: undefined,
      q: "",
      importId: "",
      documentId: undefined,
      obligationId: undefined,
      sort: undefined,
      allDates: undefined,
    });

  const accountOptions: FilterOption<string>[] = (
    accounts.data?.items ?? []
  ).map((account) => ({ value: account.id, label: account.name }));

  const columns = useMemo<Column<AccountingTransaction>[]>(
    () => [
      {
        id: "day",
        header: "Day",
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {day(row.original.date)}
          </span>
        ),
        meta: { skeleton: "w-20" },
      },
      {
        id: "movement",
        header: "Movement",
        cell: ({ row }) => (
          <MovementCell row={row.original} onOpen={setOpenId} />
        ),
        meta: { className: "max-w-72", skeleton: "w-44" },
      },
      {
        id: "account",
        header: "Account",
        cell: ({ row }) =>
          row.original.account.name ?? (
            <span className="text-ink-subtle">No longer exists</span>
          ),
        meta: { className: "max-w-40 truncate", from: "md" },
      },
      {
        id: "type",
        header: "Type",
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {typeLabel(row.original.type)}
          </span>
        ),
        meta: { from: "lg" },
      },
      {
        id: "amount",
        header: "Amount",
        cell: ({ row }) => (
          <span className="font-semibold whitespace-nowrap text-ink">
            {cents(row.original.amount)}
          </span>
        ),
        meta: { align: "right", skeleton: "w-16" },
      },
      {
        id: "assignment",
        header: "What it pays",
        cell: ({ row }) => <AssignmentCell row={row.original} />,
        meta: { skeleton: "w-20" },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <Button
            size="sm"
            onClick={() => setOpenId(row.original.id)}
            aria-label={`Open the movement of ${day(row.original.date)}, ${cents(row.original.amount)}`}
          >
            Open
          </Button>
        ),
        meta: { align: "right", skeleton: "w-14" },
      },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Payments & Transactions"
        description="The accounts of the business, the money that came in and went out, and what each movement pays."
        actions={
          <>
            <AccountingAction
              permission="accounting.reconcile"
              quiet
              icon={<WandSparkles aria-hidden="true" />}
              onClick={() => setMatching(true)}
            >
              Match automatically
            </AccountingAction>
            <AccountingAction
              permission="accounting.reconcile"
              icon={<FileUp aria-hidden="true" />}
              disabled={accounts.data === undefined}
              onClick={() => setImporting(true)}
            >
              Import a statement
            </AccountingAction>
            <AccountingAction
              permission="accounting.payments"
              variant="primary"
              icon={<Plus aria-hidden="true" />}
              onClick={() => setRecording(true)}
            >
              Record a movement
            </AccountingAction>
          </>
        }
      />
      <PageBody>
        <SpanFilter span={span} />

        {matched ? (
          <Alert
            tone="success"
            title="Matched automatically"
            actions={
              <Button size="sm" onClick={() => setMatched(null)}>
                Close
              </Button>
            }
          >
            Movements assigned to their document: {count(matched.matched)}. One
            run looks at up to 500 movements; run it again while more wait.
          </Alert>
        ) : null}

        {span.query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <Loaded
            query={summary}
            label="Loading the summary"
            title="The summary could not be loaded"
          >
            {(data) => (
              <Summary
                summary={data}
                onShowType={(type) => setFilters({ type })}
                onShowUnassigned={() =>
                  setFilters({ assigned: "open", allDates: true })
                }
              />
            )}
          </Loaded>
        )}

        <Loaded
          query={accounts}
          label="Loading the accounts"
          title="The accounts could not be loaded"
        >
          {(data) => (
            <AccountsCard
              accounts={data.items}
              onShow={(accountId, unassignedOnly) =>
                setFilters({
                  account: accountId,
                  allDates: true,
                  ...(unassignedOnly ? { assigned: "open" as const } : {}),
                })
              }
            />
          )}
        </Loaded>

        <div className="flex flex-col gap-3">
          <SectionTitle
            description={
              allDates
                ? "Of all dates."
                : "Of the days of the date filter above."
            }
          >
            Movements
          </SectionTitle>
          <FilterBar
            active={filtered}
            onClear={clear}
            clearLabel="Clear filters"
          >
            <SearchField
              label="Search by counterparty or purpose"
              placeholder="Counterparty or purpose"
              value={filters.q}
              onChange={(next) => setFilters({ q: next })}
            />
            <FilterSelect
              label="Account"
              value={filters.account}
              options={accountOptions}
              onChange={(next) => setFilters({ account: next })}
            />
            <FilterSelect
              label="Type"
              value={filters.type}
              options={TYPE_OPTIONS}
              onChange={(next) => setFilters({ type: next })}
            />
            <FilterSelect
              label="Assignment"
              value={filters.assigned}
              options={ASSIGNMENT_OPTIONS}
              onChange={(next) => setFilters({ assigned: next })}
            />
            <button
              type="button"
              aria-pressed={allDates}
              onClick={() =>
                setFilters({ allDates: allDates ? undefined : true })
              }
              className={chipClass(allDates, "px-3")}
            >
              All dates
            </button>
            {filters.importId !== "" ? (
              <RemovableChip
                label="Import"
                value="one bank statement"
                onRemove={() => setFilters({ importId: "" })}
              />
            ) : null}
            {filters.documentId ? (
              <RemovableChip
                label="Pays"
                value="one document"
                onRemove={() => setFilters({ documentId: undefined })}
              />
            ) : null}
            {filters.obligationId ? (
              <RemovableChip
                label="Pays"
                value="one tax obligation"
                onRemove={() => setFilters({ obligationId: undefined })}
              />
            ) : null}
            <SortSelect
              value={filters.sort}
              options={SORT_OPTIONS}
              onChange={(next) => setFilters({ sort: next })}
            />
          </FilterBar>
          <DataTable
            caption="Movements of money"
            columns={columns}
            data={tableData}
            getRowId={(row) => row.id}
            refreshing={!waitingForDays && list.isPlaceholderData}
            error={tableError}
            onRetry={() =>
              void (waitingForDays ? summary.refetch() : list.refetch())
            }
            empty={
              <EmptyState
                icon={<ArrowLeftRight />}
                title={
                  span.query === null && !allDates
                    ? "Choose the dates first"
                    : "No movement here"
                }
                action={
                  filtered ? (
                    <Button onClick={clear}>Clear filters</Button>
                  ) : undefined
                }
              >
                {span.query === null && !allDates
                  ? "The list follows the date filter. Choose both days, or show all dates."
                  : filtered
                    ? "Change the filters or clear them."
                    : "Record a movement, or import a statement of the bank, and it appears here."}
              </EmptyState>
            }
            footer={
              rows && !waitingForDays ? (
                <LoadMore
                  shown={rows.length}
                  noun="movement"
                  hasMore={list.hasNextPage}
                  loading={list.isFetchingNextPage}
                  onLoadMore={() => void list.fetchNextPage()}
                  error={list.isFetchNextPageError ? list.error : null}
                />
              ) : null
            }
          />
        </div>
      </PageBody>

      {recording ? (
        <MovementDialog onClose={() => setRecording(false)} />
      ) : null}
      {importing ? (
        <ImportDialog
          accounts={accounts.data?.items ?? []}
          onClose={() => setImporting(false)}
          onShowImport={(importId) => setFilters({ importId, allDates: true })}
        />
      ) : null}
      {openId !== null ? (
        <MovementDetailDialog
          id={openId}
          onClose={() => setOpenId(null)}
          onOpen={setOpenId}
        />
      ) : null}
      <ConfirmDialog
        open={matching}
        onOpenChange={setMatching}
        title="Match automatically?"
        description="Every movement whose document is beyond doubt is assigned to it: the amount is what is open on the document, and its invoice number or its party is found in the movement. One run looks at up to 500 movements. A movement can be freed again afterwards."
        confirmLabel="Match automatically"
        onConfirm={async () => {
          setMatched(await autoMatch.mutateAsync());
        }}
      />
    </>
  );
}

/** A filter that came with a link (an import, a document): shown, and taken away with one click. */
function RemovableChip({
  label,
  value,
  onRemove,
}: {
  label: string;
  value: string;
  onRemove: () => void;
}) {
  return (
    <div className={chipClass(true)}>
      <span className="flex min-w-0 items-center gap-1.5 pr-1.5 pl-3">
        <span className="font-medium opacity-85">{label}</span>
        <span className="max-w-48 truncate">{value}</span>
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove the filter ${label}: ${value}`}
        className={chipRemoveClass}
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}
