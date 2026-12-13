# Shipping: the delivery fee, flat or by the box

What a customer pays for the delivery of an order. There are two ways, and the admin chooses which one is in force:

- **The flat fee** (the default): tiers by the value of the goods, for example 4.99 € and free from 50 €.
- **By the box**: every time the goods reach a threshold again, the delivery of one more box of limited weight is free; every other box costs a fee.

This is the technical document: the rules, the formulas, what is stored, the defaults and what was tested. The guides for the frontends are [admin-panel.md](admin-panel.md) and [retail-website.md](retail-website.md).

| | |
| --- | --- |
| **Status** | Flat fee: implemented and in force. By the box: **partially implemented**: the backend is complete and tested, it is switched off, and both frontends are being built |
| **Since** | Flat fee: the first version of the shop. By the box: 2026-11-20; the weight of a pack is its pack size since 2026-12-08 (section 3) |
| **Code** | `src/modules/shipping` (rules in `src/modules/shipping/shipping-rules.ts`); applied by `src/modules/cart/quote.service.ts` |
| **Data** | The settings `delivery_fee` and `shipping`; `shipsSeparately` on pack sizes; `shipping`, `items[].unitWeight` on orders |
| **Permissions** | `settings.read`, `settings.manage` (the rules, the calculator); `catalog.manage` (the mark "ships as a parcel of its own" on a pack size) |
| **Admin panel** | Flat fee: built. By the box: in progress ([prompt](../../integration/prompts/admin-panel-box-based-shipping.md)) |
| **Retail website** | Flat fee: built. By the box: in progress ([prompt](../../integration/prompts/retail-website-box-based-shipping.md)) |
| **Tests** | `test/shipping.e2e-spec.ts`, `src/modules/shipping/shipping-rules.spec.ts`, `test/checkout-setup.e2e-spec.ts`, `test/cart.e2e-spec.ts` |

## 0. The flat fee

The setting `delivery_fee` is a list of tiers `{ minOrderValue, fee }`, in cents with VAT included. The tier with the highest `minOrderValue` that the goods reach applies (`deliveryFeeFor` in `src/modules/settings/settings.ts`). "The goods" are what is paid for them: after a discount code and redeemed coins.

| Tiers | Goods | Delivery |
| --- | ---: | ---: |
| `[{ 0, 499 }, { 5000, 0 }]` | 49.99 € | 4.99 € |
| | 50.00 € | 0.00 € |
| `[{ 0, 699 }, { 2000, 499 }, { 4900, 0 }]` | 19.99 € | 6.99 € |
| | 20.00 € | 4.99 € |
| | 49.00 € | 0.00 € |

- One tier must begin at 0, and no two tiers may begin at the same value; 1 to 10 tiers (`PUT /v1/admin/settings/delivery-fee`).
- "Free delivery from …" is the lowest `minOrderValue` with a fee of 0 (`freeFrom`), or `null` when no tier is free. The bill of a cart says what is missing for it (`delivery.missingForFree`).
- A shop that never saved the setting delivers free.
- The fee an order was placed with stays with the order, whatever the setting says later.

The rest of this document is about delivery by the box. **It is switched off until an admin switches it on.** While it is off the flat fee is charged, and nothing about boxes is stored with an order.

## 1. The rule

> Every time the goods reach the free-delivery threshold again, the delivery of one more box is free. A box holds a limited weight. Boxes the order needs beyond the free ones cost a fee each.

With the owner's first settings (39 euros per free box, 25 kg per box, 6.99 euros per paid box up to 20 euros of goods and 4.99 euros above):

| Goods | Weight | Boxes needed | Free | Paid | Delivery |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 20 € | 10 kg | 1 | 0 | 1 | 6.99 € |
| 30 € | 20 kg | 1 | 0 | 1 | 4.99 € |
| 39 € | 20 kg | 1 | 1 | 0 | 0.00 € |
| 39 € | 30 kg | 2 | 1 | 1 | 4.99 € |
| 58 € | 30 kg | 2 | 1 | 1 | 4.99 € |
| 59 € | 40 kg | 2 | 1 | 1 | 4.99 € |
| 62 € | 45 kg | 2 | 1 | 1 | 4.99 € |
| 78 € | 45 kg | 2 | 2 | 0 | 0.00 € |
| 100 € | 60 kg | 3 | 2 | 1 | 4.99 € |
| 117 € | 60 kg | 3 | 3 | 0 | 0.00 € |

Every row of this table is a unit test (`shipping-rules.spec.ts`), and the 59 € → 78 € example runs through the real cart in `test/shipping.e2e-spec.ts`.

## 2. The formulas

All amounts are whole cents with VAT included, all weights whole grams. Nothing is a floating-point amount, so nothing is rounded.

```text
orderValue        = goods after the discount code and after redeemed coins,
                    VAT included, without the delivery   (of the lines that can be ordered)

requiredBoxes     = boxes the packs need                  (section 4)
unlockedFreeBoxes = floor(orderValue / freeThresholdPerBox)
freeBoxes         = min(requiredBoxes, unlockedFreeBoxes)
paidBoxes         = requiredBoxes - freeBoxes
feePerPaidBox     = fee of the first tier with orderValue <= upTo   (the last tier has no limit)
deliveryFee       = paidBoxes x feePerPaidBox

missingForNextFreeBox  = freeThresholdPerBox x (unlockedFreeBoxes + 1) - orderValue
missingForFreeDelivery = max(0, freeThresholdPerBox x requiredBoxes - orderValue)
```

- `orderValue` is the same figure the flat fee looks at: what is really paid for the goods. A discount code or coins lower it, and can cost a free box.
- A fee tier includes its upper value: with `upTo: 2000`, goods of exactly 20.00 euros pay that tier, 20.01 euros the next.
- All paid boxes of an order cost the same: the fee depends on the value of the goods, not on the box.
- With a free-delivery discount code (section 6) every box is free: `freeBoxes = requiredBoxes`, `deliveryFee = 0`, and `regularFee` says what the delivery would have cost.
- `freeThresholdPerBox: null` means no box is ever free by value.

The code is `src/modules/shipping/shipping-rules.ts`: pure functions without a database, used by the cart, the checkout and the admin's calculator alike.

## 3. The weight of a pack

**The weight of a pack is its pack size.** Nothing is kept per product, nothing is entered by hand, and nothing is added for packaging.

| Pack size stated in | Weight of one pack |
| --- | --- |
| g | the stated grams: 500 g → 500 g |
| kg | the stated kilograms in grams: 5 kg → 5000 g, 1.5 kg → 1500 g |
| ml, l | one gram per millilitre: 250 ml → 250 g, 1 l → 1000 g |
| pieces | `estimate.defaultWeight` per pack, whatever the count of pieces (500 g by default); flagged `estimated: true` |

A line of the cart weighs the weight of one pack times its quantity. The owner's example, which is a unit test and runs through the real cart and the calculator in `test/shipping.e2e-spec.ts`:

| Line | Packs | Weight |
| --- | ---: | ---: |
| Toor Dal 500 g | 4 | 2 kg |
| Basmati Rice 5 kg | 3 | 15 kg |
| Atta 1 kg | 3 | 3 kg |
| **Together** | **10** | **20 kg** |

With a box of 25 kg that is one box with 5 kg of room.

- The unit conversion is the one the catalogue already does for every pack size (`packSize.baseQuantity`: grams, millilitres or pieces), so there is no second table of units.
- A pack sold by the piece states no weight. It is the only case with a value of its own, and the only one flagged `estimated`: the weight of such a pack is one number of the settings, not a figure per product. On 2026-11-20 the catalogue had 4,792 pack sizes, 4,733 of them stated in g, kg, ml or l and 59 in pieces.
- Weights are whole grams; a pack size below one gram counts as one gram.

**Before 2026-12-08** a pack size could carry a shipping weight of its own (`variants[].shippingWeight`), and a pack size without one was estimated from its pack size plus a packaging percentage; the box itself had a tare weight. All three are out of use. For a panel or a spreadsheet from before:

| Sent | What happens |
| --- | --- |
| `shippingWeight` on a pack size (create, change) | accepted, not stored, not answered |
| `boxTareWeight`, `estimate.packagingPercent` in the rules | accepted, not used, answered as `0` |
| the column `shipping_weight_kg` of a catalogue file | ignored, and named in `unknownColumns` |
| the list and the bulk update of weights (`/v1/admin/shipping/weights`) | gone (`404`): there is no list of weights to keep |

A `shippingWeight` stored on a product before is left where it is and is read by nothing. Orders placed before keep the weights and the packaging figures they were placed with (section 8).

## 4. The boxes

A box holds `maxBoxWeight` grams of goods. The box itself is not weighed.

**Packs are never divided.** Three packs of 13 kg need three boxes of 25 kg, although together they weigh 39 kg, which "39 / 25" would call two. The count of boxes is therefore not `total weight / capacity`, but the result of really packing the packs:

- The heaviest packs go first, each into the first box that still has room for it ("first fit decreasing").
- The result is always a packing that can be done, so it never counts **fewer** boxes than are physically needed: the delivery is not undercharged.
- For groceries, with many small packs that fill the gaps, it is the best possible packing nearly always. A rare mix of awkward sizes can come out one box above the best possible packing. In a test with 30,000 packs of three awkward weights the result was within 0.5 % of the count the weight alone would call for.
- It is deterministic: the same cart always gives the same boxes, on the cart page, at checkout and in the calculator.
- Volume is not looked at, only weight. For a bulky or fragile pack there is the mark below.

Two kinds of packs get a parcel of their own and share no box:

1. **Marked by the admin** (`variants[].shipsSeparately: true`): every pack travels alone, a sack that is shipped as it is, for example.
2. **Too heavy for a box with others**: a pack heavier than what a box holds.

A parcel that travels alone counts as one box in every formula: it can be one of the free ones, or costs the fee of a paid box.

**A pack heavier than a box may be at all** (`> maxBoxWeight`) is flagged `overweight`. What happens to it is the admin's choice (`overweight`):

- `own_parcel` (default): it is sent as a parcel of its own and counts as one box.
- `not_orderable`: its line of the cart gets the issue `too_heavy`, the cart cannot be ordered until it is removed, and checkout answers `409 ORDER_ITEMS_NOT_ORDERABLE`.

Either way it is never divided and never packed into a box it does not fit: a sack of 30 kg with a box of 25 kg is one parcel of 30 kg, not a box and a rest.

The first 50 boxes of an order are listed one by one; the counts (`requiredBoxes`, `freeBoxes`, `paidBoxes`) and the fee always cover all of them.

## 5. The settings

One setting, `shipping`, stored like every other business rule (collection `settings`, key `shipping`). Nothing of the rule is in the code but the defaults below, which apply until the admin saves the setting.

| Field | Default | Meaning |
| --- | --- | --- |
| `enabled` | `false` | Box-based shipping on or off. Off: the flat `deliveryFee` tiers are charged. |
| `freeThresholdPerBox` | `3900` | Cents of goods per free box. `null`: never free by value. |
| `maxBoxWeight` | `25000` | Grams of goods one box may hold. |
| `boxTareWeight` | `0` | Out of use since 2026-12-08: always `0`. |
| `feeTiers` | `[{ upTo: 2000, fee: 699 }, { upTo: null, fee: 499 }]` | Fee of one paid box by the value of the goods. Exactly one tier has `upTo: null`. |
| `countries` | `["DE"]` | Where orders are delivered. Checked when an order is placed. |
| `estimate.packagingPercent` | `0` | Out of use since 2026-12-08: always `0`. |
| `estimate.defaultWeight` | `500` | Grams of one pack sold by the piece. |
| `overweight` | `own_parcel` | What happens to a pack heavier than a box may be. |

Validation (`PUT /v1/admin/settings/shipping`, `400 VALIDATION_FAILED`): whole numbers in range; 1 to 10 tiers; exactly one tier without an upper limit and no two tiers ending at the same value, so the tiers can neither leave a gap nor overlap; countries from the list the shop can deliver to. The two fields out of use are accepted, so that a panel from before keeps saving, and are not used.

**Delivery countries.** The list can only hold Germany today. That is deliberate: delivering to another country needs more than a setting (the VAT rules for cross-border sales to consumers, address formats, carrier prices per country). The setting, its check at checkout (`409 DELIVERY_COUNTRY_NOT_SERVED`) and the field in the shop's settings are in place, so a second country is a change in one list once those points are solved.

## 6. Free-delivery discount codes

Besides `percent` and `fixed`, a discount code can be of the type **`free_delivery`**. Such a code takes nothing off the goods (`value` is 0, `amount` is 0) and makes the delivery of the order free, whatever it weighs. Everything else a code can do applies to it too: a period, a limit of uses, once per customer, a minimum order value, the reserve / count / release of uses.

- Under the box rules every box is free; the bill says `freeByCode: true` and `regularFee` (what the delivery would have cost).
- Under the flat fee the delivery fee is 0.
- The code counts as "a discount code" for the coins rule `combinableWithDiscountCodes`.
- A code cannot be both: a percentage off **and** free delivery needs two codes, and an order takes one.

There is no automatic free-delivery period without a code, and no product that is excluded from the free-delivery value. Both are noted in section 11.

## 7. API

<!-- docs:routes /v1/admin/shipping -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/admin/shipping/preview` | Admin: `settings.read` | Try the shipping rules on an order made up |

<!-- docs:end -->

The rules themselves are a setting, saved with `PUT /v1/admin/settings/shipping` and read with `GET /v1/admin/settings` ([settings](../settings.md)). Besides these routes, delivery by the box shows in:

| Where | What |
| --- | --- |
| `GET /v1/admin/settings`, `GET /v1/store/settings` | `shipping`; under the box rules `deliveryFee` of the store answer states them for an order of one box |
| Products: create, add or change a pack size | `shipsSeparately`; the pack size answers it |
| Catalogue import and export | the column `ships_separately` |
| Discount codes | the type `free_delivery`, with `value` 0 |
| Every answer that is a bill (cart, preview, checkout discount, checkout rewards) | `shipping` and `lines[].weight`; the line issue `too_heavy` |
| `POST /v1/store/checkout`, `POST /v1/store/guest/checkout` | the refusal `409 DELIVERY_COUNTRY_NOT_SERVED` |
| Orders, for the customer and the admin | `shipping`, `items[].unitWeight`, `items[].weightEstimated`; the admin also sees the rules the order was placed with |

Every field with a full answer is in [admin-panel.md](admin-panel.md) and [retail-website.md](retail-website.md).

## 8. What is stored

All additions are optional fields; no existing document has to be changed and no migration or new index is needed.

**`products.variants[]`**

| Field | Type | Meaning |
| --- | --- | --- |
| `shipsSeparately` | Boolean | Present and true: every pack is a parcel of its own. |

`shippingWeight` is no field of the schema any more. A value stored before 2026-12-08 stays in the document and is read by nothing; no migration removes it.

**`orders`** (only on orders placed while box-based shipping was on)

| Field | Meaning |
| --- | --- |
| `items[].unitWeight` | Grams of one pack when the order was placed. |
| `items[].weightEstimated` | Whether that weight was not stated by the pack size: a pack sold by the piece. On orders from before 2026-12-08: a pack size without a shipping weight of its own. |
| `shipping.rules` | The rules the fee was calculated with: `freeThresholdPerBox`, `maxBoxWeight`, `boxTareWeight`, `feeTiers`, `packagingPercent`, `defaultWeight`, `overweight`. |
| `shipping.*` | `orderValue`, `goodsWeight`, `packagingWeight`, `totalWeight`, `weightEstimated`, `requiredBoxes`, `unlockedFreeBoxes`, `freeBoxes`, `paidBoxes`, `feePerPaidBox`, `regularFee`, `fee`, `freeByCode`. |
| `shipping.boxes[]` | The first 50 boxes: `number`, `weight`, `separate`, `overweight`, `free`, `fee`. |

Orders placed since 2026-12-08 record `0` for `shipping.rules.boxTareWeight`, `shipping.rules.packagingPercent` and `shipping.packagingWeight`, so `totalWeight` equals `goodsWeight`. An order from before keeps the values it was placed with and is read as it was stored (tested).

`totals.deliveryFee` stays the fee the customer was charged; `shipping.fee` repeats it.

**`discountCodes.type`** and **`orders.discount.type`** can be `free_delivery`.

**`settings`**: a new document with the key `shipping`, written the first time the admin saves the rules.

## 9. How it fits the rest

- **One calculation.** The cart page, the preview for visitors, the checkout and the guest checkout call the same quote. The order is created from that quote on the server; nothing a browser sends about weights, boxes or fees is read.
- **The customer agrees to a total.** Checkout takes `expectedTotal`. If the bill is another one by then (the rules changed, the cart changed), the order is refused with `409 ORDER_TOTAL_CHANGED` and the new bill, as before.
- **Stripe** is asked for `totals.total` of the order, delivery included. The payment page is created from the order, never from the cart, so a change of the cart or of the rules after the order was placed cannot change what is charged.
- **Snapshots.** The order keeps the fee, the boxes, the weights and the rules. A later change of the settings or of a pack size counts for carts and new orders only. Tested: an order placed under 39 € / 25 kg stays as it was after the rules were set to 99 € / 30 kg.
- **Idempotency.** The same `Idempotency-Key` answers the first order, also when it arrives twice at the same moment and also when the rules changed in between. Webhook events of Stripe act on the stored order and never calculate shipping again.
- **VAT.** Unchanged: the delivery fee is shared among the VAT rates of the goods in proportion to their net value (`shareDeliveryFee`), so delivery is taxed like the goods it belongs to. Invoices and credit notes take the fee from the order as before.
- **Corrections, returns, cancellation.** Unchanged rules of `order-final.ts`: the delivery fee that was agreed stays whatever the goods are worth after a correction or a partial return; only when nothing is kept (everything returned, or the order cancelled) there is no fee and the customer gets it back. The boxes of the order are not counted again after a correction.
- **Profit of an order (Model B).** _Delivery fees_ are what the customer was charged for the delivery, as in the bill and VAT included: 4.99 € for one paid box, 0 for a free delivery (the VAT in them is stated beside them and is no profit; see [order-profit.md](../order-profit.md), rule 10). _Delivery cost_ is the shop's own cost, copied into the order when it is placed. One thing is new there: **under the box rules the delivery cost and the packaging cost of the settings count per box**, because every box is a parcel to pay for and a carton to fill. An order of two boxes with `deliveryCost` 6.50 € is recorded with a delivery cost of 13.00 €, also when the customer paid nothing for the delivery. `otherCost` stays per order. Under the flat fee both count once per order, as before.
- **Discount codes and coins** are taken off the goods first; the box rules look at what is left. A 10 % code on 78 € of goods leaves 70.20 €, which unlocks one box instead of two.
- **Emails and invoices** show the delivery fee of the order as before.
- **Analytics** sums `totals.deliveryFee` as before.

## 10. Tests

Run on 2026-12-08: `npx tsc --noEmit`, `npm run lint`, `npx vitest run` (unit) and the end-to-end suite on an in-memory MongoDB with a fake Stripe.

**Unit, `src/modules/shipping/shipping-rules.spec.ts` (50 tests):** the weight of a pack (grams and kilograms as stated, a millilitre as a gram, the weight of the rules for a pack sold by the piece, whole grams, nothing added whatever a panel from before sent); the owner's example of 20 kg in one box of 25 kg with 5 kg of room; packing (empty cart, filling a box before the next, packs that cannot share a box, light packs filling the gaps of heavy ones, marked parcels, overweight packs as parcels that are never divided, 30,000 packs within a second); fee tiers (both sides of the 20 € boundary, tiers in any order, gaps and overlaps refused, the single-box view for the shop); the ten rows of the owner's table; one more free box at every threshold; never more free boxes than needed; two paid boxes; the 59 € and 78 € orders; weights and room per box; changed settings (49 € / 30 kg / one fee); no threshold; a free-delivery code; a parcel that travels alone; an empty cart; an order of 80 boxes; the rules as they are saved (the fields out of use accepted and answered as 0).

**End to end, `test/shipping.e2e-spec.ts` (44 tests):** defaults and "off means as before" (cart, shop settings, a paid order without any shipping record); validation and permissions of the rules; the packaging values of a panel from before accepted and not used; the calculator; the weight of a pack size is its pack size; `shippingWeight` from a panel from before accepted and not kept; no list of weights any more (`404`); no weight column in the spreadsheet, the mark for a parcel of its own still there; the copy of a product; the cart at 10 €, 20 €, 25 €, 39 €, 39.50 € in two boxes, 59 € → 78 € → back, the owner's example of 20 kg, a pack sold by the piece and a millilitre as a gram, a visitor's preview, goods at two VAT rates; a percentage code that costs a free box; a free-delivery code; the value rules of the code types; coins that cost a free box; an order with its snapshot, the amount sent to Stripe, the costs per box and the profit figures; a free order with delivery fees of 0 that still costs two parcels; an order under a free-delivery code; rules changed after the order; an order from before read with its packaging figures; `ORDER_TOTAL_CHANGED`; one order for one key sent three times; two customers at the same moment; a partial return that keeps the fee; a cancellation that gives it back; overweight packs as parcels that are never divided, as not orderable, marked parcels, a box as roomy as it may be heavy; the delivery country; switched off again with a free-delivery code under the flat fee.

**Existing tests:** all unit tests and all end-to-end tests of the project pass.

## 11. Limits and open decisions

1. **The weight is the pack size, not the scale.** The packaging of a pack and the carton are not counted, by the owner's decision of 2026-12-08: a box of 25 kg holds 25 kg of stated pack sizes. A carrier's limit should therefore be set a little below what the carrier allows, in `maxBoxWeight`. Packs sold by the piece all count with one weight (`estimate.defaultWeight`).
2. **Weight only, no volume.** A light and bulky pack fills more of a box than its weight says. `shipsSeparately` covers single packs; a full volume model would need the dimensions of every pack and of the box.
3. **Calculated boxes, not shipped boxes.** The order records the boxes the calculation found. If the packer uses another number of parcels, the delivery cost in the profit of that order is not corrected. A field "parcels actually shipped" on the order would close this.
4. **Delivery cost per box** (section 9) is my reading of "the actual shipping expense". If the owner's `deliveryCost` is meant per order whatever the boxes, it is one line to change.
5. **Free delivery by promotion** exists as a discount code. Not built: free delivery for everybody in a period without a code, a free-delivery code limited to a number of boxes, products that do not count towards the free-delivery value, products that never ship free.
6. **Other delivery countries** need the work named in section 5.
7. **No limit on the size of an order.** A cart of 40 boxes is priced correctly and can be ordered. A maximum of boxes per online order would be a small addition if wanted.
8. **The frontends.** Until the website shows the boxes, a customer whose cart needs a second box sees a correct total and a correct delivery fee, but no explanation of it. The website should be updated before the rules are switched on.

## 12. Switching it on

1. Deploy the API. Nothing changes: the rules are off.
2. Update the admin panel (settings page) and the website (cart and checkout).
3. Mark the pack sizes that must travel alone (`shipsSeparately`), if there are any.
4. Set the rules and try them in the calculator.
5. Set `enabled: true`. Carts are priced by the box from the next request; orders placed before keep their fee.
6. To go back, set `enabled: false`: the flat tiers are charged again at once, and the rules stay saved.

## 13. Code map

<!-- docs:files src/modules/shipping -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/shipping/admin-shipping.controller.ts` | Controller | Delivery by the box in the admin panel. |
| `src/modules/shipping/shipping-rules.spec.ts` | Unit tests | 41 tests |
| `src/modules/shipping/shipping-rules.ts` | Rules and helpers | Delivery by the box, with no database in sight. |
| `src/modules/shipping/shipping.module.ts` | Module | Delivery by the box in the admin panel. |
| `src/modules/shipping/shipping.service.ts` | Service | The calculator of the admin panel. |
| `src/modules/shipping/dto/shipping.dto.ts` | Requests | An order made up to try the shipping rules on. |

<!-- docs:end -->

The setting, its request and its check are in `src/modules/settings/settings.ts`, `src/modules/settings/dto/shipping-settings.dto.ts` and `src/modules/settings/shipping-settings.ts`. The fee enters a bill in `src/modules/cart/quote.service.ts`; the order keeps it in `src/modules/orders/orders.service.ts` (`shippingOf`) and shows it in `src/modules/orders/order-view.service.ts`.
