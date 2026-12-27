# Returns

**Status:** Implemented (the decisions have no test of their own, see the last section)
**API reference:** section 10 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: the same section; what a completed return counts in the tracker: [`reference/backend/fulfilment-returns.md`](../reference/backend/fulfilment-returns.md) section 2

After a delivery a customer asks to send single products back. An admin approves the request (also with fewer units), declines it, and completes it once the goods are back. Completing lowers the final bill of the order with a credit note; paying the money back is a separate decision on the order. The chain is explained in [`business-logic/order-lifecycle.md`](../business-logic/order-lifecycle.md).

## Pages

| Address         | Page file                                | View          | What it shows                                              |
| --------------- | ---------------------------------------- | ------------- | ---------------------------------------------------------- |
| `/returns`      | `src/app/(panel)/returns/page.tsx`       | `ReturnsView` | The list with a search by order number, status filter, sort, count. |
| `/returns/{id}` | `src/app/(panel)/returns/[id]/page.tsx`  | `ReturnView`  | One return: products, notes, history, its order, the decisions. |

Navigation: "Returns" in the group "Orders", with the count `attention.returns.requested`. Returns are also listed on the order page ([`orders.md`](orders.md)) and linked from the customer page with `customerId`.

## Permissions

| Permission      | Allows                                                            |
| --------------- | ----------------------------------------------------------------- |
| `orders.read`   | Both pages.                                                       |
| `orders.manage` | "Approve", "Decline", "The goods are back".                       |
| `payments.read` | The button "Open the payment of the order" on a completed return. |

Without `orders.manage` the three buttons stay visible and disabled with a hint. There is no permission of its own for returns. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find returns

- **Search** ("Returns of an order"): an order number, with or without `RF-` or `#`; a return number like `RF-1084-R1` is read as its order. It is sent as `orderNumber=RF-…`. Anything else sends no request and shows "This is not an order number".
- **Status** filter (all five statuses) and **sort**: newest first, oldest first, by status.
- The address keeps `status`, `q`, `orderNumber`, `customerId` and `sort`. "Load more" shows the total of `GET /returns/count`. Pages of 25.
- Columns: return number and date, status, the first product with "and N more" plus units and reason, order number and customer, value (`creditAmount`, or `requestedAmount` until completion).
- **A return that settles a withdrawal** (`withdrawalId`, since 2026-12-26) carries the tag "From a withdrawal" in the status column. On its page the tag is a link to the declaration, and a notice "This return settles a withdrawal" offers "Open the declaration". Such a return was opened by the shop when it accepted the withdrawal: approved from the start and not bound to the return window. Completing it completes the withdrawal. See [withdrawals](withdrawals.md).

### Approve (`requested` to `approved`)

The dialog lists every pack size with the units asked for and a field "Units to accept", prefilled with the request. A value may be lowered; 0 declines that pack size; more than asked is refused; all 0 is refused with "Decline the return instead". It takes a message to the customer (1000 characters) and an internal note (2000). Only when a quantity was changed is `items` sent (`approvalInput`); otherwise the API accepts the request as asked. The customer is told. Nothing changes on the order yet, and the page shows "Waiting for the goods".

### Decline (`requested` or `approved` to `rejected`)

A confirmation with the value asked back and the same two notes. The message is what the customer reads.

### Complete: "The goods are back" (`approved` to `completed`)

The dialog restates the units returned and the "Credit for the goods", and has the switch "Put the units back on the shelf", off by default (food that came back is not sold again unless the admin says so). On sends `restock: true`. After completion a toast names the credited amount from the API's answer, and the page shows:

- an alert "X was credited on RF-…" that reads from the order whether the money still waits for a refund decision or was decided, with a link to the payment card of the order (`/orders/{id}#payment`);
- "Restocked" with the time, or that the units were not put back.

### Read a return

"Products" (reason and comment per line, asked and accepted units, unit price, asked back, credited, units), "Notes" (what the customer wrote, what the customer was told, the internal note), "History" (each status with actor and note, newest first) and "The order" (number, statuses, final bill).

## Rules and calculations

- The buttons follow `RETURN_TRANSITIONS` in `src/lib/status/transitions.ts`: `requested → approved | rejected`, `approved → completed | rejected`. `cancelled` is the customer's own step and has no button.
- Quantities: whole numbers of up to five digits, at most the units asked for.
- "Credit for the goods" in the completion dialog is `creditForUnits` (`src/features/orders/bill.ts`): what was paid for the accepted units, so less their part of a discount code and of redeemed coins. Until the order is loaded, units × unit price stands in. The delivery fee is credited by the API as well when nothing of the order is kept; the dialog says so in a sentence and does not add it to the figure. The amount that counts is `creditAmount` of the answer.
- "Value" in the approval dialog is units × unit price (the list price of the lines).
- Who may ask for a return and until when (`settings.returnPolicy.windowDays`) is decided by the shop and the API, not here.

## API calls

| Call                                   | Used for            | Endpoint function      |
| -------------------------------------- | ------------------- | ---------------------- |
| `GET /v1/admin/returns`                | The list, by cursor | `api.returns.list`     |
| `GET /v1/admin/returns/count`          | The total           | `api.returns.count`    |
| `GET /v1/admin/returns/{id}`           | The return page     | `api.returns.get`      |
| `POST /v1/admin/returns/{id}/approve`  | Approving           | `api.returns.approve`  |
| `POST /v1/admin/returns/{id}/reject`   | Declining           | `api.returns.reject`   |
| `POST /v1/admin/returns/{id}/complete` | Completing          | `api.returns.complete` |
| `GET /v1/admin/orders/{id}`            | The order of the return (customer name, what was paid per line, `payment.needsRefund`) | `api.orders.get` |

Query keys: `queryKeys.returns.list` (with `"pages"` appended for the cursor list, because the order page reads the same filters as a plain query), `.count`, `.detail`. Every decision invalidates `invalidation.return`: returns, orders, products, invoices, attention, notifications, rewards, referrals. Errors appear inside the dialog; on `RETURN_TRANSITION_NOT_ALLOWED` or `RETURN_QUANTITY_INVALID` all returns queries are read again. `RETURN_NOT_FOUND` or a malformed id shows "This return does not exist".

## Source files

| File                                    | Role                                                       |
| --------------------------------------- | ---------------------------------------------------------- |
| `src/features/returns/returns-view.tsx` | The list, its columns and filters.                         |
| `src/features/returns/return-view.tsx`  | The return page, the `Decide` dialogs, `approvalInput`.    |
| `src/features/orders/bill.ts`           | `creditForUnits`.                                          |
| `src/features/orders/order-dialogs.tsx` | `NoteField`, shared with the order dialogs.                |
| `src/lib/status/transitions.ts`         | `RETURN_TRANSITIONS`.                                      |
| `src/lib/api/endpoints/orders.ts` (`returnsApi`), `src/lib/api/types/returns.ts` | Endpoint functions and types. |
| `src/lib/status/transitions.test.ts`    | The transition table.                                      |
| `e2e/accessibility.spec.ts`, `e2e/phone.spec.ts` | Open `/returns` and a return page.                |
| `mocks/modules/orders.ts`               | The mock endpoints of returns.                             |

## Not built, limits and known gaps

- The feature has no queries module and no test file of its own: no unit or end-to-end test approves, declines or completes a return, and `approvalInput` and `creditForUnits` are not tested by name. The mock's counting of completed returns is tested in `src/features/fulfilment/fulfilment-flows.test.tsx`.
- Returns are found by order number only; the API has no free-text search for them.
- A `customerId` in the address filters the list but shows no chip; only "Clear" removes it.
- An admin cannot open a return for a customer, cancel one, or change a decision once it is `rejected`, `completed` or `cancelled`; the API offers none of these.
- The refund is not decided here. It is decided on the order: [`payments-refunds-invoices.md`](payments-refunds-invoices.md).
