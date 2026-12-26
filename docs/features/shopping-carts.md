# Shopping Carts

**Status:** Implemented (met only the mock API so far; not seen in a browser, no browser spec)
**API reference:** section 47 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/shopping-carts.md`](../reference/backend/shopping-carts.md)

The API records every cart of the shop from its first product to its paid order: of signed-in customers always, of visitors when they allow analytics. The panel shows these carts in one list with a view per status, one cart in full with its history, the figures of a period, and the periods that decide what a cart counts as. **The panel reads only.** It computes no status, count, rate or amount, changes no cart and sends nothing to a customer. Built on 2026-12-26 (brief: `docs/integration/prompts/admin-panel-carts-consent-discount-analytics.md` in `radhe-api`).

A cart counts as one of four things (`status`), decided by the API at the moment of the request from the periods of the settings:

| `status` | Meaning | Badge |
| -------- | ------- | ----- |
| `active` | Changed within the inactivity period | Active (moving) |
| `inactive` | Quiet for longer, not abandoned yet; an empty cart stays here | Inactive (neutral) |
| `abandoned` | Something in it, unchanged for the abandonment period, never paid | Abandoned (attention) |
| `converted` | Its order was paid | Converted (success) |

`recovered: true` marks a converted cart that had been abandoned before. It is a mark beside the status ("Recovered"), and a filter (`status=recovered`), not a fifth status.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/shopping-carts` | `src/app/(panel)/shopping-carts/page.tsx` | `CartsView` | All Carts |
| `/shopping-carts/active`, `/inactive`, `/abandoned`, `/converted`, `/recovered` | `…/shopping-carts/<status>/page.tsx` | `CartsView status="…"` | The same list with a preset `status` |
| `/shopping-carts/analytics` | `…/shopping-carts/analytics/page.tsx` | `CartAnalyticsView` | Cart Analytics |
| `/shopping-carts/[id]` | `…/shopping-carts/[id]/page.tsx` | `CartView` | One cart |
| `/settings/shopping-carts` | `src/app/(panel)/settings/(shop)/shopping-carts/page.tsx` | `ShoppingCartsSection` | The tab "Shopping carts" of the Shop Settings |

The addresses are `routes.carts`, `cartsActive`, `cartsInactive`, `cartsAbandoned`, `cartsConverted`, `cartsRecovered`, `cartAnalytics`, `cart(id)` and `settingsShoppingCarts`. The menu group **Shopping Carts** (`src/components/shell/nav.ts`, before "Wholesale") has five entries: All Carts, Active Carts, Abandoned Carts, Converted Carts, Cart Analytics. Inactive and Recovered have no entry of their own; they are tabs of the list, and "All Carts" stays marked for them and for the page of a cart.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `carts.read` | The menu group, the lists, a cart, Cart Analytics, reading the tab "Shopping carts" of the Shop Settings (it also opens the entry "Shop settings") |
| `settings.manage` | Saving the periods |
| `customers.read`, `orders.read` | The name of the customer and the order number as links |
| `catalog.read` | The filters Product and Category of the list |
| `discounts.read` | The suggestions of the brand filter (the brand list of the catalogue) |

`carts.read` is the only permission of the module; the role editor lists "Shopping carts" as a read-only row (`src/lib/auth/permissions.ts`). Every page is wrapped in `RequirePermission permission="carts.read"`, and nothing is asked of the API without it.

## What an admin can do

### The list

One page for every view (`CartsView`), on `GET /shopping-carts`, 25 per request, with "Load more" by `nextCursor`.

- **Tabs:** All, Active, Inactive, Abandoned, Converted, Recovered. They are links to the six addresses, each with its number from `counts` (answered with the first page only; the counts follow the other filters, not the status). The filters of the address are carried to the next tab.
- **Columns:** Cart ID (link to the cart), Customer (name, email address, badge Registered or Guest; "Visitor" when `customer` is `null`), Packs (`units`), Total (`totals.total`), Status (with the mark "Recovered"), Created (from 1280 px), Last activity, Order (the number as a link to the order, from 768 px), Marketing consent (Yes, No, "Not known" for `null`; from 1024 px). On phones a card per cart.
- **Filters,** all kept in the address: search (`search`: Cart ID, order number, name or email address), Customer (`customerType`), Created (`from` and `to`, both days or neither), Cart value (typed in euros, sent in cents as `minValue` and `maxValue`), Product (`productId`), Category (`categoryId`), Brand (`brand`: the whole name). Sorting: last activity (the default, newest first), created, value.
- While the filters cannot be sent (one day of two, the first day after the last, a value that is no amount, the lowest above the highest) the list shows "The filters are not complete" with the reason and asks nothing.
- **Fresh data:** the list is read again every 30 seconds (`CART_REFRESH_MS`) and with the button "Refresh".

### One cart

`CartView` on `GET /shopping-carts/{id}`, read again every 30 seconds and with "Refresh".

- **Header:** the Cart ID with a copy button, the status, "Recovered", the customer type.
- **Products:** picture, name, pack size, quantity, unit price, amount, then the bill of the API: Subtotal, Discount (only above zero), Shipping, Total. A product that was deleted reads "Deleted product".
- **History:** every event of `history` as a sentence (`cartEventText`), the newest first: created, added, quantity changed, removed, emptied, checkout started, order placed, order paid, checkout given up. An event type the panel does not know is shown as the API names it.
- **Customer:** name (a link with `customers.read`), email address, type, marketing consent. A visitor has none of them.
- **Checkout and payment:** the status of the checkout (`not_started`, `started` "Waiting for payment", `completed`, `abandoned`), the order number (a link with `orders.read`), the status of the order and of the payment, what was paid.
- **Times:** created, last activity, and when the cart was abandoned, converted or recovered.
- **Reminder:** `reminder` as a read-only note: "Reminder email allowed", or "No reminder email allowed" with the reason (`not_abandoned`, `no_email`, `no_marketing_consent`, `disabled`). **There is no button to send one:** the API has no such call.
- `404 SHOPPING_CART_NOT_FOUND`: "This cart is not recorded" (deleted after the retention period).

### Cart Analytics

`CartAnalyticsView` on `GET /shopping-carts/analytics`, with the period picker of the dashboard (`range`, `from`, `to` in the address) and the customer type (All, Registered, Guest).

- Six tiles from `counts`, each with "Worth …" from `value`: Total carts, Active, Inactive, Abandoned, Converted, Recovered.
- Four tiles: Conversion rate, Abandonment rate (percentages as the API answers them), Average cart value, Recovered revenue.
- The table "Registered and guest" from `customerTypes`.
- Four rankings from `products`: Most added to a cart, Most removed from a cart, Most abandoned, Most purchased.
- A footnote with the periods the figures were counted by (`periods`).

### The periods (Shop Settings, tab "Shopping carts")

`ShoppingCartsSection` on `GET` and `PUT /shopping-carts/settings`: the switch "Record the carts of the shop" (`enabled`), "Inactive after" in minutes (5 to 1440), "Abandoned after" in hours (1 to 720), "Keep the records for" in days (7 to 730). The panel checks the limits; whether the periods fit each other is the API's rule. Its `400 VALIDATION_FAILED` names no field, so the panel shows the sentence of the API in a notice "The periods do not fit each other" ("A cart must become inactive before it is abandoned.", "A cart must be kept longer than it takes to be abandoned."). Without `settings.manage` the form is read only. See [shop settings](shop-settings.md).

## Rules and calculations

- Amounts are cents; percentages are printed as answered. The panel adds, divides and compares nothing, with two exceptions that are no figures: the cart value filter turns euros into cents, and the history is shown in reverse order.
- A status is never worked out here. After the periods are saved the next read answers every cart by the new periods.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/shopping-carts` | The list and the counts of the tabs | `api.shoppingCarts.list` |
| `GET /v1/admin/shopping-carts/{id}` | One cart | `api.shoppingCarts.get` |
| `GET /v1/admin/shopping-carts/analytics` | Cart Analytics | `api.shoppingCarts.analytics` |
| `GET /v1/admin/shopping-carts/settings` | The periods | `api.shoppingCarts.settings` |
| `PUT /v1/admin/shopping-carts/settings` | Saving the periods | `api.shoppingCarts.putSettings` |

Query keys: `queryKeys.shoppingCarts.list`, `.detail`, `.analytics`, `.settings`. Saving the periods puts the answer into the cache and invalidates `queryKeys.shoppingCarts.all`. `ANALYTICS_RANGE_INVALID` shows as "The API refused this period".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/carts/carts-view.tsx` | The list with its tabs, filters and cards |
| `src/features/carts/cart-filters.tsx` | The filters Created, Cart value, Brand, Product |
| `src/features/carts/cart-view.tsx` | The page of a cart |
| `src/features/carts/cart-analytics-view.tsx` | Cart Analytics |
| `src/features/carts/carts.ts` | The views, the words, `cartFilterProblem`, `cartFiltersOf`, `cartEventText`, `reminderText` |
| `src/features/carts/queries.ts` | The reads and the one write |
| `src/features/settings/shopping-carts-section.tsx` | The tab of the Shop Settings |
| `src/lib/api/endpoints/shopping-carts.ts`, `src/lib/api/types/carts.ts` | Endpoint functions and types |
| `src/lib/status/index.ts` | The status tables `cart` and `cartCheckout` |
| `src/features/carts/carts-flows.test.tsx` | The rules, the mock API and every page above |
| `mocks/modules/shopping-carts.ts` | The mock API: the five routes and about twelve demo carts in every state |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** No browser spec opens the pages.
- **No reminder email can be sent**, and no cart can be changed or deleted: the API offers neither.
- The brand filter takes the whole name of a brand, as the API does; a part of a name finds nothing.
- The list does not jump to a new cart between two reads; it shows what the API answered at most 30 seconds ago.
