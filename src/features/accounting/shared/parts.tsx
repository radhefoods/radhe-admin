"use client";

import { Lock, Minus, TrendingDown, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert } from "@/components/ui/surface";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type { AccountingComparison, AccountingPercent } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { cents, percent } from "./format";

// The small parts every screen of Tax & Accounting is built from. None of
// them works a figure out: they print what the API answered.

/**
 * Said once on the dashboard and on the tax screens (the brief, "Texts").
 */
export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn("text-13 text-ink-muted", className)}>
      These figures are prepared for your tax adviser. They are not tax advice.
    </p>
  );
}

/** A closed month is locked: shown wherever a record or a figure belongs to one. */
export function ClosedLock({
  label = "Closed",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <Badge tone="neutral" className={className}>
      <Lock aria-hidden="true" className="size-3" />
      {label}
    </Badge>
  );
}

/** `409 ACCOUNTING_PERIOD_CLOSED`: the months the API names in its details. */
export function closedMonthsOf(error: unknown): string[] {
  if (!hasErrorCode(error, "ACCOUNTING_PERIOD_CLOSED")) return [];
  const months = (error.details as { months?: unknown } | undefined)?.months;
  return Array.isArray(months)
    ? months.filter((month): month is string => typeof month === "string")
    : [];
}

/**
 * The error of a change, said so that a closed month is named as what it
 * is (rule 7): "the month is closed", with the month when the API names it.
 */
export function ChangeError({
  error,
  className,
}: {
  error: unknown;
  className?: string;
}) {
  if (!error) return null;
  if (hasErrorCode(error, "ACCOUNTING_PERIOD_CLOSED")) {
    const months = closedMonthsOf(error);
    return (
      <Alert tone="danger" title="The month is closed" className={className}>
        {months.length > 0
          ? `${months.join(", ")} is closed and takes no change. `
          : "This belongs to a month that is closed and takes no change. "}
        Choose a day in an open month, or reopen the month in Monthly Accounting
        Closing.
      </Alert>
    );
  }
  return (
    <Alert tone="danger" className={className}>
      {describeError(error).message}
    </Alert>
  );
}

/**
 * What a part of a screen shows while its answer is on the way, when it
 * did not come, and once it is there. A refetch that fails in the
 * background keeps what is shown.
 */
export function Loaded<T>({
  query,
  label = "Loading",
  title = "This could not be loaded",
  className,
  children,
}: {
  query: {
    data: T | undefined;
    error: unknown;
    isPending: boolean;
    refetch: () => unknown;
  };
  label?: string;
  title?: string;
  className?: string;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) {
    return (
      <Alert
        tone="danger"
        title={title}
        className={className}
        actions={
          <Button onClick={() => void query.refetch()}>Try again</Button>
        }
      >
        {describeError(query.error).message}
      </Alert>
    );
  }
  return <LoadingBlock label={label} className={className} />;
}

/** The change against the span before, as the API states it; `null` is "nothing before". */
export function ChangeMark({
  change,
  invert = false,
  className,
}: {
  change: AccountingPercent | null;
  /** Up is bad news (costs, refunds). */
  invert?: boolean;
  className?: string;
}) {
  if (change === null) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 text-ink-subtle",
          className,
        )}
      >
        <Minus aria-hidden="true" className="size-3.5" />
        nothing before
      </span>
    );
  }
  const up = change > 0;
  const flat = change === 0;
  const good = flat ? null : invert ? !up : up;
  const Icon = flat ? Minus : up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-medium tabular",
        good === null
          ? "text-ink-subtle"
          : good
            ? "text-success-fg"
            : "text-danger-fg",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{up ? "Up" : flat ? "Unchanged" : "Down"}</span>
      {up ? "+" : ""}
      {percent(change)}
    </span>
  );
}

/**
 * One figure on a pane of glass. `value` is what the API answered, ready
 * formatted or as a `<Drill>` that opens its entries.
 */
export function Tile({
  label,
  value,
  detail,
  tone,
  compact = false,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  /** Under the value: the comparison, or what the figure is made of. */
  detail?: ReactNode;
  tone?: "attention" | "danger" | "success";
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      data-tone={tone}
      className={cn(
        "glow-tile glass-card flex min-w-0 flex-col gap-1.5 rounded-xl",
        compact ? "px-4 py-3.5" : "px-4.5 py-4",
        className,
      )}
    >
      <p className="truncate text-13 font-semibold text-ink-muted">{label}</p>
      <p
        className={cn(
          "font-display leading-none tabular",
          compact ? "text-xl" : "text-[1.65rem]",
          tone === "danger"
            ? "text-danger-fg"
            : tone === "attention"
              ? "text-gold"
              : tone === "success"
                ? "text-success-fg"
                : "text-ink",
        )}
      >
        {value}
      </p>
      {detail ? (
        <div className="flex flex-wrap items-baseline gap-x-2 text-13 text-ink-subtle">
          {detail}
        </div>
      ) : null}
    </div>
  );
}

/** A figure next to the same figure of the span before (`{ value, previous, change }`). */
export function ComparisonTile({
  label,
  figure,
  value,
  invert = false,
  compact = false,
}: {
  label: ReactNode;
  figure: AccountingComparison;
  /** In place of the formatted value: a `<Drill>` on `figure.value`. */
  value?: ReactNode;
  invert?: boolean;
  compact?: boolean;
}) {
  return (
    <Tile
      label={label}
      compact={compact}
      value={value ?? cents(figure.value)}
      detail={
        <>
          <ChangeMark change={figure.change} invert={invert} />
          <span>before: {cents(figure.previous)}</span>
        </>
      }
    />
  );
}

/** The grid the tiles of a screen stand in. */
export function Tiles({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Rows of a label and an amount, as a statement reads: a Profit & Loss, a
 * VAT settlement, the ladder of the Gewerbesteuer. A row can be a sum
 * (`strong`) or a part of the row above it (`indent`).
 */
export interface StatementRow {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  indent?: boolean;
  hint?: ReactNode;
}

export function Statement({
  rows,
  className,
}: {
  rows: readonly StatementRow[];
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "glass-inset divide-y divide-line overflow-hidden rounded-lg",
        className,
      )}
    >
      {rows.map((row, index) => (
        <div
          key={index}
          className={cn(
            "flex items-baseline justify-between gap-4 px-3.5 py-2.5",
            row.strong && "bg-sunken",
          )}
        >
          <dt
            className={cn(
              "min-w-0 text-13",
              row.strong ? "font-semibold text-ink" : "text-ink-muted",
              row.indent && "pl-4",
            )}
          >
            {row.label}
            {row.hint ? (
              <span className="block text-xs font-normal text-ink-subtle">
                {row.hint}
              </span>
            ) : null}
          </dt>
          <dd
            className={cn(
              "shrink-0 text-right text-ink tabular",
              row.strong ? "text-base font-semibold" : "text-sm",
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
