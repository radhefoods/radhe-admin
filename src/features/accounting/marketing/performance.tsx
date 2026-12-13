"use client";

import type { ReactNode } from "react";
import {
  cents,
  count,
  percent,
  ratio,
} from "@/features/accounting/shared/format";
import { Statement } from "@/features/accounting/shared/parts";
import type { AccountingMarketingPerformance } from "@/lib/api/types";

// What a campaign, a channel or all campaigns brought in and what that
// cost (38, section 12). Every figure is the API's: the contribution and
// the four ratios are answered ready, and a ratio with nothing to divide
// by is `null`, which reads as a dash.

/** How the orders came to count: by a discount code, or assigned by hand. */
export function attributionText(attribution: {
  discountCode: number;
  manual: number;
}): string {
  return `${count(attribution.discountCode)} by discount code · ${count(attribution.manual)} by hand`;
}

/** A performance block as a statement, for one campaign or for all together. */
export function PerformanceStatement({
  performance,
  spend,
  className,
}: {
  performance: AccountingMarketingPerformance;
  /** In place of the formatted spending: a `<Drill>` on it. */
  spend?: ReactNode;
  className?: string;
}) {
  return (
    <Statement
      className={className}
      rows={[
        {
          label: "Spending",
          value: spend ?? cents(performance.spend),
          hint: "Without recoverable VAT",
        },
        {
          label: "Orders",
          value: count(performance.orders),
          hint: attributionText(performance.attribution),
        },
        {
          label: "New customers",
          value: count(performance.newCustomers),
          hint: "Customers whose first paid order it was",
        },
        {
          label: "Net revenue",
          value: cents(performance.revenue),
          hint: "Of the orders that count, as they ended",
        },
        {
          label: "Product costs",
          value: cents(performance.productCosts),
          indent: true,
        },
        {
          label: "Delivery costs",
          value: cents(performance.deliveryCosts),
          indent: true,
        },
        {
          label: "Other costs",
          value: cents(performance.otherCosts),
          indent: true,
          hint: "Packaging, payment fees and other costs of the orders",
        },
        {
          label: "Contribution",
          value: cents(performance.contribution),
          strong: true,
          hint: "Revenue less the costs of the orders, less the spending",
        },
        {
          label: "ROAS",
          value: ratio(performance.roas),
          hint: "Revenue by spending",
        },
        {
          label: "Cost per order",
          value: cents(performance.costPerOrder),
        },
        {
          label: "Acquisition cost",
          value: cents(performance.customerAcquisitionCost),
          hint: "Per new customer",
        },
        {
          label: "ROI",
          value: percent(performance.roi),
          hint: "Contribution by spending",
        },
      ]}
    />
  );
}

const PERFORMANCE_COLUMNS = [
  "Spending",
  "Orders",
  "New customers",
  "Net revenue",
  "Product costs",
  "Delivery costs",
  "Other costs",
  "Contribution",
  "ROAS",
  "Cost per order",
  "Acquisition cost",
  "ROI",
] as const;

/** The header cells of the twelve figures, for a table with a row per channel or campaign. */
export function PerformanceHeads() {
  return (
    <>
      {PERFORMANCE_COLUMNS.map((label) => (
        <th
          key={label}
          scope="col"
          className="py-2 pr-3 text-right whitespace-nowrap"
        >
          {label}
        </th>
      ))}
    </>
  );
}

const CELL = "py-2 pr-3 text-right whitespace-nowrap tabular";

/** The twelve figures of one row, in the order of `PerformanceHeads`. */
export function PerformanceCells({
  performance,
  spend,
}: {
  performance: AccountingMarketingPerformance;
  /** In place of the formatted spending: a `<Drill>` on it. */
  spend?: ReactNode;
}) {
  return (
    <>
      <td className={CELL}>{spend ?? cents(performance.spend)}</td>
      <td className={CELL}>
        {count(performance.orders)}
        <span className="block text-xs text-ink-subtle">
          {attributionText(performance.attribution)}
        </span>
      </td>
      <td className={CELL}>{count(performance.newCustomers)}</td>
      <td className={CELL}>{cents(performance.revenue)}</td>
      <td className={CELL}>{cents(performance.productCosts)}</td>
      <td className={CELL}>{cents(performance.deliveryCosts)}</td>
      <td className={CELL}>{cents(performance.otherCosts)}</td>
      <td className={CELL}>{cents(performance.contribution)}</td>
      <td className={CELL}>{ratio(performance.roas)}</td>
      <td className={CELL}>{cents(performance.costPerOrder)}</td>
      <td className={CELL}>{cents(performance.customerAcquisitionCost)}</td>
      <td className={CELL}>{percent(performance.roi)}</td>
    </>
  );
}
