"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageBody, PageHeader } from "@/components/shell/page";
import { tabClass, tabListClass } from "@/components/ui/controls";
import { ScrollX } from "@/components/ui/scroll-x";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_PROFIT_LOSS_VIEWS,
  type AccountingAmounts,
  type AccountingDashboardAnalysis,
  type AccountingEntryBasis,
  type AccountingEntryIncomeKind,
  type AccountingProfitLossCostOfGoods,
  type AccountingProfitLossManagement,
  type AccountingProfitLossTax,
  type AccountingProfitLossView,
  type AccountingRevenue,
  type AccountingSalesChannel,
  type AccountingSpanQuery,
  type Cents,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { routes } from "@/lib/routes";
import { AccountingPage } from "../shared/access";
import { Drill } from "../shared/entries";
import { cents, day, percent } from "../shared/format";
import {
  Disclaimer,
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
import { ExpenseTable } from "./expense-table";
import { Profitability } from "./profitability";

// Profit & Loss (38, 11): two views of the same books. Management counts
// by invoice date; Tax counts as the tax accounts do. The view, the date
// filter and the grouping of the profitability live in the address. Every
// figure is the API's; where `GET entries` has a filter that names the
// entries of a figure, the figure opens them.

const VIEW_LABEL: Record<AccountingProfitLossView, string> = {
  management: "Management",
  tax: "Tax",
};

const VIEW_PARAMS = {
  view: param.oneOfOr(ACCOUNTING_PROFIT_LOSS_VIEWS, "management"),
};

/** How the answer says its figures were counted. */
const BASIS_TEXT: Record<AccountingEntryBasis, string> = {
  accrual: "Counted by invoice date.",
  cash: "Counted by the day the money moved.",
};

const TAX_METHOD_TEXT: Record<AccountingProfitLossTax["method"], string> = {
  euer: "EÜR",
  guv: "Balance-sheet accounting",
};

const CHANNEL_LABEL: Record<AccountingSalesChannel | "none", string> = {
  webshop: "Webshop",
  offline: "Offline",
  wholesale: "Wholesale",
  none: "Without channel",
};

const before = (value: Cents) => `Before: ${cents(value)}`;

/** What "Before" means: the API compares with the span right before. */
const BEFORE_TEXT =
  "Before: the same figure of the span of the same length right before.";

const TRADE_TAX_NOTE =
  "An estimate; the assessment is the tax office's. Every step of the calculation is in";

/**
 * What an answer covers. `previous` of a Profit & Loss holds the figures
 * of the span before, not its days, so only the days of the span are said.
 */
function Covered({
  data,
}: {
  data: { from: string; to: string; days: number };
}) {
  return <Coverage view={{ from: data.from, to: data.to, days: data.days }} />;
}

export function ProfitLossView() {
  return (
    <AccountingPage>
      <ProfitLoss />
    </AccountingPage>
  );
}

function ProfitLoss() {
  const span = useSpan({ periods: true });
  const [state, setState] = useUrlState(VIEW_PARAMS);

  return (
    <>
      <PageHeader
        title="Profit & Loss"
        description="What was earned and what it cost, as the books count it. Click an underlined amount to see its entries."
      />
      <PageBody>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="View of the Profit & Loss"
              className={tabListClass}
            >
              {ACCOUNTING_PROFIT_LOSS_VIEWS.map((view) => (
                <button
                  key={view}
                  type="button"
                  aria-pressed={state.view === view}
                  data-state={state.view === view ? "active" : "inactive"}
                  onClick={() => setState({ view })}
                  className={tabClass}
                >
                  {VIEW_LABEL[view]}
                </button>
              ))}
            </div>
            <SpanFilter span={span} />
          </div>
          <p className="text-13 text-ink-muted">
            Management counts by invoice date. Tax counts as the tax accounts
            do: with EÜR by the day of payment.
          </p>
        </div>

        {span.query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <>
            {state.view === "tax" ? (
              <TaxView query={span.query} />
            ) : (
              <ManagementView query={span.query} />
            )}
            <Profitability query={span.query} />
          </>
        )}

        <Disclaimer />
      </PageBody>
    </>
  );
}

// --- Management ----------------------------------------------------------------

function ManagementView({ query }: { query: AccountingSpanQuery }) {
  const request = { ...query, view: "management" as const };
  const answer = useQuery({
    queryKey: queryKeys.accounting.part("profit-loss", request),
    queryFn: ({ signal }) => api.accounting.profitLoss(request, signal),
    placeholderData: keepPreviousData,
  });
  return (
    <Loaded query={answer} label="Loading the Profit & Loss">
      {(data) => (
        <ManagementFigures
          data={data}
          span={query}
          stale={answer.isPlaceholderData}
        />
      )}
    </Loaded>
  );
}

/** How the cost of goods was worked out, in the words of the answer. */
function costOfGoodsHint(cost: AccountingProfitLossCostOfGoods): string {
  if (cost.fallback) {
    return "The settings ask for the inventory change, but two inventories are missing: the order costs were used.";
  }
  if (cost.method === "inventory_change") {
    const opening = cost.opening
      ? `${cents(cost.opening.value)} of ${day(cost.opening.date)}`
      : "not known";
    const closing = cost.closing
      ? `${cents(cost.closing.value)} of ${day(cost.closing.date)}`
      : "not known";
    return `By inventory change: opening inventory ${opening}, plus goods bought, less closing inventory ${closing}.`;
  }
  return "By order costs: the buying price each paid order kept.";
}

function ManagementFigures({
  data,
  span,
  stale,
}: {
  data: AccountingProfitLossManagement;
  span: AccountingSpanQuery;
  stale: boolean;
}) {
  const basis = data.basis;
  const cost = data.costOfGoods;
  const previous = data.previous;

  const netRevenue = (
    <Drill
      amount={data.netRevenue}
      title="Net revenue"
      span={span}
      filter={{ basis, side: "income" }}
    />
  );
  // The order costs are entries; an inventory change is worked out by the
  // API from two inventories and has no entries of its own.
  const costOfGoods: ReactNode =
    cost.method === "order_costs" ? (
      <Drill
        amount={cost.amount}
        title="Cost of goods sold"
        span={span}
        filter={{ basis, side: "expense", kind: "cost_of_goods_sold" }}
      />
    ) : (
      cents(cost.amount)
    );

  const rows: StatementRow[] = [
    {
      label: "Net revenue",
      value: netRevenue,
      hint: `Without VAT, credit notes taken off. ${before(previous.netRevenue)}`,
    },
    {
      label: "Cost of goods sold",
      value: costOfGoods,
      hint: `${costOfGoodsHint(cost)} ${before(previous.costOfGoods)}`,
    },
    {
      label: "Gross profit",
      value: cents(data.grossProfit),
      strong: true,
      hint: `Margin ${percent(data.grossMargin)}. ${before(previous.grossProfit)}`,
    },
    {
      label: "Operating expenses",
      value: cents(data.operatingExpenses.total),
      hint: `By category below. ${before(previous.operatingExpenses)}`,
    },
    {
      label: "Operating profit",
      value: cents(data.operatingProfit),
      strong: true,
      hint: `Margin ${percent(data.margin)}. ${before(previous.operatingProfit)}, margin ${percent(previous.margin)}`,
    },
    {
      label: "Goods bought",
      value: (
        <Drill
          amount={data.productPurchases}
          title="Goods bought"
          span={span}
          filter={{ basis, side: "expense", kind: "product_purchase" }}
        />
      ),
      hint: "Shown for comparison: not a cost by itself.",
    },
    {
      label: "Investments",
      value: (
        <Drill
          amount={data.investments.total}
          title="Investments"
          span={span}
          filter={{ basis, side: "expense", kind: "asset_purchase" }}
        />
      ),
      hint: "Equipment and other assets: not an expense of these days.",
    },
  ];

  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        stale && "opacity-60 transition-opacity",
      )}
    >
      <div className="flex flex-col gap-1">
        <Covered data={data} />
        <p className="text-13 text-ink-muted">
          {`${BASIS_TEXT[basis]} ${BEFORE_TEXT}`}
        </p>
      </div>

      <Tiles>
        <Tile
          label="Net revenue"
          value={netRevenue}
          detail={before(previous.netRevenue)}
        />
        <Tile
          label="Gross profit"
          value={cents(data.grossProfit)}
          detail={`Margin ${percent(data.grossMargin)}`}
        />
        <Tile
          label="Operating expenses"
          value={cents(data.operatingExpenses.total)}
          detail={before(previous.operatingExpenses)}
        />
        <Tile
          label="Operating profit"
          value={cents(data.operatingProfit)}
          detail={`Margin ${percent(data.margin)}`}
        />
      </Tiles>

      <Card>
        <CardHeader title="Statement" description={BASIS_TEXT[basis]} />
        <CardBody>
          <Statement rows={rows} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Revenue"
          description="What was invoiced, with its VAT."
        />
        <CardBody>
          <RevenueTable revenue={data.revenue} basis={basis} span={span} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Operating expenses"
          description="Every category with spending in these days, as the settings name them. The amount is the net plus the VAT that cannot be deducted."
        />
        <CardBody>
          <ExpenseTable
            caption="Operating expenses by category"
            rows={data.operatingExpenses.categories}
            basis={basis}
            span={span}
            total={data.operatingExpenses.total}
            totalLabel="Operating expenses"
            previous={previous.categories}
          />
        </CardBody>
      </Card>

      {data.investments.categories.length > 0 ? (
        <Card>
          <CardHeader
            title="Investments"
            description="Equipment and other assets: not an expense of these days."
          />
          <CardBody>
            <ExpenseTable
              caption="Investments by category"
              rows={data.investments.categories}
              basis={basis}
              span={span}
              total={data.investments.total}
              totalLabel="Investments"
            />
          </CardBody>
        </Card>
      ) : null}

      <Development analysis={data.series} />
    </div>
  );
}

const moneyCell = "py-2 pr-3 text-right whitespace-nowrap tabular";
const lastMoneyCell = "py-2 text-right whitespace-nowrap tabular";

function AmountCells({ amounts }: { amounts: AccountingAmounts }) {
  return (
    <>
      <td className={moneyCell}>{cents(amounts.vat)}</td>
      <td className={lastMoneyCell}>{cents(amounts.gross)}</td>
    </>
  );
}

function RevenueTable({
  revenue,
  basis,
  span,
}: {
  revenue: AccountingRevenue;
  basis: AccountingEntryBasis;
  span: AccountingSpanQuery;
}) {
  const kinds: Array<{
    kind: AccountingEntryIncomeKind;
    label: string;
    amounts: AccountingAmounts;
  }> = [
    {
      kind: "product_sales",
      label: "Product sales",
      amounts: revenue.productSales,
    },
    {
      kind: "delivery_revenue",
      label: "Delivery revenue",
      amounts: revenue.deliveryRevenue,
    },
    {
      kind: "other_revenue",
      label: "Other revenue",
      amounts: revenue.otherRevenue,
    },
  ];
  return (
    <ScrollX label="Revenue by kind and by channel">
      <table className="w-full min-w-[32rem] text-13">
        <caption className="sr-only">Revenue by kind and by channel</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              Revenue
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Net
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              VAT
            </th>
            <th scope="col" className="py-2 text-right">
              Gross
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {kinds.map((line) => (
            <tr key={line.kind}>
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                {line.label}
              </th>
              <td className={moneyCell}>
                <Drill
                  amount={line.amounts.net}
                  title={line.label}
                  span={span}
                  filter={{ basis, side: "income", kind: line.kind }}
                />
              </td>
              <AmountCells amounts={line.amounts} />
            </tr>
          ))}
          <tr className="font-semibold text-ink">
            <th scope="row" className="py-2.5 pr-3 text-left">
              Revenue
            </th>
            <td className={moneyCell}>
              <Drill
                amount={revenue.total.net}
                title="Revenue"
                span={span}
                filter={{ basis, side: "income" }}
              />
            </td>
            <AmountCells amounts={revenue.total} />
          </tr>
          <tr className="text-ink-muted">
            <th scope="row" className="py-2 pr-3 text-left font-normal">
              Of which corrections
              <span className="block text-xs text-ink-subtle">
                Contained in the lines above:{" "}
                {basis === "cash" ? "refunds" : "credit notes"}
              </span>
            </th>
            <td className={moneyCell}>{cents(revenue.corrections.net)}</td>
            <AmountCells amounts={revenue.corrections} />
          </tr>
          {revenue.byChannel.map((row) => {
            const channel = row.channel;
            return (
              <tr key={channel} className="text-ink-muted">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  Channel: {CHANNEL_LABEL[channel]}
                </th>
                <td className={moneyCell}>
                  {channel === "none" ? (
                    // `GET entries` cannot ask for income without a channel.
                    cents(row.net)
                  ) : (
                    <Drill
                      amount={row.net}
                      title={`Revenue, ${CHANNEL_LABEL[channel]}`}
                      span={span}
                      filter={{ basis, side: "income", channel }}
                    />
                  )}
                </td>
                <AmountCells amounts={row} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollX>
  );
}

/** The development of the span, per day or per month as the API cut it. */
function Development({ analysis }: { analysis: AccountingDashboardAnalysis }) {
  if (analysis.series.length === 0) return null;
  const byDay = analysis.bucket === "day";
  const caption = byDay ? "Development per day" : "Development per month";
  return (
    <Card>
      <CardHeader title={caption} />
      <CardBody>
        <ScrollX label={caption}>
          <table className="w-full min-w-[36rem] text-13">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
                <th scope="col" className="py-2 pr-3">
                  {byDay ? "Day" : "Month"}
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Revenue
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Cost of goods
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Operating expenses
                </th>
                <th scope="col" className="py-2 text-right">
                  Profit
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {analysis.series.map((point) => (
                <tr key={point.key}>
                  <th
                    scope="row"
                    className="py-2 pr-3 text-left font-normal whitespace-nowrap tabular"
                  >
                    {byDay ? day(point.key) : point.key}
                  </th>
                  <td className={moneyCell}>{cents(point.revenue)}</td>
                  <td className={moneyCell}>{cents(point.costOfGoods)}</td>
                  <td className={moneyCell}>
                    {cents(point.operatingExpenses)}
                  </td>
                  <td className={lastMoneyCell}>{cents(point.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      </CardBody>
    </Card>
  );
}

// --- Tax -----------------------------------------------------------------------

function TaxView({ query }: { query: AccountingSpanQuery }) {
  const request = { ...query, view: "tax" as const };
  const answer = useQuery({
    queryKey: queryKeys.accounting.part("profit-loss", request),
    queryFn: ({ signal }) => api.accounting.profitLoss(request, signal),
    placeholderData: keepPreviousData,
  });
  return (
    <Loaded query={answer} label="Loading the Profit & Loss">
      {(data) => (
        <TaxFigures data={data} span={query} stale={answer.isPlaceholderData} />
      )}
    </Loaded>
  );
}

function TaxFigures({
  data,
  span,
  stale,
}: {
  data: AccountingProfitLossTax;
  span: AccountingSpanQuery;
  stale: boolean;
}) {
  const basis = data.basis;
  // With EÜR every line is the money that moved. With balance-sheet
  // accounting the view follows the invoices and has no VAT lines.
  const euer = data.method === "euer";
  const previous = data.previous;

  const rows: StatementRow[] = [
    {
      label: euer ? "Sales received, without VAT" : "Sales, without VAT",
      value: (
        <Drill
          amount={data.income.sales}
          title={euer ? "Sales received, without VAT" : "Sales, without VAT"}
          span={span}
          filter={{ basis, side: "income" }}
        />
      ),
      indent: true,
    },
    {
      label: "Umsatzsteuer received",
      value: euer ? (
        <Drill
          amount={data.income.vatCollected}
          title="Umsatzsteuer received"
          span={span}
          filter={{ basis, side: "income" }}
        />
      ) : (
        cents(data.income.vatCollected)
      ),
      indent: true,
      hint: euer ? "The VAT of the sales received." : undefined,
    },
    {
      label: "VAT refunds from the tax office",
      value: cents(data.income.vatRefunds),
      indent: true,
    },
    {
      label: "Income",
      value: cents(data.income.total),
      strong: true,
      hint: before(previous.income),
    },
    {
      label: euer ? "Goods paid" : "Cost of goods sold",
      value: euer ? (
        <Drill
          amount={data.expenses.goods}
          title="Goods paid"
          span={span}
          filter={{
            basis,
            side: "expense",
            kind: "product_purchase,cost_of_goods_sold",
          }}
        />
      ) : (
        cents(data.expenses.goods)
      ),
      indent: true,
    },
    {
      label: euer ? "Operating expenses paid" : "Operating expenses",
      value: cents(data.expenses.operating.total),
      indent: true,
      hint: "By category below.",
    },
    {
      label: "Vorsteuer paid",
      value: euer ? (
        <Drill
          amount={data.expenses.inputVatPaid}
          title="Vorsteuer paid"
          span={span}
          filter={{ basis, side: "expense" }}
        />
      ) : (
        cents(data.expenses.inputVatPaid)
      ),
      indent: true,
      hint: euer
        ? "The deductible VAT of the expenses that were paid."
        : undefined,
    },
    {
      label: "Umsatzsteuer paid to the tax office",
      value: cents(data.expenses.vatPaid),
      indent: true,
    },
    {
      label: "Expenses",
      value: cents(data.expenses.total),
      strong: true,
      hint: before(previous.expenses),
    },
    {
      label: "Profit",
      value: cents(data.profit),
      strong: true,
      hint: before(previous.profit),
    },
    {
      label: "Assets bought",
      value: (
        <Drill
          amount={data.assetPurchases}
          title="Assets bought"
          span={span}
          filter={{ basis, side: "expense", kind: "asset_purchase" }}
        />
      ),
      hint: "Not deducted: their depreciation is the Steuerberater's.",
    },
  ];

  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        stale && "opacity-60 transition-opacity",
      )}
    >
      <div className="flex flex-col gap-1">
        <Covered data={data} />
        <p className="text-13 text-ink-muted">
          {`${TAX_METHOD_TEXT[data.method]}. ${BASIS_TEXT[basis]} ${BEFORE_TEXT}`}
        </p>
      </div>

      <Tiles className="xl:grid-cols-3">
        <Tile
          label="Income"
          value={cents(data.income.total)}
          detail={before(previous.income)}
        />
        <Tile
          label="Expenses"
          value={cents(data.expenses.total)}
          detail={before(previous.expenses)}
        />
        <Tile
          label="Profit"
          value={cents(data.profit)}
          detail={before(previous.profit)}
        />
      </Tiles>

      <Card>
        <CardHeader
          title={`Statement, ${TAX_METHOD_TEXT[data.method]}`}
          description={BASIS_TEXT[basis]}
        />
        <CardBody>
          <Statement rows={rows} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={euer ? "Operating expenses paid" : "Operating expenses"}
          description="Every category with spending in these days, as the settings name them. The amount is the net plus the VAT that cannot be deducted."
        />
        <CardBody>
          <ExpenseTable
            caption="Operating expenses by category"
            rows={data.expenses.operating.categories}
            basis={basis}
            span={span}
            total={data.expenses.operating.total}
            totalLabel="Operating expenses"
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={`Gewerbesteuer ${data.tradeTax.year}`}
          description={`Always the estimate of the whole year ${data.tradeTax.year}, the year these days end in, whatever the date filter says.`}
        />
        <CardBody className="flex flex-col gap-3">
          <Statement
            rows={[
              {
                label: `Gewerbesteuer ${data.tradeTax.year}, estimate`,
                value: cents(data.tradeTax.tax),
                hint: "No expense of the profit above.",
              },
              {
                label: `Profit of ${data.tradeTax.year} after Gewerbesteuer`,
                value: cents(data.tradeTax.profitAfterTax),
                strong: true,
              },
            ]}
          />
          <p className="text-13 text-ink-muted">
            {TRADE_TAX_NOTE}{" "}
            <Link
              href={routes.accountingTaxCalendar}
              className="text-link hover:underline"
            >
              Tax Calendar & Payments
            </Link>
            .
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
