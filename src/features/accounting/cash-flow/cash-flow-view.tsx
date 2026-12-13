"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { ScrollX } from "@/components/ui/scroll-x";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingCashFlow,
  AccountingCashFlowDay,
  AccountingForecast,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { AccountBalances, PositionSection } from "../dashboard/position";
import { AccountingPage } from "../shared/access";
import { cents, day, readable } from "../shared/format";
import {
  Loaded,
  Statement,
  Tile,
  Tiles,
  type StatementRow,
} from "../shared/parts";
import {
  Coverage,
  CUSTOM_RANGE_HINT,
  SpanFilter,
  useSpan,
} from "../shared/span";

// Cash Flow (38, section 13): actual money on the business accounts and of
// Stripe, as `GET cash-flow` answers it. The figures come from the money
// movements, not from the entries of the books, so no amount here opens a
// list of entries. `previous` holds the figures of the span before and not
// its days: the days of that span are not printed, and no change is worked
// out against it.

function MoneyIn({ data }: { data: AccountingCashFlow }) {
  const rows: StatementRow[] = [
    {
      label: "Customer payments",
      value: cents(data.inflows.customerPayments),
    },
    {
      label: "Tax refunds",
      hint: "Paid back by the tax office",
      value: cents(data.inflows.taxRefunds),
    },
    {
      label: "Owner contributions",
      value: cents(data.inflows.ownerContributions),
    },
    { label: "Other", value: cents(data.inflows.other) },
    {
      label: "Not assigned",
      hint: "Money in that no document says what it is for",
      value: cents(data.inflows.unassigned),
    },
    { label: "Money in", value: cents(data.inflows.total), strong: true },
  ];
  return (
    <Card>
      <CardHeader title="Money in" description="By what it was." />
      <CardBody>
        <Statement rows={rows} />
      </CardBody>
    </Card>
  );
}

function MoneyOut({ data }: { data: AccountingCashFlow }) {
  const rows: StatementRow[] = [
    // What was paid of documents, by the category of each: data of the settings.
    ...data.outflows.byCategory.map((category): StatementRow => ({
      label: category.name,
      hint: readable(category.classification),
      value: cents(category.amount),
    })),
    { label: "Refunds", value: cents(data.outflows.refunds) },
    {
      label: "Tax payments",
      hint: "Paid to the tax office",
      value: cents(data.outflows.taxPayments),
    },
    {
      label: "Owner withdrawals",
      value: cents(data.outflows.ownerWithdrawals),
    },
    { label: "Other", value: cents(data.outflows.other) },
    {
      label: "Not assigned",
      hint: "Money out that no document says what it is for",
      value: cents(data.outflows.unassigned),
    },
    { label: "Money out", value: cents(data.outflows.total), strong: true },
  ];
  return (
    <Card>
      <CardHeader
        title="Money out"
        description="What was paid of documents by category, then everything else by what it was."
      />
      <CardBody>
        <Statement rows={rows} />
      </CardBody>
    </Card>
  );
}

function Balance({ data }: { data: AccountingCashFlow }) {
  const rows: StatementRow[] = [
    { label: "Opening balance", value: cents(data.opening) },
    { label: "Money in", value: cents(data.inflows.total), indent: true },
    { label: "Money out", value: cents(data.outflows.total), indent: true },
    { label: "Net cash flow", value: cents(data.net), strong: true },
    { label: "Closing balance", value: cents(data.closing), strong: true },
    {
      label: "Not explained",
      hint: "Anything but zero means that a movement is missing",
      value: cents(data.unexplained),
    },
  ];
  return (
    <Card>
      <CardHeader
        title="From the opening to the closing balance"
        description="The business accounts together; a private account is never among them."
      />
      <CardBody className="flex flex-col gap-4">
        <Statement rows={rows} />
        <div className="flex flex-col gap-2">
          <p className="text-13 font-medium text-ink">
            The accounts at the end of these days
          </p>
          <AccountBalances
            accounts={data.accounts}
            caption="The business accounts at the end of these days"
          />
        </div>
      </CardBody>
    </Card>
  );
}

function ByDay({ days }: { days: AccountingCashFlowDay[] }) {
  return (
    <Card>
      <CardHeader
        title="Per day"
        description="Only days with movements are listed."
      />
      <CardBody>
        {days.length === 0 ? (
          <p className="text-13 text-ink-muted">
            No money moved in these days.
          </p>
        ) : (
          <ScrollX label="Money in and out per day">
            <table className="w-full min-w-[30rem] text-13">
              <caption className="sr-only">Money in and out per day</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                  <th scope="col" className="py-2 pr-3">
                    Day
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Money in
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Money out
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Net
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {days.map((row) => (
                  <tr key={row.date}>
                    <th
                      scope="row"
                      className="py-2 pr-3 text-left font-normal whitespace-nowrap text-ink tabular"
                    >
                      {day(row.date)}
                    </th>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                      {cents(row.in)}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                      {cents(row.out)}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap text-ink tabular">
                      {cents(row.net)}
                    </td>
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

/** Expected, not actual: the API marks it as a forecast, and so does the screen. */
function Forecast({ forecast }: { forecast: AccountingForecast }) {
  return (
    <Card>
      <CardHeader
        title="Forecast"
        description={`An estimate as of ${day(forecast.asOf)}, whatever the date filter says. It knows the open documents and the taxes that are due, not the sales to come.`}
        actions={
          <Badge tone="attention" dot={false}>
            Estimate
          </Badge>
        }
      />
      <CardBody className="flex flex-col gap-4">
        <Statement
          rows={[
            {
              label: "Funds available now",
              value: cents(forecast.start),
              strong: true,
            },
          ]}
        />
        {forecast.horizons.length === 0 ? (
          <p className="text-13 text-ink-muted">
            The forecast has no horizon to show.
          </p>
        ) : (
          <ScrollX label="The forecast of the funds">
            <table className="w-full min-w-[56rem] text-13">
              <caption className="sr-only">
                The forecast of the funds, an estimate
              </caption>
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                  <th scope="col" className="py-2 pr-3">
                    Horizon
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Receivables
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Payouts
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Expected in
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Bills
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Taxes
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Expected out
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Projected funds
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {forecast.horizons.map((horizon) => (
                  <tr key={horizon.days} className="align-top">
                    <th
                      scope="row"
                      className="py-2 pr-3 text-left font-normal whitespace-nowrap text-ink"
                    >
                      {plural(horizon.days, "day")}
                      <span className="block text-xs text-ink-subtle tabular">
                        until {day(horizon.until)}
                      </span>
                    </th>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                      {cents(horizon.expectedIn.receivables)}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                      {cents(horizon.expectedIn.payouts)}
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold whitespace-nowrap text-ink tabular">
                      {cents(horizon.expectedIn.total)}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                      {cents(horizon.expectedOut.bills)}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                      {cents(horizon.expectedOut.taxes)}
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold whitespace-nowrap text-ink tabular">
                      {cents(horizon.expectedOut.total)}
                    </td>
                    <td className="py-2 text-right font-semibold whitespace-nowrap text-ink tabular">
                      {cents(horizon.projected)}
                    </td>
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

function Figures({
  data,
  stale,
}: {
  data: AccountingCashFlow;
  /** The answer of the filter before is still shown while the new one is on the way. */
  stale: boolean;
}) {
  return (
    <div
      aria-busy={stale}
      className={cn(
        "flex flex-col gap-6",
        stale && "opacity-60 transition-opacity",
      )}
    >
      {/* The answer names its own days; the days of the span before are not answered here. */}
      <Coverage view={{ from: data.from, to: data.to, days: data.days }} />
      <Tiles className="xl:grid-cols-5">
        <Tile compact label="Opening balance" value={cents(data.opening)} />
        <Tile
          compact
          label="Money in"
          value={cents(data.inflows.total)}
          detail={<span>before: {cents(data.previous.inflows)}</span>}
        />
        <Tile
          compact
          label="Money out"
          value={cents(data.outflows.total)}
          detail={<span>before: {cents(data.previous.outflows)}</span>}
        />
        <Tile
          compact
          label="Net cash flow"
          value={cents(data.net)}
          detail={<span>before: {cents(data.previous.net)}</span>}
          {...(data.net < 0 ? { tone: "danger" as const } : {})}
        />
        <Tile compact label="Closing balance" value={cents(data.closing)} />
      </Tiles>
      {data.unexplained !== 0 ? (
        <Alert tone="warning" title="Movements are missing">
          {cents(data.unexplained)} of the way from the opening to the closing
          balance is not explained by the movements of these days. Look for a
          movement that was not entered in{" "}
          <Link href={routes.accountingPayments}>Payments & Transactions</Link>.
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-2">
        <MoneyIn data={data} />
        <MoneyOut data={data} />
      </div>
      <Balance data={data} />
      <ByDay days={data.byDay} />
      <PositionSection position={data.position} />
      <Forecast forecast={data.forecast} />
    </div>
  );
}

function CashFlow() {
  const span = useSpan({ periods: true });
  const query = span.query;
  const cashFlow = useQuery({
    queryKey: queryKeys.accounting.part("cash-flow", query),
    queryFn: ({ signal }) => api.accounting.cashFlow(query ?? {}, signal),
    enabled: query !== null,
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Cash Flow"
        description="Actual money in and out of the business accounts and of Stripe. An invoice that is not paid is no cash flow."
      />
      <PageBody>
        <SpanFilter span={span} />
        {query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <Loaded
            query={cashFlow}
            label="Loading the cash flow"
            title="The cash flow could not be loaded"
          >
            {(data) => (
              <Figures data={data} stale={cashFlow.isPlaceholderData} />
            )}
          </Loaded>
        )}
      </PageBody>
    </>
  );
}

/** Cash Flow: the money that moved in a span, where the business stands, and a forecast. */
export function CashFlowView() {
  return (
    <AccountingPage>
      <CashFlow />
    </AccountingPage>
  );
}
