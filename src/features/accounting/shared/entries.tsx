"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { LoadMore } from "@/components/data/pagination";
import { PdfDialog, usePdfFile } from "@/components/domain/pdf-viewer";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from "@/components/ui/dialog";
import { ScrollX } from "@/components/ui/scroll-x";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert, EmptyState, FactRows } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/error-text";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingEntry,
  AccountingEntryQuery,
  AccountingEntrySource,
  AccountingSpanQuery,
  Cents,
} from "@/lib/api/types";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format/dates";
import { routes } from "@/lib/routes";
import { cents, count, rate, readable, span as spanText } from "./format";

// Every figure can be opened (38, rule 8): a click on an amount of the
// dashboard, the Profit & Loss or the VAT screen lists the entries behind
// it (`GET entries`), under the same span and the filter of that amount.
// An entry leads on to its document, invoice or order.

/** What an amount is, in the words of `GET entries`: everything but the span and the page. */
export type EntryFilter = Omit<
  AccountingEntryQuery,
  "range" | "from" | "to" | "period" | "limit" | "cursor"
>;

const PAGE = 50;

/**
 * Where an entry comes from, as a way to it: a document opens its review
 * screen, an invoice or credit note of the shop its PDF, an order its page.
 * A tax adviser reaches nothing outside the books, so an order is named
 * there and not linked.
 */
export function EntrySourceLink({ source }: { source: AccountingEntrySource }) {
  const { adviser } = useAccountingAccess();
  const pdf = usePdfFile(
    source.type === "invoice" || source.type === "credit_note"
      ? { id: source.number, number: source.number }
      : undefined,
    (number) => api.accounting.sales.pdf(number),
  );
  if (source.type === "document") {
    return (
      <Link
        href={routes.accountingDocument(source.id)}
        className="text-link hover:underline"
      >
        {source.number}
      </Link>
    );
  }
  if (source.type === "invoice" || source.type === "credit_note") {
    return (
      <>
        <button
          type="button"
          onClick={pdf.open}
          disabled={pdf.loading}
          className="text-link hover:underline disabled:opacity-60"
        >
          {source.number}
        </button>
        <PdfDialog
          pdf={pdf}
          title={source.number}
          description={
            source.type === "invoice"
              ? "An invoice of the shop"
              : "A credit note of the shop"
          }
        />
      </>
    );
  }
  if (source.type === "order" && !adviser) {
    return (
      <Link
        href={routes.order(source.id)}
        className="text-link hover:underline"
      >
        {source.number}
      </Link>
    );
  }
  return <span>{source.number}</span>;
}

function EntryRows({ entries }: { entries: AccountingEntry[] }) {
  return (
    <ScrollX label="The entries behind the figure">
      <table className="w-full min-w-[46rem] text-13">
        <caption className="sr-only">The entries behind the figure</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              Day
            </th>
            <th scope="col" className="py-2 pr-3">
              What
            </th>
            <th scope="col" className="py-2 pr-3">
              Category
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Net
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              VAT
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Gross
            </th>
            <th scope="col" className="py-2">
              From
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {entries.map((entry) => (
            <tr key={entry.id} className="align-top">
              <td className="py-2 pr-3 whitespace-nowrap tabular">
                {formatDate(entry.date)}
                {entry.originalDate ? (
                  <span className="block text-xs text-ink-subtle">
                    of {formatDate(entry.originalDate)}, booked late
                  </span>
                ) : null}
              </td>
              <td className="py-2 pr-3">
                {entry.description}
                <span className="block text-xs text-ink-subtle">
                  {[
                    entry.party,
                    readable(entry.kind),
                    entry.basis === "cash" ? "by payment" : "by invoice date",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </td>
              <td className="py-2 pr-3">
                {entry.category ?? "–"}
                {entry.subcategory ? (
                  <span className="block text-xs text-ink-subtle">
                    {entry.subcategory}
                  </span>
                ) : null}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(entry.net)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(entry.vat)}
                <span className="block text-xs text-ink-subtle">
                  {rate(entry.vatRate)}
                </span>
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(entry.gross)}
              </td>
              <td className="py-2 whitespace-nowrap">
                <EntrySourceLink source={entry.source} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

/** The entries behind one figure, with the sums the API gives for all of them. */
export function EntriesDialog({
  title,
  span,
  filter,
  onClose,
}: {
  /** What the figure is called on the screen. */
  title: string;
  /** The span of the screen the figure stands on; `null` for every entry. */
  span: AccountingSpanQuery | null;
  filter: EntryFilter;
  onClose: () => void;
}) {
  const query: AccountingEntryQuery = {
    ...(span ?? {}),
    ...filter,
    limit: PAGE,
  };
  const list = useInfiniteQuery({
    queryKey: [...queryKeys.accounting.part("entries", query), "pages"],
    queryFn: ({ pageParam, signal }) =>
      api.accounting.entries({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const first = list.data?.pages[0];
  const entries = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="xl">
        <DialogHeader
          title={title}
          description={
            first?.from && first.to
              ? `The entries behind this figure, ${spanText({ from: first.from, to: first.to })}.`
              : "The entries behind this figure."
          }
        />
        <DialogBody className="pb-6">
          {list.isPending ? (
            <LoadingBlock label="Loading the entries" />
          ) : list.isError && !first ? (
            <Alert
              tone="danger"
              title="The entries could not be loaded"
              actions={
                <Button onClick={() => void list.refetch()}>Try again</Button>
              }
            >
              {describeError(list.error).message}
            </Alert>
          ) : entries.length === 0 ? (
            <EmptyState icon={<FileText />} title="No entries">
              Nothing is booked under this figure in these days.
            </EmptyState>
          ) : (
            <>
              {first ? (
                <FactRows
                  rows={[
                    { label: "Entries", value: count(first.totals.count) },
                    { label: "Net", value: cents(first.totals.net) },
                    { label: "VAT", value: cents(first.totals.vat) },
                    { label: "Gross", value: cents(first.totals.gross) },
                    {
                      label: "Counts for the profit",
                      value: cents(first.totals.amount),
                      strong: true,
                    },
                    {
                      label: "Vorsteuer that can be deducted",
                      value: cents(first.totals.deductibleVat),
                    },
                    {
                      label: "VAT owed under reverse charge",
                      value: cents(first.totals.reverseChargeVat),
                    },
                  ]}
                />
              ) : null}
              <EntryRows entries={entries} />
              <LoadMore
                shown={entries.length}
                total={first?.totals.count}
                noun="entry"
                hasMore={list.hasNextPage}
                loading={list.isFetchingNextPage}
                onLoadMore={() => void list.fetchNextPage()}
                error={list.isFetchNextPageError ? list.error : null}
              />
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/**
 * An amount that can be opened: the figure as the API answered it, as a
 * button that lists its entries. `null` (not known) is a dash and opens
 * nothing.
 */
export function Drill({
  amount,
  title,
  span,
  filter,
  className,
  children,
}: {
  amount: Cents | null | undefined;
  /** What the figure is called: the title of the list of its entries. */
  title: string;
  span: AccountingSpanQuery | null;
  filter: EntryFilter;
  className?: string;
  /** Shown instead of the formatted amount. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (amount === null || amount === undefined) {
    return <span className={className}>{children ?? cents(amount)}</span>;
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${title}: ${cents(amount)}. Show the entries`}
        className={cn(
          "rounded-xs tabular underline decoration-line-strong decoration-dotted underline-offset-4 transition-colors hover:text-link hover:decoration-solid",
          className,
        )}
      >
        {children ?? cents(amount)}
      </button>
      {open ? (
        <EntriesDialog
          title={title}
          span={span}
          filter={filter}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
