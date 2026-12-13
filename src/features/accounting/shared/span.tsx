"use client";

import { useId } from "react";
import { Input, Select } from "@/components/ui/input";
import {
  ACCOUNTING_RANGES,
  type AccountingDay,
  type AccountingPeriodKey,
  type AccountingRange,
  type AccountingSpanQuery,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { param, useUrlState, type Param } from "@/lib/hooks/use-url-state";
import { day, span } from "./format";

// The one date filter of Tax & Accounting (38, rule 4). Every screen has
// the seven ranges; the screens with figures of the tax office also offer
// a calendar period (a year, a quarter, a month), which wins. The choice
// lives in the address. The days a range covers are the API's to say: the
// panel prints `from` and `to` of the answer and works none of them out.

export const RANGE_LABEL: Record<AccountingRange, string> = {
  today: "Today",
  yesterday: "Yesterday",
  week: "Week",
  two_weeks: "2 Weeks",
  month: "Month",
  quarter: "Quarter",
  custom: "Custom",
};

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIOD = /^\d{4}(-(0[1-9]|1[0-2])|-Q[1-4])?$/;

const matching = (pattern: RegExp): Param<string> => ({
  parse: (raw) => (raw !== null && pattern.test(raw) ? raw : ""),
  serialize: (value) => (pattern.test(value) ? value : null),
});

const SPAN_PARAMS = {
  range: param.oneOfOr(ACCOUNTING_RANGES, "month"),
  from: matching(DAY),
  to: matching(DAY),
  period: matching(PERIOD),
};

export interface SpanState {
  range: AccountingRange;
  /** With `custom`; empty while not chosen. */
  from: AccountingDay | "";
  to: AccountingDay | "";
  /** A calendar period; empty when a range is chosen. */
  period: AccountingPeriodKey | "";
}

/**
 * What is sent to the API for a choice, or `null` while a custom range is
 * not complete: nothing is asked until both days are there and in order.
 */
export function spanQuery(
  state: SpanState,
  periods: boolean,
): AccountingSpanQuery | null {
  if (periods && state.period !== "") return { period: state.period };
  if (state.range !== "custom") return { range: state.range };
  if (state.from === "" || state.to === "" || state.from > state.to) {
    return null;
  }
  return { range: "custom", from: state.from, to: state.to };
}

export interface Span {
  state: SpanState;
  /** Ready to send; `null` while a custom range is not complete. */
  query: AccountingSpanQuery | null;
  /** Whether the screen offers calendar periods. */
  periods: boolean;
  set: (changes: Partial<SpanState>) => void;
}

/** The date filter of a screen, read from and written to the address. */
export function useSpan(options: { periods?: boolean } = {}): Span {
  const periods = options.periods ?? false;
  const [values, set] = useUrlState(SPAN_PARAMS);
  const state: SpanState = {
    range: values.range,
    from: values.from,
    to: values.to,
    period: periods ? values.period : "",
  };
  return { state, query: spanQuery(state, periods), periods, set };
}

type PeriodKind = "month" | "quarter" | "year";

function kindOf(key: AccountingPeriodKey): PeriodKind {
  if (key.length === 4) return "year";
  return key.charAt(5) === "Q" ? "quarter" : "month";
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The books are kept for ten years: the years a period can be chosen from. */
function yearsFrom(current: number): number[] {
  return Array.from({ length: 11 }, (_, index) => current - index);
}

const PERIOD_CHOICE = "period";

/**
 * The control of the date filter: the seven ranges, two days for a custom
 * range, and on the tax screens a calendar period.
 */
export function SpanFilter({ span: value }: { span: Span }) {
  const id = useId();
  const { state, set, periods } = value;
  const inPeriod = periods && state.period !== "";
  // The month, quarter and year that run now, to start a period from.
  const today = berlinDay();
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = today.slice(5, 7);
  const kind = inPeriod ? kindOf(state.period) : "month";
  const year = inPeriod ? state.period.slice(0, 4) : String(thisYear);
  const years = yearsFrom(thisYear);
  if (inPeriod && !years.includes(Number(year))) years.push(Number(year));

  function choosePeriod(next: PeriodKind, ofYear: string, part?: string) {
    if (next === "year") set({ period: ofYear });
    else if (next === "quarter") set({ period: `${ofYear}-${part ?? "Q1"}` });
    else set({ period: `${ofYear}-${part ?? "01"}` });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={`${id}-range`} className="sr-only">
        Period
      </label>
      <Select
        id={`${id}-range`}
        value={inPeriod ? PERIOD_CHOICE : state.range}
        onChange={(event) => {
          const choice = event.target.value;
          if (choice === PERIOD_CHOICE) {
            set({ period: `${thisYear}-${thisMonth}` });
          } else if (choice === "custom") {
            set({ range: "custom", period: "" });
          } else {
            // The two days belong to a custom range only.
            set({
              range: choice as AccountingRange,
              period: "",
              from: "",
              to: "",
            });
          }
        }}
        className="h-8 w-40 text-13"
      >
        {ACCOUNTING_RANGES.map((range) => (
          <option key={range} value={range}>
            {RANGE_LABEL[range]}
          </option>
        ))}
        {periods ? (
          <option value={PERIOD_CHOICE}>Calendar period</option>
        ) : null}
      </Select>

      {!inPeriod && state.range === "custom" ? (
        <>
          <label htmlFor={`${id}-from`} className="sr-only">
            First day
          </label>
          <Input
            id={`${id}-from`}
            type="date"
            value={state.from}
            max={state.to || undefined}
            onChange={(event) => set({ from: event.target.value })}
            className="h-8 w-38 text-13 tabular"
          />
          <span aria-hidden="true" className="text-13 text-ink-subtle">
            to
          </span>
          <label htmlFor={`${id}-to`} className="sr-only">
            Last day
          </label>
          <Input
            id={`${id}-to`}
            type="date"
            value={state.to}
            min={state.from || undefined}
            onChange={(event) => set({ to: event.target.value })}
            className="h-8 w-38 text-13 tabular"
          />
        </>
      ) : null}

      {inPeriod ? (
        <>
          <label htmlFor={`${id}-kind`} className="sr-only">
            Kind of period
          </label>
          <Select
            id={`${id}-kind`}
            value={kind}
            onChange={(event) => {
              const next = event.target.value as PeriodKind;
              choosePeriod(
                next,
                year,
                next === "month" ? thisMonth : undefined,
              );
            }}
            className="h-8 w-28 text-13"
          >
            <option value="month">Month</option>
            <option value="quarter">Quarter</option>
            <option value="year">Year</option>
          </Select>
          <label htmlFor={`${id}-year`} className="sr-only">
            Year
          </label>
          <Select
            id={`${id}-year`}
            value={year}
            onChange={(event) =>
              choosePeriod(
                kind,
                event.target.value,
                kind === "year" ? undefined : state.period.slice(5),
              )
            }
            className="h-8 w-24 text-13 tabular"
          >
            {years.map((entry) => (
              <option key={entry} value={String(entry)}>
                {entry}
              </option>
            ))}
          </Select>
          {kind === "quarter" ? (
            <>
              <label htmlFor={`${id}-quarter`} className="sr-only">
                Quarter
              </label>
              <Select
                id={`${id}-quarter`}
                value={state.period.slice(5)}
                onChange={(event) =>
                  choosePeriod("quarter", year, event.target.value)
                }
                className="h-8 w-20 text-13"
              >
                {["Q1", "Q2", "Q3", "Q4"].map((quarter) => (
                  <option key={quarter} value={quarter}>
                    {quarter}
                  </option>
                ))}
              </Select>
            </>
          ) : null}
          {kind === "month" ? (
            <>
              <label htmlFor={`${id}-month`} className="sr-only">
                Month
              </label>
              <Select
                id={`${id}-month`}
                value={state.period.slice(5)}
                onChange={(event) =>
                  choosePeriod("month", year, event.target.value)
                }
                className="h-8 w-36 text-13"
              >
                {MONTHS.map((month, index) => {
                  const number = String(index + 1).padStart(2, "0");
                  return (
                    <option key={number} value={number}>
                      {month}
                    </option>
                  );
                })}
              </Select>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * The days an answer covers, in the words of the answer: "1 Nov 2026 –
 * 30 Nov 2026, 30 days; compared with 2 Oct 2026 – 31 Oct 2026".
 */
export function Coverage({
  view,
  className,
}: {
  view:
    | {
        from: AccountingDay;
        to: AccountingDay;
        days?: number;
        previous?: { from: AccountingDay; to: AccountingDay } | null;
      }
    | null
    | undefined;
  className?: string;
}) {
  if (!view) return null;
  return (
    <p className={className ?? "text-13 text-ink-muted tabular"}>
      {span(view)}
      {typeof view.days === "number"
        ? `, ${view.days} ${view.days === 1 ? "day" : "days"}`
        : ""}
      {view.previous
        ? `; compared with ${day(view.previous.from)} – ${day(view.previous.to)}`
        : ""}
    </p>
  );
}

/** What to show while a custom range is not complete. */
export const CUSTOM_RANGE_HINT =
  "Choose the first and the last day of the range. The first day must not come after the last.";
