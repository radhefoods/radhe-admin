# Orders

**Status:** Implemented
**API reference:** sections 9, 11.1, 45 and 0.8 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/customer-accounts.md`](../reference/backend/customer-accounts.md) (guests, unpaid orders), [`reference/backend/box-based-shipping.md`](../reference/backend/box-based-shipping.md) (the boxes of an order), [`reference/backend/billing-address.md`](../reference/backend/billing-address.md) (the billing address)

The list of every order of the retail shop and the page of one order. An admin finds orders, moves them through processing, dispatch and delivery, sets the delivery method and the tracking number, corrects what was really delivered, cancels an order, and decides refunds. The payment confirms an order; the panel never does. The rules behind the steps are in [`business-logic/order-lifecycle.md`](../business-logic/order-lifecycle.md).

## Pages

| Address        | Page file                               | View         | What it shows                                                        |
| -------------- | --------------------------------------- | ------------ | -------------------------------------------------------------------- |
| `/orders`      | `src/app/(panel)/orders/page.tsx`       | `OrdersView` | The list (`OrdersList`) with filters, search, sort, count, bulk bar. |
| `/orders/{id}` | `src/app/(panel)/orders/[id]/page.tsx`  | `OrderView`  | One order: items, payment, cost and profit, related records, customer, delivery, history, consent. |

Navigation: "Orders" in the group "Orders" (`src/components/shell/nav.ts`), with the count `attention.orders.toProcess`. `OrdersList` is also used by other pages with a fixed filter (`fixed`, `hide`), for example the payments page with `needsRefund` (see [`payments-refunds-invoices.md`](payments-refunds-invoices.md)).

## Permissions

| Permission            | Allows                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `orders.read`         | Both pages (`RequirePermission`), the related returns and problem reports.                   |
| `orders.manage`       | Status steps, cancellation, delivery method and tracking, quantity corrections, bulk actions. |
| `payments.read`       | `GET /orders/{id}/payment`: documents, refunds, what can be refunded.                        |
| `payments.manage`     | The "Refund" and "Decide the refund" buttons.                                               |
| `finance.read`        | The "Cost & profit" card.                                                                   |
| `reviews.read`        | The "Review" card.                                     |
| `notifications.read`  | The "Messages to the customer" card.                                                        |
| `customers.read`      | The customer's name as a link to the customer page.                                         |
| `discounts.read`      | The discount code as a link to the discount codes list.                                     |
| `legal.read`          | The accepted legal texts as links.                                                          |

Without `orders.manage` the action buttons stay visible and disabled with a hint (`ActionButton`); the "More actions" menu, the tick boxes of the list and the bulk bar are not rendered. Without `payments.read`, `finance.read`, `reviews.read` or `notifications.read` the request is not sent at all; the payment card then says "Documents and refunds need the permission Payments: read". See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find orders (`orders-list.tsx`)

- **Search** ("Find orders"): sent as `q` (up to 100 characters): words of the order number, the customer's name, email or phone.
- **Filters:** Status, Payment, Delivery (method). Chips appear for filters that only a link sets: "Waiting for a refund" (`needsRefund`) and "One customer" (`customerId`). A link may also name `orderNumber`; typing in the search replaces it.
- **Sort:** newest or oldest first, highest or lowest bill, by status, by payment status (`ORDER_SORTS`).
- All of this lives in the address (`useUrlState`), so a view can be bookmarked.
- **Count:** "Load more" shows how many rows are loaded and the total of `GET /orders/count` under the same filters. Pages of 25, by cursor.
- Columns (`order-columns.tsx`): number with a guest badge and the discount code, placed date, customer with postal code and city, status, payment status, delivery method with tracking number, units, final bill (the agreed bill crossed out when it differs). On phones a card per order (`OrderCard`).

### Act on several orders (`orders-bulk.tsx`)

With `orders.manage`, rows can be ticked. Only orders on the page count as chosen: a tick does not survive a change of the filters. The bar offers "Mark processing", "Mark dispatched", "Mark delivered" and "Delivery method". Each opens a confirmation that names the chosen order numbers (the first six, then "and N more") and takes an optional note for the history (500 characters). More than 500 chosen orders disables the buttons.

The API answers every order. When all changed, a toast says so and the choice is cleared. When any was left as it is, a dialog lists every order with "Changed" or the API's reason.

### Move an order (`order-view.tsx`, `order-dialogs.tsx`)

The header buttons are `order.allowedStatuses`, sorted by `sortTransitions`: the next step is the primary button, further forward steps are secondary buttons, steps back and "Cancel the order" (when `order.canCancel`) are in the "More actions" menu. A pending order has no button and the line "Waiting for the payment: it confirms the order."

### Print the packing list (`packing-list.tsx`)

The button "Packing list" stands first among the header buttons (`PackingListButton`). It fetches `GET /orders/{id}/packing-list` with the session, as a file, and opens it in the PDF viewer of the panel (`PdfDialog`, `usePdfFile`), the same viewer an invoice and a quotation use: the PDF in the page, "Open in a new tab" and "Download".

- **What the PDF holds** is the API's: the logo, "Packing list" and the order number, the delivery address, the order date, the name of the customer, one row per pack size with picture, product name, pack size, brand, article number and number of packs, and at the end the count of products and packs and the total weight (pack size times packs, without packaging; "Incomplete" when a pack size sold by the piece states no weight). No prices, and since 2026-12-09 no email address and no phone number of the customer: the list goes to people outside the office. The panel draws nothing of it and works out no weight.
- **Title and file.** The viewer is titled "Packing list RF-1042" with the line "What goes into the parcel and what it weighs. No prices, no contact details."; the download is named `packing-list-RF-1042.pdf`.
- **Which orders.** `confirmed`, `processing`, `dispatched`, `delivered` and `returned` (`hasPackingList`). An order that waits for its payment and a cancelled one have no button, because the API answers `409 ORDER_NOT_PACKABLE`: nothing is packed that was not paid. If an order is cancelled while its page is open, the click is answered with that refusal and the panel says "This order has nothing to pack: it waits for its payment or was cancelled."
- **Permission.** `orders.read`, like the order itself: a role that cannot move an order still gets its packing list.
- **Language.** English, the default of the API. The API also answers German (`locale=de`); the panel offers no choice.
- **Pictures.** The PDF shows the picture the order kept when it was placed. A product that got its picture later prints "No picture" on that order; the items table of the order page shows the same empty frame.

`OrderStatusDialog` restates customer, destination, delivery method and the paid amount, says whether the customer is told (dispatched and delivered: yes; processing and every step back: no), and takes an optional note. When the target is `dispatched` and the method is a carrier (not `radhe_delivery`), it asks for an optional tracking number, prefilled with the current one.

### Delivery method and tracking

"Change" on the "Delivery" card (`OrderDeliveryDialog`), offered while the order is `confirmed`, `processing`, `dispatched` or `delivered` (`ORDER_CHANGEABLE_IN`). Methods: `radhe_delivery`, `dhl`, `hermes`. Choosing another method empties the tracking field, because the API removes the number with the method. The tracking field is hidden for `radhe_delivery`. "Save delivery" is enabled only when something changes; an emptied number is sent as `null`. The card also shows the two addresses of the order (next section), a "Track" link (`trackingUrl`), the dispatch and delivery times and the customer's note.

### Shipping and billing address (25 December 2026)

Since 2026-12-25 a customer can give a billing address at the checkout that is not the shipping address (section 45). The "Delivery" card shows both, as the first row of the card:

- **Shipping address** from `deliveryAddress`: company, name, street and house number, additional line, postal code and city, country, and the phone number as a `tel:` link.
- **Billing address** from `billingAddress`. With `billingSameAsDelivery: true` the block says "Same as shipping address" and repeats nothing. With `false` it shows the same lines as the shipping address, without a phone number: a billing address has none.
- The lines are written by `addressLines` (`src/lib/format/names.ts`) for both blocks. A line that is unset is left out. The country is the last line: "Germany" for `DE` (the only country the API takes today), any other code as it came. Before, the country was written only when it was not Germany.
- The two blocks stand side by side where the inside of the card is at least 20rem wide (a container query, `@xs`), and one under the other where it is narrower.
- **Nothing can be changed.** The API has no call for either address, so the card has no button for them.
- **An API from before 2026-12-25** sends neither field. The billing block is then left out and the page opens as before; the panel does not say "same" where the API did not.

The page of an invoice shows the same two addresses from the invoice's own fields: [`payments-refunds-invoices.md`](payments-refunds-invoices.md).

### The boxes of an order (`order-shipping.tsx`)

When the order was priced by the box (`order.shipping`), the "Delivery" card ends with `OrderBoxes`: the summary (boxes, weight, free and paid), the fee and the order value it was worked out for, "Free delivery by code" with the regular fee, "Weight partly estimated", each box with its weight and fee ("travels alone", "Heavier than a box"), and the rules as they were when the order was placed. Every figure is the API's record; nothing is calculated again. An order that paid the flat fee shows none of this.

Since 8 December 2026 a pack weighs what its pack size says. "Weight partly estimated" now means that a pack sold by the piece is in the order ("Includes packs sold by the piece, counted with 0.5 kg each."), and such a line of the items table reads "(sold by the piece)". **An order placed before that day is shown as it was stored**: its packaging weight ("Of the weight, 41.05 kg are goods and 1 kg packaging.") when `weight.packaging` is above 0, "… of it the box itself" in the rules when the order has a `boxTareWeight` above 0, and "(estimated)" on a line whose pack size had no shipping weight on record then. An order of today has none of these three. See [`shipping.md`](shipping.md) and [`business-logic/delivery-and-shipping.md`](../business-logic/delivery-and-shipping.md).

### Correct what was delivered (`order-items.tsx`, `OrderItemDialog`)

"Correct" on a line of the "Items" card, in the same four statuses. The dialog takes the units delivered (between the units already returned and the units ordered), a reason (`missing`, `damaged`, `wrong_item`, `customer_complaint`, `other`) and an internal note (1000 characters). It shows the final bill before and after, worked out by `billAfterCorrection`, and the confirm button says by how much the bill falls. After saving, the card lists the correction under "Corrections" with admin and time, and the payment card shows the money waiting for a refund.

### Cancel (`OrderCancelDialog`)

From the menu, when `order.canCancel`. A reason is required (`customer_request`, `product_unavailable`, `duplicate_order`, `suspected_misuse`, `other`), details are optional (1000 characters). The dialog restates the status, the order value and the paid amount, and says what follows: for a paid order the units go back to the stock and the money waits for a refund; for an unpaid one the payment page is closed. Afterwards the page shows an alert with reason, actor and time.

### Discount and coins (`order-items.tsx`)

- **Discount** (`DiscountBlock`, the strip above the bill; it read "Discount code" until 2026-12-30): the label "Discount", then the code (a link to the list with `discounts.read`), what it took off or "Free delivery" with what it saved, and the state of the use (`reserved`, `used`, `released`). The strip and the row of the bill name the code the same way, "Discount `<CODE>`", never "Discount code `<CODE>`" ([`../reference/backend/discount-codes.md`](../reference/backend/discount-codes.md), section 10, "How a code is shown"). See [`discount-codes.md`](discount-codes.md).
- **Coins redeemed** (`RewardsBlock`): coins, cents taken off, what a coin was worth ("100 coins = €1.00", or the percent per coin on an order from before 30 December 2026), and the state. See [`rewards.md`](rewards.md).
- The totals show "Agreed at checkout" next to "Final bill" when the two differ, with the VAT per rate.
- **The rows of the bill** (`TotalsBlock`, since 2026-12-26; the same for `totals` and `finalTotals`), every figure as the API answers it, nothing subtracted here: **Subtotal** (`regularSubtotal`: the goods at their regular prices), **Product discount** (`−productDiscount`: what reduced products took off; only above zero), **Discount `<CODE>`** (`−discount`: what the code took off, with the code in bold capitals), **Coins redeemed**, **Delivery**, the total, the VAT. An API that answers no `regularSubtotal` starts the bill with `subtotal` and has no "Product discount" row.
- **No discount tag at a product** (since 2026-12-26, by the owner's instruction): the Items table shows no code and no discount amount under a product's total. The code and what it took off stand in the "Discount" strip and in the bill only. `items[].discountAmount` is still read for the amount of a correction or return ([`../business-logic/discounts-and-rewards.md`](../business-logic/discounts-and-rewards.md)); nothing of the calculation changed.

### Payment and refund (`order-payment.tsx`)

The card reads the payment block of the order and, with `payments.read`, documents, refunds and `refundable`. It offers the refund dialog. Described in [`payments-refunds-invoices.md`](payments-refunds-invoices.md).

### Cost & profit

`OrderProfitCard` (`order-profit.tsx`), only with `finance.read`. Described in [`order-costs-and-profit.md`](order-costs-and-profit.md).

### Layout of the order page (9 December 2026)

- **Wide page (`xl`):** two columns. Left: Items, Payment, then returns, review, problem reports and messages. Right: Customer, Delivery, History, Legal texts of this order.
- **Narrower:** one column; the four cards of the right column stand two by two from `sm` on.
- **Cost & profit** stands under both, as wide as the page: thirteen figures a product need the room.
- The cards are 1rem apart. The facts of Customer, Delivery and consent stand two in a row (`facts` in `order-view.tsx`); the email address, the customer's note and "From" take the whole row, so nothing is cut off. The two addresses of the Delivery card are a row of their own above its facts. The eight facts of the payment stand four in a row from `sm` on.
- In the items table the product takes the room that is left and is at least 13rem wide, so its name does not break word by word and the figures stand together.

### Withdrawal declared (`order-withdrawals.tsx`, 24 December 2026)

With every order the page asks `GET /withdrawals?orderId=` for what the customer declared in the shop ("Vertrag widerrufen"). Without a declaration nothing is shown. With one, the card "Withdrawal declared" stands first on the page, in the warning tone: per declaration its status badge (to decide, accepted, not accepted, completed; since 2026-12-26), the moment of receipt to the second, the name, the order number as written, the email address, the goods, how it was linked to the order, and "Open the declaration", which leads to its details, where it is decided. Under it stands what receiving a declaration does and does not. The card itself has no button that cancels or refunds; a link made by hand can be removed by an admin with `orders.manage` while the declaration is not decided. See [`withdrawals.md`](withdrawals.md).

### Related records, history, consent

- **Returns:** the returns of the order with number, status and date, linking to [`returns.md`](returns.md). Hidden when there are none.
- **Review:** stars, status, text and author, with "Open the review" ([`reviews.md`](reviews.md)). Hidden without a review.
- **Problem reports:** number, status, problems, date, and "All" (the reports list filtered to the order). See [`problem-reports.md`](problem-reports.md).
- **Messages to the customer:** the last 8 notifications of the order with type, channel and status ([`notifications.md`](notifications.md)).
- **Customer:** name, email, phone, language; a note for a guest order and for a closed account ([`customers.md`](customers.md)).
- **History:** `orderTimeline` turns `statusHistory` into a timeline, newest first: order statuses, payment events (approved, captured, failed, credit note, refund) and delivery method changes, each with the actor (admin name, "The customer", "The system") and the note.
- **Legal texts of this order** (the card was "What the customer accepted" until 2026-12-26): "Accepted at checkout" (`consent.documents`: terms and privacy policy, each as "Type, version N", with the time), "In force at that moment" (`consent.applicable`: the versions of the other legal pages that applied when the order was placed), then IP address and user agent. Each version is a link to that version for a role with `legal.read` (`LegalVersions`). An order of before 26 Dec 2026 has no `applicable`: the card says "None recorded" and that the history of the legal texts shows which version was valid on that day. See [legal texts](legal-texts.md).

## Rules and calculations

- Tracking number: `^[A-Za-z0-9-]{4,60}$`, checked before sending.
- Notes: 500 characters for status, delivery and bulk actions; 1000 for cancellation details and correction notes.
- Delivered units: whole number, `returnedQuantity ≤ value ≤ quantity`.
- Bulk: at most 500 orders per action (`BULK_MAX_ORDERS`).
- The final bill after a correction: `src/features/orders/bill.ts`, explained in [`business-logic/order-lifecycle.md`](../business-logic/order-lifecycle.md). Money is whole cents ([`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md)).
- What is allowed is always the API's answer (`allowedStatuses`, `canCancel`); see `DECISIONS.md`, "Status transitions come from the API".

## API calls

| Call                                        | Used for                            | Endpoint function               |
| ------------------------------------------- | ----------------------------------- | ------------------------------- |
| `GET /v1/admin/orders`                      | The list, by cursor                 | `api.orders.list`               |
| `GET /v1/admin/orders/count`                | The total under the filters         | `api.orders.count`              |
| `POST /v1/admin/orders/bulk/status`         | Bulk status step                    | `api.orders.bulkStatus`         |
| `POST /v1/admin/orders/bulk/delivery-method` | Bulk delivery method               | `api.orders.bulkDeliveryMethod` |
| `GET /v1/admin/orders/{id}`                 | The order page                      | `api.orders.get`                |
| `POST /v1/admin/orders/{id}/status`         | A status step                       | `api.orders.setStatus`          |
| `PATCH /v1/admin/orders/{id}/delivery`      | Method and tracking                 | `api.orders.setDelivery`        |
| `PATCH /v1/admin/orders/{id}/items/{variantId}` | Quantity correction             | `api.orders.adjustItem`         |
| `POST /v1/admin/orders/{id}/cancel`         | Cancellation                        | `api.orders.cancel`             |
| `GET /v1/admin/orders/{id}/packing-list`    | The packing list, a PDF             | `api.orders.packingList`        |
| `GET /v1/admin/orders/{id}/payment`         | Documents, refunds, `refundable`    | `api.orders.payment`            |
| `POST /v1/admin/orders/{id}/payment/refunds` | Deciding a refund                  | `api.orders.createRefund`       |
| `GET /v1/admin/returns?orderNumber=`        | Related returns                     | `api.returns.list`              |
| `GET /v1/admin/issues?orderNumber=`         | Related problem reports             | `api.issues.list`               |
| `GET /v1/admin/notifications?orderId=`      | Related messages                    | `api.notifications.list`        |
| `GET /v1/admin/withdrawals?orderId=`        | The card "Withdrawal declared"      | `api.withdrawals.list`          |

Query keys: `queryKeys.orders.list` (with `"pages"` appended for the cursor list), `.count`, `.detail`, `.payment`, `.profit`. Status, delivery and bulk writes invalidate `invalidation.order` (orders, products, attention, notifications, rewards, referrals); corrections, cancellations and refunds invalidate `invalidation.payment` (the same plus invoices and refunds).

Errors are shown inside the confirmation dialog (`ConfirmDialog`, sentences from `src/lib/api/error-text.ts`). On `ORDER_TRANSITION_NOT_ALLOWED`, `ORDER_CHANGED_MEANWHILE`, `ORDER_CANNOT_BE_CANCELLED`, `ORDER_CANNOT_BE_CHANGED`, `ORDER_QUANTITY_INVALID` and `REFUND_AMOUNT_INVALID` every orders query is read again, so the buttons are the true ones. `ORDER_NOT_FOUND` or a malformed id shows "This order does not exist". `ORDER_NOT_PACKABLE` (the packing list of an order that waits for its payment or was cancelled) is reported as a notice with its sentence; no viewer opens.

## Source files

| File                                         | Role                                                              |
| -------------------------------------------- | ----------------------------------------------------------------- |
| `src/features/orders/orders-view.tsx`        | The list page.                                                    |
| `src/features/orders/orders-list.tsx`        | Filters, search, sort, count, table; reused with fixed filters.   |
| `src/features/orders/order-columns.tsx`      | Columns, `OrderCard`, `DiscountBadge`.                            |
| `src/features/orders/orders-bulk.tsx`        | The bulk bar and its dialogs.                                     |
| `src/features/orders/order-view.tsx`         | The order page, actions, delivery card, related cards, timeline.  |
| `src/features/orders/order-dialogs.tsx`      | Status, delivery, cancel and correction dialogs, `billAfterCorrection`. |
| `src/features/orders/order-items.tsx`        | Items, discount and coins blocks, totals, corrections.            |
| `src/features/orders/order-payment.tsx`      | Payment card and refund dialog.                                   |
| `src/features/orders/order-shipping.tsx`     | The boxes of an order, `estimateNote`.                            |
| `src/features/orders/packing-list.tsx`       | `PackingListButton`, `hasPackingList`.                            |
| `src/features/orders/order-profit.tsx`       | The "Cost & profit" card.                                         |
| `src/features/orders/bill.ts`                | `keptLineTotal`, `creditForUnits`.                                |
| `src/features/orders/queries.ts`             | `useOrders`, `useOrderCount`, `useOrder`, `useOrderPayment`, `useOrderActions`. |
| `src/lib/status/transitions.ts`, `src/lib/status/index.ts` | Order of the steps, labels and tones.               |
| `src/lib/api/endpoints/orders.ts`, `src/lib/api/types/orders.ts` | Endpoint functions and types.                 |
| `src/features/orders/order-flows.test.tsx`   | Status steps, cancellation, refund, correction, permissions, search, bulk. |
| `src/features/orders/order-accounts.test.tsx`, `order-discount.test.tsx`, `order-shipping.test.tsx`, `order-profit.test.tsx` | Guests and related cards, discount, boxes, profit. |
| `src/features/orders/packing-list.test.tsx`  | The packing list: shown and hidden by status, the request, the viewer, the file name, the refusal. |
| `src/features/orders/order-addresses.test.tsx` | The shipping and the billing address: what the API answers, the two blocks of the order page, "Same as shipping address", an API without the fields, the two addresses on the page of an invoice. |
| `src/lib/format/names.ts`                    | `addressLines`: the lines of an address of an order.              |
| `src/lib/status/transitions.test.ts`         | The transition tables against the documentation.                  |
| `e2e/orders-and-refunds.spec.ts`             | An order from confirmed to delivered, a cancellation with a manual refund, a read-only role. |
| `mocks/modules/orders.ts`, `mocks/order-ops.ts`, `mocks/modules/payments.ts` | The mock API.                      |

## Not built, limits and known gaps

- **The packing list is on the order page only.** The orders list has no row menu, and a column for it would crowd the table. There is no language choice: the PDF is English.
- The API's `email` filter of the list is not offered; the search (`q`) covers the email.
- There is no bulk cancellation and no bulk tracking number; the API has neither.
- The refund request sends no `Idempotency-Key` header, which section 11 of the API reference recommends.
- `409 ORDER_CHANGED_MEANWHILE` with `details.settling` (the payment is being captured this moment) gets the general sentence "The order changed in the meantime", not a hint to try again in a few seconds.
- A tracking number is entered by hand only; no carrier label is created.
- An order cannot be created or edited (address, lines) in the panel; the API offers neither.
