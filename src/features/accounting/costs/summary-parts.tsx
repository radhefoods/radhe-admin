"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Fragment, useState, type ReactNode } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import { ScrollX } from "@/components/ui/scroll-x";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  FactRows,
} from "@/components/ui/surface";
import { Drill } from "@/features/accounting/shared/entries";
import { cents, count, readable } from "@/features/accounting/shared/format";
import {
  Loaded,
  Statement,
  Tile,
  Tiles,
} from "@/features/accounting/shared/parts";
import {
  Coverage,
  CUSTOM_RANGE_HINT,
  type Span,
} from "@/features/accounting/shared/span";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingCostSummary,
  AccountingCostTotals,
  AccountingExpenseCategoryRow,
  AccountingExpenseSums,
  AccountingExpenseSupplierRow,
  AccountingSpanQuery,
  AccountingSupplierCosts,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";

// What Purchase Invoices, Business Expenses and Delivery and Supplier Costs
// share (38): the summary of a section of the menu. The five summaries have
// one shape (`AccountingCostSummary`); delivery and supplier add a few
// figures of their own, which a screen puts in front (`lead`). Every figure
// is printed as the API answered it: nothing is added up here.

type SpanQuery = AccountingSpanQuery | null;

/**
 * The classifications of the rows of an answer, as `kind` of `GET entries`
 * takes them (several, separated by commas). A category row is the expense
 * entries of one category and one classification, and the totals and the
 * supplier rows are of the same entries: so these kinds, under the same
 * span, name the entries of the whole section. `null` without a row: there
 * is nothing to open.
 */
export function kindsOf(
  categories: readonly AccountingExpenseCategoryRow[],
): string | null {
  const kinds = [...new Set(categories.map((row) => row.classification))];
  return kinds.length > 0 ? kinds.join(",") : null;
}

/** The cost of the whole section (`totals.amount`), opened as its entries. */
export function SectionCost({
  data,
  title,
  spanQuery,
}: {
  data: AccountingCostSummary;
  /** What the figure is called on the screen. */
  title: string;
  spanQuery: SpanQuery;
}) {
  const kinds = kindsOf(data.categories);
  if (kinds === null) return <>{cents(data.totals.amount)}</>;
  return (
    <Drill
      amount={data.totals.amount}
      title={title}
      span={spanQuery}
      filter={{ side: "expense", kind: kinds }}
    />
  );
}

// --- The tables ---------------------------------------------------------------

const HEAD_ROW =
  "border-b border-line text-left text-xs font-medium text-ink-subtle";
const NUMBER = "py-2 pr-3 text-right whitespace-nowrap tabular";

/** The sums every row of a category, a subcategory and a supplier carries. */
const SUM_HEADS = [
  "Entries",
  "Net",
  "VAT",
  "Gross",
  "Deductible Vorsteuer",
  "VAT not deductible",
  "Reverse charge VAT",
] as const;

function SumHeads() {
  return (
    <>
      {SUM_HEADS.map((head) => (
        <th
          key={head}
          scope="col"
          className="py-2 pr-3 text-right align-bottom"
        >
          {head}
        </th>
      ))}
      <th scope="col" className="py-2 text-right align-bottom">
        Cost
      </th>
    </>
  );
}

function SumCells({
  sums,
  cost,
}: {
  sums: AccountingExpenseSums;
  /** The cost of the row: plain, or a `<Drill>` on its entries. */
  cost: ReactNode;
}) {
  return (
    <>
      <td className={NUMBER}>{count(sums.count)}</td>
      <td className={NUMBER}>{cents(sums.net)}</td>
      <td className={NUMBER}>{cents(sums.vat)}</td>
      <td className={NUMBER}>{cents(sums.gross)}</td>
      <td className={NUMBER}>{cents(sums.deductibleVat)}</td>
      <td className={NUMBER}>{cents(sums.nonDeductibleVat)}</td>
      <td className={NUMBER}>{cents(sums.reverseChargeVat)}</td>
      <td className="py-2 text-right font-medium whitespace-nowrap text-ink tabular">
        {cost}
      </td>
    </>
  );
}

const COST_HINT = "Cost is net plus the VAT that cannot be deducted.";

function NothingBooked() {
  return (
    <p className="text-13 text-ink-muted">
      Nothing is booked here in these days. Only approved documents count.
    </p>
  );
}

function CategoryCard({
  rows,
  spanQuery,
}: {
  rows: readonly AccountingExpenseCategoryRow[];
  spanQuery: SpanQuery;
}) {
  const [withSubcategories, setWithSubcategories] = useState(true);
  const hasSubcategories = rows.some((row) => row.subcategories.length > 0);
  return (
    <Card>
      <CardHeader
        title="By category"
        description={`By invoice date. ${COST_HINT}`}
        actions={
          hasSubcategories ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setWithSubcategories((shown) => !shown)}
            >
              {withSubcategories ? "Hide subcategories" : "Show subcategories"}
            </Button>
          ) : undefined
        }
      />
      <CardBody>
        {rows.length === 0 ? (
          <NothingBooked />
        ) : (
          <ScrollX label="Spending by category">
            <table className="w-full min-w-[58rem] text-13">
              <caption className="sr-only">Spending by category</caption>
              <thead>
                <tr className={HEAD_ROW}>
                  <th scope="col" className="py-2 pr-3 align-bottom">
                    Category
                  </th>
                  <SumHeads />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => {
                  const categoryId = row.categoryId;
                  const key = `${categoryId ?? "none"}|${row.classification}`;
                  return (
                    <Fragment key={key}>
                      <tr className="align-top">
                        <th
                          scope="row"
                          className="py-2 pr-3 text-left font-medium text-ink"
                        >
                          {row.name}
                          <span className="block text-xs font-normal text-ink-subtle">
                            {readable(row.classification)}
                          </span>
                        </th>
                        <SumCells
                          sums={row}
                          cost={
                            // Without a category of the settings the entries
                            // cannot be named: the amount is printed plainly.
                            categoryId === null ? (
                              cents(row.amount)
                            ) : (
                              <Drill
                                amount={row.amount}
                                title={row.name}
                                span={spanQuery}
                                filter={{
                                  side: "expense",
                                  kind: row.classification,
                                  categoryId,
                                }}
                              />
                            )
                          }
                        />
                      </tr>
                      {withSubcategories
                        ? row.subcategories.map((sub) => {
                            const subcategoryId = sub.subcategoryId;
                            return (
                              <tr
                                key={subcategoryId ?? "none"}
                                className="align-top text-ink-muted"
                              >
                                <th
                                  scope="row"
                                  className="py-2 pr-3 pl-5 text-left font-normal"
                                >
                                  {sub.name}
                                </th>
                                <SumCells
                                  sums={sub}
                                  cost={
                                    categoryId === null ||
                                    subcategoryId === null ? (
                                      cents(sub.amount)
                                    ) : (
                                      <Drill
                                        amount={sub.amount}
                                        title={`${row.name}: ${sub.name}`}
                                        span={spanQuery}
                                        filter={{
                                          side: "expense",
                                          kind: row.classification,
                                          categoryId,
                                          subcategoryId,
                                        }}
                                      />
                                    )
                                  }
                                />
                              </tr>
                            );
                          })
                        : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </ScrollX>
        )}
      </CardBody>
    </Card>
  );
}

function SupplierCard({
  rows,
  kinds,
  spanQuery,
}: {
  rows: readonly AccountingExpenseSupplierRow[];
  /** The kinds of the section; `null`: nothing to open. */
  kinds: string | null;
  spanQuery: SpanQuery;
}) {
  return (
    <Card>
      <CardHeader
        title="By supplier"
        description={`By invoice date, the largest cost first. ${COST_HINT}`}
      />
      <CardBody>
        {rows.length === 0 ? (
          <NothingBooked />
        ) : (
          <ScrollX label="Spending by supplier">
            <table className="w-full min-w-[58rem] text-13">
              <caption className="sr-only">Spending by supplier</caption>
              <thead>
                <tr className={HEAD_ROW}>
                  <th scope="col" className="py-2 pr-3 align-bottom">
                    Supplier
                  </th>
                  <SumHeads />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => {
                  const partyKey = row.partyKey;
                  return (
                    <tr key={partyKey ?? "none"} className="align-top">
                      <th
                        scope="row"
                        className="py-2 pr-3 text-left font-medium text-ink"
                      >
                        {row.name}
                      </th>
                      <SumCells
                        sums={row}
                        cost={
                          partyKey === null || kinds === null ? (
                            cents(row.amount)
                          ) : (
                            <Drill
                              amount={row.amount}
                              title={row.name}
                              span={spanQuery}
                              filter={{
                                side: "expense",
                                kind: kinds,
                                party: partyKey,
                              }}
                            />
                          )
                        }
                      />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollX>
        )}
      </CardBody>
    </Card>
  );
}

function TotalsCard({
  totals,
  previous,
  cost,
}: {
  totals: AccountingCostTotals;
  previous: AccountingCostTotals;
  /** The cost of these days, as a `<Drill>`. */
  cost: ReactNode;
}) {
  const rows: {
    label: string;
    hint?: string;
    now: ReactNode;
    before: string;
    strong?: boolean;
  }[] = [
    { label: "Net", now: cents(totals.net), before: cents(previous.net) },
    {
      label: "VAT on the invoices",
      now: cents(totals.vat),
      before: cents(previous.vat),
    },
    { label: "Gross", now: cents(totals.gross), before: cents(previous.gross) },
    {
      label: "Deductible Vorsteuer",
      now: cents(totals.deductibleVat),
      before: cents(previous.deductibleVat),
    },
    {
      label: "VAT that cannot be deducted",
      now: cents(totals.nonDeductibleVat),
      before: cents(previous.nonDeductibleVat),
    },
    {
      label: "Cost",
      hint: "Net plus the VAT that cannot be deducted",
      now: cost,
      before: cents(previous.amount),
      strong: true,
    },
    {
      label: "Entries",
      now: count(totals.count),
      before: count(previous.count),
    },
  ];
  return (
    <Card>
      <CardHeader
        title="Totals"
        description="By invoice date, next to the same number of days right before."
      />
      <CardBody>
        <ScrollX label="Totals of these days and of the span before">
          <table className="w-full text-13">
            <caption className="sr-only">
              Totals of these days and of the span before
            </caption>
            <thead>
              <tr className={HEAD_ROW}>
                <th scope="col" className="py-2 pr-3">
                  <span className="sr-only">Figure</span>
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  These days
                </th>
                <th scope="col" className="py-2 text-right">
                  The span before
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.label} className="align-top">
                  <th
                    scope="row"
                    className={cn(
                      "py-2 pr-3 text-left",
                      row.strong
                        ? "font-semibold text-ink"
                        : "font-normal text-ink-muted",
                    )}
                  >
                    {row.label}
                    {row.hint ? (
                      <span className="block text-xs font-normal text-ink-subtle">
                        {row.hint}
                      </span>
                    ) : null}
                  </th>
                  <td
                    className={cn(
                      NUMBER,
                      "text-ink",
                      row.strong && "font-semibold",
                    )}
                  >
                    {row.now}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap text-ink-muted tabular">
                    {row.before}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      </CardBody>
    </Card>
  );
}

/** How many documents of the span are paid, paid privately, recurring. */
function DocumentCountsCard({ data }: { data: AccountingCostSummary }) {
  return (
    <Card>
      <CardHeader
        title="Documents of these days"
        description="How many approved documents, by invoice date."
      />
      <CardBody>
        <FactRows
          rows={[
            ...data.byPaymentStatus.map((entry) => ({
              label: (
                <StatusBadge kind="accountingPayment" value={entry.status} />
              ),
              value: count(entry.count),
            })),
            { label: "Paid privately", value: count(data.paidPrivately) },
            { label: "Recurring", value: count(data.recurring) },
          ]}
        />
      </CardBody>
    </Card>
  );
}

// --- The summary of a section ---------------------------------------------------

function SummaryFigures<T extends AccountingCostSummary>({
  data,
  what,
  spanQuery,
  lead,
}: {
  data: T;
  what: string;
  spanQuery: SpanQuery;
  lead?: ((data: T) => ReactNode) | undefined;
}) {
  const kinds = kindsOf(data.categories);
  return (
    <>
      <Coverage view={data} />
      <Tiles>
        <Tile
          label={what}
          value={<SectionCost data={data} title={what} spanQuery={spanQuery} />}
          detail={
            <>
              <span>{plural(data.totals.count, "entry", "entries")}</span>
              <span>before: {cents(data.previousTotals.amount)}</span>
            </>
          }
        />
        <Tile
          label="Paid in these days"
          value={cents(data.paid)}
          detail="By the day the money moved, VAT included"
        />
        <Tile
          label="Unpaid now"
          value={cents(data.outstanding.amount)}
          detail={`${plural(data.outstanding.count, "document")}, whatever the days chosen`}
        />
        <Tile
          label="Overdue now"
          value={cents(data.overdue.amount)}
          detail={`${plural(data.overdue.count, "document")}, whatever the days chosen`}
          {...(data.overdue.count > 0 ? { tone: "danger" as const } : {})}
        />
      </Tiles>
      {lead ? lead(data) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <TotalsCard
          totals={data.totals}
          previous={data.previousTotals}
          cost={<SectionCost data={data} title={what} spanQuery={spanQuery} />}
        />
        <DocumentCountsCard data={data} />
      </div>
      <CategoryCard rows={data.categories} spanQuery={spanQuery} />
      <SupplierCard rows={data.suppliers} kinds={kinds} spanQuery={spanQuery} />
    </>
  );
}

/**
 * The summary of one section under the date filter of its screen: asked
 * for, awaited and printed. While a custom range is not complete nothing
 * is asked and the hint stands in its place.
 */
export function CostSummary<T extends AccountingCostSummary>({
  name,
  span,
  load,
  label,
  what,
  lead,
}: {
  /** The name of the answer among the queries: `purchases-summary`. */
  name: string;
  span: Span;
  /** The summary route of the section (`api.accounting.summaries.…`). */
  load: (query: AccountingSpanQuery, signal: AbortSignal) => Promise<T>;
  /** Said while the answer is on the way. */
  label: string;
  /** What the cost of the section is called: "Delivery costs". */
  what: string;
  /** The figures only this section has, between the tiles and the tables. */
  lead?: (data: T) => ReactNode;
}) {
  const spanQuery = span.query;
  const query = useQuery({
    queryKey: queryKeys.accounting.part(name, spanQuery),
    queryFn: ({ signal }) => load(spanQuery ?? {}, signal),
    enabled: spanQuery !== null,
    placeholderData: keepPreviousData,
  });
  if (spanQuery === null) {
    return <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>;
  }
  return (
    <Loaded query={query} label={label}>
      {(data) => (
        <div
          aria-busy={query.isPlaceholderData || undefined}
          className={cn(
            "flex flex-col gap-6",
            query.isPlaceholderData && "opacity-60 transition-opacity",
          )}
        >
          <SummaryFigures
            data={data}
            what={what}
            spanQuery={spanQuery}
            lead={lead}
          />
        </div>
      )}
    </Loaded>
  );
}

// --- What `purchases/summary` and `costs/supplier` add ---------------------------

/**
 * Goods bought against goods sold, and the suppliers' service charges:
 * one and the same answer on Purchase Invoices and on the Supplier tab.
 */
export function SupplierFigures({
  data,
  spanQuery,
}: {
  data: AccountingSupplierCosts;
  spanQuery: SpanQuery;
}) {
  return (
    <Card>
      <CardHeader
        title="Goods and service charges"
        description="Goods bought are not a cost by themselves: they are shown next to the goods of the orders that were sold."
      />
      <CardBody>
        <Statement
          rows={[
            {
              label: "Goods on supplier invoices",
              hint: "By invoice date",
              value: (
                <Drill
                  amount={data.purchases}
                  title="Goods on supplier invoices"
                  span={spanQuery}
                  filter={{ side: "expense", kind: "product_purchase" }}
                />
              ),
            },
            {
              label: "Goods of the orders sold",
              hint: "At the buying price each order kept",
              value: (
                <Drill
                  amount={data.fulfilledPurchases}
                  title="Goods of the orders sold"
                  span={spanQuery}
                  filter={{
                    side: "expense",
                    kind: "cost_of_goods_sold",
                    sourceType: "order",
                  }}
                />
              ),
            },
            {
              label: "Goods sold, not invoiced yet",
              hint: "Goods sold for which no supplier invoice is booked yet; never below zero",
              value: cents(data.notInvoiced),
            },
            {
              label: "Service charges of suppliers",
              hint: "By invoice date",
              value: (
                <Drill
                  amount={data.serviceCharges}
                  title="Service charges of suppliers"
                  span={spanQuery}
                  filter={{
                    side: "expense",
                    kind: "supplier_service_expense",
                  }}
                />
              ),
            },
          ]}
        />
      </CardBody>
    </Card>
  );
}
