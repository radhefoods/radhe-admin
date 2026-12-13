"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { Download, FileText, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { Select } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { ManualDocumentButton } from "@/features/accounting/documents/manual-dialog";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_SALES_ARCHIVE_MAX,
  ACCOUNTING_SALES_CHANNELS,
  type AccountingAmounts,
  type AccountingDay,
  type AccountingSalesChannel,
  type AccountingSalesDocument,
  type AccountingSalesDownloadInput,
  type AccountingSalesInvoice,
  type AccountingSalesInvoiceQuery,
  type AccountingSalesSummary,
  type AccountingSpanQuery,
  type Cents,
  type InvoiceType,
} from "@/lib/api/types";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { INVOICE_TYPE, statusOptions } from "@/lib/status";
import { AccountingAction, AccountingPage } from "../shared/access";
import { useDownload } from "../shared/download";
import { Drill, type EntryFilter } from "../shared/entries";
import {
  cents,
  count,
  day,
  moment,
  rate,
  readable,
  span as spanText,
  text,
} from "../shared/format";
import {
  ChangeError,
  ComparisonTile,
  Loaded,
  Tile,
  Tiles,
} from "../shared/parts";
import {
  Coverage,
  CUSTOM_RANGE_HINT,
  SpanFilter,
  useSpan,
} from "../shared/span";
import { ShopPdfLink } from "./shop-pdf";

// Sales Invoices (38, section 6). The invoices and credit notes of the shop
// are read into the books by themselves; a sale outside the shop is a
// document entered by hand. The summary is the API's answer to the range
// (it takes no calendar period), the list is a cursor list of the same
// days. The panel adds nothing up.

/** The rows of one page of the list. */
const PAGE = 50;
/** `search` of the list takes at most 40 characters. */
const SEARCH_MAX = 40;

const INVOICE_TYPES = [
  "invoice",
  "credit_note",
] as const satisfies readonly InvoiceType[];

const TYPE_OPTIONS = statusOptions(INVOICE_TYPE);

const CHANNEL_LABEL: Record<AccountingSalesChannel, string> = {
  webshop: "Webshop",
  offline: "Offline",
  wholesale: "Wholesale",
};

const FILTERS = {
  channel: param.oneOfOr(ACCOUNTING_SALES_CHANNELS, "webshop"),
  type: param.oneOf(INVOICE_TYPES),
  q: param.text(SEARCH_MAX),
};

/**
 * What the summary sums up (the API's `sales.service`): the income entries
 * of the books by invoice date. The same words open the entries of a figure.
 */
const BOOKS: EntryFilter = { basis: "accrual", side: "income" };

/** The first and the last day the list and the ZIP cover. */
interface Days {
  from: AccountingDay;
  to: AccountingDay;
}

export function SalesInvoicesView() {
  return (
    <AccountingPage>
      <Sales />
    </AccountingPage>
  );
}

function Sales() {
  // The summary takes the date filter without a calendar period.
  const span = useSpan();
  const summary = useQuery({
    queryKey: queryKeys.accounting.part("sales-summary", span.query),
    queryFn: ({ signal }) =>
      api.accounting.sales.summary(span.query ?? {}, signal),
    enabled: span.query !== null,
    placeholderData: keepPreviousData,
  });
  const sync = useQuery({
    queryKey: queryKeys.accounting.part("sync"),
    queryFn: ({ signal }) => api.accounting.sync.status(signal),
  });
  const run = useMutation({
    mutationFn: () => api.accounting.sync.run(),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (result) => {
      notify.success(
        "The shop was read into the books",
        `${plural(result.invoices, "invoice")}, ${plural(result.refunds, "refund")}, ${plural(result.orders, "order")}; ${plural(result.entries, "new entry", "new entries")}.`,
      );
    },
  });

  // The list and the ZIP ask for days, not for a range: the days of a
  // custom range are the ones chosen, every other range is told by the
  // summary's answer. The panel works no day out.
  const answered =
    summary.data && !summary.isPlaceholderData ? summary.data : null;
  const days: Days | null =
    span.query === null
      ? null
      : span.query.range === "custom" && span.query.from && span.query.to
        ? { from: span.query.from, to: span.query.to }
        : answered
          ? { from: answered.from, to: answered.to }
          : null;

  return (
    <>
      <PageHeader
        title="Sales Invoices"
        description="The invoices and credit notes of the shop, and the sales invoiced outside the shop."
        actions={
          <>
            <AccountingAction
              permission="accounting.records"
              quiet
              icon={<RefreshCw />}
              loading={run.isPending}
              onClick={() => run.mutate()}
            >
              Sync now
            </AccountingAction>
            <ManualDocumentButton
              direction="outgoing"
              label="Enter a sale outside the shop"
            />
          </>
        }
      />
      <PageBody>
        <div className="flex flex-col gap-2">
          <p className="text-13 text-ink-muted">
            The sales of the shop are read into the books by themselves.{" "}
            {sync.data
              ? sync.data.lastSyncAt
                ? `Last read: ${moment(sync.data.lastSyncAt)}.`
                : "They were not read yet."
              : sync.isError
                ? "When they were last read could not be loaded."
                : null}
          </p>
          <ChangeError error={run.error} />
        </div>

        <SpanFilter span={span} />

        {span.query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <>
            <Loaded query={summary} label="Loading the sales">
              {(data) => (
                <div
                  className={cn(
                    "flex flex-col gap-6",
                    summary.isPlaceholderData &&
                      "opacity-60 transition-opacity",
                  )}
                >
                  <Summary data={data} span={span.query} />
                </div>
              )}
            </Loaded>
            {/* Without the days of the range the list cannot be asked for. */}
            {days !== null || !summary.isError ? (
              <InvoiceList
                days={days}
                counts={
                  answered
                    ? {
                        invoices: answered.invoices,
                        creditNotes: answered.creditNotes,
                      }
                    : null
                }
              />
            ) : null}
          </>
        )}
      </PageBody>
    </>
  );
}

// --- The summary ---------------------------------------------------------------

interface BreakdownRow {
  key: string;
  label: string;
  amounts: AccountingAmounts;
  /** `null`: the entries of this row cannot be named to `GET entries`. */
  filter: EntryFilter | null;
}

/** An amount of the summary: opens its entries where they can be named. */
function Amount({
  value,
  title,
  span,
  filter,
}: {
  value: Cents;
  title: string;
  span: AccountingSpanQuery | null;
  filter: EntryFilter | null;
}) {
  if (filter === null) return <>{cents(value)}</>;
  return <Drill amount={value} title={title} span={span} filter={filter} />;
}

function Summary({
  data,
  span,
}: {
  data: AccountingSalesSummary;
  span: AccountingSpanQuery | null;
}) {
  const groups: { title: string; rows: BreakdownRow[] }[] = [
    {
      title: "By channel",
      rows: data.byChannel.map((row) => ({
        key: row.channel,
        label:
          row.channel === "none"
            ? "Without a channel"
            : CHANNEL_LABEL[row.channel],
        amounts: row,
        filter:
          row.channel === "none" ? null : { ...BOOKS, channel: row.channel },
      })),
    },
    {
      title: "By kind",
      rows: data.byKind.map((row) => ({
        key: row.kind,
        label: row.kind === "none" ? "Without a kind" : readable(row.kind),
        amounts: row,
        filter: row.kind === "none" ? null : { ...BOOKS, kind: row.kind },
      })),
    },
    {
      title: "By VAT rate",
      rows: data.byVatRate.map((row) => ({
        key: String(row.vatRate),
        label: rate(row.vatRate),
        amounts: row,
        filter: { ...BOOKS, vatRate: row.vatRate },
      })),
    },
  ];

  return (
    <>
      <Coverage view={data} />
      <Tiles>
        <ComparisonTile
          label="Net"
          figure={data.net}
          value={
            <Drill
              amount={data.net.value}
              title="Invoiced, net"
              span={span}
              filter={BOOKS}
            />
          }
        />
        <ComparisonTile
          label="VAT"
          figure={data.vat}
          value={
            <Drill
              amount={data.vat.value}
              title="Invoiced, VAT"
              span={span}
              filter={BOOKS}
            />
          }
        />
        <ComparisonTile
          label="Gross"
          figure={data.gross}
          value={
            <Drill
              amount={data.gross.value}
              title="Invoiced, gross"
              span={span}
              filter={BOOKS}
            />
          }
        />
        <Tile
          label="Invoices of the shop"
          value={count(data.invoices)}
          detail={<span>Credit notes: {count(data.creditNotes)}</span>}
        />
      </Tiles>

      <Card>
        <CardHeader
          title="What was invoiced"
          description="From the books, by invoice date: every channel, the shop and the sales outside it."
        />
        <CardBody>
          <ScrollX label="What was invoiced, by channel, kind and VAT rate">
            <table className="w-full min-w-[30rem] text-13">
              <caption className="sr-only">
                What was invoiced, by channel, kind and VAT rate
              </caption>
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                  <th scope="col" className="py-2 pr-3">
                    Part
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Net
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    VAT
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Gross
                  </th>
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.title} className="divide-y divide-line">
                  <tr>
                    <th
                      scope="rowgroup"
                      colSpan={4}
                      className="pt-4 pb-1.5 text-left text-xs font-semibold text-ink-subtle"
                    >
                      {group.title}
                    </th>
                  </tr>
                  {group.rows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-2 text-ink-subtle">
                        Nothing was invoiced in these days.
                      </td>
                    </tr>
                  ) : (
                    group.rows.map((row) => (
                      <tr key={row.key}>
                        <th
                          scope="row"
                          className="py-2 pr-3 text-left font-normal text-ink"
                        >
                          {row.label}
                        </th>
                        <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                          <Amount
                            value={row.amounts.net}
                            title={`${row.label}, net`}
                            span={span}
                            filter={row.filter}
                          />
                        </td>
                        <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                          <Amount
                            value={row.amounts.vat}
                            title={`${row.label}, VAT`}
                            span={span}
                            filter={row.filter}
                          />
                        </td>
                        <td className="py-2 text-right whitespace-nowrap tabular">
                          <Amount
                            value={row.amounts.gross}
                            title={`${row.label}, gross`}
                            span={span}
                            filter={row.filter}
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              ))}
            </table>
          </ScrollX>
        </CardBody>
      </Card>
    </>
  );
}

// --- The list --------------------------------------------------------------------

/** The order of an invoice of the shop: a link, but not for a tax adviser. */
function OrderOfInvoice({
  invoice,
  adviser,
}: {
  invoice: AccountingSalesInvoice;
  adviser: boolean;
}) {
  return (
    <span className="text-xs whitespace-nowrap text-ink-subtle">
      Order{" "}
      {adviser ? (
        invoice.orderNumber
      ) : (
        <Link
          href={routes.order(invoice.orderId)}
          className="text-link hover:underline"
        >
          {invoice.orderNumber}
        </Link>
      )}
    </span>
  );
}

function shopColumns(adviser: boolean): Column<AccountingSalesInvoice>[] {
  return [
    {
      id: "number",
      header: "Number",
      cell: ({ row }) => (
        <span className="flex flex-col items-start gap-1">
          <ShopPdfLink
            number={row.original.number}
            type={row.original.type}
            className="font-medium whitespace-nowrap"
          />
          <StatusBadge kind="invoiceType" value={row.original.type} />
          {row.original.invoiceNumber ? (
            <span className="text-xs whitespace-nowrap text-ink-subtle">
              corrects {row.original.invoiceNumber}
            </span>
          ) : null}
        </span>
      ),
      meta: { skeleton: "w-32" },
    },
    {
      id: "issued",
      header: "Issued",
      cell: ({ row }) => (
        <span className="flex flex-col whitespace-nowrap tabular">
          {moment(row.original.issuedAt)}
          {row.original.paidAt ? (
            <span className="text-xs text-ink-subtle">
              paid {moment(row.original.paidAt)}
            </span>
          ) : row.original.type === "invoice" ? (
            <span className="text-xs text-ink-subtle">not paid</span>
          ) : null}
        </span>
      ),
      meta: { skeleton: "w-28" },
    },
    {
      id: "customer",
      header: "Customer",
      cell: ({ row }) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-ink">{row.original.customer}</span>
          <OrderOfInvoice invoice={row.original} adviser={adviser} />
        </span>
      ),
      meta: { className: "max-w-52", skeleton: "w-36" },
    },
    {
      id: "net",
      header: "Net",
      cell: ({ row }) => cents(row.original.totals.net),
      meta: { align: "right", from: "md", skeleton: "w-14" },
    },
    {
      id: "vat",
      header: "VAT",
      cell: ({ row }) => (
        <span className="flex flex-col items-end">
          {cents(row.original.totals.vat)}
          {row.original.vat.map((group) => (
            <span
              key={group.vatRate}
              className="text-xs whitespace-nowrap text-ink-subtle"
            >
              {rate(group.vatRate)}: {cents(group.vat)}
            </span>
          ))}
        </span>
      ),
      meta: { align: "right", from: "md", skeleton: "w-14" },
    },
    {
      id: "gross",
      header: "Gross",
      cell: ({ row }) => (
        <span className="flex flex-col items-end">
          <span className="font-semibold text-ink">
            {cents(row.original.totals.gross)}
          </span>
          <span className="text-xs whitespace-nowrap text-ink-subtle">
            delivery {cents(row.original.deliveryFee)}
          </span>
        </span>
      ),
      meta: { align: "right", skeleton: "w-16" },
    },
  ];
}

/** A sale outside the shop is a document: it opens under Invoices & Documents. */
const OUTSIDE_COLUMNS: Column<AccountingSalesDocument>[] = [
  {
    id: "number",
    header: "Number",
    cell: ({ row }) => (
      <span className="flex flex-col items-start gap-1">
        <Link
          href={routes.accountingDocument(row.original.documentId)}
          className="font-medium whitespace-nowrap text-link hover:underline"
        >
          {row.original.number}
        </Link>
        <StatusBadge kind="invoiceType" value={row.original.type} />
        {row.original.hasPdf ? null : (
          <span className="text-xs text-ink-subtle">no PDF file</span>
        )}
      </span>
    ),
    meta: { skeleton: "w-32" },
  },
  {
    id: "issued",
    header: "Invoice date",
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular">
        {day(row.original.issuedAt)}
      </span>
    ),
    meta: { skeleton: "w-20" },
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row }) => (
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-ink">{text(row.original.customer)}</span>
        {row.original.orderNumber ? (
          <span className="text-xs whitespace-nowrap text-ink-subtle">
            Order {row.original.orderNumber}
          </span>
        ) : null}
      </span>
    ),
    meta: { className: "max-w-52", skeleton: "w-36" },
  },
  {
    id: "net",
    header: "Net",
    cell: ({ row }) => cents(row.original.totals.net),
    meta: { align: "right", from: "md", skeleton: "w-14" },
  },
  {
    id: "vat",
    header: "VAT",
    cell: ({ row }) => cents(row.original.totals.vat),
    meta: { align: "right", from: "md", skeleton: "w-14" },
  },
  {
    id: "gross",
    header: "Gross",
    cell: ({ row }) => (
      <span className="font-semibold text-ink">
        {cents(row.original.totals.gross)}
      </span>
    ),
    meta: { align: "right", skeleton: "w-16" },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => (
      <span className="flex flex-col items-start gap-1">
        <StatusBadge kind="accountingDocument" value={row.original.status} />
        <StatusBadge
          kind="accountingPayment"
          value={row.original.payment.status}
        />
      </span>
    ),
    meta: { skeleton: "w-24" },
  },
];

function InvoiceList({
  days,
  counts,
}: {
  /** `null` while the range has not told its days yet. */
  days: Days | null;
  /** What the shop issued in these days, as the summary counts it. */
  counts: { invoices: number; creditNotes: number } | null;
}) {
  const id = useId();
  const { adviser } = useAccountingAccess();
  const [filters, setFilters] = useUrlState(FILTERS);
  const download = useDownload();
  /** The ZIP the API refused as too large, by its days and type. */
  const [refused, setRefused] = useState<string | null>(null);

  const query: AccountingSalesInvoiceQuery | null =
    days === null
      ? null
      : {
          channel: filters.channel,
          from: days.from,
          to: days.to,
          limit: PAGE,
          ...(filters.type ? { type: filters.type } : {}),
          ...(filters.q ? { search: filters.q } : {}),
        };
  const list = useInfiniteQuery({
    queryKey: [...queryKeys.accounting.part("sales-invoices", query), "pages"],
    queryFn: ({ pageParam, signal }) =>
      api.accounting.sales.list(
        { ...(query ?? {}), ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: query !== null,
  });

  // The answer names the channel it lists, and the rows differ by it.
  const pages = list.data?.pages;
  const channel = pages?.[0]?.channel ?? filters.channel;
  const shopRows: AccountingSalesInvoice[] = [];
  const outsideRows: AccountingSalesDocument[] = [];
  for (const page of pages ?? []) {
    if (page.channel === "webshop") shopRows.push(...page.items);
    else outsideRows.push(...page.items);
  }
  const ofShop = channel === "webshop";
  const shown = ofShop ? shopRows.length : outsideRows.length;

  const columns = useMemo(() => shopColumns(adviser), [adviser]);

  // The ZIP holds the invoices of the shop of these days, of the chosen
  // type. It is not asked for when it is known to hold more than the API
  // makes: by the summary's count of that type, by the rows listed, or
  // because the API refused these very days before.
  const zipKey = days ? `${days.from}|${days.to}|${filters.type ?? ""}` : null;
  const beyondCount =
    counts !== null &&
    (filters.type === "invoice"
      ? counts.invoices > ACCOUNTING_SALES_ARCHIVE_MAX
      : filters.type === "credit_note"
        ? counts.creditNotes > ACCOUNTING_SALES_ARCHIVE_MAX
        : counts.invoices > ACCOUNTING_SALES_ARCHIVE_MAX ||
          counts.creditNotes > ACCOUNTING_SALES_ARCHIVE_MAX);
  const beyondRows =
    ofShop &&
    filters.q === "" &&
    shopRows.length > ACCOUNTING_SALES_ARCHIVE_MAX;
  const tooMany =
    beyondCount || beyondRows || (zipKey !== null && refused === zipKey);
  const tooManyText = `A ZIP holds at most ${ACCOUNTING_SALES_ARCHIVE_MAX} invoices, and these days hold more. Choose a shorter range or one type.`;

  function downloadZip() {
    if (days === null || zipKey === null) return;
    const input: AccountingSalesDownloadInput = {
      from: days.from,
      to: days.to,
      ...(filters.type ? { type: filters.type } : {}),
    };
    const key = zipKey;
    void download.run(
      "zip",
      async () => {
        try {
          return await api.accounting.sales.download(input);
        } catch (error) {
          // Beyond the maximum: said under the button from now on.
          if (hasErrorCode(error, "ACCOUNTING_RANGE_INVALID")) setRefused(key);
          throw error;
        }
      },
      "sales-invoices.zip",
    );
  }

  const filtered =
    filters.channel !== "webshop" ||
    filters.type !== undefined ||
    filters.q !== "";
  const narrowed = filters.type !== undefined || filters.q !== "";

  const empty = (
    <EmptyState
      icon={<FileText />}
      title={
        ofShop
          ? "No invoices of the shop in these days"
          : "No sales outside the shop in these days"
      }
    >
      {narrowed
        ? "Change the search or the type, or choose other days."
        : ofShop
          ? "The invoices and credit notes the shop issues appear here by themselves."
          : "A sale invoiced outside the shop appears here once it is entered."}
    </EmptyState>
  );
  const footer = (
    <LoadMore
      shown={shown}
      noun={ofShop ? "invoice or credit note" : "document"}
      hasMore={list.hasNextPage}
      loading={list.isFetchingNextPage}
      onLoadMore={() => void list.fetchNextPage()}
      error={list.isFetchNextPageError ? list.error : null}
    />
  );
  const caption = `${CHANNEL_LABEL[channel]}: invoices and credit notes${days ? `, ${spanText(days)}` : ""}`;

  return (
    <div className="flex flex-col gap-3">
      <SectionTitle
        description={
          ofShop
            ? "What the shop issued, newest first. The number opens the PDF the customer has."
            : "Sales invoiced outside the shop, newest first. They are documents: the number opens one under Invoices & Documents."
        }
        actions={
          ofShop ? (
            <AccountingAction
              permission="accounting.export"
              icon={<Download />}
              loading={download.pending === "zip"}
              disabled={days === null}
              blocked={tooMany ? tooManyText : null}
              onClick={downloadZip}
            >
              Download as ZIP
            </AccountingAction>
          ) : null
        }
      >
        Invoices and credit notes{days ? `, ${spanText(days)}` : ""}
      </SectionTitle>

      <FilterBar
        active={filtered}
        onClear={() =>
          setFilters({ channel: "webshop", type: undefined, q: "" })
        }
        clearLabel="Clear filters"
      >
        <SearchField
          label={
            ofShop
              ? "Search by the beginning of an invoice number or an order number"
              : "Search by words of the customer, the number or an order"
          }
          placeholder={
            ofShop
              ? "Invoice or order number begins with"
              : "Customer or number"
          }
          value={filters.q}
          onChange={(next) => setFilters({ q: next })}
        />
        <label htmlFor={`${id}-channel`} className="sr-only">
          Channel
        </label>
        <Select
          id={`${id}-channel`}
          value={filters.channel}
          onChange={(event) => {
            const next = ACCOUNTING_SALES_CHANNELS.find(
              (entry) => entry === event.target.value,
            );
            if (next) setFilters({ channel: next });
          }}
          className="h-8 w-36 text-13"
        >
          {ACCOUNTING_SALES_CHANNELS.map((entry) => (
            <option key={entry} value={entry}>
              {CHANNEL_LABEL[entry]}
            </option>
          ))}
        </Select>
        <FilterSelect
          label="Type"
          value={filters.type}
          options={TYPE_OPTIONS}
          onChange={(type) => setFilters({ type })}
        />
      </FilterBar>

      {ofShop && tooMany ? <Alert tone="warning">{tooManyText}</Alert> : null}
      {ofShop && filters.q !== "" ? (
        <p className="text-13 text-ink-muted">
          The ZIP holds every invoice of the shop of these days, whatever the
          search.
        </p>
      ) : null}

      {ofShop ? (
        <DataTable
          caption={caption}
          columns={columns}
          data={pages === undefined ? undefined : shopRows}
          getRowId={(row) => row.id}
          error={list.error}
          onRetry={() => void list.refetch()}
          empty={empty}
          footer={footer}
        />
      ) : (
        <DataTable
          caption={caption}
          columns={OUTSIDE_COLUMNS}
          data={pages === undefined ? undefined : outsideRows}
          getRowId={(row) => row.id}
          error={list.error}
          onRetry={() => void list.refetch()}
          empty={empty}
          footer={footer}
        />
      )}
    </div>
  );
}
