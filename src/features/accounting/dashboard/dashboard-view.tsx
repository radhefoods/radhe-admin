"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { PageBody, PageHeader, SectionTitle } from "@/components/shell/page";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingClassification,
  AccountingDashboard,
  AccountingDashboardPerformance,
  AccountingProfitLossCostOfGoods,
  AccountingSpanQuery,
  Cents,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { AccountingPage } from "../shared/access";
import { Drill, type EntryFilter } from "../shared/entries";
import { cents, DASH, day, percent, readable } from "../shared/format";
import {
  ComparisonTile,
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
import { AnalysisCard } from "./analysis";
import { NotificationsCard } from "./notifications";
import { PositionSection } from "./position";
import { TradeTaxCard, VatCard } from "./tax-cards";

// The Accounting Dashboard (38, section 4): `GET dashboard` answers the
// whole screen in one go, every amount ready. The panel prints it and adds
// nothing up. An amount that is a sum of entries of the books opens them
// (`GET entries` under the same span); an amount that is worked out from
// other figures, from invoices or from money movements is printed plainly.

/**
 * The classifications the API counts as operating expenses (`radhe-api`,
 * `OPERATING_CLASSIFICATIONS`): what `operatingExpenses` is the sum of.
 */
const OPERATING: readonly AccountingClassification[] = [
  "operating_expense",
  "labour_expense",
  "marketing_expense",
  "delivery_expense",
  "supplier_service_expense",
  "packaging_expense",
  "administrative_expense",
  "payment_fee_expense",
];

/** The expense entries by invoice date under these classifications. */
function expenseOf(kinds: readonly AccountingClassification[]): EntryFilter {
  return { side: "expense", kind: kinds.join(",") };
}

/** How the cost of goods was worked out, in the words of the answer. */
function costOfGoodsHint(figure: AccountingProfitLossCostOfGoods): string {
  if (figure.method === "inventory_change") {
    const opening = figure.opening
      ? `${cents(figure.opening.value)} on ${day(figure.opening.date)}`
      : DASH;
    const closing = figure.closing
      ? `${cents(figure.closing.value)} on ${day(figure.closing.date)}`
      : DASH;
    return `From the inventories: opening ${opening}, closing ${closing}`;
  }
  return figure.fallback
    ? "The inventories are missing: the buying price each order kept was used"
    : "The buying price each order kept";
}

function Performance({
  performance,
  query,
}: {
  performance: AccountingDashboardPerformance;
  query: AccountingSpanQuery;
}) {
  const costOfGoods = performance.costOfGoods;
  const sales: StatementRow[] = [
    {
      label: "Delivery revenue",
      hint: "Without VAT",
      value: (
        <Drill
          amount={performance.deliveryRevenue}
          title="Delivery revenue"
          span={query}
          filter={{ side: "income", kind: "delivery_revenue" }}
        />
      ),
    },
    {
      label: "Discounts",
      hint: "What discount codes and coins took off, VAT included",
      value: cents(performance.discounts),
    },
    {
      label: "Refunds",
      hint: "Paid in these days, VAT included",
      value: (
        <Drill
          amount={performance.refunds}
          title="Refunds"
          span={query}
          filter={{ basis: "cash", side: "income", sourceType: "refund" }}
        />
      ),
    },
    {
      label: "Goods bought",
      hint: "Shown for comparison, not a cost by itself",
      value: (
        <Drill
          amount={performance.productPurchases}
          title="Goods bought"
          span={query}
          filter={expenseOf(["product_purchase"])}
        />
      ),
    },
    {
      label: "Cost of goods",
      hint: costOfGoodsHint(costOfGoods),
      // From the inventories it is no sum of entries, so nothing opens.
      value:
        costOfGoods.method === "order_costs" ? (
          <Drill
            amount={costOfGoods.amount}
            title="Cost of goods"
            span={query}
            filter={expenseOf(["cost_of_goods_sold"])}
          />
        ) : (
          cents(costOfGoods.amount)
        ),
    },
    {
      label: "Gross profit",
      value: cents(performance.grossProfit.value),
      strong: true,
    },
  ];

  const kinds: Array<{
    label: string;
    amount: Cents;
    of: readonly AccountingClassification[];
  }> = [
    {
      label: "Delivery costs",
      amount: performance.deliveryCosts,
      of: ["delivery_expense"],
    },
    {
      label: "Supplier service costs",
      amount: performance.supplierServiceCosts,
      of: ["supplier_service_expense"],
    },
    {
      label: "Packaging costs",
      amount: performance.packagingCosts,
      of: ["packaging_expense"],
    },
    {
      label: "Marketing expenses",
      amount: performance.marketingExpenses,
      of: ["marketing_expense"],
    },
    {
      label: "Payment fees",
      amount: performance.paymentFees,
      of: ["payment_fee_expense"],
    },
    {
      label: "Labour costs",
      amount: performance.labourCosts,
      of: ["labour_expense"],
    },
    {
      label: "Other expenses",
      amount: performance.otherExpenses,
      of: ["operating_expense", "administrative_expense"],
    },
  ];
  const expenses: StatementRow[] = [
    ...kinds.map((row): StatementRow => ({
      label: row.label,
      value: (
        <Drill
          amount={row.amount}
          title={row.label}
          span={query}
          filter={expenseOf(row.of)}
        />
      ),
    })),
    {
      label: "Operating expenses",
      value: (
        <Drill
          amount={performance.operatingExpenses.value}
          title="Operating expenses"
          span={query}
          filter={expenseOf(OPERATING)}
        />
      ),
      strong: true,
    },
    {
      label: "Operating profit",
      value: cents(performance.operatingProfit.value),
      strong: true,
    },
    {
      label: "Profit after Gewerbesteuer",
      hint: "Of the year: the profit of the tax accounts less the estimated Gewerbesteuer",
      value: cents(performance.profitAfterTradeTax),
    },
  ];

  // A category is data: whatever the settings hold appears here by itself.
  const categories: StatementRow[] = performance.expenseCategories.map(
    (category): StatementRow => ({
      label: category.name,
      hint: readable(category.classification),
      // Without a category (booked by an order itself) no filter names the entries.
      value:
        category.categoryId !== null ? (
          <Drill
            amount={category.amount}
            title={category.name}
            span={query}
            filter={{
              side: "expense",
              categoryId: category.categoryId,
              kind: category.classification,
            }}
          />
        ) : (
          cents(category.amount)
        ),
    }),
  );

  return (
    <section className="flex flex-col gap-4">
      <SectionTitle description="By invoice date. Each figure stands next to the same figure of the days before.">
        Performance
      </SectionTitle>
      <Tiles className="xl:grid-cols-3">
        <ComparisonTile
          label="Gross sales"
          figure={performance.grossSales}
          value={
            <Drill
              amount={performance.grossSales.value}
              title="Gross sales"
              span={query}
              filter={{ side: "income" }}
            />
          }
        />
        <ComparisonTile
          label="Net sales"
          figure={performance.netSales}
          value={
            <Drill
              amount={performance.netSales.value}
              title="Net sales"
              span={query}
              filter={{ side: "income" }}
            />
          }
        />
        <ComparisonTile label="Gross profit" figure={performance.grossProfit} />
        <ComparisonTile
          label="Operating expenses"
          figure={performance.operatingExpenses}
          invert
          value={
            <Drill
              amount={performance.operatingExpenses.value}
              title="Operating expenses"
              span={query}
              filter={expenseOf(OPERATING)}
            />
          }
        />
        <ComparisonTile
          label="Operating profit"
          figure={performance.operatingProfit}
        />
        <Tile
          label="Margin"
          value={percent(performance.margin)}
          detail={<span>before: {percent(performance.previousMargin)}</span>}
        />
      </Tiles>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Sales and cost of goods"
            description="What stands behind the gross profit."
          />
          <CardBody>
            <Statement rows={sales} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Operating expenses by kind"
            description="The sums by classification."
          />
          <CardBody>
            <Statement rows={expenses} />
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader
          title="Operating expenses by category"
          description="Every category with spending in these days, as the settings name them."
        />
        <CardBody>
          {categories.length === 0 ? (
            <p className="text-13 text-ink-muted">
              No spending is booked in these days.
            </p>
          ) : (
            <Statement rows={categories} />
          )}
        </CardBody>
      </Card>
    </section>
  );
}

function Figures({
  data,
  query,
  stale,
}: {
  data: AccountingDashboard;
  query: AccountingSpanQuery;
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
      <Coverage view={data} />
      <Performance performance={data.performance} query={query} />
      <div className="grid gap-6 xl:grid-cols-2">
        <VatCard vat={data.vat} query={query} />
        <TradeTaxCard tradeTax={data.tradeTax} />
      </div>
      <PositionSection position={data.position} />
      <AnalysisCard analysis={data.analysis} />
    </div>
  );
}

function Dashboard() {
  const span = useSpan({ periods: true });
  const query = span.query;
  const dashboard = useQuery({
    queryKey: queryKeys.accounting.part("dashboard", query),
    queryFn: ({ signal }) => api.accounting.dashboard(query ?? {}, signal),
    enabled: query !== null,
    placeholderData: keepPreviousData,
  });
  // While a custom range is not complete nothing of the span is shown.
  const answer = query === null ? undefined : dashboard.data;
  // The notifications are of now, whatever the span: when the dashboard has
  // no answer to show (no complete range, or it failed), they are asked alone.
  const alone = answer === undefined && (query === null || dashboard.isError);
  const notifications = useQuery({
    queryKey: queryKeys.accounting.part("notifications"),
    queryFn: ({ signal }) => api.accounting.notifications(signal),
    enabled: alone,
  });
  const items = answer?.notifications ?? notifications.data?.items;

  return (
    <>
      <PageHeader
        title="Accounting Dashboard"
        description="Sales, costs, profit, taxes and funds at a glance. An underlined amount opens the entries behind it."
      />
      <PageBody>
        <SpanFilter span={span} />
        {items !== undefined ? (
          <NotificationsCard items={items} />
        ) : alone ? (
          <Loaded
            query={notifications}
            label="Loading what needs attention"
            title="What needs attention could not be loaded"
          >
            {(list) => <NotificationsCard items={list.items} />}
          </Loaded>
        ) : null}
        {query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : (
          <Loaded
            query={dashboard}
            label="Loading the dashboard"
            title="The dashboard could not be loaded"
          >
            {(data) => (
              <Figures
                data={data}
                query={query}
                stale={dashboard.isPlaceholderData}
              />
            )}
          </Loaded>
        )}
        <Disclaimer />
      </PageBody>
    </>
  );
}

/** Accounting Dashboard: the figures of a span, what needs attention, where the business stands. */
export function DashboardView() {
  return (
    <AccountingPage>
      <Dashboard />
    </AccountingPage>
  );
}
