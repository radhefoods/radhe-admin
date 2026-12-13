"use client";

import { Fragment } from "react";
import { ScrollX } from "@/components/ui/scroll-x";
import type {
  AccountingEntryBasis,
  AccountingExpenseCategoryRow,
  AccountingSpanQuery,
  Cents,
  Id,
} from "@/lib/api/types";
import { Drill } from "../shared/entries";
import { cents, count, readable } from "../shared/format";

// The expenses of a Profit & Loss by category and subcategory (38, 11).
// The categories are data: a category the owner creates appears here by
// itself. Every sum is the API's; the amount of a row opens its entries.

/** What the span before answered for a category (the management view only). */
export interface PreviousCategory {
  categoryId: Id | null;
  name: string;
  amount: Cents;
}

/**
 * The amount of the same category in the span before, as the API listed
 * it. `undefined`: the API did not list the category for that span.
 */
function previousOf(
  previous: readonly PreviousCategory[],
  row: AccountingExpenseCategoryRow,
): Cents | undefined {
  return previous.find(
    (entry) => entry.categoryId === row.categoryId && entry.name === row.name,
  )?.amount;
}

const cell = "py-2 pr-3 text-right whitespace-nowrap tabular";

export function ExpenseTable({
  caption,
  rows,
  basis,
  span,
  total,
  totalLabel,
  previous,
}: {
  /** What the table lists, for screen readers. */
  caption: string;
  rows: readonly AccountingExpenseCategoryRow[];
  /** The basis the figures were counted on, as the answer states it. */
  basis: AccountingEntryBasis;
  span: AccountingSpanQuery;
  /** The sum of the group, as the API answered it. */
  total: Cents;
  totalLabel: string;
  /** The categories of the span before; left out where the API has none. */
  previous?: readonly PreviousCategory[];
}) {
  if (rows.length === 0) {
    return (
      <p className="text-13 text-ink-muted">Nothing is booked in these days.</p>
    );
  }
  return (
    <ScrollX label={caption}>
      <table className="w-full min-w-[44rem] text-13">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              Category
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Amount
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Net
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              VAT
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              VAT not deductible
            </th>
            <th
              scope="col"
              className={previous ? "py-2 pr-3 text-right" : "py-2 text-right"}
            >
              Entries
            </th>
            {previous ? (
              <th scope="col" className="py-2 text-right">
                Before
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => {
            // One subcategory row without a subcategory says what the
            // category row says already.
            const only = row.subcategories[0];
            const parts =
              row.subcategories.length === 1 && only?.subcategoryId === null
                ? []
                : row.subcategories;
            const categoryId = row.categoryId;
            return (
              <Fragment
                key={`${row.categoryId ?? "none"}-${row.classification}`}
              >
                <tr className="align-top">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <span className="font-medium text-ink">{row.name}</span>
                    <span className="block text-xs text-ink-subtle">
                      {readable(row.classification)}
                    </span>
                  </th>
                  <td className={cell}>
                    {categoryId === null ? (
                      // Booked by an order itself or without a category:
                      // `GET entries` has no filter that names only these.
                      cents(row.amount)
                    ) : (
                      <Drill
                        amount={row.amount}
                        title={row.name}
                        span={span}
                        filter={{
                          basis,
                          side: "expense",
                          categoryId,
                          kind: row.classification,
                        }}
                      />
                    )}
                  </td>
                  <td className={cell}>{cents(row.net)}</td>
                  <td className={cell}>{cents(row.vat)}</td>
                  <td className={cell}>{cents(row.nonDeductibleVat)}</td>
                  <td
                    className={
                      previous
                        ? cell
                        : "py-2 text-right whitespace-nowrap tabular"
                    }
                  >
                    {count(row.count)}
                  </td>
                  {previous ? (
                    <td className="py-2 text-right whitespace-nowrap tabular">
                      {cents(previousOf(previous, row))}
                    </td>
                  ) : null}
                </tr>
                {parts.map((part) => {
                  const subcategoryId = part.subcategoryId;
                  return (
                    <tr
                      key={part.subcategoryId ?? "none"}
                      className="align-top text-ink-muted"
                    >
                      <th
                        scope="row"
                        className="py-2 pr-3 pl-4 text-left font-normal"
                      >
                        {part.name}
                      </th>
                      <td className={cell}>
                        {categoryId === null || subcategoryId === null ? (
                          cents(part.amount)
                        ) : (
                          <Drill
                            amount={part.amount}
                            title={`${row.name}: ${part.name}`}
                            span={span}
                            filter={{
                              basis,
                              side: "expense",
                              categoryId,
                              subcategoryId,
                              kind: row.classification,
                            }}
                          />
                        )}
                      </td>
                      <td className={cell}>{cents(part.net)}</td>
                      <td className={cell}>{cents(part.vat)}</td>
                      <td className={cell}>{cents(part.nonDeductibleVat)}</td>
                      <td
                        className={
                          previous
                            ? cell
                            : "py-2 text-right whitespace-nowrap tabular"
                        }
                      >
                        {count(part.count)}
                      </td>
                      {previous ? <td className="py-2" /> : null}
                    </tr>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-line-strong font-semibold text-ink">
            <th scope="row" className="py-2.5 pr-3 text-left">
              {totalLabel}
            </th>
            <td className={cell}>{cents(total)}</td>
            <td colSpan={previous ? 5 : 4} />
          </tr>
        </tfoot>
      </table>
    </ScrollX>
  );
}
