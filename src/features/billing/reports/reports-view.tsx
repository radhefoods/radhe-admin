"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useId, type ReactNode } from "react";
import { FilterBar, FilterSelect } from "@/components/data/filter-bar";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Select } from "@/components/ui/input";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import {
  BILLING_CSV_TYPES,
  type BillingCsvType,
  type BillingDatevSkipped,
  type BillingEur,
  type BillingEurCategoryRow,
  type BillingOss,
  type BillingOssRate,
  type BillingOssReport,
  type BillingThreshold,
  type BillingThresholdState,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import type { Tone } from "@/lib/status";
import {
  Amount,
  PaymentFeesVat,
  RecordState,
  useBillingDownload,
} from "../parts";
import { useBilling } from "../use-billing";
import {
  DayFilter,
  FigureTable,
  Tile,
  Tiles,
  YearSwitch,
  dayParam,
  yearParam,
  type FigureColumn,
} from "../blocks";
import { useDatevPreview, useEur, useOss, useThresholds } from "./queries";

const VIEWS = ["eur", "thresholds", "oss", "exports"] as const;
type View = (typeof VIEWS)[number];

const QUARTERS = ["1", "2", "3", "4"] as const;

const STATE_TONE: Record<BillingThresholdState, Tone> = {
  ok: "success",
  warning: "attention",
  exceeded: "danger",
};

/**
 * The range of a report or an export, kept in the address. Both days are
 * needed by the API; the page starts with this year up to today.
 */
function useRange() {
  const [state, setState] = useUrlState({ from: dayParam(), to: dayParam() });
  const today = berlinDay();
  return {
    from: state.from || `${today.slice(0, 4)}-01-01`,
    to: state.to || today,
    setFrom: (from: string) => setState({ from }),
    setTo: (to: string) => setState({ to }),
  };
}

function RangeFilter({ range }: { range: ReturnType<typeof useRange> }) {
  const { t } = useBilling();
  return (
    <FilterBar>
      <DayFilter
        label={t.reports.from}
        value={range.from}
        max={range.to || undefined}
        onChange={range.setFrom}
      />
      <DayFilter
        label={t.reports.to}
        value={range.to}
        min={range.from || undefined}
        onChange={range.setTo}
      />
    </FilterBar>
  );
}

// --- EÜR --------------------------------------------------------------------------

/** One line of the statement: what it is and its amount, as the API answered it. */
function StatementRow({
  label,
  value,
  strong = false,
  quiet = false,
}: {
  label: ReactNode;
  value: number;
  strong?: boolean;
  quiet?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-3 py-2">
      <dt
        className={
          strong
            ? "text-sm font-semibold text-ink"
            : quiet
              ? "pl-3 text-13 text-ink-subtle"
              : "text-13 text-ink-muted"
        }
      >
        {label}
      </dt>
      <dd>
        <Amount value={value} signed strong={strong} />
      </dd>
    </div>
  );
}

function CategoryRows({
  caption,
  rows,
  split,
}: {
  caption: string;
  rows: BillingEurCategoryRow[];
  /** Expenses say which part lowers the profit. */
  split: boolean;
}) {
  const { t, language } = useBilling();
  const r = t.reports;
  if (rows.length === 0) return null;
  const columns: FigureColumn<BillingEurCategoryRow>[] = [
    {
      key: "name",
      header: r.position,
      cell: (row) => row.name[language],
    },
    {
      key: "account",
      header: r.account,
      cell: (row) => <span className="tabular">{row.account}</span>,
    },
    {
      key: "amount",
      header: r.amount,
      align: "right",
      cell: (row) => <Amount value={row.amount} signed />,
    },
    ...(split
      ? ([
          {
            key: "deductible",
            header: r.deductible,
            align: "right",
            cell: (row) => <Amount value={row.deductible} signed />,
          },
          {
            key: "nonDeductible",
            header: r.nonDeductible,
            align: "right",
            cell: (row) => <Amount value={row.nonDeductible} signed />,
          },
        ] satisfies FigureColumn<BillingEurCategoryRow>[])
      : []),
  ];
  return (
    <FigureTable
      caption={caption}
      columns={columns}
      rows={rows}
      rowKey={(row) => row.category}
    />
  );
}

function EurFigures({ eur }: { eur: BillingEur }) {
  const { t, f } = useBilling();
  const r = t.reports;
  const { income, expenses } = eur;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-13 text-ink-muted tabular">
        {r.eurRange(f.day(eur.from), f.day(eur.to))}
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title={r.income} />
          <CardBody className="flex flex-col gap-3">
            <dl className="glass-inset divide-y divide-line rounded-lg">
              {income.sales.byRate.map((row) => (
                <StatementRow
                  key={row.vatRate}
                  label={r.salesAt(f.rate(row.vatRate))}
                  value={row.net}
                />
              ))}
              <StatementRow label={r.salesNet} value={income.sales.net} />
              <StatementRow
                label={r.salesTaxFree}
                value={income.sales.taxFree}
                quiet
              />
              <StatementRow label={r.vatReceived} value={income.vatReceived} />
              <StatementRow label={r.vatRefunded} value={income.vatRefunded} />
            </dl>
            <CategoryRows
              caption={r.incomeCaption}
              rows={income.other}
              split={false}
            />
            <dl className="glass-inset rounded-lg">
              <StatementRow label={r.totalIncome} value={income.total} strong />
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={r.expenses} />
          <CardBody className="flex flex-col gap-3">
            <CategoryRows
              caption={r.expensesCaption}
              rows={expenses.byCategory}
              split
            />
            <dl className="glass-inset divide-y divide-line rounded-lg">
              <StatementRow
                label={r.paymentFees}
                value={expenses.paymentFees}
              />
              {expenses.paymentFeesVat?.treatment === "reverse_charge" ? (
                <div className="px-3 py-2 pl-6">
                  <dt className="sr-only">{t.common.feesVat.title}</dt>
                  <dd>
                    <PaymentFeesVat
                      figures={expenses.paymentFeesVat}
                      className="border-0 bg-transparent p-0"
                    />
                  </dd>
                </div>
              ) : null}
              <StatementRow
                label={r.inputVatPaid}
                value={expenses.inputVatPaid}
              />
              <StatementRow label={r.vatPaid} value={expenses.vatPaid} />
              <StatementRow
                label={r.totalNonDeductible}
                value={expenses.nonDeductible}
                quiet
              />
              <StatementRow
                label={r.totalExpenses}
                value={expenses.total}
                strong
              />
            </dl>
          </CardBody>
        </Card>
      </div>
      <div className="glass-card flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl px-4 py-3.5">
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-ink">{r.profit}</span>
          <span className="text-xs text-ink-subtle">{r.profitHint}</span>
        </div>
        <Amount
          value={eur.profit}
          signed
          className="font-display text-2xl text-ink"
        />
      </div>
    </div>
  );
}

function EurTab() {
  const { t } = useBilling();
  const range = useRange();
  const eur = useEur({ from: range.from, to: range.to });
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-13 text-ink-muted">{t.reports.eurIntro}</p>
      <RangeFilter range={range} />
      <RecordState query={eur} />
      {eur.data ? <EurFigures eur={eur.data} /> : null}
    </div>
  );
}

// --- Thresholds -------------------------------------------------------------------

function ThresholdCard({
  title,
  hint,
  threshold,
}: {
  title: string;
  hint: string;
  threshold: BillingThreshold;
}) {
  const { t, f } = useBilling();
  const r = t.reports;
  return (
    <Card>
      <CardHeader
        title={title}
        description={hint}
        actions={
          <Badge tone={STATE_TONE[threshold.state] ?? "neutral"}>
            {r.state[threshold.state] ?? threshold.state}
          </Badge>
        }
      />
      <CardBody>
        <Tiles className="lg:grid-cols-2 xl:grid-cols-4">
          <Tile
            label={r.value}
            value={f.money(threshold.value)}
            tone={
              threshold.state === "exceeded"
                ? "danger"
                : threshold.state === "warning"
                  ? "attention"
                  : undefined
            }
          />
          <Tile label={r.limit} value={f.money(threshold.limit)} />
          <Tile
            label={r.percent}
            value={r.percentOf(f.number(threshold.percent))}
          />
          <Tile
            label={r.warnFrom}
            value={r.percentOf(f.number(threshold.warnPercent))}
          />
        </Tiles>
      </CardBody>
    </Card>
  );
}

function ThresholdsTab() {
  const { t } = useBilling();
  const r = t.reports;
  const [state, setState] = useUrlState({ year: yearParam() });
  const thresholds = useThresholds(state.year);
  const data = thresholds.data;
  const exceeded =
    data?.turnover.state === "exceeded" || data?.oss.state === "exceeded";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-13 text-ink-muted">{r.thresholdsIntro}</p>
        <YearSwitch
          year={data?.year ?? state.year}
          label={t.common.year}
          previousLabel={r.previousYear}
          nextLabel={r.nextYear}
          onChange={(year) => setState({ year })}
        />
      </div>
      <RecordState query={thresholds} />
      {data ? (
        <>
          <ThresholdCard
            title={r.turnover}
            hint={r.turnoverHint}
            threshold={data.turnover}
          />
          <ThresholdCard
            title={r.ossSales}
            hint={r.ossSalesHint}
            threshold={data.oss}
          />
          <Alert tone={exceeded ? "danger" : "info"}>{r.adviser}</Alert>
        </>
      ) : null}
    </div>
  );
}

// --- Sales to other EU countries --------------------------------------------------

function OssReport({ report }: { report: BillingOssReport }) {
  const { t, f } = useBilling();
  const r = t.reports;
  const columns: FigureColumn<BillingOssReport["rows"][number]>[] = [
    {
      key: "country",
      header: r.country,
      cell: (row) => (
        <span className="font-semibold text-ink">{row.country}</span>
      ),
      foot: r.total,
    },
    {
      key: "vatRate",
      header: r.vatRate,
      align: "right",
      cell: (row) => f.rate(row.vatRate),
      foot: null,
    },
    {
      key: "net",
      header: r.net,
      align: "right",
      cell: (row) => <Amount value={row.net} signed />,
      // The sums of the report are the API's.
      foot: <Amount value={report.net} signed strong />,
    },
    {
      key: "vat",
      header: r.vat,
      align: "right",
      cell: (row) => <Amount value={row.vat} signed />,
      foot: <Amount value={report.vat} signed strong />,
    },
  ];
  return (
    <Card>
      <CardHeader
        title={r.report(report.period)}
        description={r.reportRange(f.day(report.from), f.day(report.to))}
      />
      <CardBody>
        <FigureTable
          caption={r.reportCaption(report.period)}
          columns={columns}
          rows={report.rows}
          rowKey={(row) => `${row.country}-${row.vatRate}`}
          empty={r.noReportRows}
        />
      </CardBody>
    </Card>
  );
}

function OssFigures({ oss }: { oss: BillingOss }) {
  const { t, f } = useBilling();
  const r = t.reports;
  const countryColumns: FigureColumn<
    BillingOss["tracking"]["byCountry"][number]
  >[] = [
    {
      key: "country",
      header: r.country,
      cell: (row) => (
        <span className="font-semibold text-ink">{row.country}</span>
      ),
    },
    {
      key: "net",
      header: r.net,
      align: "right",
      cell: (row) => <Amount value={row.net} signed />,
    },
  ];
  const rateColumns: FigureColumn<BillingOssRate>[] = [
    {
      key: "country",
      header: r.country,
      cell: (row) => (
        <span className="font-semibold text-ink">{row.country}</span>
      ),
    },
    {
      key: "standard",
      header: r.standard,
      align: "right",
      cell: (row) => f.rate(row.standard),
    },
    {
      key: "reduced",
      header: r.reduced,
      align: "right",
      cell: (row) =>
        row.reduced === null ? (
          <span className="text-ink-subtle">{r.noReduced}</span>
        ) : (
          f.rate(row.reduced)
        ),
    },
  ];
  return (
    <>
      <Alert tone="info">
        {oss.active
          ? oss.since
            ? r.ossActive(f.day(oss.since))
            : r.ossActiveNoDay
          : r.ossInactive}
      </Alert>
      <ThresholdCard
        title={r.ossSales}
        hint={r.ossSalesHint}
        threshold={oss.tracking}
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title={r.byCountry} />
          <CardBody>
            <FigureTable
              caption={r.byCountryCaption(String(oss.year))}
              columns={countryColumns}
              rows={oss.tracking.byCountry}
              rowKey={(row) => row.country}
              empty={r.noCountry}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={r.rates} />
          <CardBody>
            <FigureTable
              caption={r.ratesCaption}
              columns={rateColumns}
              rows={oss.rates}
              rowKey={(row) => row.country}
              empty={r.noRates}
            />
          </CardBody>
        </Card>
      </div>
      {oss.report ? (
        <OssReport report={oss.report} />
      ) : (
        <p className="text-13 text-ink-muted">{r.chooseQuarter}</p>
      )}
    </>
  );
}

function OssTab() {
  const { t } = useBilling();
  const r = t.reports;
  const [state, setState] = useUrlState({
    year: yearParam(),
    quarter: param.oneOf(QUARTERS),
  });
  const oss = useOss({
    year: state.year,
    quarter: state.quarter ? Number(state.quarter) : undefined,
  });
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-13 text-ink-muted">{r.ossIntro}</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterBar>
          <FilterSelect
            label={r.quarter}
            value={state.quarter}
            options={QUARTERS.map((quarter) => ({
              value: quarter,
              label: r.quarterName(quarter),
            }))}
            onChange={(quarter) => setState({ quarter })}
          />
        </FilterBar>
        <YearSwitch
          year={oss.data?.year ?? state.year}
          label={t.common.year}
          previousLabel={r.previousYear}
          nextLabel={r.nextYear}
          onChange={(year) => setState({ year })}
        />
      </div>
      <RecordState query={oss} />
      {oss.data ? <OssFigures oss={oss.data} /> : null}
    </div>
  );
}

// --- Exports ----------------------------------------------------------------------

function CsvExport({ range }: { range: ReturnType<typeof useRange> }) {
  const { t } = useBilling();
  const r = t.reports;
  const download = useBillingDownload();
  const id = useId();
  const [state, setState] = useUrlState({
    csv: param.oneOfOr<BillingCsvType>(BILLING_CSV_TYPES, "invoices"),
  });
  const query = { type: state.csv, from: range.from, to: range.to };
  return (
    <Card>
      <CardHeader title={r.csvTitle} description={r.csvText} />
      <CardBody className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <label htmlFor={id} className="text-13 font-medium text-ink-muted">
            {r.csvType}
          </label>
          <Select
            id={id}
            value={state.csv}
            onChange={(event) =>
              setState({ csv: event.target.value as BillingCsvType })
            }
            className="w-auto"
          >
            {BILLING_CSV_TYPES.map((type) => (
              <option key={type} value={type}>
                {r.csv[type]}
              </option>
            ))}
          </Select>
        </div>
        <Button
          variant="primary"
          icon={<Download />}
          loading={download.pending}
          disabled={!range.from || !range.to}
          onClick={() =>
            download.save(
              () => api.billing.exportCsv(query),
              `billing-${query.type}-${query.from}-${query.to}.csv`,
            )
          }
        >
          {r.downloadCsv}
        </Button>
      </CardBody>
    </Card>
  );
}

function DatevExport({ range }: { range: ReturnType<typeof useRange> }) {
  const { t, f } = useBilling();
  const r = t.reports;
  const download = useBillingDownload();
  const query = { from: range.from, to: range.to };
  const preview = useDatevPreview(query);
  const data = preview.data;
  const skippedColumns: FigureColumn<BillingDatevSkipped>[] = [
    { key: "label", header: r.booking, cell: (row) => row.label },
    {
      key: "reason",
      header: r.reason,
      cell: (row) => r.skippedReason[row.reason] ?? row.reason,
    },
    {
      key: "amount",
      header: r.amount,
      align: "right",
      cell: (row) => <Amount value={row.amount} signed />,
    },
  ];
  return (
    <Card>
      <CardHeader title={r.datevTitle} description={r.datevText} />
      <CardBody className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-ink">{r.datevPreview}</h3>
        <RecordState query={preview} />
        {data ? (
          <>
            <Tiles className="lg:grid-cols-2">
              <Tile label={r.bookings} value={f.number(data.bookings)} />
            </Tiles>
            <Alert tone={data.ready ? "success" : "warning"}>
              {data.ready ? r.datevReady : r.datevNotReady}
            </Alert>
            {data.missingSettings.length > 0 ? (
              <Alert
                tone="warning"
                title={r.missingSettings}
                actions={
                  <Button asChild size="sm" variant="secondary">
                    <Link href={routes.billingSettings}>{r.openSettings}</Link>
                  </Button>
                }
              >
                <ul className="flex flex-col gap-0.5">
                  {data.missingSettings.map((path) => (
                    <li key={path}>{r.datevSetting[path] ?? path}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            {data.skipped.length > 0 ? (
              <section className="flex flex-col gap-2">
                <h4 className="text-13 font-semibold text-ink-muted">
                  {r.skipped}
                </h4>
                <FigureTable
                  caption={r.skippedCaption}
                  columns={skippedColumns}
                  rows={data.skipped}
                  rowKey={(row, index) => `${row.label}-${index}`}
                />
              </section>
            ) : null}
            <div>
              <Button
                variant="primary"
                icon={<Download />}
                loading={download.pending}
                onClick={() =>
                  download.save(
                    () => api.billing.exportDatev(query),
                    `EXTF_Buchungsstapel_${query.from}_${query.to}.csv`,
                  )
                }
              >
                {r.downloadDatev}
              </Button>
            </div>
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}

function ExportsTab() {
  const range = useRange();
  return (
    <div className="flex flex-col gap-3">
      <RangeFilter range={range} />
      <CsvExport range={range} />
      <DatevExport range={range} />
    </div>
  );
}

/**
 * The reports (40; billing.md, sections 11 and 12): the profit on the cash
 * basis, the limits of the year, the sales to consumers in other EU
 * countries with the OSS return, and the CSV and DATEV files. Every figure
 * is the API's; the page formats and nothing else.
 */
export function BillingReportsView() {
  const { t } = useBilling();
  const r = t.reports;
  const [state, setState] = useUrlState({
    view: param.oneOfOr<View>(VIEWS, "eur"),
  });
  return (
    <>
      <PageHeader title={r.title} description={r.description} />
      <PageBody className="gap-3">
        <Tabs
          value={state.view}
          onValueChange={(view) => setState({ view: view as View })}
        >
          <TabsList aria-label={r.tabs} className="mb-3">
            {VIEWS.map((view) => (
              <TabsTrigger key={view} value={view}>
                {r.tab[view]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="eur">
            <EurTab />
          </TabsContent>
          <TabsContent value="thresholds">
            <ThresholdsTab />
          </TabsContent>
          <TabsContent value="oss">
            <OssTab />
          </TabsContent>
          <TabsContent value="exports">
            <ExportsTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}
