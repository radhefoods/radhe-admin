# The order lifecycle

How an order moves from checkout to delivery, what can happen to it afterwards (correction, cancellation, return, problem report), and how money and stock follow. The backend decides every rule here; the panel shows the result and offers the steps the API allows. The contract is in sections 9, 10, 11, 29 and 33 of [`api/admin-api-reference.md`](../api/admin-api-reference.md). The screens are in the feature documents: [orders](../features/orders.md), [returns](../features/returns.md), [problem reports](../features/problem-reports.md), [payments, refunds and invoices](../features/payments-refunds-invoices.md), [the fulfilment tracker](../features/fulfilment-tracker.md).

Source files: `src/lib/status/index.ts` (labels and tones), `src/lib/status/transitions.ts` (the order of the steps), `src/features/orders/bill.ts` and `billAfterCorrection` in `src/features/orders/order-dialogs.tsx` (the arithmetic of the final bill), `src/lib/api/query-keys.ts` (what a change makes stale).

## Order statuses

| Status            | Meaning                                                    | Tone in the panel |
| ----------------- | ---------------------------------------------------------- | ----------------- |
| `pending_payment` | Created at checkout, not paid. Nothing is reserved.        | neutral           |
| `confirmed`       | Paid; waits for a person to prepare it.                    | attention         |
| `processing`      | Being prepared.                                            | moving            |
| `dispatched`      | On its way; `delivery.dispatchedAt` is set.                | moving            |
| `delivered`       | Arrived; `delivery.deliveredAt` is set.                    | success           |
| `cancelled`       | Ended before delivery.                                     | neutral           |
| `returned`        | Everything of a delivered order came back.                 | neutral           |

Labels are the API's names made readable (`humanize`); a status the panel does not know is shown in grey.

## Payment statuses

| Status       | Meaning                                                                  |
| ------------ | ------------------------------------------------------------------------ |
| `pending`    | The customer has not paid yet.                                           |
| `authorized` | The bank approved the amount; the stock is being taken and the money captured. |
| `paid`       | Captured. The invoice is issued at this moment.                          |
| `failed`     | The last attempt did not go through, or the page expired; the customer can pay again. |
| `refunded`   | Everything that was paid went back.                                      |

An order that is paid and partly refunded stays `paid`; the payment block carries `creditedAmount`, `refundedAmount` and `needsRefund` (section 11.1 of the API reference).

## Who moves an order

| Actor    | What it does                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------------- |
| Payment (Stripe, recorded as "The system") | Confirms a pending order: takes the stock, captures the money, issues the invoice, sets `confirmed` and `paid`. If an item sold out meanwhile, nothing is charged and the order is cancelled with the reason `sold_out`. |
| Admin    | `processing`, `dispatched`, `delivered`, one step back, cancellation, delivery method and tracking, quantity corrections, decisions on returns and reports, refunds. |
| Customer | Places the order, pays, gives up a pending order, cancels within `settings.orderPolicy.customerCancellation`, asks for a return, files a problem report. |
| System   | The cleanup job cancels an order whose payment page expired (`payment_not_completed`) and deletes unpaid orders after 72 hours ([`reference/backend/customer-accounts.md`](../reference/backend/customer-accounts.md) section 5). A completed return that brought everything back sets `returned`. |

The history of an order names the actor of every entry (`statusHistory[].by`); the panel shows the admin's name, "The customer" or "The system".

## The transitions the panel offers

```
pending_payment → confirmed (by the payment only), cancelled
confirmed       → processing, dispatched
processing      → confirmed, dispatched
dispatched      → processing, delivered
delivered       → dispatched
returned, cancelled → (none)
```

- The buttons of the order page are exactly `order.allowedStatuses`. The table `ORDER_TRANSITIONS` in `src/lib/status/transitions.ts` restates the documented transitions and is checked by `transitions.test.ts`; it decides nothing. `sortTransitions` sorts what the API allows along `ORDER_PATH` into the next step (primary button), further forward steps, and steps back (in the menu).
- A pending order has no button: `allowedStatuses` is `[]`.
- A step back corrects a mistake and tells the customer nothing. `dispatched` and `delivered` send the customer an email (and WhatsApp for `dispatched` when opted in); `processing` sends nothing.
- "Cancel the order" is offered when `order.canCancel` is true: in `pending_payment`, `confirmed`, `processing` and `dispatched`. After delivery the way back is a return.
- Delivery method, tracking number and quantity corrections are offered in `confirmed`, `processing`, `dispatched` and `delivered` (`ORDER_CHANGEABLE_IN`). This one check is the panel's own table; the API answers `409 ORDER_CANNOT_BE_CHANGED` otherwise.
- Bulk actions take only the normal way: `processing` from `confirmed`, `dispatched` from `confirmed` or `processing`, `delivered` from `dispatched`. Other orders are left as they are and named.
- When the API refuses a step (another admin was faster), the order is read again so the buttons are the true ones.

The reason for following the API is in [`DECISIONS.md`](../../DECISIONS.md), "Status transitions come from the API".

## Cancellation: money and stock

| The order was | Stock                                    | Money                                                                 |
| ------------- | ---------------------------------------- | --------------------------------------------------------------------- |
| Not paid      | Nothing was taken, nothing goes back.    | Nothing was charged. The open payment page is closed.                 |
| Paid          | The units go back to the stock (movement `cancel`). | Everything that was paid waits for a refund: `payment.needsRefund`, `refundable.suggested` = the paid amount. |

The customer gets the cancellation email. The API never refunds by itself: the admin decides the refund on the order. A discount code use that was counted is not given back by a cancellation; coins and referrals follow the rules of their programmes ([rewards](../features/rewards.md), [discount codes](../features/discount-codes.md)). An admin cancellation needs one of the reasons `customer_request`, `product_unavailable`, `duplicate_order`, `suspected_misuse`, `other`.

## Quantity corrections and the final bill

An order has two bills. `totals` is what was agreed at checkout and never changes. `finalTotals` follows the units that were delivered and kept. A correction sets `deliveredQuantity` of one line (between `returnedQuantity` and `quantity`), with a reason. The API then, in one transaction, issues a credit note, gives the undelivered units back to the stock (movement `release`) and leaves the credited amount waiting for a refund.

Before the admin confirms, the panel restates the amount with the API's arithmetic (`src/features/orders/bill.ts`):

- `keptLineTotal(item, kept)` = `kept × unitPrice − round(discountAmount × kept / quantity) − round(rewardAmount × kept / quantity)`. A kept unit costs its unit price less its part of the line's discount code and of the coins redeemed on the line.
- `billAfterCorrection` = the sum of the lines (the corrected line recalculated with `kept = delivered − returnedQuantity`, the others at their `finalLineTotal`) plus the agreed delivery fee. The fee stays, and the total is 0 only when no goods are kept.
- `creditForUnits(order, units)` = for each line, `keptLineTotal` before minus `keptLineTotal` after taking `units` more away. It is what a completed return or a refunded report credits for the goods; the delivery fee is not part of it.

All amounts are whole cents; see [`money-vat-and-units.md`](money-vat-and-units.md). The amount that counts is always the one the API answers; the preview exists so that a confirmation names real numbers (`DECISIONS.md`, "Confirmations").

## Returns

```
requested → approved, rejected, cancelled (by the customer)
approved  → completed, rejected
```

| Step      | Who      | Effect                                                                                           |
| --------- | -------- | ------------------------------------------------------------------------------------------------ |
| Request   | Customer | Per pack size, within `settings.returnPolicy.windowDays` of the delivery.                        |
| Approve   | Admin    | As asked or with fewer units per pack size (0 declines one). The customer is told. The order does not change. |
| Decline   | Admin    | The customer is told with the admin's message. The units can be asked for again.                |
| Complete  | Admin    | The accepted units are booked as `returnedQuantity`, the final bill falls by `creditAmount`, a credit note is issued, the customer is told. When everything came back, the order becomes `returned` and the delivery fee is credited too. |

**The restock switch.** Completing asks whether the units go back on the shelf. It is off by default, because food that came back is not sold again unless the admin says so. On sends `restock: true`: the accepted units are added to the stock (movement `return`) and `restockedAt` is set.

## Problem reports

```
open → in_review (taken on), cancelled (by the customer)
in_review → resolved, rejected
```

| Resolution    | Effect on the order                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| `refund`      | The units come off the delivered quantity as a correction (reason from the problems, note "Problem report RF-…"), which issues the credit note and leaves the money waiting for a refund. |
| `replacement` | None. Noted on the report; the replacement is sent by hand.                                          |
| `none`        | None. The customer reads the note.                                                                   |

Taking a report on sends no email and ends the customer's right to take it back. Resolving and rejecting email the customer; a rejection needs a note. A report without products cannot be refunded by the unit.

## Credit notes and refunds as a chain

1. **Something lowers what the customer owes:** a cancellation of a paid order, a quantity correction, a completed return, or a report resolved with a refund.
2. **A document follows** for the last three: a credit note on the invoice, issued by the API in the same transaction. `payment.creditedAmount` rises. A cancellation calls for everything that was paid.
3. **The money waits:** `payment.needsRefund` is true, the order is in the list `needsRefund=true` and counted on the start page. `refundable.suggested` says how much is called for.
4. **An admin decides the refund** on the payment card of the order, with `payments.manage`: through Stripe (when `refundable.stripePossible`) or by hand. Nothing goes back without this step.
5. **The refund completes:** a Stripe refund when Stripe confirms; a manual one when the admin marks it complete after sending the money (`refundActions` in `src/lib/status/transitions.ts` says which of complete, cancel and sync a refund offers). `refundedAmount` rises, the customer is told, and `paymentStatus` becomes `refunded` once everything paid went back.

Between steps 4 and 5 `needsRefund` stays true although nothing is left to decide; the panel then says "A refund of X is on its way" (`refundOnItsWay` in `src/features/orders/order-payment.tsx`). The return page and the report page read the state of step 3 to 5 from the order and link to its payment card. Details: [payments, refunds and invoices](../features/payments-refunds-invoices.md).

## What a change makes stale

`invalidation` in `src/lib/api/query-keys.ts` names what is read again after a write:

| Write                                     | Read again                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------- |
| Status, delivery, bulk action (`order`)   | orders, products, attention, notifications, rewards, referrals                          |
| Correction, cancellation, refund (`payment`) | the same, plus invoices and refunds                                                  |
| Return decision (`return`)                | returns, orders, products, invoices, attention, notifications, rewards, referrals       |
| Report decision (`issue`)                 | issues, orders, products, invoices, refunds, attention, notifications, rewards, referrals |

## What the fulfilment tracker counts

The tracker reads the same orders and returns and stores nothing but adjustments by hand ([`reference/backend/fulfilment-returns.md`](../reference/backend/fulfilment-returns.md) section 2):

- **Dispatched:** the delivered units (after corrections) of orders that are `dispatched`, `delivered` or `returned`, for the day of dispatch. Orders that wait and cancelled orders count nothing; an order stepped back from `dispatched` stops counting.
- **Returned:** the accepted units of `completed` returns, for the day of completion, as long as their order still counts.
- **Net sold:** Dispatched minus Returned, always. A return never lowers Dispatched.
- A correction lowers Dispatched, also one made for a problem report.
- Adjustments by hand change the report only: no order, no return, no stock.

## Related

- Delivery fee, boxes and methods: [`delivery-and-shipping.md`](delivery-and-shipping.md) and [shipping](../features/shipping.md).
- What an order cost and earned: [`pricing-and-profit.md`](pricing-and-profit.md) and [order costs and profit](../features/order-costs-and-profit.md).
- Who may do what: [`security/permissions.md`](../security/permissions.md).
