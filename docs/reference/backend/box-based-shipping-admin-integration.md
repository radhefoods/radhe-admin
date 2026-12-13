# Box-based shipping: integration guide for the admin panel

For the agent and the developers of `radhe-admin`. The API can price the delivery of an order by the boxes it needs, with one free box every time the goods reach a threshold. The admin sets the rules and sees the boxes of every order. This guide has every call the panel needs, with real answers.

The rule itself, the formulas and the limits are in [README.md](README.md). Section 34 of [admin-api.md](../../api/admin-api.md) is the short reference.

## 0. What changed on 2026-12-08

**The weight of a pack is its pack size.** 500 g counts as 500 g, 5 kg as 5000 g, 250 ml as 250 g, times the quantity. Nothing is entered per product and nothing is added for packaging. A panel built from the guide of 2026-11-20 has to change this:

| Before | Now | In the panel |
| --- | --- | --- |
| A page "Shipping weights" on the list and the bulk update of `/v1/admin/shipping/weights` | Both routes are gone (`404`) | Remove the page, its navigation entry and its API calls |
| A notice "Shipping weights of the catalogue" on the shipping rules, fed by that list | Nothing is missing any more: every pack size has its weight | Remove the notice and its call |
| `shippingWeight` on a pack size (form field, product answers, bulk) | Not answered; accepted and not stored when sent | Remove the field "Shipping weight" from the pack-size form and from the types |
| `boxTareWeight` ("Weight of the empty box") | Always `0`; accepted and not used when sent | Remove the field and "A box holds … kg"; a box holds `maxBoxWeight` |
| `estimate.packagingPercent` | Always `0`; accepted and not used when sent | Remove the field |
| `estimate.defaultWeight`: "pack sizes sold by the piece without a shipping weight" | The weight of every pack sold by the piece | Keep the field, with the label "Weight of a pack sold by the piece" |
| The column `shipping_weight_kg` of the catalogue spreadsheet | Not exported; ignored and named in `unknownColumns` when a file has it | Remove it from the table of columns and the help text |
| "Weight partly estimated" on an order: a pack size without a weight on record | Only for packs sold by the piece | Keep the note; reword it (section 6) |

Everything else is as it was: the switch, the threshold, the maximum weight of a box, the fee tiers, the delivery countries, what happens to a pack heavier than a box, the calculator ("Try it") with its examples, the mark "Ships as a parcel of its own", free-delivery codes, the delivery card of an order.

The old panel keeps working against the new API in everything but the weights page: its forms may still send the three fields that are out of use, and they are ignored.

## 1. What the feature does

> Every time the goods of an order reach the free-delivery threshold again, the delivery of one more box is free. A box holds a limited weight. Every box beyond the free ones costs a fee.

With 39 € per free box, 25 kg per box and 4.99 € per paid box:

- 59 € of goods weighing 40 kg need 2 boxes. One is free, the other costs 4.99 €.
- 19 € more of goods that still fit the two boxes: 78 €, both boxes free, delivery 0.00 €.

The weight of the goods comes from the pack sizes of the catalogue: one pack weighs what its pack size says (section 4). Three things are the admin's:

1. **The rules** (Settings → Shipping rules): on or off, the threshold, what a box may weigh, the fee tiers.
2. **The mark "Ships as a parcel of its own"** on a pack size that must not share a box.
3. **Free-delivery discount codes**: a type of the existing discount codes.

**The feature is off until an admin switches it on.** While it is off the shop charges the flat delivery fee the panel already manages (`deliveryFee`), and that screen stays as it is.

## 2. Conventions

- Base URL, session cookies, CSRF and the error format are those of every admin call ([admin-api.md](../../api/admin-api.md), section 0).
- **Amounts are whole cents with VAT included** (`3900` is 39.00 €). **Weights are whole grams** (`25000` is 25 kg). Show kilograms with up to three decimals; send grams.
- No new permission. Nothing to add to the roles screen.

| Call | Permission |
| --- | --- |
| `GET /v1/admin/settings` | `settings.read` |
| `PUT /v1/admin/settings/shipping` | `settings.manage` |
| `POST /v1/admin/shipping/preview` | `settings.read` |
| product and pack-size calls | as today |
| discount code calls | as today |

Without the permission a call answers `403`; hide what the admin cannot do.

## 3. The rules

### 3.1 Reading them

`GET /v1/admin/settings` has a new key, `shipping`, next to the ones the panel knows:

```json
{
  "deliveryFee": {
    "tiers": [
      { "minOrderValue": 0, "fee": 499 },
      { "minOrderValue": 5000, "fee": 0 }
    ]
  },
  "shipping": {
    "enabled": false,
    "freeThresholdPerBox": 3900,
    "maxBoxWeight": 25000,
    "boxTareWeight": 0,
    "feeTiers": [
      { "upTo": 2000, "fee": 699 },
      { "upTo": null, "fee": 499 }
    ],
    "countries": ["DE"],
    "estimate": { "packagingPercent": 0, "defaultWeight": 500 },
    "overweight": "own_parcel"
  },
  "orderPolicy": { "customerCancellation": "until_dispatched" }
}
```

These are the values of a shop that never saved the rules: the owner's first settings, switched off.

| Field | Type | Meaning |
| --- | --- | --- |
| `enabled` | boolean | Box-based shipping on or off. Off: the flat `deliveryFee` is charged. |
| `freeThresholdPerBox` | integer or null | Cents of goods that make one box free. Every multiple unlocks one more box. `null`: no box is free by value. |
| `maxBoxWeight` | integer | Grams of goods one box may hold. |
| `boxTareWeight` | integer | Out of use: always `0`. Do not show it. |
| `feeTiers` | array | What **one paid box** costs, by the value of the goods. `upTo` is the highest value of the tier, included; the last tier has `upTo: null`. |
| `countries` | array | Countries orders are delivered to. Only `"DE"` can be chosen today. |
| `estimate.packagingPercent` | number | Out of use: always `0`. Do not show it. |
| `estimate.defaultWeight` | integer | Grams of one pack sold by the piece (a pack size in `pcs` states no weight). |
| `overweight` | string | A pack heavier than `maxBoxWeight`: `own_parcel` (sent as a parcel of its own, counts as one box) or `not_orderable` (cannot be ordered online). |

How to read the tiers of the example: goods up to 20.00 € pay 6.99 € per paid box; goods above 20.00 € pay 4.99 € per paid box. "The value of the goods" is what the customer pays for them after a discount code and after redeemed coins, VAT included.

### 3.2 Saving them

`PUT /v1/admin/settings/shipping` — the whole document.

```json
{
  "enabled": true,
  "freeThresholdPerBox": 3900,
  "maxBoxWeight": 25000,
  "feeTiers": [
    { "upTo": 2000, "fee": 699 },
    { "upTo": null, "fee": 499 }
  ],
  "countries": ["DE"],
  "estimate": { "defaultWeight": 500 },
  "overweight": "own_parcel"
}
```

`enabled`, `freeThresholdPerBox`, `maxBoxWeight` and `feeTiers` are required. `countries`, `estimate` and `overweight` keep their current value when left out, but send the whole form: it is simpler. Do not send `boxTareWeight` and `estimate.packagingPercent` any more; a request that still has them is accepted and they are not used.

**Answer (200):** `{ "shipping": { …the saved rules, tiers in rising order… } }`.

**Validation** (`400 VALIDATION_FAILED`; `error.details` lists the fields):

| Field | Rule |
| --- | --- |
| `enabled` | boolean |
| `freeThresholdPerBox` | whole number 1 to 10,000,000, or `null` |
| `maxBoxWeight` | whole number 100 to 1,000,000 |

| `feeTiers` | 1 to 10 tiers; `upTo` a whole number 0 to 10,000,000 or `null`; `fee` a whole number 0 to 10,000,000 |
| `feeTiers` as a whole | exactly one tier with `upTo: null`; no two tiers with the same `upTo` |
| `countries` | at least one, each from the list the shop can deliver to (`DE`), none twice |
| `estimate.defaultWeight` | whole number 1 to 1,000,000; required when `estimate` is sent |
| `overweight` | `own_parcel` or `not_orderable` |

Because every tier ends at its `upTo` and the next begins a cent above, tiers cannot overlap or leave a gap; the rule about `upTo: null` makes sure every value has a fee.

A change counts for carts and new orders from the next request. **Orders that were placed keep the fee, the boxes and the rules they were placed with.**

### 3.3 Editing the threshold and the tiers in the form

- **Threshold:** one money field, "Free delivery for one box per … € of goods", with a switch "No free delivery by order value" that sends `null`.
- **Box:** "Maximum weight per box" in kilograms, with the hint "Counted from the pack sizes of the products: 500 g counts as 500 g. Packaging is not added."
- **Tiers:** a list of rows "Goods up to [amount] → [fee] per paid box", and a last row that cannot be removed, "Goods above → [fee] per paid box" (`upTo: null`). "Add tier" inserts a row above the last. Sort by `upTo` before sending, or let the API do it: the answer is sorted. With one fee for every order the list is the last row alone: `[{ "upTo": null, "fee": 499 }]`.
- Convert euros to cents and kilograms to grams with whole-number arithmetic, as the panel does for prices.

### 3.4 Switching it on and off

The switch is `enabled`. Suggested wording: "Box-based shipping" with the hint "Off: the flat delivery fee below is charged."

There is nothing to prepare in the catalogue before switching it on: every pack size has its weight. Switching off again brings the flat fee back at once; the rules stay saved.

### 3.5 The calculator

`POST /v1/admin/shipping/preview` works out the delivery of an order made up, under the saved rules or under the ones in the form. Nothing is saved. Use it for a small "Try it" area on the settings page, and for a table of examples that follows the form as the admin types. It is unchanged; the weight typed for a pack is simply its pack size (5 kg → `5000`).

The owner's example: 4 × 500 g, 3 × 5 kg and 3 × 1 kg with a box of 25 kg.

```json
{
  "orderValue": 4500,
  "packs": [
    { "weight": 500, "quantity": 4 },
    { "weight": 5000, "quantity": 3 },
    { "weight": 1000, "quantity": 3 }
  ]
}
```

answers `weight.goods: 20000`, `requiredBoxes: 1`, and one box with `weight: 20000` and `remaining: 5000`: 20 kg in one box, 5 kg of room.

A second example, with rules from the form:

```json
{
  "orderValue": 5900,
  "packs": [{ "weight": 1000, "quantity": 40 }],
  "rules": {
    "enabled": true,
    "freeThresholdPerBox": 3900,
    "maxBoxWeight": 25000,
    "feeTiers": [
      { "upTo": 2000, "fee": 699 },
      { "upTo": null, "fee": 499 }
    ]
  }
}
```

| Field | Rule |
| --- | --- |
| `orderValue` | cents of goods, 0 to 10,000,000 |
| `packs` | 1 to 100 entries: `weight` (grams of one pack, 1 to 1,000,000), `quantity` (1 to 10,000), optional `separate` (boolean) |
| `freeByCode` | optional boolean: as if a free-delivery code was applied |
| `rules` | optional: the same document as `PUT /v1/admin/settings/shipping`. Left out: the saved rules. |

**Answer (200):**

```json
{
  "rules": {
    "enabled": true,
    "freeThresholdPerBox": 3900,
    "maxBoxWeight": 25000,
    "boxTareWeight": 0,
    "feeTiers": [
      { "upTo": 2000, "fee": 699 },
      { "upTo": null, "fee": 499 }
    ],
    "countries": ["DE"],
    "estimate": { "packagingPercent": 0, "defaultWeight": 500 },
    "overweight": "own_parcel"
  },
  "shipping": {
    "orderValue": 5900,
    "weight": {
      "goods": 40000,
      "packaging": 0,
      "total": 40000,
      "estimated": false
    },
    "box": { "maxWeight": 25000, "tareWeight": 0, "capacity": 25000 },
    "boxes": [
      {
        "number": 1,
        "weight": 25000,
        "remaining": 0,
        "utilization": 100,
        "separate": false,
        "overweight": false,
        "free": true,
        "fee": 0
      },
      {
        "number": 2,
        "weight": 15000,
        "remaining": 10000,
        "utilization": 60,
        "separate": false,
        "overweight": false,
        "free": false,
        "fee": 499
      }
    ],
    "requiredBoxes": 2,
    "unlockedFreeBoxes": 1,
    "freeBoxes": 1,
    "paidBoxes": 1,
    "freeThresholdPerBox": 3900,
    "missingForNextFreeBox": 1900,
    "missingForFreeDelivery": 1900,
    "feePerPaidBox": 499,
    "regularFee": 499,
    "fee": 499,
    "freeByCode": false,
    "currentBox": {
      "number": 2,
      "weight": 15000,
      "remaining": 10000,
      "utilization": 60
    }
  }
}
```

`shipping` is exactly what a cart gets (the fields are explained in [shipping/retail-website.md](retail-website.md), section 4). `weight.packaging` and `box.tareWeight` are always `0` now, `weight.total` equals `weight.goods` and `box.capacity` equals `box.maxWeight`: show the goods and the room of a box, not a packaging row. Rules that contradict themselves answer `400 VALIDATION_FAILED`, as on saving. Call it with a short delay after the last keystroke, not on every one.

## 4. The weight of a pack size

There is nothing to enter. One pack weighs what its pack size says:

| Pack size | Weight of one pack |
| --- | --- |
| 500 g | 500 g |
| 5 kg | 5000 g |
| 250 ml | 250 g (a millilitre counts as a gram) |
| 1 l | 1000 g |
| 10 pieces | `estimate.defaultWeight` of the rules (500 g by default), whatever the count |

A line of an order weighs that times its quantity. No packaging is added, and the box itself is not weighed.

### 4.1 On the product page

One field of the pack size belongs to shipping:

| Field | Type | Meaning |
| --- | --- | --- |
| `shipsSeparately` | boolean | True: every pack travels as a parcel of its own and shares no box with other goods. |

```json
{
  "id": "6740…",
  "sku": "RF-00042",
  "packSize": { "value": 5, "unit": "kg", "label": "5 kg" },
  "shipsSeparately": false
}
```

It is set with the calls the panel already uses:

- `POST /v1/admin/products` — in each entry of `variants`
- `POST /v1/admin/products/{id}/variants`
- `PATCH /v1/admin/products/{id}/variants/{variantId}`

```json
{ "shipsSeparately": true }
```

Keep the checkbox "Ships as a parcel of its own" in the pack-size form. A copy of a product (`…/duplicate`) takes the mark over.

**`shippingWeight` is gone.** Product answers no longer have it; remove the field "Shipping weight (kg)" from the pack-size form, from the form schema and from the types. A request that still sends it is accepted and the value is not stored, so nothing breaks while the panel is being updated.

### 4.2 A pack heavier than a box

A pack whose pack size is above `maxBoxWeight` (a sack of 30 kg with a box of 25 kg) is never divided. Under `overweight: "own_parcel"` it travels as a parcel of its own and counts as one box; under `"not_orderable"` it cannot be ordered online. The panel has nothing to do for it; the choice is the field `overweight` of the rules.

### 4.3 In the catalogue spreadsheet

The catalogue import and export ([admin-api.md](../../api/admin-api.md), section 8.2; [catalogue-import-export.md](../catalogue-import-export.md)) have one column of the pack size for shipping:

| Column | Cell |
| --- | --- |
| `ships_separately` | `yes` or `no`. Empty: leave as it is. |

The column `shipping_weight_kg` no longer exists. The export does not write it. A file from before that still has it imports as before in every other column; the column is ignored and named in `unknownColumns` of the preview. Remove it from the panel's table of columns and its help text.

## 5. Free-delivery discount codes

Discount codes ([admin-api.md](../../api/admin-api.md), section 26) have a third `type`:

| `type` | `value` | Effect |
| --- | --- | --- |
| `percent` | whole percent, 1–100 | taken off the goods |
| `fixed` | cents, at least 1 | taken off the goods |
| `free_delivery` | `0` | nothing off the goods; the delivery of the order is free |

```json
{
  "code": "FREESHIP",
  "type": "free_delivery",
  "value": 0,
  "minOrderValue": 2500,
  "maxUses": 500
}
```

- Send `value: 0` for this type. Whatever is sent, `0` is stored.
- `appliesToSaleItems` has no meaning for it; hide the checkbox.
- Everything else works as for the other types: period, limit of uses, once per customer, minimum order value, the list of uses.
- Under the box rules such a code makes **every** box of the order free, however many it needs. Give it a minimum order value or a limit of uses if that matters.
- The `amount` of its uses is always 0: it takes nothing off the goods. What it saved a customer is in the order (`shipping.regularFee`, section 6).
- `percent` or `fixed` with `value: 0` answers `400 DISCOUNT_VALUE_INVALID` (it was `400 VALIDATION_FAILED` before). Changing a code to `free_delivery` sets its value to 0; changing it back needs a value in the same request.

In the form: a third option "Free delivery" in the type select that hides the value field. In lists: show "Free delivery" where the other types show "10 %" or "5.00 €".

## 6. The boxes of an order

`GET /v1/admin/orders/{id}` has a new key, `shipping`. It is `null` for an order that paid the flat delivery fee (every order from before, and every order placed while the rules were off).

```json
{
  "shipping": {
    "orderValue": 6400,
    "weight": {
      "goods": 41000,
      "packaging": 0,
      "total": 41000,
      "estimated": false
    },
    "requiredBoxes": 2,
    "freeBoxes": 1,
    "paidBoxes": 1,
    "feePerPaidBox": 499,
    "regularFee": 499,
    "fee": 499,
    "freeByCode": false,
    "boxes": [
      {
        "number": 1,
        "weight": 25000,
        "separate": false,
        "overweight": false,
        "free": true,
        "fee": 0
      },
      {
        "number": 2,
        "weight": 16000,
        "separate": false,
        "overweight": false,
        "free": false,
        "fee": 499
      }
    ],
    "unlockedFreeBoxes": 1,
    "rules": {
      "freeThresholdPerBox": 3900,
      "maxBoxWeight": 25000,
      "boxTareWeight": 0,
      "feeTiers": [
        { "upTo": 2000, "fee": 699 },
        { "upTo": null, "fee": 499 }
      ],
      "estimate": { "packagingPercent": 0, "defaultWeight": 500 },
      "overweight": "own_parcel"
    }
  }
}
```

Every line of the order has `unitWeight` (grams of one pack when the order was placed, or `null`) and `weightEstimated`.

This is the record of how the delivery fee came about, as it was when the order was placed. It does not change when the rules change, and the panel never recalculates it. Suggested: a card "Delivery" on the order page with "2 boxes · 41 kg · 1 free, 1 paid at 4.99 €", the list of boxes with their weights for the packer, and "Free delivery by code" when `freeByCode` is true (with `regularFee` as what it saved).

**"Estimated" on an order.** `weightEstimated` of a line and `weight.estimated` of the order are true when a pack sold by the piece is in it: its pack size states no weight, so the weight of the rules was counted. Reword the note to "Includes packs sold by the piece, counted with … g each" (or drop it). **Orders placed before 2026-12-08** are shown as they were stored: they can have `weight.packaging` above 0, a `rules.boxTareWeight` and a `rules.estimate.packagingPercent`, and "estimated" meant "no shipping weight on record" then. Show the packaging row of the delivery card only when `weight.packaging` is above 0.

The boxes are the calculated ones. If the order leaves in another number of parcels, nothing has to be entered: the fee the customer paid stays.

## 7. Costs and profit

The profit screen of an order ([admin-api.md](../../api/admin-api.md), section 32) has two delivery rows:

- **Delivery fees:** what the customer was charged for the delivery, as in the bill and VAT included (`summary.deliveryFees`): 4.99 € for one paid box, 0.00 € for a free delivery. Since 2026-12-12 this row replaces "Delivery revenue", which showed the fee without its VAT; the field `deliveryRevenue` is gone ([admin-panel-delivery-fees.md](../../integration/prompts/admin-panel-delivery-fees.md)).
- **Delivery cost:** what the delivery cost the shop.

One thing is different for orders placed under the box rules: **`deliveryCost` and `packagingCost` of the cost settings count per box.** An order of two boxes with a delivery cost of 6.50 € is recorded with 13.00 €, also when the customer paid nothing for the delivery. Change the hints of those two fields on the costs screen to "per order, or per box while box-based shipping is on". `otherCost` stays per order.

## 8. Errors

| Status and code | Where | What to show |
| --- | --- | --- |
| `400 VALIDATION_FAILED` | rules, calculator | the messages of `error.details`, at the fields |
| `400 DISCOUNT_VALUE_INVALID` | discount codes | the message of the API |
| `403` | any | hide the control; the admin lacks the permission |

Add texts for these in `radhe-admin/src/lib/api/error-text.ts` where they are missing: a code the panel does not know shows as "Something went wrong on the server" today, which looks like a crash and is not one.

## 9. Suggested page structure

**Settings → Shipping rules** (a new tab or card of the settings page, above "Delivery fee")

1. **Switch** "Box-based shipping".
2. **Free delivery:** the threshold per box.
3. **Box:** maximum weight.
4. **Fee per paid box:** the tiers.
5. **Advanced** (collapsed): the weight of a pack sold by the piece, what happens to packs heavier than a box, delivery countries (Germany, read-only for now).
6. **Try it:** order value and weight → boxes, free and paid, delivery fee (the calculator), and the owner's table of examples under the rules in the form.
7. **Save.**

Keep the existing "Delivery fee" card, with a note while the switch is on: "Not charged while box-based shipping is on."

There is no page "Shipping weights" and no notice about the weights of the catalogue.

**Product page:** the checkbox "Ships as a parcel of its own" on every pack size.

**Discount codes:** the third type.

**Order page:** the delivery card.

## 10. Testing the integration

Against a development API with a few products:

1. **Off:** `GET /v1/admin/settings` shows `shipping.enabled: false`. A cart is charged the flat fee.
2. **Validation:** save tiers without an "above" row, two tiers with the same amount, a box of 0 kg. Each must show a message at its field and save nothing.
3. **On:** save the example of section 3.2. Reload: the form shows what was saved; the answer has `boxTareWeight: 0` and `estimate.packagingPercent: 0`.
4. **Calculator:** 59.00 € and 40 packs of 1 kg → 2 boxes, 1 free, 4.99 €. 78.00 € and 45 packs → 2 boxes, both free, 0.00 €. 20.00 € and 10 packs → 6.99 €; 20.01 € → 4.99 €. The owner's example: 4 × 500 g, 3 × 5 kg, 3 × 1 kg → 20 kg, 1 box, 5 kg of room.
5. **No weights page:** the navigation has no entry "Shipping weights", the old address of the page is gone, and no request goes to `/shipping/weights` (check the network tab on the shipping rules).
6. **Product page:** the pack-size form has no field "Shipping weight"; the checkbox "Ships as a parcel of its own" saves and comes back.
7. **Spreadsheet:** the export has no column `shipping_weight_kg`; a file from before that has it imports, and the preview names the column as unknown.
8. **Discount code:** create a free-delivery code; the list shows "Free delivery".
9. **Order:** place an order in the shop with two boxes; the order page shows the delivery card without a packaging row. Change the rules; the card of that order does not change. An order from before 2026-12-08 still shows its packaging weight.
10. **Permissions:** an admin without `settings.manage` sees the rules and cannot save.
