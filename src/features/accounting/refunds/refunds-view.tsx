"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileText, Undo2 } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
} from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingCreditNoteItem,
  AccountingDocument,
  AccountingRefundItem,
  AccountingRefunds,
  Id,
  RefundMethod,
} from "@/lib/api/types";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { ShopPdfLink } from "../sales/shop-pdf";
import { AccountingPage } from "../shared/access";
import {
  cents,
  count,
  DASH,
  day,
  moment,
  readable,
  text,
} from "../shared/format";
import { Loaded, Tile, Tiles } from "../shared/parts";
import {
  Coverage,
  CUSTOM_RANGE_HINT,
  SpanFilter,
  useSpan,
} from "../shared/span";

// Refunds & Credit Notes (38, section 9). Read only: a refund is made on
// its order. Every total is the API's answer to the span; the figures come
// from the records of the shop (credit notes, refunds, orders, returns) and
// from the approved credit notes of suppliers, not from entries of the
// books, so none of them opens a list of entries.

const METHOD_LABEL: Record<RefundMethod, string> = {
  stripe: "Stripe",
  manual: "Manual",
};

/** A row of the lists: a credit note of the shop, or a refund. */
type RefundRow = AccountingCreditNoteItem | AccountingRefundItem;

export function RefundsView() {
  return (
    <AccountingPage>
      <Refunds />
    </AccountingPage>
  );
}

function Refunds() {
  const { adviser } = useAccountingAccess();
  const span = useSpan({ periods: true });
  const query = useQuery({
    queryKey: queryKeys.accounting.part("refunds", span.query),
    queryFn: ({ signal }) => api.accounting.refunds(span.query ?? {}, signal),
    enabled: span.query !== null,
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Refunds & Credit Notes"
        description={
          <>
            What went back to customers, and what suppliers credited. Read only:
            refunds are made in{" "}
            {adviser ? (
              "Orders"
            ) : (
              <Link href={routes.orders} className="text-link hover:underline">
                Orders
              </Link>
            )}
            , on the order itself.
          </>
        }
      />
      <PageBody>
        <SpanFilter span={span} />
        {span.query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <Loaded query={query} label="Loading refunds and credit notes">
            {(data) => (
              <Answer
                data={data}
                adviser={adviser}
                refreshing={query.isPlaceholderData}
              />
            )}
          </Loaded>
        )}
      </PageBody>
    </>
  );
}

// --- The cells of the lists ----------------------------------------------------

/** The order of a row: a link, but not for a tax adviser. */
function OrderRef({
  orderId,
  orderNumber,
  adviser,
}: {
  orderId: Id;
  orderNumber: string | null;
  adviser: boolean;
}) {
  if (adviser) return <>{text(orderNumber)}</>;
  return (
    <Link
      href={routes.order(orderId)}
      className="whitespace-nowrap text-link hover:underline"
    >
      {orderNumber ?? "Open the order"}
    </Link>
  );
}

/** A credit note opens the PDF the customer has; a refund has no paper. */
function NumberCell({ item }: { item: RefundRow }) {
  if (item.type === "credit_note") {
    return (
      <span className="flex flex-col items-start gap-0.5">
        <ShopPdfLink
          number={item.number}
          type="credit_note"
          className="font-medium whitespace-nowrap"
        />
        <span className="text-xs whitespace-nowrap text-ink-subtle">
          Credit note
          {item.invoiceNumber ? (
            <>
              {" "}
              for <ShopPdfLink number={item.invoiceNumber} type="invoice" />
            </>
          ) : null}
        </span>
      </span>
    );
  }
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span className="font-medium whitespace-nowrap text-ink">
        {item.number}
      </span>
      <span className="text-xs text-ink-subtle">Refund</span>
    </span>
  );
}

function AmountCell({ item }: { item: RefundRow }) {
  return (
    <span className="flex flex-col items-end">
      <span className="font-semibold text-ink">{cents(item.amount)}</span>
      {item.type === "credit_note" ? (
        <span className="text-xs whitespace-nowrap text-ink-subtle">
          net {cents(item.net)}, VAT {cents(item.vat)}
        </span>
      ) : null}
    </span>
  );
}

function rowColumns(adviser: boolean): Column<RefundRow>[] {
  return [
    {
      id: "number",
      header: "Number",
      cell: ({ row }) => <NumberCell item={row.original} />,
      meta: { skeleton: "w-32" },
    },
    {
      id: "date",
      header: "Date",
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular">
          {row.original.date ? moment(row.original.date) : "Not paid yet"}
        </span>
      ),
      meta: { skeleton: "w-28" },
    },
    {
      id: "order",
      header: "Order",
      cell: ({ row }) => (
        <OrderRef
          orderId={row.original.orderId}
          orderNumber={row.original.orderNumber}
          adviser={adviser}
        />
      ),
      meta: { skeleton: "w-20" },
    },
    {
      id: "reason",
      header: "Reason",
      cell: ({ row }) =>
        row.original.type === "refund" ? readable(row.original.reason) : DASH,
      meta: { from: "md", skeleton: "w-20" },
    },
    {
      id: "method",
      header: "Method",
      cell: ({ row }) =>
        row.original.type === "refund"
          ? METHOD_LABEL[row.original.method]
          : DASH,
      meta: { from: "md", skeleton: "w-14" },
    },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) =>
        row.original.type === "refund" ? (
          <StatusBadge kind="refund" value={row.original.status} />
        ) : (
          DASH
        ),
      meta: { skeleton: "w-20" },
    },
    {
      id: "amount",
      header: "Amount",
      cell: ({ row }) => <AmountCell item={row.original} />,
      meta: { align: "right", skeleton: "w-16" },
    },
  ];
}

/** An approved credit note of a supplier: a document of Invoices & Documents. */
const SUPPLIER_COLUMNS: Column<AccountingDocument>[] = [
  {
    id: "reference",
    header: "Document",
    cell: ({ row }) => (
      <Link
        href={routes.accountingDocument(row.original.id)}
        className="font-medium whitespace-nowrap text-link hover:underline"
      >
        {row.original.reference}
      </Link>
    ),
    meta: { skeleton: "w-32" },
  },
  {
    id: "party",
    header: "Supplier",
    cell: ({ row }) => (
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-ink">{text(row.original.party)}</span>
        {row.original.invoiceNumber ? (
          <span className="truncate text-xs text-ink-subtle">
            {row.original.invoiceNumber}
          </span>
        ) : null}
      </span>
    ),
    meta: { className: "max-w-56", skeleton: "w-36" },
  },
  {
    id: "date",
    header: "Invoice date",
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular">
        {day(row.original.invoiceDate)}
      </span>
    ),
    meta: { skeleton: "w-20" },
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
    id: "payment",
    header: "Payment",
    cell: ({ row }) => (
      <StatusBadge
        kind="accountingPayment"
        value={row.original.payment.status}
      />
    ),
    meta: { skeleton: "w-20" },
  },
];

const rowId = (row: RefundRow) => `${row.type}:${row.id}`;

// --- The answer ------------------------------------------------------------------

function Answer({
  data,
  adviser,
  refreshing,
}: {
  data: AccountingRefunds;
  adviser: boolean;
  /** The figures shown are still those of the span before. */
  refreshing: boolean;
}) {
  const columns = useMemo(() => rowColumns(adviser), [adviser]);
  const open: RefundRow[] = data.open;

  return (
    <>
      <Coverage view={data} />

      <Tiles>
        <Tile
          label="Credit notes to customers"
          value={cents(data.customerCreditNotes.gross)}
          detail={
            <>
              <span>
                {plural(data.customerCreditNotes.count, "credit note")}
              </span>
              <span>net {cents(data.customerCreditNotes.net)}</span>
              <span>VAT {cents(data.customerCreditNotes.vat)}</span>
            </>
          }
        />
        <Tile
          label="Refunds paid"
          value={cents(data.refundsPaid.amount)}
          detail={<span>{plural(data.refundsPaid.count, "refund")}</span>}
        />
        <Tile
          label="Refunds open"
          value={cents(data.refundsOpen.amount)}
          tone={data.refundsOpen.count > 0 ? "attention" : undefined}
          detail={
            <>
              <span>{plural(data.refundsOpen.count, "refund")}</span>
              <span>as of now</span>
            </>
          }
        />
        <Tile
          label="Credit notes of suppliers"
          value={cents(data.supplierCreditNotes.gross)}
          detail={
            <>
              <span>
                {plural(data.supplierCreditNotes.count, "credit note")}
              </span>
              <span>gross</span>
            </>
          }
        />
      </Tiles>

      <Tiles className="xl:grid-cols-3">
        <Tile
          compact
          label="Cancelled orders"
          value={count(data.cancelledOrders)}
        />
        <Tile
          compact
          label="Returns back on the shelf"
          value={count(data.returnsRestocked)}
        />
        <Tile
          compact
          label="Chargebacks"
          value={cents(data.chargebacks)}
          detail={<span>Not recorded by the shop</span>}
        />
      </Tiles>

      <Card>
        <CardHeader
          title="Refunds paid, by method and by reason"
          description="The refunds that were paid in these days."
        />
        <CardBody>
          <ScrollX label="Refunds paid, by method and by reason">
            <table className="w-full min-w-[24rem] text-13">
              <caption className="sr-only">
                Refunds paid, by method and by reason
              </caption>
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                  <th scope="col" className="py-2 pr-3">
                    Part
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Refunds
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={3}
                    className="pt-4 pb-1.5 text-left text-xs font-semibold text-ink-subtle"
                  >
                    By method
                  </th>
                </tr>
                {data.refundsPaid.byMethod.map((row) => (
                  <tr key={row.method}>
                    <th
                      scope="row"
                      className="py-2 pr-3 text-left font-normal text-ink"
                    >
                      {METHOD_LABEL[row.method]}
                    </th>
                    <td className="py-2 pr-3 text-right tabular">
                      {count(row.count)}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap tabular">
                      {cents(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tbody className="divide-y divide-line">
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={3}
                    className="pt-4 pb-1.5 text-left text-xs font-semibold text-ink-subtle"
                  >
                    By reason
                  </th>
                </tr>
                {data.refundsPaid.byReason.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-2 text-ink-subtle">
                      No refund was paid in these days.
                    </td>
                  </tr>
                ) : (
                  data.refundsPaid.byReason.map((row) => (
                    <tr key={row.reason}>
                      <th
                        scope="row"
                        className="py-2 pr-3 text-left font-normal text-ink"
                      >
                        {readable(row.reason)}
                      </th>
                      <td className="py-2 pr-3 text-right tabular">
                        {count(row.count)}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap tabular">
                        {cents(row.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ScrollX>
        </CardBody>
      </Card>

      <div className="flex flex-col gap-3">
        <SectionTitle description="The credit notes of the shop and the refunds that were paid in these days, newest first. A credit note opens the PDF the customer has. At most 500 credit notes are read for the totals.">
          Credit notes and refunds paid
        </SectionTitle>
        <DataTable
          caption="Credit notes and refunds paid"
          columns={columns}
          data={data.items}
          getRowId={rowId}
          refreshing={refreshing}
          empty={
            <EmptyState
              icon={<Undo2 />}
              title="Nothing went back in these days"
            >
              The credit notes of the shop and the refunds that are paid appear
              here by themselves.
            </EmptyState>
          }
        />
      </div>

      <div className="flex flex-col gap-3">
        <SectionTitle description="As of now, whatever the days chosen: promised and not paid, or failed.">
          Refunds open
        </SectionTitle>
        <DataTable
          caption="Refunds open, as of now"
          columns={columns}
          data={open}
          getRowId={rowId}
          refreshing={refreshing}
          empty={
            <EmptyState icon={<Undo2 />} title="No refund is open">
              Every refund that was promised is paid.
            </EmptyState>
          }
        />
      </div>

      <div className="flex flex-col gap-3">
        <SectionTitle description="The approved credit notes of suppliers with an invoice date in these days. Each opens under Invoices & Documents.">
          Credit notes of suppliers
        </SectionTitle>
        <DataTable
          caption="Credit notes of suppliers"
          columns={SUPPLIER_COLUMNS}
          data={data.supplierCreditNoteItems}
          getRowId={(row) => row.id}
          refreshing={refreshing}
          empty={
            <EmptyState
              icon={<FileText />}
              title="No credit note of a supplier in these days"
            >
              A credit note of a supplier appears here once it is approved.
            </EmptyState>
          }
        />
      </div>
    </>
  );
}
