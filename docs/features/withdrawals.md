# Withdrawals

**Status:** Implemented (met only the mock API so far; not seen in a browser, no browser spec)
**API reference:** sections 43 and 43.1 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/withdrawals.md`](../reference/backend/withdrawals.md). Both are copies from `radhe-api`: replaced from there, never edited here.

A customer declares in the shop, without signing in, that they withdraw from a contract ("Vertrag widerrufen"): name, order number, email address and, if they wish, which goods. The API keeps the declaration as written with the time of the server, sends the customer a confirmation of receipt and the company email a heads-up, and links the declaration to an order **when the order number and the email address are those of one order**. A declaration with a slip in the number, or sent from another address, is kept all the same and has no order.

The panel shows the declarations of an order on the page of that order, lists all of them, and lets an admin link a declaration without an order to its order by hand. Receiving and linking change nothing about an order. Built on 2026-12-24 (brief: `docs/integration/prompts/admin-panel-youtube-withdrawals-legal-pages.md` in `radhe-api`).

Since 2026-12-26 the shop **decides** a declaration (section 43.1; brief: `docs/integration/prompts/admin-panel-compliance-2026-12-26.md` in `radhe-api`): it accepts the withdrawal and settles it, or rejects it with a reason; an accepted one is completed. The customer is told by email at each decision.

| `status` | Badge (`WITHDRAWAL_STATUS`) | Means |
| -------- | --------------------------- | ----- |
| `received` | To decide (attention) | Nobody decided yet. Counted at the menu entry |
| `accepted` | Accepted | The shop recognised the withdrawal; `decision.settlement` says how it is settled |
| `rejected` | Not accepted | The shop said why there is no right of withdrawal (`decision.reason`) |
| `completed` | Completed | An accepted withdrawal that is settled |

A declaration (`Withdrawal` in `src/lib/api/types/withdrawals.ts`):

| Field | Meaning |
| ----- | ------- |
| `name`, `orderNumber`, `email`, `items` | As the customer wrote them. `orderNumber` may name no order, or another one than `order`. `items` is `null` when nothing was said, and may have line breaks. |
| `locale` | The language of the confirmation of receipt. |
| `receivedAt` | When the declaration reached the server. |
| `order` | `{ id, orderNumber, how, linkedByAdmin, linkedAt }`, or `null`: no order was found and none was linked. |
| `order.how` | `automatic`: by the number and the address the customer wrote; that link is fixed. `manual`: by an admin; it can be changed and taken away until the declaration is decided. |
| `status`, `decision`, `completedAt`, `completedByAdmin`, `internalNote` | The decision: `decision` holds the outcome, when, by whom, the reason or the settlement, the return it opened and the note to the customer. `completedByAdmin` is `null` when the withdrawal completed itself. |

One declaration (`GET …/{id}`, `WithdrawalDetail`) also carries `orderState` (status, payment status, delivered at), `returnState` (the return it opened and its status), `assessment` (the dates the law attaches to it) and `possible` (`cancelOrder`, `openReturn`: what can be done now). The panel works none of them out.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/withdrawals` | `src/app/(panel)/withdrawals/page.tsx` | `WithdrawalsView` | Every declaration, newest first, with its order or "No order" and its status |
| `/orders/[id]` | (the order page, see [orders](orders.md)) | `OrderWithdrawalsCard` | The card "Withdrawal declared" for an order with a declaration |

The address is `routes.withdrawals`. "Withdrawals" follows "Problem reports" in the Orders group of `src/components/shell/nav.ts`. The details of a declaration are a dialog, kept in the address as `?withdrawal=<id>`; there is no page per declaration. The filters are kept in the address too (`status`, `order`, `email`). `withdrawalRoute(id)` is the address that opens a declaration: the order page and a return link to it.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `orders.read` | The menu entry and its count, the list, the details, the card on the order page |
| `orders.manage` | "Link to an order", "Change order", "Remove link"; "Accept", "Reject", "Mark as completed" |

The list is wrapped in `RequirePermission permission="orders.read"`, and nothing is asked of the API without it. Without `orders.manage` the buttons of the details stay visible, disabled, with a hint (`ActionButton`); "Remove link" on the order page is not drawn (`Can`). No new permission was added.

## What an admin can do

### The card on the order page

`OrderWithdrawalsCard` asks `GET /withdrawals?orderId=<id of the order>` with every order that is opened.

- **No declaration:** nothing is shown.
- **Declarations:** the card "Withdrawal declared" stands first on the page, above the notices of the order, in the warning tone of the panel (`border-gold-line`, `bg-gold-soft`, the warning triangle). Per declaration: "Received" (to the second, in German time with its zone: `24 Dec 2026, 14:05:09 CET`, `formatDateTimeSeconds`), the name, the order number as written, the email address, "Goods" with its line breaks (the row is left out when `items` is `null`), and how it was linked: "Linked automatically", or "Linked by `linkedByAdmin.name` on `linkedAt`" ("Linked by an admin on …" when the API names nobody).
- Each declaration shows its **status badge** and the link "Open the declaration", which leads to its details on `/withdrawals` (to decide it, or to read the decision).
- Under the declarations: a sentence on what receiving a declaration does and does not (`NOTHING_CHANGED`).
- The card itself has **no button that cancels or refunds**: the decision is made in the details. For a declaration with `how: "manual"` that is still `received`, an admin with `orders.manage` gets "Remove link": a question first (`RemoveLinkDialog`), then `PUT /withdrawals/{id}/order` with `{ orderId: null }`. The declaration is kept and leaves the card.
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
| Status | The badge of `status` |

- **Filter "Status":** To decide, Accepted, Not accepted, Completed (`status`).
- **Filter "Order":** "Without an order" (`linked=false`), "With an order" (`linked=true`); nothing chosen shows all.
- **Search by email address** (`email`): the API takes a whole address and refuses anything less, so the panel sends the text only when it is one (`isEmailAddress`), in lower case. Until then the list says "This is not an email address".
- **The notices above the list:** "`n` declarations to decide" (`count?status=received`) and "`n` declarations to decide without an order" (`count?status=received&linked=false`: an acceptance needs an order), each with "Show them", which sets the filters; a notice is not shown while the filters show its rows already.
- **Empty:** words that follow the filters.

### The count at the menu entry

`GET /withdrawals/count?status=received`: the declarations that wait for a decision. The attention overview of the API does not carry them, so the menu asks by itself (`useWithdrawalsWaiting` in `sidebar.tsx`, every 60 seconds, only with `orders.read`). The entry names the count with `ownCount: "withdrawalsToDecide"`; see [navigation](../design-system/navigation.md). The count is shown above zero, in the menu, on the rail and in "Waiting for you". It is read again after every link and every decision.

### The details of a declaration

A dialog (`GET /withdrawals/{id}`; the row of the list is shown while it loads) with the status badge in its title and four groups:

- **The declaration**, as written: received (to the second), the language of the confirmation, name, email address, order number as written, goods ("Not said" for `null`).
- **The order:** its number as a link, how it was linked, by whom and when, and from `orderState` its status, its payment status and when it was delivered. A declaration without an order says why there is none.
- **The dates** (`assessment`): "Delivered on", "Withdrawal period ends on", "Received on", "In time" (Yes, No or Unknown, as a word with a sentence, never by colour alone), "Goods back by" (`returnDueOn`), "Refund by" (`refundDueOn`), and under them: "Public holidays and excluded goods are not checked: the decision is yours."
- **The decision:** "Not decided yet.", or the outcome with when and by whom, the reason or how it was settled, the return it opened (a link, with its status from `returnState`), the note to the customer, the internal note, and when and by whom it was completed. An accepted withdrawal that is not completed says what it waits for (`waitsFor`): a return or the refund of the cancelled order completes it by itself.

### Deciding (`decision.tsx`)

For an admin with `orders.manage`, in the footer of the details:

| `status` | Buttons |
| -------- | ------- |
| `received` | "Reject", "Accept" |
| `accepted` | "Mark as completed" |
| `rejected`, `completed` | None |

- **Accept** (`POST …/{id}/accept`) turns the dialog into the choice "How it is settled". Only what the API says is possible is offered: "Cancel the order" with `possible.cancelOrder`, "Open a return" with `possible.openReturn`, and always "Settle by hand"; nothing is chosen for the admin. "Open a return" lists the goods of the order with a number field each, everything chosen from the start; `items` is sent only when a number was lowered, otherwise the API takes every unit the customer still has. Two fields: the note to the customer (goes into the email) and the internal note. When settling fails, the dialog keeps the choice and says that nothing was decided and no email was sent.
- "Accept" is **disabled without an order** ("Link the order first: an acceptance needs an order."): the API answers `409 WITHDRAWAL_ORDER_MISSING` for every settlement, also for settling by hand.
- **Reject** (`POST …/{id}/reject`) asks for the reason (Period expired, Goods excluded from withdrawal, Order not found, Not a consumer contract, Other) and says under it what the customer will read. The note to the customer is required with "Other".
- **Mark as completed** (`POST …/{id}/complete`) asks first, with an optional internal note; no email is sent. The button stays on a withdrawal that will complete itself, for the case that the shop settles it another way.
- After each decision the dialog shows the declaration as the API answered it, and the lists, the orders, the returns, the stock figures, the menu count and the messages are read again (`invalidation.withdrawalDecided`).
- **The link to an order cannot be changed after the decision:** the buttons are gone and the dialog says so.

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
| `WITHDRAWAL_ALREADY_DECIDED` (409) | "This withdrawal was decided already. The page shows it as it is now." | On the declaration, which is read again: a colleague was faster, or a link was changed after the decision |
| `WITHDRAWAL_ORDER_MISSING` (409) | "This declaration belongs to no order. Link the order first, or settle by hand." | In the acceptance |
| `WITHDRAWAL_NOT_ACCEPTED` (409) | "Only an accepted withdrawal can be marked as completed." | On the declaration, which is read again |
| `RETURN_NOT_POSSIBLE`, `RETURN_QUANTITY_INVALID`, `ORDER_CANNOT_BE_CANCELLED` (409) | Their sentences | In the acceptance, which stays open |
| `ADMIN_PERMISSION_DENIED` (403), `VALIDATION_FAILED` (400) | As everywhere | In the search or the question |

### A return that settles a withdrawal

A return opened by an acceptance carries `withdrawalId`. The [returns](returns.md) list shows the tag "From a withdrawal" in its status column; the page of the return shows the tag as a link to the declaration and a notice "This return settles a withdrawal" with "Open the declaration".

### The emails

The log of messages and the messages of an order carry the types of the declarations, named in `TYPE_LABELS` of `src/features/notifications/labels.ts`: `withdrawal_received` "Withdrawal: confirmation of receipt", `withdrawal_received_admin` "Withdrawal: heads-up to the company", and since 2026-12-26 `withdrawal_accepted` "Withdrawal accepted" and `withdrawal_rejected` "Withdrawal not accepted". All are in the type filter of the log ([notifications](notifications.md)). The tab "Email testing" lists its samples from the API and shows the group "Withdrawals" by itself.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/withdrawals` | The list (`status`, `linked`, `email`, `limit`, `cursor`); the card of an order (`orderId`) | `api.withdrawals.list` |
| `GET /v1/admin/withdrawals/count` | The total of the list; with `status=received` the count of the menu | `api.withdrawals.count` |
| `GET /v1/admin/withdrawals/{id}` | The details, with the order, the return, the dates and what is possible | `api.withdrawals.get` |
| `PUT /v1/admin/withdrawals/{id}/order` | Link, change, remove (`{ orderId }`, `null` to remove) | `api.withdrawals.setOrder` |
| `POST /v1/admin/withdrawals/{id}/accept` | Accept: `{ settlement, items?, note?, internalNote? }` | `api.withdrawals.accept` |
| `POST /v1/admin/withdrawals/{id}/reject` | Reject: `{ reason, note?, internalNote? }` | `api.withdrawals.reject` |
| `POST /v1/admin/withdrawals/{id}/complete` | Complete: `{ internalNote? }` | `api.withdrawals.complete` |
| `GET /v1/admin/orders?q=` | The search for the order to link | `api.orders.list` |
| `GET /v1/admin/orders/{id}` | The goods of the order, for "Open a return" | `api.orders.get` |

Query keys: `queryKeys.withdrawals.list`, `.count`, `.detail`, `.ofOrder`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/withdrawals/withdrawals-view.tsx` | The page: the notice, the filters, the list |
| `src/features/withdrawals/withdrawal-dialog.tsx` | The details of a declaration, and the search that links it |
| `src/features/withdrawals/decision.tsx` | `AcceptWithdrawal`, `RejectWithdrawalDialog`, `CompleteWithdrawalDialog` |
| `src/features/withdrawals/order-withdrawals.tsx` | The card of the order page |
| `src/features/withdrawals/parts.tsx` | The time of receipt, the linked order, the question of "Remove link" |
| `src/features/withdrawals/rules.ts` | The filter, the sentences, `linkedHow`, `linkActions`, `isEmailAddress`, the names of the settlements and reasons, `inTimeOf`, `waitsFor`, `withdrawalRoute` |
| `src/features/withdrawals/queries.ts` | Reads, the link and the decisions (`useDecideWithdrawal`) |
| `src/lib/api/endpoints/withdrawals.ts`, `src/lib/api/types/withdrawals.ts` | Endpoint functions and types |
| `src/components/shell/nav.ts`, `sidebar.tsx`, `waiting-menu.tsx` | The menu entry and its own count (`useWithdrawalsWaiting`, `useWaiting`) |
| `src/lib/format/dates.ts` | `formatDateTimeSeconds` |
| `src/features/withdrawals/withdrawal-flows.test.tsx` | Component tests against the mock: every workflow above |
| `mocks/modules/withdrawals.ts` | The mock API: the routes, the dates, the decisions with their emails, and seven demo declarations (four to decide: one automatic, one by hand, two without an order; one accepted, one rejected, one completed) |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** The page has only met the mock. `/withdrawals` is in the list of `e2e/accessibility.spec.ts`, which was not run since.
- **The dates are an aid.** The API checks neither public holidays nor whether goods are excluded from withdrawal; the panel says so under the dates and decides nothing.
- **"Accept" needs an order**, also for settling by hand, because the API refuses an acceptance without one. A declaration that names no order can be rejected ("Order not found") or linked first.
- **"Open a return" lists the goods of the order** with what was delivered and not yet returned. Units that are already in an open return of the order are not known to the panel there: the API refuses more than is left and the dialog shows its answer.
- The declarations are not part of the Today page: the attention overview of the API does not carry them.
- **The search by email address is exact.** The API has no search by name or by the order number as written.
- **The mock sends no emails for the receipt of a declaration**; it queues the two emails of a decision.
- The time of receipt names "CET" or "CEST" from the German offset of that moment; the rest of the panel prints German time without the zone.
- The panel cannot create or delete a declaration: the API offers neither.
