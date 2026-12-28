"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { RequirePermission } from "@/components/domain/permission";
import { Thumb } from "@/components/domain/values";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import {
  FigureTile,
  formatCount,
  formatPercent,
} from "@/features/analytics/kpi";
import {
  RANGE_PARAMS,
  customProblem,
  queryOf,
  spanText,
} from "@/features/analytics/range";
import { RangePicker } from "@/features/analytics/range-picker";
import { Segmented } from "@/features/legal/segmented";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  CART_CUSTOMER_TYPES,
  type CartAnalytics,
  type CartAnalyticsFigures,
  type CartCustomerType,
  type CartFigures,
  type CartProductRank,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format/money";
import { plural, translated } from "@/lib/format/names";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { CartInsightsSections } from "./cart-insights";
import { CUSTOMER_TYPE_LABEL, minutesText } from "./carts";
import { useCartAnalytics } from "./queries";
import { CartReminderSettingsSection } from "./reminder-settings";
import { ReminderFigures } from "./reminders";

const COUNT_TILES: {
  key: keyof CartFigures;
  label: string;
  tone?: "attention";
}[] = [
  { key: "total", label: "Total carts" },
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
  { key: "abandoned", label: "Abandoned", tone: "attention" },
  { key: "converted", label: "Converted" },
  { key: "recovered", label: "Recovered" },
];

function Tiles({ data }: { data: CartAnalytics }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {COUNT_TILES.map((tile) => (
          <FigureTile
            key={tile.key}
            label={tile.label}
            value={formatCount(data.counts[tile.key])}
            detail={`Worth ${formatMoney(data.value[tile.key])}`}
            tone={
              tile.tone && data.counts[tile.key] > 0 ? tile.tone : undefined
            }
          />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <FigureTile
          label="Conversion rate"
          value={formatPercent(data.conversionRate)}
          detail="Converted carts of all carts"
        />
        <FigureTile
          label="Abandonment rate"
          value={formatPercent(data.abandonmentRate)}
          detail="Carts that are abandoned now, of all carts"
        />
        <FigureTile
          label="Average cart value"
          value={formatMoney(data.averageCartValue)}
        />
        <FigureTile
          label="Recovered revenue"
          value={formatMoney(data.recoveredRevenue)}
          detail="Paid for carts that had been abandoned"
        />
      </div>
    </div>
  );
}

const cell = "px-3 py-2 text-right whitespace-nowrap tabular";
const head = "px-3 py-2 text-right font-semibold";

function TypeRow({
  label,
  figures,
}: {
  label: string;
  figures: CartAnalyticsFigures;
}) {
  const { counts } = figures;
  return (
    <tr className="border-b border-line last:border-b-0">
      <th
        scope="row"
        className="px-4 py-2 text-left font-medium text-ink sm:px-5"
      >
        {label}
      </th>
      <td className={cell}>{formatCount(counts.total)}</td>
      <td className={cell}>{formatCount(counts.active)}</td>
      <td className={cell}>{formatCount(counts.inactive)}</td>
      <td className={cell}>{formatCount(counts.abandoned)}</td>
      <td className={cell}>{formatCount(counts.converted)}</td>
      <td className={cell}>{formatCount(counts.recovered)}</td>
      <td className={cell}>{formatPercent(figures.conversionRate)}</td>
      <td className={cell}>{formatPercent(figures.abandonmentRate)}</td>
      <td className={cell}>{formatMoney(figures.averageCartValue)}</td>
      <td className={cn(cell, "pr-4 sm:pr-5")}>
        {formatMoney(figures.recoveredRevenue)}
      </td>
    </tr>
  );
}

function CustomerTypes({ data }: { data: CartAnalytics }) {
  return (
    <Card>
      <CardHeader
        title="Registered and guest"
        description="A guest is a visitor, or a customer who ordered without an account."
      />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">
            The carts of registered customers and of guests
          </caption>
          <thead>
            <tr className="border-b border-line text-13 text-ink-muted">
              <th
                scope="col"
                className="px-4 py-2 text-left font-semibold sm:px-5"
              >
                Customer
              </th>
              <th scope="col" className={head}>
                Carts
              </th>
              <th scope="col" className={head}>
                Active
              </th>
              <th scope="col" className={head}>
                Inactive
              </th>
              <th scope="col" className={head}>
                Abandoned
              </th>
              <th scope="col" className={head}>
                Converted
              </th>
              <th scope="col" className={head}>
                Recovered
              </th>
              <th scope="col" className={head}>
                Conversion
              </th>
              <th scope="col" className={head}>
                Abandonment
              </th>
              <th scope="col" className={head}>
                Average value
              </th>
              <th scope="col" className={cn(head, "pr-4 sm:pr-5")}>
                Recovered revenue
              </th>
            </tr>
          </thead>
          <tbody>
            {CART_CUSTOMER_TYPES.map((type) => (
              <TypeRow
                key={type}
                label={CUSTOMER_TYPE_LABEL[type]}
                figures={data.customerTypes[type]}
              />
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Ranking({
  title,
  description,
  rows,
  empty,
}: {
  title: string;
  description: string;
  rows: CartProductRank[];
  empty: string;
}) {
  const can = useCan();
  return (
    <Card>
      <CardHeader title={title} description={description} />
      {rows.length === 0 ? (
        <CardBody>
          <p className="text-13 text-ink-muted">{empty}</p>
        </CardBody>
      ) : (
        <ol className="divide-y divide-line">
          {rows.map((row, index) => {
            const name = translated(row.name);
            return (
              <li
                key={row.productId}
                className="grid grid-cols-[1.5rem_2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2 sm:px-5"
              >
                <span className="text-13 text-ink-subtle tabular">
                  {index + 1}
                </span>
                <Thumb src={row.image?.sizes.small.url} size={36} />
                <span className="flex min-w-0 flex-col">
                  {name && can("catalog.read") ? (
                    <Link
                      href={routes.product(row.productId)}
                      className="truncate text-sm font-semibold text-link hover:underline"
                    >
                      {name}
                    </Link>
                  ) : name ? (
                    <span className="truncate text-sm font-semibold text-ink">
                      {name}
                    </span>
                  ) : (
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-semibold text-ink-muted">
                        Deleted product
                      </span>
                      <Badge>No longer in the catalogue</Badge>
                    </span>
                  )}
                  {row.brand ? (
                    <span className="truncate text-13 text-ink-subtle">
                      {row.brand}
                    </span>
                  ) : null}
                </span>
                <span className="flex flex-col items-end">
                  <span className="text-sm font-medium text-ink tabular">
                    {plural(row.units, "pack")}
                  </span>
                  <span className="text-13 text-ink-subtle tabular">
                    {plural(row.carts, "cart")}
                    {typeof row.times === "number"
                      ? `, ${row.times.toLocaleString("en")} ${row.times === 1 ? "time" : "times"}`
                      : ""}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

type TypeChoice = CartCustomerType | "all";

/**
 * The figures of the carts created in a period (`GET /shopping-carts/analytics`),
 * by what the carts count as now, the reminder emails queued in it
 * (`reminders`), and below them the same carts by what is known of their
 * visit (`insights`). Every count, value and rate is the API's. The page
 * asks again every 30 seconds, and with the button. Its last section,
 * "Abandoned Cart Reminders", holds the settings of the reminder emails,
 * which do not depend on the period.
 */
export function CartAnalyticsView() {
  return (
    <RequirePermission permission="carts.read">
      <CartAnalyticsPage />
    </RequirePermission>
  );
}

function CartAnalyticsPage() {
  const [state, setState] = useUrlState({
    ...RANGE_PARAMS,
    customerType: param.oneOf(CART_CUSTOMER_TYPES),
  });
  const range = {
    range: state.range,
    from: state.from,
    to: state.to,
    granularity: undefined,
  };
  const problem = customProblem(range);
  const analytics = useCartAnalytics(
    { ...queryOf(range), customerType: state.customerType },
    problem === null,
  );
  const data = analytics.data;
  const refused =
    analytics.error && hasErrorCode(analytics.error, "ANALYTICS_RANGE_INVALID");

  return (
    <>
      <PageHeader
        title="Cart Analytics"
        description={
          data
            ? `Carts created ${data.range.from === data.range.to ? "on" : "from"} ${spanText(data.range.from, data.range.to)}, by what they count as now.`
            : "The carts created in a period, by what they count as now."
        }
        actions={
          <>
            <Segmented<TypeChoice>
              label="Customer type"
              value={state.customerType ?? "all"}
              options={[
                { value: "all", label: "All" },
                ...CART_CUSTOMER_TYPES.map((type) => ({
                  value: type,
                  label: CUSTOMER_TYPE_LABEL[type],
                })),
              ]}
              onChange={(value) =>
                setState({
                  customerType: value === "all" ? undefined : value,
                })
              }
            />
            <RangePicker
              state={range}
              days={null}
              onChange={(changes) =>
                setState(
                  // A preset leaves the typed days behind.
                  changes.range && changes.range !== "custom"
                    ? { ...changes, from: "", to: "" }
                    : changes,
                )
              }
            />
            <Button
              icon={<RefreshCw />}
              loading={analytics.isRefetching}
              onClick={() => void analytics.refetch()}
            >
              Refresh
            </Button>
          </>
        }
      />
      <PageBody className="gap-4">
        {problem ? (
          <Alert tone="info" title="Choose the period">
            {problem}
          </Alert>
        ) : refused ? (
          <Alert tone="danger" title="The API refused this period">
            {describeError(analytics.error).message}
          </Alert>
        ) : !data ? (
          analytics.error ? (
            <Alert
              tone="danger"
              title="The figures could not be loaded"
              actions={
                <Button onClick={() => void analytics.refetch()}>
                  Try again
                </Button>
              }
            >
              {describeError(analytics.error).message}
            </Alert>
          ) : (
            <div className="flex flex-col gap-3" aria-busy="true">
              <span className="sr-only" role="status">
                Loading the figures
              </span>
              <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
                {COUNT_TILES.map((tile) => (
                  <Skeleton key={tile.key} className="h-24 rounded-xl" />
                ))}
              </div>
              <Skeleton className="h-40 rounded-xl" />
            </div>
          )
        ) : (
          <div
            className={cn(
              "flex flex-col gap-4",
              analytics.isPlaceholderData && "opacity-60 transition-opacity",
            )}
            aria-busy={analytics.isPlaceholderData}
          >
            <Tiles data={data} />
            <CustomerTypes data={data} />
            <ReminderFigures figures={data.reminders} />
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Ranking
                title="Most added to a cart"
                description="By packs added."
                rows={data.products.added}
                empty="Nothing was added to a cart of this period."
              />
              <Ranking
                title="Most removed from a cart"
                description="By packs taken out again."
                rows={data.products.removed}
                empty="Nothing was removed from a cart of this period."
              />
              <Ranking
                title="Most abandoned"
                description="What lies in the carts that are abandoned now."
                rows={data.products.abandoned}
                empty="No cart of this period is abandoned."
              />
              <Ranking
                title="Most purchased"
                description="What was in the carts that were paid."
                rows={data.products.purchased}
                empty="No cart of this period was paid."
              />
            </div>
            <CartInsightsSections
              insights={data.insights}
              timeZone={data.range.timeZone}
            />
            <p className="text-13 text-ink-subtle">
              Counted with the periods of the settings: a cart is inactive after{" "}
              {minutesText(data.periods.inactiveAfterMinutes)}, abandoned after{" "}
              {plural(data.periods.abandonedAfterHours, "hour")}, and its record
              is deleted {plural(data.periods.retentionDays, "day")} after its
              last change.
            </p>
          </div>
        )}
        <CartReminderSettingsSection />
      </PageBody>
    </>
  );
}
