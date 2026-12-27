# Today (the start page)

**Status:** Implemented
**API reference:** sections 15 (attention overview) and 21 (analytics) of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/analytics.md`](../reference/backend/analytics.md)

The first page after signing in. It has two tabs. **Decisions** lists what waits for a person right now: paid orders to prepare, refunds, returns, problem reports, reviews, quotation requests, pack sizes running low and failed messages. **Analytics** shows the figures of the shop over a period, compared with the period before. Every count, amount, percentage and list on this page is the API's: the panel formats and draws, it never works a figure out from records (the few sums it does make for a caption are named under "Rules and calculations").

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/` | `src/app/(panel)/page.tsx` | `TodayView` | The greeting, the Decisions tab |
| `/?tab=analytics` (`routes.analytics`) | same | `TodayView` with `AnalyticsTab` | The Analytics tab; `range`, `from`, `to` and `granularity` are further parameters of the address |

The navigation entry is "Today" (`src/components/shell/nav.ts`), shown to every admin.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `orders.read` | The Decisions tab: `GET /v1/admin/attention` is asked only with it (`useAttention` in `src/components/shell/sidebar.tsx`) |
| `analytics.read` | The Analytics tab. Read only: the role matrix has no manage column for it |
| `reviews.read` | The group "Reviews to read" |
| `quotations.read` | The group "Quotation requests" |
| `settings.read` | The warning "The shop cannot sell yet" (`ShopBlocked`) |

Without `orders.read` the Decisions tab shows the permission notice of `RequirePermission`. Without `analytics.read` the tab bar is not drawn at all, the address `?tab=analytics` falls back to Decisions and no analytics endpoint is asked. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Decisions

1. Read the header: "Good morning, <first name>", the weekday and date in German time, and "N things wait for a decision" (the sum of the group counts).
2. Read the strip of counts (`AttentionStrip`): one tile per group, each a link to the filtered list.
3. Open a record from a panel (`AttentionPanel`). A panel is drawn only for a group that has rows; its header links to the list ("All N" when the count is larger than the rows shown).
4. When every count is 0, the page says "All clear".

| Group | Count | Rows | Leads to |
| ----- | ----- | ---- | -------- |
| Orders to process | `orders.toProcess` | `orders.items` | `/orders?status=confirmed` |
| Refunds to decide | `refunds.needed` | `refunds.orders` | `/orders?needsRefund=true`; a row opens the order at `#payment` |
| Refunds to send / to look at | `refunds.pending + refunds.failed` | `refunds.items` | `/payments/refunds?status=pending`, or `failed` when one failed (the tile turns red) |
| Returns to decide | `returns.requested` | `returns.items` | `/returns?status=requested` |
| Stock running low | `stock.low` | the pack sizes with `stock.isLow` of `stock.items` | `/catalogue/products?lowStock=true` |
| Failed messages | `notifications.failed` | `notifications.items` | `/communication/notifications?status=failed` |
| Problem reports | `issues.open` | `issues.items` | `/issues?status=open` |
| Reviews to read | `reviews.pending` | none (the overview carries the count only) | `/reviews?status=pending` |
| Quotation requests | `quotations.new` | `quotations.items` | `/quotations?status=new` |

A low-stock row names the product and the pack size, the SKU, the threshold, and "N left" or "Sold out" (quantity 0). The same counts feed the badges of the navigation.

Above both tabs, `ShopBlocked` warns when `settings.integrations.stripeConnected` is `false` or `settings.company.missingForInvoices` is not empty, with a link to the company details or to the connected services ([shop settings](shop-settings.md)).

### Analytics

1. Open the tab. The period picker (`RangePicker`) appears in the page header; the description becomes the resolved period in words ("1 to 24 Oct 2026, compared with 1 to 24 Sep 2026.", `rangeText`).
2. Choose a preset: Today, Yesterday, Last 7 days, This month (the default), Last month, or Custom dates with two date fields. A preset clears the typed days.
3. For a resolved range longer than 31 days a switch "Buckets of the charts" appears: Auto, Days, Weeks, Months.
4. Read the sections. Each loads on its own, shows the API's error with "Try again", and dims its old figures while a new period loads.
5. Switch the figure of the sales chart (Revenue, Orders, Units) and the order of the best sellers (By units, By revenue). These two choices are not kept in the address.

| Section | Endpoint | What is shown |
| ------- | -------- | ------------- |
| KPI tiles (`Tiles` in `analytics-tab.tsx`) | `GET /analytics/summary` | Gross revenue, Net revenue, Paid orders, Average order value, Buyers (with first-time and returning), New customers; smaller: Units sold, Cancelled after payment, Abandoned checkouts, Refunded, Credit notes, Delivered |
| Sales (`SalesSection`) | `GET /analytics/sales` | `LineChart`: the period as a line with an area, the previous period dashed, refunds in red when the figure is revenue; the total of the period above it |
| Best sellers and categories (`ProductsSection`) | `GET /analytics/products?sortBy=` | A list of products with picture, units and revenue each with its change, orders, and the pack sizes on expanding; `ShareBars` of the categories by share of the goods revenue |
| Customers (`CustomersSection`) | `GET /analytics/customers` | Tiles Buyers, First-time buyers, Returning buyers, Repeat rate, New customers; `BarChart` of new customers per bucket; orders and revenue by language; the top customers with a link to each |
| Discount codes (`DiscountsSection`, since 2026-12-26) | `GET /analytics/discounts` | Tiles Orders with a code (with the share of all paid orders), Discount given, Revenue with a code, Discount rate, Average order with and without a code, Customers (with first-time buyers), Cancelled after payment, and the plain count "Abandoned checkouts with a code"; `LineChart` of `series` (Discount given, Revenue or Orders; the previous period dashed); the table of `codes`, the most used first: the code as a link to its page (with `discounts.read`, and only while it exists), "Today" from `current` (Active, Switched off, Expired, Used up, or "Deleted" for `null`), orders, discount given with its share, revenue, average order, discount rate, customers, last used. Free-delivery codes are not counted by the API |
| Payments, refunds and returns (`PaymentsSection`) | `GET /analytics/payments` | `Donut` "How customers paid" (card, PayPal, Klarna, or as the API names the type; wallets count as cards); `Funnel` of the checkouts (Started, Paid, Still open, Failed, Abandoned) with the conversion; refunds by status, reason and method; returns by status and reason |
| Inventory (`InventorySection`) | `GET /analytics/inventory` | The stock now (pack sizes on sale, units on hand, stock value at selling prices, running low, sold out, products sold out); units moved in the period (sold, restocked, returned, released, adjusted); lists Running low, Sold out and Slow movers |
| Where the orders go (`RegionsSection`, since 2026-12-27) | `GET /analytics/regions?limit=` | Tiles Orders, Revenue, Customers, Postcode areas with an order (`areaCount`); the table of `areas` as the API sorted them: the postcode area as its two digits with "xxx" ("60xxx", with the country in front when it is not `DE`), the towns of `cities` with their orders, orders, revenue with `share` as a bar, customers, average order value; `BarChart` of the revenue of `zones` (the first digit, "6xxxx"). "Show more" asks for 50 areas instead of 10 (the API's most), "Show the first 10" goes back. One line says that the figures are the delivery addresses of paid orders and that no IP address is behind them |

Every compared figure is a `Kpi` (`{ value, previous, change }`) and is drawn by `KpiTile` with `Change`: an arrow and the percent, green for good news and red for bad (`invert` for cancellations, refunds, credits and abandoned checkouts), "nothing before" when `change` is `null`.

### The charts

`src/components/data/charts.tsx` draws the charts itself; the panel has no chart library (reason in [`DECISIONS.md`](../../DECISIONS.md), "Analytics"). `LineChart`, `BarChart` and `Donut` are SVG with `role="img"`, coloured with the theme tokens (`--accent` for the period, `--ink-subtle` for the previous one, `--danger-dot` for refunds), sized to their container. The line and the bar chart show a tooltip under the pointer and repeat their numbers as a table for screen readers; the donut has a legend with every value. `ShareBars` and `Funnel` are lists with bars drawn in HTML.

## Rules and calculations

- **Where the orders go shows the digits and the towns the API answers, nothing else.** The panel adds no name of a region and no map: the answer has neither (`postcodeLabel` in `regions-section.tsx`). The bar of a row is as long as its `share`.
- The period lives in the address (`RANGE_PARAMS` in `range.ts`); nothing is sent for the defaults (`queryOf`). Days are calendar days in German time (Europe/Berlin), resolved by the API.
- A custom range is checked before any request (`customProblem`): both days chosen, the first not after the last, at most 731 days (`ANALYTICS_MAX_DAYS`). Until then the tab shows "Choose the period" and asks nothing. `ANALYTICS_RANGE_INVALID` from the API is shown as "The API refused this period".
- Amounts are whole cents with VAT, printed with `formatMoney`; chart axes use `compactMoney` (whole euros, `€1.8k` from 10,000 euros).
- Sums the panel makes for captions only: the total under the sales chart (sum of the points shown), the paid orders in the centre of the donut (sum of `byType[].orders`), the amount in "Refunds to decide" (sum of `paidAmount` of the rows shown) and the header's count of waiting things.
- Shared rules for money and time: [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/attention` | The Decisions tab and the navigation badges | `api.attention.get` |
| `GET /v1/admin/settings` | `ShopBlocked` | `api.settings.get` |
| `GET /v1/admin/analytics/summary` | KPI tiles, the resolved range | `api.analytics.summary` |
| `GET /v1/admin/analytics/sales` | Sales chart | `api.analytics.sales` |
| `GET /v1/admin/analytics/products` | Best sellers, categories | `api.analytics.products` |
| `GET /v1/admin/analytics/customers` | Customers | `api.analytics.customers` |
| `GET /v1/admin/analytics/discounts` | Discount codes | `api.analytics.discounts` |
| `GET /v1/admin/analytics/payments` | Payments, refunds, returns | `api.analytics.payments` |
| `GET /v1/admin/analytics/inventory` | Inventory | `api.analytics.inventory` |
| `GET /v1/admin/analytics/regions` | Where the orders go | `api.analytics.regions` |

Query keys: `queryKeys.attention` (read again every 60 seconds, stale after 30) and `queryKeys.analytics.part(part, query)` (kept for 60 seconds, the previous answer stays as placeholder). The page writes nothing. `queryKeys.attention` is made stale by almost every write of the panel (`invalidation` in `src/lib/api/query-keys.ts`). `limit` is sent by "Where the orders go" only (10, or 50 after "Show more"); the other lists have the API's default length.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/today/today-view.tsx` | `TodayView`, the Decisions tab, the groups (`groupsOf`), `ShopBlocked` |
| `src/features/analytics/analytics-tab.tsx` | The Analytics tab and the KPI tiles |
| `src/features/analytics/range.ts`, `range-picker.tsx` | The period: address parameters, checks, wording, the picker |
| `src/features/analytics/kpi.tsx` | `KpiTile`, `FigureTile`, `Change`, `Section`, number formats |
| `src/features/analytics/{sales,products,customers,discounts,payments,inventory,regions}-section.tsx` | One section each |
| `src/features/analytics/queries.ts` | The queries, one per endpoint |
| `src/components/data/charts.tsx` | `LineChart`, `BarChart`, `Donut`, `ShareBars`, `Funnel` |
| `src/lib/api/endpoints/analytics.ts`, `src/lib/api/types/analytics.ts`, `src/lib/api/types/attention.ts` | Endpoint functions and types |
| `src/features/analytics/analytics-flows.test.tsx` | Component tests of both tabs and of the mock's analytics |
| `e2e/analytics.spec.ts`, `e2e/orders-and-refunds.spec.ts` | Browser tests: the Analytics tab; the start page naming what waits |
| `mocks/modules/analytics.ts`, `mocks/modules/communication.ts` | The mock of analytics, and of `GET /attention` |

## Not built, limits and known gaps

- `summary` also answers `revenue.goods`, `deliveryFees`, `vat`, `netOfVat`, `orders.dispatched`, `returns` and `refunds`; `sales` answers `averageOrderValue` per bucket. The panel shows none of these (the backend's panel workflow does not ask for them).
- The lengths of the best-seller, top-customer and stock lists cannot be chosen (`limit` is not sent).
- "Where the orders go" (2026-12-27) has met only the mock API and no browser. Its area label assumes the German shape of a postcode (two digits and "xxx"), as the brief asks; a postcode of another country is shown the same way with its country in front.
- No export of the figures and no profit figures on this page; profit is per order, see [`order-costs-and-profit.md`](order-costs-and-profit.md).
- `src/features/today/` has no test file of its own; the Decisions tab is exercised by `analytics-flows.test.tsx` and the browser tests.
