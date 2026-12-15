# Automatic discounts (retail shop)

Rules that reduce the prices of brands and categories for a period, without a code: the admin creates a rule in the panel, and every pack size in its scope is shown and sold at the reduced price everywhere, with the regular price crossed out. When the rule ends, is switched off or is deleted, the prices are what they were. The wholesale site and its quotations are not involved.

A feature of its own next to the [discount codes](discount-codes.md): a code is typed at the checkout and takes money off a bill; a rule changes the price a product is shown and sold at.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-12-14 |
| **Code** | `src/modules/automatic-discounts`; the arithmetic in `automatic-discount-rules.ts`; the scope of a rule in `src/modules/catalog/products/product-scope.ts` (shared with the discount codes) |
| **Collections** | `automaticDiscounts`; fields on `products.variants` and `productPriceChanges` |
| **Permissions** | `discounts.read`, `discounts.manage` (the same as the discount codes) |
| **Admin panel** | Not built: [prompt](../integration/prompts/admin-panel-automatic-discounts.md) |
| **Retail website** | Works as it is: a reduced price arrives in the fields the shop already shows. One optional addition (section 7): [prompt](../integration/prompts/retail-website-discounts.md) |
| **Tests** | `test/automatic-discounts.e2e-spec.ts`, `src/modules/automatic-discounts/automatic-discount-rules.spec.ts`, `src/modules/catalog/products/product-scope.spec.ts` |

## 1. What a rule is

| Part | Field | Meaning |
| --- | --- | --- |
| Name | `name` | For the admin's list, 1 to 120 characters. Customers never see it. |
| Size | `percent` | Whole percent off the **regular price**, 1 to 95. |
| Categories | `categoryIds` | Any of these categories. A category stands for itself and everything below it. |
| Brands | `brands` | Any of these brands, written as the products name them (`GET /v1/admin/automatic-discounts/brands` lists them). |
| Both | | With categories **and** brands, a product must be in one of the categories **and** of one of the brands: "Rice + Daawat" is Daawat rice only. |
| Excluded products | `excludedProductIds` | Products left out with every pack size. |
| Excluded pack sizes | `excludedVariantIds` | Single pack sizes left out, by the id of the variant. The other sizes of the product stay in. |
| Period | `startsAt`, `endsAt` | `startsAt` defaults to now. Without `endsAt` the rule runs until it is switched off or deleted. |
| Switch | `isActive` | Off: the rule reduces nothing. |

A rule names at least one category or one brand: there is no rule for the whole shop, so that a form saved half-filled cannot reduce every price. Ids are those of the catalogue; nothing is matched by a typed product name or weight.

**State** (derived, in this order): `inactive` → `scheduled` → `expired` → `active`.

## 2. The rules of the shop

1. **An exclusion always wins.** A product or pack size a rule excludes never gets that rule, whatever its brand or category. An exclusion belongs to its rule: another rule that reaches the pack size still applies.
2. **The highest discount counts, and discounts are never added up.** Of several rules that reach a pack size, the one with the highest percentage gives the price. Of two with the same percentage, the older one. A product that is a Balaji product (10 %) and a snack (20 %) costs 20 % less, not 28 % or 30 %.
3. **A sale price typed on the pack size stays what it is.** The customer pays the lower of the two: the sale price, or the price of the rule. Never one on top of the other. A sale price that is as low as the price of the rule stays the price.
4. **The percentage is taken off the regular price**, rounded down to the cent, so the shop never gives less than the percentage it shows. 10 % off 2.00 € is 1.80 €; off 1.99 € it is 1.79 €.
5. **A rule never changes a regular price or a sale price.** Both stay as the admin set them (`regularPrice`, `salePrice`). The rule only decides what the customer pays (`effectivePrice`) and the percentage shown (`discountPercent`).
6. **Discount codes see an automatic discount as a reduction.** A code with `appliesToSaleItems: false` leaves a pack size with an automatic discount out, exactly as it leaves out one with a sale price. A code that takes reduced products in takes its percentage off the reduced price, as before.
7. **An order keeps what was paid.** The price of every line is copied into the order when it is made (`unitPrice`, with `regularUnitPrice` for the crossed-out price on the invoice). A rule that changes or goes afterwards changes no order, invoice, refund or report.

## 3. How the prices follow the rules

The price a customer pays is stored on the pack size (`products.variants.effectivePrice`), and everything reads it there: the lists with their sorting, price filter and "on sale" filter, the search and its dropdown, the product page, the cart, the checkout, the payment page of Stripe, the order, the invoice, the emails, the admin panel, the cost and profit of an order and the reports. None of those places asks the rules. One service, `AutomaticPricesService`, writes the result of the rules to the pack sizes, and writes it again whenever something it depends on changes:

| What happens | What follows |
| --- | --- |
| A rule is created, changed, switched or deleted | Every price it gives or gave is worked out again before the request answers; `prices` in the answer says how many changed |
| A rule begins or ends | The moment is known in advance. Before prices are read (lists, product page, cart, checkout) the service compares the clock with it, and brings the prices up to date first when it has passed. A timer does the same every ten minutes, and so does `POST /v1/jobs/run` |
| A product or pack size is created | Its price follows the rules before the request answers: new products of a brand or category on offer are on offer |
| A regular price or sale price changes (panel, CSV import, supplier upload, price rule) | The price of the rule is worked out from the new regular price, and gives way to a lower sale price |
| A product gets another brand or category, or a category moves | Its prices are worked out again |

Running it twice changes nothing the second time, and it writes only the pack sizes whose price is not what the rules want. A pack size is written only while the admin's prices are still those the result was worked out with, so a price that changes at the same moment is never overwritten.

With thousands of products and several rules, a run reads only the products in the scope of a rule that counts now and those that still carry the mark of a rule, compares in memory, and writes the differences in bulk.

## 4. The reference price (§ 11 PAngV)

German price law wants a reduction that is advertised compared with **the lowest price of the 30 days before the reduction**. When a rule begins to give the price of a pack size, the service looks that price up in the price history (`productPriceChanges`: every price that came in those 30 days, and the one in force when they began) and stores it with the mark (`automaticDiscount.priorPrice`). The shop answers it as `pricing.lowestPriorPrice`.

- Usually it equals the regular price, and nothing changes on the screen.
- Where it is lower (the product had a sale price until yesterday, or the regular price was raised two weeks ago), it is the price a reduction has to be compared with. The website should then show it as the earlier price (section 7).
- A reduction that goes on without a break, under another rule or percentage, keeps its beginning (`since`) and its reference price.
- It is kept for automatic discounts. A sale price typed on a pack size is the admin's own statement, as before; `lowestPriorPrice` is `null` there.

This is the technical basis. Whether a campaign is worded correctly is for the shop to check with its legal adviser.

## 5. Data model

**`automaticDiscounts`**

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | ≤ 120 |
| `percent` | int | 1–95 |
| `categoryIds` | ObjectId[] | sub-categories are included by `products.categoryPath` |
| `brands` | string[] | as on `products.brand` |
| `excludedProductIds` | ObjectId[] | up to 2,000 |
| `excludedVariantIds` | ObjectId[] | up to 2,000 |
| `startsAt` | Date | |
| `endsAt` | Date? | nothing = until ended by hand |
| `isActive` | boolean | default true |
| `createdBy`, `updatedBy` | ObjectId | admin |
| `createdAt`, `updatedAt` | Date | |

Index: `(isActive, startsAt, endsAt)`.

**`products.variants[]`** — unchanged: `regularPrice`, `salePrice`. Written by the service: `effectivePrice`, `discountPercent`, and

| Field | Type | Notes |
| --- | --- | --- |
| `automaticDiscount.ruleId` | ObjectId | the rule that gives the price |
| `automaticDiscount.percent` | int | its percentage |
| `automaticDiscount.since` | Date | since when a rule reduces the pack size without a break |
| `automaticDiscount.priorPrice` | int | the lowest price of the 30 days before `since` |

`automaticDiscount` is present only while a rule gives the price. The price and percentage of the product in lists (`priceFrom`, `discountPercent`) follow.

Index: `variants.automaticDiscount.ruleId` (sparse).

**`productPriceChanges`** gains `automaticDiscountId`: every price a rule gave, and every price given back, is in the history of the pack size.

Run `npm run db:indexes` after deploying: one collection and two indexes are new. No migration: without a rule, nothing is written.

## 6. Admin API

<!-- docs:routes /v1/admin/automatic-discounts -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/automatic-discounts` | Admin: `discounts.read` | Automatic discounts, newest first |
| GET | `/v1/admin/automatic-discounts/brands` | Admin: `discounts.read` | The brands of the catalogue |
| POST | `/v1/admin/automatic-discounts/preview` | Admin: `discounts.read` | Preview a rule before it is saved |
| POST | `/v1/admin/automatic-discounts` | Admin: `discounts.manage` | Create an automatic discount |
| GET | `/v1/admin/automatic-discounts/{id}` | Admin: `discounts.read` | One automatic discount |
| GET | `/v1/admin/automatic-discounts/{id}/preview` | Admin: `discounts.read` | The products and prices of a saved rule |
| PATCH | `/v1/admin/automatic-discounts/{id}` | Admin: `discounts.manage` | Change an automatic discount, switch it on or off |
| DELETE | `/v1/admin/automatic-discounts/{id}` | Admin: `discounts.manage` | Delete an automatic discount |

<!-- docs:end -->

The rule object:

```json
{
  "id": "6760…", "name": "Balaji week", "percent": 10,
  "scope": {
    "kind": "brands",
    "categories": [],
    "brands": ["Balaji"]
  },
  "exclusions": {
    "products": [{ "id": "675f…", "name": { "en": "Balaji Farali Chevdo", "de": "" }, "brand": "Balaji" }],
    "variants": [{ "id": "675e…", "productId": "675d…", "name": { "en": "Balaji Chana Dal", "de": "" }, "sku": "RF-00412", "packSize": { "value": 500, "unit": "g", "label": "500 g" } }]
  },
  "startsAt": "2026-12-14T09:00:00.000Z", "endsAt": null,
  "isActive": true, "state": "active",
  "applied": { "products": 3, "variants": 3 },
  "createdBy": { "id": "…", "name": "Vrushabh" }, "createdAt": "…", "updatedAt": "…"
}
```

- `scope.kind`: `categories`, `brands` or `categories_and_brands`. A category in `scope.categories` is `{ id, name { en, de } }`; `name` is `null` for one deleted since.
- `exclusions`: names for the form. `name`, `sku` and `packSize` are `null` for a product or pack size deleted since.
- `applied`: the products and pack sizes this rule gives the price of **at this moment**. Lower than the size of its scope when exclusions, lower sale prices or a stronger rule keep pack sizes.

| Endpoint | Body / query | Answer |
| --- | --- | --- |
| `GET …?q=&status=&page=&limit=` | `q` searches the name; `status` one of `active`, `inactive`, `scheduled`, `expired` | page `{ items, page, limit, total, totalPages }`, newest first |
| `POST …` | `{ name, percent, categoryIds?, brands?, excludedProductIds?, excludedVariantIds?, startsAt?, endsAt?, isActive? }` | `201 { automaticDiscount, prices { products, variants } }` |
| `GET …/{id}` | | `{ automaticDiscount }` |
| `PATCH …/{id}` | any field of the create body. A field left out stays as it is; a list that is sent replaces the list that was there; `endsAt: null` removes the end | `{ automaticDiscount, prices }` |
| `DELETE …/{id}` | | `204`. Always possible: the prices go back, orders keep what was paid |
| `GET …/brands` | | `{ items: [{ name, productCount }] }`, by name |
| `POST …/preview?page=&limit=&outcome=` | `{ percent, categoryIds?, brands?, excludedProductIds?, excludedVariantIds?, ruleId? }` | the preview below. Nothing is saved, no price changes |
| `GET …/{id}/preview?page=&limit=&outcome=` | | the same, for the rule as it is saved |

`prices` says how many prices of the shop changed with the request.

### The preview

```json
{
  "summary": { "products": 4, "variants": 6, "discounted": 3, "excluded": 3, "salePriceLower": 0, "otherRule": 0 },
  "items": [
    {
      "id": "675d…", "name": { "en": "Balaji Chana Dal", "de": "" }, "brand": "Balaji",
      "category": { "id": "6750…", "name": { "en": "Snacks", "de": "" } }, "status": "active",
      "variants": [
        { "id": "675c…", "sku": "RF-00411", "packSize": { "value": 250, "unit": "g", "label": "250 g" }, "isEnabled": true,
          "regularPrice": 300, "salePrice": null, "currentPrice": 300, "price": 270, "discountPercent": 10,
          "outcome": "discounted", "otherRuleId": null },
        { "id": "675e…", "sku": "RF-00412", "packSize": { "value": 500, "unit": "g", "label": "500 g" }, "isEnabled": true,
          "regularPrice": 400, "salePrice": null, "currentPrice": 400, "price": 400, "discountPercent": 0,
          "outcome": "excluded_variant", "otherRuleId": null }
      ]
    }
  ],
  "page": 1, "limit": 24, "total": 4, "totalPages": 1
}
```

Every product in the scope, by name, with every pack size. `currentPrice` is what the pack size costs in the shop now, `price` what it would cost with the rule, `salePrice` the sale price typed on it. `summary` counts the whole scope, whatever the page.

| `outcome` | Meaning |
| --- | --- |
| `discounted` | The rule gives the price |
| `excluded_product` | The product is left out by the rule |
| `excluded_variant` | This pack size is left out by the rule |
| `sale_price_lower` | The sale price typed on the pack size is as low or lower, and stays |
| `other_rule` | Another automatic discount takes more off (or as much, and is older); `otherRuleId` names it |

`?outcome=` keeps the products with at least one pack size of that outcome. With `ruleId` in the body, the saved form of that rule is left out of the comparison, so the preview of an edit shows what the change would do. All amounts are cents, VAT included.

### What the catalogue answers of the admin API carry

`pricing` of every pack size in `GET /v1/admin/products` and `…/{id}`:

| Field | Meaning |
| --- | --- |
| `regularPrice` | as the admin set it |
| `salePrice` | the sale price typed on the pack size, or `null`. **Not** the price of a rule: a form that saves it back saves what the admin entered |
| `price` | what the customer pays |
| `onSale`, `discountPercent`, `discountAmount` | of `price` against `regularPrice`, whoever reduced it |
| `automaticDiscount` | `{ ruleId, percent, since }` while a rule gives the price, else `null` |
| `lowestPriorPrice` | section 4 |

`GET /v1/admin/products/{id}/variants/{variantId}/price-history` carries `automaticDiscountId` on every entry: the rule that gave the price, or `null`.

## 7. Store API

Nothing new to call. `pricing` of every product and pack size, wherever the shop answers one (lists, search, dropdown, product page, cart lines, wishlist):

| Field | With an automatic discount |
| --- | --- |
| `price` | the reduced price |
| `regularPrice` | the regular price, to cross out |
| `salePrice` | the reduced price (as with a sale price typed by the admin) |
| `onSale` | `true` |
| `discountPercent`, `discountAmount` | for the badge |
| `lowestPriorPrice` | new: the lowest price of the 30 days before the reduction, or `null` when no automatic discount applies |

A shop that shows sale prices shows automatic discounts without a change. The one addition: where `lowestPriorPrice` is lower than `regularPrice`, show it as the earlier price ("Lowest price of the last 30 days: 1.90 €") next to the crossed-out regular price.

The filter `onSale=true`, the price filter and the sorting by price or discount count automatic discounts.

## 8. Validation and errors

| Rule | Error |
| --- | --- |
| `name` 1–120 characters; `percent` a whole number 1–95; ids are ObjectIds; dates ISO 8601; at most 200 categories, 200 brands, 2,000 excluded products and 2,000 excluded pack sizes | `400 VALIDATION_FAILED` |
| no category and no brand | `400 AUTOMATIC_DISCOUNT_INVALID`, `details.field: "scope"` |
| a category, an excluded product or an excluded pack size that does not exist | `400 AUTOMATIC_DISCOUNT_INVALID`, `details { field, ids }` with `field` one of `categoryIds`, `excludedProductIds`, `excludedVariantIds` |
| `endsAt` not after `startsAt` | `400 AUTOMATIC_DISCOUNT_INVALID`, `details.field: "endsAt"` |
| unknown id | `404 AUTOMATIC_DISCOUNT_NOT_FOUND` |

A brand that no product names is accepted: the rule waits for products of that brand.

## 9. Operations

- `npm run db:indexes` once after deploying.
- `POST /v1/jobs/run` answers `automaticDiscounts { products, variants }`: the prices the run changed, usually `0`.
- Products written by a script past the API (a migration, a one-off import) are picked up by the timer within ten minutes.
- With more than one process of the API, a rule changed in one is known to the others at their next timer run at the latest; the prices themselves are in the database and the same for all.

## 10. Code map

<!-- docs:files src/modules/automatic-discounts -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/automatic-discounts/admin-automatic-discounts.controller.ts` | Controller | 8 routes under `/v1/admin/automatic-discounts`. |
| `src/modules/automatic-discounts/automatic-discount-rules.spec.ts` | Unit tests | 17 tests |
| `src/modules/automatic-discounts/automatic-discount-rules.ts` | Rules and helpers | The arithmetic of the automatic discounts, with no database in sight. |
| `src/modules/automatic-discounts/automatic-discount.schema.ts` | Schema | A rule that reduces prices by itself. |
| `src/modules/automatic-discounts/automatic-discounts-jobs.service.ts` | Service | Keeps the prices of the shop in step with the automatic discounts while nobody changes a rule. |
| `src/modules/automatic-discounts/automatic-discounts.module.ts` | Module | Automatic discounts. |
| `src/modules/automatic-discounts/automatic-discounts.service.ts` | Service | The automatic discounts as the admin manages them. |
| `src/modules/automatic-discounts/automatic-prices.service.ts` | Service | Works the automatic discounts into the prices of the pack sizes. |
| `src/modules/automatic-discounts/dto/automatic-discount.dto.ts` | Requests | What a rule reduces, and what it leaves out. |

<!-- docs:end -->
