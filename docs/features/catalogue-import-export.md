# Import and export of the catalogue

**Status:** Implemented
**API reference:** section 8.2 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) (retail), section 25 (wholesale) · backend rules: [`reference/backend/csv-import-export.md`](../reference/backend/csv-import-export.md), section 7 of [`reference/backend/wholesale-catalog.md`](../reference/backend/wholesale-catalog.md)

Spreadsheets in and out of the catalogue. An admin chooses a `.csv` or `.xlsx` file, sees row by row what the API would do, then imports; or downloads every category or product as a sheet in the same columns. The panel reads and writes the files in the browser. The API never sees a file: it receives rows as JSON, checks them, previews and writes.

One dialog serves four sheets: retail categories, retail products, wholesale categories and wholesale products.

## Pages

There is no page. The button "Import & export" (`ImportExportButton`) sits next to "New …" on four list pages and opens `ImportExportDialog` with the tabs Import and Export.

| Address | View | Sheet |
| ------- | ---- | ----- |
| `/catalogue/products` | `ProductsView` (`src/features/catalogue/products-view.tsx`) | Retail products |
| `/catalogue/categories` | `CategoriesView` (`src/features/catalogue/categories-view.tsx`) | Retail categories |
| `/wholesale/products` | `src/features/wholesale/products-view.tsx` | Wholesale products |
| `/wholesale/categories` | `src/features/wholesale/categories-view.tsx` | Wholesale categories |

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | Opening the dialog on the retail pages and the export. |
| `catalog.manage` | The Import tab of the retail sheets. |
| `wholesale.read` | Opening the dialog on the wholesale pages and the export. |
| `wholesale.manage` | The Import tab of the wholesale sheets. |

The permission to import comes from the catalogue (`SheetCatalogue.permission`). Without it the Import tab is disabled, its panel is not rendered, and the dialog opens on Export. The read permission is the one of the page that holds the button. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Import

1. **Choose a file.** Dropped or picked (`SheetDrop`). `readSheetFile` (`sheets.ts`) reads `.xlsx` (the first sheet of the workbook, `read-excel-file`, loaded on demand) and `.csv` or `.txt` (PapaParse). Anything else is refused by name. A link downloads the template, and "Columns and rules" lists the rules of the sheet.
2. **Preview.** As soon as the file is read, and again whenever the choice below changes, the rows go to the preview endpoint. Nothing is written. The dialog shows the counts (Create, Update, Skip, Unchanged, Problems), a warning that names unknown columns, and a table: row, key, name, action, changes or problems. A row whose only change is `variant` reads "adds a pack size to the product".
3. **Choose what happens to rows that match an existing record.** "Leave them as they are" (`existing: "skip"`, the default) or "Update them with the file" (`existing: "update"`).
4. **Import.** The button names the counts ("Import: create 12, update 3, skip 40") and is enabled only for a preview of the choice that stands and with at least one row to write. A confirmation restates the counts, then the import endpoint runs with the same rows and the same choice.
5. **Result.** The same table with what was written. When the API stopped at a row (`stoppedAt`), an alert says which row, that the rows before it are kept and that importing the file again is safe. "Import another file" starts over.

A preview that failed shows "The rows could not be checked" with "Check again"; nothing can be imported before a check went through.

### Export

The Export tab says what the file holds, offers Excel (`.xlsx`, the default) or CSV, asks the export endpoint for all rows of the type and writes the file in the browser: `radhe-products-2026-11-25.xlsx`, `radhe-wholesale-categories-2026-11-25.csv` (`filePrefix`, type, the day in UTC). The columns are those of the import, so an exported file imports again as unchanged.

## Rules and calculations

| Rule | Where | Value |
| ---- | ----- | ----- |
| Rows per import | `IMPORT_MAX_ROWS` in `src/lib/api/types/catalog.ts` | 2,000. A larger sheet is refused in the dialog before the API is asked: "Split the file." |
| File size | `MAX_SHEET_BYTES` in `sheets.ts` | 10 MB, refused before reading. |
| Header row | `sheetFromMatrix` | Required. Headers are trimmed and otherwise kept as they are, so the API can name unknown ones. Columns without a header and rows without any cell are left out. |
| Cells | `cellValue` | Text is trimmed; numbers and booleans are kept; a date cell of a workbook becomes `YYYY-MM-DD`. |
| One sheet per request | `ImportPanel` | The dialog sends `{ [type]: rows, existing }`. The API would take categories and products in one request; the panel does not use that. |

**Formula guarding in CSV.** A cell that a spreadsheet program would run as a formula is written with an apostrophe before it (`csvOf`, PapaParse `escapeFormulae` with the pattern `FORMULA`): a cell that starts with `=`, `@`, a tab or a carriage return, or with `+` or `-` unless it is nothing but a number (`-5`, `+1.5`). On reading, that apostrophe is taken off again (`GUARDED`), so a round trip changes nothing. An `.xlsx` export stores every cell as text, so nothing in it is a formula. The CSV starts with a byte order mark so that Excel reads it as UTF-8.

What a row does (matching by article number, slug or pack; an empty cell leaves a field as it is; `0` removes some values; lists use `|`; prices in euros, VAT in percent; the stock count goes to the ledger as an import), and every column: [`csv-import-export.md`](../reference/backend/csv-import-export.md), sections 2 and 3. The panel repeats the most important rules as text in `KINDS` (`import-export-dialog.tsx`) and `WHOLESALE_SHEETS` (`src/features/wholesale/sheets.ts`); it does not check columns itself.

**Shipping in the product sheet.** One column: `ships_separately` (`yes` or `no`; an empty cell changes nothing). What a pack weighs for the delivery is its pack size, so there is no column for it. The column `shipping_weight_kg` was removed on 8 December 2026: an export no longer has it, the template no longer has it, and a file that still carries it is imported as before with the column named under "Ignored" (the API's `unknownColumns`); its values change nothing.

### Templates

Static files served from `public/templates`, linked from the Import tab.

| File | Sheet |
| ---- | ----- |
| `public/templates/products-example.csv` | Retail products, one row per pack size |
| `public/templates/categories-example.csv` | Retail categories |
| `public/templates/wholesale-products-example.csv` | Wholesale products, one row per SKU |
| `public/templates/wholesale-categories-example.csv` | Wholesale categories |

### The `SheetCatalogue` parameter

`ImportExportDialog` and `ImportExportButton` take `type` (`"categories"` or `"products"`) and an optional `catalogue`. A `SheetCatalogue` (`import-export-dialog.tsx`) names everything that differs between the two catalogues:

| Member | Retail (`RETAIL_SHEETS`, the default) | Wholesale (`WHOLESALE_SHEETS`) |
| ------ | ------------------------------------- | ------------------------------ |
| `kinds` | Labels, template path, key and rule texts for products and categories | The same for wholesale products (rows are SKUs, `stock` is cartons) and wholesale categories |
| `sheets` | `api.catalogSheets` | `api.wholesaleSheets` |
| `permission` | `catalog.manage` | `wholesale.manage` |
| `invalidates` | `invalidation.catalog` | `invalidation.wholesale` |
| `filePrefix` | `radhe` | `radhe-wholesale` |

The wholesale catalogue itself: [`wholesale-catalogue.md`](wholesale-catalogue.md).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `POST /v1/admin/catalog/import/preview` | Preview | `catalogSheetsApi.preview` (`src/lib/api/endpoints/catalog.ts`) |
| `POST /v1/admin/catalog/import` | Import | `catalogSheetsApi.run` |
| `GET /v1/admin/catalog/export?type=` | Export | `catalogSheetsApi.export` |
| The same three under `/v1/admin/wholesale` | Wholesale sheets | `wholesaleSheetsApi` (`src/lib/api/endpoints/wholesale.ts`) |

No query keys: preview, import and export are mutations inside the dialog. A finished import invalidates what the catalogue names (`invalidation.catalog`: products, categories and the attention overview; `invalidation.wholesale`: the wholesale lists and the quotations). All three are silent for the global error toast: a failed preview is shown under the file, a failed import inside the confirmation, a failed export as its own toast. Problems of single rows are not errors of the request; they arrive as `problems` of the row and are shown in the table. See [`api/README.md`](../api/README.md).

## Source files

| File | Role |
| ---- | ---- |
| `src/features/catalogue/import-export-dialog.tsx` | The dialog, the button, `SheetCatalogue`, `RETAIL_SHEETS`, the rule texts. |
| `src/features/catalogue/sheets.ts` | Reading `.csv` and `.xlsx`, writing both, formula guarding, the download. |
| `src/features/wholesale/sheets.ts` | `WHOLESALE_SHEETS`. |
| `src/lib/api/types/catalog.ts` | `ImportBody`, `ImportResult`, `ImportRowResult`, `ExportResult`, `IMPORT_MAX_ROWS`. |
| `public/templates/*.csv` | The four templates. |
| `src/features/catalogue/import-export-flows.test.tsx`, `sheets.test.ts` | Tests: preview and import, the stop at a row, the row limit, export, formula guarding. |
| `e2e/sheets.spec.ts` | Import of categories and products from the list pages, export of products. |
| `mocks/modules/catalog-sheets.ts`, `mocks/modules/wholesale-sheets.ts` | The mock API. |

## Not built, limits and known gaps

- Categories and products cannot be imported together in one request, although the API allows it and a product row may then refer to a category of the same file. Import the categories first.
- Only the first sheet of a workbook is read.
- Pictures are never part of a sheet.
- The retail product sheet has no columns for the buying price or the price rule; those come from the supplier file, see [`pricing-and-supplier.md`](pricing-and-supplier.md).
- `public/templates/categories-example.csv` has no `listing_view` column, although the API takes it and the rule text of the dialog describes it.
- The link text of the template is built from the label ("wholesale products-example.csv"), which is not the name of the wholesale files.
