# Supplier CSV Import and Supplier Price Changes

**Status:** Implemented (met only the mock API so far)
**API reference:** sections 31, 51 and 52 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/supplier-import.md`](../reference/backend/supplier-import.md)

The shop's stock and buying prices come from the supplier's daily stock file (`namaste_stock_….csv`). An admin uploads it here, looks at what it would do, types the stock of the products the file lacks and, where they want, a buying price the file does not state, and confirms. Afterwards the upload keeps four lists to work through: new products, products back in stock, missing products and missing buying prices. The owner's rules shape every screen:

1. The article numbers of the shop (`RF-00001`) do not change. The supplier's SKU is a second, internal number of a pack size.
2. **An import never changes a selling price.** It writes the buying price and leaves regular price, sale price and discounts alone, also for a pack size whose price follows the buying price.
3. Where the supplier's price changed, the import adds the product to the list **Supplier Price Changes**. The owner opens each product, adjusts what they want, and marks the entry as Completed by hand.
4. The panel never changes a stock or a buying price by itself. The only values it sends are the ones the admin typed: the stock of a missing product (`missingStock`) and a buying price (`buyingPrices`). Nothing is prefilled in those fields.
5. "New", "back in stock", "missing" and "no buying price" are what the API marks. The panel works none of them out, and marks nothing as completed by itself.

Nothing is written before the button "Import now"; the preview is the only call before it.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/supplier-import` | `src/app/(panel)/catalogue/supplier-import/page.tsx` | `SupplierImportView` | Tab "Import": the stepper and, under it, the history of the uploads; with `?lists=<id>` the lists of that upload under the history. Tab "Review list" (`?tab=review`, `?stock=all` for every line): the lines that wait for a person. |
| `/catalogue/supplier-price-changes` | `src/app/(panel)/catalogue/supplier-price-changes/page.tsx` | `PriceChangesView` | The products whose supplier price changed, with the tabs Pending, Completed and All. |

Both stand in the group "Catalogue" of the menu (`src/components/shell/nav.ts`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | Both pages: the history with the lists of an upload, the review list, the supplier price changes with their status. Buying prices are shown to nobody without it. |
| `catalog.manage` | The stepper (the preview needs it too, and so the fields for a stock and a buying price), "Take back", the form and the decisions of a line, "Mark as completed" and "Mark as pending" in every list. |

Without `catalog.read` the pages are closed and nothing is asked of the API (the views mount their content inside `RequirePermission`). With `catalog.read` alone every control that writes is **hidden**, not disabled: a note stands in the place of the stepper, the history has no "Take back", a line opens without its form and buttons, and a status stands without its control.

## What an admin can do

### Step 1: choose the file

A drop area for one `.csv` file. Before any call the browser checks, and says why a file cannot be used (`supplier-file.ts`):

- the name ends in `.csv`, the file is not empty and not larger than 7 MB;
- it reads as CSV with a header row (`papaparse` with `header: true`, `skipEmptyLines: "greedy"`, no `dynamicTyping`; a byte order mark is taken off the first column name). A file that is not text, a quoted cell that is not closed and a row with more cells than the header has columns are refused;
- it has the columns `sku`, `product` and `on_hand`, whatever the case of their names. Otherwise: "This is not the supplier file in the new format. Missing columns: … Only the file with the sku column is accepted.";
- it has 1 to 20,000 data rows.

The chosen file is shown with its name, its number of rows and the columns found. "Check file" sends the preview: one request, never repeated by itself, with no time limit in the panel (`fetch` without a timeout), and a line that says the check can take up to two minutes.

### Step 2: the preview

- **Tiles** from `summary`: rows in the file, in stock at supplier, new products, back in stock, missing buying price ("… without a price entered"), new pack sizes ("in … new products"), updated, unchanged, waiting for review, missing, skipped duplicates ("… SKUs"), errors. Smaller under them: stock changes, buying price changes, barcode changes, supplier price changes, pack size changes, and "Matched by name" when `adopted` is above 0. A tile and a small figure show 0; only "Matched by name" is left out at 0, as before.
- The fixed note: "Selling prices, sale prices and discounts are not changed by this import. Products whose supplier price changed will be listed under Supplier Price Changes as Pending."
- With `manyMissing`, a warning above the tiles: "More than half of the shop's supplier products are not in this file. Please check that it is the complete file."
- **Only rows in stock are listed.** The panel never sends `includeOutOfStock`, so `rows` holds the rows the supplier has in stock, and every `missing`, `skipped` and `error` row. Above the tabs: "Only products the supplier has in stock are shown. {hidden} rows without stock are imported as usual and not listed; {soldOut} of our products go to stock 0." The second half is left out when `soldOut` is 0, the whole line when `hidden` is 0. Nothing suggests a product.
- **Tabs**, each with its count, a search over supplier SKU and name, and pages of 50 (searched and paged in the browser). The first six are by action; the last four show the rows with a mark of the API, so a row can be on one of the first six and on one of the last four:
  - **Updates**: line in file, supplier SKU, name, article number, stock, buying price and barcode as before → after, the supplier price as old → new where it changed, the pack size as before → after where the supplier changed it (`changes.packSize`, read only), notes. Two checkboxes leave rows: "Supplier price changed (…)" and "Pack size changed (…)". No column holds a selling price.
  - **New**: "New products are created as drafts in the category Unsorted. Nothing is published." Line, supplier SKU, name, stock, starting price, barcode, hints.
  - **Review**: "These rows are not imported. They wait in the review list." The reasons as labels, and "looks like …" for `renameOf`.
  - **Notes**: the `unchanged` rows the report lists (those with a note).
  - **Skipped duplicates**: one group per entry of `duplicates` with the lines of the file, and the sentence that none of these rows is imported. Nothing lets the admin pick one.
  - **Errors**: line, supplier SKU, name and the API's sentence.
  - **New Products** (`isNew`; count `summary.newArticles`): product name with what the import does with it ("New draft" for `create`, "Needs review" for `review`) and its notes, supplier SKU, available stock (`supplierStock`), buying price ("–" when the file states none).
  - **Back in Stock** (`backInStock`; count `summary.backInStock`): "These products had no stock in the previous supplier file and are available again." Product name, supplier SKU, previous stock (`previousSupplierStock`, as the number it is: 0, or a negative number where the supplier wrote one), new stock, buying price. A row with this mark is never under "New Products".
  - **Missing Products** (the `missing` rows; called "Missing" before): "These products are not deleted, unpublished or set to zero. They get the stock you enter." Product name with the article number, supplier SKU ("–" and "No supplier SKU on record yet" when the shop has none), previous supplier stock, current Radhe Foods stock, and the stock entered so far; a button leads to step 3, where the fields are.
  - **Missing Buying Price** (`missingCost`; count "{missingCostUnanswered} of {missingCost}"): product name, supplier SKU, available stock, current buying price (`currentCost`), and an optional field for a price in euros. The field shows `enteredCost` and never `currentCost`. Under the table: "Rows without a price are imported as before: an existing product keeps its buying price, a new article waits in the review list." See "A buying price typed by hand" below.
- Where a pack size was worked out from the supplier's wording (notes `multipack_total` and `size_converted`), the note is followed by that wording exactly as the file has it: "Multipack; pack size is the total content · supplier: 5x70ml". `statedSize` is never split, recalculated or reformatted. A row of the report carries no pack size of its own, so the wording stands beside the note, not beside a size.
- "Line in file" is `row + 1`: the header row is line 1.
- "Choose another file" goes back to step 1; "Continue" goes on.

#### A buying price typed by hand

- The field of a row under "Missing Buying Price" takes euros (`1.29`, `1,29`, up to six decimals of a euro) and is turned into cents for the request (`1.29` → `129`, `0.662258` → `66.2258`). 0, a negative number and anything that is not a number are refused in the field ("A price above 0, in euros"), and "Continue" waits until the field is corrected or emptied.
- A price is optional: an empty field does not stand in the way of the import.
- Typing calls nothing. "Update the preview" sends the preview again, so that the row shows what the import does with it now and the note "Buying price entered by hand". "Continue" does the same by itself when a typed price is not in the preview yet.
- Every typed price goes as `buyingPrices` (`{ supplierSku, cost }`) with every preview and with the import, beside `missingStock`. A call without a typed price carries no `buyingPrices`.
- What was typed is kept by supplier SKU for as long as the page is open, also when another file is chosen, and is dropped by "Import another file".

### Step 3: "Missing Products – Action Required"

Shown when `summary.missing` is above 0 (called "Missing SKUs" before). A table of the `missing` rows: product name with the article number (a link to the product page), supplier SKU, previous supplier stock, current Radhe Foods stock, and the required field **New stock**: a whole number from 0 to 1,000,000, empty at first. Nothing is prefilled.

- A search, the filter "Only without an entry" and the counter "… of … entered".
- Two helpers, each behind a confirmation that names the number of fields: "Fill empty fields with the current stock" and "Fill empty fields with 0". They fill empty fields only.
- "Continue" is disabled until every field holds a valid number. It sends the preview again with `missingStock` for every missing pack size (and the typed buying prices).
- What was typed is kept by `itemId` for as long as the page is open, also when another file is chosen. The first preview of a file never carries a stock; only what the admin typed is sent, and only for the missing rows of the file at hand.

### Step 4: confirm

A summary of what will be written (new pack sizes and products, updated pack sizes with the counts of stock, buying price and barcode changes, the missing pack sizes whose stock changes and that keep it, with `sizeChanges` above 0 "{n} pack sizes take the supplier's new size. Their selling prices stay as they are.", the supplier price changes that will be listed as Pending, and that no selling price changes) and of what will not be imported (review rows, skipped duplicates, errors). A third block, "The lists of this import", counts new products, back in stock, missing products and "Missing buying prices ({n} entered)", and says: "After the import these lists are saved with status Pending, so you can work through them and mark each product as completed." The checkbox "I have reviewed the changes" enables "Import now".

One click sends one `POST /supply/import` with the same `rows`, `fileName`, `missingStock` and `buyingPrices`. The button is disabled while the request runs, and a second click finds the first still on its way.

Afterwards: "Import finished", the tiles of the answer, the links "Supplier Price Changes (…)" and "Review list", "Import another file", and the lists of the upload (see below). The history, the supplier price changes, the lists, the lines and every cached product list are read again.

### The history

Under the stepper: the last 60 uploads with date, file name, admin, rows, created, updated, supplier price changes ("–" for an upload that recorded none), missing, skipped, errors, and under the file name "Taken back on …" and "Pending {tasks.pending} · Completed {tasks.completed}" for its lists (the table has no room for one more column). Every upload has "Open lists", which shows its lists under the history and keeps the upload in the address (`lists`), so a refresh shows them again; "Close the lists" or the same button closes them. The row with `revertible: true` has "Take back", behind a confirmation with the text of the brief, which says that the lists of the upload are removed as well; the answer is shown above the table (stock, buying prices, supplier price changes removed, and with `sizes` above 0 "{n} pack sizes have their previous size again.").

### The lists of an upload

After the import and behind "Open lists": five tabs. **New Products**, **Back in Stock**, **Missing Products** and **Missing Buying Price** come from `GET /supply/tasks?importId={id}&kind=…`, each tab with the number of its pending entries (`byKind`); **Price Changes** is the list of Supplier Price Changes for this upload (`GET /supply/price-changes?importId={id}`).

Inside each of the four: the tabs Pending (the default), Completed and All with `counts`, a search (`q`) and "Load more" by cursor. Each table ends with the status and its control:

| List | Columns |
| ---- | ------- |
| New Products | Product name, supplier SKU, available stock (`supplierStock`), buying price (`cost`) |
| Back in Stock | Product name, supplier SKU, previous stock (`previousSupplierStock`), new stock (`supplierStock`), buying price |
| Missing Products | Product name, supplier SKU, previous supplier stock (`supplierStock`), Radhe Foods stock before the import (`shopStock`), stock entered (`enteredStock`), stock now (`currentStock`) |
| Missing Buying Price | Product name, supplier SKU, available stock, buying price entered (`cost`), buying price now (`currentCost`) |

A value of `null` is "–". The product name is `productName` with `packSize.label` as a link to the product page when `productExists`; otherwise `supplierName`, linked to the review list on its supplier SKU (`routes.supplierReviewLine`) when `lineState` is `"review"`, and plain text when `lineState` is `null`.

"Mark as completed" and "Mark as pending" send `PATCH /supply/tasks/{id}` with `{ status }` and nothing else: no stock, no price and no product is touched, and nothing marks an entry but this button, also not after the admin edits the product. Afterwards the lists and the history (its `tasks`) are read again. Nothing is kept in the component or in the browser: after a refresh, and when the upload is opened again, every status is the API's.

The tabs, the search, the table, "Load more" and the control of a row are one component (`status-list.tsx`) for these lists and for Supplier Price Changes.

### The review list

Tabs from `GET /supply/items/counts`: every waiting line ("Waiting {review} · {reviewInStock} in stock"; the same two numbers stand on the tab "Review list" of the page), one per reason, "Missing", one per hint. The reasons `no_size`, `size_guessed` and `size_unit_unsupported` are gone from the API and from the panel; `size_ambiguous` ("Several pack sizes in the name") is new. The checkbox **In stock at supplier** is on when the page opens and sends `inStock=true`; switched off, every line is listed (`stock=all` in the address). The tab and the search are kept in the address too (`list`, `q`). Columns: supplier SKU, name, what was read (brand, title, pack size), buying price, quantity, VAT, problems, barcode.

A name opens the line. "Read from the name" says "No pack size stated; will be sold by the piece (1 pc)" for a line with `soldByPiece`, and shows `statedSize` beside the pack size where the API gives one ("350 ml · supplier: 5x70ml"). Its form saves brand, title, pack size (value and unit), buying price and VAT with `PATCH /supply/items/{id}`; only changed fields are sent, and an emptied field is sent as `null`. Buying price and VAT are read-only while the file states them itself. Decisions (`POST /supply/items/{id}/resolve`):

- "Create as draft" (`{ as: "new" }`) when the line is `ready`;
- "Same product as …" (`{ as: "same" }`) for the pack size of `renameOf`, or with `variantId` for a pack size chosen through the search of the catalogue;
- a line with `duplicate_name` also shows "The supplier lists this name under more than one SKU. Decide for each line what it is.";
- a line with `duplicate_listing` shows "Second listing of …; the shop follows that line" and one button, "Follow this line instead".

The supplier's category, expiry date and selling price have no field and are shown nowhere.

### Supplier Price Changes

Tabs **Pending** (the default), **Completed** and **All** with the counts of the answer, a search (`q`), and "Load more" by cursor. The tab, the search and how far the list was loaded are kept in the address (`tab`, `q`, `page`).

The same list, for one upload and without counts on its tabs (the counts of the API are those of all uploads), is the fifth list of an upload.

The table has four columns: **Product Name** (the product with its pack size as a link to the product page; under it the article number, the supplier SKU, and "found on … in …"; for a product that is gone the supplier's name without a link and "Product no longer exists"), **Old Supplier Price**, **New Supplier Price**, and **Status** with "by … on …" and the control "Mark as completed" or "Mark as pending". The control sends `PATCH /supply/price-changes/{id}` with the status and nothing else, at once.

The page has no price field and no way to apply anything. No entry is marked by itself, several cannot be marked at once, and no entry can be hidden or deleted.

### The supplier SKU elsewhere

- The header of a pack size on the product page shows "Supplier SKU …" beside the article number. It is read-only and never sent.
- The block "Pricing" shows the supplier SKU with the supplier's line.
- The search of the product list says "… or supplier SKU".

## Rules and calculations

- Rows are sent as they are in the file: every column, every cell as text, in the order of the file. `13.0` stays `"13.0"` and a barcode keeps its leading zeros. The API reads the cells.
- Amounts are the API's: cents, and a buying price may have decimals (shown with up to four decimals of a euro). A supplier price change is in whole cents.
- The panel calculates nothing about an upload. Every figure of the preview and of the result is the answer of the API.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `POST /supply/import/preview` | Steps 1 and 3 | `api.supply.previewImport` |
| `POST /supply/import` | "Import now" | `api.supply.runImport` |
| `GET /supply/imports` | The history | `api.supply.imports` |
| `POST /supply/imports/{id}/revert` | "Take back" | `api.supply.revertImport` |
| `GET /supply/price-changes` | Supplier Price Changes; with `importId`, the fifth list of an upload | `api.supply.priceChanges` |
| `PATCH /supply/price-changes/{id}` | The status | `api.supply.setPriceChangeStatus` |
| `GET /supply/tasks` | The four lists of an upload | `api.supply.tasks` |
| `PATCH /supply/tasks/{id}` | The status of an entry | `api.supply.setTaskStatus` |
| `GET /supply/items/counts` | The tabs of the review list | `api.supply.itemCounts` |
| `GET /supply/items` | The review list | `api.supply.items` |
| `PATCH /supply/items/{id}` | The form of a line | `api.supply.updateItem` |
| `POST /supply/items/{id}/resolve` | The decisions of a line | `api.supply.resolveItem` |

Query keys: `supply.imports`, `supply.priceChanges(query)`, `supply.tasks(query)`, `supply.itemCounts`, `supply.items(query)`. An import and "Take back" invalidate `invalidation.supplyImport` (the history, the price changes, the lists, the lines, products, categories, the start page, automatic discounts); a decision of a line invalidates `invalidation.supplyItem` (with the lists, whose entries follow the line); a status of an entry invalidates the lists and the history.

Errors:

| Code | Where it shows |
| ---- | -------------- |
| `400 SUPPLY_FILE_FORMAT` | Step 1, with the missing columns of `details`. |
| `409 SUPPLY_MISSING_STOCK_REQUIRED` | The panel previews again and goes to step 3; the fields of `details.itemIds` are marked. |
| `404 SUPPLY_IMPORT_NOT_FOUND`, `409 SUPPLY_IMPORT_NOT_REVERTIBLE` | In the confirmation of "Take back"; the history is read again. |
| `404 SUPPLY_PRICE_CHANGE_NOT_FOUND`, `404 SUPPLY_TASK_NOT_FOUND` | A message; the list is read again. |
| `409 SUPPLIER_ITEM_LINKED`, `404 SUPPLIER_ITEM_NOT_FOUND` | A message; the review list is read again and the line closes. |
| `409 SUPPLIER_ITEM_INCOMPLETE` and everything else | In the step or the dialog at hand. |

The sentences are the panel's (`src/lib/api/error-text.ts`), as for every other code.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/supply/supplier-import-view.tsx` | The page with its two tabs. |
| `src/features/supply/import-wizard.tsx` | The stepper: file, preview, missing stock, confirmation, result. |
| `src/features/supply/import-report.tsx` | The tiles and the tabs of a report. |
| `src/features/supply/import-history.tsx` | The history, "Open lists" and "Take back". |
| `src/features/supply/upload-lists.tsx` | The five lists of an upload. |
| `src/features/supply/status-list.tsx` | What the lists and Supplier Price Changes share: the tabs with counts, the search, the table, and the control of a row. |
| `src/features/supply/review-list.tsx`, `review-item-dialog.tsx` | The review list and one line. |
| `src/features/supply/price-changes-view.tsx` | Supplier Price Changes. |
| `src/features/supply/supplier-file.ts` | The checks of the browser and the reading of the CSV. |
| `src/features/supply/import-labels.ts` | The words for notes, reasons and hints; how a buying price is written. |
| `src/features/supply/import-queries.ts` | The queries and mutations. |
| `src/lib/api/endpoints/supply.ts`, `src/lib/api/types/supply.ts` | The calls and their types. |
| `mocks/modules/supply-import.ts` | The mock of the routes, with demo lines, uploads and price changes. |
| `supplier-file.test.ts`, `supplier-import-flows.test.tsx`, `price-changes-flows.test.tsx`, `review-list-flows.test.tsx` | The tests. |

## Not built, limits and known gaps

- The pages have met only the mock API. The mock reads a name more simply than the API does (brand before the colon, a pack size right after it); see [`development/mock-api.md`](../development/mock-api.md).
- The product page cannot open on one pack size, so the link of a supplier price change leads to the product.
- The link "Supplier Price Changes (…)" after an import leads to the Pending tab of all uploads; the changes of the upload itself are its fifth list.
- The history has no detail page of an upload: the report of an upload is shown once, after the import. What stays are its lists.
- The tabs of the fifth list (Price Changes of an upload) carry no numbers: `counts` of `GET /supply/price-changes` are the totals of all uploads, whatever `importId` says.
- A row of the report has no pack size, so the supplier's wording of a size stands beside its note and not beside a pack size ("350 ml · supplier: 5x70ml" is shown in the dialog of a line, where the pack size is known).
- The preview has two tabs that sound alike: "New" (the rows the import creates as pack sizes) and "New Products" (the articles the API marks as new, whatever the import does with them).
- Marking an entry shows after the API answered; the row is not moved before that.
- Merging two products (`POST /supply/products/{id}/merge`) and the readiness checklist are not built; see [`pricing-and-supplier.md`](pricing-and-supplier.md).
