"use client";

import { ScrollX } from "@/components/ui/scroll-x";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import type {
  AccountingAnalysisPoint,
  AccountingDashboardAnalysis,
  Cents,
} from "@/lib/api/types";
import { cents, day } from "../shared/format";

// The developments of the span (38, `analysis` of `GET dashboard`): one row
// per day up to 31 days, per month beyond, as the API cut them. A plain
// table: every amount is printed as answered, nothing is added up.

const COLUMNS: ReadonlyArray<{
  label: string;
  value: (point: AccountingAnalysisPoint) => Cents;
}> = [
  { label: "Revenue", value: (point) => point.revenue },
  { label: "Cost of goods", value: (point) => point.costOfGoods },
  { label: "Operating expenses", value: (point) => point.operatingExpenses },
  { label: "Profit", value: (point) => point.profit },
  { label: "Marketing", value: (point) => point.marketing },
  { label: "Delivery costs", value: (point) => point.deliveryCosts },
  { label: "Supplier costs", value: (point) => point.supplierCosts },
  { label: "Umsatzsteuer", value: (point) => point.outputVat },
  { label: "Vorsteuer", value: (point) => point.inputVat },
  { label: "Money in", value: (point) => point.cashIn },
  { label: "Money out", value: (point) => point.cashOut },
];

export function AnalysisCard({
  analysis,
}: {
  analysis: AccountingDashboardAnalysis;
}) {
  const byDay = analysis.bucket === "day";
  const caption = byDay ? "The figures per day" : "The figures per month";
  return (
    <Card>
      <CardHeader
        title="Developments"
        description={
          byDay
            ? "Per day. Only days with a figure are listed."
            : "Per month. Only months with a figure are listed."
        }
      />
      <CardBody>
        {analysis.series.length === 0 ? (
          <p className="text-13 text-ink-muted">
            Nothing is booked in these days.
          </p>
        ) : (
          <ScrollX label={caption}>
            <table className="w-full min-w-[76rem] text-13">
              <caption className="sr-only">{caption}</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                  <th scope="col" className="py-2 pr-3">
                    {byDay ? "Day" : "Month"}
                  </th>
                  {COLUMNS.map((column) => (
                    <th
                      key={column.label}
                      scope="col"
                      className="py-2 pr-3 text-right last:pr-0"
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {analysis.series.map((point) => (
                  <tr key={point.key}>
                    <th
                      scope="row"
                      className="py-2 pr-3 text-left font-normal whitespace-nowrap text-ink tabular"
                    >
                      {byDay ? day(point.key) : point.key}
                    </th>
                    {COLUMNS.map((column) => (
                      <td
                        key={column.label}
                        className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular last:pr-0"
                      >
                        {cents(column.value(point))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
        )}
      </CardBody>
    </Card>
  );
}
