"use client";

import { Badge } from "@/components/ui/badge";
import type { BillingVatFigures } from "@/lib/api/types";
import { Amount } from "../parts";
import { FigureTable, type FigureColumn } from "../blocks";
import { useBilling } from "../use-billing";

/**
 * Where a period stands, from what the API answers: filed, overdue, over
 * and waiting for its return, or still running.
 */
export function PeriodStateBadge({
  filedAt,
  overdue,
  complete,
}: {
  filedAt: string | null;
  overdue: boolean;
  complete: boolean;
}) {
  const { t } = useBilling();
  const s = t.vat.periodState;
  if (filedAt !== null) return <Badge tone="success">{s.filed}</Badge>;
  if (overdue) return <Badge tone="danger">{s.overdue}</Badge>;
  if (complete) return <Badge tone="attention">{s.toFile}</Badge>;
  return <Badge tone="neutral">{s.running}</Badge>;
}

type Line = BillingVatFigures["lines"][number];

/**
 * The figures of a return as the form asks for them: the lines by
 * Kennzahl with the base in whole euros and the tax, then the three sums
 * and what is to be paid. A value the API leaves out stays empty.
 */
export function VatFigures({
  figures,
  caption,
}: {
  figures: BillingVatFigures;
  caption: string;
}) {
  const { t, f, language } = useBilling();
  const v = t.vat;
  const columns: FigureColumn<Line>[] = [
    {
      key: "code",
      header: v.code,
      cell: (line) =>
        line.code === "-" ? (
          <span title={v.noCode}>
            <span aria-hidden="true">-</span>
            <span className="sr-only">{v.noCode}</span>
          </span>
        ) : (
          <span className="font-semibold text-ink tabular">{line.code}</span>
        ),
      className: "w-px whitespace-nowrap",
    },
    {
      key: "label",
      header: v.what,
      cell: (line) => line.label[language],
    },
    {
      key: "base",
      header: v.base,
      align: "right",
      cell: (line) =>
        line.baseEuro === undefined ? null : f.euros(line.baseEuro),
    },
    {
      key: "tax",
      header: v.tax,
      align: "right",
      cell: (line) => (line.tax === undefined ? null : f.money(line.tax)),
    },
  ];
  const sums: [string, number][] = [
    [v.outputTax, figures.outputTax],
    [v.selfAssessedTax, figures.selfAssessedTax],
    [v.inputTax, figures.inputTax],
  ];
  return (
    <div className="flex flex-col gap-3">
      <FigureTable
        caption={caption}
        columns={columns}
        rows={figures.lines}
        rowKey={(line, index) => `${line.code}-${index}`}
        empty={v.noLines}
      />
      <div className="glass-inset rounded-lg">
        <dl className="divide-y divide-line">
          {sums.map(([label, value]) => (
            <div
              key={label}
              className="flex items-baseline justify-between gap-4 px-3 py-2"
            >
              <dt className="text-13 text-ink-muted">{label}</dt>
              <dd>
                <Amount
                  value={value}
                  className="text-sm font-semibold text-ink"
                />
              </dd>
            </div>
          ))}
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-3">
            <dt className="flex flex-col">
              <span className="text-sm font-semibold text-ink">
                {v.payable}
              </span>
              <span className="text-xs text-ink-subtle">{v.payableHint}</span>
            </dt>
            <dd>
              <Amount
                value={figures.payable}
                className="font-display text-2xl text-ink"
              />
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
