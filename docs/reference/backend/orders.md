# Orders

An order is what a customer agreed to buy: the pack sizes with their prices at that moment, the delivery address, the bill, and everything that happened to it afterwards. It is created by the checkout, confirmed by the payment, and then prepared, dispatched and delivered by Radhe Foods.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | The first version of the shop; paid at checkout since 2026-10-16; the packing list since 2026-12-08, redrawn on 2026-12-25 |
| **Code** | `src/modules/orders` |
| **Collection** | `orders` |
| **Permissions** | `orders.read`, `orders.manage` |
| **Admin panel** | Built |
| **Retail website** | Built |
| **Tests** | `test/orders.e2e-spec.ts`, `test/fulfilment.e2e-spec.ts`, `test/admin-requests.e2e-spec.ts`, `test/order-packing-list.e2e-spec.ts`, `src/modules/orders/order-rules.spec.ts`, `src/modules/orders/packing-weight.spec.ts` |

How an order comes into being is in [cart and checkout](cart-and-checkout.md); how it is paid in [payments and refunds](payments-and-refunds.md). The full state machine with every side effect is in [order lifecycle](../business-logic/order-lifecycle.md).

## 1. What an order holds

An order is a **snapshot**. Nothing in it changes when a product, a price, an address or a setting changes later.

| Part | Content |
| --- | --- |
| `orderNumber` | `RF-<n>`, counted up from `RF-1001` |
| `customer` | Name, email and phone at the moment of the order; `isGuest` |
| `items[]` | Per pack size: product and variant id, SKU, name in both languages, pack size, unit price, VAT rate, `quantity` (ordered), `deliveredQuantity`, `returnedQuantity`, the line total, the share of a discount code and of coins, the buying price at that moment (never shown to the customer), and under box-based shipping the weight of a pack |
| `totals` | The bill that was **agreed** at checkout: subtotal, discount, rewards, delivery fee, total, VAT by rate. It never changes. The API adds `regularSubtotal` and `productDiscount` when it answers (since 2026-12-26): the goods at their regular prices and what reduced prices took off, worked out from the prices the items keep (`productDiscountOf`, `billStart` in `order-final.ts`), never stored |
| `finalTotals` | The bill as it **stands**: what was delivered and kept. Equal to `totals` until a correction or a return |
| `deliveryAddress` | A copy of the address the goods go to |
| `billingAddress` | A copy of the address the invoice is made out to, only when the customer gave another one than the delivery address ([billing address](billing-address.md)). The answers always carry `billingAddress` and `billingSameAsDelivery` |
| `delivery` | Method (`radhe_delivery`, `dhl`, `hermes`), tracking number, `dispatchedAt`, `deliveredAt` |
| `payment` | Amount, paid, credited and refunded amounts, the Stripe references, the invoice number |
| `discount`, `rewards`, `shipping`, `costs` | The discount code, the redeemed coins, the boxes, and the cost settings of that moment |
| `coinTerms` | What the order earns coins by, fixed when it is placed (since 2026-12-30): the coins per euro paid, the days until they can be redeemed and the days they are valid ([rewards](rewards.md#3-the-arithmetic)). Absent on guest orders and on orders from before |
| `consent` | Which versions of the legal texts were accepted (`terms`, `privacy`), when, from which IP address, and since 2026-12-26 `applicable[]`: the version of every other published legal page that was in force at that moment (`type`, `version`, `documentId`). The customer's order shows them as `acceptedTerms.applicable[{ type, version }]`, the admin's as `consent.applicable[{ type, version, documentId }]`; an order of before that day has an empty list ([legal pages](legal-pages.md)) |
| `statusHistory[]`, `adjustments[]`, `cancellation` | The record of every change, with who and when |

Every field is in [database.md](../architecture/database.md) and in section 9 of both API references.

## 2. Statuses

| `orderStatus` | Means |
| --- | --- |
| `pending_payment` | Created by the checkout; nothing is paid, nothing is reserved. Payable for 72 hours |
| `confirmed` | Paid. The stock was taken, the invoice issued |
| `processing` | Being prepared |
| `dispatched` | On its way |
| `delivered` | With the customer. Returns, problem reports and the review start here |
| `cancelled` | Given up or cancelled; the stock went back |
| `returned` | Delivered, and everything came back |

`paymentStatus` runs beside it: `pending`, `authorized`, `paid`, `failed`, `refunded`.

## 3. What the admin does with an order

| Action | Call | Rule |
| --- | --- | --- |
| Move it on | `POST /v1/admin/orders/{id}/status` `{ status, trackingNumber?, note? }` | Forward: `confirmed → processing → dispatched → delivered`, and `confirmed → dispatched`. One step back corrects a mistake. Anything else answers `409 ORDER_TRANSITION_NOT_ALLOWED` with `details.allowed` |
| Move many | `POST /v1/admin/orders/bulk/status` | `processing` from confirmed; `dispatched` from confirmed or processing; `delivered` from dispatched. Every order is answered: changed, or why not |
| Set the carrier | `PATCH /v1/admin/orders/{id}/delivery` `{ method?, trackingNumber? }`, `POST /v1/admin/orders/bulk/delivery-method` | From `confirmed` to `delivered`. Changing the method removes the tracking number. A tracking number has 4 to 60 letters, digits or hyphens |
| Correct what was delivered | `PATCH /v1/admin/orders/{id}/items/{variantId}` `{ deliveredQuantity, reason, note? }` | From `confirmed` to `delivered`. Between the units already returned and the units ordered. Reasons: `missing`, `damaged`, `wrong_item`, `customer_complaint`, `other` |
| Cancel | `POST /v1/admin/orders/{id}/cancel` `{ reason, text? }` | Until the goods are with the customer: `pending_payment`, `confirmed`, `processing`, `dispatched`. Reasons: `customer_request`, `product_unavailable`, `duplicate_order`, `suspected_misuse`, `other` |
| Print the packing list | `GET /v1/admin/orders/{id}/packing-list` | A PDF for the warehouse (section 3.1). For every order but one that waits for its payment or was cancelled |

- **A step forward tells the customer** (dispatched with the tracking link, delivered). A step back does not.
- **A correction lowers the final bill.** The line is paid for the units that were delivered and kept; the delivery fee stays as agreed. A credit note is issued for the difference, the coins of the order are corrected, and the units that were not delivered go back on the shelf. Raising the quantity again (up to what was ordered) is possible; it does not take a credit note back.
- **The admin cannot change the products, the prices or the address of an order.** A wrong order is cancelled and placed again.
- Two admins at the same moment: the second one gets `409 ORDER_CHANGED_MEANWHILE` and reads the order again.

## 3.1 The packing list

`GET /v1/admin/orders/{id}/packing-list` answers a PDF for the people who pack the order: warehouse staff and fulfilment partners. It says what goes into the parcel, what it weighs and where the parcel goes, and nothing about money. Of the ways to reach the customer it names the email address, not the phone number.

| On the page | From |
| --- | --- |
| The logo of the shop with its tagline; "Packing list" and the order number, large | the company settings (`logoUrl`); the logo built into the API where none is set or the set one cannot be drawn. `orderNumber` |
| "Deliver to": name, company, street and number, additional line, postal code and city, country | `deliveryAddress` of the order |
| Beside it: order date, customer name and, directly below it, the email address of the customer | `createdAt` (in the timezone of the shop), `customer` (`firstName`, `lastName`, `email`) |
| One row per pack size: picture, product name with brand and article number, the pack size in a column of its own, the number of packs | `items[]`: `imageKey`, `name`, `brand`, `sku`, `packValue` and `packUnit`, `deliveredQuantity` |
| At the end: products, packs and the **total weight** | counted from the rows |
| The shop, the order number and "Page 2 of 3" at the foot of every page | |

- **No price, discount, VAT, delivery fee, payment or total of money** is on it, and no buying price or margin. **No phone number** either. **The email address of the customer is on it since 2026-12-25**, by the owner's decision; before, the list named neither. A test reads the text of the PDF and looks for each.
- **The total weight** is the pack size of every row times its packs, added up: grams and kilograms as the pack size states them, a millilitre counted as a gram. **Nothing is added for packaging and nothing is estimated.** Example, from the test: 3 × 5 kg, 2 × 500 ml and 7 × 200 g are 15 kg + 1 kg + 1.4 kg = "17.4 kg" ("17,4 kg" in German). A weight under a kilogram is written in grams ("750 g").
- **A pack size sold by the piece states no weight.** Its row is left out of the weight, and the list says so under the figure: "Incomplete: 1 product has no weight in the pack size and is not counted". When no row states a weight, the figure reads "Not available". A wrong total is never shown. The delivery fee uses a default weight for such packs ([shipping](shipping/README.md)); the packing list does not.
- **Drawn from the order as it was placed.** Names, pack sizes, brands, article numbers and pictures are those the order kept, whatever the catalogue says now (tested: a product renamed afterwards keeps its old name on the list).
- **The number of packs is the one to put into the parcel:** what was ordered, or what the shop corrected it to. A corrected row prints the ordered number under it ("ordered: 7"), and the weight counts the corrected number. **More than one pack stands on a dark ground**, a single pack is a plain figure: taking one where two were ordered is the mistake a packer makes. A row the shop corrected to no pack at all is still named, in pale ink.
- **Pictures.** The small picture the order kept (`items[].imageKey`) is read from the storage and made into a small JPEG, because PDFKit draws JPEG and PNG and the catalogue stores WebP. A picture is drawn as it is, without a frame. One that is not there any more, cannot be read or is no picture leaves a pale square with "No picture"; the PDF is drawn all the same. A picture that stands on several rows, and the logo that stands on every page, are stored in the file once.
- **The look** is made to be packed from (redrawn on 2026-12-25): no plate, no frame and no shadow. The head, the address and the order stand on the page itself; the table has thin lines between its rows and none around it; the pack size and the number of packs are the large figures of a row. What is left of the Liquid Glass look of the shop is its soft colours behind the head of the first page and the pale green strip the totals stand on, so a printed page stays light on ink. Nothing on it is filled in by hand: the column "Packed" with a box to tick per row and the line "Packed by / Date / Parcels" under the totals were removed on 2026-12-25, and the product, the pack size and the number of packs share the width they left. It is drawn by the API; the panel shows the file and styles nothing. The invoice keeps its own drawing.
- **A4, as many pages as the order needs.** A usual row is 46 points high: about twelve rows stand on the first page and fourteen on every further one (seven and eleven before). A row is never split across pages, the table header and a small head with the logo are repeated on every page, long names wrap, and the totals with the line to fill in are kept together (tested: ten rows on one page, 45 rows on several).
- **Shown or saved.** The answer is the file: `Content-Type: application/pdf`, `Content-Disposition: inline` (the browser shows it), or `attachment` with `download=true` (the browser saves it), named `packing-list-<order number>.pdf`. `Cache-Control: private, no-store`.
- **Language.** `locale=en` (default) or `de`: the labels, the product names (the English name where there is no German one), the date, the weight and the country.
- **Who may have it.** An admin session with `orders.read`, like the order itself. No session: `401`; a session without the permission: `403`. There is no link without a session and no customer route: the list carries a name and an address.
- **Which orders.** Every order that is or was there to be packed. An order that waits for its payment and a cancelled one answer `409 ORDER_NOT_PACKABLE` with `details.status`, so that nothing is packed that was not paid.

The drawing is `OrderPackingListPdfService`; the weight is `packingWeightOf` in `src/modules/orders/packing-weight.ts`. Both PDF documents of the shop are drawn with the same kit: PDFKit, the page and its parts in `src/common/pdf/glass-sheet.ts`, the logo in `src/common/pdf/logo-cache.ts`, the colours in `src/common/pdf/pdf-theme.ts`, and the pictures from `src/storage/stored-pictures.service.ts`.

## 4. What the customer does with an order

- **Sees** the orders (`GET /v1/store/orders`) and one order with its lines, both bills, the delivery with the tracking link, the payment, the documents, and what is possible now: `canCancel`, `returns { possible, until }`, `canPayOnline`. An unpaid order that was given up is not in the list, and its detail answers `404`.
- **Pays** an order that still waits ([payments and refunds](payments-and-refunds.md)).
- **Cancels** (`POST /v1/store/orders/{orderNumber}/cancel` `{ reason, text? }`) while the rule of the shop allows it:

| `order_policy.customerCancellation` | The customer can cancel in |
| --- | --- |
| `while_confirmed` | `pending_payment`, `confirmed` |
| `until_dispatched` (default) | `pending_payment`, `confirmed`, `processing` |
| `never` | `pending_payment` only |

  Reasons: `changed_mind`, `ordered_by_mistake`, `wrong_items`, `delivery_too_late`, `other`. Otherwise `409 ORDER_CANNOT_BE_CANCELLED`.
- After the delivery: asks for a [return](returns.md), [reports a problem](problem-reports.md), writes a [review](order-reviews.md).

A guest does the first three with the token of the order ([customer accounts](customer-accounts.md)).

## 5. Cancelling

Whoever cancels, the same happens:

1. The order turns `cancelled`, with the reason, the person and the time.
2. A discount code that was only reserved is free again; redeemed coins come back ([discount codes](discount-codes.md), [rewards](rewards.md)).
3. When the stock was taken, the units still out go back (reason `cancel`).
4. The payments module hears of it: an approval of the bank that was not captured is let go of. Money that was paid is **not** sent back by itself: the order shows `needsRefund` and the admin refunds from the queue.
5. The customer gets an email, except when an unpaid order was given up by the API itself.

The API cancels on its own in two cases: the payment was approved but a product sold out meanwhile (`sold_out`, nothing is charged), and an order that waited 72 hours for its payment is deleted.

An order whose payment is being completed at this moment cannot be cancelled (`409 ORDER_CHANGED_MEANWHILE` with `details.settling`); a moment later it can.

## 6. API

**Admin panel**

<!-- docs:routes /v1/admin/orders !/v1/admin/orders/:id/payment !/v1/admin/orders/:id/profit -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/orders` | Admin: `orders.read` | Orders, newest first unless sorted |
| GET | `/v1/admin/orders/count` | Admin: `orders.read` | How many orders match the filters of the list |
| POST | `/v1/admin/orders/bulk/status` | Admin: `orders.manage` | Chosen orders on to a status |
| POST | `/v1/admin/orders/bulk/delivery-method` | Admin: `orders.manage` | Set the delivery method of chosen orders |
| GET | `/v1/admin/orders/{id}` | Admin: `orders.read` | One order with everything that was recorded |
| GET | `/v1/admin/orders/{id}/packing-list` | Admin: `orders.read` | The packing list of an order, as a PDF |
| POST | `/v1/admin/orders/{id}/status` | Admin: `orders.manage` | Give an order another status |
| PATCH | `/v1/admin/orders/{id}/delivery` | Admin: `orders.manage` | Set the delivery method and the tracking number |
| PATCH | `/v1/admin/orders/{id}/items/{variantId}` | Admin: `orders.manage` | Correct how many units of a pack size were delivered |
| POST | `/v1/admin/orders/{id}/cancel` | Admin: `orders.manage` | Cancel an order |

<!-- docs:end -->

The list filters by status, payment status, customer, order number, delivery method, `needsRefund`, and by words of the order number, the name, the email or the phone (`q`); it sorts by date, total, status or payment status and pages with a cursor. `GET /v1/admin/orders/count` answers how many orders the same filter matches.

**Retail website**

<!-- docs:routes /v1/store/orders !/v1/store/orders/:orderNumber/payment !/v1/store/orders/:orderNumber/pay !/v1/store/orders/:orderNumber/review !/v1/store/orders/:orderNumber/returns !/v1/store/orders/:orderNumber/issues -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/orders` | Customer | Own orders, newest first |
| GET | `/v1/store/orders/{orderNumber}` | Customer | One order with the full bill |
| POST | `/v1/store/orders/{orderNumber}/cancel` | Customer | Cancel an order |
| GET | `/v1/store/orders/{orderNumber}/withdrawals` | Customer | The withdrawals of an own order, and whether the period runs |
| POST | `/v1/store/orders/{orderNumber}/withdrawals` | Customer | Withdraw from the contract of an own order |

<!-- docs:end -->

### Errors

| Code | Status | When |
| --- | --- | --- |
| `ORDER_NOT_FOUND` | 404 | Unknown, of another customer, or an unpaid order that was given up |
| `ORDER_TRANSITION_NOT_ALLOWED` | 409 | The status cannot follow the current one; `details { from, to, allowed }` |
| `ORDER_CANNOT_BE_CANCELLED` | 409 | Too late for a cancellation; `details.status` |
| `ORDER_CANNOT_BE_CHANGED` | 409 | The delivery or a quantity cannot be changed in this status |
| `ORDER_ITEM_NOT_FOUND` | 404 / 400 | The order has no such pack size |
| `ORDER_QUANTITY_INVALID` | 400 | The delivered quantity is outside `details { min, max }` |
| `ORDER_CHANGED_MEANWHILE` | 409 | Changed by someone else at the same moment: read it again |
| `ORDER_NOT_PACKABLE` | 409 | A packing list was asked for an order that waits for its payment or was cancelled; `details.status` |

## 7. How other modules follow an order

The orders module knows nothing of invoices, coins or referrals. They register with `OrderHooksRegistry` (`src/modules/orders/order-hooks.registry.ts`) and are told:

| Event | Who listens | What happens |
| --- | --- | --- |
| Delivered | rewards, referrals | Coins for an order that has none yet (an order placed before 2026-12-30; since then the payment credits them); the referral of a first order qualifies |
| The final bill changed (correction or return) | payments, rewards, referrals | Credit note; the coins spent on the refunded amount come back and its share of the coins the order earned is taken back; a referral turns void when no goods are left |
| Cancelled | payments, rewards | An approval that was not captured is let go of; redeemed coins come back, and the coins a paid order earned are taken back |

The first two run inside the transaction of the change: the order, the credit note and the coins are written together or not at all.

## 8. Code map

<!-- docs:files src/modules/orders -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/orders/admin-orders.controller.ts` | Controller | 10 routes under `/v1/admin/orders`. |
| `src/modules/orders/delivery.ts` | Rules and helpers | The page of the carrier that shows a shipment. |
| `src/modules/orders/discount-reconciliation.service.ts` | Service | Checks the uses of discount codes against the orders they are held for, and the counters of the codes against the uses. |
| `src/modules/orders/order-final.ts` | Rules and helpers | What the customer finally pays. |
| `src/modules/orders/order-hooks.module.ts` | Module | The registry alone, so a module the orders depend on (the coins, priced into every bill) can still listen to what happens to orders. |
| `src/modules/orders/order-hooks.registry.ts` | Registry | An order that is being made needs a use of a discount code. |
| `src/modules/orders/order-links.ts` | Rules and helpers | Where an order is seen in the shop. |
| `src/modules/orders/order-notifications.service.ts` | Service | The messages about an order, in the language of the order. |
| `src/modules/orders/order-number.pipe.ts` | Pipe | An order number from the URL. |
| `src/modules/orders/order-packing-list-pdf.service.ts` | Service | Draws the packing list of an order as a PDF. |
| `src/modules/orders/order-payment.view.ts` | View | Payment statuses in which the customer can (still) pay online. |
| `src/modules/orders/order-pictures.ts` | Rules and helpers | The stored picture an order kept for one of its pack sizes, if any. |
| `src/modules/orders/order-rules.spec.ts` | Unit tests | 14 tests |
| `src/modules/orders/order-status.ts` | Rules and helpers | The way of an order. |
| `src/modules/orders/order-view.service.ts` | Service | The rules that shape what a customer may do with an order. |
| `src/modules/orders/order.schema.ts` | Schema | An order is a record of what was agreed. |
| `src/modules/orders/orders.module.ts` | Module | Orders. |
| `src/modules/orders/orders.service.ts` | Service | How long an order may wait for its payment. |
| `src/modules/orders/packing-weight.spec.ts` | Unit tests | 9 tests |
| `src/modules/orders/packing-weight.ts` | Rules and helpers | What an order weighs, for its packing list. |
| `src/modules/orders/store-orders.controller.ts` | Controller | The orders of the customer who is signed in, and nobody else's. |
| `src/modules/orders/dto/order.dto.ts` | Requests | The versions of the legal texts that the customer read and accepted. |

<!-- docs:end -->
