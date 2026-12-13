"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { Download, FileText, X } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  chipClass,
  chipRemoveClass,
  FilterBar,
  FilterSelect,
  SearchField,
  SortSelect,
  type FilterOption,
  type SortOption,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { StatusBadge } from "@/components/domain/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardBody,
  CardHeader,
  EmptyState,
} from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_DOCUMENT_DIRECTIONS,
  ACCOUNTING_DOCUMENT_KINDS,
  ACCOUNTING_DOCUMENT_PAYMENT_STATUSES,
  ACCOUNTING_DOCUMENT_RULES,
  ACCOUNTING_DOCUMENT_SALES_CHANNELS,
  ACCOUNTING_DOCUMENT_SECTIONS,
  ACCOUNTING_DOCUMENT_STATUSES,
  type AccountingDocument,
  type AccountingDocumentDirection,
  type AccountingDocumentKind,
  type AccountingDocumentQuery,
  type AccountingDocumentSalesChannel,
  type AccountingDocumentSection,
  type AccountingDocumentSortField,
  type SortParam,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { param, useUrlState, type Param } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import {
  ACCOUNTING_DOCUMENT_PAYMENT_STATUS,
  ACCOUNTING_DOCUMENT_STATUS,
  statusOptions,
} from "@/lib/status";
import { AccountingAction } from "../shared/access";
import { useDownload } from "../shared/download";
import { cents, DASH, day, readable, text } from "../shared/format";

// The list of the documents of the books (38, section 5): every invoice,
// receipt and paper, as `GET documents` answers it. The filters live in the
// address under the names other screens link with (`status`, `q`, `sort`,
// `direction`, `kind`, `payment`); the rest carry the names of the API. The
// list prints what a row carries and works nothing out.

// --- Words for the fixed lists of the API -------------------------------------

export const DOCUMENT_KIND_LABEL: Record<AccountingDocumentKind, string> = {
  invoice: "Invoice",
  credit_note: "Credit note",
  receipt: "Receipt",
  tax_notice: "Tax notice",
  statement: "Statement",
  other: "Other",
};

export const DOCUMENT_DIRECTION_LABEL: Record<
  AccountingDocumentDirection,
  string
> = {
  incoming: "Incoming",
  outgoing: "Outgoing",
};

export const DOCUMENT_CHANNEL_LABEL: Record<
  AccountingDocumentSalesChannel,
  string
> = {
  webshop: "Webshop",
  offline: "Offline",
  wholesale: "Wholesale",
};

const SECTION_LABEL: Record<AccountingDocumentSection, string> = {
  purchases: "Purchase invoices",
  delivery: "Delivery costs",
  supplier: "Supplier costs",
  packaging: "Packaging",
  marketing: "Marketing",
  expenses: "Business expenses",
  tax: "Tax documents",
  supporting: "Supporting documents",
};

// --- The filters in the address -----------------------------------------------

type DocumentSort = SortParam<AccountingDocumentSortField>;

/** Nothing chosen is the API's order: newest first. */
const SORT_OPTIONS: readonly SortOption<DocumentSort>[] = [
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "invoiceDate:desc", label: "Invoice date, latest first" },
  { value: "invoiceDate:asc", label: "Invoice date, earliest first" },
  { value: "dueDate:asc", label: "Due date, earliest first" },
  { value: "dueDate:desc", label: "Due date, latest first" },
  { value: "gross:desc", label: "Gross, highest first" },
  { value: "gross:asc", label: "Gross, lowest first" },
];

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** A day in the address; empty while not chosen. */
const dayParam: Param<string> = {
  parse: (raw) => (raw !== null && DAY.test(raw) ? raw : ""),
  serialize: (value) => (DAY.test(value) ? value : null),
};

const ID = /^[0-9A-Za-z_-]{1,64}$/;

/** The id of a record of the books, as another screen links it. */
const idParam: Param<string | undefined> = {
  parse: (raw) => (raw !== null && ID.test(raw) ? raw : undefined),
  serialize: (value) => value ?? null,
};

const LIST_PARAMS = {
  status: param.oneOf(ACCOUNTING_DOCUMENT_STATUSES),
  q: param.text(ACCOUNTING_DOCUMENT_RULES.searchMax),
  sort: param.oneOf(SORT_OPTIONS.map((option) => option.value)),
  direction: param.oneOf(ACCOUNTING_DOCUMENT_DIRECTIONS),
  kind: param.oneOf(ACCOUNTING_DOCUMENT_KINDS),
  payment: param.oneOf(ACCOUNTING_DOCUMENT_PAYMENT_STATUSES),
  // The name of the API, as a notification of the dashboard links it. Read
  // only: a choice made here is written as `payment`.
  paymentStatus: param.oneOf(ACCOUNTING_DOCUMENT_PAYMENT_STATUSES),
  channel: param.oneOf(ACCOUNTING_DOCUMENT_SALES_CHANNELS),
  section: param.oneOf(ACCOUNTING_DOCUMENT_SECTIONS),
  categoryId: idParam,
  subcategoryId: idParam,
  campaignId: idParam,
  party: param.text(ACCOUNTING_DOCUMENT_RULES.partyNameMax),
  // Not `from` and `to`: those belong to the date filter of the screens
  // that show this list under their summary.
  invoiceFrom: dayParam,
  invoiceTo: dayParam,
  dueBefore: dayParam,
  recurring: param.flag(),
  paidPrivately: param.flag(),
  hasFile: param.flag(),
  openRequests: param.flag(),
};

type Flag = "true" | "false";

const flagValue = (value: boolean | undefined): Flag | undefined =>
  value === undefined ? undefined : value ? "true" : "false";

const flagOf = (value: Flag | undefined): boolean | undefined =>
  value === undefined ? undefined : value === "true";

const YES_NO: readonly FilterOption<Flag>[] = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

const FILE_OPTIONS: readonly FilterOption<Flag>[] = [
  { value: "true", label: "With a file" },
  { value: "false", label: "Still waits for its file" },
];

/** `openRequests=false` filters nothing, so only the one choice is offered. */
const REQUEST_OPTIONS: readonly FilterOption<"true">[] = [
  { value: "true", label: "Open" },
];

const STATUS_OPTIONS = statusOptions(ACCOUNTING_DOCUMENT_STATUS);
const PAYMENT_OPTIONS = statusOptions(ACCOUNTING_DOCUMENT_PAYMENT_STATUS);

const KIND_OPTIONS = ACCOUNTING_DOCUMENT_KINDS.map((kind) => ({
  value: kind,
  label: DOCUMENT_KIND_LABEL[kind],
}));

const DIRECTION_OPTIONS = ACCOUNTING_DOCUMENT_DIRECTIONS.map((direction) => ({
  value: direction,
  label: DOCUMENT_DIRECTION_LABEL[direction],
}));

const CHANNEL_OPTIONS = ACCOUNTING_DOCUMENT_SALES_CHANNELS.map((channel) => ({
  value: channel,
  label: DOCUMENT_CHANNEL_LABEL[channel],
}));

const SECTION_OPTIONS = ACCOUNTING_DOCUMENT_SECTIONS.map((section) => ({
  value: section,
  label: SECTION_LABEL[section],
}));

const PAGE = 50;

// --- The cells ----------------------------------------------------------------

function DocumentCell({ row }: { row: AccountingDocument }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <Link
          href={routes.accountingDocument(row.id)}
          className="font-medium whitespace-nowrap text-link tabular hover:underline"
        >
          {row.reference}
        </Link>
        {row.duplicate ? (
          <Badge tone="attention">Likely duplicate</Badge>
        ) : null}
        {row.file === null ? <Badge tone="neutral">No file yet</Badge> : null}
      </span>
      <span className="truncate text-13 text-ink-muted">{text(row.party)}</span>
      {row.invoiceNumber ? (
        <span className="truncate text-xs text-ink-subtle">
          No. {row.invoiceNumber}
        </span>
      ) : null}
    </span>
  );
}

/** Where a document is filed; a sale has no category of spending, it has a channel. */
function FiledCell({ row }: { row: AccountingDocument }) {
  const filed = row.category
    ? row.category.name
    : row.channel
      ? `Sale, ${DOCUMENT_CHANNEL_LABEL[row.channel].toLowerCase()}`
      : DASH;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="truncate text-ink">{filed}</span>
      {row.subcategory ? (
        <span className="truncate text-xs text-ink-muted">
          {row.subcategory.name}
        </span>
      ) : null}
      <span className="truncate text-xs text-ink-subtle">
        {[
          DOCUMENT_KIND_LABEL[row.kind] ?? readable(row.kind),
          DOCUMENT_DIRECTION_LABEL[row.direction] ?? readable(row.direction),
          row.recurring ? "recurring" : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </span>
  );
}

function DatesCell({ row }: { row: AccountingDocument }) {
  return (
    <span className="flex flex-col gap-0.5 whitespace-nowrap tabular">
      <span>{day(row.invoiceDate)}</span>
      {row.dueDate ? (
        <span className="text-xs text-ink-subtle">due {day(row.dueDate)}</span>
      ) : null}
    </span>
  );
}

/** The gross as it counts: negative for a credit note. */
function GrossCell({ row }: { row: AccountingDocument }) {
  return (
    <span className="inline-flex flex-col items-end gap-0.5 whitespace-nowrap">
      <span className="font-medium text-ink">{cents(row.signedGross)}</span>
      {row.currency !== "EUR" ? (
        <span className="text-xs text-danger-fg">stated in {row.currency}</span>
      ) : null}
    </span>
  );
}

/** The status, what the checks found, and what the tax adviser still asks for. */
function StatusCell({ row }: { row: AccountingDocument }) {
  return (
    <span className="flex flex-col items-start gap-1">
      <StatusBadge kind="accountingDocument" value={row.status} />
      {row.issues.errors > 0 ? (
        <span className="text-xs font-medium whitespace-nowrap text-danger-fg">
          {plural(row.issues.errors, "error")}
        </span>
      ) : null}
      {row.issues.warnings > 0 ? (
        <span className="text-xs whitespace-nowrap text-ink-muted">
          {plural(row.issues.warnings, "warning")}
        </span>
      ) : null}
      {row.openRequests > 0 ? (
        <Badge tone="attention" dot={false}>
          {plural(row.openRequests, "open request")}
        </Badge>
      ) : null}
    </span>
  );
}

function PaymentCell({ row }: { row: AccountingDocument }) {
  const { payment } = row;
  const open = payment.status === "unpaid" || payment.status === "partial";
  return (
    <span className="flex flex-col items-start gap-1">
      <StatusBadge kind="accountingPayment" value={payment.status} />
      {open ? (
        <span className="text-xs whitespace-nowrap text-ink-muted tabular">
          open: {cents(payment.outstanding)}
        </span>
      ) : null}
      {payment.status === "partial" ? (
        <span className="text-xs whitespace-nowrap text-ink-subtle tabular">
          paid: {cents(payment.paidAmount)}
        </span>
      ) : null}
      {row.paidPrivately ? (
        <span className="text-xs whitespace-nowrap text-ink-subtle">
          paid privately
        </span>
      ) : null}
    </span>
  );
}

const columns: Column<AccountingDocument>[] = [
  {
    id: "document",
    header: "Document",
    cell: ({ row }) => <DocumentCell row={row.original} />,
    meta: { className: "max-w-64", skeleton: "w-40" },
  },
  {
    id: "filed",
    header: "Filed under",
    cell: ({ row }) => <FiledCell row={row.original} />,
    meta: { className: "max-w-44", from: "md" },
  },
  {
    id: "dates",
    header: "Invoice date",
    cell: ({ row }) => <DatesCell row={row.original} />,
    meta: { skeleton: "w-20" },
  },
  {
    id: "gross",
    header: "Gross",
    cell: ({ row }) => <GrossCell row={row.original} />,
    meta: { align: "right", skeleton: "w-16" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => <StatusCell row={row.original} />,
    meta: { skeleton: "w-24" },
  },
  {
    id: "payment",
    header: "Payment",
    cell: ({ row }) => <PaymentCell row={row.original} />,
    meta: { skeleton: "w-20", from: "sm" },
  },
];

function RowCard({ row, inset }: { row: AccountingDocument; inset: boolean }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 p-3.5",
        inset ? "glass-inset rounded-lg" : "glass-card glass-lift rounded-xl",
      )}
    >
      <DocumentCell row={row} />
      <FiledCell row={row} />
      <div className="flex flex-wrap items-start justify-between gap-3 text-13">
        <DatesCell row={row} />
        <GrossCell row={row} />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <StatusCell row={row} />
        <PaymentCell row={row} />
      </div>
    </div>
  );
}

// --- The list -----------------------------------------------------------------

export interface DocumentListProps {
  /**
   * The section of Tax & Accounting the list belongs to. It is sent as
   * `section`, and neither a section nor a direction is offered as a
   * filter: a section holds incoming documents only.
   */
  section?: AccountingDocumentSection;
  /** With a title the list stands in a card of its own. */
  title?: string;
  /**
   * Leaves the status out of the filter chips, for a screen that shows the
   * statuses as tabs. The `status` of the address still counts.
   */
  hideStatus?: boolean;
}

/**
 * The documents of the books as a cursor list: its filters in the address,
 * a row per document that leads to its review screen, the status and the
 * payment, what the checks found, the mark of a likely duplicate and the
 * open requests of the tax adviser.
 */
export function DocumentList({
  section,
  title,
  hideStatus = false,
}: DocumentListProps) {
  const id = useId();
  const [state, setState] = useUrlState(LIST_PARAMS);
  const download = useDownload();

  const payment = state.payment ?? state.paymentStatus;
  const inSection = section ?? state.section;
  const datesInOrder =
    state.invoiceFrom === "" ||
    state.invoiceTo === "" ||
    state.invoiceFrom <= state.invoiceTo;

  const query: AccountingDocumentQuery = {
    section: inSection,
    status: state.status,
    direction: section ? undefined : state.direction,
    kind: state.kind,
    channel: section ? undefined : state.channel,
    paymentStatus: payment,
    categoryId: state.categoryId,
    subcategoryId: state.subcategoryId,
    campaignId: state.campaignId,
    party: state.party === "" ? undefined : state.party,
    search: state.q === "" ? undefined : state.q,
    from:
      datesInOrder && state.invoiceFrom !== "" ? state.invoiceFrom : undefined,
    to: datesInOrder && state.invoiceTo !== "" ? state.invoiceTo : undefined,
    dueBefore: state.dueBefore === "" ? undefined : state.dueBefore,
    recurring: state.recurring,
    paidPrivately: state.paidPrivately,
    hasFile: state.hasFile,
    // `false` filters nothing, so it is not sent.
    openRequests: state.openRequests === true ? true : undefined,
    sort: state.sort,
    limit: PAGE,
  };

  const list = useInfiniteQuery({
    queryKey: [...queryKeys.accounting.part("documents", query), "pages"],
    queryFn: ({ pageParam, signal }) =>
      api.accounting.documents.list({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.pages.flatMap((page) => page.items);

  // The categories are data: the filter offers what the API lists,
  // switched-off ones too, because their documents stay.
  const categories = useQuery({
    queryKey: queryKeys.accounting.part("document-categories", {}),
    queryFn: ({ signal }) => api.accounting.categories.list({}, signal),
  });
  const offered = (categories.data?.items ?? []).filter(
    (category) => !inSection || category.sections.includes(inSection),
  );
  const categoryOptions: FilterOption<string>[] = offered.map((category) => ({
    value: category.id,
    label: category.active ? category.name : `${category.name} (switched off)`,
  }));
  if (
    state.categoryId &&
    !categoryOptions.some((option) => option.value === state.categoryId)
  ) {
    categoryOptions.push({ value: state.categoryId, label: "One category" });
  }
  const chosenCategory = (categories.data?.items ?? []).find(
    (category) => category.id === state.categoryId,
  );
  const subcategoryOptions: FilterOption<string>[] = (
    chosenCategory?.subcategories ?? []
  ).map((subcategory) => ({
    value: subcategory.id,
    label: subcategory.active
      ? subcategory.name
      : `${subcategory.name} (switched off)`,
  }));
  if (
    state.subcategoryId &&
    !subcategoryOptions.some((option) => option.value === state.subcategoryId)
  ) {
    subcategoryOptions.push({
      value: state.subcategoryId,
      label: "One subcategory",
    });
  }

  // Spending is assigned to a campaign on the document: the filter is
  // offered where marketing documents are listed, or when a link set it.
  const withCampaigns =
    inSection === "marketing" || state.campaignId !== undefined;
  const campaigns = useQuery({
    queryKey: queryKeys.accounting.part("document-campaigns", {}),
    queryFn: ({ signal }) => api.accounting.marketing.campaigns({}, signal),
    enabled: withCampaigns,
  });
  const campaignOptions: FilterOption<string>[] = (
    campaigns.data?.items ?? []
  ).map((campaign) => ({ value: campaign.id, label: campaign.name }));
  if (
    state.campaignId &&
    !campaignOptions.some((option) => option.value === state.campaignId)
  ) {
    campaignOptions.push({ value: state.campaignId, label: "One campaign" });
  }

  const filtered =
    state.status !== undefined ||
    state.q !== "" ||
    (!section &&
      (state.direction !== undefined ||
        state.channel !== undefined ||
        state.section !== undefined)) ||
    state.kind !== undefined ||
    payment !== undefined ||
    state.categoryId !== undefined ||
    state.subcategoryId !== undefined ||
    state.campaignId !== undefined ||
    state.party !== "" ||
    state.invoiceFrom !== "" ||
    state.invoiceTo !== "" ||
    state.dueBefore !== "" ||
    state.recurring !== undefined ||
    state.paidPrivately !== undefined ||
    state.hasFile !== undefined ||
    state.openRequests === true;

  // Only the filters of the list: the address may also hold the date
  // filter of the screen around it, which stays.
  const clearFilters = () =>
    setState({
      status: undefined,
      q: "",
      sort: undefined,
      direction: undefined,
      kind: undefined,
      payment: undefined,
      paymentStatus: undefined,
      channel: undefined,
      section: undefined,
      categoryId: undefined,
      subcategoryId: undefined,
      campaignId: undefined,
      party: "",
      invoiceFrom: "",
      invoiceTo: "",
      dueBefore: "",
      recurring: undefined,
      paidPrivately: undefined,
      hasFile: undefined,
      openRequests: undefined,
    });

  // The archive takes ids, not a filter: it holds the files of the rows
  // that are shown.
  const withFile = (rows ?? []).filter((row) => row.file !== null);
  const zipBlocked =
    withFile.length === 0
      ? "None of the documents shown has a file."
      : withFile.length > ACCOUNTING_DOCUMENT_RULES.downloadMax
        ? `One ZIP holds at most ${ACCOUNTING_DOCUMENT_RULES.downloadMax} documents. Narrow the list with the filters.`
        : null;

  const caption = title ?? "Invoices and documents";

  const body = (
    <>
      <FilterBar
        active={filtered || state.sort !== undefined}
        onClear={clearFilters}
        clearLabel="Clear filters"
      >
        <SearchField
          label="Search by reference, supplier or customer, invoice number, file name or order number"
          placeholder="Reference, name, invoice number"
          value={state.q}
          onChange={(q) => setState({ q })}
        />
        {hideStatus ? null : (
          <FilterSelect
            label="Status"
            value={state.status}
            options={STATUS_OPTIONS}
            onChange={(status) => setState({ status })}
          />
        )}
        {section ? null : (
          <FilterSelect
            label="Direction"
            value={state.direction}
            options={DIRECTION_OPTIONS}
            onChange={(direction) => setState({ direction })}
          />
        )}
        <FilterSelect
          label="Kind"
          value={state.kind}
          options={KIND_OPTIONS}
          onChange={(kind) => setState({ kind })}
        />
        <FilterSelect
          label="Payment"
          value={payment}
          options={PAYMENT_OPTIONS}
          onChange={(next) =>
            setState({ payment: next, paymentStatus: undefined })
          }
        />
        {section ? null : (
          <FilterSelect
            label="Section"
            value={state.section}
            options={SECTION_OPTIONS}
            onChange={(next) => setState({ section: next })}
          />
        )}
        {categoryOptions.length > 0 ? (
          <FilterSelect
            label="Category"
            value={state.categoryId}
            options={categoryOptions}
            onChange={(categoryId) =>
              // A subcategory belongs to its category.
              setState({ categoryId, subcategoryId: undefined })
            }
          />
        ) : null}
        {subcategoryOptions.length > 0 ? (
          <FilterSelect
            label="Subcategory"
            value={state.subcategoryId}
            options={subcategoryOptions}
            onChange={(subcategoryId) => setState({ subcategoryId })}
          />
        ) : null}
        {withCampaigns && campaignOptions.length > 0 ? (
          <FilterSelect
            label="Campaign"
            value={state.campaignId}
            options={campaignOptions}
            onChange={(campaignId) => setState({ campaignId })}
          />
        ) : null}
        {section ? null : (
          <FilterSelect
            label="Sales channel"
            value={state.channel}
            options={CHANNEL_OPTIONS}
            onChange={(channel) => setState({ channel })}
          />
        )}
        <FilterSelect
          label="File"
          value={flagValue(state.hasFile)}
          options={FILE_OPTIONS}
          onChange={(next) => setState({ hasFile: flagOf(next) })}
        />
        <FilterSelect
          label="Requests"
          value={state.openRequests === true ? "true" : undefined}
          options={REQUEST_OPTIONS}
          onChange={(next) =>
            setState({ openRequests: next === "true" ? true : undefined })
          }
        />
        <FilterSelect
          label="Recurring"
          value={flagValue(state.recurring)}
          options={YES_NO}
          onChange={(next) => setState({ recurring: flagOf(next) })}
        />
        <FilterSelect
          label="Paid privately"
          value={flagValue(state.paidPrivately)}
          options={YES_NO}
          onChange={(next) => setState({ paidPrivately: flagOf(next) })}
        />
        {state.party !== "" ? (
          <div className={chipClass(true)}>
            <span className="flex min-w-0 items-center gap-1.5 pr-1.5 pl-3">
              <span className="font-medium">Name</span>
              <span className="max-w-48 truncate">{state.party}</span>
            </span>
            <button
              type="button"
              onClick={() => setState({ party: "" })}
              aria-label="Remove the filter Name"
              className={chipRemoveClass}
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ) : null}
        <SortSelect
          value={state.sort}
          options={SORT_OPTIONS}
          onChange={(sort) => setState({ sort })}
        />
      </FilterBar>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-13 text-ink-muted">
        <label htmlFor={`${id}-from`}>Invoice date from</label>
        <Input
          id={`${id}-from`}
          type="date"
          value={state.invoiceFrom}
          max={state.invoiceTo || undefined}
          onChange={(event) => setState({ invoiceFrom: event.target.value })}
          className="h-8 w-38 text-13 tabular"
        />
        <label htmlFor={`${id}-to`}>to</label>
        <Input
          id={`${id}-to`}
          type="date"
          value={state.invoiceTo}
          min={state.invoiceFrom || undefined}
          onChange={(event) => setState({ invoiceTo: event.target.value })}
          className="h-8 w-38 text-13 tabular"
        />
        <label htmlFor={`${id}-due`} className="sm:ml-3">
          Not paid and due up to
        </label>
        <Input
          id={`${id}-due`}
          type="date"
          value={state.dueBefore}
          onChange={(event) => setState({ dueBefore: event.target.value })}
          className="h-8 w-38 text-13 tabular"
        />
        {datesInOrder ? null : (
          <p role="alert" className="w-full text-danger-fg">
            The first invoice date comes after the last, so the dates are not
            used.
          </p>
        )}
      </div>

      <DataTable
        caption={caption}
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        refreshing={list.isPlaceholderData}
        error={list.error}
        onRetry={() => void list.refetch()}
        rowHref={(row) => routes.accountingDocument(row.id)}
        card={(row) => <RowCard row={row} inset={Boolean(title)} />}
        empty={
          <EmptyState
            icon={<FileText />}
            title={
              filtered
                ? "No document matches these filters"
                : "No documents here yet"
            }
            action={
              filtered ? (
                <Button onClick={clearFilters}>Clear filters</Button>
              ) : undefined
            }
          >
            {filtered
              ? "Change the filters or clear them."
              : "Upload an invoice or a receipt under its category, or enter a record by hand. It appears here and waits for review."}
          </EmptyState>
        }
        footer={
          rows && rows.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <LoadMore
                shown={rows.length}
                noun="document"
                hasMore={list.hasNextPage}
                loading={list.isFetchingNextPage}
                onLoadMore={() => void list.fetchNextPage()}
                error={list.isFetchNextPageError ? list.error : null}
              />
              <AccountingAction
                permission="accounting.export"
                quiet
                size="sm"
                icon={<Download aria-hidden="true" />}
                blocked={zipBlocked}
                loading={download.pending === "documents-zip"}
                onClick={() =>
                  void download.run(
                    "documents-zip",
                    () =>
                      api.accounting.documents.download(
                        withFile.map((row) => row.id),
                      ),
                    "documents.zip",
                  )
                }
              >
                Download {plural(withFile.length, "file")} shown as ZIP
              </AccountingAction>
            </div>
          ) : null
        }
      />
    </>
  );

  if (title) {
    return (
      <Card>
        <CardHeader title={title} />
        <CardBody className="flex flex-col gap-3">{body}</CardBody>
      </Card>
    );
  }
  return <div className="flex flex-col gap-3">{body}</div>;
}
