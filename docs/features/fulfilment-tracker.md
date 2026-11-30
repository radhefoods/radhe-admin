# Fulfilment & Returns

**Status:** Implemented
**API reference:** section 33 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/fulfilment-returns.md`](../reference/backend/fulfilment-returns.md)

A report per pack size: the units that left for customers ("Dispatched"), the units that came back ("Returned") and what stays sold ("Net sold"). An admin filters it by period, search, brand and product, opens the orders behind a row, exports it as CSV, and adjusts a figure by hand for what the orders cannot know. Every figure is the API's; the panel adds nothing up. What is counted is summarised in [`business-logic/order-lifecycle.md`](../business-logic/order-lifecycle.md).

## Pages

| Address       | Page file                             | View             | What it shows                                               |
| ------------- | ------------------------------------- | ---------------- | ----------------------------------------------------------- |
| `/fulfilment` | `src/app/(panel)/fulfilment/page.tsx` | `FulfilmentView` | Four totals, the filters, the table, and four dialogs: View orders, Adjust, Export CSV, Adjustment history. |

Navigation: "Fulfilment & Returns", directly below "Orders" (`src/components/shell/nav.ts`).

## Permissions

| Permission      | Allows                                                                    |
| --------------- | ------------------------------------------------------------------------- |
| `orders.read`   | The page, "View orders", "Export CSV", "Adjustment history".              |
| `orders.manage` | "Adjust" on a row and "Take back" on an entry of the history.             |

The report is not asked for without `orders.read`. Without `orders.manage` the "Adjust" button is not rendered (`Can`) and the history has no "Take back". There is no permission of its own. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Read the report (`fulfilment-view.tsx`)

- **Totals** above the table: Dispatched, Returned, Net sold, Pack sizes (with the number of products), from `totals` of the answer, so of every row under the filters and not of the page.
- **Table:** Product (English name, the German name below when it differs, a link to the product; "no longer in the catalogue" without a link when `inCatalogue` is false), Brand, SKU, Pack size, Dispatched, Returned, Net sold, actions. A row adjusted by hand carries the mark "adjusted" with the change on hover. A negative Net sold is shown as it is with the hint "More units came back in this period than left in it."
- **Sort:** a click on a header sorts in its natural direction (numbers largest first, words A to Z), a second click turns it round. On phones a "Sort" filter replaces the headers. The default `dispatched:desc` is kept out of the address.
- **Pages** of 25 with page numbers (`Pagination`); a changed filter goes back to page one.

### Period picker (`period-picker.tsx`)

Today, Yesterday, Last 7 days, This month, Last month, All dates (the default), Custom. The panel turns a preset into two calendar days of German time (`daysOf`) and sends `from` and `to`. "Custom" starts with the days that were shown; either side may stay empty (open). A first day after the last day shows a message and sends no request.

### Search, brand filter, product filter

- **Search** by product name or SKU, sent as `q` from two characters on.
- **Brand filter** (`brand-filter.tsx`): a list to tick with a search inside, fed by `GET …/brands` under the same dates and search, with the number of pack sizes of each brand. Several brands may be chosen. A chosen brand that has nothing under the filters stays in the list so it can be unticked. Pack sizes without a brand cannot be chosen; they appear when no brand is.
- **Product:** a `productId` in the address filters to one product and shows a chip that removes it.
- All filters live in the address (`range`, `from`, `to`, `q`, `brand`, `productId`, `sort`, `page`).

### View orders (`orders-dialog.tsx`)

Per row: the three figures of the pack size for the period of the page, and a table of the orders behind them (order number as a link, customer, placed, dispatched on, status, ordered, dispatched, returned), in pages of 25. Marks say whether an order adds to dispatched or returned, and "dispatched before this period" when only a return counts. Below an order: "N ordered, M delivered" with each correction (from, to, reason, date), and every return of the order for this pack size (number as a link, status, requested and accepted units, completion date, "restocked") with what it adds: "counts: N", "does not count yet", "does not count" or "counted outside this period". When adjustments exist, a line explains the sum ("Orders: … Adjustments: …") above the list of adjustments. A pack size that no longer exists shows "This pack size no longer exists."

### Export CSV (`export-dialog.tsx`)

The dialog opens with the filters of the page. The admin ticks columns (fourteen, the usual seven ticked; "Select all", "Reset"), and may change the brands and the dates; the search and the product are carried over as they are. A line says how many rows will be exported (`totals.packSizes` of a report call with `limit: 1`). "Export CSV" calls `GET …/export` with the filters, the sort of the page and the columns in the order of the list, and writes the answered rows into the answered file name (`saveCsv`). The header line uses the panel's labels for the three figures and the API's labels for the rest (`sheetOf`). No file is written when there are no rows or no column is ticked.

### Adjust by hand (`adjust-dialog.tsx`)

Per row, with `orders.manage`. The dialog shows the figures of the pack size over all dates, two fields ("Dispatched: add or remove units", "Returned: add or remove units") with minus and plus buttons, a live line ("Dispatched 20 → 22 · Returned 2 → 3 · Net sold 18 → 19"), the day the adjustment counts for (today by default) and a reason. Net sold has no field: it is always Dispatched minus Returned. The dialog says that this changes the report only; orders, returns and stock stay as they are. After saving, a toast restates the change and the new figures, and everything of the tracker is read again. Below the form: the adjustments of this pack size, each with "Take back".

### Adjustment history (`history-dialog.tsx`, `adjustment-list.tsx`)

Every adjustment, newest first, in pages of 25: the change, the day it counts for, the pack size, the figures over all dates before and after, the reason, who and when. An entry is never changed or deleted. "Take back" opens the Adjust dialog with the opposite numbers and a reason that names the entry (`takeBackOf`); both entries stay in the history.

## Rules and calculations

- The panel calculates only the days of a preset and the preview of an adjustment. "Last 7 days" is today and the six days before; "This month" runs from the first to today; days are those of Europe/Berlin (`berlinDay`).
- An adjustment is refused before sending (`adjustmentProblem`) for what the API refuses with `409 FULFILMENT_ADJUSTMENT_INVALID`: both numbers 0, a figure below zero, more returned than dispatched. The check is against the figures over all dates (`useFulfilmentFigures`).
- Units: whole numbers that may be negative, up to seven digits (`parseUnits`). Reason: 5 to 500 characters (`FULFILMENT_ADJUSTMENT_RULES`). Date: today or earlier.
- The names of the three figures are in one place, `FIGURE_LABEL` in `fulfilment.ts`.
- What counts as dispatched and returned is the backend's rule: [`reference/backend/fulfilment-returns.md`](../reference/backend/fulfilment-returns.md) section 2.

## API calls

| Call                                                      | Used for                                         | Endpoint function            |
| --------------------------------------------------------- | ------------------------------------------------ | ---------------------------- |
| `GET /v1/admin/fulfilment-tracker`                        | The report; the row count of the export; the all-dates figures of one pack size (`variantId`, `limit: 1`) | `api.fulfilment.report` |
| `GET /v1/admin/fulfilment-tracker/brands`                 | The brand filter                                 | `api.fulfilment.brands`      |
| `GET /v1/admin/fulfilment-tracker/variants/{variantId}`   | View orders                                      | `api.fulfilment.variant`     |
| `GET /v1/admin/fulfilment-tracker/export`                 | The rows of the CSV file                         | `api.fulfilment.export`      |
| `GET /v1/admin/fulfilment-tracker/adjustments`            | The history, of all or of one pack size          | `api.fulfilment.adjustments` |
| `POST /v1/admin/fulfilment-tracker/adjustments`           | A new adjustment                                 | `api.fulfilment.adjust`      |

Query keys: `queryKeys.fulfilment.report`, `.brands`, `.variant`, `.adjustments`. An adjustment invalidates `queryKeys.fulfilment.all` and nothing else. Errors of the page appear in the table with "Try again"; errors of a dialog appear inside it. For `FULFILMENT_ADJUSTMENT_INVALID` the API's own message is shown and the figures are read again.

## Source files

| File                                           | Role                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `src/features/fulfilment/fulfilment-view.tsx`  | The page: totals, filters, table, the state of the dialogs.        |
| `src/features/fulfilment/fulfilment.ts`        | Labels, presets and days, sort, export sheet, adjustment checks, words. |
| `src/features/fulfilment/period-picker.tsx`    | The period picker.                                                 |
| `src/features/fulfilment/brand-filter.tsx`     | The brand filter.                                                  |
| `src/features/fulfilment/orders-dialog.tsx`    | View orders.                                                       |
| `src/features/fulfilment/export-dialog.tsx`    | Export CSV.                                                        |
| `src/features/fulfilment/adjust-dialog.tsx`    | Adjust.                                                            |
| `src/features/fulfilment/history-dialog.tsx`, `adjustment-list.tsx` | Adjustment history and the list of entries.   |
| `src/features/fulfilment/queries.ts`           | The queries and `useAdjustFulfilment`.                             |
| `src/lib/api/endpoints/fulfilment.ts`, `src/lib/api/types/fulfilment.ts` | Endpoint functions and types.            |
| `src/features/fulfilment/fulfilment.test.ts`   | Periods, sort, words, export sheet, adjustment checks.             |
| `src/features/fulfilment/fulfilment-flows.test.tsx` | The page, each dialog, permissions, and the mock's counting rules. |
| `e2e/fulfilment.spec.ts`                       | Navigation, period, View orders, export, an adjustment, a viewer.  |
| `mocks/modules/fulfilment.ts`                  | The mock endpoints.                                                |

## Not built, limits and known gaps

- No page of the panel links to the report of one product; the `productId` filter works only when the address names it.
- `FULFILMENT_ADJUSTMENT_RULES.unitsMax` (1 000 000) is not checked by the form, which accepts up to seven digits; the API decides.
- A status step of an order, a completed return or a refunded report does not invalidate the tracker's queries. The report is read again when it is older than 20 seconds (the default of `src/lib/query/client.ts`) or the window gets the focus back.
- "View orders" does not show the delivery method, the tracking number, the payment status or the reason of a return, which the API answers.
- The tracker shows no money and does not change stock, by the backend's design (section 4 of the specification).
