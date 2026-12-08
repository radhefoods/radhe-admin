# Orders

An order is what a customer agreed to buy: the pack sizes with their prices at that moment, the delivery address, the bill, and everything that happened to it afterwards. It is created by the checkout, confirmed by the payment, and then prepared, dispatched and delivered by Radhe Foods.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | The first version of the shop; paid at checkout since 2026-10-16; the packing list since 2026-12-08 |
| **Code** | `src/modules/orders` |
| **Collection** | `orders` |
| **Permissions** | `orders.read`, `orders.manage` |
| **Admin panel** | Built |
| **Retail website** | Built |
| **Tests** | `test/orders.e2e-spec.ts`, `test/fulfilment.e2e-spec.ts`, `test/admin-requests.e2e-spec.ts`, `test/order-packing-list.e2e-spec.ts`, `src/modules/orders/order-rules.spec.ts` |

How an order comes into being is in [cart and checkout](cart-and-checkout.md); how it is paid in [payments and refunds](payments-and-refunds.md). The full state machine with every side effect is in [order lifecycle](../business-logic/order-lifecycle.md).

## 1. What an order holds

An order is a **snapshot**. Nothing in it changes when a product, a price, an address or a setting changes later.

| Part | Content |
| --- | --- |
| `orderNumber` | `RF-<n>`, counted up from `RF-1001` |
| `customer` | Name, email and phone at the moment of the order; `isGuest` |
| `items[]` | Per pack size: product and variant id, SKU, name in both languages, pack size, unit price, VAT rate, `quantity` (ordered), `deliveredQuantity`, `returnedQuantity`, the line total, the share of a discount code and of coins, the buying price at that moment (never shown to the customer), and under box-based shipping the weight of a pack |
| `totals` | The bill that was **agreed** at checkout: subtotal, discount, rewards, delivery fee, total, VAT by rate. It never changes |
| `finalTotals` | The bill as it **stands**: what was delivered and kept. Equal to `totals` until a correction or a return |
| `deliveryAddress` | A copy of the address |
| `delivery` | Method (`radhe_delivery`, `dhl`, `hermes`), tracking number, `dispatchedAt`, `deliveredAt` |
| `payment` | Amount, paid, credited and refunded amounts, the Stripe references, the invoice number |
| `discount`, `rewards`, `shipping`, `costs` | The discount code, the redeemed coins, the boxes, and the cost settings of that moment |
| `consent` | Which versions of the legal texts were accepted, when, from which IP address |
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

`GET /v1/admin/orders/{id}/packing-list` answers a PDF for the people who pack the order: warehouse staff and fulfilment partners. It says what goes into the parcel and where the parcel goes, and nothing about money.

| On the page | From |
| --- | --- |
| The logo of the shop (its name where no logo is set) | the company settings (`logoUrl`, `name`) |
| "Packing list" and the order number | `orderNumber` |
| The delivery address: name, company, street and number, additional line, postal code and city, country, phone | `deliveryAddress` of the order |
| Order number, order date, customer name, customer email | `orderNumber`, `createdAt` (in the timezone of the shop), `customer` |
| One row per pack size: picture, product name, pack size, brand and article number, number of packs | `items[]`: `imageKey`, `name`, `packValue` and `packUnit`, `brand`, `sku`, `deliveredQuantity` |
| "3 products · 12 packs in total" | counted from the rows |
| The shop, the order number and "Page 2 of 3" at the foot of every page | |

- **No price, discount, VAT, delivery fee, payment or total** is on it, and no buying price or margin. A test reads the text of the PDF and looks for each.
- **Drawn from the order as it was placed.** Names, pack sizes, brands, article numbers and pictures are those the order kept, whatever the catalogue says now (tested: a product renamed afterwards keeps its old name on the list).
- **The number of packs is the one to put into the parcel:** what was ordered, or what the shop corrected it to. A corrected row prints the ordered number beside it ("ordered: 7").
- **Pictures.** The small picture the order kept (`items[].imageKey`) is read from the storage and made into a small JPEG, because PDFKit draws JPEG and PNG and the catalogue stores WebP. A picture that is not there any more, cannot be read or is no picture leaves an empty frame with "No picture"; the PDF is drawn all the same. Six pictures are read at a time.
- **A4, as many pages as the order needs.** A row is never split across pages, the table header is repeated on every page, and long names wrap.
- **Shown or saved.** The answer is the file: `Content-Type: application/pdf`, `Content-Disposition: inline` (the browser shows it), or `attachment` with `download=true` (the browser saves it), named `packing-list-<order number>.pdf`. `Cache-Control: private, no-store`.
- **Language.** `locale=en` (default) or `de`: the labels, the product names (the English name where there is no German one), the date and the country.
- **Who may have it.** An admin session with `orders.read`, like the order itself. No session: `401`; a session without the permission: `403`. There is no link without a session and no customer route: the list carries a name, an address and an email.
- **Which orders.** Every order that is or was there to be packed. An order that waits for its payment and a cancelled one answer `409 ORDER_NOT_PACKABLE` with `details.status`, so that nothing is packed that was not paid.

The drawing is `OrderPackingListPdfService`. It uses what the other PDF documents use: PDFKit, the logo cache (`src/common/pdf/logo-cache.ts`) and the colours and page of the brand (`src/common/pdf/pdf-theme.ts`).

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
| Delivered | rewards, referrals | Coins for the order; the referral of a first order qualifies |
| The final bill changed (correction or return) | payments, rewards, referrals | Credit note; the coins are corrected; a referral turns void when no goods are left |
| Cancelled | payments, rewards | An approval that was not captured is let go of; coins come back |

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
| `src/modules/orders/order-rules.spec.ts` | Unit tests | 14 tests |
| `src/modules/orders/order-status.ts` | Rules and helpers | The way of an order. |
| `src/modules/orders/order-view.service.ts` | Service | The rules that shape what a customer may do with an order. |
| `src/modules/orders/order.schema.ts` | Schema | An order is a record of what was agreed. |
| `src/modules/orders/orders.module.ts` | Module | Orders. |
| `src/modules/orders/orders.service.ts` | Service | How long an order may wait for its payment. |
| `src/modules/orders/store-orders.controller.ts` | Controller | The orders of the customer who is signed in, and nobody else's. |
| `src/modules/orders/dto/order.dto.ts` | Requests | The versions of the legal texts that the customer read and accepted. |

<!-- docs:end -->
