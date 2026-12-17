"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useId, type ReactNode } from "react";
import { controlClass } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import { BILLING_LIMITS } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import type { Param } from "@/lib/hooks/use-url-state";

// The blocks the pages of Billing & Accounting share: a tile, a plain
// table of figures, a day and a year in the filters. They show what they are given: nothing
// is added up here.

// --- The address ----------------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day in the address (`from=2026-01-01`); anything else counts as not set. */
export function dayParam(): Param<string> {
  return {
    parse: (raw) => (raw !== null && DAY.test(raw) ? raw : ""),
    serialize: (value) => (DAY.test(value) ? value : null),
  };
}

/** A year in the address; left out, the API answers this year. */
export function yearParam(): Param<number | undefined> {
  return {
    parse: (raw) => {
      const year = Number(raw);
      return raw !== null &&
        Number.isInteger(year) &&
        year >= BILLING_LIMITS.yearMin &&
        year <= BILLING_LIMITS.yearMax
        ? year
        : undefined;
    },
    serialize: (value) => (value === undefined ? null : String(value)),
  };
}

// --- Filters ----------------------------------------------------------------------

/** A day of a filter, with its label in front. */
export function DayFilter({
  label,
  value,
  onChange,
  min,
  max,
  className,
}: {
  label: string;
  /** `YYYY-MM-DD`, or empty. */
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <label htmlFor={id} className="text-13 font-medium text-ink-muted">
        {label}
      </label>
      <input
        id={id}
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        className={cn(controlClass, "h-ctl w-auto px-2 text-13 tabular")}
      />
    </div>
  );
}

/** The year a page shows, with a step back and forward. */
export function YearSwitch({
  year,
  onChange,
  label,
  previousLabel,
  nextLabel,
}: {
  /** The year the API answered; `undefined` while it loads. */
  year: number | undefined;
  onChange: (year: number) => void;
  /** "Year", for a screen reader. */
  label: string;
  previousLabel: string;
  nextLabel: string;
}) {
  const step =
    "flex size-ctl items-center justify-center rounded-ctl text-ink-muted transition-colors hover:bg-ink/7 hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      <button
        type="button"
        aria-label={previousLabel}
        disabled={year === undefined || year <= BILLING_LIMITS.yearMin}
        onClick={() => year !== undefined && onChange(year - 1)}
        className={step}
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
      </button>
      <span
        aria-live="polite"
        className="min-w-12 text-center text-sm font-semibold text-ink tabular"
      >
        {year ?? "…"}
      </span>
      <button
        type="button"
        aria-label={nextLabel}
        disabled={year === undefined || year >= BILLING_LIMITS.yearMax}
        onClick={() => year !== undefined && onChange(year + 1)}
        className={step}
      >
        <ChevronRight aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

// --- Figures ----------------------------------------------------------------------

/** One figure of an answer with its name. */
export function Tile({
  label,
  value,
  detail,
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  tone?: "attention" | "danger";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "glass-card flex min-w-0 flex-col gap-1.5 rounded-xl px-4 py-3.5",
        className,
      )}
    >
      <p className="truncate text-13 font-semibold text-ink-muted">{label}</p>
      <p
        className={cn(
          "font-display text-xl leading-none tabular",
          tone === "danger"
            ? "text-danger-fg"
            : tone === "attention"
              ? "text-gold"
              : "text-ink",
        )}
      >
        {value}
      </p>
      {detail ? <p className="text-13 text-ink-subtle">{detail}</p> : null}
    </div>
  );
}

/** Tiles next to each other; one column on a phone. */
export function Tiles({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface FigureColumn<T> {
  key: string;
  header: ReactNode;
  align?: "left" | "right";
  cell: (row: T, index: number) => ReactNode;
  /** The cell of the row under the rows (a total the API answered). */
  foot?: ReactNode;
  className?: string;
}

const headClass =
  "border-b border-line bg-sunken px-3 py-2 text-xs font-semibold whitespace-nowrap text-ink-muted";
const cellClass = "border-b border-line px-3 py-2 align-top";

/**
 * A short table of figures that is not a list of the API (the lines of a
 * return, the series of numbers, the rows of a report). Too wide for the
 * screen, it scrolls inside its own box.
 */
export function FigureTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
  className,
}: {
  /** What the table lists, for a screen reader. */
  caption: string;
  columns: FigureColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  /** Said instead of the rows when there are none. */
  empty?: ReactNode;
  className?: string;
}) {
  const hasFoot = columns.some((column) => column.foot !== undefined);
  return (
    <ScrollX
      label={caption}
      className={cn("glass-inset rounded-lg", className)}
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  headClass,
                  column.align === "right" ? "text-right" : "text-left",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && empty !== undefined ? (
            <tr>
              <td
                colSpan={columns.length}
                className={cn(cellClass, "text-13 text-ink-muted")}
              >
                {empty}
              </td>
            </tr>
          ) : null}
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    cellClass,
                    column.align === "right" && "text-right tabular",
                    column.className,
                  )}
                >
                  {column.cell(row, index)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {hasFoot ? (
          <tfoot>
            <tr>
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    "px-3 py-2 font-semibold text-ink",
                    column.align === "right" && "text-right tabular",
                  )}
                >
                  {column.foot}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </ScrollX>
  );
}
