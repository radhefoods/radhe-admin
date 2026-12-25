"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { FileText, ReceiptText, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  chipClass,
  chipRemoveClass,
  FilterBar,
  FilterSelect,
  SearchField,
} from "@/components/data/filter-bar";
import { LoadMore } from "@/components/data/pagination";
import { PdfDialog, usePdfFile } from "@/components/domain/pdf-viewer";
import { RequirePermission } from "@/components/domain/permission";
import { StatusBadge } from "@/components/domain/status-badge";
import { DateTime, Money, TwoLine } from "@/components/domain/values";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  EmptyState,
  Fact,
  Skeleton,
} from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  Id,
  InvoiceDetail,
  InvoiceSummary,
  InvoiceType,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatDate } from "@/lib/format/dates";
import { formatVatRate } from "@/lib/format/money";
import { LOCALE_LABEL } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import { creditReasonLabel } from "./credit-reason";

const TYPES = [
  "invoice",
  "credit_note",
] as const satisfies readonly InvoiceType[];
const ORDER_NUMBER = /^(?:rf[\s-]?|#)?(\d{3,9})$/i;

/** A credit note lowers what is owed: its amount is shown with a minus. */
const signed = (document: Pick<InvoiceSummary, "type" | "total">) =>
  document.type === "credit_note" ? -document.total : document.total;

/** The PDF of a document, through the shared viewer. */
export function useInvoicePdf(
  document: { id: Id; number: string } | undefined,
) {
  return usePdfFile(document, (id) => api.invoices.pdf(id));
}

const columns: Column<InvoiceSummary>[] = [
  {
    id: "number",
    header: "Document",
    cell: ({ row }) => (
      <TwoLine
        primary={
          <Link
            href={routes.invoice(row.original.id)}
            className="font-semibold text-link hover:underline"
          >
            {row.original.number}
          </Link>
        }
        secondary={formatDate(row.original.issuedAt)}
      />
    ),
    meta: { skeleton: "w-32" },
  },
  {
    id: "type",
    header: "Type",
    cell: ({ row }) =>
      row.original.type === "invoice" ? (
        <StatusBadge kind="invoiceType" value="invoice" />
      ) : (
        <TwoLine
          primary={<StatusBadge kind="invoiceType" value="credit_note" />}
          secondary={`${creditReasonLabel(row.original.creditReason)} of ${row.original.invoiceNumber ?? "an invoice"}`}
        />
      ),
  },
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => row.original.orderNumber,
    meta: { from: "sm", skeleton: "w-16" },
  },
  {
    id: "paid",
    header: "Paid",
    cell: ({ row }) =>
      row.original.type === "credit_note" ? (
        <span className="text-ink-subtle">—</span>
      ) : row.original.paidAt ? (
        <Badge tone="success">Paid {formatDate(row.original.paidAt)}</Badge>
      ) : (
        <span className="text-ink-subtle">—</span>
      ),
    meta: { from: "md", skeleton: "w-28" },
  },
  {
    id: "total",
    header: "Amount",
    cell: ({ row }) => (
      <Money cents={signed(row.original)} className="font-medium" />
    ),
    meta: { align: "right", skeleton: "w-14" },
  },
];

/**
 * What the search field means for the API (13): an order number finds the
 * documents of that order; a document number (`INV-2026-000123`,
 * `CN-2026-000007`) finds that document; the beginning of one, from its
 * prefix on, finds every document it begins.
 */
export function readInvoiceSearch(text: string): {
  orderNumber?: string;
  number?: string;
  q?: string;
  understood: boolean;
} {
  const value = text.trim();
  if (value === "") return { understood: true };
  const order = ORDER_NUMBER.exec(value);
  if (order) return { orderNumber: `RF-${order[1]}`, understood: true };
  const document = /^(inv|cn)[\s-]?(\d{4})[\s-]?(\d{6})$/i.exec(value);
  if (document) {
    return {
      number: `${document[1]!.toUpperCase()}-${document[2]}-${document[3]}`,
      understood: true,
    };
  }
  if (/^(inv|cn)(-|$)/i.test(value)) {
    return { q: value.toUpperCase(), understood: true };
  }
  return { understood: false };
}

export function InvoicesView() {
  const [state, setState, clear] = useUrlState({
    type: param.oneOf(TYPES),
    q: param.text(24),
    orderNumber: param.text(20),
    customerId: param.id(),
  });
  const text = state.q || state.orderNumber;
  const search = readInvoiceSearch(text);
  const understood = search.understood;
  const query = {
    type: state.type,
    orderNumber: search.orderNumber,
    number: search.number,
    q: search.q,
    customerId: state.customerId,
  };
  const invoices = useInfiniteQuery({
    queryKey: [...queryKeys.invoices.list(query), "pages"] as const,
    queryFn: ({ pageParam, signal }) =>
      api.invoices.list({ ...query, limit: 25, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: understood,
  });
  const rows = invoices.data?.pages.flatMap((page) => page.items);
  const filtered = Boolean(state.type || text || state.customerId);

  return (
    <RequirePermission permission="payments.read">
      <PageHeader
        title="Invoices"
        description="An invoice is issued the moment an order is paid; a credit note when the bill goes down afterwards. Both are numbered without gaps and never change."
      />
      <PageBody>
        <div className="flex flex-col gap-3">
          <FilterBar active={filtered} onClear={clear}>
            <SearchField
              label="Find documents"
              placeholder="RF-1084, INV-2026-000123 or CN-2026-…"
              value={text}
              onChange={(q) => setState({ q, orderNumber: "" })}
            />
            <FilterSelect
              label="Type"
              value={state.type}
              options={[
                { value: "invoice", label: "Invoices" },
                { value: "credit_note", label: "Credit notes" },
              ]}
              onChange={(type) => setState({ type })}
            />
            {state.customerId ? (
              <span className={chipClass(true, "gap-1 pl-3")}>
                One customer
                <button
                  type="button"
                  onClick={() => setState({ customerId: undefined })}
                  aria-label="Remove the filter: one customer"
                  className={chipRemoveClass}
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </span>
            ) : null}
          </FilterBar>
          <DataTable
            caption="Invoices and credit notes, newest first"
            columns={columns}
            data={understood ? rows : []}
            getRowId={(invoice) => invoice.id}
            refreshing={
              invoices.isFetching &&
              !invoices.isFetchingNextPage &&
              Boolean(rows)
            }
            error={invoices.error}
            onRetry={() => void invoices.refetch()}
            rowHref={(invoice) => routes.invoice(invoice.id)}
            empty={
              <EmptyState
                icon={<ReceiptText />}
                title={
                  !understood
                    ? "This is not a number the search knows"
                    : filtered
                      ? "No document matches"
                      : "No invoices yet"
                }
              >
                {!understood
                  ? "Documents are found by the number of their order, like RF-1084, or by their own number, like INV-2026-000123 or CN-2026-000045."
                  : filtered
                    ? "Change the filters or clear them."
                    : "The first invoice is issued when the first order is paid."}
              </EmptyState>
            }
            footer={
              <LoadMore
                shown={rows?.length ?? 0}
                noun="document"
                hasMore={invoices.hasNextPage}
                loading={invoices.isFetchingNextPage}
                onLoadMore={() => void invoices.fetchNextPage()}
                error={invoices.isFetchNextPageError ? invoices.error : null}
              />
            }
          />
        </div>
      </PageBody>
    </RequirePermission>
  );
}

function Party({
  title,
  lines,
}: {
  title: string;
  lines: (string | null | undefined)[];
}) {
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      <h3 className="mb-1 text-xs font-semibold text-ink-muted">{title}</h3>
      {lines
        .filter((line): line is string => Boolean(line))
        .map((line, index) => (
          <span
            key={`${line}-${index}`}
            className={
              index === 0 ? "font-semibold text-ink" : "text-ink-muted"
            }
          >
            {line}
          </span>
        ))}
    </div>
  );
}

function Paper({ invoice }: { invoice: InvoiceDetail }) {
  const credit = invoice.type === "credit_note";
  const shipping = invoice.deliveryAddress ?? invoice.customer;
  return (
    <Card className="overflow-hidden">
      <CardBody className="flex flex-col gap-7 sm:p-8">
        <div className="grid gap-6 sm:grid-cols-3">
          <Party
            title="Seller"
            lines={[
              invoice.seller.name,
              ...invoice.seller.addressLines,
              invoice.seller.email,
              invoice.seller.phone,
              invoice.seller.vatId ? `VAT id ${invoice.seller.vatId}` : null,
              invoice.seller.taxNumber
                ? `Tax number ${invoice.seller.taxNumber}`
                : null,
              invoice.seller.registration,
            ]}
          />
          {/* Who the document is made out to (45). */}
          <Party
            title="Billing address"
            lines={[
              invoice.customer.name,
              invoice.customer.company,
              ...invoice.customer.addressLines,
              invoice.customer.email,
            ]}
          />
          {/* Where the goods went: `null` says "to the address of the
              customer", so that address is shown again. */}
          <Party
            title="Shipping address"
            lines={[shipping.name, shipping.company, ...shipping.addressLines]}
          />
        </div>
        <ScrollX label={`Lines of ${invoice.number}`}>
          <table className="w-full text-sm">
            <caption className="sr-only">Lines of {invoice.number}</caption>
            <thead>
              <tr className="border-b border-line-strong text-xs text-ink-muted">
                <th scope="col" className="py-2 pr-3 text-left font-semibold">
                  Description
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Quantity
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Unit price
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  VAT
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line, index) => (
                <tr key={index} className="border-b border-line">
                  <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                    {line.description}
                    {line.sku ? (
                      <span className="block text-13 text-ink-subtle">
                        {line.sku}
                      </span>
                    ) : null}
                  </th>
                  <td className="px-3 py-2.5 text-right tabular">
                    {line.quantity}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Money cents={line.unitPrice} />
                  </td>
                  <td className="px-3 py-2.5 text-right tabular">
                    {formatVatRate(line.vatRate)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <Money cents={line.lineTotal} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
        <dl className="flex flex-col gap-1 self-end text-sm sm:w-72">
          <div className="flex justify-between gap-6 text-ink-muted">
            <dt>Net</dt>
            <dd>
              <Money cents={invoice.totals.netTotal} />
            </dd>
          </div>
          {invoice.totals.vat.map((entry) => (
            <div
              key={entry.vatRate}
              className="flex justify-between gap-6 text-ink-muted"
            >
              <dt>VAT {formatVatRate(entry.vatRate)}</dt>
              <dd>
                <Money cents={entry.vat} />
              </dd>
            </div>
          ))}
          <div className="flex justify-between gap-6 border-t border-line-strong pt-2 text-base font-semibold text-ink">
            <dt>{credit ? "Credited" : "Total"}</dt>
            <dd>
              <Money cents={invoice.totals.total} />
            </dd>
          </div>
        </dl>
        {invoice.footer ? (
          <p className="text-13 text-ink-muted">{invoice.footer}</p>
        ) : null}
      </CardBody>
    </Card>
  );
}

export function InvoiceView() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const query = useQuery({
    queryKey: queryKeys.invoices.detail(id),
    queryFn: async ({ signal }) => (await api.invoices.get(id, signal)).invoice,
  });
  const invoice = query.data;
  const pdf = useInvoicePdf(invoice);
  const back = { href: routes.invoices, label: "Invoices" };

  if (pageFailed(query)) {
    return (
      <RequirePermission permission="payments.read">
        <PageHeader title="Document" back={back} />
        <div className={gutter}>
          {hasErrorCode(
            query.error,
            "INVOICE_NOT_FOUND",
            "VALIDATION_FAILED",
          ) ? (
            <EmptyState
              icon={<ReceiptText />}
              title="This document does not exist"
            />
          ) : (
            <Alert
              tone="danger"
              title="The document could not be loaded"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {errorMessage(query.error)}
            </Alert>
          )}
        </div>
      </RequirePermission>
    );
  }
  if (!invoice) {
    return (
      <RequirePermission permission="payments.read">
        <PageHeader title={<Skeleton className="h-9 w-52" />} back={back} />
        <PageBody>
          <Skeleton className="h-96 rounded-lg" />
        </PageBody>
      </RequirePermission>
    );
  }
  const credit = invoice.type === "credit_note";

  return (
    <RequirePermission permission="payments.read">
      <PageHeader
        back={back}
        title={invoice.number}
        badges={
          <>
            <StatusBadge kind="invoiceType" value={invoice.type} />
            {invoice.paidAt ? <Badge tone="success">Paid</Badge> : null}
          </>
        }
        description={
          <>
            {credit ? "Credit note" : "Invoice"} for order{" "}
            {can("orders.read") ? (
              <Link
                href={routes.order(invoice.orderId)}
                className="font-medium text-link hover:underline"
              >
                {invoice.orderNumber}
              </Link>
            ) : (
              invoice.orderNumber
            )}
            . A document never changes; a correction is a credit note.
          </>
        }
        actions={
          <Button
            variant="primary"
            icon={<FileText />}
            loading={pdf.loading}
            onClick={pdf.open}
          >
            Open the PDF
          </Button>
        }
      />
      <PageBody>
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <Paper invoice={invoice} />
          <Card>
            <CardBody>
              <dl className="grid gap-4">
                <Fact label="Issued">
                  <DateTime value={invoice.issuedAt} />
                </Fact>
                {credit ? (
                  <>
                    <Fact label="Corrects">{invoice.invoiceNumber ?? "—"}</Fact>
                    <Fact label="Reason">
                      {creditReasonLabel(invoice.creditReason)}
                      {invoice.creditReference
                        ? ` (${invoice.creditReference})`
                        : ""}
                    </Fact>
                  </>
                ) : (
                  <>
                    <Fact label="Paid">
                      <DateTime value={invoice.paidAt} />
                    </Fact>
                  </>
                )}
                <Fact label="Language of the document">
                  {LOCALE_LABEL[invoice.language]}
                </Fact>
                {can("customers.read") ? (
                  <Fact label="Customer">
                    <Link
                      href={routes.customer(invoice.customerId)}
                      className="font-medium text-link hover:underline"
                    >
                      {invoice.customer.name}
                    </Link>
                  </Fact>
                ) : null}
              </dl>
            </CardBody>
          </Card>
        </div>
      </PageBody>

      <PdfDialog
        pdf={pdf}
        title={invoice.number}
        description="The PDF as the customer received it."
      />
    </RequirePermission>
  );
}
