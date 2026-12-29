# Supplier import and pricing

The buying centre's daily CSV is the source of the retail catalogue: an upload creates products as drafts, keeps their stock in step and calculates their prices from the buying prices. Everything here is admin-only; no customer endpoint answers a buying price, a margin or a supplier's line.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-11-10; a price rule per pack size since 2026-11-11 |
| **Code** | `src/modules/supply`; prices in `src/modules/catalog/products/cost-pricing.ts` and `src/modules/catalog/products/product-bulk.service.ts`; the check before a product is sold in `src/modules/catalog/products/product-readiness.ts` |
| **Collections** | `supplierItems`, `supplierImports`; the setting `supply`; `cost`, `priceMode` and `priceRule` on pack sizes, `pricing` on products and categories |
| **Permissions** | `catalog.read`, `catalog.manage` |
| **Admin panel** | Built |
| **Tests** | `test/supply.e2e-spec.ts`, `test/supply-merge.e2e-spec.ts`, `test/sku-price-rule.e2e-spec.ts`, `test/price-rule-migration.e2e-spec.ts`, `test/product-readiness.e2e-spec.ts`, `src/modules/supply/supplier-name.spec.ts`, `src/modules/supply/supply-stock.spec.ts`, `src/modules/catalog/products/cost-pricing.spec.ts`, `src/modules/catalog/products/price-rule-migration.spec.ts` |

- [What an upload does](#what-an-upload-does)
- [Stock](#stock)
- [Prices](#prices)
- [Lines that wait for a person](#lines-that-wait-for-a-person)
- [API](#api)
- [The same article twice](#the-same-article-twice)
- [Before a product is sold](#before-a-product-is-sold)
- [Prices and costs on other endpoints](#prices-and-costs-on-other-endpoints)
- [Admin panel](#admin-panel)
- [Limits](#limits)
- [Starting from zero](#starting-from-zero)
- [Uploading from the terminal](#uploading-from-the-terminal)

## What an upload does

The file has five columns: `Cost`, `Name`, `Quantity On Hand`, `Sales Taxes`, `Unit of Measure`. It has no article number, barcode or category, so a line is recognised by its **name**. Upper and lower case, spaces and punctuation do not matter; any other change of the name makes it a different line.

| The line … | … does this |
| --- | --- |
| has the name of a pack size the shop has | sets its stock and buying price; sets its price too if the price is calculated |
| is new and complete (brand and pack size readable, buying price, VAT) | becomes a pack size of a **draft** product; lines with the same brand and title are one product |
| is new and incomplete | is kept in the review list with the reason |
| is new but resembles a line that just disappeared from the file | is kept in the review list as a possible rename, so that no second product appears |
| was in earlier files and is not in this one | its pack size goes to stock 0; nothing is deleted |
| cannot be read (no name, quantity not a number) | is reported as an error and skipped |

An upload never publishes anything: new products are drafts in the hidden category **Unsorted** (`unsorted`), created on the first upload. It never changes what the admin wrote on a product: name, texts, images, category, URLs, VAT rate, status.

How a name is read, with `AB: 100g Black Pepper Powder` as the example:

- **Brand**: the text before the colon (`AB`). The settings map abbreviations and other spellings to brand names (`AB` → `AliBaba`, `Britania` → `Britannia`), used for products created from then on. Lines whose prefixes stand for the same brand are one product.
- **Pack size**: the size right after the colon (`100g`). Known units: g, kg, ml, l, pieces (`pcs`, `stk`, `st`).
- **Title**: the rest (`Black Pepper Powder`).
- **Product name**: brand and title, `AliBaba Black Pepper Powder`. The URL is made from it and is unique.

A row with the unit `kg`, or `p.KG` in its name, is sold by weight: it becomes a 1 kg pack, and its stock is whole kilograms.

## Stock

On every upload, for every line that belongs to a pack size:

1. a negative quantity counts as 0;
2. a fraction is rounded down;
3. the safety buffer is subtracted (5 by default, set in the settings);
4. the result is never below 0.

`13` gives 8, `39.74` gives 34, `-20` gives 0.

Between two uploads the shop counts down by itself as orders are paid, and never below zero. The next upload sets the stock again from the supplier's quantity; it does not look at open orders. Every change is in the stock history of the pack size with the reason `import`.

A new safety buffer applies from the next upload.

## Prices

Two margins and the VAT, since 2026-12-07 (before that the rule added percentages on top; see [From markup to margin](#from-markup-to-margin)):

```
buying price ÷ (1 − fulfilmentPercent / 100)   = what the pack costs (buying cost, without VAT)
buying cost  ÷ (1 − marginPercent / 100)       = price without VAT
price without VAT × VAT rate of the product     = VAT
price without VAT + VAT                         = price
```

A margin is a share of the result, not a percentage on top: a fulfilment of 10 % means that the fulfilment is 10 % of the buying cost, and a margin of 40 % that the profit is 40 % of the price without VAT. Every step is rounded to the cent, so that the figures add up on the screen as they do on paper.

The owner's example, bought for 100.00 at 7 % VAT on both sides, with 10 % fulfilment and 40 % margin:

| Step | Amount |
| --- | --- |
| Buying price | 100.00 |
| Fulfilment (10 % of the buying cost) | 11.11 |
| Buying cost without VAT | 111.11 |
| VAT of the supplier (7 %, Vorsteuer) | 7.78 |
| Paid to the supplier | 118.89 |
| Price without VAT (111.11 ÷ 0.6) | 185.18 |
| VAT of the customer (7 %, Umsatzsteuer) | 12.96 |
| Price | **198.14** |
| Gross profit (185.18 − 111.11) | 74.07 |
| VAT to pay (12.96 − 7.78, Zahllast) | 5.18 |

Both values go from 0 to 99.99 with two decimals. 100 % and more is refused (`400 VALIDATION_FAILED`): a margin of 100 % has no price.

The buying price is the `Cost` cell exactly as the file states it, with all its decimals. The buying cost is never below it: with a fulfilment of 0 a buying price of 0.662258 € stays 0.662258 €.

**The VAT of the supplier** is a rate of its own (`costVatRate` on the pack size, hundredths of a percent). An upload sets it from the `Sales Taxes` cell of the line; the admin can set it on a pack size; without it the rate the product is sold with is used. It changes no price: it says what the supplier is paid and what VAT is left to pay.

**Four levels set the rule**, value by value:

1. the shop, in the settings;
2. a category, for its products and the categories below it (`pricing` on the category);
3. a product (`pricing` on the product);
4. a pack size, which is one article number (`priceRule` on the pack size).

The nearest level that sets a value wins for that value. A product can set its own margin and still follow the shop's fulfilment charge, and so can one pack size of it.

An example with one rice at 7 % VAT, the shop at 10 % and 40 %. The 5 kg bag sets nothing and follows the shop: 8.00 → 8.89 → 14.82 → **15.86**. The 10 kg bag has `priceRule: { "fulfilmentPercent": 12, "marginPercent": 30 }`: 15.00 → 17.05 → 24.36 → **26.07** (by the rule of the shop it would be 29.72). Every pack size follows its product until the admin sets something on it.

**Each pack size has a price mode:**

- `auto`: the regular price is calculated, and calculated again whenever the buying price, the rule (of the shop, a category, the product or the pack size), the category or the VAT rate of the product changes. Pack sizes created by an upload start in `auto`. An upload calculates each pack size by its own rule.
- `manual`: the price is the admin's. Nothing changes it, a rule of its own included: that rule then only says what the price earns. A pack size becomes `manual` when a regular price is sent without a price mode; sending `priceMode: "auto"` hands it back to the calculation.

**A regular price typed while the price follows the buying price (2026-12-28).** Margin and regular price are the two ends of one calculation, and on a pack size in `auto` the admin may set either:

- a margin (`priceRule.marginPercent`) gives the regular price, as before;
- a regular price sent together with `priceMode: "auto"` gives the margin: the one whose calculation ends at that price, with two decimals. It is stored as the margin of the pack size itself (`priceRule.marginPercent`), and the pack size stays in `auto`: the next buying price is priced with it.

Only the margin changes. The buying price, the fulfilment charge (its percentage and the buying cost it leads to), the VAT rate of the supplier, the VAT of the product, the rule of the product, the category and the shop, and the other pack sizes of the product stay as they are. The formula is the one above, read backwards (`marginOfPrice` in `cost-pricing.ts`): the VAT is taken out of the price, and the profit is what the net price has more than the buying cost.

An example, the 5 kg bag at a buying price of 9.00 with 10 % fulfilment and 7 % VAT, so a buying cost of 10.00. The admin types 16.05: 1.05 of it is VAT, 15.00 is the net price, and 5.00 of 15.00 is 33.33 %. The pack size now holds `priceRule: { "marginPercent": 33.33 }` and costs 16.05. When the supplier raises the buying price to 12.00, it costs 21.39.

Three limits:

- **Not every price has a margin.** The VAT is rounded on its own, so at 7 % there is 16.12 and 16.14 and no 16.13; and a margin has two decimals, which for a pack with a buying cost above roughly 50 euros is more than a cent apart. The price stored is then the nearest one the calculation gives (the lower of two that are equally near), and the answer shows it. A price that must be exactly as typed is a price in `manual`.
- **No price below what the pack costs.** A margin is never negative: a price under the buying cost plus VAT is refused with `400 PRODUCT_PRICE_INVALID` and `details: { regularPrice, lowestPrice }`. Selling at a loss is a price in `manual`.
- **Without a buying price** there is nothing to work a margin out from: the price is stored as sent and the rule stays as it is.

When one request carries a regular price and a margin, a margin that differs from the one in force counts and the price follows from it; a margin that is as it was leaves the word to the price. A regular price sent without `priceMode` makes the pack size `manual` as before, and creating a pack size is unchanged: the price sent with `priceMode: "auto"` there is a placeholder that the calculation replaces.

A sale price stays while it is below the regular price; if a new regular price falls to or below it, the sale ends. Every price change is in the price history.

### From markup to margin

Until 2026-12-07 the rule added its percentages on top (buying price + 10 % + 40 % of that, with other expenses in between) and rounded once at the end. What changed:

- `markupPercent` is `marginPercent`; `extraPercent` and `extraAmount` (other expenses) are gone. A request that still sends one of the three is refused with `400 VALIDATION_FAILED`.
- **Stored rules of before** are read as the margins that give the same price (10 % on top is 9.09 % of the result, 40 % markup a margin of 28.57 %), so a deployment changes no price by itself.
- **`npm run db:price-rules`** rewrites them for good, once, after the new API is live: the rule of the shop, of categories, products and pack sizes as margins with two decimals; a value on a product or a pack size that only repeats the level above is removed (every product and pack size carried a copy of the shop's rule, which is why a change of the shop's rule reached nothing); pack sizes get `costVatRate` from their line of the supplier; then the calculated prices are worked out again. A pack size that had values of its own was priced on purpose, so its margin is the one nearest to the converted value that gives the price it has. Without `--apply` it only reports, among other things how many prices would move and by how many cents: rounding at every step moves about four in ten calculated prices by a cent, a few by two. What was stored goes to a file under `backups/`. Never run it with `--apply` while the API of before is still running: that code does not know the new values.
- **Orders of before** keep the rule they were priced by and are worked out as they were ([order-profit.md](order-profit.md)).
- Prices set by hand (`manual`) are not touched by any of this.

## Lines that wait for a person

`problems` on a line says why it did not become a product:

| Problem | Meaning | What the admin does |
| --- | --- | --- |
| `no_size` | no pack size in the name (`Bakul: Topi`) | types the pack size |
| `size_guessed` | a size was found, but not right after the brand (`Barley (JAV) - 200g`) | confirms or corrects the pack size |
| `multipack` | several packs in one (`5x100g`, `6er Pack`) | types the pack size |
| `size_unit_unsupported` | a unit the shop does not have (`15oz`) | types the pack size in g, kg, ml, l or pieces |
| `weight_mismatch` | the row is counted in kg, the name states another weight | types the pack size the price is for |
| `uom_unknown` | a unit of measure the import does not know | types the pack size |
| `no_cost` | the file states no buying price (0 or empty) | types a buying price, or waits for the file to have one |
| `no_vat` | the file states no VAT rate | types the VAT rate |
| `duplicate_name` | the same name is in the file twice | nothing can be done here; the supplier's file is ambiguous |
| `possible_rename` | a similar line disappeared from the file as this one appeared | decides: the same pack size, or a new product |
| `product_removed` | the admin deleted the product this line belonged to | decides: create it again, or leave it |
| `conflict` | the product of this brand and title has this pack size already | says which pack size the line is |
| `duplicate_listing` | the supplier lists a pack size twice, and the shop follows the other line (`renameOf`) | nothing, or follows this line instead (`resolve` with `same`) |

`hints` mark goods that may need special handling. They are read from words in the name and can be wrong or missing: `alcohol`, `tobacco`, `deposit` (Pfand), `frozen`, `per_kilogram`. A hint holds nothing up; such products are drafts like all others and are for the admin to check before publishing.

## API

<!-- docs:routes /v1/admin/supply -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/supply/settings` | Admin: `catalog.read` | The safety buffer, the price rule of the shop and the brands |
| PUT | `/v1/admin/supply/settings` | Admin: `catalog.manage` | Set the safety buffer, the price rule of the shop and the brands |
| POST | `/v1/admin/supply/import/preview` | Admin: `catalog.manage` | What an upload of the supplier's file would do |
| POST | `/v1/admin/supply/import` | Admin: `catalog.manage` | Upload the supplier's file |
| GET | `/v1/admin/supply/imports` | Admin: `catalog.read` | The uploads, newest first |
| GET | `/v1/admin/supply/items/counts` | Admin: `catalog.read` | How many lines of the supplier's file wait, and why |
| GET | `/v1/admin/supply/items` | Admin: `catalog.read` | The lines of the supplier's file |
| PATCH | `/v1/admin/supply/items/{id}` | Admin: `catalog.manage` | Fill in what a line of the supplier's file does not say |
| POST | `/v1/admin/supply/items/{id}/resolve` | Admin: `catalog.manage` | Decide what a waiting line is |
| GET | `/v1/admin/supply/products/{id}/pricing` | Admin: `catalog.read` | How the price of each pack size of a product comes about |
| POST | `/v1/admin/supply/products/{id}/merge` | Admin: `catalog.manage` | Make one product of two that are the same article |

<!-- docs:end -->

All paths are under `/v1/admin/supply`. Reading needs `catalog.read`, writing `catalog.manage`. Money is in cents; buying prices and the steps of a calculation may have decimals.

### `POST /import/preview`

What an upload would do. Nothing is written.

```json
{
  "rows": [
    {
      "Cost": "1.38",
      "Name": "AB: 100g Black Pepper Powder",
      "Quantity On Hand": "13.0",
      "Sales Taxes": "7% Umsatzsteuer",
      "Unit of Measure": "Units"
    }
  ],
  "fileName": "Product (product.template).csv"
}
```

The panel reads the CSV and sends every row as an object with the column names of the file as keys and the cells as text. At most 20,000 rows.

```json
{
  "summary": {
    "rows": 5461,
    "create": 4792,
    "newProducts": 4190,
    "update": 0,
    "unchanged": 0,
    "review": 668,
    "missing": 0,
    "error": 0,
    "stockChanges": 0,
    "costChanges": 0,
    "priceChanges": 0,
    "manyMissing": false
  },
  "rows": [
    {
      "row": 1,
      "name": "AB: 100g Black Pepper Powder",
      "action": "create",
      "itemId": null,
      "productId": null,
      "variantId": null,
      "sku": null,
      "changes": { "stock": [0, 8], "price": [0, 219] },
      "problems": [],
      "notes": [],
      "hints": [],
      "renameOf": null
    }
  ],
  "applied": false,
  "importId": null
}
```

- `action`: `create`, `update`, `review`, `missing`, `error`. Unchanged lines are only counted.
- `changes`: `[before, after]` for `stock`, `cost` and `price`.
- `notes`: `vat_differs` (the VAT of the file is not the VAT of the product; the product is not changed), `no_cost` (the file states no buying price; the last one stays).
- `row` is null for a `missing` line: it is not in the file.
- `summary.create` counts pack sizes, `summary.newProducts` the products they form.

### `POST /import`

The same body; writes. Answers the same report with `applied: true` and the `importId`.

`409 SUPPLY_FILE_INCOMPLETE` (`details: { known, missing }`) when more than half of the supplier's products of the shop are not in the file: that is more likely the wrong file than the truth. Show the numbers and send the body again with `"allowMissing": true` if the admin confirms.

### `GET /imports`

The last 60 uploads: `{ items: [{ id, fileName, rows, summary, durationMs, admin, createdAt }] }`.

### `GET /items/counts`

```json
{
  "review": 668,
  "linked": 4792,
  "missing": 0,
  "problems": { "no_size": 499, "no_cost": 55, "size_guessed": 46 },
  "hints": { "deposit": 69, "frozen": 57, "alcohol": 34, "tobacco": 22 }
}
```

### `GET /items`

Query: `state` (`review`, `linked`, `missing`), `problem` (a problem or a hint), `q` (part of the supplier's name), `limit` (1 to 100, default 25), `cursor`. Newest first. Answers `{ items, nextCursor }`.

```json
{
  "id": "…",
  "name": "Bakul: Topi",
  "brand": "Bakul",
  "title": "Topi",
  "packSize": null,
  "unitOfMeasure": "Units",
  "perKilogram": false,
  "cost": 99,
  "quantity": 10,
  "vatRate": 700,
  "state": "review",
  "problems": ["no_size"],
  "hints": [],
  "overrides": null,
  "ready": false,
  "renameOf": null,
  "productId": null,
  "variantId": null,
  "sku": null,
  "firstSeenAt": "…",
  "lastSeenAt": "…",
  "missingSince": null
}
```

`brand`, `title`, `packSize`, `cost` and `vatRate` are what the line says with the admin's additions laid over it. `ready` is true when "new product" would work now. For a possible rename, `renameOf` is `{ id, name, productId, variantId, sku }` of the line it resembles.

### `PATCH /items/{id}`

Fills in what the line does not say. Every field is optional; null removes a value.

```json
{
  "packSize": { "value": 1, "unit": "pcs" },
  "brand": "Bakul",
  "title": "Topi (cap)",
  "cost": 99,
  "vatRate": 700
}
```

`cost` and `vatRate` are used only while the file states none. A pack size typed here answers every doubt about the size. Answers the line.

### `POST /items/{id}/resolve`

- `{ "as": "new" }`: the line becomes a draft product, or a further pack size of the product with the same brand and title. `409 SUPPLIER_ITEM_INCOMPLETE` with `details.problems` while something is missing.
- `{ "as": "same" }`: the line is a pack size the shop has already, renamed by the supplier. Without `variantId`, the pack size of `renameOf`; with it, any pack size. Stock and buying price of the line are written at once. The product keeps its name, URL and everything else. The name the pack size had before is forgotten if the supplier's file no longer has it; if the file still has it, that line waits as `duplicate_listing` from then on.

`409 SUPPLIER_ITEM_LINKED` for a line that belongs to a pack size already. Answers the line.

### `GET /settings`, `PUT /settings`

```json
{
  "safetyUnits": 5,
  "pricing": {
    "fulfilmentPercent": 10,
    "marginPercent": 40
  },
  "brands": [
    { "prefix": "AB", "name": "AliBaba" },
    { "prefix": "NW Pooja", "name": "" }
  ],
  "publishCheck": true,
  "purchaseCheck": false
}
```

`brands` maps the prefixes of the supplier's names to brand names; upper and lower case and punctuation of a prefix do not matter. An **empty name** says the prefix is not a brand: `NW Pooja: 100g Kumkum` becomes the product "Kumkum" without a brand. The shop starts with a list of the prefixes that are known for certain (`src/modules/settings/supplier-brands.ts`); a prefix that is not in the list is used as written. `purchaseCheck` says whether customers can buy only complete products ([before a product is sold](#before-a-product-is-sold)); left out, it stays as it is. `publishCheck` is out of use: still taken and answered, without effect.

`PUT` takes this body (`brands` may be left out to keep the list) and answers `{ settings, repriced }`: every calculated price is calculated again at once, and `repriced` is how many changed. Both values of `pricing` are required, from 0 to 99.99 with two decimals.

### `GET /products/{id}/pricing`

How the price of each pack size of a product comes about. This is the breakdown for the product page.

```json
{
  "productId": "…",
  "vatRate": 700,
  "vatPercent": 7,
  "rule": {
    "fulfilmentPercent": 10,
    "marginPercent": 40
  },
  "sources": {
    "fulfilmentPercent": "shop",
    "marginPercent": "category"
  },
  "override": null,
  "variants": [
    {
      "variantId": "…",
      "sku": "RF-00001",
      "packSize": { "value": 100, "unit": "g" },
      "priceMode": "auto",
      "cost": 138,
      "costVatRate": 700,
      "rule": {
        "fulfilmentPercent": 10,
        "marginPercent": 40
      },
      "sources": {
        "fulfilmentPercent": "shop",
        "marginPercent": "category"
      },
      "override": null,
      "calculated": {
        "cost": 138,
        "fulfilment": 15,
        "buyingTotal": 153,
        "supplierVat": 11,
        "supplierPayment": 164,
        "margin": 102,
        "net": 255,
        "vat": 18,
        "price": 273,
        "netVat": 7
      },
      "regularPrice": 273,
      "salePrice": null,
      "price": 273,
      "profit": {
        "net": 255,
        "costs": 153,
        "profit": 102,
        "marginPercent": 40,
        "vat": 18,
        "supplierVat": 11,
        "netVat": 7
      },
      "stock": 8,
      "supplier": {
        "itemId": "…",
        "name": "AB: 100g Black Pepper Powder",
        "quantity": 13,
        "cost": 138,
        "vatRate": 700,
        "hints": [],
        "lastSeenAt": "…",
        "missingSince": null
      }
    }
  ]
}
```

- The top-level `rule`, `sources` and `override` are those of the product: what its pack sizes follow where they set nothing themselves. `sources` says where each value is set: `shop`, `category` or `product`.
- Each pack size has its own `rule` (what it is calculated by), `sources` (the same, plus `variant` for a value the pack size sets itself) and `override` (what the pack size sets itself, the stored `priceRule`, or null).
- `costVatRate` is the VAT rate of the supplier for this pack size, or null when none is on record (the rate of the product is then used).
- `calculated` is what the rule of the pack size gives, whatever the price mode; null without a buying price. `fulfilment` is the fulfilment charge, `buyingTotal` what the pack costs without VAT, `supplierVat` and `supplierPayment` what the supplier adds and is paid, `margin` the profit in the price, `net` the price without VAT, `vat` the VAT of the customer, `price` their sum, `netVat` the VAT left to pay (`vat` less `supplierVat`).
- `price` is what customers pay now, and `profit` what that earns: `net` (without VAT), `costs` (the buying cost), `profit`, `marginPercent` (the profit in percent of `net`: the margin really made, which differs from the rule for a price set by hand or reduced), and the VAT of both sides. For a `manual` price this is where a price below cost shows (`profit.profit` negative).

### `POST /products/{id}/merge`

The same article twice: see the next section.

```json
{ "fromProductId": "6650f1c2a4b3c2d1e0f9a8b7" }
```

```json
{
  "productId": "6650f1c2a4b3c2d1e0f9a8b1",
  "removedProductId": "6650f1c2a4b3c2d1e0f9a8b7",
  "moved": [
    {
      "variantId": "6650f1c2a4b3c2d1e0f9a8c3",
      "sku": "RF-00412",
      "packSize": { "value": 1.2, "unit": "kg" }
    }
  ],
  "duplicates": [
    {
      "packSize": { "value": 400, "unit": "g" },
      "variantId": "6650f1c2a4b3c2d1e0f9a8c1",
      "sku": "RF-00411",
      "removedSku": "RF-00413"
    }
  ],
  "waiting": [
    {
      "itemId": "6650f1c2a4b3c2d1e0f9a8d9",
      "name": "Ashoka: 400g Paratha Aloo",
      "sku": "RF-00411"
    }
  ]
}
```

`409 PRODUCT_IS_ACTIVE` when the other product is shown in the shop, `409 PRODUCT_IN_USE` when an order holds it, `400 PRODUCT_VARIANT_INVALID` when one is sold by weight and the other by volume or pieces, or when the pack sizes together are more than a product can have, `404 PRODUCT_NOT_FOUND`.

## The same article twice

The supplier sometimes writes one article in two ways. Two spellings of a brand (`Britania:` and `Britannia:`) are recognised when the brand list knows both, and become one product. Words in another order (`KRG: 200g Green Cardamoms` and `KRG: 50g Cardamoms Green`) or an addition to the name (`Family Pack`) are not, and become two products.

`POST /products/{id}/merge` makes them one. The product of the URL stays; `fromProductId` is merged into it:

- **Its pack sizes move**, each with its article number, stock, buying price, price mode, pictures, stock and price history and its line of the supplier's file. Their URLs follow the product they belong to now.
- **Their prices are calculated again** by the rule and the VAT rate of the product that stays.
- **The other product is removed**, with its texts. The product that stays keeps its own, so merge into the one that is filled in.
- **A pack size both have** stays as the product of the URL has it; the other one is gone with its stock. It keeps its own pictures, or takes those of the other one if it had none. Its line of the supplier's file is not deleted: it waits in the review list as `duplicate_listing`, with `renameOf` naming the line the shop follows. That is what keeps the next upload from creating the product again, so leave it there. `resolve` with `same` on it makes the shop follow that line instead, and the other one waits.
- **From then on** the upload knows both ways of writing: a new pack size under either goes to the merged product.

A merge cannot be undone. The product that goes must be one that could be deleted: not shown in the shop (archive it first) and in no order.

## Before a product is sold

Since 2026-12-07 nothing keeps a product from being **saved or activated**. A product can be created as active, a draft or an archived product can be set to `active`, and the spreadsheet can do the same, whatever the product lacks. What it lacks is answered with every product in the admin API as `readiness`, for the panel to show as a warning, and is completed later. The API never fills any of it in: the label is typed by a person.

What a product lacks counts where it is **sold**. The supply settings have the switch `purchaseCheck` (default `false`). While it is on, an active product with an entry in `missing` is shown in the shop as before and cannot be ordered:

- its pack sizes answer `ordering: { canOrder: false, reason: "product_unavailable" }` in every list, on the product page, in wish lists and in the list of back-in-stock requests;
- a cart line of it has `issue: "product_unavailable"`, the cart answers `canOrder: false`, and the checkout answers `409 ORDER_ITEMS_NOT_ORDERABLE`;
- the filter `orderable=true` and the facet `orderable` of the shop leave it out;
- a customer can ask to be told ("Notify me"), and nobody is told while it is held.

Switching it off sells everything again in the same moment. Nothing is stored on a product for this: the answer is worked out from the product as it is now, in the database, by `src/modules/catalog/products/product-readiness.service.ts`.

| `missing` | The product needs |
| --- | --- |
| `category` | a category other than "Unsorted" |
| `name_de` | food: the German name |
| `ingredients_de` | food: the ingredients in German (`food.ingredients.de`) |
| `allergens_de` | food: the allergens in German (`food.allergens.de`), "Keine" where there are none |
| `responsible_business` | food: name and address of the business responsible in the EU, from the label (`food.manufacturer`) |
| `alcohol`, `tobacco` | a decision: the supplier's line looks like alcohol or tobacco, which need age checks the shop does not have yet |
| `deposit` | a decision: the supplier's line names a deposit (Pfand), which the checkout cannot charge yet |
| `fireworks`, `hair_dye`, `health_product` | a decision: goods with rules of their own |

Food is every product that is not in a category marked `nonFood` (the flag of a category counts for the categories below it). The ingredients, allergens and the responsible business cannot be researched; they are read from the label of the pack.

`warnings` never hold anything up: `nutrition_de`, `origin`, `storage_instructions_de` (chilled and frozen goods), `description`, `image` (a pack size that is switched on has no picture), and for goods that are not food `responsible_business`.

Pictures are optional. They belong to the pack sizes, and a pack size without any is shown in the shop with the placeholder; see [product-images.md](product-images.md).

A check that does not apply to a product is **waived** on that product: `PATCH /v1/admin/products/{id}` with `publishWaivers: ["ingredients_de"]` (the whole list is replaced). This is how loose vegetables without a list of ingredients, or a "wine vinegar" that is not alcohol, are sold while the check is on. Waiving `alcohol`, `tobacco` and the other decisions is the admin saying: this is cleared.

**Where the panel reads it**

- Every product in the admin API (`GET /v1/admin/products`, `GET /v1/admin/products/{id}`, and the answers of `POST` and `PATCH`) has `readiness: { ready, missing, waived, warnings, held }`. `held` is true when customers cannot buy the product now: the check is on and `missing` is not empty.
- `GET /v1/admin/products?incomplete=true` lists the products with something in `missing`, `incomplete=false` the complete ones. It combines with `status` and the other filters.
- `GET /v1/admin/products/{id}/readiness` answers `{ readiness, enforced }`; `enforced` is the switch.
- After a spreadsheet import, a product row that left its product active and incomplete has `missing: [...]` in the report. The row is written; it is a warning.
- `PUT /v1/admin/supply/settings` takes `purchaseCheck` (left out: unchanged) and `GET` answers it. `publishCheck`, the switch of the check before activation, is still taken and answered and has no effect.

The error code `PRODUCT_NOT_READY` no longer exists.

**Switching it on.** On 2026-12-07 the shop had 1,690 active products, and 1,521 of them lacked ingredients, allergens or the responsible business in German. Switched on, the check stops the sale of every one of them at once. The list `incomplete=true&status=active` says how many are left.

**Indexes.** The check reads the supplier's lines by their hints; `npm run db:indexes` creates the index for it (`supplierItems: { hints: 1 }`). Without it the check works and reads the whole collection.

## Prices and costs on other endpoints

- **Pack sizes** (`POST /v1/admin/products/{id}/variants`, `PATCH /v1/admin/products/{id}/variants/{variantId}`) accept `cost` (cents, decimals allowed, null removes it) and `priceMode` (`auto` or `manual`). Sending `regularPrice` without `priceMode` makes the pack size `manual`. The admin answers of a pack size include `cost` and `priceMode`.
- **Pack sizes** accept `costVatRate` (the VAT rate of the supplier in hundredths of a percent, 0 to 10000; null removes it); the admin answers of a pack size include it. An upload sets it from the supplier's file, and the report of an upload shows it in `changes.costVatRate`.
- **Pack sizes**: on `PATCH`, a `regularPrice` sent together with `priceMode: "auto"` sets the margin of the pack size and leaves it in `auto` ([prices](#prices)); the answer carries the new `priceRule` and the price. `POST /v1/admin/products/{id}/variants/{variantId}/price-calculation` (`catalog.manage`) works the same out without saving, for the form: body `{ regularPrice?, priceRule?, cost?, costVatRate? }`, each as in `PATCH` and a field left out as stored; answer `{ productId, variantId, vatRate, cost, rule, sources, priceRule, regularPrice, requestedPrice, exact, calculated }`. `priceRule` is what the pack size would hold itself, `regularPrice` the price the calculation gives, `exact: false` says that it is the nearest to `requestedPrice`, and `calculated` holds the steps as in `GET /v1/admin/supply/products/{id}/pricing`. Without a buying price `cost`, `rule`, `sources`, `regularPrice` and `calculated` are null.
- **Pack sizes** also accept `priceRule`: `{ fulfilmentPercent?, marginPercent? }`, the values of the rule this pack size sets itself. A value left out or null follows the product; what is sent replaces what was there; `priceRule: null` removes it. Both from 0 to 99.99 with two decimals. The admin answers of a pack size include `priceRule` (the object, or null). Changing it calculates the price of an `auto` pack size again in the same request.
- **Products** (`POST /v1/admin/products`, `PATCH /v1/admin/products/{id}`) accept `pricing`: `{ fulfilmentPercent?, marginPercent? }`, null to remove. The detail answer includes `pricing`.
- **Categories** (`POST /v1/admin/categories`, `PATCH /v1/admin/categories/{id}`) accept the same `pricing`; the answer includes it. They also accept and answer `nonFood` (default false), and the category spreadsheet has the column `non_food`.
- **Products** accept and answer `publishWaivers` and answer `readiness`; `status: "active"` is never refused for what a product lacks ([before a product is sold](#before-a-product-is-sold)).
- Changing `pricing`, the category or the VAT rate of a product, or the `pricing` or the parent of a category, calculates the `auto` prices under it again in the same request.
- **Orders** remember what one pack cost when the order was placed, the price rule of its pack size, put together from all four levels, and the VAT rate of the supplier (`unitCost` and `costing` on the order item, internal). The cost and profit breakdown of an order is in [order-profit.md](order-profit.md).

## Admin panel

1. **Upload**: choose the CSV, parse it in the browser, call the preview. Show the summary as tiles and the rows in tabs by `action`. For `update` rows show `changes` as before → after. A button "Import" sends the same rows to `POST /import`. On `SUPPLY_FILE_INCOMPLETE`, a confirmation with the two numbers. Below, the history from `GET /imports`.
2. **Review list**: tabs from `GET /items/counts` (by problem, plus "missing" and one per hint), rows from `GET /items`. A row opens a small form: pack size (value and unit), brand, title, buying price, VAT, saved with `PATCH`. When `ready`, the button "Create as draft" (`resolve` with `new`). For `possible_rename`, two buttons: "Same product as `renameOf.name`" (`same`) and "New product" (`new`). For `duplicate_listing`, show "Second listing of `renameOf.name`; the shop follows that line" and one button "Follow this line instead" (`same`); these rows need nothing done and belong in a tab of their own.
3. **Pricing settings**: safety buffer, the two values of the rule (fulfilment and margin, each below 100 %), the brand list (a row with an empty brand name means "not a brand"), and the switch "Sell only complete products" (`purchaseCheck`), with the number of active products it would stop (`GET /v1/admin/products?incomplete=true&status=active`, `total`) and a confirmation before it is switched on. The switch for the check before activation (`publishCheck`) is gone. Saving shows "`repriced` prices changed". Say next to the buffer that it applies from the next upload.
4. **On the product page**: a block from `GET /products/{id}/pricing`. Per pack size: buying price, fulfilment, buying cost, VAT of the supplier, paid to the supplier, margin, price without VAT, VAT, calculated price; the price customers pay; profit with the margin really made and the VAT left to pay; a switch auto/manual; the supplier's line with its quantity and hints. A small form for the product's own `pricing`, with the source of each value shown (`shop` / `category` / `product`). The same small form per pack size for its `priceRule` (`ADMIN_PANEL_SKU_PRICE_RULE_AGENT_PROMPT.md`). With the switch on auto the regular price of a pack size stays a field the admin can type in: typing the price shows and saves the margin, typing the margin shows and saves the price ([the brief for the panel](../integration/prompts/admin-panel-regular-price-and-margin.md)).
5. **On the category page**: the same small form for the category's `pricing`, and a switch "goods that are not food".
6. **Merge on the product page**: an action "Merge another product into this one". The admin searches the other product; a confirmation shows both side by side with their pack sizes and says what happens: the pack sizes of the other move here with their pictures, a pack size both have stays as this product has it, the other product is removed with its texts, and it cannot be undone. Then `POST /products/{id}/merge`, and the page is loaded again. Show `duplicates` and `waiting` of the answer in the success message.
7. **What a product lacks**: a warning on the product page from `readiness` of the product answer, never a refusal: the form saves and activates whatever is missing. Each entry of `missing` links to the field that fills it and can be waived with a confirmation ("does not apply to this product"); `waived` entries are shown as such and can be taken back; `warnings` are listed more quietly. When `held` is true, say that customers cannot buy the product until it is complete. In the product list, a mark on incomplete products and a filter (`incomplete=true`). The prompt for the panel is in `docs/integration/prompts/admin-panel-product-readiness.md`.

Buying prices, margins and supplier lines must not be shown to roles without `catalog.read`.

## Limits

- **The name is the key.** A renamed product is offered for confirmation when it resembles a line that disappeared in the same file; otherwise it becomes a new draft and the old pack size goes to stock 0. The admin then deletes the draft and uses "same product" on the review list, or keeps both.
- **Categories.** The file has none. New drafts go to "Unsorted"; the admin sorts them in the panel or with the [catalogue import](catalogue-import-export.md).
- **Goods sold by weight** are 1 kg packs with whole kilograms in stock. Packs of 250 g or 500 g cut from them cannot be kept in step by the file: they are separate rows without price and quantity.
- **Prices move with the supplier's average.** A buying price that changes by a fraction of a cent can move a calculated price by a cent from one day to the next.
- **A product has one VAT rate.** If the pack sizes of one product come with different rates in the file, the first decides and the others get the note `vat_differs`.
- **Profit per order** (delivery, packaging and payment fees against the buying prices) is in [order-profit.md](order-profit.md).

## Starting from zero

`npm run db:clear-retail` lists what would be deleted and deletes nothing. `npm run db:clear-retail -- --confirm=<database name>` deletes the retail test data: products, categories, their images and histories, supplier lines, carts, wishlists, customers, orders, invoices, payments, refunds, returns, problem reports, reviews, discount codes, referrals, coins and notifications. Article, order and invoice numbers start again. The wholesale catalogue, quotations, admin accounts, roles, settings, legal documents, banners, blog and FAQ are not touched. It makes no backup.

After the cleanup, run `npm run db:indexes` once, then upload the supplier's file.

## Uploading from the terminal

The upload also works without the panel:

- `npm run supply:import -- "path/to/file.csv"` shows what the upload would do and writes nothing.
- `npm run supply:import -- "path/to/file.csv" --apply` does it.

`--admin=<email>` names the admin the upload is recorded for, which is needed only when there is more than one admin account. `--allow-missing` confirms a file that lacks more than half of the supplier's products of the shop. The rules are those of the upload in the panel.

Products that are the same article can be merged from a list:

- `npm run supply:merge -- "path/to/pairs.csv"` shows what each merge would do and writes nothing.
- `npm run supply:merge -- "path/to/pairs.csv" --apply` does it.

The CSV has the columns `keep` and `remove`: the URL names (`slug_en`) of the product that stays and of the one merged into it. Other columns are ignored. A pair that cannot be merged is reported and left as it is.

## Code map

<!-- docs:files src/modules/supply -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/supply/admin-supply.controller.ts` | Controller | The buying centre's file. |
| `src/modules/supply/supplier-item.schema.ts` | Schema | review. |
| `src/modules/supply/supplier-name.spec.ts` | Unit tests | 14 tests |
| `src/modules/supply/supplier-name.ts` | Rules and helpers | The buying centre describes a product in one line, "AB. |
| `src/modules/supply/supply-stock.spec.ts` | Unit tests | 6 tests |
| `src/modules/supply/supply-stock.ts` | Rules and helpers | How many units the shop offers of what the supplier reports. |
| `src/modules/supply/supply.module.ts` | Module | The buying centre's file as the source of the retail catalogue. |
| `src/modules/supply/supply.service.ts` | Service | The buying centre's file is the source of the retail catalogue. |
| `src/modules/supply/dto/supply.dto.ts` | Requests | The rows of the supplier's CSV, as the panel read them. |

<!-- docs:end -->
