"use client";

import { ShoppingCart as CartIcon } from "lucide-react";
import Link from "next/link";
import type { Route } from "next";
import type { ReactNode } from "react";
import { BarChart } from "@/components/data/charts";
import {
  Card,
  CardBody,
  CardHeader,
  EmptyState,
} from "@/components/ui/surface";
import {
  FigureTile,
  formatCount,
  formatPercent,
} from "@/features/analytics/kpi";
import type {
  CartDiscountCodeRow,
  CartFunnelStep,
  CartInsightRow,
  CartInsights,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format/money";
import { plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import {
  BROWSER_LABEL,
  CART_LANGUAGE_LABEL,
  CUSTOMER_KIND_LABEL,
  DISCOUNT_OUTCOME_LABEL,
  FREE_DELIVERY_LABEL,
  NOT_KNOWN,
  OS_LABEL,
  SOURCE_LABEL,
  STEP_LABEL,
  YES_NO_LABEL,
  durationText,
  hourLabel,
  kindLabel,
  timeBandLabel,
  valueBandLabel,
  weekdayLabel,
} from "./carts";
import { DeviceLabel } from "./visit";

// The analysis of the visit (`insights` of `GET /shopping-carts/analytics`,
// since 2026-12-27): the same carts as the tiles, by what their record
// knows of the visit. Every count, value, share and rate is the API's. The
// panel works out two things only, both for the eye: the loss between two
// steps of the funnel (100 minus `fromPrevious`, as the brief asks), and
// how long a bar is drawn.

const cell = "px-3 py-2 text-right whitespace-nowrap tabular";
const head = "px-3 py-2 text-right font-semibold";

/** A bar as long as its part of the longest; a value above zero is always visible. */
function Bar({
  value,
  max,
  muted = false,
  className,
}: {
  value: number;
  max: number;
  muted?: boolean;
  className?: string;
}) {
  const width = max <= 0 ? 0 : Math.max(value > 0 ? 1 : 0, (value / max) * 100);
  return (
    <span
      aria-hidden="true"
      className={cn("block overflow-hidden rounded-sm bg-sunken", className)}
    >
      <span
        className="block h-full rounded-sm transition-[width] duration-500 ease-out"
        style={{
          width: `${Math.min(100, width)}%`,
          background: muted ? "var(--neutral-dot)" : "var(--accent)",
        }}
      />
    </span>
  );
}

/** "−55 %": what was lost since the step before. */
function lossOf(step: CartFunnelStep, before: CartFunnelStep | undefined) {
  if (step.fromPrevious === null || !before || before.carts === 0) return null;
  return Math.round((100 - step.fromPrevious) * 10) / 10;
}

function FunnelCard({ funnel }: { funnel: CartFunnelStep[] }) {
  return (
    <Card>
      <CardHeader
        title="Funnel"
        description="How far the carts came. Every step counts the carts that reached it, so a paid cart is in all four."
      />
      <CardBody>
        <ol
          aria-label="The carts by the step they reached"
          className="flex flex-col"
        >
          {funnel.map((step, index) => {
            const loss = lossOf(step, funnel[index - 1]);
            return (
              <li key={step.step} className="flex flex-col">
                {loss !== null ? (
                  <p className="py-1 pl-24 text-13 font-medium text-danger-fg tabular sm:pl-28">
                    <span aria-hidden="true">−{formatPercent(loss)}</span>
                    <span className="sr-only">
                      {formatPercent(loss)} of the carts were lost before this
                      step
                    </span>
                  </p>
                ) : index > 0 ? (
                  <span className="h-2" />
                ) : null}
                <div className="flex items-center gap-3 text-13">
                  <span className="w-20 shrink-0 font-medium text-ink sm:w-24">
                    {kindLabel(STEP_LABEL, step.step)}
                  </span>
                  <Bar
                    value={step.share}
                    max={100}
                    className="h-6 min-w-0 flex-1"
                  />
                  <span className="w-32 shrink-0 text-right text-ink-muted tabular">
                    <span className="font-medium text-ink">
                      {plural(step.carts, "cart")}
                    </span>{" "}
                    · {formatPercent(step.share)}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-13 text-ink-subtle">
          The percentage next to a step is its part of all carts; the red figure
          between two steps is what was lost on the way. A cart can reach the
          payment without a recorded checkout page: it counts in the checkout
          too.
        </p>
      </CardBody>
    </Card>
  );
}

/** `unknown` goes last, whatever the API's order is otherwise. */
function unknownLast<T extends { key: string }>(rows: T[]): T[] {
  return [
    ...rows.filter((row) => row.key !== "unknown"),
    ...rows.filter((row) => row.key === "unknown"),
  ];
}

function Breakdown<T extends CartInsightRow>({
  title,
  description,
  rows,
  label,
  first,
  empty,
  named = false,
}: {
  title: string;
  description?: string;
  rows: T[];
  /** The word for a row. */
  label: (row: T) => ReactNode;
  /** The header of the first column. */
  first: string;
  empty: string;
  /** The keys are names of the shop's own (campaigns): none of them stands for "not known". */
  named?: boolean;
}) {
  const ordered = named ? rows : unknownLast(rows);
  const most = Math.max(0, ...rows.map((row) => row.carts));
  return (
    <Card>
      <CardHeader title={title} description={description} />
      {ordered.length === 0 ? (
        <CardBody>
          <p className="text-13 text-ink-muted">{empty}</p>
        </CardBody>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-13">
            <caption className="sr-only">
              Carts by {title.toLowerCase()}
            </caption>
            <thead>
              <tr className="border-b border-line text-ink-muted">
                <th
                  scope="col"
                  className="px-4 py-2 text-left font-semibold sm:px-5"
                >
                  {first}
                </th>
                <th scope="col" className={head}>
                  Carts
                </th>
                <th scope="col" className={head}>
                  Conversion
                </th>
                <th scope="col" className={head}>
                  Abandonment
                </th>
                <th scope="col" className={cn(head, "pr-4 sm:pr-5")}>
                  Value
                </th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((row) => {
                const unknown = !named && row.key === "unknown";
                return (
                  <tr
                    key={row.key}
                    className={cn(
                      "border-b border-line last:border-b-0",
                      unknown && "text-ink-subtle",
                    )}
                  >
                    <th
                      scope="row"
                      className={cn(
                        "px-4 py-2 text-left font-medium sm:px-5",
                        unknown ? "text-ink-subtle" : "text-ink",
                      )}
                    >
                      <span className="flex min-w-24 flex-col gap-1">
                        <span className="break-words">
                          {unknown ? NOT_KNOWN : label(row)}
                        </span>
                        <Bar
                          value={row.carts}
                          max={most}
                          muted={unknown}
                          className="h-1"
                        />
                      </span>
                    </th>
                    <td className={cell}>{formatCount(row.carts)}</td>
                    <td className={cell}>
                      {formatPercent(row.conversionRate)}
                    </td>
                    <td className={cell}>
                      {formatPercent(row.abandonmentRate)}
                    </td>
                    <td className={cn(cell, "pr-4 sm:pr-5")}>
                      {formatMoney(row.value)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function DiscountCodes({ codes }: { codes: CartDiscountCodeRow[] }) {
  const can = useCan();
  const linked = can("discounts.read");
  return (
    <Card>
      <CardHeader
        title="Discount codes"
        description="The codes that were tried in a cart of this period, the most carts first."
      />
      {codes.length === 0 ? (
        <CardBody>
          <p className="text-13 text-ink-muted">
            No discount code was tried in a cart of this period.
          </p>
        </CardBody>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-13">
            <caption className="sr-only">
              The discount codes tried in the carts of the period
            </caption>
            <thead>
              <tr className="border-b border-line text-ink-muted">
                <th
                  scope="col"
                  className="px-4 py-2 text-left font-semibold sm:px-5"
                >
                  Code
                </th>
                <th scope="col" className={head}>
                  Carts
                </th>
                <th scope="col" className={head}>
                  Accepted
                </th>
                <th scope="col" className={head}>
                  Refused
                </th>
                <th scope="col" className={cn(head, "pr-4 sm:pr-5")}>
                  Converted
                </th>
              </tr>
            </thead>
            <tbody>
              {codes.map((row) => (
                <tr
                  key={row.code}
                  className="border-b border-line last:border-b-0"
                >
                  <th
                    scope="row"
                    className="px-4 py-2 text-left font-normal sm:px-5"
                  >
                    {linked ? (
                      // The answer names the code, not its id: the link opens
                      // the list of codes, searched for this one.
                      <Link
                        href={
                          `${routes.discounts}?q=${encodeURIComponent(row.code)}` as Route
                        }
                        className="font-mono font-semibold text-link hover:underline"
                      >
                        {row.code}
                      </Link>
                    ) : (
                      <span className="font-mono font-semibold text-ink">
                        {row.code}
                      </span>
                    )}
                  </th>
                  <td className={cell}>{formatCount(row.carts)}</td>
                  <td className={cell}>{formatCount(row.accepted)}</td>
                  <td className={cell}>{formatCount(row.refused)}</td>
                  <td className={cn(cell, "pr-4 sm:pr-5")}>
                    {formatCount(row.converted)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Clock({
  title,
  caption,
  labels,
  rows,
  note,
}: {
  title: string;
  caption: string;
  labels: string[];
  rows: { carts: number; converted: number }[];
  note?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-13 font-semibold text-ink">{title}</h3>
      <BarChart
        caption={caption}
        labels={labels}
        series={[
          {
            key: "carts",
            label: "Carts begun",
            values: rows.map((row) => row.carts),
            variant: "primary",
          },
          {
            key: "converted",
            label: "Of them converted",
            values: rows.map((row) => row.converted),
            variant: "secondary",
          },
        ]}
        format={formatCount}
      />
      {note ? <p className="text-13 text-ink-subtle">{note}</p> : null}
    </div>
  );
}

function WhenCard({
  insights,
  timeZone,
}: {
  insights: CartInsights;
  timeZone: string;
}) {
  return (
    <Card>
      <CardHeader
        title="When carts are begun"
        description="The bars are the carts begun; how many of them were paid stands in the tooltip of a bar."
      />
      <CardBody className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Clock
          title="By weekday"
          caption="Carts begun per weekday"
          labels={insights.weekdays.map((row) => weekdayLabel(row.weekday))}
          rows={insights.weekdays}
        />
        <Clock
          title="By hour"
          caption="Carts begun per hour of the day"
          labels={insights.hours.map((row) => hourLabel(row.hour))}
          rows={insights.hours}
          note={`The hours are the time of the shop (${timeZone}).`}
        />
      </CardBody>
    </Card>
  );
}

function TimeToBuyCard({
  timeToBuy,
}: {
  timeToBuy: CartInsights["timeToBuy"];
}) {
  const most = Math.max(0, ...timeToBuy.bands.map((band) => band.carts));
  return (
    <Card>
      <CardHeader
        title="Time to buy"
        description="Of the converted carts: from the first product to the payment."
      />
      <CardBody className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <FigureTile
          label="Average time to buy"
          value={
            timeToBuy.carts === 0 ? "—" : durationText(timeToBuy.averageMinutes)
          }
          detail={
            timeToBuy.carts === 0
              ? "No cart of this period was paid."
              : `Of ${plural(timeToBuy.carts, "converted cart")}`
          }
        />
        <ul
          aria-label="Converted carts by the time they took"
          className="flex flex-col gap-2"
        >
          {timeToBuy.bands.map((band) => (
            <li key={band.key} className="flex items-center gap-3 text-13">
              <span className="w-28 shrink-0 text-ink-muted">
                {timeBandLabel(band)}
              </span>
              <Bar
                value={band.carts}
                max={most}
                className="h-5 min-w-0 flex-1"
              />
              <span className="w-16 shrink-0 text-right font-medium text-ink tabular">
                {plural(band.carts, "cart")}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

/**
 * The analysis of the visit below the tiles and the rankings of the Cart
 * Analytics page. A period without a cart shows the empty state once.
 */
export function CartInsightsSections({
  insights,
  timeZone,
}: {
  insights: CartInsights;
  /** The time zone the API counted the weekdays and hours in. */
  timeZone: string;
}) {
  const carts = insights.funnel[0]?.carts ?? 0;
  if (carts === 0) {
    return (
      <Card>
        <CardHeader
          title="The visit"
          description="Device, source, steps and times of the carts of the period."
        />
        <CardBody>
          <EmptyState icon={<CartIcon />} title="No cart in this period">
            Once a cart is begun in the period, its device, its source and how
            far it came are counted here.
          </EmptyState>
        </CardBody>
      </Card>
    );
  }

  const none = "No cart of this period.";
  return (
    <>
      <FunnelCard funnel={insights.funnel} />
      <p className="text-13 text-ink-muted">
        <span className="font-semibold text-ink">{NOT_KNOWN}:</span> carts
        recorded before 27 December 2026, and for the source: visitors who did
        not allow analytics.
      </p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Breakdown
          title="Device"
          description="The kind of device the cart was begun on."
          first="Device"
          rows={insights.devices}
          label={(row) => <DeviceLabel device={row.key} />}
          empty={none}
        />
        <Breakdown
          title="Operating system"
          first="Operating system"
          rows={insights.operatingSystems}
          label={(row) => kindLabel(OS_LABEL, row.key)}
          empty={none}
        />
        <Breakdown
          title="Browser"
          first="Browser"
          rows={insights.browsers}
          label={(row) => kindLabel(BROWSER_LABEL, row.key)}
          empty={none}
        />
        <Breakdown
          title="Language"
          description="The language of the shop the cart was begun in."
          first="Language"
          rows={insights.languages}
          label={(row) => kindLabel(CART_LANGUAGE_LABEL, row.key)}
          empty={none}
        />
        <Breakdown
          title="Source"
          description="Where the visit came from."
          first="Source"
          rows={insights.sources}
          label={(row) => kindLabel(SOURCE_LABEL, row.key)}
          empty={none}
        />
        <Breakdown
          title="Campaign"
          description="By the campaign of a tagged link."
          first="Campaign"
          rows={insights.campaigns}
          // A campaign is named by the shop's own links: shown as it is.
          label={(row) => row.key}
          named
          empty="No cart of this period came through a link with a campaign."
        />
        <Breakdown
          title="Customer"
          description="New and returning accounts, and guests."
          first="Customer"
          rows={insights.customers}
          label={(row) => kindLabel(CUSTOMER_KIND_LABEL, row.key)}
          empty={none}
        />
        <Breakdown
          title="Cart value"
          first="Value of the cart"
          rows={insights.valueBands}
          label={(row) => valueBandLabel(row)}
          empty={none}
        />
        <Breakdown
          title="Free delivery"
          description="Whether the goods reached the value from which delivery is free."
          first="Free delivery"
          rows={insights.freeDelivery}
          label={(row) => kindLabel(FREE_DELIVERY_LABEL, row.key)}
          empty={none}
        />
        <Breakdown
          title="Sold-out contact"
          description="Whether a pack size of the cart was found sold out."
          first="Sold out"
          rows={insights.stockIssue}
          label={(row) => kindLabel(YES_NO_LABEL, row.key)}
          empty={none}
        />
        <Breakdown
          title="Discount code"
          description="By the code the cart holds now: one that applies, the last one refused, or none."
          first="Code"
          rows={insights.discounts}
          label={(row) => kindLabel(DISCOUNT_OUTCOME_LABEL, row.key)}
          empty={none}
        />
        <DiscountCodes codes={insights.discountCodes} />
      </div>
      <WhenCard insights={insights} timeZone={timeZone} />
      <TimeToBuyCard timeToBuy={insights.timeToBuy} />
    </>
  );
}
