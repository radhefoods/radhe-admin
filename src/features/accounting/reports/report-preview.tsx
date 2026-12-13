"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollX } from "@/components/ui/scroll-x";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingReportColumn,
  AccountingReportColumnType,
  AccountingReportInfo,
  AccountingReportRow,
  AccountingReportTable,
  AccountingSpanQuery,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import {
  DASH,
  cents,
  count,
  day,
  moment,
  percent,
  rate,
} from "../shared/format";
import { Loaded } from "../shared/parts";
import { Coverage } from "../shared/span";

// One report on the screen (38, section 16): `GET reports/{id}` answers
// tables, and every table is drawn by its own `columns`. The panel knows
// no report by name and works out no cell: a cell is printed by the kind
// of its column, `null` is a dash, a total row stands only where the
// answer carries one.

/**
 * One report under the days of the date filter. Not asked while no report
 * is chosen or a custom range is not complete.
 */
export function useReportPreview(
  id: string | null,
  span: AccountingSpanQuery | null,
) {
  return useQuery({
    queryKey: queryKeys.accounting.part("report", { id, ...(span ?? {}) }),
    queryFn: ({ signal }) =>
      api.accounting.reports.preview(id ?? "", span ?? {}, signal),
    enabled: id !== null && span !== null,
  });
}

export type ReportPreviewQuery = ReturnType<typeof useReportPreview>;

/**
 * "Preliminary" or "Final", as the answer states it (`preliminary`): the
 * figures are final once every month of the days is closed. Never decided
 * here.
 */
export function FigureState({ preliminary }: { preliminary: boolean }) {
  return (
    <Badge tone={preliminary ? "attention" : "success"}>
      {preliminary ? "Preliminary" : "Final"}
    </Badge>
  );
}

const COLUMN_TYPES: readonly string[] = [
  "text",
  "money",
  "number",
  "percent",
  "rate",
  "date",
] satisfies readonly AccountingReportColumnType[];

/** Amounts and counts stand right, as everywhere in the panel. */
const RIGHT: ReadonlySet<string> = new Set([
  "money",
  "number",
  "percent",
  "rate",
]);

/**
 * The kind of one cell. A row of a two-column table may carry `valueType`,
 * which then counts for its `value` cell; otherwise the column says it,
 * and a column without a type is text.
 */
function kindOf(
  column: AccountingReportColumn,
  row: AccountingReportRow,
): string {
  const own = row.valueType;
  if (
    column.key === "value" &&
    typeof own === "string" &&
    COLUMN_TYPES.includes(own)
  ) {
    return own;
  }
  return column.type ?? "text";
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}T/;

/** A cell as it is read: the value of the API in the shared format of its kind. */
function cellText(value: unknown, kind: string): string {
  if (value === null || value === undefined || value === "") return DASH;
  if (typeof value === "string") {
    // Words in a column of days (a "Total") stay words.
    if (kind === "date") {
      if (DAY.test(value)) return day(value);
      if (MOMENT.test(value)) return moment(value);
    }
    return value;
  }
  if (typeof value === "number") {
    switch (kind) {
      case "money":
        return cents(value);
      case "rate":
        return rate(value);
      case "percent":
        return percent(value);
      case "number":
        return count(value);
      default:
        return String(value);
    }
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return DASH;
}

/** How many rows of a table are drawn at once; the rest follows on a click. */
const ROWS_STEP = 200;

function widthOf(columns: number): string {
  if (columns > 7) return "min-w-[64rem]";
  if (columns > 4) return "min-w-[48rem]";
  if (columns > 2) return "min-w-[32rem]";
  return "";
}

/** One table of a report, by its columns. */
function ReportTableView({ table }: { table: AccountingReportTable }) {
  const [shown, setShown] = useState(ROWS_STEP);
  const rows = table.rows.slice(0, shown);
  const columns = table.columns;
  const totals = table.totals;

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-13 font-semibold text-ink">{table.title}</h3>
      {columns.length === 0 ? (
        <p className="text-13 text-ink-muted">This table has no columns.</p>
      ) : (
        <ScrollX label={table.title} className="glass-inset rounded-lg">
          <table className={cn("w-full text-13", widthOf(columns.length))}>
            <caption className="sr-only">{table.title}</caption>
            <thead>
              <tr className="border-b border-line">
                {columns.map((column, index) => (
                  <th
                    key={`${column.key}-${index}`}
                    scope="col"
                    className={cn(
                      "px-3 py-2 text-xs font-medium text-ink-subtle",
                      RIGHT.has(column.type ?? "text")
                        ? "text-right"
                        : "text-left",
                    )}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-3 py-3 text-ink-muted"
                  >
                    No rows.
                  </td>
                </tr>
              ) : (
                rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="align-top">
                    {columns.map((column, index) => {
                      const kind = kindOf(column, row);
                      return (
                        <td
                          key={`${column.key}-${index}`}
                          className={cn(
                            "px-3 py-2 text-ink",
                            RIGHT.has(column.type ?? "text")
                              ? "text-right whitespace-nowrap tabular"
                              : kind === "date"
                                ? "whitespace-nowrap tabular"
                                : "",
                          )}
                        >
                          {cellText(row[column.key], kind)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
            {totals ? (
              <tfoot>
                <tr className="border-t border-line-strong bg-sunken font-semibold">
                  {columns.map((column, index) => {
                    const value = totals[column.key];
                    return (
                      <td
                        key={`${column.key}-${index}`}
                        className={cn(
                          "px-3 py-2 text-ink",
                          RIGHT.has(column.type ?? "text")
                            ? "text-right whitespace-nowrap tabular"
                            : "",
                        )}
                      >
                        {/* A total row names only the columns it has a total for. */}
                        {value === undefined
                          ? ""
                          : cellText(value, kindOf(column, totals))}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </ScrollX>
      )}
      {table.rows.length > shown ? (
        <div className="flex flex-wrap items-center gap-3 text-13 text-ink-muted">
          <p className="tabular" aria-live="polite">
            Showing {count(rows.length)} of {count(table.rows.length)} rows
          </p>
          <Button
            size="sm"
            onClick={() => setShown((current) => current + ROWS_STEP)}
          >
            Show more rows
          </Button>
        </div>
      ) : null}
      {table.truncated ? (
        <Alert tone="info">
          This table has more rows than the {count(table.rows.length)} sent for
          the screen. The export holds all of them.
        </Alert>
      ) : null}
      {table.note ? (
        <p className="text-13 text-ink-muted">{table.note}</p>
      ) : null}
    </section>
  );
}

/** The preview of one report: its tables under the days the answer names. */
export function ReportPreview({
  report,
  query,
  onClose,
}: {
  /** The report as the list names it, until the answer is there. */
  report: AccountingReportInfo;
  query: ReportPreviewQuery;
  onClose: () => void;
}) {
  // The preview opens under a long list: bring it into view.
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    frame.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  return (
    <div ref={frame} className="scroll-mt-4">
      <Card>
        <CardHeader
          title={`Preview: ${query.data?.title ?? report.title}`}
          description={report.description}
          actions={
            <>
              {query.data ? (
                <FigureState preliminary={query.data.preliminary} />
              ) : null}
              <Button variant="ghost" size="sm" onClick={onClose}>
                Close preview
              </Button>
            </>
          }
        />
        <CardBody className="flex flex-col gap-6">
          <Loaded
            query={query}
            label="Loading the report"
            title="The report could not be loaded"
          >
            {(data) => (
              <>
                <Coverage
                  view={{ from: data.from, to: data.to, days: data.days }}
                />
                {data.tables.length === 0 ? (
                  <p className="text-13 text-ink-muted">
                    This report has no table for these days.
                  </p>
                ) : (
                  data.tables.map((table, index) => (
                    <ReportTableView
                      key={`${table.title}-${index}`}
                      table={table}
                    />
                  ))
                )}
              </>
            )}
          </Loaded>
        </CardBody>
      </Card>
    </div>
  );
}
