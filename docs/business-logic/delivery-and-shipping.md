# Delivery fee and shipping by the box

What a customer pays for delivery, and how that figure comes about. **The calculation is the API's.** The cart, the checkout and the admin's calculator all call the same code on the server; the panel sets the rules, sends made-up orders to the calculator, and prints what the API answers and what an order recorded. Nothing in the panel works out a delivery fee. Backend rules: [`reference/backend/box-based-shipping.md`](../reference/backend/box-based-shipping.md); contract: sections 5 and 34 of [`api/admin-api-reference.md`](../api/admin-api-reference.md). The screens are in [`features/shipping.md`](../features/shipping.md).

All amounts are whole cents with VAT included, all weights whole grams ([`money-vat-and-units.md`](money-vat-and-units.md)).

## Two ways to charge delivery

| | Flat delivery fee | Box-based shipping |
| - | ----------------- | ------------------ |
| Setting | `deliveryFee.tiers` | `shipping` |
| Charged when | `shipping.enabled` is `false` (the default) | `shipping.enabled` is `true` |
| Depends on | the value of the goods | the value of the goods and the weight of the packs |
| Saved with | `PUT /settings/delivery-fee` | `PUT /settings/shipping` |
| Recorded on the order | `totals.deliveryFee` | `totals.deliveryFee` and `shipping` (boxes, weights, rules) |

Only one is charged at a time. Switching box-based shipping on or off takes effect for carts and new orders from the next request. Both sets of rules stay saved whichever is in use; the page "Delivery fee" says "Not charged while box-based shipping is on." while the switch is on. Orders that are placed keep their fee.

In both, the **value of the goods** is what the customer really pays for them: after a discount code and after redeemed coins, VAT included, without the delivery. A code or coins can therefore move an order into another tier or cost it a free box.

## The flat delivery fee

One to ten tiers, each `{ minOrderValue, fee }`. The **highest tier an order reaches** applies. One tier must start at 0 and no two tiers may start at the same value, so every order has exactly one fee. A fee of 0 means free delivery. A fresh installation has one tier, free from 0.

Example with `[{ 0 → 499 }, { 5000 → 0 }]`: goods of €49.99 pay €4.99; goods of €50.00 are delivered free.

The panel checks the two tier rules before sending (`tierProblems` in `src/features/settings/delivery-fee.ts`) and says the tiers in sentences (`tierSentences`).

## Box-based shipping

### The rule

> Every time the goods reach the free-delivery threshold again, the delivery of one more box is free. A box holds a limited weight. Boxes the order needs beyond the free ones cost a fee each.

### The formulas, as the API states them

```text
orderValue        = goods after the discount code and after redeemed coins,
                    VAT included, without the delivery

requiredBoxes     = boxes the packs need                       (see "The boxes")
unlockedFreeBoxes = floor(orderValue / freeThresholdPerBox)
freeBoxes         = min(requiredBoxes, unlockedFreeBoxes)
paidBoxes         = requiredBoxes - freeBoxes
feePerPaidBox     = fee of the first tier with orderValue <= upTo  (the last tier has no limit)
deliveryFee       = paidBoxes x feePerPaidBox

missingForNextFreeBox  = freeThresholdPerBox x (unlockedFreeBoxes + 1) - orderValue
missingForFreeDelivery = max(0, freeThresholdPerBox x requiredBoxes - orderValue)
```

- A fee tier **includes its upper value**: with `upTo: 2000`, goods of exactly €20.00 pay that tier, €20.01 the next.
- All paid boxes of an order cost the same: the fee depends on the value of the goods, not on the box.
- `freeThresholdPerBox: null` means no box is ever free by value.

With the owner's first rules (one free box per €39.00, 25 kg per box, €6.99 per paid box up to €20.00 of goods and €4.99 above):

| Goods | Weight | Boxes | Free | Paid | Delivery |
| ----: | -----: | ----: | ---: | ---: | -------: |
| €20 | 10 kg | 1 | 0 | 1 | €6.99 |
| €39 | 20 kg | 1 | 1 | 0 | €0.00 |
| €39 | 30 kg | 2 | 1 | 1 | €4.99 |
| €78 | 45 kg | 2 | 2 | 0 | €0.00 |
| €100 | 60 kg | 3 | 2 | 1 | €4.99 |

The full table of ten is in the backend document. The panel's page "Shipping rules" sends those ten orders to the API under the rules in the form, and an eleventh with mixed pack sizes: 4 × 500 g, 3 × 5 kg and 3 × 1 kg for €45.00 weigh 20 kg and need one box of 25 kg with 5 kg of room (`EXAMPLE_ORDERS` in `src/features/shipping/rules.ts`). The mock API reproduces them (`mocks/shipping.ts`, `mocks/shipping.test.ts`).

### The weight of a pack

**One pack weighs what its pack size says** (since 8 December 2026). Nothing is entered per product, nothing is added for packaging, and the box itself is not weighed:

| Pack size stated in | Weight of one pack |
| ------------------- | ------------------ |
| g | the stated quantity: 500 g counts as 500 g |
| kg | 1000 g per kilogram: 5 kg counts as 5000 g |
| ml, l | one gram per millilitre: 250 ml counts as 250 g, 1 l as 1000 g |
| pieces | `estimate.defaultWeight` per pack, whatever the count of pieces (500 g by default) |

The weight of a line is the weight of one pack times the quantity. Only a pack sold by the piece is flagged `estimated`, because its pack size states no weight. The panel shows these figures and formats grams as kilograms; it adds and multiplies nothing.

**Before 8 December 2026** every pack size could have a shipping weight of its own, a missing one was estimated with a packaging percent, and an empty box had a weight. The API dropped all three (`shippingWeight`, `estimate.packagingPercent`, `boxTareWeight` are accepted and not used, and answered as `0` or not at all). Orders of that time keep their figures; see "What an order records".

### The boxes

A box holds `maxBoxWeight` grams of goods.

- **Packs are never divided.** Three packs of 13 kg need three boxes of 25 kg, although together they weigh 39 kg. The count is the result of really packing the packs: the heaviest first, each into the first box that still has room.
- The result never counts fewer boxes than are physically needed, and it is the same for the same cart on the cart page, at checkout and in the calculator.
- Only weight is looked at, not volume.

### Parcels of their own

Two kinds of packs share no box and count as **one box each** in every formula:

1. a pack size marked by the admin, `shipsSeparately` ("Ships as a parcel of its own"): a sack that is shipped as it is, for example;
2. a pack heavier than what a box holds.

Such a parcel can be one of the free boxes or costs the fee of a paid box. The panel names it "Parcel 3" instead of "Box 3" and adds "travels alone".

### Overweight

A pack heavier than a box may be at all (`> maxBoxWeight`) is flagged `overweight`. What happens to it is the setting `overweight`:

| Value | Label in the panel | Effect |
| ----- | ------------------ | ------ |
| `own_parcel` (default) | Send it as a parcel of its own | It travels alone and counts as one box. |
| `not_orderable` | It cannot be ordered online | Its cart line gets the issue `too_heavy`; the cart cannot be ordered until it is removed. |

Either way it is never packed into a box it does not fit. The calculator and the order mark such a parcel "Heavier than a box".

### Delivery countries

`shipping.countries` can only hold `DE` today, and the API checks it when an order is placed. The panel shows it read-only and sends it back as it came.

## Free-delivery codes

A discount code of the type `free_delivery` takes nothing off the goods (its value is 0) and makes the delivery of the order free, whatever it weighs. Everything else a code can do applies: a period, a limit of uses, once per customer, a minimum order value.

- Under the box rules every box is free: `freeBoxes = requiredBoxes`, the fee is 0, `freeByCode` is `true`, and `regularFee` says what the delivery would have cost.
- Under the flat fee the delivery fee is 0.
- An order takes one code, so a percentage off and free delivery cannot be combined.

The code is created on the discount pages ([`features/discount-codes.md`](../features/discount-codes.md)). The calculator has the checkbox "With a free-delivery code". On an order the panel shows the badge "Free delivery by code" with what it saved; that saving is known only for an order priced by the box, because only that order records `regularFee`.

## What an order records

An order placed while box-based shipping was on carries a record `shipping` that never changes afterwards:

| Field | Meaning |
| ----- | ------- |
| `orderValue` | The value of the goods the rules looked at. |
| `weight` | `goods`, `packaging`, `total` in grams, and `estimated`. Today `packaging` is 0 and `estimated` means a pack sold by the piece. On an order from before 8 December 2026 `packaging` can be above 0, and `estimated` meant a pack size without a shipping weight on record. |
| `requiredBoxes`, `unlockedFreeBoxes`, `freeBoxes`, `paidBoxes` | The counts. |
| `feePerPaidBox`, `regularFee`, `fee`, `freeByCode` | The fee and how it came about. `fee` repeats `totals.deliveryFee`. |
| `boxes[]` | The first 50 boxes: number, weight, travels alone, overweight, free, fee. The counts cover all boxes. |
| `rules` | The rules the order was placed with. An order from before 8 December 2026 can have a `boxTareWeight` and an `estimate.packagingPercent` above 0. |

Each line also has `unitWeight` and `weightEstimated`. On every other order `shipping` is `null`.

The panel prints this record in the card "Delivery" (`OrderBoxes` in `src/features/orders/order-shipping.tsx`) and the weight of one pack on each line. It does not recalculate it: today's rules and the calculator have no say in it. **An old order is shown as it was stored**: its packaging weight and "… of it the box itself" appear when the stored value is above 0, and never on an order of today. An order that paid the flat fee shows only its delivery fee.

Further rules of the API that the panel only displays:

- **After a correction or a partial return** the agreed delivery fee stays, whatever the goods are worth then. Only when nothing is kept (everything returned, or the order cancelled) there is no fee and the customer gets it back. The boxes are not counted again. The confirmations of the panel restate this before a correction (`src/features/orders/order-dialogs.tsx`, with `src/features/orders/bill.ts`).
- **Calculated boxes, not shipped parcels.** If the packer uses another number of parcels, nothing has to be entered and the fee stays.
- **VAT.** The delivery fee is shared among the VAT rates of the goods in proportion to their net value; invoices take it from the order.
- **Profit.** Under the box rules the delivery cost and the packaging cost of the order-cost settings are recorded once per box; see [`pricing-and-profit.md`](pricing-and-profit.md).

The order of events around an order is in [`order-lifecycle.md`](order-lifecycle.md).

## Where the panel shows the API's figures

| Screen | Call | What is shown |
| ------ | ---- | ------------- |
| Settings → Shipping rules, "Try it" and "Examples" | `POST /shipping/preview` with the rules of the form | Boxes, free and paid, the fee, each box, what is missing for the next free box. |
| Order page, card "Delivery" | `GET /orders/{id}` | The record of the order. |

## Limits

Named by the backend document (section 11) and unchanged by the panel: weight only, no volume; no field for the parcels really shipped; no free-delivery period without a code; no products excluded from the free-delivery value; no maximum of boxes per order; Germany only.
