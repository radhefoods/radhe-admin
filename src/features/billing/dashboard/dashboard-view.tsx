"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { LineChart } from "@/components/data/charts";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import {
  BILLING_SEGMENTS,
  type BillingDashboard,
  type BillingDashboardQuery,
  type BillingThreshold,
  type BillingWarning,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { DayFilter, Tile, dayParam } from "../blocks";
import { Amount, RecordState } from "../parts";
import { useBilling } from "../use-billing";

export function useBillingDashboard(query: BillingDashboardQuery) {
  return useQuery({
    queryKey: queryKeys.billing.dashboard(query),
    queryFn: ({ signal }) => api.billing.dashboard(query, signal),
    placeholderData: keepPreviousData,
  });
}

/** A warning of the API as a banner: its sentence from the contract and where it is dealt with. */
function Warning({ warning }: { warning: BillingWarning }) {
  const { t, f } = useBilling();
  const w = t.errors.warning;
  const d = t.dashboard;
  let text: string;
  let tone: "warning" | "danger" = "warning";
  let link: { href: Route; label: string } | null = null;

  switch (warning.code) {
    case "turnover_threshold":
    case "oss_threshold":
      text = w[warning.code](
        f.number(warning.details.percent),
        f.money(warning.details.limit),
      );
      if (warning.details.state === "exceeded") tone = "danger";
      link = { href: routes.billingReports, label: d.openReports };
      break;
    case "vat_return_due":
    case "vat_return_overdue":
      text = w[warning.code](
        warning.details.period,
        f.day(warning.details.dueDate),
      );
      if (warning.code === "vat_return_overdue") tone = "danger";
      link = {
        href: routes.billingVatReturn(warning.details.period),
        label: d.openVatReturn,
      };
      break;
    case "company_details_missing":
      text = w.company_details_missing(
        warning.details.missing
          .map((detail) => t.errors.companyDetail[detail] ?? detail)
          .join(", "),
      );
      link = { href: routes.settingsCompany, label: d.openCompany };
      break;
    case "bank_details_missing":
      text = w.bank_details_missing;
      link = { href: routes.billingSettings, label: d.openSettings };
      break;
    case "archive_not_configured":
      text = w.archive_not_configured;
      break;
    default:
      // A warning a newer API names: its code, readable.
      text = String((warning as { code: string }).code).replace(/_/g, " ");
  }

  return (
    <Alert
      tone={tone}
      actions={
        link ? (
          <Button asChild size="sm">
            <Link href={link.href}>{link.label}</Link>
          </Button>
        ) : null
      }
    >
      {text}
    </Alert>
  );
}

const THRESHOLD_TONE = {
  ok: "success",
  warning: "attention",
  exceeded: "danger",
} as const;

/** A figure of the year against its limit. The share is the API's; the bar only draws it. */
function Threshold({
  label,
  threshold,
  note,
}: {
  label: string;
  threshold: BillingThreshold;
  note?: string | null;
}) {
  const { t, f } = useBilling();
  const d = t.dashboard;
  const width = Math.min(100, Math.max(0, threshold.percent));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-13 font-medium text-ink">{label}</span>
        <Badge tone={THRESHOLD_TONE[threshold.state]}>
          {d.thresholdState[threshold.state]}
        </Badge>
      </div>
      <div
        aria-hidden="true"
        className="h-1.5 overflow-hidden rounded-full bg-sunken"
      >
        <div
          className={cn(
            "h-full rounded-full",
            threshold.state === "exceeded"
              ? "bg-danger-dot"
              : threshold.state === "warning"
                ? "bg-attention-dot"
                : "bg-accent",
          )}
          style={{ width: `${width}%` }}
        />
      </div>
      <p className="text-13 text-ink-muted tabular">
        {d.thresholdOf(
          f.money(threshold.value),
          f.money(threshold.limit),
          f.number(threshold.percent),
        )}
      </p>
      {note ? <p className="text-xs text-ink-subtle">{note}</p> : null}
    </div>
  );
}

function Figures({ data }: { data: BillingDashboard }) {
  const { t, f } = useBilling();
  const d = t.dashboard;
  // The period whose return is not filed yet comes first; else the running one.
  const due = data.vat.due;
  const vat = due ?? data.vat.current;
  const unpaidHref = `${routes.billingDocuments}?kind=invoice&payment=open${
    data.segment === "all" ? "" : `&customerType=${data.segment}`
  }` as Route;

  return (
    <>
      {data.warnings.length > 0 ? (
        <section aria-label={d.warnings} className="flex flex-col gap-2">
          {data.warnings.map((warning, index) => (
            // The API sends each code once; the place keeps two apart all the same.
            <Warning key={`${warning.code}:${index}`} warning={warning} />
          ))}
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Tile
          label={d.income}
          value={f.money(data.income.total)}
          detail={d.incomeDetail(
            f.money(data.income.sales),
            f.money(data.income.other),
          )}
        />
        <Tile
          label={d.expenses}
          value={f.money(data.expenses.total)}
          detail={d.expensesDetail(
            f.money(data.expenses.entries),
            f.money(data.expenses.paymentFees),
          )}
        />
        <Tile
          label={d.profit}
          value={f.money(data.profit)}
          detail={d.profitDetail}
          tone={data.profit < 0 ? "danger" : undefined}
        />
        <Tile
          label={due ? d.vatDue(vat.period) : d.vatCurrent(vat.period)}
          value={f.money(vat.payable)}
          tone={due?.overdue ? "danger" : due ? "attention" : undefined}
          detail={
            <>
              {due?.overdue
                ? d.vatOverdue(f.day(vat.dueDate))
                : d.vatDueOn(f.day(vat.dueDate))}
              {vat.payable < 0 ? `. ${d.vatRefund}` : ""}{" "}
              <Link
                href={routes.billingVatReturn(vat.period)}
                className="font-semibold text-link hover:underline"
              >
                {d.openVatReturn}
              </Link>
            </>
          }
        />
        <Tile
          className="sm:col-span-2 xl:col-span-1"
          label={d.unpaid}
          value={f.money(data.unpaid.amount)}
          tone={data.unpaid.overdueCount > 0 ? "attention" : undefined}
          detail={
            <>
              {d.unpaidDetail(data.unpaid.count)}
              {data.unpaid.overdueCount > 0
                ? `, ${d.unpaidOverdue(
                    data.unpaid.overdueCount,
                    f.money(data.unpaid.overdueAmount),
                  )}`
                : ""}{" "}
              <Link
                href={unpaidHref}
                className="font-semibold text-link hover:underline"
              >
                {d.showUnpaid}
              </Link>
            </>
          }
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="min-w-0">
          <CardHeader
            title={d.chart}
            description={d.rangeOf(f.day(data.from), f.day(data.to))}
          />
          <CardBody className="flex flex-col gap-4">
            {/* One month is a single point: the table below says it better than a line. */}
            {data.series.length > 1 ? (
              <LineChart
                caption={d.chart}
                labels={data.series.map((row) => f.month(row.month))}
                series={[
                  {
                    key: "income",
                    label: d.income,
                    values: data.series.map((row) => row.income),
                    variant: "primary",
                  },
                  {
                    key: "expenses",
                    label: d.expenses,
                    values: data.series.map((row) => row.expenses),
                    variant: "danger",
                  },
                ]}
                format={(value) => f.money(value)}
                formatTick={(value) => f.euros(Math.round(value / 100))}
              />
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full min-w-80 text-13">
                <caption className="sr-only">{d.months}</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs text-ink-subtle">
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      {d.month}
                    </th>
                    <th
                      scope="col"
                      className="py-1.5 pr-3 text-right font-medium"
                    >
                      {d.income}
                    </th>
                    <th
                      scope="col"
                      className="py-1.5 pr-3 text-right font-medium"
                    >
                      {d.expenses}
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      {d.profit}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.series.map((row) => (
                    <tr key={row.month}>
                      <th
                        scope="row"
                        className="py-1.5 pr-3 text-left font-medium text-ink"
                      >
                        {f.month(row.month)}
                      </th>
                      <td className="py-1.5 pr-3 text-right">
                        <Amount value={row.income} />
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        <Amount value={row.expenses} />
                      </td>
                      <td className="py-1.5 text-right">
                        <Amount value={row.profit} strong signed />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>

        <Card className="min-w-0">
          <CardHeader
            title={d.thresholds(data.thresholds.year)}
            actions={
              <Link
                href={routes.billingReports}
                className="text-13 font-semibold text-link hover:underline"
              >
                {d.openReports}
              </Link>
            }
          />
          <CardBody className="flex flex-col gap-5">
            <Threshold
              label={d.turnover}
              threshold={data.thresholds.turnover}
            />
            <Threshold
              label={d.oss}
              threshold={data.thresholds.oss}
              note={data.thresholds.oss.active ? d.ossActive : null}
            />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

/** The dashboard of Billing & Accounting (40): the figures of a range, for all customers or one kind. */
export function BillingDashboardView() {
  const { t } = useBilling();
  const d = t.dashboard;
  const [state, setState] = useUrlState({
    segment: param.oneOfOr(BILLING_SEGMENTS, "all"),
    from: dayParam(),
    to: dayParam(),
  });
  const dashboard = useBillingDashboard({
    // Left out, the API answers this month up to today.
    from: state.from || undefined,
    to: state.to || undefined,
    segment: state.segment === "all" ? undefined : state.segment,
  });

  return (
    <>
      <PageHeader
        title={d.title}
        description={d.description}
        actions={
          <>
            <div
              role="group"
              aria-label={d.segment}
              title={d.segmentHint}
              className="flex shrink-0 items-center gap-0.5 rounded-ctl bg-sunken p-0.5"
            >
              {BILLING_SEGMENTS.map((segment) => (
                <button
                  key={segment}
                  type="button"
                  aria-pressed={state.segment === segment}
                  onClick={() => setState({ segment })}
                  className={cn(
                    "h-ctl-sm rounded-sm px-3 text-13 font-semibold transition-colors pointer-coarse:h-9",
                    state.segment === segment
                      ? "bg-surface text-ink shadow-card"
                      : "text-ink-muted hover:text-ink",
                  )}
                >
                  {d.segmentName[segment]}
                </button>
              ))}
            </div>
            <DayFilter
              label={t.common.from}
              value={state.from}
              onChange={(from) => setState({ from })}
            />
            <DayFilter
              label={t.common.to}
              value={state.to}
              onChange={(to) => setState({ to })}
            />
          </>
        }
      />
      <PageBody
        className={cn(
          "transition-opacity",
          dashboard.isPlaceholderData && "opacity-60",
        )}
      >
        {dashboard.data ? (
          <Figures data={dashboard.data} />
        ) : (
          <RecordState query={dashboard} />
        )}
      </PageBody>
    </>
  );
}
