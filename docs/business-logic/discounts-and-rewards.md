# Discounts and rewards

How a discount code, redeemed coins and a referral change what a customer of the retail shop pays and earns, and which part of that the panel does itself.

**Authority:** the API decides every amount described here. The rules are specified in [`reference/backend/discount-codes.md`](../reference/backend/discount-codes.md), [`reference/backend/rewards.md`](../reference/backend/rewards.md), section 6 of [`reference/backend/box-based-shipping.md`](../reference/backend/box-based-shipping.md) and section 7 of [`reference/backend/customer-accounts.md`](../reference/backend/customer-accounts.md); the contract is sections 26, 27 and 30 of [`api/admin-api-reference.md`](../api/admin-api-reference.md). This document says what those rules are in short, where the panel shows their result, and the few things the panel calculates. The screens are described in [discount codes](../features/discount-codes.md), [rewards](../features/rewards.md), [referrals](../features/referrals.md) and [orders](../features/orders.md).

All amounts are whole cents, VAT included. Coins are whole numbers. Times are German time (Europe/Berlin). The wholesale site and its quotations take no codes and no coins.

## What the panel calculates and what the API decides

| Thing | Who | Where in the code |
| ----- | --- | ----------------- |
| Whether a code applies to a cart, the discount amount, its share per line | API | Shown from `order.discount`, `items[].discountAmount`, `totals.discount`. |
| The state of a code (`active`, `scheduled`, `expired`, `exhausted`, `inactive`) | API | Shown as returned; never worked out in the panel. |
| The state of a use and of redeemed coins (`reserved`, `used`, `released`) | API | Badges from `DISCOUNT_USE_STATE` and `REWARD_USE_STATE` in `src/lib/status/index.ts`. |
| How many coins an order earns, a redemption is worth, comes back or is taken back | API | Shown from `order.rewards`, `items[].rewardAmount`, `totals.rewards` and the ledger. |
| Whether a referral qualifies or is void | API | Shown from the referral's `status`. |
| **The live example next to "Percent per coin"** | Panel | `redemptionExample` in `src/features/rewards/rules.ts`. |
| **What kept or credited units cost, in a confirmation before a correction, a return or a refunded problem report** | Panel, repeating the API's formula | `keptLineTotal` and `creditForUnits` in `src/features/orders/bill.ts`. |
| **The balance after an adjustment by hand, restated in the dialog** | Panel (balance now plus the signed coins) | `AdjustDialog` in `src/features/rewards/adjust-dialog.tsx`. |
| The words for a code ("10 %", "12 of 100 · 1 at checkout", "Until …") | Panel, from the API's fields | `src/features/discounts/rules.ts`. |

The panel never applies a code, never redeems coins and never prices a cart: that happens on the checkout page of the shop.

## Discount codes

### How a code is applied over the lines

As the API states it (backend specification, section 3):

1. One code per order. It comes off the **goods**, never off the delivery fee.
2. The amount is `round(eligible goods × percent / 100)` for a percentage, or the smaller of the fixed value and the eligible goods for a fixed amount. With `appliesToSaleItems: false`, lines sold at a reduced price are not eligible.
3. The amount is spread over the eligible lines in proportion to their value. Each line's share is rounded down; the cents left over go to the lines with the largest remainders, so the shares add up exactly.
4. The total of a line is units × unit price less its share. VAT is computed on what is really paid.
5. `totals.subtotal` is the goods before the discount, `totals.discount` the amount taken off, `totals.total = subtotal − discount + deliveryFee` (less redeemed coins, below).

As the panel shows it on an order (`src/features/orders/order-items.tsx`):

- a block "Discount code" with the code (a link to the code list with `discounts.read`), "10 % off the goods · €1.80 taken off" and the state of the use;
- nothing at the single line: its share (`discountAmount`) is not shown in the Items table since 2026-12-26, and is still used for the amount of a correction or return;
- a row "Discount" between "Goods" and "Delivery" in both totals blocks ("Agreed at checkout" and the final bill);
- in the order lists, the code next to the order number.

Invoices and credit notes are the API's PDFs; the panel renders nothing of theirs.

### After a correction or a return

A unit that is credited is refunded at what was paid for it: its unit price less its part of the line's discount, `round(discountAmount × units / quantity)`, and less its part of the coins redeemed on the line, by the same rule. The panel repeats this arithmetic only to restate the amount in a confirmation before the request is sent:

```text
keptLineTotal(item, kept) = kept × unitPrice
                          − round(discountAmount × kept / quantity)
                          − round(rewardAmount   × kept / quantity)
```

`creditForUnits` is the difference between what the kept units cost before and after the credit. The reason is in [`DECISIONS.md`](../../DECISIONS.md) ("The amounts of a confirmation are the API's arithmetic"). The amount on the credit note is the API's. The order of events is described in [order lifecycle](order-lifecycle.md).

### States of a code

Derived by the API in this order: `inactive` (switched off), `scheduled` (before `startsAt`), `expired` (from `expiresAt` on), `exhausted` (the limit is reached), otherwise `active`. `usedCount + reservedCount` counts against `maxUses`.

### Uses: reserved, used, released

| State | When | Panel badge | Effect on the code |
| ----- | ---- | ----------- | ------------------ |
| `reserved` | The customer is at the payment page with the code: a hold, not a redemption. | At checkout | `reservedCount + 1` |
| `used` | The payment succeeded. | Paid | `usedCount + 1`, `reservedCount − 1` |
| `released` | The payment did not come: the payment page closed unpaid, the order was cancelled, or the customer checked out again. The hold is released by itself. | Not paid | `reservedCount − 1` |

A paid order keeps its use even if it is cancelled or refunded later. "Once per customer" means one paid order; for a guest it counts per email address. Only a confirmed payment uses a code; a released use of an order that still waits is taken again when the customer pays again. The panel shows the counts as "12 of 100 · 1 at checkout" (`usesText`): 12 orders paid with the code, 1 use held at the payment page now; on the page of a code they are "Paid orders" and "At checkout now" and the orders made with a code on the page of the code. A code that has uses keeps its text and cannot be deleted (`inUse`); it is switched off instead.

### Free-delivery codes

A code of type `free_delivery` takes nothing off the goods (`value` and `amount` are 0) and makes the delivery of the order free. Everything else applies unchanged: period, limit, once per customer, minimum, reserve and release of uses. A code cannot be both a percentage and free delivery, and an order takes one code.

On an order the panel shows "Free delivery" instead of a value. Under the box rules of delivery it adds what was saved, from `order.shipping.regularFee` when `order.shipping.freeByCode` is true; under the flat fee nothing more is on record. In the lists a free-delivery code reads "Free delivery" with the note "Nothing off the goods". A free-delivery code counts as a discount code for the rule about combining coins with codes. Delivery pricing itself is described with the shipping documents.

## Coins

### Earning rules

Every rule has its own switch on the Settings tab and gives nothing while the program is off. Guests have no coins.

| Rule | When | How many |
| ---- | ---- | -------- |
| Delivered order | When the order is marked delivered, never at payment. | `round(goodsPaid × coinsPerEuro / 100)`, where `goodsPaid = subtotal − discount − rewards` of the order's final totals, delivery excluded. €51.78 are 52 coins at one coin per euro. Multiplied by the campaign multiplier while a campaign runs. |
| Sign-up (welcome) | After the verified sign-up. | A fixed number, once per email address, spendable at once. |
| Referral, inviter | When the invited person's first order is delivered and the referral qualifies. | A fixed number, once per referral. |
| Referral, invited person | The same moment. | A fixed number, once per referral; off by default. |
| Published review | When an admin publishes the review. | A fixed number, once per order review. |

The API's defaults are: program off, one coin per euro, 100 coins for the inviter, welcome and review coins 0.

### Redemption as percent per coin

A coin is worth a percentage of the goods it is redeemed on, not a fixed amount: `discount = round(goods × coins × percentPerCoin / 100)`, where `goods` is the value of the lines after the discount code. At 0.01 % per coin, 100 coins are 1 % of the goods; 59 coins on €50.00 are 29.5 cents, rounded to 30. The same coins take more off a larger order. The delivery fee is never reduced. The coin discount is spread over the lines by the same rule as a discount code, so each line has a `rewardAmount`.

The API lowers the count to the fewest coins that give the same cents, so a customer never gives a coin that changes nothing.

**The live example in the panel.** Next to "Percent per coin" the Settings tab shows, while a number greater than 0 is typed: "100 coins = 1 % of the goods: €0.50 on €50.00 of goods." It is computed in the browser as `percent = 100 × percentPerCoin` and `round(5000 × percent / 100)` cents. It ignores the minimums and the caps and is only an illustration of the rate.

### Minimums and caps

All optional; an empty field is sent as `null` and is off.

| Setting | Effect at checkout |
| ------- | ------------------ |
| Minimum coins (`minCoins`) | A balance below it cannot redeem. |
| Minimum reward value (`minRedeemValue`) | A redemption worth less in cents is refused. |
| Minimum goods value (`minOrderValue`) | The goods of the cart must reach it. |
| Maximum coins per order (`maxCoinsPerOrder`) | The shop offers at most this many coins. |
| Maximum discount per order (`maxDiscount`) | The coins never take more off than this; the API's default is €5.00. |

A redemption can also never exceed the balance or the goods.

### Combinability with discount codes

`combinableWithDiscountCodes` on: a cart with a code can also redeem coins. The code is applied first and the coins are a percentage of the goods after the code. Off: a cart with a code, including a free-delivery code, cannot redeem coins. Order coins are earned on the goods after both.

### Reserved, used, released

| State on the order | When | Panel badge | Ledger row `redeem` |
| ------------------ | ---- | ----------- | ------------------- |
| `reserved` | The order was made; the coins left the spendable balance and wait for the payment. | Waiting for payment | `reserved` |
| `used` | The payment succeeded. | Spent | `spent` |
| `released` | The order was given up unpaid; the coins went back. | Given back unpaid | `released` |

An account shows `available` (spendable, never below 0), `reserved` (held by unpaid orders) and the exact `balance`.

### Giving back and taking back

When goods are credited after the payment (a correction, a completed return, a problem report resolved with a refund):

- the coins redeemed on those goods come back in proportion (a `redeem_return` row, "Returned");
- the coins the order earned shrink to what the goods still paid for earn (a `reversal` row, "Taken back").

A cancelled paid order gives back all coins not yet returned. A referral that becomes void and a review that is rejected or deleted after it was published take their coins back. A balance can go below zero this way: it is shown as 0 available and must be earned off. This is why the panel reloads the coin lists after every change to an order, a payment, a return, a problem report or a review (`invalidation` in `src/lib/api/query-keys.ts`).

### Expiry

Off by default. On: the whole balance expires after the set number of months without earning or spending (a daily job of the API writes an `expiry` row). Accounts with coins held by an open checkout wait. The panel sets the rule (1 to 120 months) and shows the day an account's coins expire (`expiresAt`).

### Adjustments by hand

An admin with `rewards.manage` adds or takes coins on an account with a reason (goodwill, correction, misuse, other) and a note. It is one `adjustment` row of the ledger, written once with the admin's name. Taking coins away may bring the balance below zero.

## Referral qualification

1. A registered customer has a code (8 characters, made on first request) and a link. Guests, blocked and closed accounts cannot refer; nobody can use their own code; a person is referred once.
2. The referral is `registered` when the invited person signs up with the code. It is refused at the sign-up when the person already paid for an order as a guest.
3. It is `qualified` when the invited person's **first delivered order** stands with nothing to refund. The referral then names that order, and the referral coins are given (if the rules are on).
4. It is `void`, with the reason `refunded`, when all the goods of that order are credited afterwards. The referral coins are taken back.

The panel shows the status, the code, both customers and the qualifying order in the referral list and on the customer page, and the coins as rows of the ledger ("Friend invited", "Invited by a friend"). It cannot change a referral.

## Related documents

- [Money, VAT and units](money-vat-and-units.md): cents, VAT per rate, rounding.
- [Order lifecycle](order-lifecycle.md): when an order is paid, delivered, corrected, cancelled.
- [Permissions](../security/permissions.md): `discounts.*`, `rewards.*`, `customers.read`, `reviews.*`.
