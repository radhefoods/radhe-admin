"use client";

import Link from "next/link";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import type {
  AccountingDashboardTradeTax,
  AccountingDashboardVat,
  AccountingSpanQuery,
  AccountingVatMethod,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { Drill } from "../shared/entries";
import { cents, percent } from "../shared/format";
import { Statement, type StatementRow } from "../shared/parts";

// The two tax blocks of the dashboard (38, `vat` and `tradeTax` of
// `GET dashboard`). Every amount is the API's. The Vorsteuer opens its
// entries; the other VAT figures are sums the dashboard cannot name with one
// filter of `GET entries` (the Umsatzsteuer holds the VAT owed under reverse
// charge, the two rates are not named in the answer): the VAT screen opens
// them rate by rate.

const VAT_METHOD: Record<AccountingVatMethod, string> = {
  ist: "Ist: Umsatzsteuer counts when the money arrives.",
  soll: "Soll: Umsatzsteuer counts when the invoice is issued.",
};

/** Umsatzsteuer, Vorsteuer and the Zahllast of the span, and the VAT period that runs. */
export function VatCard({
  vat,
  query,
}: {
  vat: AccountingDashboardVat;
  query: AccountingSpanQuery;
}) {
  const span: StatementRow[] = [
    { label: "Umsatzsteuer", value: cents(vat.outputVat) },
    {
      label: "At the reduced rate",
      value: cents(vat.outputVatReduced),
      indent: true,
    },
    {
      label: "At the standard rate",
      value: cents(vat.outputVatStandard),
      indent: true,
    },
    {
      label: "Vorsteuer",
      hint: "Deductible, by the date of the supplier invoice",
      value: (
        <Drill
          amount={vat.inputVat}
          title="Vorsteuer"
          span={query}
          filter={{ side: "expense", by: "vatDate" }}
        />
      ),
    },
    {
      label: "At the reduced rate",
      value: cents(vat.inputVatReduced),
      indent: true,
    },
    {
      label: "At the standard rate",
      value: cents(vat.inputVatStandard),
      indent: true,
    },
    {
      label: "Zahllast",
      ...(vat.payable < 0
        ? { hint: "Negative: a refund to expect from the tax office" }
        : {}),
      value: cents(vat.payable),
      strong: true,
    },
    { label: "Refund to expect", value: cents(vat.refundExpected) },
    {
      label: "Paid to the tax office",
      hint: "Money that moved in these days",
      value: cents(vat.paid),
    },
    {
      label: "Refunds received from the tax office",
      hint: "Money that moved in these days",
      value: cents(vat.refundsReceived),
    },
  ];
  const running: StatementRow[] = [
    { label: "Zahllast", value: cents(vat.currentPeriod.payable) },
    { label: "Paid", value: cents(vat.currentPeriod.paid) },
    {
      label: "Left to pay",
      value: cents(vat.currentPeriod.outstanding),
      strong: true,
    },
  ];
  return (
    <Card>
      <CardHeader
        title="VAT / Umsatzsteuer"
        description={VAT_METHOD[vat.method]}
        actions={
          <Link
            href={routes.accountingVat}
            className="text-13 font-medium text-link hover:underline"
          >
            VAT / Umsatzsteuer
          </Link>
        }
      />
      <CardBody className="flex flex-col gap-4">
        <Statement rows={span} />
        <div className="flex flex-col gap-2">
          <p className="text-13 font-medium text-ink">
            The VAT period that is running:{" "}
            <span className="tabular">{vat.currentPeriod.key}</span>
          </p>
          <Statement rows={running} />
        </div>
      </CardBody>
    </Card>
  );
}

/** The Gewerbesteuer estimate of the year, whatever the date filter. */
export function TradeTaxCard({
  tradeTax,
}: {
  tradeTax: AccountingDashboardTradeTax;
}) {
  const rows: StatementRow[] = [
    { label: "Profit of the tax accounts", value: cents(tradeTax.profit) },
    { label: "Gewerbeertrag", value: cents(tradeTax.tradeIncome) },
    { label: "Freibetrag", value: cents(tradeTax.allowance) },
    {
      label: "Used",
      value: cents(tradeTax.usedAllowance),
      indent: true,
    },
    {
      label: "Remaining",
      value: cents(tradeTax.remainingAllowance),
      indent: true,
    },
    {
      label: "Share of the Freibetrag that is used",
      value: percent(tradeTax.utilization),
      indent: true,
    },
    {
      label: "Gewerbesteuer",
      hint: "The estimate of the year",
      value: cents(tradeTax.tax),
      strong: true,
    },
    {
      label: "Forecast for the whole year",
      value: cents(tradeTax.yearEndTax),
    },
    { label: "Paid", value: cents(tradeTax.paid) },
    { label: "Left to pay", value: cents(tradeTax.outstanding) },
    {
      label: "Profit after Gewerbesteuer",
      value: cents(tradeTax.profitAfterTax),
      strong: true,
    },
  ];
  return (
    <Card>
      <CardHeader
        title={`Gewerbesteuer ${tradeTax.year}`}
        description="The estimate of the year, whatever the date filter says. The assessment is made by the tax office."
        actions={
          <Link
            href={routes.accountingTaxCalendar}
            className="text-13 font-medium text-link hover:underline"
          >
            Tax Calendar & Payments
          </Link>
        }
      />
      <CardBody className="flex flex-col gap-4">
        {tradeTax.alert !== null ? (
          <Alert
            tone={tradeTax.alert >= 100 ? "danger" : "warning"}
            title={`${tradeTax.alert} % of the Gewerbesteuer-Freibetrag is used`}
          />
        ) : null}
        <Statement rows={rows} />
      </CardBody>
    </Card>
  );
}
