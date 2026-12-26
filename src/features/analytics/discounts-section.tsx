"use client";

import Link from "next/link";
import { useState } from "react";
import { LineChart, type Series } from "@/components/data/charts";
import { DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/surface";
import { Segmented } from "@/features/legal/segmented";
import { valueText } from "@/features/discounts/rules";
import type {
  AnalyticsQuery,
  DiscountCodeFigures,
  DiscountPoint,
  DiscountType,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import { useNow } from "@/lib/hooks/use-now";
import { routes } from "@/lib/routes";
import {
  compactMoney,
  FigureTile,
  formatCount,
  formatPercent,
  KpiTile,
  Section,
} from "./kpi";
import { useAnalyticsDiscounts } from "./queries";
import { periodLabel } from "./range";

type Metric = "discountGiven" | "revenue" | "orders";

const METRIC_LABEL: Record<Metric, string> = {
  discountGiven: "Discount given",
  revenue: "Revenue",
  orders: "Orders",
};

/**
 * The code as it is today, from what the API says of it (`current`):
 * deleted, switched off, past its end, used up, or active.
 */
function CodeToday({ code }: { code: DiscountCodeFigures }) {
  const now = useNow();
  const today = code.current;
  if (today === null) return <Badge>Deleted</Badge>;
  if (!today.isActive) return <Badge>Switched off</Badge>;
  if (today.expiresAt && Date.parse(today.expiresAt) <= now.getTime()) {
    return <Badge>Expired</Badge>;
  }
  if (today.maxUses !== null && today.usedCount >= today.maxUses) {
    return <Badge>Used up</Badge>;
  }
  return <Badge tone="success">Active</Badge>;
}

const cell = "px-3 py-2 text-right whitespace-nowrap tabular";
const head = "px-3 py-2 text-right font-semibold";

function CodeRow({ code }: { code: DiscountCodeFigures }) {
  const can = useCan();
  return (
    <tr className="border-b border-line last:border-b-0">
      <th scope="row" className="py-2 pr-3 text-left font-normal">
        <span className="flex flex-col">
          {code.current !== null && can("discounts.read") ? (
            <Link
              href={routes.discount(code.codeId)}
              className="font-mono text-13 font-semibold text-link hover:underline"
            >
              {code.code}
            </Link>
          ) : (
            <span className="font-mono text-13 font-semibold text-ink">
              {code.code}
            </span>
          )}
          <span className="text-13 text-ink-subtle">
            {valueText({ type: code.type as DiscountType, value: code.value })}
          </span>
        </span>
      </th>
      <td className="px-3 py-2">
        <CodeToday code={code} />
      </td>
      <td className={cell}>{formatCount(code.orders)}</td>
      <td className={cell}>
        {formatMoney(code.discountGiven)}
        <span className="block text-13 text-ink-subtle">
          {formatPercent(code.share)} of all
        </span>
      </td>
      <td className={cell}>{formatMoney(code.revenue)}</td>
      <td className={cell}>{formatMoney(code.averageOrderValue)}</td>
      <td className={cell}>{formatPercent(code.discountRate)}</td>
      <td className={cell}>
        {formatCount(code.customers)}
        <span className="block text-13 text-ink-subtle">
          {formatCount(code.firstTimeBuyers)} first-time
        </span>
      </td>
      <td className="py-2 pl-3 text-right whitespace-nowrap">
        <DateTime value={code.lastUsedAt} short />
      </td>
    </tr>
  );
}

/**
 * What the discount codes did in the period (`GET /analytics/discounts`):
 * the paid orders a code took something off, against the period before; a
 * chart per bucket; and the codes, the most used first. A code for free
 * delivery takes nothing off the goods and is not counted. Every figure is
 * the API's.
 */
export function DiscountsSection({
  query,
  enabled,
}: {
  query: AnalyticsQuery;
  enabled: boolean;
}) {
  const discounts = useAnalyticsDiscounts(query, enabled);
  const [metric, setMetric] = useState<Metric>("discountGiven");
  const data = discounts.data;
  const money = metric !== "orders";

  const labels =
    data?.series.current.map((point) =>
      periodLabel(point.period, data.range.granularity),
    ) ?? [];
  const of = (points: DiscountPoint[]) => points.map((point) => point[metric]);
  const series: Series[] = data
    ? [
        {
          key: "current",
          label: METRIC_LABEL[metric],
          values: of(data.series.current),
          variant: "primary",
        },
        {
          key: "previous",
          label: "Previous period",
          values: of(data.series.previous),
          variant: "previous",
          pointLabels: data.series.previous.map((point) =>
            periodLabel(point.period, data.range.granularity),
          ),
        },
      ]
    : [];
  const summary = data?.summary;

  return (
    <Section
      title="Discount codes"
      description={
        data
          ? `${plural(data.totalCodes, "code")} used on paid orders. Codes for free delivery are not counted.`
          : "What the discount codes took off, and what was sold with them."
      }
      actions={
        <Segmented<Metric>
          label="Figure of the chart"
          value={metric}
          options={(Object.keys(METRIC_LABEL) as Metric[]).map((key) => ({
            value: key,
            label: METRIC_LABEL[key],
          }))}
          onChange={setMetric}
        />
      }
      loading={!data}
      refreshing={discounts.isPlaceholderData}
      error={discounts.error}
      onRetry={() => void discounts.refetch()}
      skeleton={
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 rounded-lg" />
          <Skeleton className="h-60 rounded-lg" />
        </div>
      }
    >
      {summary ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiTile
              label="Orders with a code"
              kpi={summary.orders}
              compact
              detail={`${formatPercent(summary.orderShare.value)} of all paid orders (before: ${formatPercent(summary.orderShare.previous)})`}
            />
            <KpiTile
              label="Discount given"
              kpi={summary.discountGiven}
              format={formatMoney}
              compact
              invert
            />
            <KpiTile
              label="Revenue with a code"
              kpi={summary.revenue}
              format={formatMoney}
              compact
            />
            <KpiTile
              label="Discount rate"
              kpi={summary.discountRate}
              format={formatPercent}
              compact
              invert
              detail="The discount, of the goods before the code"
            />
            <KpiTile
              label="Average order with a code"
              kpi={summary.averageOrderValue}
              format={formatMoney}
              compact
            />
            <KpiTile
              label="Average order without a code"
              kpi={summary.averageOrderValueWithoutCode}
              format={formatMoney}
              compact
            />
            <KpiTile
              label="Customers"
              kpi={summary.customers}
              compact
              detail={`${formatCount(summary.firstTimeBuyers.value)} first-time buyers (before: ${formatCount(summary.firstTimeBuyers.previous)})`}
            />
            <KpiTile
              label="Cancelled after payment"
              kpi={summary.cancelled}
              compact
              invert
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <FigureTile
              label="Abandoned checkouts with a code"
              value={formatCount(summary.abandonedCheckouts)}
              detail="Never paid, given up in the period"
            />
          </div>
        </>
      ) : null}

      <LineChart
        caption={`${METRIC_LABEL[metric]} of orders with a code per ${data?.range.granularity ?? "day"}`}
        labels={labels}
        series={series}
        format={money ? formatMoney : formatCount}
        formatTick={money ? compactMoney : formatCount}
      />

      {data && data.codes.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">
              The codes used in the period, the most used first
            </caption>
            <thead>
              <tr className="border-b border-line text-13 text-ink-muted">
                <th scope="col" className="py-2 pr-3 text-left font-semibold">
                  Code
                </th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">
                  Today
                </th>
                <th scope="col" className={head}>
                  Orders
                </th>
                <th scope="col" className={head}>
                  Discount given
                </th>
                <th scope="col" className={head}>
                  Revenue
                </th>
                <th scope="col" className={head}>
                  Average order
                </th>
                <th scope="col" className={head}>
                  Discount rate
                </th>
                <th scope="col" className={head}>
                  Customers
                </th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">
                  Last used
                </th>
              </tr>
            </thead>
            <tbody>
              {data.codes.map((code) => (
                <CodeRow key={code.codeId} code={code} />
              ))}
            </tbody>
          </table>
          {data.totalCodes > data.codes.length ? (
            <p className="pt-2 text-13 text-ink-subtle">
              The {data.codes.length} most used of{" "}
              {plural(data.totalCodes, "code")}.
            </p>
          ) : null}
        </div>
      ) : data ? (
        <p className="text-13 text-ink-muted">
          No paid order of this period used a discount code.
        </p>
      ) : null}
    </Section>
  );
}
