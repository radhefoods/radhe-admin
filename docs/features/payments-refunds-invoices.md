# Payments, refunds and invoices

**Status:** Implemented
**API reference:** sections 11 and 12 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) (settings and connected services: section 5)

Customers pay at checkout on a Stripe page, with the ways of paying that are switched on in the Stripe account (cards, Apple Pay, Google Pay, PayPal, Klarna; the list is under Settings → Payments, see [`shop-settings.md`](shop-settings.md)). The payment confirms the order and issues the invoice, so the panel records no payment. What an admin does here: see where the payments of all orders stand, decide refunds (through Stripe or by hand), follow a refund until it is complete, and read invoices and credit notes with their PDF. The reason why every refund is a decision in the panel is in [`DECISIONS.md`](../../DECISIONS.md) ("Every refund is a decision in the panel").

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/payments` | `src/app/(panel)/payments/page.tsx` | `PaymentsView` | The orders in six tabs by payment standing; opens on "Waiting for a refund". |
| `/payments/refunds` | `src/app/(panel)/payments/refunds/page.tsx` | `RefundsView` | All refunds, with search by order number, a status filter and a sort. |
| `/payments/refunds/{id}` | `src/app/(panel)/payments/refunds/[id]/page.tsx` | `RefundView` | One refund: details, history, and the steps that are still possible. |
| `/payments/invoices` | `src/app/(panel)/payments/invoices/page.tsx` | `InvoicesView` | Invoices and credit notes, newest first. |
| `/payments/invoices/{id}` | `src/app/(panel)/payments/invoices/[id]/page.tsx` | `InvoiceView` | One document as a page, and its PDF in a viewer. |
| `/orders/{id}` (card "Payment") | `src/app/(panel)/orders/[id]/page.tsx` | `OrderPaymentCard` in `src/features/orders/order-payment.tsx` | The payment of one order, its documents and refunds, and the refund dialog. See [`orders.md`](orders.md). |

The addresses are in `src/lib/routes.ts` (`payments`, `refunds`, `refund`, `invoices`, `invoice`). The navigation group "Payments" (`src/components/shell/nav.ts`) has three entries. "Payments" carries the count `attention.refunds.needed`; "Refunds" carries `refunds.pending`, or `refunds.failed + refunds.pending` in the danger tone when a refund failed.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `payments.read` | Opening the five pages (`RequirePermission`), and loading the documents, refunds and `refundable` of an order (`useOrderPayment`). |
| `payments.manage` | "Refund" and "Decide the refund" on the order, "Withdraw", "Ask Stripe" and "The money is sent" on a refund (`ActionButton`). |
| `orders.read` | The order lists inside `/payments`, and the link from an invoice to its order. |
| `customers.read` | The link from an invoice to its customer. |

- Without `payments.read` the pages show "Your role does not open this page", and the navigation group is hidden. On the order page the payment card still shows the payment block of the order, but `GET /orders/{id}/payment` is not asked: the card says "Documents and refunds need the permission “Payments: read”" and has no refund button.
- Without `payments.manage` the buttons stay visible and disabled, with a hint that names the missing permission.
- Without `orders.read`, `/payments` shows the tabs and an information notice instead of the list, with links to Refunds and Invoices.

The full matrix is in [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### See the payments by standing

`PaymentsView` is the order list (`OrdersList` from `src/features/orders/orders-list.tsx`) with one fixed filter per tab. The tab lives in the address (`?view=`).

| Tab | Filter sent |
| --- | ----------- |
| Waiting for a refund (default, with the count) | `needsRefund=true` |
| Pending, Authorized, Paid, Failed, Refunded | `paymentStatus=` the status |

Each tab has one sentence that says what the status means. Nothing is changed on this page; a row leads to the order.

### Read the payment of an order

The card "Payment" on the order page prints `order.payment`: status, the amount to pay or paid (with the way of paying and the time), credited and refunded amounts, the invoice number (a link), the Stripe receipt, the number of payment pages opened, the last failure, and the Stripe payment and charge ids.

- **Pending order.** While a payment page is open, a notice gives its deadline in German time, a link to the page and a copy button. Otherwise it says that the customer can open a new page (`canPayOnline`) or that the page expired.
- **Money waits** (`payment.needsRefund`). A notice restates the amount (`refundable.suggested`, or `refundable.maximum` when nothing is suggested) with "Decide the refund". When the amount is already covered by refunds that are decided but not complete (`refundOnItsWay`: `suggested <= 0` and `openAmount > 0`), the notice says "A refund of X is on its way" and links to the refunds.
- **Documents and refunds** of the order are listed under the facts: the invoice, then its credit notes (shown with a minus), and the refunds with their status.

### Decide a refund

"Refund" is offered whenever `refundable.maximum > 0`, as the primary button while money waits. The dialog (`RefundDialog`) restates Paid, Refunded already, In open refunds, Waits for a refund and Can be refunded, all from `refundable`.

| Field | Rule in the panel (`readRefund`) |
| ----- | -------------------------------- |
| Amount | Euros, read as whole cents. At least €0.01, at most `refundable.maximum`. Prefilled with `suggested`; with `maximum` when nothing is suggested and no refund is open; empty when a refund is already on its way. |
| Reason | Required: return, adjustment, goodwill, duplicate payment, other. |
| How | "Through Stripe" only when `refundable.stripePossible`, and then the default; otherwise only "By hand". |
| Sent by (by hand) | Required: bank transfer, cash, other. |
| Reference (by hand) | Optional, up to 200 characters. |
| Internal note | Optional, up to 1000 characters. |

The confirm button names the amount ("Refund €3.99"). The request is `POST /orders/{id}/payment/refunds`. The message afterwards follows the status the API answers: `pending` (send the money, then complete it under Refunds), `completed`, `processing`, or `failed` (withdraw it and refund by hand).

### Follow a refund

| Status | Meaning | Steps on the refund page (`refundActions` in `src/lib/status/transitions.ts`) |
| ------ | ------- | ----------------------------------------------------------------------------- |
| `pending` | By hand, waiting for the admin to send the money. | "The money is sent", "Withdraw" |
| `processing` | Stripe is working. | "Ask Stripe" |
| `completed` | Done; the order carries the refunded amount and the customer was told. | none |
| `failed` | Stripe could not refund; the reason is shown. | "Withdraw" |
| `cancelled` | Withdrawn by an admin. | none |

- **The money is sent** (`POST /refunds/{id}/complete`): a confirmation with the order and the amount, an optional "Sent at" (German time, not in the future, empty means now), a reference and a note.
- **Withdraw** (`POST /refunds/{id}/cancel`): a danger confirmation with an optional note. The amount can be refunded again with a new decision on the order.
- **Ask Stripe** (`POST /refunds/{id}/sync`): no confirmation; a message says what Stripe answered.

A step the API refuses with `REFUND_TRANSITION_NOT_ALLOWED` means the refund is no longer what the page shows; the refunds are read again so the buttons are the true ones. The page also shows the details (amount, reason, how, invoice, reference, Stripe ids, who decided it) and the status history, where an entry is by an admin or by Stripe.

### Find refunds

The search field takes an order number in any of the forms `1084`, `#1084`, `RF-1084`, or a refund number such as `RF-1084-RF1`, and sends `orderNumber=RF-1084`. Anything else is not sent: the list says "This is not an order number". Filters: status. Sorts: newest or oldest first, highest or lowest amount, by status. The list loads 25 rows at a time ("Load more") and shows the total from `GET /refunds/count`.

### Read invoices and credit notes

`readInvoiceSearch` turns the search text into one of three parameters:

| Typed | Sent |
| ----- | ---- |
| An order number (`RF-1084`, `1084`) | `orderNumber` |
| A whole document number (`INV-2026-000123`, `CN-2026-000007`, any case) | `number` |
| The beginning of one, from `INV` or `CN` on | `q` (upper case) |

A type filter narrows to invoices or credit notes, and `?customerId=` (set by a link from elsewhere) shows as a chip "One customer". A credit note shows its reason, the invoice it corrects, and its amount with a minus. The list has no total: the API has no count for invoices.

The document page prints seller, billing address, shipping address, lines, net, VAT per rate and the total ("Credited" on a credit note) from the API's detail, plus when it was issued, what it corrects, and its language. **Billing address** is `customer` (name, company, address lines, email): who the document is made out to. **Shipping address** is `deliveryAddress` (name, company, address lines), which the API sends since 2026-12-25 when the order had a billing address of its own; when it is `null` the goods went to the address of `customer`, and the page shows that address again, without the email (section 45, [`reference/backend/billing-address.md`](../reference/backend/billing-address.md)). Until then the page had one block, "Customer". **Open the PDF** fetches `GET /invoices/{id}/pdf` with the session (`usePdfFile` in `src/components/domain/pdf-viewer.tsx`), shows it in a dialog from a local blob address, and offers "Open in a new tab" and "Download" (`<number>.pdf`). The blob is released when the viewer closes. The reason is in [`DECISIONS.md`](../../DECISIONS.md) ("Invoice PDFs"). The PDF itself is drawn by the API; since 2026-12-09 it is drawn in the look of the shop, with the logo, a picture of every product and the VAT in a summary of its own ([`reference/backend/invoices.md`](../reference/backend/invoices.md), section 2). Every amount on it is one the panel shows already, so nothing changed in the panel, and the panel works out no VAT amount and no total.

### When Stripe is not connected

`settings.integrations.stripeConnected` comes from `GET /settings`.

- Settings → Payments (`src/features/settings/payments-section.tsx`) lists "Online payment (Stripe)" as Off under "Connected services" and says that the shop cannot sell and that refunds by hand still work. See [`shop-settings.md`](shop-settings.md).
- The start page shows "The shop cannot sell yet" (`ShopBlocked` in `src/features/today/today-view.tsx`), for a role with `settings.read`.
- In the refund dialog the choice "Through Stripe" depends on `refundable.stripePossible`, which the API sets when the order has a Stripe payment. If the server has lost its Stripe keys since, a Stripe refund or "Ask Stripe" is answered `503 PAYMENTS_NOT_CONFIGURED`, and the dialog shows the sentence of `src/lib/api/error-text.ts` for it. Refund by hand instead.

## Rules and calculations

- **How an order was paid** (`paymentMethodLabel` in `src/features/payments/payment-method.ts`, since 2026-12-25): "Apple Pay", "Google Pay" or "Link" (since 2026-12-26) when `payment.wallet` is `apple_pay`, `google_pay` or `link`; else "Card", "PayPal" or "Klarna" for `payment.method`; a way of paying the panel has no name for is shown as Stripe names it (`revolut_pay`), and a wallet it does not know leaves the way of paying standing. An API that answers no `wallet` reads as before. The Analytics tab names the payment types with the same words (wallets count as cards there).
- All amounts are whole cents from the API; the amount typed in the refund dialog is read with `parseEuros`. See [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).
- The panel computes no payment figure. `maximum`, `suggested`, `openAmount`, `refundedAmount` and `creditedAmount` are the API's. The only arithmetic is the sign of a credit note (`-total`) for display.
- When money waits and why is part of [`business-logic/order-lifecycle.md`](../business-logic/order-lifecycle.md).
- Times are printed and typed in German time (`berlinToDate`, `toLocalInput`).

## API calls

| Call | Used for | Endpoint function (`src/lib/api/endpoints/orders.ts`) |
| ---- | -------- | ----------------------------------------------------- |
| `GET /v1/admin/orders?needsRefund=…&paymentStatus=…` | The tabs of `/payments` | `api.orders.list` |
| `GET /v1/admin/orders/{id}/payment` | Documents, refunds and `refundable` of an order | `api.orders.payment` |
| `GET /v1/admin/payment-methods` | The ways of paying the shop offers now: the box "Payment methods" of Settings → Payments ([`shop-settings.md`](shop-settings.md)) | `api.paymentMethods.get` |
| `POST /v1/admin/orders/{id}/payment/refunds` | Decide a refund | `api.orders.createRefund` |
| `GET /v1/admin/refunds`, `/refunds/count`, `/refunds/{id}` | List, total, detail | `api.refunds.list`, `.count`, `.get` |
| `POST /v1/admin/refunds/{id}/complete`, `/cancel`, `/sync` | The steps of a refund | `api.refunds.complete`, `.cancel`, `.sync` |
| `GET /v1/admin/invoices`, `/invoices/{id}`, `/invoices/{id}/pdf` | List, detail, PDF | `api.invoices.list`, `.get`, `.pdf` |

Query keys (`src/lib/api/query-keys.ts`): `orders.payment(id)`, `refunds.list`, `refunds.count`, `refunds.detail`, `invoices.list`, `invoices.detail`. Every write of this feature invalidates `invalidation.payment`: orders, products, invoices, refunds, the attention overview, notifications, rewards and referrals.

Errors: a refusal of the refund decision is shown in the dialog. `REFUND_AMOUNT_INVALID` with `details.maximum` reads "At most X can be refunded", and the order is read again. `REFUND_NOT_FOUND` and `INVOICE_NOT_FOUND` (and a malformed id, `VALIDATION_FAILED`) show "does not exist" instead of an error.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/payments/payments-view.tsx` | `PaymentsView`: the tabs and their fixed filters. |
| `src/features/payments/refunds.tsx` | `RefundsView`, `RefundView`, the two confirmations. |
| `src/features/payments/invoices.tsx` | `InvoicesView`, `InvoiceView`, `readInvoiceSearch`, `useInvoicePdf`. |
| `src/features/orders/order-payment.tsx` | `OrderPaymentCard`, `RefundDialog`, `readRefund`, `refundOnItsWay`. |
| `src/features/orders/queries.ts` | `useOrderPayment`, `useOrderActions().createRefund`. |
| `src/components/domain/pdf-viewer.tsx` | `usePdfFile`, `PdfDialog` (shared with quotations). |
| `src/features/payments/payment-method.ts` | `paymentMethodLabel`, `cardBrandLabel`: the words for a way of paying and a card network. |
| `src/features/payments/payment-methods.test.ts` | Those words; the mock of `GET /payment-methods`; `wallet` in the payment block of an order. |
| `src/lib/api/types/payments.ts` | Types of sections 11 and 12. |
| `src/lib/status/transitions.ts` | `refundActions`. |
| `src/features/orders/order-flows.test.tsx` | The refund decision on the order, the list of orders waiting for a refund. |
| `src/features/orders/order-addresses.test.tsx` | The billing and the shipping address on the page of an invoice. |
| `e2e/orders-and-refunds.spec.ts` | A cancelled paid order is refunded by hand and completed. |
| `mocks/modules/payments.ts`, `mocks/pdf.ts` | The mock of the payment, refund and invoice calls. |

## Not built, limits and known gaps

- **No `Idempotency-Key`.** The API recommends the header on `POST /orders/{id}/payment/refunds` (section 11). `api.orders.createRefund` does not send it; the dialog's pending state is the only guard against a double decision.
- **"Ask Stripe" on a failed refund.** The API also answers `sync` for a `failed` Stripe refund; the panel offers the button only while the refund is `processing`.
- **An emptied reference is not sent** when a refund is completed, so the earlier one stays ([`DECISIONS.md`](../../DECISIONS.md), open items).
- **No component tests of their own** for the refund and invoice pages and for `readInvoiceSearch`; the workflows are covered through the order tests and the end-to-end spec.
- Payments are never recorded, changed or captured by hand: the API has no such call.
- The refund dialog says that a Stripe refund goes back "to the payment method the customer paid with"; it names no way of paying.
