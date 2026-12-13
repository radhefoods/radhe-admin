"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { LoadMore } from "@/components/data/pagination";
import { StatusBadge } from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { ScrollX } from "@/components/ui/scroll-x";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert, FactRows } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/error-text";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingTaxObligation,
  AccountingTransaction,
  AccountingTransactionQuery,
  Id,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { AccountingAction } from "../shared/access";
import { cents, day, moment, text } from "../shared/format";
import { Statement } from "../shared/parts";
import {
  daysText,
  obligationSourceLabel,
  obligationStatusLabel,
  obligationTypeLabel,
  taxGroupLabel,
} from "./tax";

// One obligation of the tax calendar, opened: what is to pay, what was paid
// and what is left as the API states them, and the money movements that
// paid it. An obligation is paid by its movements only.

const PAGE = 50;

/** What a movement settles of this obligation, as its allocations state it. */
function paidHere(movement: AccountingTransaction, obligationId: Id): string {
  const parts = movement.allocations.filter(
    (allocation) => allocation.obligationId === obligationId,
  );
  return parts.length === 0
    ? cents(null)
    : parts.map((allocation) => cents(allocation.amount)).join(", ");
}

function Payments({ obligationId }: { obligationId: Id }) {
  const query: AccountingTransactionQuery = { obligationId, limit: PAGE };
  const list = useInfiniteQuery({
    queryKey: [...queryKeys.accounting.part("transactions", query), "pages"],
    queryFn: ({ pageParam, signal }) =>
      api.accounting.transactions.list({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const movements = list.data?.pages.flatMap((page) => page.items) ?? [];

  if (list.isPending) return <LoadingBlock label="Loading the payments" />;
  if (list.isError && !list.data) {
    return (
      <Alert
        tone="danger"
        title="The payments could not be loaded"
        actions={<Button onClick={() => void list.refetch()}>Try again</Button>}
      >
        {describeError(list.error).message}
      </Alert>
    );
  }
  if (movements.length === 0) {
    return (
      <p className="text-13 text-ink-muted">
        No money movement is recorded on this obligation yet.
      </p>
    );
  }
  return (
    <>
      <ScrollX label="The money movements of this obligation">
        <table className="w-full min-w-[36rem] text-13">
          <caption className="sr-only">
            The money movements of this obligation
          </caption>
          <thead>
            <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
              <th scope="col" className="py-2 pr-3">
                Day
              </th>
              <th scope="col" className="py-2 pr-3">
                Account
              </th>
              <th scope="col" className="py-2 pr-3">
                Purpose
              </th>
              <th scope="col" className="py-2 pr-3 text-right">
                Movement
              </th>
              <th scope="col" className="py-2 text-right">
                On this obligation
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {movements.map((movement) => (
              <tr key={movement.id} className="align-top">
                <td className="py-2 pr-3 whitespace-nowrap tabular">
                  {day(movement.date)}
                </td>
                <td className="py-2 pr-3">{text(movement.account.name)}</td>
                <td className="py-2 pr-3">
                  {text(movement.reference)}
                  {movement.counterparty ? (
                    <span className="block text-xs text-ink-subtle">
                      {movement.counterparty}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                  {cents(movement.amount)}
                </td>
                <td className="py-2 text-right whitespace-nowrap tabular">
                  {paidHere(movement, obligationId)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      <LoadMore
        shown={movements.length}
        noun="movement"
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onLoadMore={() => void list.fetchNextPage()}
        error={list.isFetchNextPageError ? list.error : null}
      />
    </>
  );
}

/**
 * The dialog of one obligation. It starts from the row of the calendar and
 * reads the obligation again (`GET tax-calendar/{id}`). Mounted only while
 * open.
 */
export function ObligationDetail({
  row,
  onClose,
  onPay,
  onEdit,
  onDelete,
}: {
  /** The obligation as the calendar lists it. */
  row: AccountingTaxObligation;
  onClose: () => void;
  onPay: (obligation: AccountingTaxObligation) => void;
  onEdit: (obligation: AccountingTaxObligation) => void;
  onDelete: (obligation: AccountingTaxObligation) => void;
}) {
  const query = useQuery({
    queryKey: queryKeys.accounting.record("tax-calendar", row.id),
    queryFn: ({ signal }) => api.accounting.taxCalendar.get(row.id, signal),
    placeholderData: row,
  });
  const obligation = query.data ?? row;
  const manual = obligation.source === "manual";

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="lg">
        <DialogHeader
          title={obligation.title}
          description={`${taxGroupLabel(obligation.tax)}, ${obligationTypeLabel(obligation.type)}, period ${obligation.period}`}
        />
        <DialogBody>
          {query.isError ? (
            <Alert
              tone="danger"
              title="The obligation could not be read again"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {describeError(query.error).message} What is shown is the row of
              the calendar.
            </Alert>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-13 text-ink-muted">
            <StatusBadge kind="accountingObligation" value={obligation.state} />
            <span className="tabular">
              Due {day(obligation.dueDate)}, {daysText(obligation.daysLeft)}
            </span>
          </div>
          <Statement
            rows={[
              {
                label: "To pay",
                hint:
                  obligation.amount === null
                    ? "Not known yet: enter it once the return or the notice states it."
                    : "Negative: the tax office pays back.",
                value: cents(obligation.amount),
              },
              {
                label: "Paid",
                hint: "From the money movements recorded on it. Negative: paid back.",
                value: cents(obligation.paid),
              },
              {
                label: "Outstanding",
                strong: true,
                value: cents(obligation.outstanding),
              },
            ]}
          />
          <FactRows
            rows={[
              {
                label: "Status",
                value: obligationStatusLabel(obligation.status),
              },
              { label: "Filed", value: moment(obligation.filedAt) },
              { label: "Last paid", value: moment(obligation.lastPaidAt) },
              {
                label: "Source",
                value: obligationSourceLabel(obligation.source),
              },
              { label: "Note", value: text(obligation.note) },
            ]}
          />
          <section
            aria-label="Payments of this obligation"
            className="flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">Payments</h3>
              <Link
                href={routes.accountingPayments}
                className="text-13 text-link hover:underline"
              >
                Open Payments & Transactions
              </Link>
            </div>
            <Payments obligationId={obligation.id} />
          </section>
        </DialogBody>
        <DialogFooter>
          {manual ? (
            <AccountingAction
              permission="accounting.tax"
              quiet
              variant="danger-outline"
              size="lg"
              blocked={
                obligation.paid !== 0
                  ? "Something was paid on it. Free its money movements first."
                  : null
              }
              onClick={() => onDelete(obligation)}
            >
              Delete
            </AccountingAction>
          ) : null}
          <AccountingAction
            permission="accounting.tax"
            quiet
            size="lg"
            onClick={() => onEdit(obligation)}
          >
            Edit
          </AccountingAction>
          <AccountingAction
            permission="accounting.payments"
            variant="primary"
            size="lg"
            onClick={() => onPay(obligation)}
          >
            Record payment
          </AccountingAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
