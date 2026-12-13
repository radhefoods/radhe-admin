"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useId } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { ScrollX } from "@/components/ui/scroll-x";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingPeriodKey,
  AccountingTaxYearQuery,
  AccountingVat,
  AccountingVatHistory,
  AccountingVatPeriod,
  AccountingVatQuery,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { AccountingPage } from "../shared/access";
import { Drill, type EntryFilter } from "../shared/entries";
import {
  cents,
  day,
  moment,
  rate,
  readable,
  span as spanText,
} from "../shared/format";
import {
  Disclaimer,
  Loaded,
  Statement,
  type StatementRow,
} from "../shared/parts";
import {
  daysText,
  obligationTypeLabel,
  periodParam,
  vatMethodLabel,
  yearChoices,
} from "../tax/tax";

// VAT / Umsatzsteuer (38, section 10). `GET vat` takes a calendar period
// only (a month, a quarter or a year), never a rolling range: this screen
// has its own period picker. Left out, the API answers the period that
// runs by the filing rhythm of the settings, and the screen prints the
// period and the days the answer names. Every figure is the API's; the
// amounts whose entries the API names can be opened.

const VAT_PARAMS = { period: periodParam };

type PeriodKind = AccountingVatPeriod["kind"];

const RUNNING = "running";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];

/** The quarter a month lies in, and the month a quarter starts with. */
const QUARTER_OF: Record<string, string> = {
  "01": "Q1",
  "02": "Q1",
  "03": "Q1",
  "04": "Q2",
  "05": "Q2",
  "06": "Q2",
  "07": "Q3",
  "08": "Q3",
  "09": "Q3",
  "10": "Q4",
  "11": "Q4",
  "12": "Q4",
};
const FIRST_MONTH_OF: Record<string, string> = {
  Q1: "01",
  Q2: "04",
  Q3: "07",
  Q4: "10",
};

function kindOf(key: AccountingPeriodKey): PeriodKind {
  if (key.length === 4) return "year";
  return key.charAt(5) === "Q" ? "quarter" : "month";
}

/**
 * The period to start a kind from: the one that is shown where it fits,
 * else the month or the quarter of today.
 */
function startOf(next: PeriodKind, from: AccountingPeriodKey | ""): string {
  const today = berlinDay();
  const year = from !== "" ? from.slice(0, 4) : today.slice(0, 4);
  if (next === "year") return year;
  const kind = from === "" ? null : kindOf(from);
  if (next === "month") {
    if (kind === "month") return from;
    if (kind === "quarter") {
      return `${year}-${FIRST_MONTH_OF[from.slice(5)] ?? "01"}`;
    }
    return `${year}-${today.slice(5, 7)}`;
  }
  if (kind === "quarter") return from;
  const month = kind === "month" ? from.slice(5, 7) : today.slice(5, 7);
  return `${year}-${QUARTER_OF[month] ?? "Q1"}`;
}

/** The period of the address: its kind, its year, and its quarter or month. */
function PeriodPicker({
  period,
  answered,
  onChange,
}: {
  /** Empty: the period that runs, which the API names. */
  period: AccountingPeriodKey | "";
  /** The period the answer covers. */
  answered: AccountingVatPeriod | undefined;
  onChange: (period: AccountingPeriodKey | "") => void;
}) {
  const id = useId();
  const kind = period === "" ? null : kindOf(period);
  const year = period.slice(0, 4);
  const part = period.slice(5);
  const years = yearChoices(period === "" ? undefined : Number(year));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={`${id}-kind`} className="sr-only">
        Kind of period
      </label>
      <Select
        id={`${id}-kind`}
        value={kind ?? RUNNING}
        onChange={(event) => {
          const choice = event.target.value;
          if (choice === "month" || choice === "quarter" || choice === "year") {
            onChange(
              startOf(choice, period !== "" ? period : (answered?.key ?? "")),
            );
          } else {
            onChange("");
          }
        }}
        className="h-8 w-44 text-13"
      >
        <option value={RUNNING}>Running period</option>
        <option value="month">Month</option>
        <option value="quarter">Quarter</option>
        <option value="year">Year</option>
      </Select>

      {kind !== null ? (
        <>
          <label htmlFor={`${id}-year`} className="sr-only">
            Year
          </label>
          <Select
            id={`${id}-year`}
            value={year}
            onChange={(event) =>
              onChange(
                kind === "year"
                  ? event.target.value
                  : `${event.target.value}-${part}`,
              )
            }
            className="h-8 w-24 text-13 tabular"
          >
            {years.map((entry) => (
              <option key={entry} value={String(entry)}>
                {entry}
              </option>
            ))}
          </Select>
        </>
      ) : null}

      {kind === "quarter" ? (
        <>
          <label htmlFor={`${id}-quarter`} className="sr-only">
            Quarter
          </label>
          <Select
            id={`${id}-quarter`}
            value={part}
            onChange={(event) => onChange(`${year}-${event.target.value}`)}
            className="h-8 w-20 text-13"
          >
            {QUARTERS.map((quarter) => (
              <option key={quarter} value={quarter}>
                {quarter}
              </option>
            ))}
          </Select>
        </>
      ) : null}

      {kind === "month" ? (
        <>
          <label htmlFor={`${id}-month`} className="sr-only">
            Month
          </label>
          <Select
            id={`${id}-month`}
            value={part}
            onChange={(event) => onChange(`${year}-${event.target.value}`)}
            className="h-8 w-36 text-13"
          >
            {MONTHS.map((month, index) => {
              const number = String(index + 1).padStart(2, "0");
              return (
                <option key={number} value={number}>
                  {month}
                </option>
              );
            })}
          </Select>
        </>
      ) : null}
    </div>
  );
}

/** Net and gross of a line whose value is its VAT. */
function netGross(amounts: { net: number; gross: number }): string {
  return `Net ${cents(amounts.net)}, gross ${cents(amounts.gross)}`;
}

/** Umsatzsteuer, Vorsteuer and the Zahllast of the period the answer covers. */
function Settlement({ vat }: { vat: AccountingVat }) {
  // The entries behind a figure: the days of the period, by the day the
  // VAT counts. Umsatzsteuer reads the income by payment (`ist`) or by
  // invoice (`soll`); Vorsteuer always reads the expenses by invoice date.
  const span = { period: vat.period.key };
  const sales: EntryFilter = {
    side: "income",
    basis: vat.method === "ist" ? "cash" : "accrual",
    by: "vatDate",
  };
  const costs: EntryFilter = {
    side: "expense",
    basis: "accrual",
    by: "vatDate",
  };
  const refund = vat.payable < 0;

  const output: StatementRow[] = [
    ...vat.output.byRate.map((row) => ({
      label: `Umsatzsteuer at ${rate(row.vatRate)}`,
      hint: netGross(row),
      value: (
        <Drill
          amount={row.vat}
          title={`Umsatzsteuer at ${rate(row.vatRate)}`}
          span={span}
          filter={{ ...sales, vatRate: row.vatRate }}
        />
      ),
    })),
    {
      label: "Of it on delivery charges",
      indent: true,
      hint: netGross(vat.output.delivery),
      value: (
        <Drill
          amount={vat.output.delivery.vat}
          title="Umsatzsteuer on delivery charges"
          span={span}
          filter={{ ...sales, kind: "delivery_revenue" }}
        />
      ),
    },
    {
      label: "Of it corrections",
      indent: true,
      hint: `Credit notes and refunds, contained above. ${netGross(vat.output.corrections)}`,
      value: cents(vat.output.corrections.vat),
    },
    {
      label: "Reverse charge",
      hint: "Umsatzsteuer the business owes on services bought under reverse charge",
      value: cents(vat.output.reverseCharge),
    },
    {
      label: "Net revenue",
      hint: "What the Umsatzsteuer by rate is counted on",
      value: (
        <Drill
          amount={vat.output.net}
          title="Net revenue of the period"
          span={span}
          filter={sales}
        />
      ),
    },
    {
      label: "Umsatzsteuer",
      hint: "Reverse charge included",
      strong: true,
      value: cents(vat.output.total),
    },
  ];

  const input: StatementRow[] = [
    ...vat.input.byRate.map((row) => ({
      label: `Vorsteuer at ${rate(row.vatRate)}`,
      hint: `Net ${cents(row.net)}, VAT on the invoices ${cents(row.vat)}`,
      value: (
        <Drill
          amount={row.deductibleVat}
          title={`Vorsteuer at ${rate(row.vatRate)}`}
          span={span}
          filter={{ ...costs, vatRate: row.vatRate }}
        />
      ),
    })),
    {
      label: "Of it reverse charge",
      indent: true,
      hint: "The deductible half of reverse charge",
      value: cents(vat.input.reverseCharge),
    },
    {
      label: "Of it corrections",
      indent: true,
      hint: "Supplier credit notes, contained above",
      value: cents(vat.input.corrections),
    },
    {
      label: "Vorsteuer",
      hint: "Deductible",
      strong: true,
      value: (
        <Drill
          amount={vat.input.total}
          title="Deductible Vorsteuer of the period"
          span={span}
          filter={costs}
        />
      ),
    },
  ];

  const sections: StatementRow[] = [
    { label: "Purchases", value: cents(vat.input.purchases) },
    { label: "Delivery", value: cents(vat.input.delivery) },
    {
      label: "Supplier services",
      value: (
        <Drill
          amount={vat.input.supplierServices}
          title="Vorsteuer on supplier services"
          span={span}
          filter={{ ...costs, kind: "supplier_service_expense" }}
        />
      ),
    },
    { label: "Packaging", value: cents(vat.input.packaging) },
    { label: "Marketing", value: cents(vat.input.marketing) },
  ];

  const notDeductible: StatementRow[] = [
    {
      label: "Not deductible",
      hint: "VAT on invoices that cannot be deducted: it is part of the cost",
      value: cents(vat.input.nonDeductible),
    },
    {
      label: "Partly deductible: VAT on the invoices",
      value: cents(vat.input.partiallyDeductible.vat),
    },
    {
      label: "Partly deductible: of it deducted",
      indent: true,
      value: cents(vat.input.partiallyDeductible.deductibleVat),
    },
  ];

  const result: StatementRow[] = [
    {
      label: "Umsatzsteuer",
      hint: "Reverse charge included",
      value: cents(vat.output.total),
    },
    {
      label: "Vorsteuer",
      hint: "Deductible",
      value: cents(vat.input.total),
    },
    {
      label: refund ? "Erstattung (Vorsteuerüberhang)" : "Zahllast",
      hint: refund
        ? "The Zahllast is negative: the tax office pays back"
        : "Umsatzsteuer less the deductible Vorsteuer",
      strong: true,
      value: cents(vat.payable),
    },
    { label: "Refund to expect", value: cents(vat.refundExpected) },
  ];

  const payments: StatementRow[] = [
    {
      label: refund ? "Erstattung of the period" : "Zahllast of the period",
      hint: "Negative: a refund to expect",
      value: cents(vat.settlement.payable),
    },
    {
      label: "Paid",
      hint: "The money movements recorded on the returns of the period",
      value: cents(vat.settlement.paid),
    },
    {
      label: "Refunded by the tax office",
      value: cents(vat.settlement.refunded),
    },
    {
      label: "Outstanding",
      hint: "Negative: left to receive",
      strong: true,
      value: cents(vat.settlement.outstanding),
    },
  ];

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Umsatzsteuer"
            description={
              vat.method === "ist"
                ? "Ist-Versteuerung: an invoice of the shop counts when the customer paid."
                : "Soll-Versteuerung: an invoice of the shop counts when it was issued."
            }
          />
          <CardBody>
            <Statement rows={output} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Vorsteuer"
            description="Counts by the date of the invoice of the supplier under either method, at what may be deducted."
          />
          <CardBody className="flex flex-col gap-4">
            <Statement rows={input} />
            <section
              aria-label="Deductible Vorsteuer by section"
              className="flex flex-col gap-2"
            >
              <h3 className="text-sm font-semibold text-ink">
                Deductible Vorsteuer by section
              </h3>
              <Statement rows={sections} />
            </section>
            <section
              aria-label="Not or only partly deductible"
              className="flex flex-col gap-2"
            >
              <h3 className="text-sm font-semibold text-ink">
                Not or only partly deductible
              </h3>
              <Statement rows={notDeductible} />
            </section>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Vorsteuer by category"
          description="The categories of the settings with VAT in the period."
        />
        <CardBody>
          {vat.input.byCategory.length === 0 ? (
            <p className="text-13 text-ink-muted">
              No expense with VAT counts in this period.
            </p>
          ) : (
            <ScrollX label="Vorsteuer by category">
              <table className="w-full min-w-[44rem] text-13">
                <caption className="sr-only">Vorsteuer by category</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                    <th scope="col" className="py-2 pr-3">
                      Category
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right">
                      Net
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right">
                      VAT on the invoices
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right">
                      Deductible
                    </th>
                    <th scope="col" className="py-2 text-right">
                      Not deductible
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {vat.input.byCategory.map((row, index) => (
                    <tr
                      key={row.categoryId ?? `none-${index}`}
                      className="align-top"
                    >
                      <th
                        scope="row"
                        className="py-2 pr-3 text-left font-normal"
                      >
                        {row.name}
                        <span className="block text-xs text-ink-subtle">
                          {readable(row.classification)}
                        </span>
                      </th>
                      <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                        {cents(row.net)}
                      </td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                        {cents(row.vat)}
                      </td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                        {row.categoryId !== null ? (
                          <Drill
                            amount={row.deductibleVat}
                            title={`Vorsteuer: ${row.name}`}
                            span={span}
                            filter={{ ...costs, categoryId: row.categoryId }}
                          />
                        ) : (
                          cents(row.deductibleVat)
                        )}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap tabular">
                        {cents(row.nonDeductibleVat)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={refund ? "Erstattung" : "Zahllast"}
            description="Umsatzsteuer, the VAT owed under reverse charge included, less the deductible Vorsteuer."
          />
          <CardBody>
            <Statement rows={result} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Advance payments"
            description="The Zahllast of the period against what was paid for it."
          />
          <CardBody>
            <Statement rows={payments} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

/** The VAT returns of the period on the tax calendar: filed, paid, due. */
function Returns({ vat }: { vat: AccountingVat }) {
  return (
    <Card>
      <CardHeader
        title="Returns of this period"
        description="The Umsatzsteuer returns of the period and of the periods inside it, as the Tax Calendar keeps them. A payment is recorded there."
        actions={
          <Button asChild size="sm">
            <Link href={routes.accountingTaxCalendar}>
              Open the Tax Calendar
            </Link>
          </Button>
        }
      />
      <CardBody>
        {vat.obligations.length === 0 ? (
          <p className="text-13 text-ink-muted">
            No Umsatzsteuer return of this period is on the tax calendar.
          </p>
        ) : (
          <ScrollX label="The Umsatzsteuer returns of this period">
            <table className="w-full min-w-[52rem] text-13">
              <caption className="sr-only">
                The Umsatzsteuer returns of this period
              </caption>
              <thead>
                <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                  <th scope="col" className="py-2 pr-3">
                    Return
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    Deadline
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    State
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    Filed
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    To pay
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    Paid
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Outstanding
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {vat.obligations.map((obligation) => (
                  <tr key={obligation.id} className="align-top">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      {obligation.title}
                      <span className="block text-xs text-ink-subtle">
                        {obligationTypeLabel(obligation.type)}, period{" "}
                        {obligation.period}
                      </span>
                    </th>
                    <td className="py-2 pr-3 whitespace-nowrap tabular">
                      {day(obligation.dueDate)}
                      <span className="block text-xs text-ink-subtle">
                        {daysText(obligation.daysLeft)}
                      </span>
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <StatusBadge
                        kind="accountingObligation"
                        value={obligation.state}
                      />
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap tabular">
                      {moment(obligation.filedAt)}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                      {cents(obligation.amount)}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                      {cents(obligation.paid)}
                      {obligation.lastPaidAt ? (
                        <span className="block text-xs text-ink-subtle">
                          last {moment(obligation.lastPaidAt)}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right font-semibold whitespace-nowrap tabular">
                      {cents(obligation.outstanding)}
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

/** The periods of a year the business files for; a row opens its period. */
function HistoryTable({
  history,
  shown,
  onPeriod,
}: {
  history: AccountingVatHistory;
  /** The period the settlement above covers. */
  shown: AccountingPeriodKey | undefined;
  onPeriod: (period: AccountingPeriodKey) => void;
}) {
  if (history.items.length === 0) {
    return (
      <p className="text-13 text-ink-muted">
        No period of {history.year} is on record.
      </p>
    );
  }
  return (
    <ScrollX label={`The VAT periods of ${history.year}`}>
      <table className="w-full min-w-[54rem] text-13">
        <caption className="sr-only">The VAT periods of {history.year}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              Period
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Umsatzsteuer
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Vorsteuer
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Zahllast
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Paid
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Refunded
            </th>
            <th scope="col" className="py-2 text-right">
              Outstanding
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {history.items.map((row) => (
            <tr key={row.period.key} className="align-top">
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                <button
                  type="button"
                  onClick={() => onPeriod(row.period.key)}
                  aria-current={row.period.key === shown ? "true" : undefined}
                  className="font-medium text-link tabular hover:underline"
                >
                  {row.period.key}
                </button>
                <span className="block text-xs text-ink-subtle tabular">
                  {spanText(row.period)}
                  {row.period.key === shown ? ", shown above" : ""}
                </span>
              </th>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.outputVat)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.inputVat)}
              </td>
              <td className="py-2 pr-3 text-right font-semibold whitespace-nowrap tabular">
                {cents(row.payable)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.paid)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular">
                {cents(row.refunded)}
              </td>
              <td className="py-2 text-right whitespace-nowrap tabular">
                {cents(row.outstanding)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

function Vat() {
  const [values, set] = useUrlState(VAT_PARAMS);
  const period = values.period;

  const query: AccountingVatQuery = period === "" ? {} : { period };
  const vat = useQuery({
    queryKey: queryKeys.accounting.part("vat", query),
    queryFn: ({ signal }) => api.accounting.vat.get(query, signal),
    placeholderData: keepPreviousData,
  });

  // The history is of the year of the chosen period; none chosen: the year
  // that runs, which the API names.
  const historyQuery: AccountingTaxYearQuery =
    period === "" ? {} : { year: Number(period.slice(0, 4)) };
  const history = useQuery({
    queryKey: queryKeys.accounting.part("vat-history", historyQuery),
    queryFn: ({ signal }) => api.accounting.vat.history(historyQuery, signal),
    placeholderData: keepPreviousData,
  });

  const answered = vat.data?.period;

  return (
    <>
      <PageHeader
        title="VAT / Umsatzsteuer"
        description="Umsatzsteuer, Vorsteuer and the Zahllast of a calendar period, and what was paid for it."
      />
      <PageBody>
        <div className="flex flex-col gap-2">
          <PeriodPicker
            period={period}
            answered={answered}
            onChange={(next) => set({ period: next })}
          />
          {answered ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-13 text-ink-muted tabular">
              <span>
                Period {answered.key} ({readable(answered.kind)}):{" "}
                {spanText(answered)}
              </span>
              {vat.data ? (
                <Badge tone="neutral" dot={false}>
                  {vatMethodLabel(vat.data.method)}
                </Badge>
              ) : null}
              {period === "" ? <span>The period that is running.</span> : null}
            </p>
          ) : null}
        </div>
        <Disclaimer />

        <Loaded query={vat} label="Loading the VAT">
          {(data) => (
            <>
              <Settlement vat={data} />
              <Returns vat={data} />
            </>
          )}
        </Loaded>

        <Card>
          <CardHeader
            title={
              history.data
                ? `Periods of ${history.data.year}`
                : "Periods of the year"
            }
            description={
              history.data
                ? `Filed ${readable(history.data.frequency).toLowerCase()}, ${vatMethodLabel(history.data.method)}. A period opens its settlement above.`
                : "One row per period the business files for."
            }
          />
          <CardBody>
            <Loaded query={history} label="Loading the periods">
              {(data) => (
                <HistoryTable
                  history={data}
                  shown={answered?.key}
                  onPeriod={(next) => set({ period: next })}
                />
              )}
            </Loaded>
          </CardBody>
        </Card>
      </PageBody>
    </>
  );
}

/** VAT / Umsatzsteuer: the settlement of a calendar period and the periods of its year. */
export function VatView() {
  return (
    <AccountingPage>
      <Vat />
    </AccountingPage>
  );
}
