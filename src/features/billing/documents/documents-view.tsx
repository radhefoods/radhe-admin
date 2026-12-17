"use client";

import { FileText, Plus } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import {
  FilterBar,
  FilterSelect,
  SearchField,
  chipClass,
} from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { TwoLine } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { tabClass, tabListClass } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import {
  BILLING_CUSTOMER_TYPES,
  BILLING_DOCUMENT_KINDS,
  BILLING_DOCUMENT_STATUSES,
  BILLING_LIMITS,
  BILLING_PAYMENT_FILTERS,
  type BillingDocumentKind,
  type BillingDocumentRow,
  type BillingWritableKind,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { DayFilter, dayParam } from "../blocks";
import {
  Amount,
  CustomerTypeTag,
  DocumentStatusBadge,
  PaymentBadges,
} from "../parts";
import { useBilling } from "../use-billing";
import { useBillingDocuments } from "./queries";

/** The form of a new document of one kind. */
export function newDocumentHref(kind: BillingWritableKind): Route {
  return (
    kind === "invoice"
      ? routes.billingDocumentNew
      : `${routes.billingDocumentNew}?kind=${kind}`
  ) as Route;
}

/** The tabs: every kind, invoices first (the daily work). */
const KIND_TABS: BillingDocumentKind[] = [
  "invoice",
  "quote",
  "delivery_note",
  "cancellation",
  "correction",
];

/** The number of a document, or what it is while it has none. */
export function DocumentNumber({ row }: { row: BillingDocumentRow }) {
  const { t } = useBilling();
  return (
    <Link
      href={routes.billingDocument(row.id)}
      className="text-sm font-semibold text-link hover:underline"
    >
      {row.number ?? t.documents.draftOf[row.kind]}
    </Link>
  );
}

function StateBadges({ row }: { row: BillingDocumentRow }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      <DocumentStatusBadge status={row.status} />
      <PaymentBadges payment={row.payment} overdue={row.overdue} />
    </span>
  );
}

function DocumentCard({ row }: { row: BillingDocumentRow }) {
  const { t, f } = useBilling();
  return (
    <div className="glass-inset flex flex-col gap-1.5 rounded-lg p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <DocumentNumber row={row} />
          <span className="truncate text-13 text-ink-muted">
            {t.common.kind[row.kind]}
            {row.originalNumber
              ? `, ${t.documents.correctionOf(row.originalNumber)}`
              : ""}
          </span>
        </div>
        <Amount value={row.gross} strong signed />
      </div>
      <span className="flex min-w-0 items-center gap-2 text-13 text-ink">
        <span className="truncate">{row.buyerName}</span>
        <CustomerTypeTag type={row.customerType} />
      </span>
      <StateBadges row={row} />
      <span className="flex flex-wrap gap-x-3 text-13 text-ink-subtle">
        {row.issueDate ? <span>{f.day(row.issueDate)}</span> : null}
        {row.dueDate ? (
          <span>{t.documents.dueOn(f.day(row.dueDate))}</span>
        ) : null}
        {row.validUntil ? (
          <span>{t.documents.validUntilOn(f.day(row.validUntil))}</span>
        ) : null}
        {row.payment !== null && row.outstanding !== 0 ? (
          <span>
            {t.documents.colOpen}: <Amount value={row.outstanding} />
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** Documents (40): the list of billing's own documents, by kind, with the API's filters. */
export function BillingDocumentsView() {
  const { t, f, manage } = useBilling();
  const d = t.documents;
  const [state, setState, clear] = useUrlState({
    kind: param.oneOf(BILLING_DOCUMENT_KINDS),
    q: param.text(BILLING_LIMITS.searchMaxLength),
    status: param.oneOf(BILLING_DOCUMENT_STATUSES),
    customerType: param.oneOf(BILLING_CUSTOMER_TYPES),
    payment: param.oneOf(BILLING_PAYMENT_FILTERS),
    from: dayParam(),
    to: dayParam(),
    contactId: param.id(),
    customerId: param.id(),
    page: param.page(),
  });
  const documents = useBillingDocuments({
    kind: state.kind,
    q: state.q || undefined,
    status: state.status,
    customerType: state.customerType,
    payment: state.payment,
    from: state.from || undefined,
    to: state.to || undefined,
    contactId: state.contactId,
    customerId: state.customerId,
    page: state.page,
    limit: BILLING_LIMITS.pageLimit,
  });
  const filtered = Boolean(
    state.q ||
    state.status ||
    state.customerType ||
    state.payment ||
    state.from ||
    state.to ||
    state.contactId ||
    state.customerId,
  );

  const columns = useMemo<Column<BillingDocumentRow>[]>(
    () => [
      {
        id: "number",
        header: d.colNumber,
        cell: ({ row }) => (
          <TwoLine
            primary={<DocumentNumber row={row.original} />}
            secondary={
              row.original.originalNumber
                ? `${t.common.kind[row.original.kind]}, ${d.correctionOf(row.original.originalNumber)}`
                : t.common.kind[row.original.kind]
            }
          />
        ),
        meta: { skeleton: "w-32" },
      },
      {
        id: "customer",
        header: d.colCustomer,
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate" title={row.original.buyerName}>
              {row.original.buyerName}
            </span>
            <CustomerTypeTag type={row.original.customerType} />
          </span>
        ),
        meta: { skeleton: "w-40", className: "max-w-64" },
      },
      {
        id: "issued",
        header: d.colIssued,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular">
            {row.original.issueDate ? f.day(row.original.issueDate) : ""}
          </span>
        ),
        meta: { from: "md", skeleton: "w-20" },
      },
      {
        id: "due",
        header: d.colDue,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-ink-muted tabular">
            {row.original.dueDate
              ? f.day(row.original.dueDate)
              : row.original.validUntil
                ? d.validUntilOn(f.day(row.original.validUntil))
                : ""}
          </span>
        ),
        meta: { from: "lg", skeleton: "w-20" },
      },
      {
        id: "gross",
        header: d.colGross,
        cell: ({ row }) => <Amount value={row.original.gross} signed />,
        meta: { align: "right", skeleton: "w-20" },
      },
      {
        id: "open",
        header: d.colOpen,
        cell: ({ row }) =>
          // What is owed is a figure of an issued invoice only.
          row.original.payment !== null ? (
            <Amount value={row.original.outstanding} signed />
          ) : null,
        meta: { align: "right", from: "md", skeleton: "w-20" },
      },
      {
        id: "state",
        header: d.colState,
        cell: ({ row }) => <StateBadges row={row.original} />,
        meta: { skeleton: "w-24" },
      },
    ],
    [d, f, t],
  );

  const create = (kind: BillingWritableKind, label: string, primary = false) =>
    manage ? (
      <Button asChild variant={primary ? "primary" : "secondary"}>
        <Link href={newDocumentHref(kind)}>
          <Plus />
          {label}
        </Link>
      </Button>
    ) : null;

  return (
    <>
      <PageHeader
        title={d.title}
        description={d.description}
        actions={
          <>
            {create("quote", d.newQuote)}
            {create("delivery_note", d.newDeliveryNote)}
            {create("invoice", d.newInvoice, true)}
          </>
        }
      />
      <PageBody className="gap-3">
        <div
          role="group"
          aria-label={d.kinds}
          className={cn(tabListClass, "overflow-x-auto")}
        >
          <button
            type="button"
            aria-pressed={state.kind === undefined}
            data-state={state.kind === undefined ? "active" : "inactive"}
            onClick={() => setState({ kind: undefined })}
            className={tabClass}
          >
            {d.allKinds}
          </button>
          {KIND_TABS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={state.kind === kind}
              data-state={state.kind === kind ? "active" : "inactive"}
              onClick={() => setState({ kind })}
              className={tabClass}
            >
              {t.common.kindPlural[kind]}
            </button>
          ))}
        </div>

        <FilterBar
          active={filtered}
          onClear={() => {
            // The tab is where the admin stands, not a filter to clear.
            const { kind } = state;
            clear();
            if (kind) setState({ kind });
          }}
        >
          <SearchField
            label={d.searchLabel}
            placeholder={d.searchPlaceholder}
            value={state.q}
            onChange={(q) => setState({ q })}
          />
          <FilterSelect
            label={d.filterStatus}
            value={state.status}
            options={BILLING_DOCUMENT_STATUSES.map((value) => ({
              value,
              label: t.common.documentStatus[value],
            }))}
            onChange={(status) => setState({ status })}
          />
          <FilterSelect
            label={d.filterCustomerType}
            value={state.customerType}
            options={BILLING_CUSTOMER_TYPES.map((value) => ({
              value,
              label: t.common.customerType[value],
            }))}
            onChange={(customerType) => setState({ customerType })}
          />
          <FilterSelect
            label={d.filterPayment}
            value={state.payment}
            options={BILLING_PAYMENT_FILTERS.map((value) => ({
              value,
              label: d.paymentFilter[value],
            }))}
            onChange={(payment) => setState({ payment })}
          />
          <DayFilter
            label={d.issuedFrom}
            value={state.from}
            onChange={(from) => setState({ from })}
          />
          <DayFilter
            label={d.issuedTo}
            value={state.to}
            onChange={(to) => setState({ to })}
          />
          {state.contactId ? (
            <span className={chipClass(true)}>{d.onlyContact}</span>
          ) : null}
          {state.customerId ? (
            <span className={chipClass(true)}>{d.onlyCustomer}</span>
          ) : null}
        </FilterBar>

        <DataTable
          caption={d.caption}
          columns={columns}
          data={documents.data?.items}
          getRowId={(row) => row.id}
          refreshing={documents.isPlaceholderData}
          error={documents.error}
          onRetry={() => void documents.refetch()}
          card={(row) => <DocumentCard row={row} />}
          empty={
            <EmptyState
              icon={<FileText />}
              title={filtered ? d.emptyFilteredTitle : d.emptyTitle}
              action={
                filtered ? (
                  <Button onClick={clear}>{t.common.clearFilters}</Button>
                ) : (
                  create("invoice", d.newInvoice, true)
                )
              }
            >
              {filtered ? d.emptyFilteredText : d.emptyText}
            </EmptyState>
          }
          footer={
            documents.data ? (
              <Pagination
                {...documents.data}
                noun={d.pageNoun(documents.data.total)}
                onPage={(page) => setState({ page })}
              />
            ) : null
          }
        />
      </PageBody>
    </>
  );
}
