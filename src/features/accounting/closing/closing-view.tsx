"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
} from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingMonth,
  AccountingPeriodConfirmInput,
  AccountingPeriodDetail,
  AccountingPeriodEvent,
  AccountingPeriodItem,
  AccountingPeriodList,
  AccountingPeriodSnapshot,
  AccountingTaxYearQuery,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { useUrlState, type Param } from "@/lib/hooks/use-url-state";
import {
  AccountingAction,
  AccountingCan,
  AccountingPage,
} from "../shared/access";
import {
  DASH,
  cents,
  count,
  moment,
  percent,
  readable,
  span as spanText,
} from "../shared/format";
import {
  ChangeError,
  ClosedLock,
  Loaded,
  Statement,
  Tile,
  Tiles,
} from "../shared/parts";
import {
  CloseMonthDialog,
  ConfirmPointDialog,
  ReopenMonthDialog,
} from "./closing-dialogs";
import {
  MODE_LABEL,
  Who,
  monthName,
  pointLabel,
  pointScreen,
  useKeepPeriod,
} from "./closing-parts";

// Monthly Accounting Closing (38, section 15). The months of a year as the
// API lists them, and one month with its checklist: the points read from
// the books show how many records stand in the way, the others are ticked
// by a person. A month that is over can be closed; a closed month is
// locked and can be reopened with a reason. Every count and figure is the
// API's.

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR = /^\d{4}$/;

const matching = (pattern: RegExp): Param<string> => ({
  parse: (raw) => (raw !== null && pattern.test(raw) ? raw : ""),
  serialize: (value) => (pattern.test(value) ? value : null),
});

/** The chosen month, and the year of the list when no month names it. */
const CLOSING_PARAMS = {
  month: matching(MONTH),
  year: matching(YEAR),
};

export function ClosingView() {
  return (
    <AccountingPage>
      <Closing />
    </AccountingPage>
  );
}

function Closing() {
  const [chosen, setChosen] = useUrlState(CLOSING_PARAMS);
  // The year of the list: the one in the address, or the one of the chosen
  // month. Neither: the API answers the year that is running.
  const yearText = chosen.year !== "" ? chosen.year : chosen.month.slice(0, 4);
  const query: AccountingTaxYearQuery =
    yearText === "" ? {} : { year: Number(yearText) };

  const months = useQuery({
    queryKey: queryKeys.accounting.part("periods", query),
    queryFn: ({ signal }) => api.accounting.periods.list(query, signal),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Monthly Accounting Closing"
        description="Check a month against its list and close it. A closed month is locked: its records are fixed until the month is reopened."
      />
      <PageBody>
        <Loaded
          query={months}
          label="Loading the months"
          title="The months could not be loaded"
        >
          {(list) => (
            <Months
              list={list}
              chosen={chosen.month}
              onChoose={(month) => setChosen({ month, year: "" })}
              onYear={(year) => setChosen({ year: String(year), month: "" })}
            />
          )}
        </Loaded>
        {chosen.month === "" ? (
          <Card>
            <EmptyState icon={<Lock />} title="Choose a month">
              Its checklist, its history and the figures kept at its closing
              open here.
            </EmptyState>
          </Card>
        ) : (
          // A month of its own each time: nothing of the month before stays.
          <Month key={chosen.month} month={chosen.month} />
        )}
      </PageBody>
    </>
  );
}

const cell = "py-2.5 pr-3";
const head = "py-2 pr-3 text-left text-xs font-medium text-ink-subtle";

/** The months of a year, as the API lists them. */
function Months({
  list,
  chosen,
  onChoose,
  onYear,
}: {
  list: AccountingPeriodList;
  chosen: AccountingMonth | "";
  onChoose: (month: AccountingMonth) => void;
  onYear: (year: number) => void;
}) {
  return (
    <Card>
      <CardHeader
        title={`Months of ${list.year}`}
        description="A month can be closed once it is over."
        actions={
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Show the months of ${list.year - 1}`}
              onClick={() => onYear(list.year - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span className="text-13 font-medium text-ink tabular">
              {list.year}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Show the months of ${list.year + 1}`}
              onClick={() => onYear(list.year + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </>
        }
      />
      <ScrollX label={`The months of ${list.year}`}>
        <table className="w-full min-w-[40rem] text-13">
          <caption className="sr-only">
            The months of {list.year} with their status
          </caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className={cn(head, "pl-4 sm:pl-5")}>
                Month
              </th>
              <th scope="col" className={head}>
                Status
              </th>
              <th scope="col" className={head}>
                Last closed
              </th>
              <th scope="col" className={cn(head, "pr-4 text-right sm:pr-5")}>
                Points confirmed by hand
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.items.map((row) => {
              const current = row.month === chosen;
              return (
                <tr
                  key={row.month}
                  aria-current={current ? "true" : undefined}
                  className={cn("align-top", current && "bg-sunken")}
                >
                  <th
                    scope="row"
                    className={cn(cell, "pl-4 text-left font-medium sm:pl-5")}
                  >
                    <button
                      type="button"
                      onClick={() => onChoose(row.month)}
                      aria-label={`Open ${monthName(row.month)}`}
                      className="rounded-xs text-link hover:underline"
                    >
                      {monthName(row.month)}
                    </button>
                  </th>
                  <td className={cell}>
                    <StatusBadge kind="accountingPeriod" value={row.status} />
                    {row.ended ? null : (
                      <span className="mt-1 block text-xs text-ink-subtle">
                        Not over yet
                      </span>
                    )}
                  </td>
                  <td className={cn(cell, "tabular")}>
                    {row.closedAt === null ? (
                      DASH
                    ) : (
                      <>
                        {moment(row.closedAt)}
                        <span className="block text-xs text-ink-subtle">
                          by <Who id={row.closedBy} />
                        </span>
                      </>
                    )}
                  </td>
                  <td className={cn(cell, "pr-4 text-right tabular sm:pr-5")}>
                    {count(row.confirmations)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollX>
    </Card>
  );
}

/** One month: asked for by its key, shown once the API has answered. */
function Month({ month }: { month: AccountingMonth }) {
  const detail = useQuery({
    queryKey: queryKeys.accounting.record("period", month),
    queryFn: ({ signal }) => api.accounting.periods.get(month, signal),
  });
  return (
    <Loaded
      query={detail}
      label={`Loading ${monthName(month)}`}
      title={`${monthName(month)} could not be loaded`}
    >
      {(data) => <MonthBody detail={data} />}
    </Loaded>
  );
}

type OpenDialog =
  | { kind: "close" }
  | { kind: "reopen" }
  | { kind: "point"; item: AccountingPeriodItem }
  | null;

function MonthBody({ detail }: { detail: AccountingPeriodDetail }) {
  const keep = useKeepPeriod();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const closed = detail.status === "closed";
  const name = monthName(detail.month);

  // A tick or a confirmation taken back, without a note.
  const confirm = useMutation({
    mutationFn: (input: AccountingPeriodConfirmInput) =>
      api.accounting.periods.confirm(detail.month, input),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: keep,
  });

  return (
    <>
      <Card>
        <CardHeader
          title={name}
          description={
            <>
              {spanText(detail)}
              {detail.closedAt === null ? null : (
                <>
                  {closed ? ". Closed " : ". Last closed "}
                  {moment(detail.closedAt)} by <Who id={detail.closedBy} />
                </>
              )}
            </>
          }
          actions={
            <>
              <StatusBadge kind="accountingPeriod" value={detail.status} />
              {closed ? (
                <>
                  <ClosedLock label="Locked" />
                  <AccountingAction
                    permission="accounting.reopen"
                    onClick={() => setDialog({ kind: "reopen" })}
                  >
                    Reopen
                  </AccountingAction>
                </>
              ) : detail.ended ? (
                <AccountingAction
                  permission="accounting.close"
                  variant="primary"
                  onClick={() => setDialog({ kind: "close" })}
                >
                  Close month
                </AccountingAction>
              ) : null}
            </>
          }
        />
        <CardBody className="flex flex-col gap-5">
          {closed ? (
            <Alert tone="info" title="This month is closed">
              Its records are fixed and the checklist takes no change. What
              arrives late is booked into the first open month.
            </Alert>
          ) : detail.ended ? null : (
            <Alert tone="time" title="This month is not over yet">
              A month is closed after its last day. The checklist can be worked
              off already.
            </Alert>
          )}
          <Tiles className="xl:grid-cols-5">
            <Tile
              compact
              label="Checklist"
              value={percent(detail.completion)}
            />
            <Tile compact label="Points done" value={count(detail.completed)} />
            <Tile
              compact
              label="Points open"
              value={count(detail.outstanding)}
            />
            <Tile
              compact
              label="Documents not approved"
              value={count(detail.missing.unreviewedDocuments)}
            />
            <Tile
              compact
              label="Records without a file"
              value={count(detail.missing.recordsWithoutDocument)}
            />
          </Tiles>
          <ChangeError error={confirm.error} />
          <Checklist
            detail={detail}
            busy={confirm.isPending}
            onToggle={(item, done) => confirm.mutate({ key: item.key, done })}
            onAsk={(item) => setDialog({ kind: "point", item })}
          />
        </CardBody>
      </Card>

      <MonthHistory detail={detail} />
      {detail.snapshot === null ? null : (
        <Snapshot detail={detail} snapshot={detail.snapshot} />
      )}

      {dialog?.kind === "close" ? (
        <CloseMonthDialog detail={detail} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "reopen" ? (
        <ReopenMonthDialog detail={detail} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "point" ? (
        <ConfirmPointDialog
          detail={detail}
          item={dialog.item}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </>
  );
}

/** The points of the month, in the order the API sends them. */
function Checklist({
  detail,
  busy,
  onToggle,
  onAsk,
}: {
  detail: AccountingPeriodDetail;
  busy: boolean;
  onToggle: (item: AccountingPeriodItem, done: boolean) => void;
  onAsk: (item: AccountingPeriodItem) => void;
}) {
  const closed = detail.status === "closed";
  return (
    <ScrollX label={`The checklist of ${monthName(detail.month)}`}>
      <table className="w-full min-w-[52rem] text-13">
        <caption className="sr-only">
          The checklist of {monthName(detail.month)}
        </caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={head}>
              Point
            </th>
            <th scope="col" className={head}>
              Answered
            </th>
            <th scope="col" className={head}>
              State
            </th>
            <th scope="col" className={cn(head, "text-right")}>
              Records in the way
            </th>
            <th scope="col" className={head}>
              Worked off in
            </th>
            <th scope="col" className={cn(head, "pr-0 text-right")}>
              Confirm
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {detail.items.map((item) => {
            const screen = pointScreen(item.key, detail);
            const confirmed =
              item.confirmedBy !== null || item.confirmedAt !== null;
            return (
              <tr key={item.key} className="align-top">
                <th scope="row" className={cn(cell, "text-left font-normal")}>
                  <span className="font-medium text-ink">{item.label}</span>
                  {confirmed ? (
                    <span className="block text-xs text-ink-subtle">
                      Confirmed {moment(item.confirmedAt)} by{" "}
                      <Who id={item.confirmedBy} />
                    </span>
                  ) : null}
                  {item.note === null ? null : (
                    <span className="block text-xs text-ink-muted">
                      Note: {item.note}
                    </span>
                  )}
                </th>
                <td className={cn(cell, "whitespace-nowrap text-ink-muted")}>
                  {(MODE_LABEL as Partial<Record<string, string>>)[item.mode] ??
                    readable(item.mode)}
                </td>
                <td className={cell}>
                  <Badge tone={item.done ? "success" : "attention"}>
                    {item.done ? "Done" : "Open"}
                  </Badge>
                </td>
                <td className={cn(cell, "text-right tabular")}>
                  {count(item.open)}
                </td>
                <td className={cn(cell, "whitespace-nowrap")}>
                  {screen === null ? (
                    DASH
                  ) : (
                    <Link
                      href={screen.href}
                      className="text-link hover:underline"
                    >
                      {screen.label}
                    </Link>
                  )}
                </td>
                <td className="py-2.5 text-right">
                  {closed ? null : (
                    <AccountingCan permission="accounting.close">
                      <PointControl
                        item={item}
                        busy={busy}
                        onToggle={onToggle}
                        onAsk={onAsk}
                      />
                    </AccountingCan>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollX>
  );
}

/**
 * What a person can do with a point. One that is confirmed by hand is a
 * checkbox; one that is read from the books can be accepted as it is while
 * records stand in the way, and that can be taken back.
 */
function PointControl({
  item,
  busy,
  onToggle,
  onAsk,
}: {
  item: AccountingPeriodItem;
  busy: boolean;
  onToggle: (item: AccountingPeriodItem, done: boolean) => void;
  onAsk: (item: AccountingPeriodItem) => void;
}) {
  if (item.mode === "manual") {
    return (
      <span className="inline-flex items-center justify-end gap-2">
        {item.done ? null : (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => onAsk(item)}
          >
            With a note
          </Button>
        )}
        <Checkbox
          checked={item.done}
          disabled={busy}
          aria-label={
            item.done
              ? `Take the confirmation back: ${item.label}`
              : `Confirm: ${item.label}`
          }
          onCheckedChange={(checked) => onToggle(item, checked === true)}
        />
      </span>
    );
  }
  // Read from the books. Confirmed by a person: that can be taken back.
  if (item.confirmedBy !== null) {
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        aria-label={`Take the confirmation back: ${item.label}`}
        onClick={() => onToggle(item, false)}
      >
        Take back
      </Button>
    );
  }
  if (item.done) return null;
  return (
    <Button
      size="sm"
      disabled={busy}
      aria-label={`Accept as it is: ${item.label}`}
      onClick={() => onAsk(item)}
    >
      Accept as it is
    </Button>
  );
}

const EVENT_LABEL: Record<AccountingPeriodEvent["action"], string> = {
  closed: "Closed",
  reopened: "Reopened",
};

/** The closings and reopenings of the month, oldest first, as the API keeps them. */
function MonthHistory({ detail }: { detail: AccountingPeriodDetail }) {
  return (
    <Card>
      <CardHeader
        title="History"
        description="Every closing and reopening of this month, the oldest first."
      />
      {detail.events.length === 0 ? (
        <CardBody>
          <p className="text-13 text-ink-muted">This month was never closed.</p>
        </CardBody>
      ) : (
        <ScrollX label={`The history of ${monthName(detail.month)}`}>
          <table className="w-full min-w-[36rem] text-13">
            <caption className="sr-only">
              The history of {monthName(detail.month)}
            </caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className={cn(head, "pl-4 sm:pl-5")}>
                  When
                </th>
                <th scope="col" className={head}>
                  What
                </th>
                <th scope="col" className={head}>
                  Who
                </th>
                <th scope="col" className={cn(head, "pr-4 sm:pr-5")}>
                  Note
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {detail.events.map((event, index) => (
                <tr key={`${event.at}-${index}`} className="align-top">
                  <td
                    className={cn(
                      cell,
                      "pl-4 whitespace-nowrap tabular sm:pl-5",
                    )}
                  >
                    {moment(event.at)}
                  </td>
                  <td className={cn(cell, "whitespace-nowrap")}>
                    {(EVENT_LABEL as Partial<Record<string, string>>)[
                      event.action
                    ] ?? readable(event.action)}
                  </td>
                  <td className={cell}>
                    <Who id={event.by} />
                  </td>
                  <td className={cn(cell, "pr-4 sm:pr-5")}>
                    {event.note ?? DASH}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </Card>
  );
}

/**
 * The figures of the month as they stood when it was closed. They are
 * printed as the API kept them; nothing is added up here.
 */
function Snapshot({
  detail,
  snapshot,
}: {
  detail: AccountingPeriodDetail;
  snapshot: AccountingPeriodSnapshot;
}) {
  const { profitAndLoss, taxProfit, vat, cashFlow } = snapshot;
  return (
    <Card>
      <CardHeader
        title="Figures kept at the closing"
        description={`As they stood on ${moment(snapshot.takenAt)}. They stay when the month is opened again, until it is closed the next time.`}
      />
      <CardBody className="flex flex-col gap-4">
        {snapshot.openPoints.length > 0 ? (
          <Alert tone="warning" title="Closed with open points">
            <ul className="list-disc pl-4">
              {snapshot.openPoints.map((key) => (
                <li key={key}>{pointLabel(detail.items, key)}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Statement
            rows={[
              {
                label: "Net revenue",
                value: cents(profitAndLoss.netRevenue),
              },
              {
                label: "Cost of goods",
                value: cents(profitAndLoss.costOfGoods.amount),
              },
              {
                label: "Gross profit",
                value: cents(profitAndLoss.grossProfit),
              },
              {
                label: "Operating expenses",
                value: cents(profitAndLoss.operatingExpenses.total),
              },
              {
                label: "Operating profit",
                value: cents(profitAndLoss.operatingProfit),
                strong: true,
              },
              {
                label: "Profit of the tax accounts",
                hint: taxProfit.method === "euer" ? "EÜR" : "GuV",
                value: cents(taxProfit.profit),
              },
            ]}
          />
          <Statement
            rows={[
              { label: "Umsatzsteuer", value: cents(vat.output.total) },
              { label: "Vorsteuer", value: cents(vat.input.total) },
              { label: "Zahllast", value: cents(vat.payable), strong: true },
              { label: "Money in", value: cents(cashFlow.inflows.total) },
              { label: "Money out", value: cents(cashFlow.outflows.total) },
              { label: "Cash flow", value: cents(cashFlow.net) },
              {
                label: "Funds at the end of the month",
                value: cents(cashFlow.closing),
                strong: true,
              },
            ]}
          />
        </div>
      </CardBody>
    </Card>
  );
}
