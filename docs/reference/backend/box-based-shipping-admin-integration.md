# Box-based shipping: integration guide for the admin panel

For the agent and the developers of `radhe-admin`. The API can price the delivery of an order by the boxes it needs, with one free box every time the goods reach a threshold. The admin sets the rules, enters what every pack size weighs, and sees the boxes of every order. This guide has every call the panel needs, with real answers.

The rule itself, the formulas and the limits are in `BOX_BASED_SHIPPING.md`. Section 34 of `ADMIN_API_DOCUMENTATION.md` is the short reference.

## 1. What the feature does

> Every time the goods of an order reach the free-delivery threshold again, the delivery of one more box is free. A box holds a limited weight. Every box beyond the free ones costs a fee.

With 39 € per free box, 25 kg per box and 4.99 € per paid box:

- 59 € of goods weighing 40 kg need 2 boxes. One is free, the other costs 4.99 €.
- 19 € more of goods that still fit the two boxes: 78 €, both boxes free, delivery 0.00 €.

Three things are the admin's:

1. **The rules** (Settings → Shipping rules): on or off, the threshold, what a box may weigh, the fee tiers.
2. **The shipping weight of every pack size** (SKU): on the product page, in a list with bulk editing, or in the catalogue spreadsheet.
3. **Free-delivery discount codes**: a new type of the existing discount codes.

**The feature is off until an admin switches it on.** While it is off the shop charges the flat delivery fee the panel already manages (`deliveryFee`), and that screen stays as it is.

## 2. Conventions

- Base URL, session cookies, CSRF and the error format are those of every admin call (`ADMIN_API_DOCUMENTATION.md`, section 0).
- **Amounts are whole cents with VAT included** (`3900` is 39.00 €). **Weights are whole grams** (`25000` is 25 kg). Show kilograms with up to three decimals; send grams.
- No new permission. Nothing to add to the roles screen.

| Call                              | Permission        |
| --------------------------------- | ----------------- |
| `GET /v1/admin/settings`          | `settings.read`   |
| `PUT /v1/admin/settings/shipping` | `settings.manage` |
| `POST /v1/admin/shipping/preview` | `settings.read`   |
| `GET /v1/admin/shipping/weights`  | `catalog.read`    |
| `PUT /v1/admin/shipping/weights`  | `catalog.manage`  |
| product and pack-size calls       | as today          |
| discount code calls               | as today          |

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
    "estimate": { "packagingPercent": 5, "defaultWeight": 500 },
    "overweight": "own_parcel"
  },
  "orderPolicy": { "customerCancellation": "until_dispatched" }
}
```

These are the values of a shop that never saved the rules: the owner's first settings, switched off.

| Field                       | Type            | Meaning                                                                                                                                          |
| --------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `enabled`                   | boolean         | Box-based shipping on or off. Off: the flat `deliveryFee` is charged.                                                                            |
| `freeThresholdPerBox`       | integer or null | Cents of goods that make one box free. Every multiple unlocks one more box. `null`: no box is free by value.                                     |
| `maxBoxWeight`              | integer         | Grams one box may weigh, its packaging included.                                                                                                 |
| `boxTareWeight`             | integer         | Grams of the empty box with its filling. A box then holds `maxBoxWeight − boxTareWeight` of goods.                                               |
| `feeTiers`                  | array           | What **one paid box** costs, by the value of the goods. `upTo` is the highest value of the tier, included; the last tier has `upTo: null`.       |
| `countries`                 | array           | Countries orders are delivered to. Only `"DE"` can be chosen today.                                                                              |
| `estimate.packagingPercent` | number          | For pack sizes without a shipping weight: percent added to the stated pack size. Up to two decimals.                                             |
| `estimate.defaultWeight`    | integer         | For pack sizes sold by the piece without a shipping weight: grams of one pack.                                                                   |
| `overweight`                | string          | A pack heavier than `maxBoxWeight`: `own_parcel` (sent as a parcel of its own, counts as one box) or `not_orderable` (cannot be ordered online). |

How to read the tiers of the example: goods up to 20.00 € pay 6.99 € per paid box; goods above 20.00 € pay 4.99 € per paid box. "The value of the goods" is what the customer pays for them after a discount code and after redeemed coins, VAT included.

### 3.2 Saving them

`PUT /v1/admin/settings/shipping` — the whole document.

```json
{
  "enabled": true,
  "freeThresholdPerBox": 3900,
  "maxBoxWeight": 25000,
  "boxTareWeight": 0,
  "feeTiers": [
    { "upTo": 2000, "fee": 699 },
    { "upTo": null, "fee": 499 }
  ],
  "countries": ["DE"],
  "estimate": { "packagingPercent": 5, "defaultWeight": 500 },
  "overweight": "own_parcel"
}
```

`enabled`, `freeThresholdPerBox`, `maxBoxWeight` and `feeTiers` are required. `boxTareWeight`, `countries`, `estimate` and `overweight` keep their current value when left out, but send the whole form: it is simpler.

**Answer (200):** `{ "shipping": { …the saved rules, tiers in rising order… } }`.

**Validation** (`400 VALIDATION_FAILED`; `error.details` lists the fields):

| Field                       | Rule                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `enabled`                   | boolean                                                                                              |
| `freeThresholdPerBox`       | whole number 1 to 10,000,000, or `null`                                                              |
| `maxBoxWeight`              | whole number 100 to 1,000,000                                                                        |
| `boxTareWeight`             | whole number 0 to 1,000,000, and less than `maxBoxWeight`                                            |
| `feeTiers`                  | 1 to 10 tiers; `upTo` a whole number 0 to 10,000,000 or `null`; `fee` a whole number 0 to 10,000,000 |
| `feeTiers` as a whole       | exactly one tier with `upTo: null`; no two tiers with the same `upTo`                                |
| `countries`                 | at least one, each from the list the shop can deliver to (`DE`), none twice                          |
| `estimate.packagingPercent` | 0 to 100, at most two decimals                                                                       |
| `estimate.defaultWeight`    | whole number 1 to 1,000,000                                                                          |
| `overweight`                | `own_parcel` or `not_orderable`                                                                      |

Because every tier ends at its `upTo` and the next begins a cent above, tiers cannot overlap or leave a gap; the rule about `upTo: null` makes sure every value has a fee.

A change counts for carts and new orders from the next request. **Orders that were placed keep the fee, the boxes and the rules they were placed with.**

### 3.3 Editing the threshold and the tiers in the form

- **Threshold:** one money field, "Free delivery for one box per … € of goods", with a switch "No free delivery by order value" that sends `null`.
- **Box:** "Maximum weight per box" and "Weight of the empty box" in kilograms; show "A box holds … kg of goods" (`maxBoxWeight − boxTareWeight`) beneath.
- **Tiers:** a list of rows "Goods up to [amount] → [fee] per paid box", and a last row that cannot be removed, "Goods above → [fee] per paid box" (`upTo: null`). "Add tier" inserts a row above the last. Sort by `upTo` before sending, or let the API do it: the answer is sorted. With one fee for every order the list is the last row alone: `[{ "upTo": null, "fee": 499 }]`.
- Convert euros to cents and kilograms to grams with whole-number arithmetic, as the panel does for prices.

### 3.4 Switching it on and off

The switch is `enabled`. Suggested wording: "Box-based shipping" with the hint "Off: the flat delivery fee below is charged."

Before switching it on, the panel should show two things, both from `GET /v1/admin/shipping/weights?limit=1` (section 5.1):

- `summary.estimated`: "… pack sizes have no shipping weight; their weight is estimated from the pack size."
- `summary.overweight`: "… pack sizes are heavier than a box."

Neither blocks the switch. Switching off again brings the flat fee back at once; the rules stay saved.

### 3.5 The calculator

`POST /v1/admin/shipping/preview` works out the delivery of an order made up, under the saved rules or under the ones in the form. Nothing is saved. Use it for a small "Try it" area on the settings page, and for a table of examples that follows the form as the admin types.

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

| Field        | Rule                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `orderValue` | cents of goods, 0 to 10,000,000                                                                                         |
| `packs`      | 1 to 100 entries: `weight` (grams of one pack, 1 to 1,000,000), `quantity` (1 to 10,000), optional `separate` (boolean) |
| `freeByCode` | optional boolean: as if a free-delivery code was applied                                                                |
| `rules`      | optional: the same document as `PUT /v1/admin/settings/shipping`. Left out: the saved rules.                            |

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
    "estimate": { "packagingPercent": 5, "defaultWeight": 500 },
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

`shipping` is exactly what a cart gets (the fields are explained in `BOX_BASED_SHIPPING_WEB_INTEGRATION.md`, section 4). Rules that contradict themselves answer `400 VALIDATION_FAILED`, as on saving. Call it with a short delay after the last keystroke, not on every one.

## 4. The shipping weight of a pack size

Every pack size has two new fields:

| Field             | Type            | Meaning                                                                                                               |
| ----------------- | --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `shippingWeight`  | integer or null | Grams of one pack as it is shipped, its own packaging included: `5100` for a 5 kg bag of rice. `null`: not on record. |
| `shipsSeparately` | boolean         | True: every pack travels as a parcel of its own and shares no box with other goods.                                   |

**The weight is not the pack size.** A 5 kg bag weighs more than 5 kg with its bag; a litre of oil in glass weighs more than a kilogram. Enter what the scales say.

A pack size without a shipping weight is still sold. Its weight is **estimated**: the stated pack size plus `estimate.packagingPercent`, or `estimate.defaultWeight` for a pack sold by the piece. The estimate is on the heavy side, so that a missing weight does not make the delivery too cheap.

### 4.1 On the product page

The pack size of a product (`variants[]` and `defaultVariant` of every admin product answer) now carries both fields:

```json
{
  "id": "6740…",
  "sku": "RF-00042",
  "packSize": { "value": 5, "unit": "kg", "label": "5 kg" },
  "shippingWeight": 5100,
  "shipsSeparately": false
}
```

They are set with the calls the panel already uses:

- `POST /v1/admin/products` — in each entry of `variants`
- `POST /v1/admin/products/{id}/variants`
- `PATCH /v1/admin/products/{id}/variants/{variantId}`

```json
{ "shippingWeight": 5100, "shipsSeparately": false }
```

`shippingWeight`: a whole number from 1 to 1,000,000 (grams); `null` on a change removes it. Zero, a negative number, a number with decimals or a text answer `400 VALIDATION_FAILED`. `shipsSeparately`: `true` or `false`.

Add to the pack-size form: a field "Shipping weight (kg)" with the hint "With its packaging. Empty: estimated from the pack size", and a checkbox "Ships as a parcel of its own". A copy of a product (`…/duplicate`) takes both over.

### 4.2 The list of weights

`GET /v1/admin/shipping/weights` — one row per pack size, for a page "Shipping weights" where the admin works through the catalogue.

| Parameter | Values                                                                             |
| --------- | ---------------------------------------------------------------------------------- |
| `state`   | `all` (default), `missing` (estimated), `recorded`, `overweight`, `separate`       |
| `status`  | of the product: `draft`, `active`, `archived`                                      |
| `q`       | search words or the beginning of an article number, 2 to 80 characters             |
| `brand`   | a brand; repeat the parameter for several                                          |
| `sort`    | `name` (default: product name, then pack size), `sku`, `weight_desc`, `weight_asc` |
| `page`    | from 1                                                                             |
| `limit`   | 1 to 100, default 24                                                               |

**Answer (200):**

```json
{
  "items": [
    {
      "productId": "6740a1…",
      "variantId": "6740a2…",
      "sku": "RF-00042",
      "name": { "en": "Basmati Rice", "de": "Basmati-Reis" },
      "brand": "TRS",
      "status": "active",
      "isEnabled": true,
      "packSize": { "value": 5, "unit": "kg" },
      "shippingWeight": 5100,
      "estimatedWeight": 5250,
      "weight": 5100,
      "source": "recorded",
      "shipsSeparately": false,
      "overweight": false
    },
    {
      "productId": "6740b1…",
      "variantId": "6740b2…",
      "sku": "RF-00077",
      "name": { "en": "Moong Dal" },
      "brand": null,
      "status": "active",
      "isEnabled": true,
      "packSize": { "value": 1, "unit": "kg" },
      "shippingWeight": null,
      "estimatedWeight": 1050,
      "weight": 1050,
      "source": "estimated",
      "shipsSeparately": false,
      "overweight": false
    }
  ],
  "page": 1,
  "limit": 24,
  "total": 5,
  "totalPages": 1,
  "summary": {
    "total": 5,
    "recorded": 3,
    "estimated": 2,
    "overweight": 0,
    "separate": 0
  },
  "box": { "maxWeight": 25000, "tareWeight": 0, "capacity": 25000 },
  "estimate": { "packagingPercent": 5, "defaultWeight": 500 }
}
```

| Field             | Meaning                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| `shippingWeight`  | the weight on record, or `null`                                                                          |
| `estimatedWeight` | what the pack size suggests under the current rules; show it as the placeholder of an empty weight field |
| `weight`          | the weight the delivery is calculated with: the recorded one, else the estimate                          |
| `source`          | `recorded` or `estimated`                                                                                |
| `overweight`      | one pack is heavier than a box may be                                                                    |
| `summary`         | counts of all pack sizes under `status`, `q` and `brand`; the `state` filter does not change them        |
| `box`, `estimate` | the rules the figures were worked out with                                                               |

Use `summary` for the tabs or chips of the page: "All (5) · Without weight (2) · With weight (3) · Heavier than a box (0) · Own parcel (0)".

### 4.3 Setting many weights at once

`PUT /v1/admin/shipping/weights`

```json
{
  "items": [
    { "variantId": "6740b2…", "shippingWeight": 1060 },
    {
      "variantId": "6740c2…",
      "shippingWeight": 20400,
      "shipsSeparately": true
    },
    { "variantId": "6740d2…", "shippingWeight": null }
  ]
}
```

- 1 to 500 entries, every pack size once.
- An entry needs `shippingWeight`, `shipsSeparately`, or both. `shippingWeight: null` removes the weight.
- **All entries are written, or none.**

**Answer (200):** `{ "updated": 3 }`.

| Refusal                         | When                                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `400 VALIDATION_FAILED`         | a weight that is 0, negative, not whole or above 1,000,000; an entry without either field; an id twice; more than 500 entries |
| `404 PRODUCT_VARIANT_NOT_FOUND` | a pack size does not exist; `error.details.variantIds` names them; nothing was written                                        |

Suggested screen: the table of section 4.2 with the weight editable in the row, changed rows marked, and one "Save" that sends the changed rows. The date "last changed" of a product does not move when only a weight is set here.

### 4.4 In the catalogue spreadsheet

The catalogue import and export (`ADMIN_API_DOCUMENTATION.md`, section 8.2; `CSV_IMPORT_EXPORT.md`) have two new columns of the pack size:

| Column               | Cell                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `shipping_weight_kg` | kilograms with up to three decimals, with a point or a comma: `5.1`, `1,06`. Empty: leave as it is. `0`: remove. |
| `ships_separately`   | `yes` or `no`. Empty: leave as it is.                                                                            |

The export writes them; an exported file imports again as `unchanged`. A row with only `sku` and `shipping_weight_kg` is enough to set a weight (with `existing: "update"`). A weight that cannot be one is an error of that row in the preview. The panel's table of columns and its help text need the two columns; nothing else changes in the import screen.

## 5. Free-delivery discount codes

Discount codes (`ADMIN_API_DOCUMENTATION.md`, section 26) have a third `type`:

| `type`          | `value`              | Effect                                                   |
| --------------- | -------------------- | -------------------------------------------------------- |
| `percent`       | whole percent, 1–100 | taken off the goods                                      |
| `fixed`         | cents, at least 1    | taken off the goods                                      |
| `free_delivery` | `0`                  | nothing off the goods; the delivery of the order is free |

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
      "goods": 41050,
      "packaging": 0,
      "total": 41050,
      "estimated": true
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
        "weight": 21050,
        "separate": false,
        "overweight": false,
        "free": true,
        "fee": 0
      },
      {
        "number": 2,
        "weight": 20000,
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
      "estimate": { "packagingPercent": 5, "defaultWeight": 500 },
      "overweight": "own_parcel"
    }
  }
}
```

Every line of the order has `unitWeight` (grams of one pack when the order was placed, or `null`) and `weightEstimated`.

This is the record of how the delivery fee came about, as it was when the order was placed. It does not change when the rules change, and the panel never recalculates it. Suggested: a card "Delivery" on the order page with "2 boxes · 41.05 kg · 1 free, 1 paid at 4.99 €", the list of boxes with their weights for the packer, a note "Weight partly estimated" when `weight.estimated` is true, and "Free delivery by code" when `freeByCode` is true (with `regularFee` as what it saved).

The boxes are the calculated ones. If the order leaves in another number of parcels, nothing has to be entered: the fee the customer paid stays.

## 7. Costs and profit

The profit screen of an order (`ADMIN_API_DOCUMENTATION.md`, section 32) needs no change, and its two delivery rows stay what they are:

- **Delivery revenue:** what the customer paid for the delivery, without VAT. 0.00 € for a free delivery.
- **Delivery cost:** what the delivery cost the shop.

One thing is different for orders placed under the box rules: **`deliveryCost` and `packagingCost` of the cost settings count per box.** An order of two boxes with a delivery cost of 6.50 € is recorded with 13.00 €, also when the customer paid nothing for the delivery. Change the hints of those two fields on the costs screen to "per order, or per box while box-based shipping is on". `otherCost` stays per order.

## 8. Errors

| Status and code                 | Where                      | What to show                                                              |
| ------------------------------- | -------------------------- | ------------------------------------------------------------------------- |
| `400 VALIDATION_FAILED`         | rules, weights, calculator | the messages of `error.details`, at the fields                            |
| `404 PRODUCT_VARIANT_NOT_FOUND` | bulk weights               | "Some pack sizes no longer exist. Nothing was saved." and reload the list |
| `400 DISCOUNT_VALUE_INVALID`    | discount codes             | the message of the API                                                    |
| `403`                           | any                        | hide the control; the admin lacks the permission                          |

Add texts for these in `src/lib/api/error-text.ts` where they are missing: a code the panel does not know shows as "Something went wrong on the server" today, which looks like a crash and is not one.

## 9. Suggested page structure

**Settings → Shipping rules** (a new tab or card of the settings page, above "Delivery fee")

1. **Switch** "Box-based shipping", with the two warnings of section 3.4.
2. **Free delivery:** the threshold per box.
3. **Box:** maximum weight, weight of the empty box, "holds … kg".
4. **Fee per paid box:** the tiers.
5. **Advanced** (collapsed): packaging percent and default weight of the estimate, what happens to packs heavier than a box, delivery countries (Germany, read-only for now).
6. **Try it:** order value and weight → boxes, free and paid, delivery fee (the calculator), and the owner's table of examples under the rules in the form.
7. **Save.** Link: "Shipping weights (… without a weight)".

Keep the existing "Delivery fee" card, with a note while the switch is on: "Not charged while box-based shipping is on."

**Catalogue → Shipping weights** (a new page): section 4.2 and 4.3.

**Product page:** the two fields on every pack size.

**Discount codes:** the third type.

**Order page:** the delivery card.

## 10. Testing the integration

Against a development API with a few products:

1. **Off:** `GET /v1/admin/settings` shows `shipping.enabled: false`. A cart is charged the flat fee.
2. **Validation:** save tiers without an "above" row, two tiers with the same amount, a box of 0 kg, an empty box as heavy as a full one. Each must show a message at its field and save nothing.
3. **On:** save the example of section 3.2. Reload: the form shows what was saved.
4. **Calculator:** 59.00 € and 40 packs of 1 kg → 2 boxes, 1 free, 4.99 €. 78.00 € and 45 packs → 2 boxes, both free, 0.00 €. 20.00 € and 10 packs → 6.99 €; 20.01 € → 4.99 €.
5. **Weights:** the list shows the counts; set a weight in a row and save; the row moves from "Without weight" to "With weight". Send an id that does not exist (delete a pack size in another tab): the message of the 404 appears and nothing changed.
6. **Product page:** set a weight of 0 → refused; 5.1 kg → saved as 5100; empty → removed.
7. **Spreadsheet:** export, change `shipping_weight_kg` of one row, import with "update existing": the preview shows one row with the change `shippingWeight`.
8. **Discount code:** create a free-delivery code; the list shows "Free delivery".
9. **Order:** place an order in the shop with two boxes; the order page shows the delivery card. Change the rules; the card of that order does not change.
10. **Permissions:** an admin without `settings.manage` sees the rules and cannot save; one without `catalog.manage` sees the weights and cannot edit.
