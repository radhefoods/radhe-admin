# Supplier CSV Import and Supplier Price Changes

**Status:** Implemented (met only the mock API so far)
**API reference:** sections 31 and 51 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/supplier-import.md`](../reference/backend/supplier-import.md)

The shop's stock and buying prices come from the supplier's daily stock file (`namaste_stock_….csv`). An admin uploads it here, looks at what it would do, types the stock of the pack sizes the file lacks, and confirms. The owner's three rules shape every screen:

1. The article numbers of the shop (`RF-00001`) do not change. The supplier's SKU is a second, internal number of a pack size.
2. **An import never changes a selling price.** It writes the buying price and leaves regular price, sale price and discounts alone, also for a pack size whose price follows the buying price.
3. Where the supplier's price changed, the import adds the product to the list **Supplier Price Changes**. The owner opens each product, adjusts what they want, and marks the entry as Completed by hand.

Nothing is written before the button "Import now"; the preview is the only call before it.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/supplier-import` | `src/app/(panel)/catalogue/supplier-import/page.tsx` | `SupplierImportView` | Tab "Import": the stepper and, under it, the history of the uploads. Tab "Review list" (`?tab=review`): the lines that wait for a person. |
| `/catalogue/supplier-price-changes` | `src/app/(panel)/catalogue/supplier-price-changes/page.tsx` | `PriceChangesView` | The products whose supplier price changed, with the tabs Pending, Completed and All. |

Both stand in the group "Catalogue" of the menu (`src/components/shell/nav.ts`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | Both pages: the history, the review list, the supplier price changes with their status. |
| `catalog.manage` | The stepper (the preview needs it too), "Take back", the form and the decisions of a line, "Mark as completed" and "Mark as pending". |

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

- **Tiles** from `summary`: rows in the file, new pack sizes ("in … new products"), updated, unchanged, waiting for review, missing, skipped duplicates ("… SKUs"), errors. Smaller under them: stock changes, buying price changes, barcode changes, supplier price changes, and "Matched by name" when `adopted` is above 0.
- The fixed note: "Selling prices, sale prices and discounts are not changed by this import. Products whose supplier price changed will be listed under Supplier Price Changes as Pending."
- With `manyMissing`, a warning above the tiles: "More than half of the shop's supplier products are not in this file. Please check that it is the complete file."
- **Tabs** by action, each with its count, a search over supplier SKU and name, and pages of 50 (searched and paged in the browser):
  - **Updates**: line in file, supplier SKU, name, article number, stock, buying price and barcode as before → after, the supplier price as old → new where it changed, notes. A checkbox "Supplier price changed (…)" leaves those rows. No column holds a selling price.
  - **New**: "New products are created as drafts in the category Unsorted. Nothing is published." Line, supplier SKU, name, stock, starting price, barcode, hints.
  - **Review**: "These rows are not imported. They wait in the review list." The reasons as labels, and "looks like …" for `renameOf`.
  - **Notes**: the `unchanged` rows the report lists (those with a note).
  - **Skipped duplicates**: one group per entry of `duplicates` with the lines of the file, and the sentence that none of these rows is imported. Nothing lets the admin pick one.
  - **Errors**: line, supplier SKU, name and the API's sentence.
  - **Missing**: the pack sizes the file lacks, with a button to step 3.
- "Line in file" is `row + 1`: the header row is line 1.
- "Choose another file" goes back to step 1; "Continue" goes on.

### Step 3: "Missing SKUs – Action Required"

Shown when `summary.missing` is above 0. A table of the `missing` rows: supplier SKU, name, article number (a link to the product page), current stock, and the required field **New stock**: a whole number from 0 to 1,000,000, empty at first. Nothing is prefilled.

- A search, the filter "Only without an entry" and the counter "… of … entered".
- Two helpers, each behind a confirmation that names the number of fields: "Fill empty fields with the current stock" and "Fill empty fields with 0". They fill empty fields only.
- "Continue" is disabled until every field holds a valid number. It sends the preview again with `missingStock` for every missing pack size.
- What was typed is kept by `itemId` for as long as the page is open, also when another file is chosen. The first preview of a file never carries a stock; only what the admin typed is sent, and only for the missing rows of the file at hand.

### Step 4: confirm

A summary of what will be written (new pack sizes and products, updated pack sizes with the counts of stock, buying price and barcode changes, the missing pack sizes whose stock changes and that keep it, the supplier price changes that will be listed as Pending, and that no selling price changes) and of what will not be imported (review rows, skipped duplicates, errors). The checkbox "I have reviewed the changes" enables "Import now".

One click sends one `POST /supply/import` with the same `rows`, `fileName` and `missingStock`. The button is disabled while the request runs, and a second click finds the first still on its way.

Afterwards: "Import finished", the tiles of the answer, the links "Supplier Price Changes (…)" and "Review list", and "Import another file". The history, the supplier price changes, the lines and every cached product list are read again.

### The history

Under the stepper: the last 60 uploads with date, file name, admin, rows, created, updated, supplier price changes ("–" for an upload that recorded none), missing, skipped, errors, and "Taken back on …". The row with `revertible: true` has "Take back", behind a confirmation with the text of the brief; the answer is shown above the table (stock, buying prices, supplier price changes removed).

### The review list

Tabs from `GET /supply/items/counts`: every waiting line, one per reason, "Missing", one per hint. The tab and the search are kept in the address (`list`, `q`). Columns: supplier SKU, name, what was read (brand, title, pack size), buying price, quantity, VAT, problems, barcode.

A name opens the line. Its form saves brand, title, pack size (value and unit), buying price and VAT with `PATCH /supply/items/{id}`; only changed fields are sent, and an emptied field is sent as `null`. Buying price and VAT are read-only while the file states them itself. Decisions (`POST /supply/items/{id}/resolve`):

- "Create as draft" (`{ as: "new" }`) when the line is `ready`;
- "Same product as …" (`{ as: "same" }`) for the pack size of `renameOf`, or with `variantId` for a pack size chosen through the search of the catalogue;
- a line with `duplicate_name` also shows "The supplier lists this name under more than one SKU. Decide for each line what it is.";
- a line with `duplicate_listing` shows "Second listing of …; the shop follows that line" and one button, "Follow this line instead".

The supplier's category, expiry date and selling price have no field and are shown nowhere.

### Supplier Price Changes

Tabs **Pending** (the default), **Completed** and **All** with the counts of the answer, a search (`q`), and "Load more" by cursor. The tab, the search and how far the list was loaded are kept in the address (`tab`, `q`, `page`).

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
| `GET /supply/price-changes` | Supplier Price Changes | `api.supply.priceChanges` |
| `PATCH /supply/price-changes/{id}` | The status | `api.supply.setPriceChangeStatus` |
| `GET /supply/items/counts` | The tabs of the review list | `api.supply.itemCounts` |
| `GET /supply/items` | The review list | `api.supply.items` |
| `PATCH /supply/items/{id}` | The form of a line | `api.supply.updateItem` |
| `POST /supply/items/{id}/resolve` | The decisions of a line | `api.supply.resolveItem` |

Query keys: `supply.imports`, `supply.priceChanges(query)`, `supply.itemCounts`, `supply.items(query)`. An import and "Take back" invalidate `invalidation.supplyImport` (the history, the price changes, the lines, products, categories, the start page, automatic discounts); a decision of a line invalidates `invalidation.supplyItem`.

Errors:

| Code | Where it shows |
| ---- | -------------- |
| `400 SUPPLY_FILE_FORMAT` | Step 1, with the missing columns of `details`. |
| `409 SUPPLY_MISSING_STOCK_REQUIRED` | The panel previews again and goes to step 3; the fields of `details.itemIds` are marked. |
| `404 SUPPLY_IMPORT_NOT_FOUND`, `409 SUPPLY_IMPORT_NOT_REVERTIBLE` | In the confirmation of "Take back"; the history is read again. |
| `404 SUPPLY_PRICE_CHANGE_NOT_FOUND` | A message; the list is read again. |
| `409 SUPPLIER_ITEM_LINKED`, `404 SUPPLIER_ITEM_NOT_FOUND` | A message; the review list is read again and the line closes. |
| `409 SUPPLIER_ITEM_INCOMPLETE` and everything else | In the step or the dialog at hand. |

The sentences are the panel's (`src/lib/api/error-text.ts`), as for every other code.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/supply/supplier-import-view.tsx` | The page with its two tabs. |
| `src/features/supply/import-wizard.tsx` | The stepper: file, preview, missing stock, confirmation, result. |
| `src/features/supply/import-report.tsx` | The tiles and the tabs of a report. |
| `src/features/supply/import-history.tsx` | The history and "Take back". |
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
- `importId` of `GET /supply/price-changes` is not used: the link after an import leads to the Pending tab.
- The history has no detail page of an upload: the report of an upload is shown once, after the import.
- Merging two products (`POST /supply/products/{id}/merge`) and the readiness checklist are not built; see [`pricing-and-supplier.md`](pricing-and-supplier.md).
