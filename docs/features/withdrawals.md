# Withdrawals

**Status:** Implemented (met only the mock API so far; not seen in a browser, no browser spec)
**API reference:** section 43 of `docs/api/admin-api.md` in `radhe-api` · backend rules: `docs/features/withdrawals.md` in `radhe-api`. The copies of the backend documents inside this repository (`docs/api/admin-api-reference.md`, `docs/reference/backend/`) are older than this feature and do not hold it yet; they are replaced from `radhe-api`, never edited here.

A customer declares in the shop, without signing in, that they withdraw from a contract ("Vertrag widerrufen"): name, order number, email address and, if they wish, which goods. The API keeps the declaration as written with the time of the server, sends the customer a confirmation of receipt and the company email a heads-up, and links the declaration to an order **when the order number and the email address are those of one order**. A declaration with a slip in the number, or sent from another address, is kept all the same and has no order.

The panel shows the declarations of an order on the page of that order, lists all of them, and lets an admin link a declaration without an order to its order by hand. **Nothing about an order changes with any of it:** cancelling, returning and refunding stay the buttons of the order. Built on 2026-12-24 (brief: `docs/integration/prompts/admin-panel-youtube-withdrawals-legal-pages.md` in `radhe-api`).

A declaration (`Withdrawal` in `src/lib/api/types/withdrawals.ts`):

| Field | Meaning |
| ----- | ------- |
| `name`, `orderNumber`, `email`, `items` | As the customer wrote them. `orderNumber` may name no order, or another one than `order`. `items` is `null` when nothing was said, and may have line breaks. |
| `locale` | The language of the confirmation of receipt. |
| `receivedAt` | When the declaration reached the server. |
| `order` | `{ id, orderNumber, how, linkedByAdmin, linkedAt }`, or `null`: no order was found and none was linked. |
| `order.how` | `automatic`: by the number and the address the customer wrote; that link is fixed. `manual`: by an admin; it can be changed and taken away. |

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/withdrawals` | `src/app/(panel)/withdrawals/page.tsx` | `WithdrawalsView` | Every declaration, newest first, with its order or "No order" |
| `/orders/[id]` | (the order page, see [orders](orders.md)) | `OrderWithdrawalsCard` | The card "Withdrawal declared" for an order with a declaration |

The address is `routes.withdrawals`. "Withdrawals" follows "Problem reports" in the Orders group of `src/components/shell/nav.ts`. The details of a declaration are a dialog, kept in the address as `?withdrawal=<id>`; there is no page per declaration. The filters are kept in the address too (`order`, `email`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `orders.read` | The menu entry and its count, the list, the details, the card on the order page |
| `orders.manage` | "Link to an order", "Change order", "Remove link" |

The list is wrapped in `RequirePermission permission="orders.read"`, and nothing is asked of the API without it. Without `orders.manage` the buttons of the details stay visible, disabled, with a hint (`ActionButton`); "Remove link" on the order page is not drawn (`Can`). No new permission was added.

## What an admin can do

### The card on the order page

`OrderWithdrawalsCard` asks `GET /withdrawals?orderId=<id of the order>` with every order that is opened.

- **No declaration:** nothing is shown.
- **Declarations:** the card "Withdrawal declared" stands first on the page, above the notices of the order, in the warning tone of the panel (`border-gold-line`, `bg-gold-soft`, the warning triangle). Per declaration: "Received" (to the second, in German time with its zone: `24 Dec 2026, 14:05:09 CET`, `formatDateTimeSeconds`), the name, the order number as written, the email address, "Goods" with its line breaks (the row is left out when `items` is `null`), and how it was linked: "Linked automatically", or "Linked by `linkedByAdmin.name` on `linkedAt`" ("Linked by an admin on …" when the API names nobody).
- Under the declarations: "The customer was sent a confirmation of receipt. Nothing about this order was changed."
- The card has **no button that cancels or refunds**. For a declaration with `how: "manual"` an admin with `orders.manage` gets "Remove link": a question first (`RemoveLinkDialog`), then `PUT /withdrawals/{id}/order` with `{ orderId: null }`. The declaration is kept and leaves the card.
- When the call fails, the page says that it could not be loaded and offers "Try again", so that a declaration is never missed in silence.

### The list

From `GET /withdrawals`, 25 per request, with "Load more" by `nextCursor` and the total of `GET /withdrawals/count`.

| Column | From |
| ------ | ---- |
| Received | `receivedAt`, date and time |
| Name | `name`; pressing it opens the details |
| Order number as written | `orderNumber` (from 768 px on) |
| Email address | `email` (from 1024 px on) |
| Order | `order.orderNumber` as a link to the order page, with the small badge "manual" when `how` is `manual`; "No order" (attention tone) otherwise |

- **Filter "Order":** "Without an order" (`linked=false`), "With an order" (`linked=true`); nothing chosen shows all.
- **Search by email address** (`email`): the API takes a whole address and refuses anything less, so the panel sends the text only when it is one (`isEmailAddress`), in lower case. Until then the list says "This is not an email address".
- **The notice above the list:** while declarations wait for an order and the filter does not show them already, "`n` declarations without an order" with "Show them", which sets the filter.
- **Empty:** "No withdrawal was declared yet"; with "Without an order" chosen "No declaration waits for an order".

### The count at the menu entry

`GET /withdrawals/count?linked=false`: the declarations somebody has to look at. The attention overview of the API does not carry them, so the menu asks by itself (`useWithdrawalsWaiting` in `sidebar.tsx`, every 60 seconds, only with `orders.read`). The entry names the count with `ownCount: "withdrawalsWithoutOrder"`; see [navigation](../design-system/navigation.md). The count is shown above zero, in the menu, on the rail and in "Waiting for you". It is read again after every link that is made, changed or removed.

### The details of a declaration

A dialog (`GET /withdrawals/{id}`; the row of the list is shown while it loads) with every field: received (to the second), the language of the confirmation, name, email address, order number as written, goods ("Not said" for `null`), and the order: its number as a link, how it was linked, by whom and when. A declaration without an order says why there is none.

### Linking by hand

In the details, for an admin with `orders.manage`:

| `order` | Buttons |
| ------- | ------- |
| `null` | "Link to an order" |
| `how: "manual"` | "Change order", "Remove link" |
| `how: "automatic"` | Neither: "This link cannot be changed: the customer named this order." |

- **"Link to an order" and "Change order"** turn the dialog into the search for the order: the order search of the panel (`GET /orders?q=`: order number, name, email or phone; 8 results, from 2 characters on). The field starts with the order number the customer wrote. Each order found shows its number, status, customer and date, and "Link"; the order the declaration has now is marked "Linked now". "Link" sends `PUT /withdrawals/{id}/order` with `{ orderId }`, **the id of the order, not its number**.
- **"Remove link"** asks first, then sends `{ orderId: null }`.
- After each save the dialog is back on the declaration and shows what the answer holds; the lists, the cards of the orders and the counts are read again (`useLinkWithdrawal` invalidates `queryKeys.withdrawals.all`).
- Linking is not confirmed first: a link made by hand can be changed and removed again.

### Errors

| Code | Sentence (`error-text.ts`) | Where it shows |
| ---- | -------------------------- | -------------- |
| `WITHDRAWAL_LINK_FIXED` (409) | "This declaration was linked by the order number and email address the customer gave. That link cannot be changed." | On the declaration, which is read again and then shows its order and no button; in the question of "Remove link" |
| `WITHDRAWAL_NOT_FOUND` (404) | "This withdrawal declaration does not exist any more." | In the details; the lists are read again |
| `ORDER_NOT_FOUND` (404) | "This order does not exist." | In the search |
| `ADMIN_PERMISSION_DENIED` (403), `VALIDATION_FAILED` (400) | As everywhere | In the search or the question |

### The two emails

The log of messages and the messages of an order carry two more types, named in `TYPE_LABELS` of `src/features/notifications/labels.ts`: `withdrawal_received` "Withdrawal: confirmation of receipt" and `withdrawal_received_admin` "Withdrawal: heads-up to the company". Both are in the type filter of the log ([notifications](notifications.md)). The tab "Email testing" lists its samples from the API and shows the group "Withdrawals" by itself.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/withdrawals` | The list (`linked`, `email`, `limit`, `cursor`); the card of an order (`orderId`) | `api.withdrawals.list` |
| `GET /v1/admin/withdrawals/count` | The total of the list; with `linked=false` the count of the menu | `api.withdrawals.count` |
| `GET /v1/admin/withdrawals/{id}` | The details | `api.withdrawals.get` |
| `PUT /v1/admin/withdrawals/{id}/order` | Link, change, remove (`{ orderId }`, `null` to remove) | `api.withdrawals.setOrder` |
| `GET /v1/admin/orders?q=` | The search for the order to link | `api.orders.list` |

Query keys: `queryKeys.withdrawals.list`, `.count`, `.detail`, `.ofOrder`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/withdrawals/withdrawals-view.tsx` | The page: the notice, the filters, the list |
| `src/features/withdrawals/withdrawal-dialog.tsx` | The details of a declaration, and the search that links it |
| `src/features/withdrawals/order-withdrawals.tsx` | The card of the order page |
| `src/features/withdrawals/parts.tsx` | The time of receipt, the linked order, the question of "Remove link" |
| `src/features/withdrawals/rules.ts` | The filter, the sentences, `linkedHow`, `linkActions`, `isEmailAddress` |
| `src/features/withdrawals/queries.ts` | Reads and the one write |
| `src/lib/api/endpoints/withdrawals.ts`, `src/lib/api/types/withdrawals.ts` | Endpoint functions and types |
| `src/components/shell/nav.ts`, `sidebar.tsx`, `waiting-menu.tsx` | The menu entry and its own count (`useWithdrawalsWaiting`, `useWaiting`) |
| `src/lib/format/dates.ts` | `formatDateTimeSeconds` |
| `src/features/withdrawals/withdrawal-flows.test.tsx` | Component tests against the mock: every workflow above |
| `mocks/modules/withdrawals.ts` | The mock API: the four routes and four demo declarations (one automatic, one by hand, two without an order) |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** The page has only met the mock. `/withdrawals` is in the list of `e2e/accessibility.spec.ts`, which was not run since.
- **A declaration has no status** ("open", "handled") and is not part of the Today page: the API has neither. Whether a withdrawal is settled shows on the order.
- **The search by email address is exact.** The API has no search by name or by the order number as written.
- **The mock sends no emails for a declaration**, so its log of messages has no `withdrawal_received` record; the two labels are tested as words.
- The time of receipt names "CET" or "CEST" from the German offset of that moment; the rest of the panel prints German time without the zone.
- The panel cannot create or delete a declaration: the API offers neither.
