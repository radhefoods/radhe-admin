# Supplier import and pricing

The buying centre's daily CSV is the source of the retail catalogue: an upload creates products as drafts, keeps their stock and their buying prices in step, and lists where the supplier's price changed. It never changes a selling price of a product the shop has: the price rule calculates a price when the admin asks for it. Everything here is admin-only; no customer endpoint answers a buying price, a margin or a supplier's line.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-11-10; a price rule per pack size since 2026-11-11; the supplier's article number as the key of a line, no selling price written by an upload, and the list of the supplier's price changes since 2027-01-01; pack sizes that follow an article the supplier changed, and the matches the owner decided, since 2027-01-01; only what the supplier has in stock listed, a pack size read anywhere in a name, articles without a size, multipacks, ounces and pounds, a buying price typed for a row without one, the articles that are back in stock, and the lists of an upload that are marked as completed by hand, since 2027-01-02 |
| **Code** | `src/modules/supply`; prices in `src/modules/catalog/products/cost-pricing.ts` and `src/modules/catalog/products/product-bulk.service.ts`; the check before a product is sold in `src/modules/catalog/products/product-readiness.ts` |
| **Collections** | `supplierItems`, `supplierImports`, `supplierImportBackups`, `supplierPriceChanges`, `supplierImportTasks`; the setting `supply`; `cost`, `priceMode`, `priceRule` and `supplierSku` on pack sizes, `pricing` on products and categories |
| **Permissions** | `catalog.read`, `catalog.manage` |
| **Admin panel** | In progress: settings, pricing and merge are built; the section "Supplier CSV Import" (upload, preview, stock of missing pack sizes, review list, taking an upload back) and the screen "Supplier Price Changes" ([the brief](../integration/prompts/admin-panel-supplier-csv-import-2027-01-01.md)); the pack-size change and two notes in the preview ([the follow-up](../integration/prompts/admin-panel-supplier-changed-articles-2027-01-01.md)); the tabs "New Products", "Back in Stock", "Missing Products" and "Missing Buying Price", the stock filter and "Mark as Completed" ([the brief of 2027-01-02](../integration/prompts/admin-panel-supplier-import-tabs-2027-01-02.md)) |
| **Tests** | `test/supply.e2e-spec.ts`, `test/supply-tabs.e2e-spec.ts`, `test/supply-succession.e2e-spec.ts`, `test/supply-merge.e2e-spec.ts`, `test/sku-price-rule.e2e-spec.ts`, `test/price-rule-migration.e2e-spec.ts`, `test/product-readiness.e2e-spec.ts`, `src/modules/supply/supplier-name.spec.ts`, `src/modules/supply/supplier-row.spec.ts`, `src/modules/supply/supplier-price-change.spec.ts`, `src/modules/supply/supplier-decisions.spec.ts`, `src/modules/supply/supply-stock.spec.ts`, `src/modules/catalog/products/cost-pricing.spec.ts`, `src/modules/catalog/products/price-rule-migration.spec.ts` |

- [What an upload does](#what-an-upload-does)
- [Stock](#stock)
- [Pack sizes the file lacks](#pack-sizes-the-file-lacks)
- [What an upload lists](#what-an-upload-lists)
- [Rows without a buying price](#rows-without-a-buying-price)
- [The lists of an upload](#the-lists-of-an-upload)
- [Barcodes](#barcodes)
- [Supplier price changes](#supplier-price-changes)
- [An article that changes](#an-article-that-changes)
- [Prices](#prices)
- [Lines that wait for a person](#lines-that-wait-for-a-person)
- [API](#api)
- [Taking an upload back](#taking-an-upload-back)
- [The first upload with article numbers](#the-first-upload-with-article-numbers)
- [The same article twice](#the-same-article-twice)
- [Before a product is sold](#before-a-product-is-sold)
- [Prices and costs on other endpoints](#prices-and-costs-on-other-endpoints)
- [Admin panel](#admin-panel)
- [Limits](#limits)
- [Starting from zero](#starting-from-zero)
- [Uploading from the terminal](#uploading-from-the-terminal)

## What an upload does

The file (`namaste_stock_<date>.csv`) has thirteen columns. The import reads seven of them, whatever the case of their names:

| Column | What it is |
| --- | --- |
| `sku` | the supplier's article number (`ID7547`): **the key of a line**. Required in every row |
| `product` | the name of the article. Required. A leading `[sku]` is taken off |
| `on_hand` | the quantity the supplier has. Required |
| `unit` | `Units`, `kg` or a pack description |
| `cost_eur` | the buying price without VAT |
| `vat_rate_pct` | the VAT rate of the supplier (`7.0`, `19.0`) |
| `barcode` | optional ([Barcodes](#barcodes)) |

**Not read, not validated and not stored:** `category` (the categories of the shop are the admin's alone), `next_expiry` (expiry dates have no effect on stock, availability or sale), `unit_price_eur` (the shop calculates its own prices), `product_id`, `vat_on_cost_eur` and `cost_incl_vat_eur`.

**Only this format is taken.** A file without the column `sku`, `product` or `on_hand` (the file of before 2027-01-01, which had `Cost`, `Name`, `Quantity On Hand`, `Sales Taxes` and `Unit of Measure`) is refused as a whole with `400 SUPPLY_FILE_FORMAT` and `details: { missingColumns, requiredColumns }`, by the preview and by the import.

**A line is recognised by its SKU**, and by nothing else. Upper and lower case and spaces around it do not matter (`id7547` is `ID7547`); at most 64 characters. The supplier may rename an article as often as it likes: under the same SKU it stays the same pack size of the same product. The article number of the shop (`RF-00001`, `sku` of a pack size) is not touched by any of this: it stays the number on orders, invoices, URLs and in the spreadsheet. The supplier's number is kept beside it, as `supplierSku` on the pack size and on the line.

| The row … | … does this |
| --- | --- |
| has the SKU of a pack size the shop has | sets its stock and buying price; gives it the barcode of the row if it has none; **never changes its selling price or its sale price**, whatever its price mode. Where the supplier's price differs from the file before, the pack size is added to the list of [supplier price changes](#supplier-price-changes). The line remembers the new name; the product keeps its own. Where the name now states another size, the pack size takes it ([An article that changes](#an-article-that-changes)) |
| has a new SKU and is complete (nothing unclear about its pack, buying price, VAT) | becomes a pack size of a **draft** product; rows with the same brand and title are one product |
| has a new SKU and is incomplete | is kept in the review list with the reason |
| has a new SKU but resembles a line **of the same brand** that just disappeared from the file | is kept in the review list as a possible rename, so that no second product appears. The article of another brand is a new product, whatever the words |
| has a new SKU the owner decided to be a pack size the shop has | takes the line of that pack size over: no new product and no second pack size ([the matches that were decided](#the-matches-decided-on-2027-01-01)) |
| has a new SKU and the name of a line from the files of before, which had no SKU | takes that line over, with its pack size ([the first upload](#the-first-upload-with-article-numbers)) |
| has the SKU of another row of the same file | **none** of these rows is read (`skipped`, `duplicate_sku`); the other rows are imported as always |
| has no SKU, no name, or a quantity that is not a number | is reported as an error and skipped |

And one case that is not a row: **a pack size of the shop whose SKU is not in the file** gets the stock the admin types for it, and nothing is written before every one of them has an answer ([Pack sizes the file lacks](#pack-sizes-the-file-lacks)).

**Rows with the same SKU.** The report names every such SKU with its row numbers (`duplicates: [{ supplierSku, rows }]`, and each of the rows with `action: "skipped"` and `duplicateRows`). Neither the first nor the last of them is used, and the pack size of that SKU keeps its stock, buying price and price: it is not asked about as missing either, because the file says something about it that cannot be read. The admin corrects the file and uploads it again.

An upload never publishes anything: new products are drafts in the hidden category **Unsorted** (`unsorted`), created on the first upload. It never changes what the admin wrote on a product: name, texts, images, category, URLs, VAT rate, status, and no price customers pay: regular price, sale price and discounts are the admin's decisions alone. It deletes nothing, and it touches no order and no invoice.

How a name is read, with `AB: 100g Black Pepper Powder` as the example:

- **Brand**: the text before the colon (`AB`). The settings map abbreviations and other spellings to brand names (`AB` → `AliBaba`, `Britania` → `Britannia`), used for products created from then on. Lines whose prefixes stand for the same brand are one product.
- **Pack size**: the size the name states (`100g`). Known units: g, kg, ml, l, pieces (`pcs`, `stk`, `st`, `piece`), and since 2027-01-02 ounces, pounds and fluid ounces.
  - **Where.** Right after the brand as a rule, and since 2027-01-02 anywhere in the name: in its middle (`Tsingtao: Glass 330ml Bier`) or at its end (`Barley (JAV) - 200g`, `Dadi Chicken Cubes (48 Pcs)`). The size right after the brand counts where a name states more (`350g Frozen Chappati (10pcs)` is 350 g). A name that states several different sizes and none of them first is not decided by the import: the line waits with `size_ambiguous` (`Idli Stand For 3 ltr Cooker (12 piece)`).
  - **No size.** A name that states none is an article sold as it is: a piece, an accessory, a decoration, a household item (`Bakul: Topi`, `Ganesh Photo Frame (14 x 18 cm)`). **Nothing is made up for it**: no weight and no volume. The line keeps `packSize: null`, and the product it becomes is sold by the piece: its pack in the catalogue is `1 pcs`, because every pack size of the shop has one (orders, invoices and the shop show it). The row has the note `sold_by_piece`. Centimetres, inches and numbers of a model are not pack sizes.
  - **Multipacks.** Several packs in one keep the words of the supplier: the name and the title of the line say `5x70ml Eis Mango` as the file does, nothing is split or rewritten. The pack size of the shop is the content of all packs together, which is what the customer gets: `5x70ml` is 350 ml, `(5x140g)` is 700 g, `(100g x 4)` is 400 g, `180gx6` is 1080 g. The row has the note `multipack_total` and `statedSize` with the words of the supplier. Where the name does not say what is in the packs, the line waits with `multipack`: `(5er pack) 70g` can be 70 g each or 70 g in all, and the file uses both. Measures are no multipack (`21×24 cm`, `2xHot`).
  - **Ounces and pounds.** `oz` is a weight: 1 oz = 28.3495 g. `lb` / `lbs`: 1 lb = 453.592 g. `fl oz` (also `fl. oz`, `floz`) is the US fluid ounce, a volume: 1 fl oz = 29.5735 ml. A plain `oz` is never taken for a volume. The result is rounded to whole grams or millilitres: `8oz` is 227 g, `12 oz` 340 g, `2lb` 907 g, `8 fl oz` 237 ml. The row has the note `size_converted`, and `statedSize` says what the supplier wrote.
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

## Pack sizes the file lacks

A pack size whose SKU is not in the file is never set to zero and never left as it is without a word: the admin says, for each of them, what its stock is from now on.

- **Who is asked about.** Every line that belongs to a pack size of the shop and is not in the file: by its SKU, or, for a line of the files of before that no row took over, at all. Every upload asks again, also for pack sizes that were missing the day before: nothing is remembered between uploads.
- **The preview** lists them as rows with `action: "missing"`, each with `itemId`, `supplierSku`, `name`, `sku`, `currentStock` (what the pack size has now), `previousSupplierStock` (the quantity the supplier stated in the last file that had the line, as stated: it can be 0 or below) and `enteredStock` (what was typed, or null). They are always listed, whatever the supplier had ([What an upload lists](#what-an-upload-lists)). `summary.missing` counts them, `summary.missingUnanswered` those without an answer.
- **The answers** travel with the rows: `missingStock: [{ itemId, quantity }]`, `quantity` a whole number from 0 to 1,000,000. Sent to the preview, they show what would change (`changes.stock` as before → after); sent to the import, they are written.
- **The import refuses** with `409 SUPPLY_MISSING_STOCK_REQUIRED` and `details: { missing, unanswered, itemIds }` (the first 100 lines without an answer) as long as one is unanswered. Nothing of the file is written then: no stock, no price, no new product.
- **What is written** is exactly the number typed: 5 gives 5, 0 gives 0. The safety buffer is not taken off, because this is the admin's own count. The same number as the current stock changes nothing. The stock history says `import` with the note "Not in the supplier's file: stock set by the admin".
- **What is not missing.** An article that is in the file with no stock is not missing: the file says something about it, its stock goes to 0 as for any row, and it comes back by itself when the supplier has it again. An article the supplier renamed is not missing either: it is followed by its SKU, and by the name or the owner's decision for the lines of before 2027-01-01.
- **Nothing else changes** on such a pack size: it is not deleted and not switched off, and its buying price, price, barcode, pictures, category and history stay. The line records since when it is missing (`missingSince`); when its SKU is in a file again, the file sets its stock as for any other.

`summary.manyMissing` is true when the shop has 20 or more pack sizes from the supplier and more than half of them are missing: that is more likely the wrong file than the truth, and worth a warning before the admin types hundreds of numbers. It refuses nothing.

## What an upload lists

Since 2027-01-02 the report of the preview and of the import lists **only articles the supplier has in stock**: rows with a quantity above zero. Most of the file is articles the supplier does not have at the moment (2,930 of the 5,591 rows of `namaste_stock_2027-01-01.csv`), and there is nothing to do about them on the day of the upload.

- **It is a filter of the list, and of nothing else.** Every row is read and written as before: a pack size of the shop whose article the supplier has none of goes to stock 0, its buying price is brought up to date, an article the shop does not know yet becomes a draft with no stock or waits in the review list. Nothing is deleted, unpublished or skipped because it is not listed.
- **What is counted instead.** `summary.inStock`: rows with a quantity above zero. `summary.hidden`: rows that have something to say and are not listed. `summary.soldOut`: pack sizes of the shop among them whose stock goes to 0 with this upload. The other numbers of the summary (`create`, `update`, `review`, …) count all rows, as before.
- **Always listed:** the pack sizes the file lacks (`missing`, [above](#pack-sizes-the-file-lacks)), the rows that are skipped for a SKU that stands twice, and the rows in error. They are not about what the supplier has.
- **Everything, when asked:** `includeOutOfStock: true` in the body lists every row, as before 2027-01-02.
- **On every row:** `supplierStock` (the quantity as the file states it), `inStock`, `cost` (the buying price in cents: the file's, or the one typed) and `statedSize` (the size as the supplier wrote it, `"5x70ml"`, `"12 oz"`; null for an article without one).
- **The review list** has the same filter: `GET /items?inStock=true` leaves out the lines the supplier had no stock of in the last file that had them, and `GET /items/counts` answers `reviewInStock` beside `review`.

**New articles.** A row in stock is marked `isNew: true` when the shop meets the article for the first time: no line has its SKU, and no line of the files of before has its name. `summary.newArticles` counts them. Not new, whatever the name says:

- an article the supplier **renamed**: the SKU is known, the row updates the pack size it belongs to;
- a row that takes a line of before over by its name, or by a decision of the owner (`sku_assigned`, `name_changed`);
- a row with a new SKU that resembles a line of the same brand which just disappeared: it waits as `possible_rename` until a person says whether it is the same article;
- an article the shop knows that **comes into stock**: it was in a file before, it is an update;
- an article the supplier has no stock of: it is not listed at all.

A new article is a draft product when its row is complete, and a line of the review list otherwise; `action` says which.

**Back in stock.** A row is marked `backInStock: true` when the supplier had none of the article in the file before and has it again: the line of its SKU was in the last upload with a quantity of 0, and the row of today has more than 0. The row carries `previousSupplierStock` (the quantity of the file before) beside `supplierStock` (the quantity of today) and `cost`; `summary.backInStock` counts them.

- **By the supplier SKU**, as every row is recognised. For the first upload with SKUs, the line of before that a row takes over by its name or by the owner's decision counts, with the quantity the old file stated.
- **Never a new product.** An article that is back is one the shop has met: `backInStock` and `isNew` are never on the same row. It is the pack size it was, or the line of the review list it was; `action` says which.
- **0, and what the supplier writes for less.** The file now and then states a quantity below 0 for an article it has none of (`-3`). That is no stock either, and such an article counts as back when it has some again; `previousSupplierStock` shows the number as the file stated it.
- **Only a change from none to some.** An article that had stock before and has more or less now is not listed here; nor is one that is still at 0.
- **The file before has to have said it.** A line the last upload lacked (a missing product) says nothing about that day: when it comes back with stock, it is an update and not "back in stock".
- **Always listed**, also when nothing of the pack size changes: with a safety buffer of 5, an article that goes from 0 to 3 leaves the stock of the shop at 0, and is still worth knowing about.
- The stock of the shop is set as for every row (`changes.stock`); nothing else happens to the product, and it is not published or changed in any other way.

With `namaste_stock_2027-01-01.csv` in a test shop built from the file of before: 2,661 of 5,591 rows in stock; 2,725 rows listed instead of 5,655 (2,452 updates, 132 new pack sizes, 68 unchanged with a note, 9 that wait, 64 missing); 130 new articles, 241 articles back in stock (202 from a quantity of 0, 39 from one below 0), 2 rows in stock without a buying price, 168 pack sizes that sell out.

## Rows without a buying price

A row whose `cost_eur` is empty or 0 states no buying price. Before 2027-01-02 such a row waited in the review list (`no_cost`) or, for a pack size of the shop, left the buying price as it was, without a word in the panel. Now every such row **in stock** is marked, and the admin can type the price:

- **The mark.** `missingCost: true` on the row, with `enteredCost` (the price typed for it, with this upload or an earlier one; null while there is none) and `currentCost` (the buying price its pack size has now; null for a row that is no pack size yet, or for one without a price). `summary.missingCost` counts them, `summary.missingCostUnanswered` those nobody typed a price for.
- **The price typed** travels with the rows: `buyingPrices: [{ supplierSku, cost }]`, `cost` in cents without VAT, above 0, with up to four decimals. Sent to the preview it shows what would happen (the row has the note `cost_entered`, and a row that only lacked its price becomes `create`); sent to the import it is written.
- **What it does.** It is the buying price of that row: a new article becomes a draft product with it, and a pack size of the shop gets it as its buying price (`changes.cost`). The selling price of a pack size the shop has does not move. The price is also kept with the line (`overrides.cost`), so that the next file that states none finds it: the row is then still marked `missingCost`, with `enteredCost` filled.
- **The file counts.** A price sent for a row whose file states one is ignored.
- **Nothing is held up.** A row without a price and without an answer is imported as before: the pack size keeps the buying price it has, a new article waits in the review list with `no_cost`. The import is refused only for pack sizes the file lacks.
- Rows without a buying price that are **not in stock** are not marked and not listed: they wait, and are asked about on the day the supplier has the article.

## The lists of an upload

An upload that is confirmed keeps four lists of what it found, for the admin to work through afterwards (`supplierImportTasks`). They work exactly as the [supplier price changes](#supplier-price-changes), which are the fifth such list: every entry starts as `pending`, the admin marks it `completed` once it is dealt with, and `pending` again if needed.

| Kind | What it is | What an entry holds |
| --- | --- | --- |
| `new_product` | an article in stock that the shop met for the first time with this upload (`isNew`) | the supplier's name and SKU, `supplierStock` (the quantity of this file), `cost` (the buying price; null when the file stated none and none was typed) |
| `back_in_stock` | an article the shop knows that the supplier had none of in the file before and has again (`backInStock`) | the supplier's name and SKU, `previousSupplierStock` (the quantity of the file before, 0 or below), `supplierStock` (the quantity of this file), `cost` (the buying price) |
| `missing_product` | a pack size of the shop whose line this file lacked | the supplier's name and SKU, `supplierStock` (the quantity of the last file that had the line), `shopStock` (the stock before the upload), `enteredStock` (what the admin typed) |
| `missing_buying_price` | an article in stock for which this file stated no buying price (`missingCost`) | the supplier's name and SKU, `supplierStock`, `cost` (the price typed with the upload; null when none was) |

- **Status.** Setting a status writes the status, the time and the admin, and nothing else: no stock and no price of any product is read or written. The shop never sets a status by itself, also not when the admin edits the product, types a buying price later or resolves the line: a product that is not dealt with is never marked as completed for the admin.
- **Kept.** The entries and their statuses stay with their upload: they are there after a refresh, and when the upload is opened again from the history, which shows for each upload how many entries wait and how many are done (`tasks: { pending, completed }`). `GET /tasks` answers the counts of the kind and the upload asked for.
- **Where the product is.** An entry names the product to open when there is one: `productId`, `variantId`, `productName`, `sku`, `packSize`, with its stock and buying price of now (`currentStock`, `currentCost`). This follows the line: a new article that waited in the review list and was made a product later shows that product. `lineState` says whether the line still waits (`review`).
- **An article can be in two lists**: new and without a buying price, or back in stock and without a buying price. Never new and back in stock.
- **History.** Entries are never merged or changed. They are removed only when the upload that found them is [taken back](#taking-an-upload-back).
- **The lines that wait** (`review`) are not a list of this kind: the review list has its own way of being dealt with, a line leaves it when the admin decides what it is.

The stock of a missing pack size and a buying price are typed **before** the upload is confirmed, in the preview: the upload refuses while a missing pack size has no stock. The lists are what remains to be looked at afterwards.

## Barcodes

The barcode of a pack size is `gtin` (8, 12, 13 or 14 digits, unique in the shop). It is optional everywhere: a row without a barcode, or with one that cannot be used, creates and updates its pack size like any other.

| The pack size … | The row states … | Result |
| --- | --- | --- |
| has a barcode | anything | **the barcode of the shop stays**, also when the supplier states another one (note `barcode_differs`) |
| has none | a valid barcode that no other pack size has | the pack size takes it (`changes.gtin`) |
| has none | nothing | stays empty |
| has none | something that is not a barcode (`No Barcode`, a wrong length, a wrong check digit) | stays empty (note `barcode_invalid`) |
| has none | a barcode that two rows of the file state | stays empty for both (note `barcode_shared`) |
| has none | a barcode another pack size of the shop has | stays empty (note `barcode_taken`) |

Valid means: 8, 12, 13 or 14 digits with the right check digit (GS1). The line keeps the cell as the supplier wrote it (`barcode` of a line), so that the admin sees what was stated. `summary.barcodeChanges` counts the pack sizes that take a barcode.

## Supplier price changes

Since 2027-01-01 the supplier's file changes what a pack size **costs** and nothing of what it **sells for**. Where the supplier's price moved, the upload says so in a list, and the admin goes through it: open the product, decide about regular price, sale price, discount and rule, save, come back, mark the entry as completed.

- **What is compared.** The supplier's price of a row (`cost_eur`, without VAT) with the price the same SKU had in the file before. "The file before" is the last file in which that SKU stood, as it is kept on the line; for a line of the files of before 2027-01-01, the first upload compares by the name it takes the line over with. A line that stated no price before is compared with the buying price its pack size has.
- **What counts as a change.** A difference in whole cents. The file states two decimals; the files of before stated averages with many (`0.6622580645161291`), and a file that only rounds those is no change. A price that appears for the first time is no change either: a new pack size, or one that had no buying price.
- **Which pack sizes.** Only pack sizes of the shop: a row that waits in the review list has no product to open. Rows that are skipped or in error are not compared.
- **What an entry holds** (`supplierPriceChanges`): the upload that found it, the supplier's SKU and name at that time, product and pack size, the old and the new supplier's price in cents, and `status`.
- **Status.** `pending` from the start; the admin sets `completed`, and `pending` again if needed. Setting a status writes the status, the time and the admin, and nothing else: no price of any product is read or written. The shop never sets a status by itself, also not when the admin changes a price of the product.
- **History.** Every change is an entry of its own and stays: a price that goes from 1.38 to 1.50 and a week later to 1.40 is two entries, each with its own status. Entries are never merged, changed or removed, with one exception: when the upload that found them is [taken back](#taking-an-upload-back), its entries go with it, because the supplier's prices are then what they were, and the next upload finds the changes again.
- **A decision in the review list** ("same product", `resolve` with `same`) writes the buying price of the line to the pack size it is linked to; when that differs to the cent, it is listed too, with `importId: null`.

The preview shows what an upload would add: a row carries `supplierPriceChange: [before, after]`, and `summary.supplierPriceChanges` counts them.

**The first upload with SKUs** compares with the last file of the old format, whatever its date. With the two files of the owner (the old one and `namaste_stock_2027-01-01.csv`) that was 479 pack sizes in a test shop built from the old file; every one of them starts as `pending`.

## An article that changes

The supplier renames articles, corrects spellings and changes packs. What the shop does with it depends on whether the article keeps its SKU.

**Under the same SKU.**

- **Another name**: the line remembers it, and the product keeps the name the admin gave it.
- **Another size in the name** ("KNORR: 50g Chicken Noodles" becomes "KNORR: 45g Chicken Noodles"): the pack size of the shop takes the new size. It does so when all of this holds: the pack of the shop is the one the supplier's name stated until now (a size the admin set by hand is the admin's, and stays); the new size is read from its usual place in the name, without any doubt (no multipack, no guess, not sold by the kilogram); it is of the same kind (weight, volume or pieces); no other pack size of the product has it. Otherwise nothing changes and the row has the note `size_differs`.
- **What a new size changes**: the pack (`packSize`), the address of the pack size (`…-50g` becomes `…-45g`) and, with them, the unit price the shop shows. **What it does not change**: the product and the pack size themselves (their ids), the article number of the shop, the regular price, sale price and discounts, the pictures, the texts, the stock and price histories. Orders keep what was bought, as they always do.
- **In the report**: `changes.packSize` as `["50 g", "45 g"]`, the note `size_replaced`, and `summary.sizeChanges`. The preview shows it before anything is written.

**Under a new SKU.** The shop has never seen the number, so only the name can say what the row is.

- **The same name** as a line of the files of before: that line, with the note `sku_assigned` ([the first upload](#the-first-upload-with-article-numbers)).
- **A similar name of the same brand and pack size**, while that line is gone from the file: the row waits in the review list as `possible_rename`, and a person says whether it is the same pack size. Two brands sell different goods under the same words ("Heera: 25g Yellow Food Colour", "KRG: 25g Food Colour Yellow"): a row of **another brand** is never offered as a rename. It becomes a new product.
- **Another size of an article the shop has**: a further pack size of that product, as always. It does not replace a size that is gone from the file: on the day a 1 kg pack is new and the 100 g pack is out of the file, the two are two packs, and the import cannot tell that case from a changed pack. Where the supplier gives a changed pack a new SKU, the admin decides.

### The matches decided on 2027-01-01

The first file with SKUs (`namaste_stock_2027-01-01.csv`) left 76 pack sizes of the shop without a row of their name. The owner looked at them with the two files side by side and decided the following eighteen; the rest are articles the supplier no longer lists (41 of them from Heera, all with stock 0) or cases left for the review list. The decisions are in `src/modules/supply/supplier-decisions.ts`. Each is read once: when a file brings the SKU for the first time while the line of before is still known by its name. From then on the pack size carries the SKU.

| SKU | Name in the files of before | Name in the file of 2027-01-01 | What happens |
| --- | --- | --- | --- |
| ID3853 | Annam: 1kg Red Raw Rice Unpolished | … Unpolished (Peacock) | linked |
| ID12005 | Daawat: 10kg Pooni Boiled Rice | Daawat: 10kg Ponni Boiled Rice | linked |
| ID13614 | Daily Delight: 350g Fruit Rich Plum | … Fruit Rich Plum cake | linked |
| ID13615 | Daily Delight: 700g Fruit Rich Plum | … Fruit Rich Plum Cake | linked |
| ID11916 | TRS: 2kg Cow Peas Red | TRS: 2kg Cow Peas Red (Adzuki) | linked |
| ID12455 | GRB: 500g Canned Rasogolla | GRB: 500g Canned Rasgulla | linked |
| ID12018 | KNORR: 270g Chatt Patta Noodles Family Pack | KNORR: 270g(6er pack) Chatt Patta Noodles | linked |
| ID13657 | Heera: 50g Cardamoms Black | Heera: 50g Black Cardamom | linked |
| ID13658 | Heera: 400g Supari Cut | Heera: 400g Singapuri Supari cut no.1 | linked |
| ID13320 | KRG: 100g Fatkadi Alum | KRG: 100g Fatakadi Alum Slab | linked (not the alum bar of Heera, which is another product) |
| ID11047 | KNORR: 50g Chicken Noodles | KNORR: 45g Chicken Noodles | linked, 50 g becomes 45 g |
| ID7550 | Wai Wai: 70g Instant Chicken Noodles | Wai Wai: 75g Instant Chicken Noodles | linked, 70 g becomes 75 g |
| ID13280 | Tata: 450g Tea Gold | Tata: 500g Tea Gold | linked, 450 g becomes 500 g |
| ID5975 | MTR: 300g Paneer Tikka Masala RTE | MTR: 280g Paneer Tikka Masala RTE | linked, 300 g becomes 280 g |
| ID6414 | Patak: 250g Garlic Pickle | Patak: 300g Garlic Pickle | linked, 250 g becomes 300 g |
| ID5095 | Annam: 400ml Deepam Oil | Annam: 500ml Deepam Oil | linked, 400 ml becomes 500 ml |
| ID11890 | Kozhikodens: 350g Malabar Mixture Pet Bottle | Kozhikodens: 400g Malabar Mixture Pet Bottle | linked, 350 g becomes 400 g |
| ID6511 | Dabur: 180ml Amla hair Oil | Dabur: 100ml Amla hair Oil | linked, 180 ml becomes 100 ml |

"Linked" means: the row takes the line of that pack size over, exactly like a row with the same name. The pack size gets the SKU, the stock and the buying price of the row; its ids, its article number, its prices and its history stay. The row has the note `name_changed`.

Left for a person, by the owner's word:

- "Tata: 500g Tea Premium Pouch" (ID13281) waits in the review list as a possible rename of "Tata: 500g Tea Premium Jar".
- "Schani: 400g Tamarind Seedless" is in the file under three SKUs (ID7547, ID12828, ID12902); all three wait as `duplicate_name`.
- "Daily Delight: 400g Kerala Mixture" (ID6867) and "TRS: 500g Tapioca Small" (ID4507) are created as new drafts; "Delicious Delight: 400g Kerala Mixture" and "TRS: 500g Tapioca Medium (Sabudana/ sago)" are asked about as missing.
- The two rows of Asian Choice black tiger shrimp state no size and wait in the review list.

With the two files in a test shop, this leaves 58 pack sizes to be asked about, 174 new pack sizes in 152 new drafts, and 688 rows in the review list.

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

The buying price is the `cost_eur` cell exactly as the file states it, with all its decimals. The buying cost is never below it: with a fulfilment of 0 a buying price of 0.662258 € stays 0.662258 €.

**The VAT of the supplier** is a rate of its own (`costVatRate` on the pack size, hundredths of a percent). An upload sets it from the `vat_rate_pct` cell of the line; the admin can set it on a pack size; without it the rate the product is sold with is used. It changes no price: it says what the supplier is paid and what VAT is left to pay.

**Four levels set the rule**, value by value:

1. the shop, in the settings;
2. a category, for its products and the categories below it (`pricing` on the category);
3. a product (`pricing` on the product);
4. a pack size, which is one article number (`priceRule` on the pack size).

The nearest level that sets a value wins for that value. A product can set its own margin and still follow the shop's fulfilment charge, and so can one pack size of it.

An example with one rice at 7 % VAT, the shop at 10 % and 40 %. The 5 kg bag sets nothing and follows the shop: 8.00 → 8.89 → 14.82 → **15.86**. The 10 kg bag has `priceRule: { "fulfilmentPercent": 12, "marginPercent": 30 }`: 15.00 → 17.05 → 24.36 → **26.07** (by the rule of the shop it would be 29.72). Every pack size follows its product until the admin sets something on it.

**Each pack size has a price mode:**

- `auto`: the regular price is calculated by the rule. It is calculated **again** when the admin changes something the calculation rests on: the rule of the shop, of a category, of the product or of the pack size; the category or the VAT rate of the product; the buying price or the price mode of the pack size, set by hand. Such a change calculates every `auto` pack size it reaches, each by its own rule and **from the buying price it has at that moment**: for a product, all its `auto` pack sizes, also when one pack size was edited. **An upload of the supplier's file is not among these** (since 2027-01-01): it writes the buying price and leaves the price, so a calculated price can stand behind its buying price until the admin brings it up to date. `calculated` in `GET /products/{id}/pricing` says what the rule would give now. Pack sizes created by an upload start in `auto`, with the price their buying price gives.
- `manual`: the price is the admin's. Nothing changes it, a rule of its own included: that rule then only says what the price earns. A pack size becomes `manual` when a regular price is sent without a price mode; sending `priceMode: "auto"` hands it back to the calculation.

**A regular price typed while the price follows the buying price (2026-12-28).** Margin and regular price are the two ends of one calculation, and on a pack size in `auto` the admin may set either:

- a margin (`priceRule.marginPercent`) gives the regular price, as before;
- a regular price sent together with `priceMode: "auto"` gives the margin: the one whose calculation ends at that price, with two decimals. It is stored as the margin of the pack size itself (`priceRule.marginPercent`), and the pack size stays in `auto`: the next calculation uses it.

Only the margin changes. The buying price, the fulfilment charge (its percentage and the buying cost it leads to), the VAT rate of the supplier, the VAT of the product, the rule of the product, the category and the shop, and the other pack sizes of the product stay as they are. The formula is the one above, read backwards (`marginOfPrice` in `cost-pricing.ts`): the VAT is taken out of the price, and the profit is what the net price has more than the buying cost.

An example, the 5 kg bag at a buying price of 9.00 with 10 % fulfilment and 7 % VAT, so a buying cost of 10.00. The admin types 16.05: 1.05 of it is VAT, 15.00 is the net price, and 5.00 of 15.00 is 33.33 %. The pack size now holds `priceRule: { "marginPercent": 33.33 }` and costs 16.05. With a buying price of 12.00 the same margin gives 21.39, the next time the price is calculated.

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
| `multipack` | several packs in one, and the name does not say what is in them (`(5er pack) 70g`: each or in all?) | types the pack size |
| `size_ambiguous` | the name states several different sizes and none right after the brand (`Idli Stand For 3 ltr Cooker (12 piece)`) | types the pack size |
| `weight_mismatch` | the row is counted in kg, the name states another weight | types the pack size the price is for |
| `uom_unknown` | a unit of measure the import does not know | types the pack size |
| `no_cost` | the file states no buying price (0 or empty) | types a buying price, or waits for the file to have one |
| `no_vat` | the file states no VAT rate | types the VAT rate |
| `duplicate_name` | the same name is in the file under several SKUs, and none of them belongs to a pack size yet (one article listed twice, or two articles under one name) | decides for each of the lines: a new product (`new`) or the pack size it is (`same` with `variantId`) |
| `possible_rename` | a similar line of the same brand, with the same pack size, disappeared from the file as this one appeared | decides: the same pack size, or a new product |
| `product_removed` | the admin deleted the product this line belonged to | decides: create it again, or leave it |
| `conflict` | the product of this brand and title has this pack size already | says which pack size the line is |
| `duplicate_listing` | the supplier lists a pack size twice, and the shop follows the other line (`renameOf`) | nothing, or follows this line instead (`resolve` with `same`) |

Gone since 2027-01-02: `no_size` (an article without a size is sold by the piece), `size_guessed` (a size anywhere in the name is read), `size_unit_unsupported` (ounces and pounds are converted). A line that waited for one of them is read by the rules of today: the next file that has it makes it a draft product, and the panel shows it as ready before that.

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
| POST | `/v1/admin/supply/imports/{id}/revert` | Admin: `catalog.manage` | Take the last upload back |
| GET | `/v1/admin/supply/price-changes` | Admin: `catalog.read` | The changes of the supplier's prices |
| PATCH | `/v1/admin/supply/price-changes/{id}` | Admin: `catalog.manage` | Mark a change of the supplier's price as completed or pending |
| GET | `/v1/admin/supply/tasks` | Admin: `catalog.read` | The products of an upload that a person has to look at |
| PATCH | `/v1/admin/supply/tasks/{id}` | Admin: `catalog.manage` | Mark a product of an upload as completed or pending |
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
      "product_id": "7547",
      "sku": "ID7547",
      "product": "AB: 100g Black Pepper Powder",
      "barcode": "4014361560260",
      "category": "…",
      "unit": "Units",
      "on_hand": "13.0",
      "cost_eur": "1.38",
      "vat_rate_pct": "7.0",
      "vat_on_cost_eur": "0.1",
      "cost_incl_vat_eur": "1.48",
      "unit_price_eur": "2.49",
      "next_expiry": ""
    }
  ],
  "fileName": "namaste_stock_2027-01-01.csv",
  "missingStock": [{ "itemId": "6650f1c2a4b3c2d1e0f9a8d9", "quantity": 5 }],
  "buyingPrices": [{ "supplierSku": "ID10993", "cost": 89 }],
  "includeOutOfStock": false
}
```

The panel reads the CSV and sends every row as an object with the column names of the file as keys and the cells as text. All columns may be sent; the ones the import does not read are ignored. At most 20,000 rows. `missingStock` is optional: the stock the admin typed for the pack sizes the file lacks, at most 20,000 entries; an entry for a line that is not missing is ignored. `buyingPrices` is optional: the buying price typed for rows whose file states none ([Rows without a buying price](#rows-without-a-buying-price)), in cents without VAT; an entry for a row whose file states a price is ignored. `includeOutOfStock` is optional: `true` lists the rows of articles the supplier has no stock of too ([What an upload lists](#what-an-upload-lists)).

`400 SUPPLY_FILE_FORMAT` (`details: { missingColumns, requiredColumns }`) for a file without the column `sku`, `product` or `on_hand`.

```json
{
  "summary": {
    "rows": 5591,
    "inStock": 2661,
    "hidden": 2930,
    "soldOut": 168,
    "newArticles": 130,
    "backInStock": 241,
    "missingCost": 2,
    "missingCostUnanswered": 1,
    "create": 120,
    "newProducts": 95,
    "update": 410,
    "unchanged": 4370,
    "review": 681,
    "missing": 84,
    "missingUnanswered": 84,
    "skipped": 2,
    "duplicateSkus": 1,
    "error": 1,
    "adopted": 5376,
    "stockChanges": 390,
    "costChanges": 35,
    "supplierPriceChanges": 31,
    "barcodeChanges": 3900,
    "sizeChanges": 2,
    "manyMissing": false
  },
  "rows": [
    {
      "row": 1,
      "supplierSku": "ID7547",
      "name": "AB: 100g Black Pepper Powder",
      "action": "update",
      "itemId": "6650f1c2a4b3c2d1e0f9a8d1",
      "productId": "6650f1c2a4b3c2d1e0f9a8b1",
      "variantId": "6650f1c2a4b3c2d1e0f9a8c1",
      "sku": "RF-00001",
      "supplierStock": 13,
      "inStock": true,
      "cost": 150,
      "statedSize": "100g",
      "changes": { "stock": [20, 8], "cost": [138, 150], "gtin": [null, "4014361560260"] },
      "problems": [],
      "notes": ["sku_assigned"],
      "hints": [],
      "renameOf": null,
      "supplierPriceChange": [138, 150]
    },
    {
      "row": null,
      "supplierSku": "ID3807",
      "name": "TRS: 100g Hot Madras Curry Pwd",
      "action": "missing",
      "itemId": "6650f1c2a4b3c2d1e0f9a8d9",
      "productId": "6650f1c2a4b3c2d1e0f9a8b2",
      "variantId": "6650f1c2a4b3c2d1e0f9a8c2",
      "sku": "RF-00002",
      "supplierStock": null,
      "inStock": false,
      "cost": null,
      "statedSize": null,
      "changes": { "stock": [34, 5] },
      "problems": [],
      "notes": [],
      "hints": [],
      "renameOf": null,
      "currentStock": 34,
      "enteredStock": 5,
      "previousSupplierStock": 39.74
    }
  ],
  "duplicates": [{ "supplierSku": "ID9001", "rows": [17, 902] }],
  "applied": false,
  "importId": null
}
```

The numbers of this example are made up.

- `action`: `create`, `update`, `unchanged`, `review`, `missing`, `skipped`, `error`. An unchanged row is listed only when it has a note; the others are only counted. Rows of articles the supplier has no stock of are not listed unless `includeOutOfStock` is true ([What an upload lists](#what-an-upload-lists)).
- `supplierStock`, `inStock`, `cost`, `statedSize`: the quantity the file states, whether it is above zero, the buying price of the row in cents, and the size as the supplier wrote it. `supplierStock`, `cost` and `statedSize` are null on a `missing` row, which is not in the file; `cost` is null for a row without a buying price.
- `isNew: true`: an article in stock that the shop meets for the first time. Absent otherwise.
- `backInStock: true`, with `previousSupplierStock`: an article the shop knows that the supplier had none of in the file before and has again ([What an upload lists](#what-an-upload-lists)). Absent otherwise; never together with `isNew`. Such a row is listed also when it is `unchanged` and has no note.
- `missingCost: true`, with `enteredCost` and `currentCost`: a row in stock for which the file states no buying price ([Rows without a buying price](#rows-without-a-buying-price)). Absent otherwise.
- `supplierSku`: the SKU of the row; null for a row without one, and for a missing line of the files of before.
- `sku`: the article number of the shop of the pack size the row belongs to, or null.
- `changes`: what the upload writes to the pack size, as `[before, after]`: `stock`, `cost` (the buying price), `costVatRate`, `gtin`, and `packSize` as the two labels (`["50 g", "45 g"]`) where the pack size takes the new size of the article. `price` only on a `create` row, as `[0, price]`: the price a new pack size starts with. The selling price of a pack size the shop has is never among them.
- `supplierPriceChange`: `[before, after]` in whole cents, on a row whose supplier's price differs from the file before ([Supplier price changes](#supplier-price-changes)); such a row is listed also when nothing else changes. `summary.supplierPriceChanges` counts them.
- `problems`: for `review` the reasons of the [review list](#lines-that-wait-for-a-person); for `skipped` `["duplicate_sku"]`, with `duplicateRows` naming all rows of that SKU; for `error` one sentence: `sku: is required`, `product: is required`, `on_hand: is not a number`, `sku: is longer than 64 characters`.
- `notes` never hold a row up:

| Note | Meaning |
| --- | --- |
| `vat_differs` | the VAT of the file is not the VAT of the product; the product is not changed |
| `no_cost` | the file states no buying price; the last one stays |
| `cost_entered` | the file states no buying price, and the one the admin typed is used |
| `sold_by_piece` | the name states no size: the article is sold as it is, and its pack in the catalogue is 1 piece. On rows that are no pack size of the shop yet |
| `multipack_total` | several packs in one: the pack size is the content of all of them, and the name keeps the words of the supplier (`statedSize`). On rows that are no pack size of the shop yet |
| `size_converted` | the size was stated in ounces, pounds or fluid ounces and is converted to grams or millilitres (`statedSize`). On rows that are no pack size of the shop yet |
| `sku_assigned` | a line of the files of before took this SKU, by its name ([the first upload](#the-first-upload-with-article-numbers)) |
| `name_changed` | a line of the files of before took this SKU although the name is another one: the owner decided that it is the same article ([the matches that were decided](#the-matches-decided-on-2027-01-01)) |
| `size_replaced` | the supplier changed the size of the article, and the pack size of the shop takes it: `changes.packSize` ([An article that changes](#an-article-that-changes)) |
| `barcode_differs`, `barcode_invalid`, `barcode_shared`, `barcode_taken` | why the barcode of the row was not used ([Barcodes](#barcodes)) |
| `size_differs` | the name under this SKU states another pack size than the pack size it belongs to, and the pack size does **not** follow: the admin set its size by hand, the size is not read with certainty, it is of another kind (weight, volume, pieces), or another pack size of the product has it. Stock and buying price are set as always. Worth a look |

- `row` is null for a `missing` line: it is not in the file. Only these rows have `currentStock` and `enteredStock`; `previousSupplierStock` is on these rows and on the rows with `backInStock`.
- `duplicates`: every SKU that is in the file more than once, with its row numbers (the first row of the data is 1).
- `summary.create` counts pack sizes, `summary.newProducts` the products they form; `adopted` the lines of before that took a SKU (by name or by decision); `sizeChanges` the pack sizes that take a new size; `skipped` rows, `duplicateSkus` the SKUs they share; `inStock`, `hidden`, `soldOut`, `newArticles`, `backInStock`, `missingCost` and `missingCostUnanswered` as described in [What an upload lists](#what-an-upload-lists) and [Rows without a buying price](#rows-without-a-buying-price).

### `POST /import`

The same body; writes. Answers the same report with `applied: true` and the `importId`.

`409 SUPPLY_MISSING_STOCK_REQUIRED` (`details: { missing, unanswered, itemIds }`) while a pack size the file lacks has no stock typed for it ([Pack sizes the file lacks](#pack-sizes-the-file-lacks)). `400 SUPPLY_FILE_FORMAT` as in the preview. Rows with errors and skipped rows do not hold the import up: the other rows are written. After the rows, the upload adds the pack sizes whose supplier's price changed to the list of [supplier price changes](#supplier-price-changes), each as `pending`, and keeps the new articles, the articles back in stock, the pack sizes the file lacked and the rows without a buying price as [the lists of the upload](#the-lists-of-an-upload), each as `pending` too.

The switch `allowMissing` and the error `SUPPLY_FILE_INCOMPLETE` of before no longer exist; a request that sends `allowMissing` is refused with `400 VALIDATION_FAILED`.

### `GET /imports`

The last 60 uploads: `{ items: [{ id, fileName, rows, summary, durationMs, admin, createdAt, revertedAt, revertible, tasks }] }`. `revertedAt` is when the upload was taken back, or null; `revertible` is true for the newest upload while it can be taken back; `tasks` is `{ pending, completed }`: how many entries of [the lists of the upload](#the-lists-of-an-upload) wait and how many are done, all four kinds together (the supplier price changes are counted by `GET /price-changes?importId=`).

### `POST /imports/{id}/revert`

Takes the last upload back ([Taking an upload back](#taking-an-upload-back)). No body. Needs `catalog.manage`.

```json
{
  "importId": "6650f1c2a4b3c2d1e0f9a8e1",
  "stock": 390,
  "costs": 35,
  "sizes": 2,
  "priceChangesRemoved": 31,
  "tasksRemoved": 437,
  "lines": 5507,
  "linesKept": 0,
  "linesRemoved": 681
}
```

`stock` and `costs` count the pack sizes whose stock and buying price went back; `sizes` the ones that have the size of before again; `priceChangesRemoved` the entries of the list of supplier price changes that the upload had added; `tasksRemoved` the entries of its lists of new products, products back in stock, missing products and missing buying prices; `lines` the lines of the supplier's file that are as before; `linesKept` the lines left alone because they follow another pack size than before the upload (a draft the upload created from them, or a pack size the admin chose since); `linesRemoved` the waiting lines the upload had met for the first time.

`404 SUPPLY_IMPORT_NOT_FOUND`; `409 SUPPLY_IMPORT_NOT_REVERTIBLE` for an upload that is not the newest, was taken back already, or has nothing kept to go back to.

### `GET /price-changes`

The [supplier price changes](#supplier-price-changes), newest first. Needs `catalog.read`. Query: `status` (`pending` or `completed`; left out: all), `q` (part of the supplier's SKU, of the supplier's name or of the article number of the shop), `importId` (the changes one upload found), `limit` (1 to 100, default 25), `cursor`.

```json
{
  "items": [
    {
      "id": "6650f1c2a4b3c2d1e0f9a8f1",
      "detectedAt": "2027-01-02T06:12:40.000Z",
      "importId": "6650f1c2a4b3c2d1e0f9a8e1",
      "fileName": "namaste_stock_2027-01-02.csv",
      "supplierSku": "ID7547",
      "supplierName": "AB: 100g Black Pepper Powder",
      "productId": "6650f1c2a4b3c2d1e0f9a8b1",
      "variantId": "6650f1c2a4b3c2d1e0f9a8c1",
      "productExists": true,
      "productName": { "en": "AliBaba Black Pepper Powder", "de": "AliBaba Schwarzer Pfeffer gemahlen" },
      "productStatus": "active",
      "sku": "RF-00001",
      "packSize": { "value": 100, "unit": "g", "label": "100 g" },
      "oldCost": 138,
      "newCost": 150,
      "difference": 12,
      "status": "pending",
      "statusChangedAt": null,
      "statusChangedBy": null
    }
  ],
  "nextCursor": null,
  "counts": { "pending": 31, "completed": 412 }
}
```

- `oldCost`, `newCost`: the supplier's price before and after, without VAT, in whole cents; `difference` is the second less the first.
- `productId` and `variantId` say where the admin edits the prices; `productName`, `productStatus`, `sku` and `packSize` are those of the product **now**. `productExists` is false, and `productName`, `productStatus` and `packSize` are null, when the product or the pack size was deleted since; `supplierName` and `sku` are then what was kept with the entry.
- `importId` and `fileName`: the upload that found the change; both null for a decision in the review list.
- `statusChangedAt`, `statusChangedBy` (`{ id, name }`): when and by whom the status was last set; null for an entry nobody has touched.
- `counts`: how many entries are pending and completed in all, whatever the filter.

### `PATCH /price-changes/{id}`

`{ "status": "completed" }` or `{ "status": "pending" }`. Needs `catalog.manage`. Answers the entry. Only the status changes; no other field is taken (`400 VALIDATION_FAILED`), and no price of any product is read or written. `404 SUPPLY_PRICE_CHANGE_NOT_FOUND`.

### `GET /tasks`

[The lists of an upload](#the-lists-of-an-upload), newest first. Needs `catalog.read`. Query: `kind` (`new_product`, `back_in_stock`, `missing_product` or `missing_buying_price`; left out: all), `importId` (the entries of one upload; left out: of all uploads), `status` (`pending` or `completed`; left out: all), `q` (part of the supplier's SKU, of the supplier's name or of the article number of the shop), `limit` (1 to 100, default 25), `cursor`.

```json
{
  "items": [
    {
      "id": "6650f1c2a4b3c2d1e0f9a8f1",
      "kind": "new_product",
      "detectedAt": "2027-01-02T08:12:44.000Z",
      "importId": "6650f1c2a4b3c2d1e0f9a8e1",
      "fileName": "namaste_stock_2027-01-02.csv",
      "itemId": "6650f1c2a4b3c2d1e0f9a8d3",
      "supplierSku": "ID13652",
      "supplierName": "Annam: 50g Phool Makhana",
      "lineState": "linked",
      "productId": "6650f1c2a4b3c2d1e0f9a8b3",
      "variantId": "6650f1c2a4b3c2d1e0f9a8c3",
      "productExists": true,
      "productName": { "en": "Annam Phool Makhana", "de": "Annam Phool Makhana" },
      "productStatus": "draft",
      "sku": "RF-05570",
      "packSize": { "value": 50, "unit": "g", "label": "50 g" },
      "supplierStock": 72,
      "previousSupplierStock": null,
      "cost": 149,
      "shopStock": null,
      "enteredStock": null,
      "currentStock": 67,
      "currentCost": 149,
      "status": "pending",
      "statusChangedAt": null,
      "statusChangedBy": null
    }
  ],
  "nextCursor": null,
  "counts": { "pending": 129, "completed": 1 },
  "byKind": {
    "new_product": { "pending": 129, "completed": 1 },
    "missing_product": { "pending": 64, "completed": 0 },
    "missing_buying_price": { "pending": 2, "completed": 0 },
    "back_in_stock": { "pending": 241, "completed": 0 }
  }
}
```

- `supplierStock`: the supplier's quantity, as stated. Of the upload for `new_product`, `back_in_stock` and `missing_buying_price`; of the last file that had the line for `missing_product`.
- `previousSupplierStock`: only for `back_in_stock`: the supplier's quantity in the file before, 0 or below. Null for the other kinds.
- `cost`: cents without VAT. The buying price of the file for `new_product` and `back_in_stock`; the price typed with the upload for `missing_buying_price`; null when there was none, and always null for `missing_product`.
- `shopStock`, `enteredStock`: only for `missing_product`: the stock of the pack size before the upload, and the stock the admin typed.
- `productId`, `variantId`, `productName`, `productStatus`, `sku`, `packSize`, `currentStock`, `currentCost`: the pack size the line belongs to **now**, with its stock and buying price of now. All null, and `productExists: false`, while the line is no product (it waits in the review list: `lineState: "review"`) or after the product was deleted. `lineState` is null when the line itself is gone.
- `counts`: pending and completed entries of the `kind` asked for (of all kinds when none is), in the upload asked for (in all uploads when none is), whatever `status` and `q` say. `byKind`: the same for each kind.
- `statusChangedAt`, `statusChangedBy` (`{ id, name }`): when and by whom the status was last set; null for an entry nobody has touched.

### `PATCH /tasks/{id}`

`{ "status": "completed" }` or `{ "status": "pending" }`. Needs `catalog.manage`. Answers the entry. Only the status changes; no other field is taken (`400 VALIDATION_FAILED`), and no stock and no price of any product is read or written. `404 SUPPLY_TASK_NOT_FOUND`.

### `GET /items/counts`

```json
{
  "review": 75,
  "reviewInStock": 8,
  "linked": 5583,
  "missing": 64,
  "problems": { "no_cost": 53, "multipack": 9, "conflict": 5 },
  "hints": { "deposit": 69, "frozen": 57, "alcohol": 34, "tobacco": 22 }
}
```

### `GET /items`

Query: `state` (`review`, `linked`, `missing`), `problem` (a problem or a hint), `q` (part of the supplier's name or of the supplier's SKU), `inStock` (`true`: only lines the supplier had in stock in the last file that had them), `limit` (1 to 100, default 25), `cursor`. Newest first. Answers `{ items, nextCursor }`.

```json
{
  "id": "…",
  "supplierSku": "ID1007",
  "barcode": null,
  "name": "Indomie: (5er pack) 70g Chicken Noodles",
  "brand": "Indomie",
  "title": "(5er pack) 70g Chicken Noodles",
  "packSize": null,
  "statedSize": null,
  "soldByPiece": false,
  "inStock": true,
  "unitOfMeasure": "Units",
  "perKilogram": false,
  "cost": 99,
  "quantity": 10,
  "vatRate": 700,
  "state": "review",
  "problems": ["multipack"],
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

`brand`, `title`, `packSize`, `cost` and `vatRate` are what the line says with the admin's additions laid over it. `ready` is true when "new product" would work now. `statedSize` is the size as the supplier wrote it (null for none), `soldByPiece` is true for a line whose name states no size (`packSize` is then `{ "value": 1, "unit": "pcs" }`: the pack its product gets), `inStock` says whether the supplier had the article in the last file that had the line. `supplierSku` is the SKU of the line, null for a line of the files of before that no row has taken over; `barcode` is the barcode cell as the supplier wrote it, valid or not, or null. For a possible rename, `renameOf` is `{ id, name, supplierSku, productId, variantId, sku }` of the line it resembles.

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

- `{ "as": "new" }`: the line becomes a draft product, or a further pack size of the product with the same brand and title. The pack size carries the SKU of the line, and its barcode if it is valid and free. `409 SUPPLIER_ITEM_INCOMPLETE` with `details.problems` while something is missing. A line with `duplicate_name` can be created like this: it is the admin saying that the name under this SKU is an article of its own.
- `{ "as": "same" }`: the line is a pack size the shop has already, renamed by the supplier. Without `variantId`, the pack size of `renameOf`; with it, any pack size. Stock and buying price of the line are written at once (never the selling price; a buying price that changes to the cent is added to the [supplier price changes](#supplier-price-changes)), the pack size carries the SKU of the line from then on, and takes its barcode if it has none and the one of the line is valid and free. The product keeps its name, URL and everything else. The name the pack size had before is forgotten if the supplier's file no longer has it; if the file still has it, that line waits as `duplicate_listing` from then on.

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

`PUT` takes this body (`brands` may be left out to keep the list) and answers `{ settings, repriced }`: when one of the two values of `pricing` changed, every calculated price is calculated again at once, from the buying prices as they are now, and `repriced` is how many changed. Saved with the rule as it was (another safety buffer, other brands, the switch), no price is calculated and `repriced` is 0. Both values of `pricing` are required, from 0 to 99.99 with two decimals.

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
        "supplierSku": "ID7547",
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

## Taking an upload back

Every upload keeps what it changed, as it was before: stock, buying price, its VAT rate, barcode, supplier SKU and pack of every pack size it wrote to, and the lines of the supplier's file it touched (`supplierImportBackups`). Only the newest upload is kept this way; the next upload replaces it.

`POST /imports/{id}/revert` puts it back:

- **Stock** goes back by what the upload changed, not to the old number: what was sold since stays sold. An upload that took a pack size from 20 to 75 and is taken back after two sales leaves 18. Never below 0. The stock history says `adjustment` with the note "Supplier's file taken back".
- **Selling prices** were not changed by the upload and are not touched now.
- **The entries of the list of supplier price changes** that this upload added are removed, whatever their status: the supplier's prices are what they were before, and the next upload finds the changes again.
- **The lists of the upload** (new products, products back in stock, missing products, missing buying prices) are removed with it, whatever their status. The lines have the quantities of the file before again, so the next upload finds what is back in stock again.
- **Buying price, its VAT rate, barcode and supplier SKU** go back to what they were, each only if it is still what the upload made it: a value the admin changed since is the admin's and stays.
- **A pack size that took a new size** has the size of before again, with the address that names it, if it still has the size the upload gave it.
- **The lines** are as before the upload, with the names, quantities and missing marks they had. A line that follows another pack size than before the upload is left alone: one the upload made a draft of, or one the admin linked since.
- **Products the upload created** stay as drafts, with their lines: removing them is the admin's decision, and the next file finds them by their SKUs without creating anything twice. Waiting lines the upload met for the first time are removed, unless the admin has filled something in on them; the next file brings them back.
- **Once, and only the newest upload.** `revertedAt` marks it in the list; it cannot be taken back a second time, and an older upload cannot be taken back at all. For more than that there is the backup of the database.

## The first upload with article numbers

Until 2027-01-01 the file had no SKU and a line was recognised by its name. No conversion runs for this and nothing has to be prepared: the first upload of the new file does it, row by row, and the preview shows it before anything is written.

- **A row whose SKU the shop does not know** looks for a line of before with the same name (upper and lower case, spaces and punctuation aside). If there is one, the row takes it over: the line gets the SKU, its pack size gets `supplierSku`, and the row is handled as the update it is. The row has the note `sku_assigned`, and `summary.adopted` counts them. Product, article number of the shop, URL, texts, pictures, category, price mode and histories are untouched.
- **A name that several such rows carry** is taken over by none of them: each waits in the review list with `duplicate_name`, and the line of before is asked about as missing. The admin says which SKU the pack size follows (`resolve` with `same` and its `variantId`) and what the other one is.
- **A line of before that no row has the name of** (an article the supplier renamed or dropped since the last file of the old format) is asked about as missing, like every pack size the file lacks. If a row with a new SKU resembles it and is of the same brand, that row waits as `possible_rename`, and "same product" joins the two. For eighteen articles of the file of 2027-01-01 the owner decided it beforehand ([the matches that were decided](#the-matches-decided-on-2027-01-01)): their rows take the line over like a row with the same name, with the note `name_changed`.
- **From the second upload on** names no longer matter: a renamed article is followed by its SKU.

Before this first upload, make a backup of the database. It is the one upload that writes to nearly every line.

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

1. **Supplier CSV Import** (2027-01-01, [the brief](../integration/prompts/admin-panel-supplier-csv-import-2027-01-01.md)): a section of its own, so that the owner never needs the terminal. Choose the CSV, check and parse it in the browser, call the preview. Show the summary as tiles and the rows in tabs by `action`; for `update` rows show `changes` as before → after; skipped rows with their row numbers and errors with their sentence. A step **"Missing SKUs – Action Required"** lists every `missing` row with its current stock and a required number field; nothing is prefilled, and the import button stays disabled until every field has a number. Then a confirmation with the counts, and `POST /import` with the same rows and `missingStock`. A file of the old format shows the message of `SUPPLY_FILE_FORMAT`. Below, the history from `GET /imports`, with "Take back" on the newest upload while `revertible` is true. The preview and the confirmation say how many supplier price changes the upload will list, and that no selling price changes.
2. **Supplier Price Changes** (2027-01-01, the same brief): a page with the list from `GET /price-changes`: product name with pack size (a link to the product page, where the prices are edited), old supplier price, new supplier price, status. Tabs "Pending", "Completed" and "All" with the numbers of `counts`; a control per row that sets `completed` or `pending` (`PATCH /price-changes/{id}`). Nothing on this page changes a price.
3. **Review list**: tabs from `GET /items/counts` (by problem, plus "missing" and one per hint), rows from `GET /items`. A row opens a small form: pack size (value and unit), brand, title, buying price, VAT, saved with `PATCH`. When `ready`, the button "Create as draft" (`resolve` with `new`). For `possible_rename`, two buttons: "Same product as `renameOf.name`" (`same`) and "New product" (`new`). For `duplicate_listing`, show "Second listing of `renameOf.name`; the shop follows that line" and one button "Follow this line instead" (`same`); these rows need nothing done and belong in a tab of their own.
4. **Pricing settings**: safety buffer, the two values of the rule (fulfilment and margin, each below 100 %), the brand list (a row with an empty brand name means "not a brand"), and the switch "Sell only complete products" (`purchaseCheck`), with the number of active products it would stop (`GET /v1/admin/products?incomplete=true&status=active`, `total`) and a confirmation before it is switched on. The switch for the check before activation (`publishCheck`) is gone. Saving shows "`repriced` prices changed". Say next to the buffer that it applies from the next upload.
5. **On the product page**: a block from `GET /products/{id}/pricing`. Per pack size: buying price, fulfilment, buying cost, VAT of the supplier, paid to the supplier, margin, price without VAT, VAT, calculated price; the price customers pay; profit with the margin really made and the VAT left to pay; a switch auto/manual; the supplier's line with its quantity and hints. A small form for the product's own `pricing`, with the source of each value shown (`shop` / `category` / `product`). The same small form per pack size for its `priceRule` (`ADMIN_PANEL_SKU_PRICE_RULE_AGENT_PROMPT.md`). The supplier's SKU of a pack size (`supplierSku`) is shown beside its article number, read-only. With the switch on auto the regular price of a pack size stays a field the admin can type in: typing the price shows and saves the margin, typing the margin shows and saves the price ([the brief for the panel](../integration/prompts/admin-panel-regular-price-and-margin.md)).
6. **On the category page**: the same small form for the category's `pricing`, and a switch "goods that are not food".
7. **Merge on the product page**: an action "Merge another product into this one". The admin searches the other product; a confirmation shows both side by side with their pack sizes and says what happens: the pack sizes of the other move here with their pictures, a pack size both have stays as this product has it, the other product is removed with its texts, and it cannot be undone. Then `POST /products/{id}/merge`, and the page is loaded again. Show `duplicates` and `waiting` of the answer in the success message.
8. **What a product lacks**: a warning on the product page from `readiness` of the product answer, never a refusal: the form saves and activates whatever is missing. Each entry of `missing` links to the field that fills it and can be waived with a confirmation ("does not apply to this product"); `waived` entries are shown as such and can be taken back; `warnings` are listed more quietly. When `held` is true, say that customers cannot buy the product until it is complete. In the product list, a mark on incomplete products and a filter (`incomplete=true`). The prompt for the panel is in `docs/integration/prompts/admin-panel-product-readiness.md`.
9. **The tabs of the import (2027-01-02, [the brief](../integration/prompts/admin-panel-supplier-import-tabs-2027-01-02.md))**: in the preview, tabs "New Products" (`isNew`), "Back in Stock" (`backInStock`, with previous stock, new stock and buying price), "Missing Products" (`missing`, with the previous supplier stock, the stock of the shop and the required number field) and "Missing Buying Price" (`missingCost`, with a price field per row, sent as `buyingPrices`); only articles in stock are listed, with a line that says how many rows are not shown; the notes `sold_by_piece`, `multipack_total`, `size_converted` and `cost_entered`, and the size as the supplier wrote it. After the upload, and for every upload of the history: the same four tabs from `GET /tasks?importId=`, with the Pending / Completed control and the counts of the Supplier Price Changes page, which is the fifth tab of an upload (`GET /price-changes?importId=`).

Buying prices, margins and supplier lines must not be shown to roles without `catalog.read`.

## Limits

- **The SKU is the key.** An article the supplier renames stays the same pack size, and one whose size the supplier changes takes the new size. An article the supplier gives a **new SKU** is a new line: it is offered for confirmation when it resembles a line of the same brand and pack size that disappeared in the same file; otherwise it becomes a new draft or a further pack size, and the pack size of before is asked about as missing. **A new size under a new SKU is never taken for the old size**: the import cannot tell a changed pack from a second pack. The admin then merges or deletes, or keeps both.
- **One SKU, one pack size.** If the supplier puts another article under a SKU the shop knows, the shop goes on treating it as the pack size it has; a new size in the name is taken over (`size_replaced`, shown in the preview before anything is written) or noted (`size_differs`). The selling price does not move with the size: the admin sets it. Two SKUs for one pack size cannot both be followed: the second waits as `duplicate_listing`.
- **Every missing pack size is asked about at every upload**, also articles the supplier dropped long ago. The panel offers to fill all fields with the current stock in one click; the answer itself stays the admin's.
- **What is not in stock is not shown, and still imported.** The filter of 2027-01-02 is one of the list: an article the supplier has none of is read and written as every row. An article the shop does not know yet and the supplier has none of becomes a draft with no stock, or waits in the review list, without being listed; on the day it comes into stock it is listed as back in stock, not as a new product, because the shop has met it before.
- **A size is read, not weighed.** `5x70ml` is taken as five packs of 70 ml; a name that says it otherwise, or a count the import does not know (`300 Teabags`, `40s`), is not a size, and the article is sold by the piece. Ounces are converted to whole grams: a pack of `8oz` is 227 g in the shop whatever the label says beside it. The admin corrects a pack size on the product.
- **Categories.** The category column of the file is not read and not stored, and never changes the category of a product. New drafts go to "Unsorted"; the admin sorts them in the panel or with the [catalogue import](catalogue-import-export.md).
- **Expiry dates and the supplier's selling price.** `next_expiry` and `unit_price_eur` are not read, stored, shown or checked.
- **Goods sold by weight** are 1 kg packs with whole kilograms in stock. Packs of 250 g or 500 g cut from them cannot be kept in step by the file: they are separate rows without price and quantity.
- **Selling prices do not follow the supplier by themselves.** An upload changes buying prices only. A calculated (`auto`) price is brought up to date when the admin changes what it rests on ([Prices](#prices)), and such a change reaches every `auto` pack size of the product or of the scope of the rule, not only the one the admin looked at: changing the rule of the shop calculates every `auto` price of the shop from the buying prices of that moment. A price that must not move is a price in `manual`.
- **The list of supplier price changes is not a task list the shop checks.** `completed` is what the admin says; the shop does not compare it with the prices of the product.
- **A product has one VAT rate.** If the pack sizes of one product come with different rates in the file, the first decides and the others get the note `vat_differs`.
- **Profit per order** (delivery, packaging and payment fees against the buying prices) is in [order-profit.md](order-profit.md).

## Starting from zero

`npm run db:clear-retail` lists what would be deleted and deletes nothing. `npm run db:clear-retail -- --confirm=<database name>` deletes the retail test data: products, categories, their images and histories, supplier lines, carts, wishlists, customers, orders, invoices, payments, refunds, returns, problem reports, reviews, discount codes, referrals, coins and notifications. Article, order and invoice numbers start again. The wholesale catalogue, quotations, admin accounts, roles, settings, legal documents, banners, blog and FAQ are not touched. It makes no backup.

After the cleanup, run `npm run db:indexes` once, then upload the supplier's file.

## Uploading from the terminal

The upload also works without the panel:

- `npm run supply:import -- "path/to/file.csv"` shows what the upload would do and writes nothing.
- `npm run supply:import -- "path/to/file.csv" --apply` does it.

`--admin=<email>` names the admin the upload is recorded for, which is needed only when there is more than one admin account. `--missing-stock="path/to/stock.csv"` answers for the pack sizes the file lacks: a CSV with the column `sku` (the supplier's SKU) or `name` (the supplier's name, for lines of before without a SKU) and the column `stock`. Without `--apply` the command lists the missing lines with their current stock; with `--apply` it refuses while one of them has no answer. The rules are those of the upload in the panel; the option `--allow-missing` of before is gone. The summary names the rows in stock, the new articles, the articles back in stock, the rows without a buying price and the pack sizes that sell out; a buying price cannot be typed from the terminal, and the lists of the upload are kept as for an upload in the panel.

Products that are the same article can be merged from a list:

- `npm run supply:merge -- "path/to/pairs.csv"` shows what each merge would do and writes nothing.
- `npm run supply:merge -- "path/to/pairs.csv" --apply` does it.

The CSV has the columns `keep` and `remove`: the URL names (`slug_en`) of the product that stays and of the one merged into it. Other columns are ignored. A pair that cannot be merged is reported and left as it is.

## Code map

<!-- docs:files src/modules/supply -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/supply/admin-supply.controller.ts` | Controller | The buying centre's file. |
| `src/modules/supply/supplier-decisions.spec.ts` | Unit tests | 3 tests |
| `src/modules/supply/supplier-decisions.ts` | Rules and helpers | The files of before 2027-01-01 had no article numbers. |
| `src/modules/supply/supplier-import-task.schema.ts` | Schema | One product of an upload of the supplier's file that a person has to look at, kept with the upload that found it. |
| `src/modules/supply/supplier-import-task.service.ts` | Service | The products of an upload of the supplier's file that wait for a person. |
| `src/modules/supply/supplier-item.schema.ts` | Schema | review. |
| `src/modules/supply/supplier-name.spec.ts` | Unit tests | 16 tests |
| `src/modules/supply/supplier-name.ts` | Rules and helpers | The buying centre describes a product in one line, "AB. |
| `src/modules/supply/supplier-price-change.schema.ts` | Schema | One change of what the supplier charges for a pack size of the shop, found by an upload of the supplier's file. |
| `src/modules/supply/supplier-price-change.service.ts` | Service | The list of the supplier's price changes. |
| `src/modules/supply/supplier-price-change.spec.ts` | Unit tests | 3 tests |
| `src/modules/supply/supplier-price-change.ts` | Rules and helpers | When the supplier's price of an article counts as changed. |
| `src/modules/supply/supplier-row.spec.ts` | Unit tests | 6 tests |
| `src/modules/supply/supplier-row.ts` | Rules and helpers | The supplier's file of 2027-01-01 names every article by a number of its own, the supplier SKU ("ID9094"). |
| `src/modules/supply/supply-stock.spec.ts` | Unit tests | 6 tests |
| `src/modules/supply/supply-stock.ts` | Rules and helpers | How many units the shop offers of what the supplier reports. |
| `src/modules/supply/supply.module.ts` | Module | The buying centre's file as the source of the retail catalogue. |
| `src/modules/supply/supply.service.ts` | Service | The buying centre's file is the source of the retail catalogue. |
| `src/modules/supply/dto/supply.dto.ts` | Requests | The stock the admin typed for a pack size whose line the file lacks. |

<!-- docs:end -->
