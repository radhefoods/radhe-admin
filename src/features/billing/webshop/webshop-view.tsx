"use client";

import { FileX2, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { ActionButton } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Alert, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import {
  BILLING_LIMITS,
  type BillingInvoiceCheck,
  type BillingShopOrderRow,
  type BillingShopOrderState,
  type BillingShopSummary,
} from "@/lib/api/types";
import type { Tone } from "@/lib/status";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { billingMissingText } from "../error-text";
import { Amount, ReadOnlyNote, RecordState } from "../parts";
import {
  DayFilter,
  FigureTable,
  Tile,
  Tiles,
  dayParam,
  type FigureColumn,
} from "../blocks";
import { useBilling } from "../use-billing";
import {
  useInvoiceCheck,
  useIssueShopCancellationInvoice,
  useShopOrders,
} from "./queries";

const VIEWS = ["orders", "check"] as const;
type View = (typeof VIEWS)[number];

const ISSUE_TONE: Record<BillingShopOrderRow["issues"][number], Tone> = {
  invoice_missing: "danger",
  cancellation_invoice_missing: "attention",
  refund_due: "attention",
};

function Issues({ row }: { row: BillingShopOrderRow }) {
  const { t } = useBilling();
  const w = t.webshop;
  if (row.issues.length === 0) {
    return <span className="text-13 text-ink-subtle">{w.noPoints}</span>;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {row.issues.map((issue) => (
        <Badge key={issue} tone={ISSUE_TONE[issue] ?? "attention"}>
          {w.issue[issue] ?? issue}
        </Badge>
      ))}
    </span>
  );
}

function OrderLink({ row }: { row: BillingShopOrderRow }) {
  const { t } = useBilling();
  return (
    <Link
      href={routes.order(row.orderId)}
      aria-label={t.webshop.openOrder(row.orderNumber)}
      className="text-sm font-semibold text-link tabular hover:underline"
    >
      {row.orderNumber}
    </Link>
  );
}

/** The state of the order and of its payment, in the words of the area. */
function OrderState({ row }: { row: BillingShopOrderRow }) {
  const { t } = useBilling();
  const w = t.webshop;
  return (
    <span className="text-13 text-ink-subtle">
      {w.orderStatus[row.orderStatus] ?? row.orderStatus}
      {", "}
      {w.paymentStatus[row.paymentStatus] ?? row.paymentStatus}
    </span>
  );
}

/**
 * Whether the fee of the payment provider is a reverse charge (rule 11):
 * only then the list has the VAT on the fee, and its sum.
 */
const hasFeesVat = (summary: BillingShopSummary | undefined) =>
  summary?.feesVat?.treatment === "reverse_charge";

function Summary({ summary }: { summary: BillingShopSummary }) {
  const { t, f } = useBilling();
  const w = t.webshop;
  const feesVat = hasFeesVat(summary) ? summary.feesVat : undefined;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-13 font-semibold text-ink-muted">
        {summary.from !== null && summary.to !== null
          ? w.summaryRange(f.day(summary.from), f.day(summary.to))
          : w.summaryAll}
      </h2>
      <Tiles
        className={feesVat ? "lg:grid-cols-3 xl:grid-cols-6" : "lg:grid-cols-5"}
      >
        <Tile
          label={w.payments}
          value={f.money(summary.payments.amount)}
          detail={w.count(summary.payments.count)}
        />
        <Tile
          label={w.refunds}
          value={f.money(summary.refunds.amount)}
          detail={w.count(summary.refunds.count)}
        />
        <Tile
          label={w.fees}
          value={f.money(summary.fees.amount)}
          detail={w.count(summary.fees.count)}
        />
        {feesVat ? (
          <Tile
            label={w.feesVat}
            value={f.money(feesVat.vatOwed)}
            detail={w.feesVatHint(f.money(feesVat.inputVat))}
          />
        ) : null}
        <Tile
          label={w.payout}
          value={f.money(summary.payout)}
          detail={w.payoutHint}
        />
        <Tile
          label={w.attention}
          value={f.number(summary.attention)}
          detail={w.attentionHint}
          tone={summary.attention > 0 ? "attention" : undefined}
        />
      </Tiles>
    </section>
  );
}

function OrdersTab() {
  const { t, f } = useBilling();
  const w = t.webshop;
  const [state, setState, clear] = useUrlState({
    from: dayParam(),
    to: dayParam(),
    state: param.oneOf<BillingShopOrderState>(["attention"]),
    orderNumber: param.text(BILLING_LIMITS.numberSearchMaxLength),
    page: param.page(),
  });
  const orders = useShopOrders({
    from: state.from || undefined,
    to: state.to || undefined,
    state: state.state,
    orderNumber: state.orderNumber || undefined,
    page: state.page,
    limit: BILLING_LIMITS.pageLimit,
  });
  const issue = useIssueShopCancellationInvoice();
  const [issuing, setIssuing] = useState<BillingShopOrderRow | null>(null);
  const filtered = Boolean(
    state.from || state.to || state.state || state.orderNumber,
  );
  // Hidden while the fee is treated without VAT.
  const feeVat = hasFeesVat(orders.data?.summary);

  const columns = useMemo<Column<BillingShopOrderRow>[]>(() => {
    const canIssue = (row: BillingShopOrderRow) =>
      row.issues.includes("cancellation_invoice_missing");
    return [
      {
        id: "order",
        header: w.order,
        cell: ({ row }) => (
          <span className="flex min-w-0 flex-col">
            <OrderLink row={row.original} />
            <span className="truncate text-13 text-ink-muted">
              {row.original.customerName}
              {", "}
              {row.original.country}
            </span>
            <OrderState row={row.original} />
          </span>
        ),
        meta: { skeleton: "w-36", className: "max-w-64" },
      },
      {
        id: "paidAt",
        header: w.paidAt,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {f.dateTime(row.original.paidAt)}
          </span>
        ),
        meta: { from: "lg", skeleton: "w-28" },
      },
      {
        id: "invoice",
        header: w.invoice,
        cell: ({ row }) =>
          row.original.invoiceNumber ?? (
            <span className="text-ink-subtle">{w.noInvoice}</span>
          ),
        meta: { from: "md", skeleton: "w-28", className: "tabular" },
      },
      {
        id: "paid",
        header: w.paid,
        cell: ({ row }) => <Amount value={row.original.paid} />,
        meta: { align: "right", skeleton: "w-16" },
      },
      {
        id: "credited",
        header: w.credited,
        cell: ({ row }) => <Amount value={row.original.credited} />,
        meta: { align: "right", from: "xl", skeleton: "w-16" },
      },
      {
        id: "refunded",
        header: w.refunded,
        cell: ({ row }) => <Amount value={row.original.refunded} />,
        meta: { align: "right", from: "lg", skeleton: "w-16" },
      },
      {
        id: "refundDue",
        header: w.refundDue,
        cell: ({ row }) => <Amount value={row.original.refundDue} />,
        meta: { align: "right", from: "xl", skeleton: "w-16" },
      },
      {
        id: "fee",
        header: w.fee,
        // `null`: the provider has not reported the fee yet. Not a zero.
        cell: ({ row }) =>
          row.original.fee === null ? (
            <span className="text-13 text-ink-subtle">{w.feeUnknown}</span>
          ) : (
            <Amount value={row.original.fee} />
          ),
        meta: { align: "right", from: "xl", skeleton: "w-16" },
      },
      ...(feeVat
        ? [
            {
              id: "feeVat",
              header: w.feeVat,
              // `null`: no fee is known yet, so no VAT on it either.
              cell: ({ row }) =>
                row.original.feeVat === null ||
                row.original.feeVat === undefined ? (
                  <span className="text-13 text-ink-subtle">
                    {w.feeUnknown}
                  </span>
                ) : (
                  <Amount value={row.original.feeVat} />
                ),
              meta: { align: "right", from: "xl", skeleton: "w-16" },
            } satisfies Column<BillingShopOrderRow>,
          ]
        : []),
      {
        id: "payout",
        header: w.rowPayout,
        cell: ({ row }) => <Amount value={row.original.payout} strong />,
        meta: { align: "right", from: "md", skeleton: "w-16" },
      },
      {
        id: "issues",
        header: w.points,
        cell: ({ row }) => (
          <span className="flex flex-col items-start gap-1.5">
            <Issues row={row.original} />
            {canIssue(row.original) ? (
              <ActionButton
                permission="billing.manage"
                size="sm"
                icon={<FileX2 />}
                aria-label={w.issueCancellationFor(row.original.orderNumber)}
                onClick={() => setIssuing(row.original)}
              >
                {w.issueCancellation}
              </ActionButton>
            ) : null}
          </span>
        ),
        meta: { skeleton: "w-32" },
      },
    ];
  }, [w, f, feeVat]);

  return (
    <div className="flex flex-col gap-3">
      {orders.data ? <Summary summary={orders.data.summary} /> : null}
      {feeVat ? (
        <p className="text-13 text-ink-subtle">{t.common.feesVat.note}</p>
      ) : null}
      <FilterBar active={filtered} onClear={clear}>
        <SearchField
          label={w.orderNumberSearch}
          placeholder={w.orderNumber}
          hint={w.orderNumberHint}
          value={state.orderNumber}
          onChange={(orderNumber) => setState({ orderNumber })}
        />
        <DayFilter
          label={w.paidFrom}
          value={state.from}
          max={state.to || undefined}
          onChange={(from) => setState({ from })}
        />
        <DayFilter
          label={w.paidTo}
          value={state.to}
          min={state.from || undefined}
          onChange={(to) => setState({ to })}
        />
        <FilterSelect
          label={w.show}
          value={state.state}
          options={[{ value: "attention", label: w.attentionOnly }]}
          onChange={(next) => setState({ state: next })}
        />
      </FilterBar>

      <DataTable
        caption={w.caption}
        columns={columns}
        data={orders.data?.items}
        getRowId={(row) => row.orderId}
        refreshing={orders.isPlaceholderData}
        error={orders.error}
        onRetry={() => void orders.refetch()}
        card={(row) => (
          <div className="glass-inset flex flex-col gap-2 rounded-lg p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <OrderLink row={row} />
              <Amount value={row.paid} strong />
            </div>
            <span className="text-13 text-ink-muted">
              {row.customerName}
              {", "}
              {row.country}
            </span>
            <OrderState row={row} />
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-13">
              <dt className="text-ink-subtle">{w.paidAt}</dt>
              <dd className="text-right tabular">{f.dateTime(row.paidAt)}</dd>
              <dt className="text-ink-subtle">{w.invoice}</dt>
              <dd className="text-right tabular">
                {row.invoiceNumber ?? w.noInvoice}
              </dd>
              <dt className="text-ink-subtle">{w.credited}</dt>
              <dd className="text-right">
                <Amount value={row.credited} />
              </dd>
              <dt className="text-ink-subtle">{w.refunded}</dt>
              <dd className="text-right">
                <Amount value={row.refunded} />
              </dd>
              <dt className="text-ink-subtle">{w.refundDue}</dt>
              <dd className="text-right">
                <Amount value={row.refundDue} />
              </dd>
              <dt className="text-ink-subtle">{w.fee}</dt>
              <dd className="text-right">
                {row.fee === null ? w.feeUnknown : <Amount value={row.fee} />}
              </dd>
              {feeVat ? (
                <>
                  <dt className="text-ink-subtle">{w.feeVat}</dt>
                  <dd className="text-right">
                    {row.feeVat === null || row.feeVat === undefined ? (
                      w.feeUnknown
                    ) : (
                      <Amount value={row.feeVat} />
                    )}
                  </dd>
                </>
              ) : null}
              <dt className="text-ink-subtle">{w.rowPayout}</dt>
              <dd className="text-right">
                <Amount value={row.payout} strong />
              </dd>
            </dl>
            <Issues row={row} />
            {row.issues.includes("cancellation_invoice_missing") ? (
              <ActionButton
                permission="billing.manage"
                size="sm"
                icon={<FileX2 />}
                aria-label={w.issueCancellationFor(row.orderNumber)}
                onClick={() => setIssuing(row)}
              >
                {w.issueCancellation}
              </ActionButton>
            ) : null}
          </div>
        )}
        empty={
          <EmptyState
            icon={<ShoppingBag />}
            title={filtered ? w.emptyFiltered : w.empty}
            action={
              filtered ? (
                <Button onClick={clear}>{t.common.clearFilters}</Button>
              ) : null
            }
          >
            {filtered ? w.emptyFilteredText : w.emptyText}
          </EmptyState>
        }
        footer={
          orders.data ? (
            <Pagination
              page={orders.data.page}
              limit={orders.data.limit}
              total={orders.data.total}
              totalPages={orders.data.totalPages}
              noun={orders.data.total === 1 ? w.noun.one : w.noun.many}
              onPage={(page) => setState({ page })}
            />
          ) : null
        }
      />

      <ConfirmDialog
        open={issuing !== null}
        onOpenChange={(open) => {
          if (!open) setIssuing(null);
        }}
        title={w.cancellationTitle(issuing?.orderNumber ?? "")}
        description={w.cancellationText}
        facts={
          issuing
            ? [
                {
                  label: w.invoice,
                  value: issuing.invoiceNumber ?? w.noInvoice,
                },
                { label: w.paid, value: f.money(issuing.paid) },
                { label: w.credited, value: f.money(issuing.credited) },
              ]
            : undefined
        }
        confirmLabel={w.issueCancellation}
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          if (!issuing) return;
          try {
            const issued = await issue.mutateAsync(issuing.orderId);
            notify.success(
              w.cancellationIssued(issued.number),
              issued.invoiceNumber
                ? w.cancellationIssuedText(
                    f.money(issued.total),
                    issued.invoiceNumber,
                  )
                : w.cancellationIssuedPlain(f.money(issued.total)),
            );
          } catch (error) {
            // The order changed meanwhile: the list says how it stands now.
            void orders.refetch();
            throw error;
          }
        }}
      />
    </div>
  );
}

function CheckFigures({ check }: { check: BillingInvoiceCheck }) {
  const { t, f, language } = useBilling();
  const w = t.webshop;
  const missingColumns: FigureColumn<BillingInvoiceCheck["missing"][number]>[] =
    [
      {
        key: "detail",
        header: w.detail,
        cell: (row) => billingMissingText(row.detail, language),
      },
      {
        key: "count",
        header: w.documents,
        align: "right",
        cell: (row) => f.number(row.count),
      },
    ];
  const documentColumns: FigureColumn<
    BillingInvoiceCheck["documents"][number]
  >[] = [
    {
      key: "number",
      header: w.number,
      cell: (row) => (
        <span className="font-semibold whitespace-nowrap text-ink tabular">
          {row.number}
        </span>
      ),
    },
    {
      key: "type",
      header: w.type,
      cell: (row) => w.invoiceType[row.type] ?? row.type,
    },
    {
      key: "order",
      header: w.order,
      cell: (row) => <span className="tabular">{row.orderNumber}</span>,
    },
    {
      key: "issuedAt",
      header: w.issuedAt,
      cell: (row) => (
        <span className="whitespace-nowrap tabular">
          {f.dateTime(row.issuedAt)}
        </span>
      ),
    },
    {
      key: "missing",
      header: w.missing,
      cell: (row) => (
        <ul className="flex flex-col gap-0.5">
          {row.missing.map((detail) => (
            <li key={detail}>{billingMissingText(detail, language)}</li>
          ))}
        </ul>
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-13 text-ink-muted tabular">
        {w.checkRange(f.day(check.from), f.day(check.to))}
      </p>
      <Tiles className="lg:grid-cols-3">
        <Tile label={w.checked} value={f.number(check.checked)} />
        <Tile label={w.complete} value={f.number(check.complete)} />
        <Tile
          label={w.incomplete}
          value={f.number(check.incomplete)}
          tone={check.incomplete > 0 ? "danger" : undefined}
        />
      </Tiles>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-ink">{w.missingTitle}</h2>
        <FigureTable
          caption={w.missingCaption}
          columns={missingColumns}
          rows={check.missing}
          rowKey={(row) => row.detail}
          empty={w.noneMissing}
        />
      </section>

      {check.documents.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-ink">
            {w.incompleteTitle}
          </h2>
          <p className="text-13 text-ink-muted">{w.incompleteHint}</p>
          <FigureTable
            caption={w.incompleteCaption}
            columns={documentColumns}
            rows={check.documents}
            rowKey={(row) => row.id}
          />
        </section>
      ) : null}

      {check.remarks.length > 0 ? (
        <Alert tone="info" title={w.remarksTitle}>
          <p>{w.remarksHint}</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {check.remarks.map((remark) => (
              <li key={remark.code}>
                {w.remark[remark.code] ?? remark.code}
                {": "}
                <span className="font-semibold text-ink tabular">
                  {f.number(remark.count)}
                </span>
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
    </div>
  );
}

function CheckTab() {
  const { t } = useBilling();
  const w = t.webshop;
  const [state, setState] = useUrlState({
    checkFrom: dayParam(),
    checkTo: dayParam(),
  });
  // Left out, the API checks from the first day of this year until today.
  const check = useInvoiceCheck({
    from: state.checkFrom || undefined,
    to: state.checkTo || undefined,
  });
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-13 text-ink-muted">{w.checkIntro}</p>
      <FilterBar>
        <DayFilter
          label={w.checkFrom}
          value={state.checkFrom}
          max={state.checkTo || undefined}
          onChange={(checkFrom) => setState({ checkFrom })}
        />
        <DayFilter
          label={w.checkTo}
          value={state.checkTo}
          min={state.checkFrom || undefined}
          onChange={(checkTo) => setState({ checkTo })}
        />
      </FilterBar>
      <RecordState query={check} />
      {check.data ? <CheckFigures check={check.data} /> : null}
    </div>
  );
}

/**
 * The webshop in the books (40; billing.md, section 7): the paid orders
 * with their documents and open points, and the check of the shop's
 * invoices against § 14 UStG. Every amount and every point is the API's.
 */
export function BillingWebshopView() {
  const { t } = useBilling();
  const w = t.webshop;
  const [state, setState] = useUrlState({
    view: param.oneOfOr<View>(VIEWS, "orders"),
  });
  return (
    <>
      <PageHeader title={w.title} description={w.description} />
      <PageBody className="gap-3">
        <ReadOnlyNote />
        <Tabs
          value={state.view}
          onValueChange={(view) => setState({ view: view as View })}
        >
          <TabsList aria-label={w.tabs} className="mb-3">
            {VIEWS.map((view) => (
              <TabsTrigger key={view} value={view}>
                {w.tab[view]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="orders">
            <OrdersTab />
          </TabsContent>
          <TabsContent value="check">
            <CheckTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}
