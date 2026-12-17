"use client";

import { BookText, FileText } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Tooltip } from "@/components/ui/menu";
import { EmptyState } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import {
  BILLING_LIMITS,
  BILLING_REGISTER_SOURCES,
  BILLING_REGISTER_TYPES,
  type BillingNumberSeries,
  type BillingRegisterRow,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import {
  Amount,
  BillingPdfDialog,
  CustomerTypeTag,
  RecordState,
  useBillingPdf,
  type BillingPdf,
} from "../parts";
import {
  DayFilter,
  FigureTable,
  Tile,
  Tiles,
  YearSwitch,
  dayParam,
  yearParam,
  type FigureColumn,
} from "../blocks";
import { useBilling } from "../use-billing";
import { useNumbering, useRegister } from "./queries";

const VIEWS = ["register", "numbering"] as const;
type View = (typeof VIEWS)[number];

/** A document of billing leads to its page; an invoice of the shop is named only. */
function RowNumber({ row }: { row: BillingRegisterRow }) {
  const { t } = useBilling();
  if (row.source === "billing") {
    return (
      <Link
        href={routes.billingDocument(row.id)}
        aria-label={t.register.openDocument(row.number)}
        className="text-sm font-semibold whitespace-nowrap text-link tabular hover:underline"
      >
        {row.number}
      </Link>
    );
  }
  return (
    <span className="text-sm font-semibold whitespace-nowrap text-ink tabular">
      {row.number}
    </span>
  );
}

/** The PDF of a row: of the shop's invoices for `shop`, of billing for `billing`. */
function PdfButton({ row, pdf }: { row: BillingRegisterRow; pdf: BillingPdf }) {
  const { t } = useBilling();
  const r = t.register;
  const can = useCan();
  // The invoices of the webshop belong to the payments area (12).
  const closed = row.source === "shop" && !can("payments.read");
  const button = (
    <Button
      size="sm"
      variant="ghost"
      icon={<FileText />}
      disabled={closed || pdf.loading}
      aria-label={r.showPdfOf(row.number)}
      onClick={() =>
        pdf.open(row.number, () =>
          row.source === "shop"
            ? api.invoices.pdf(row.id)
            : api.billing.documentPdf(row.id),
        )
      }
    >
      {r.showPdf}
    </Button>
  );
  if (!closed) return button;
  return (
    <Tooltip content={r.shopPdfClosed}>
      <span
        role="group"
        tabIndex={0}
        aria-label={r.shopPdfClosed}
        className="inline-flex rounded-md"
      >
        {button}
      </span>
    </Tooltip>
  );
}

function RegisterTab() {
  const { t, f } = useBilling();
  const r = t.register;
  const pdf = useBillingPdf();
  const [state, setState, clear] = useUrlState({
    q: param.text(BILLING_LIMITS.numberSearchMaxLength),
    source: param.oneOf(BILLING_REGISTER_SOURCES),
    type: param.oneOf(BILLING_REGISTER_TYPES),
    from: dayParam(),
    to: dayParam(),
    page: param.page(),
  });
  const register = useRegister({
    q: state.q || undefined,
    source: state.source,
    type: state.type,
    from: state.from || undefined,
    to: state.to || undefined,
    page: state.page,
    limit: BILLING_LIMITS.pageLimit,
  });
  const filtered = Boolean(
    state.q || state.source || state.type || state.from || state.to,
  );
  const sums = register.data?.sums;

  const columns = useMemo<Column<BillingRegisterRow>[]>(
    () => [
      {
        id: "number",
        header: r.number,
        cell: ({ row }) => (
          <span className="flex min-w-0 flex-col">
            <RowNumber row={row.original} />
            <span className="text-13 text-ink-subtle">
              {r.registerType[row.original.type] ?? row.original.type}
              {", "}
              {t.common.source[row.original.source] ?? row.original.source}
            </span>
            {row.original.originalNumber ? (
              <span className="text-13 text-ink-subtle tabular">
                {r.correctsInvoice(row.original.originalNumber)}
              </span>
            ) : null}
          </span>
        ),
        meta: { skeleton: "w-36" },
      },
      {
        id: "issuedAt",
        header: r.issuedAt,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {f.dateTime(row.original.issuedAt)}
          </span>
        ),
        meta: { from: "md", skeleton: "w-28" },
      },
      {
        id: "buyer",
        header: r.buyer,
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{row.original.buyerName}</span>
            <CustomerTypeTag type={row.original.customerType} />
          </span>
        ),
        meta: { from: "sm", skeleton: "w-32", className: "max-w-56" },
      },
      {
        id: "order",
        header: r.order,
        cell: ({ row }) => row.original.orderNumber,
        meta: { from: "lg", skeleton: "w-24", className: "tabular" },
      },
      {
        id: "net",
        header: t.common.net,
        cell: ({ row }) => <Amount value={row.original.net} signed />,
        meta: { align: "right", from: "lg", skeleton: "w-16" },
      },
      {
        id: "vat",
        header: t.common.vat,
        cell: ({ row }) => <Amount value={row.original.vat} signed />,
        meta: { align: "right", from: "lg", skeleton: "w-16" },
      },
      {
        id: "gross",
        header: t.common.gross,
        cell: ({ row }) => <Amount value={row.original.gross} signed strong />,
        meta: { align: "right", skeleton: "w-16" },
      },
      {
        id: "pdf",
        header: () => <span className="sr-only">{t.common.pdf}</span>,
        cell: ({ row }) => <PdfButton row={row.original} pdf={pdf} />,
        meta: { align: "right", skeleton: "w-12" },
      },
    ],
    [r, t.common, f, pdf],
  );

  return (
    <div className="flex flex-col gap-3">
      <FilterBar active={filtered} onClear={clear}>
        <SearchField
          label={r.search}
          placeholder={r.searchPlaceholder}
          hint={r.searchHint}
          value={state.q}
          onChange={(q) => setState({ q })}
        />
        <FilterSelect
          label={r.source}
          value={state.source}
          options={BILLING_REGISTER_SOURCES.map((value) => ({
            value,
            label: t.common.source[value],
          }))}
          onChange={(source) => setState({ source })}
        />
        <FilterSelect
          label={r.type}
          value={state.type}
          options={BILLING_REGISTER_TYPES.map((value) => ({
            value,
            label: r.registerType[value],
          }))}
          onChange={(type) => setState({ type })}
        />
        <DayFilter
          label={r.issuedFrom}
          value={state.from}
          max={state.to || undefined}
          onChange={(from) => setState({ from })}
        />
        <DayFilter
          label={r.issuedTo}
          value={state.to}
          min={state.from || undefined}
          onChange={(to) => setState({ to })}
        />
      </FilterBar>

      {sums ? (
        <section className="flex flex-col gap-2" aria-label={r.sums}>
          <h2 className="text-13 font-semibold text-ink-muted">{r.sums}</h2>
          <Tiles className="lg:grid-cols-3">
            <Tile label={t.common.net} value={f.money(sums.net)} />
            <Tile label={t.common.vat} value={f.money(sums.vat)} />
            <Tile label={t.common.gross} value={f.money(sums.gross)} />
          </Tiles>
        </section>
      ) : null}

      <DataTable
        caption={r.caption}
        columns={columns}
        data={register.data?.items}
        getRowId={(row) => `${row.source}-${row.id}`}
        refreshing={register.isPlaceholderData}
        error={register.error}
        onRetry={() => void register.refetch()}
        card={(row) => (
          <div className="glass-inset flex flex-col gap-1.5 rounded-lg p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <RowNumber row={row} />
              <Amount value={row.gross} signed strong />
            </div>
            <span className="text-13 text-ink-subtle">
              {r.registerType[row.type] ?? row.type}
              {", "}
              {t.common.source[row.source] ?? row.source}
              {", "}
              <span className="tabular">{f.dateTime(row.issuedAt)}</span>
            </span>
            <span className="flex items-center gap-2 text-13 text-ink-muted">
              <span className="truncate">{row.buyerName}</span>
              <CustomerTypeTag type={row.customerType} />
            </span>
            {row.orderNumber ? (
              <span className="text-13 text-ink-subtle tabular">
                {r.order}: {row.orderNumber}
              </span>
            ) : null}
            {row.originalNumber ? (
              <span className="text-13 text-ink-subtle tabular">
                {r.correctsInvoice(row.originalNumber)}
              </span>
            ) : null}
            <span className="text-13 text-ink-muted">
              {t.common.net}: <Amount value={row.net} signed />
              {", "}
              {t.common.vat}: <Amount value={row.vat} signed />
            </span>
            <span>
              <PdfButton row={row} pdf={pdf} />
            </span>
          </div>
        )}
        empty={
          <EmptyState
            icon={<BookText />}
            title={filtered ? r.emptyFiltered : r.empty}
            action={
              filtered ? (
                <Button onClick={clear}>{t.common.clearFilters}</Button>
              ) : null
            }
          >
            {filtered ? r.emptyFilteredText : r.emptyText}
          </EmptyState>
        }
        footer={
          register.data ? (
            <Pagination
              page={register.data.page}
              limit={register.data.limit}
              total={register.data.total}
              totalPages={register.data.totalPages}
              noun={register.data.total === 1 ? r.noun.one : r.noun.many}
              onPage={(page) => setState({ page })}
            />
          ) : null
        }
      />
      <BillingPdfDialog pdf={pdf} />
    </div>
  );
}

function NumberingTab() {
  const { t, f } = useBilling();
  const r = t.register;
  const [state, setState] = useUrlState({ year: yearParam() });
  const numbering = useNumbering(state.year);
  // The year the API answered; while it has not, the one that was asked for.
  const year = numbering.data?.year ?? state.year;

  const numbers = (values: number[]) =>
    values.length === 0 ? (
      <span className="text-ink-subtle">{r.noneMissing}</span>
    ) : (
      <span className="tabular">{values.join(", ")}</span>
    );

  const columns: FigureColumn<BillingNumberSeries>[] = [
    {
      key: "series",
      header: r.series,
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-semibold text-ink">
            {r.seriesName[row.series] ?? row.series}
          </span>
          <span className="text-13 text-ink-subtle tabular">{row.prefix}</span>
        </span>
      ),
    },
    {
      key: "count",
      header: r.count,
      align: "right",
      cell: (row) => f.number(row.count),
    },
    {
      key: "shop",
      header: r.fromShop,
      align: "right",
      cell: (row) => f.number(row.shop),
    },
    {
      key: "billing",
      header: r.fromBilling,
      align: "right",
      cell: (row) => f.number(row.billing),
    },
    {
      key: "first",
      header: r.first,
      align: "right",
      // 0 while the series is empty.
      cell: (row) => (row.count === 0 ? null : row.first),
    },
    {
      key: "last",
      header: r.last,
      align: "right",
      cell: (row) => (row.count === 0 ? null : row.last),
    },
    {
      key: "result",
      header: r.result,
      cell: (row) =>
        row.count === 0 ? (
          <span className="text-13 text-ink-subtle">{r.emptySeries}</span>
        ) : (
          <Badge tone={row.gapless ? "success" : "danger"}>
            {row.gapless ? r.gapless : r.notGapless}
          </Badge>
        ),
    },
    {
      key: "missing",
      header: r.missing,
      cell: (row) => numbers(row.missing),
      className: "max-w-64",
    },
    {
      key: "duplicates",
      header: r.duplicates,
      cell: (row) => numbers(row.duplicates),
      className: "max-w-64",
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-13 text-ink-muted">{r.numberingIntro}</p>
        <YearSwitch
          year={year}
          label={t.common.year}
          previousLabel={r.previousYear}
          nextLabel={r.nextYear}
          onChange={(next) => setState({ year: next })}
        />
      </div>
      <RecordState query={numbering} />
      {numbering.data ? (
        <>
          <FigureTable
            caption={r.numberingCaption(String(numbering.data.year))}
            columns={columns}
            rows={numbering.data.series}
            rowKey={(row) => row.series}
          />
          <p className="text-xs text-ink-subtle">{r.missingHint}</p>
        </>
      ) : null}
    </div>
  );
}

/**
 * The invoice register (40; billing.md, section 9): every invoice of both
 * sides with the sums the API answers, and the proof that the numbers of a
 * year have no gap.
 */
export function BillingRegisterView() {
  const { t } = useBilling();
  const r = t.register;
  const [state, setState] = useUrlState({
    view: param.oneOfOr<View>(VIEWS, "register"),
  });
  return (
    <>
      <PageHeader title={r.title} description={r.description} />
      <PageBody className="gap-3">
        <Tabs
          value={state.view}
          onValueChange={(view) => setState({ view: view as View })}
        >
          <TabsList aria-label={r.tabs} className="mb-3">
            {VIEWS.map((view) => (
              <TabsTrigger key={view} value={view}>
                {r.tab[view]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="register">
            <RegisterTab />
          </TabsContent>
          <TabsContent value="numbering">
            <NumberingTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}
