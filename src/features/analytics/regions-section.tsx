"use client";

import { useState } from "react";
import { BarChart } from "@/components/data/charts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/surface";
import type { AnalyticsQuery, RegionRow } from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import {
  compactMoney,
  FigureTile,
  formatCount,
  formatPercent,
  Section,
} from "./kpi";
import { useAnalyticsRegions } from "./queries";

/** How many areas the table asks for: ten, and fifty after "Show more" (the API's most). */
const FEW = 10;
const MANY = 50;

/**
 * "60xxx" for an area, "6xxxx" for a zone: the digits the API counted by,
 * and the country when it is not Germany. The API gives no name of a region,
 * and the panel adds none.
 */
export function postcodeLabel(
  row: Pick<RegionRow, "country" | "postcode">,
  hidden: "xxx" | "xxxx",
): string {
  const digits = row.postcode ? `${row.postcode}${hidden}` : "No postcode";
  return row.country && row.country !== "DE"
    ? `${row.country} ${digits}`
    : digits;
}

const cell = "px-3 py-2 text-right whitespace-nowrap tabular";
const head = "px-3 py-2 text-right font-semibold";

function AreaRow({ area }: { area: RegionRow }) {
  return (
    <tr className="border-b border-line last:border-b-0">
      <th
        scope="row"
        className="py-2 pr-3 text-left font-semibold whitespace-nowrap text-ink tabular"
      >
        {postcodeLabel(area, "xxx")}
      </th>
      <td className="px-3 py-2 text-left text-ink-muted">
        {area.cities.length > 0 ? (
          <ul className="flex flex-wrap gap-x-2">
            {area.cities.map((city, index) => (
              <li key={`${city.name}-${index}`}>
                <span className="text-ink">{city.name || "No town"}</span>{" "}
                <span className="tabular">({formatCount(city.orders)})</span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-ink-subtle">—</span>
        )}
      </td>
      <td className={cell}>{formatCount(area.orders)}</td>
      <td className="px-3 py-2">
        <span className="flex min-w-36 flex-col gap-1">
          <span className="flex items-baseline justify-between gap-3 tabular">
            <span className="text-ink">{formatMoney(area.revenue)}</span>
            <span className="text-13 text-ink-subtle">
              {formatPercent(area.share)}
            </span>
          </span>
          <span
            aria-hidden="true"
            className="block h-1.5 overflow-hidden rounded-full bg-sunken"
          >
            <span
              className="block h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
              style={{ width: `${Math.min(100, Math.max(0, area.share))}%` }}
            />
          </span>
        </span>
      </td>
      <td className={cell}>{formatCount(area.customers)}</td>
      <td className="py-2 pl-3 text-right whitespace-nowrap tabular">
        {formatMoney(area.averageOrderValue)}
      </td>
    </tr>
  );
}

/**
 * Where the orders go (`GET /analytics/regions`, since 2026-12-27): the
 * orders paid in the period by the delivery address they were sent to, by
 * postcode area (two digits) and zone (one digit). Every figure is the
 * API's; the panel shows the digits and the towns, no names and no map.
 */
export function RegionsSection({
  query,
  enabled,
}: {
  query: AnalyticsQuery;
  enabled: boolean;
}) {
  const [limit, setLimit] = useState(FEW);
  const regions = useAnalyticsRegions(query, limit, enabled);
  const data = regions.data;
  const more = data ? data.areaCount > data.areas.length : false;

  return (
    <Section
      title="Where the orders go"
      description="The delivery addresses of the orders paid in the period, by the first digits of the postcode. No IP address and no location of a visitor is behind these figures."
      loading={!data}
      refreshing={regions.isPlaceholderData}
      error={regions.error}
      onRetry={() => void regions.refetch()}
      skeleton={
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-20 rounded-lg" />
            ))}
          </div>
          <Skeleton className="h-48 rounded-lg" />
        </div>
      }
    >
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <FigureTile label="Orders" value={formatCount(data.orders)} />
            <FigureTile
              label="Revenue"
              value={formatMoney(data.revenue)}
              detail="Paid for these orders; refunds are not taken off"
            />
            <FigureTile label="Customers" value={formatCount(data.customers)} />
            <FigureTile
              label="Postcode areas with an order"
              value={formatCount(data.areaCount)}
            />
          </div>

          {data.areas.length === 0 ? (
            <p className="text-13 text-ink-muted">
              No paid order in this period.
            </p>
          ) : (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,2fr)]">
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-13 font-semibold text-ink">
                  Postcode areas by revenue
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">
                      The postcode areas the orders went to, the highest revenue
                      first
                    </caption>
                    <thead>
                      <tr className="border-b border-line text-13 text-ink-muted">
                        <th
                          scope="col"
                          className="py-2 pr-3 text-left font-semibold"
                        >
                          Postcode area
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-2 text-left font-semibold"
                        >
                          Towns (orders)
                        </th>
                        <th scope="col" className={head}>
                          Orders
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-2 text-left font-semibold"
                        >
                          Revenue and share
                        </th>
                        <th scope="col" className={head}>
                          Customers
                        </th>
                        <th
                          scope="col"
                          className="py-2 pl-3 text-right font-semibold"
                        >
                          Average order
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.areas.map((area) => (
                        <AreaRow
                          key={`${area.country}:${area.postcode}`}
                          area={area}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {more && limit < MANY ? (
                    <Button onClick={() => setLimit(MANY)}>Show more</Button>
                  ) : limit > FEW ? (
                    <Button onClick={() => setLimit(FEW)}>
                      Show the first {FEW}
                    </Button>
                  ) : null}
                  {more ? (
                    <p className="text-13 text-ink-subtle">
                      The {data.areas.length} areas with the highest revenue of{" "}
                      {plural(data.areaCount, "area")} with an order.
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-13 font-semibold text-ink">
                  Revenue by postcode zone
                </h3>
                <BarChart
                  caption="Revenue by the first digit of the postcode"
                  labels={data.zones.map((zone) => postcodeLabel(zone, "xxxx"))}
                  series={[
                    {
                      key: "revenue",
                      label: "Revenue",
                      values: data.zones.map((zone) => zone.revenue),
                      variant: "primary",
                    },
                  ]}
                  format={formatMoney}
                  formatTick={compactMoney}
                />
                <p className="text-13 text-ink-subtle">
                  A zone is the first digit of the postcode; the highest revenue
                  first.
                </p>
              </div>
            </div>
          )}
        </>
      ) : null}
    </Section>
  );
}
