# Global search

**Status:** Implemented
**API reference:** sections 4 (`GET /customers?q=`), 8 (`GET /products?q=`) and 9 (`GET /orders?q=`) of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: none of its own

A search over the whole panel that opens on any page: orders and customers by words of the number, the name, the email or the phone, products by words, and every page of the navigation. It has no endpoint of its own; it asks three list endpoints at once and filters the navigation in the browser.

## Pages

None. The search is a dialog (`CommandPalette`) mounted once in the frame of the panel (`src/components/shell/app-shell.tsx`) and available on every page inside it.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `orders.read` | Orders among the results |
| `customers.read` | Customers among the results |
| `catalog.read` | Products among the results |
| The permission of each navigation entry | That page among the results (`visibleNavigation`) |

A lookup the role does not include is not sent at all. An admin with none of the three permissions still finds the pages their role may open. There is no permission for the search itself. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

1. **Open it** with `/` (ignored while typing in a field), with Ctrl+K or ⌘K (works in a field too, and closes the search when it is open), or with the search button of the top bar. It does not open over a dialog that waits for an answer.
2. **Type.** Before anything is typed the list "Go to" shows every page the role may open. The pages are filtered at each keystroke, by the label and the `keywords` of the entry in `src/components/shell/nav.ts`. From two characters on, after 220 ms without typing, the API is asked.
3. **Read the groups**: Orders (number, customer, postcode and city, status, total), Customers (name, email or "The account was closed", a badge when blocked), Products (name, pack sizes with their SKUs, price or "from" price), Pages.
4. **Choose** with the arrow keys and Enter, or by click. The search closes and the panel goes to the record or the page. A form with unsaved changes asks first, as it does for a link (`heldByUnsavedChanges`).
5. **Close** with Esc. The next opening starts empty.

| Result | Asked with | At most | Leads to |
| ------ | ---------- | ------- | -------- |
| Orders | `GET /v1/admin/orders?q=&limit=5` | 5 | `/orders/[id]` |
| Customers | `GET /v1/admin/customers?q=&limit=5` | 5 | `/customers/[id]` |
| Products | `GET /v1/admin/products?q=&limit=6` | 6 | `/catalogue/products/[id]` |
| Pages | Nothing (the navigation) | all that match | The page |

## Rules and calculations

`planSearch` in `src/features/search/classify.ts` decides what is sent:

- Fewer than 2 characters: nothing is asked.
- Something that reads as an order number (`RF-1084`, `rf1084`, `#1084`, `1084`, also a return or refund number such as `RF-1084-R1`: 3 to 9 digits with an optional prefix and suffix) is sent to orders and customers as `RF-<digits>`, and to products as typed, because an article number can be all digits.
- Any other text is sent to orders and customers as typed, up to 100 characters, and to products up to 80 characters unless it contains `@`.

The three lookups run side by side and stand for themselves (`Promise.allSettled`): when one fails, the results of the others are shown with "A part of the search did not answer"; only when all that were asked fail is the error shown. Matching, ranking and the order of the results are the API's. The page filter is a plain "contains" on the lower-cased text.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/orders` | Orders by `q` | `api.orders.list` |
| `GET /v1/admin/customers` | Customers by `q` | `api.customers.list` |
| `GET /v1/admin/products` | Products by `q` | `api.products.list` |

Query key: `queryKeys.search(text)`, kept for 15 seconds, enabled only while the dialog is open. Nothing is written and nothing is invalidated.

## Source files

| File | Role |
| ---- | ---- |
| `src/components/shell/command-palette.tsx` | `CommandPalette`: the dialog, the three lookups, the groups (built on `cmdk`) |
| `src/features/search/classify.ts` | `planSearch`, `hasRemoteSearch` |
| `src/components/shell/app-shell.tsx` | The hotkeys and the mounting |
| `src/components/shell/topbar.tsx` | The search button |
| `src/components/shell/nav.ts` | The pages and their keywords |
| `src/lib/hooks/use-hotkey.ts`, `src/lib/hooks/use-debounced.ts`, `src/lib/unsaved.ts` | Keys, the delay, the unsaved-changes question |
| `src/features/search/classify.test.ts` | Unit tests of `planSearch` |
| `e2e/orders-and-refunds.spec.ts`, `e2e/auth.spec.ts` | Browser tests: finding an order by its number after `/`; Ctrl+K |

How the search sits in the frame is described in [`design-system/navigation.md`](../design-system/navigation.md).

## Not built, limits and known gaps

- Only orders, customers, products and pages are searched. Returns, refunds, invoices, quotations, wholesale products, discount codes, reviews, problem reports, blog posts, FAQ, messages and team members are not; a return or refund number finds its order.
- Digits alone, 3 to 9 of them, are always read as an order number, so customers are asked for `RF-<digits>`: a customer cannot be found here by a short piece of a phone number. The customers list has its own search.
- Pages are found by the navigation entries only: the tabs of the shop settings, a single record page and actions ("new product") are not entries.
- No recent searches, no "show all results" link to a filtered list.
- The search has no page of its own and no state in the address.
