# Problem reports

**Status:** Implemented
**API reference:** section 29 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/customer-accounts.md`](../reference/backend/customer-accounts.md) sections 9 and 10

After a delivery a customer reports what went wrong: the products and units concerned, the problems, a description, photos, and what they would like. An admin takes a report on, then resolves it with a refund, a replacement or a note, or rejects it. A refund corrects the delivered quantities of the order, which issues a credit note and leaves the money waiting for a refund decision, the way a return does. In the code the feature is called "issues".

## Pages

| Address        | Page file                               | View         | What it shows                                                    |
| -------------- | --------------------------------------- | ------------ | ---------------------------------------------------------------- |
| `/issues`      | `src/app/(panel)/issues/page.tsx`       | `IssuesView` | The list, starting on the open reports.                          |
| `/issues/{id}` | `src/app/(panel)/issues/[id]/page.tsx`  | `IssueView`  | One report: problems, description, photos, products, history, notes, its order, the decisions. |

Navigation: "Problem reports" in the group "Orders", with the count `attention.issues.open`. The order page lists the reports of the order ([`orders.md`](orders.md)); the customer page links here with `customerId`.

## Permissions

| Permission      | Allows                                                           |
| --------------- | ---------------------------------------------------------------- |
| `orders.read`   | Both pages.                                                      |
| `orders.manage` | "Take on", "Resolve", "Reject".                                  |
| `payments.read` | The button "Open the payment of the order" after a refund.       |

Without `orders.manage` the buttons stay visible and disabled with a hint. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find reports (`issues-view.tsx`)

- The **status** filter starts on "Open" (what waits); "All" shows every report. The address keeps `status`, `q`, `orderNumber`, `customerId`, `sort`.
- **Search** ("Reports of an order"): an order number, with or without `RF-` or `#`, or a report number like `RF-1084-P1`; sent as `orderNumber=RF-…`. Anything else sends nothing and shows "This is not an order number".
- **Sort:** newest first, oldest first, by status. "Load more" shows the total of `GET /issues/count`. Pages of 25.
- Columns (`issue-columns.tsx`): report number and date, order and customer, problems as chips, what ("3 units of 2 products" or "The delivery as a whole"), reported amount, wish, status. On phones a card per report.

### Take on (`open` to `in_review`)

A confirmation with an optional internal note (2000 characters). Nothing is sent to the customer; the customer can no longer take the report back. Until then the page says "Nobody has looked at this report yet".

### Resolve (`in_review` to `resolved`)

`IssueDecideDialog` asks for the way, with the customer's wish preselected and marked:

| Way                  | What it sends                                  | What follows                                                                 |
| -------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------- |
| Refund the units     | `resolution: "refund"`, `items` only when changed | The units come off the delivered quantity of the order; a credit note is issued; the money waits for a refund decision on the order. |
| Send a replacement   | `resolution: "replacement"`                    | Noted on the report. The replacement is sent by hand; the order and its bill stay. |
| Settle with a note   | `resolution: "none"`                           | Nothing changes on the order. The customer reads the note.                   |

For a refund the dialog lists every reported pack size with a field "Units to refund", prefilled with the reported units. A value may be lowered; 0 leaves a pack size out; more than reported is refused; all 0 is refused. A report without products (about the delivery as a whole) cannot be refunded by the unit: the option is disabled and, if it was the wish, "Settle with a note" is preselected. Both notes are optional: the note to the customer (1000 characters, goes into the email) and the internal note (2000).

Afterwards the page shows "X was credited on RF-…" with the state of the refund read from the order and a link to its payment card, or "Resolved with a replacement" or "Settled with a note" with admin and time.

### Reject (`in_review` to `rejected`)

A confirmation that needs a note to the customer: it is the reason they read by email. An internal note is optional.

### Read a report

"What went wrong" (problems, the customer's text, the wish), "Photos" (thumbnails that open at full size in `PictureDialog`), "Products" (reported and refunded units, unit price, reported and credited amounts), "History", "Notes" (the decision, what the customer was told, the internal note) and "The order" (statuses, delivery time, final bill).

## Rules and calculations

- The buttons follow `ISSUE_TRANSITIONS` in `src/lib/status/transitions.ts`: `open → in_review`, `in_review → resolved | rejected`. `cancelled` is the customer's own step while the report is open.
- Limits: `ISSUE_NOTE_MAX` 1000, `ISSUE_INTERNAL_NOTE_MAX` 2000 (`rules.ts`). Quantities are whole numbers of up to five digits, at most the units reported.
- The amount on the button "Refund X" is `creditForUnits` (`src/features/orders/bill.ts`): what was paid for the units, less their part of a discount code and of redeemed coins. Until the order is loaded, units × unit price stands in (`refundInput`). The amount that counts is `resolution.amount` of the answer.
- Labels for problems, wishes and decisions are in `rules.ts` (`ISSUE_PROBLEM_LABEL`, `ISSUE_WISH_LABEL`, `ISSUE_RESOLUTION_LABEL`).
- Who may report and until when (`returnPolicy.issueWindowDays`, five reports per order, five photos) is decided by the shop and the API.

## API calls

| Call                                 | Used for                | Endpoint function    |
| ------------------------------------ | ----------------------- | -------------------- |
| `GET /v1/admin/issues`               | The list, by cursor; the reports of one order | `api.issues.list` |
| `GET /v1/admin/issues/count`         | The total               | `api.issues.count`   |
| `GET /v1/admin/issues/{id}`          | The report page         | `api.issues.get`     |
| `POST /v1/admin/issues/{id}/review`  | Taking on               | `api.issues.review`  |
| `POST /v1/admin/issues/{id}/resolve` | Resolving               | `api.issues.resolve` |
| `POST /v1/admin/issues/{id}/reject`  | Rejecting               | `api.issues.reject`  |
| `GET /v1/admin/orders/{id}`          | The order of the report | `api.orders.get`     |

Query keys: `queryKeys.issues.list` (with `"pages"` appended for the cursor list), `.count`, `.detail`. Each decision writes the answered report into the detail key and invalidates `invalidation.issue`: issues, orders, products, invoices, refunds, attention, notifications, rewards, referrals. Errors appear inside the dialog; on `ISSUE_TRANSITION_NOT_ALLOWED` the report is read again. `ISSUE_NOT_FOUND` or a malformed id shows "This report does not exist".

## Source files

| File                                     | Role                                                        |
| ---------------------------------------- | ----------------------------------------------------------- |
| `src/features/issues/issues-view.tsx`    | The list and its filters.                                   |
| `src/features/issues/issue-columns.tsx`  | Columns, `IssueCard`, `ProblemChips`, `itemsText`.          |
| `src/features/issues/issue-view.tsx`     | The report page.                                            |
| `src/features/issues/issue-dialogs.tsx`  | `IssueDecideDialog`: take on, resolve, reject.              |
| `src/features/issues/rules.ts`           | Labels, limits, `refundInput`, `notesInput`, `reportedUnits`. |
| `src/features/issues/queries.ts`         | `useIssues`, `useIssueCount`, `useOrderIssues`, `useIssue`, `useIssueActions`. |
| `src/lib/api/endpoints/accounts.ts` (`issuesApi`), `src/lib/api/types/issues.ts` | Endpoint functions and types. |
| `src/features/issues/issue-flows.test.tsx` | The list, each decision, the refund with changed units, a refused step, a photo, a read-only role. |
| `src/features/orders/order-accounts.test.tsx` | The reports on the order page and the count on the start page. |
| `e2e/accounts.spec.ts`                   | An open report taken on and refunded; a viewer changes nothing. |
| `mocks/modules/accounts.ts`              | The mock endpoints.                                         |

## Not built, limits and known gaps

- Taking a report on sends only the internal note; the optional `note` of `POST /issues/{id}/review` is not offered.
- Reports are found by order number only; the API has no free-text search for them.
- A `customerId` in the address filters the list but shows no chip.
- A replacement is only noted: no new order or shipment is created, in the panel or in the API.
- An admin cannot reopen a resolved or rejected report, and cannot add or remove photos; the API offers neither.
- The refund itself is decided on the order: [`payments-refunds-invoices.md`](payments-refunds-invoices.md).
