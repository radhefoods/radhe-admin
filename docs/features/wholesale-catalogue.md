# Wholesale products and Wholesale categories

**Status:** Implemented
**API reference:** section 25 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/wholesale-catalog.md`](../reference/backend/wholesale-catalog.md)

The catalogue of the wholesale site (`radhefoods.de`), kept apart from the retail catalogue. An admin keeps a flat, ordered list of wholesale categories and wholesale products. A product has 1 to 20 SKUs; a SKU is a pack size in its carton (20 × 1 kg) with its own article number and a stock counted in cartons. There are no prices here: prices are given per quotation (see [quotations](quotations.md)). The reason for the layout of the pages is in [`DECISIONS.md`](../../DECISIONS.md) ("Wholesale catalogue (26 October 2026)").

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/wholesale/products` | `src/app/(panel)/wholesale/products/page.tsx` | `ProductsView` | The products as a table with search, filters, sort and pages; the "Available" switch; "Import & export", "Copy from retail", "New product". |
| `/wholesale/products/new` | `src/app/(panel)/wholesale/products/new/page.tsx` | `ProductNewView` | The product form with the SKU table and the pictures chosen for the new product. |
| `/wholesale/products/[id]` | `src/app/(panel)/wholesale/products/[id]/page.tsx` | `ProductView` | The product form, the picture manager, the stock history, the record card, "Delete". |
| `/wholesale/categories` | `src/app/(panel)/wholesale/categories/page.tsx` | `CategoriesView` | The categories in display order, dragged into place, with the visible switch and the product count. |
| `/wholesale/categories/new` | `src/app/(panel)/wholesale/categories/new/page.tsx` | `CategoryNewView` | The category form alone. |
| `/wholesale/categories/[id]` | `src/app/(panel)/wholesale/categories/[id]/page.tsx` | `CategoryView` | The category form with its picture, and the products of the category in order. |

The addresses are `routes.wholesaleProducts`, `routes.wholesaleProductNew`, `routes.wholesaleProduct(id)`, `routes.wholesaleCategories`, `routes.wholesaleCategoryNew` and `routes.wholesaleCategory(id)` in `src/lib/routes.ts`. Both lists are entries of the "Wholesale" group in `src/components/shell/nav.ts`.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `wholesale.read` | Opening the lists and the detail pages, the stock history, the export. |
| `wholesale.manage` | Creating, changing and deleting categories, products and SKUs, the order, the pictures, the stock, the import. |
| `catalog.read` | Searching the retail products in "Copy from retail". |

- The list and detail pages are wrapped in `RequirePermission permission="wholesale.read"`; the two "new" pages need `wholesale.manage`.
- The list queries (`useWholesaleCategories`, `useWholesaleProducts`) are not sent without `wholesale.read`.
- Without `wholesale.manage` the forms are disabled as a whole (`fieldset disabled`), the switches and drag handles are disabled, the row menu of a category and the "Delete" menu of a product are not rendered, and the buttons built with `ActionButton` stay visible, disabled, with a hint that names the missing permission.
- "Copy from retail" needs `wholesale.manage`; without `catalog.read` the button is blocked with the hint "Needs the permission "Catalogue: read" to find the retail product."

All permissions are listed in [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Categories

1. **Put them in order.** Drag a category by its handle, use Space and the arrow keys on the handle, or "Move up" / "Move down" in the row menu. The order is saved at once (`useReorderWholesaleCategories`): the list moves first and steps back if the API refuses, except for `WHOLESALE_CATEGORY_ORDER_INVALID`, where the API's list is loaded again.
2. **Hide or show.** Switching a category to hidden asks first ("Hide … from the wholesale site?" with the number of products in it); showing it again is sent at once. A hidden category and its products are not on the wholesale site.
3. **Delete.** Only an empty category can be deleted, after a confirmation. A category with products opens a dialog that explains why and links to its products (`/wholesale/products?categoryId=…`).
4. **Create.** `/wholesale/categories/new`: name (English required), visible switch, description, slug, an optional picture with its alt text. The category is created first; the picture and its alt text are sent afterwards. If the picture is refused the category exists anyway and the page of the category opens with a notice.
5. **Change.** On the page of the category only the changed fields are sent (`toCategoryPatch`). The alt text of the picture is saved through the picture's own endpoint when it changed. A new picture is uploaded at once, apart from "Save changes". The form follows the record when it changes underneath (`useFollowRecord`).
6. **Order the products of a category.** The card "Products in this category" lists every product of the category, whatever its status. Drag a product or type its place and press Enter; the order is a draft until "Save order" is pressed. On `WHOLESALE_PRODUCT_ORDER_INVALID` the list is loaded again and a notice asks to check and save once more.

### Products and SKUs

1. **Find.** The list filters by status, category and availability, searches by name, article number, brand and keywords (at least two characters) and sorts newest first, last changed first, by name or by article number. The filters live in the address (`useUrlState`).
2. **Switch availability.** The "Available" switch of a row sends `isAvailable` alone, shows the change at once and steps back if the API refuses.
3. **Create.** `/wholesale/products/new` sends one `POST` with the product and all its SKUs (`toProductInput`). Pictures chosen in the form are uploaded right after the creation in a second request; a refused upload does not undo the creation, and the page of the new product opens with a notice. "New product" from a list filtered by a category starts in that category.
4. **Change.** The page of a product saves in a sequence (`useSaveWholesaleProduct`): one `PATCH` with the changed product fields, then every removed SKU, every changed SKU and every added SKU, each in its own request. The sequence stops at the first refusal. What went through stays saved; the form shows "Saved: … Not saved: …" and keeps the rows that were not saved as they were typed, so that saving again sends what is left.
5. **Remove a SKU.** A saved SKU is marked for removal and removed when the product is saved, after a confirmation that names the SKUs. The last SKU cannot be removed: the row offers "Disable it instead" when the API answers `WHOLESALE_SKU_LAST`. A row that was never saved is simply taken out of the form.
6. **Delete a product.** In the "More actions" menu, in any status, after a confirmation that restates the SKUs, the number of pictures and the cartons on hand.

### Stock ledger

- A new SKU may carry an "Opening stock" in cartons (sent as `stock` on create, left out when 0).
- A saved SKU shows its cartons on hand with a "Set stock" button. The dialog (`StockDialog`) offers "Exact count" (sent as `quantity`) or "Add or remove" (sent as `delta`, typed as `24`, `+24` or `-4`) with an optional note, and restates the count now, the change and the count afterwards before anything is sent.
- A count below zero is allowed and shown in red as a shortage ("Short" on the SKU, "1 SKU short" on the product).
- The card "Stock history" (`StockHistoryCard`) lists every change of the product, newest first, 25 per page, with a filter by SKU: when, SKU, reason, cartons, before and after, who, note. The reasons are "Adjusted", "CSV import" and "Quotation accepted"; an entry of an accepted quotation links to the quotation.

### Pictures

The product page reuses the picture manager of the retail catalogue (`ImageManager` from `src/features/catalogue/image-manager.tsx`) with the wholesale endpoints handed in by `wholesaleImages(id)`: upload, order, replace, alt text, delete. A wholesale product holds at most 12 pictures (`IMAGE_LIMITS.wholesaleProduct`). A category has one picture (`CategoryPicture` from `src/features/catalogue/category-picture.tsx`). The picture rules are described in [products](products.md). A wholesale picture is stored as uploaded: the gallery has no "Keep as uploaded" box and no note on how a picture was framed, which belong to the retail pack sizes only (`framed` on the target of `variantImages`).

### Copy from retail

"Copy from retail" on the product list (`CopyFromRetailDialog`): search a retail product (at least two characters, debounced, eight results), choose a wholesale category, tick the pack sizes to include and type the packs per carton of each (default 1), and choose whether the pictures are copied. The panel sends `POST …/products/from-retail` with `status: "draft"`. The copy is a draft, every SKU starts with a stock of 0, the article numbers are generated by the API, and the two products are not linked afterwards. The page of the copy opens.

### The sheets (CSV import and export)

"Import & export" on both lists opens the dialog of the retail catalogue (`ImportExportButton` from `src/features/catalogue/import-export-dialog.tsx`) with the wholesale catalogue as its parameter (`WHOLESALE_SHEETS` in `src/features/wholesale/sheets.ts`): the wholesale endpoints, the column rules shown to the admin, the permission `wholesale.manage`, the example files `public/templates/wholesale-products-example.csv` and `wholesale-categories-example.csv`. A product row is one SKU; the `stock` column sets the cartons on hand and is recorded in the stock history as an import. The flow itself (preview, then import in the mode that was previewed) is described in [catalogue import and export](catalogue-import-export.md).

## Rules and calculations

The panel mirrors the API's validation (section 10 of the backend specification) in `product-schema.ts` and `category-schema.ts` so that most refusals are shown before a request is sent.

| Field | Checked in the panel |
| ----- | -------------------- |
| Name | English required, at most 160 characters per language. |
| Slug | Lower-case letters, digits and single hyphens, at most 120 characters. May be empty on a new record (the API generates it); an existing product keeps one. |
| Subtitle, short description | At most 300 characters per language. |
| Description, food texts | At most 20,000 characters per language. |
| Highlights | One per line, at most 20 per language, 200 characters each. |
| Brand, origin, manufacturer | At most 80, 120 and 500 characters. |
| Search keywords | At most 30, each 2 to 60 characters. |
| Pack size | 0.001 to 1,000,000 with at most three decimals; unit `g`, `kg`, `ml`, `l` or `pcs`. |
| Packs per carton | A whole number from 1 to 1,000. |
| Article number | 2 to 40 characters (`A–Z`, digits, dot, underscore, hyphen), sent upper-case. Optional on a new SKU, required on a saved one. |
| SKU set (`rowProblems`) | 1 to 20 SKUs, all of one unit family, no pack size with the same carton twice, no article number twice. |
| Opening stock, stock change | Whole cartons from -1,000,000 to 1,000,000; a note of at most 500 characters. |
| VAT rate | The shared rule `zVatRate`; the buttons "7 %" and "19 %" fill it. See [money, VAT and units](../business-logic/money-vat-and-units.md). |
| Position | 0 to 1,000,000; empty on a new product means last. |
| Picture alt text of a category | At most 300 characters per language. |

What the API decides and the panel only shows: the carton label and its content (`carton.label`, `carton.content.label`), generated article numbers and slugs, `stock.quantity` and `stock.shortSkus` of a product, the status of the wholesale site. The stock dialog computes the count afterwards only to restate it; the number shown after saving is the API's.

Units: stock is whole cartons; pack sizes are in the unit chosen; times are German time (Europe/Berlin).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/wholesale/categories` | Category list, category page, the category selects | `api.wholesaleCategories.list` |
| `POST`, `PATCH`, `DELETE …/categories[/{id}]` | Create, change, delete a category | `create`, `update`, `remove` |
| `PUT …/categories/order` | The order of the categories | `reorder` |
| `GET …/categories/{id}/products`, `PUT …/products/order` | The products of a category and their order | `products`, `reorderProducts` |
| `PUT`, `PATCH`, `DELETE …/categories/{id}/image` | The picture of a category and its alt text | `putImage`, `patchImage`, `removeImage` |
| `GET /v1/admin/wholesale/products` | Product list | `api.wholesaleProducts.list` |
| `GET`, `POST`, `PATCH`, `DELETE …/products[/{id}]` | One product | `get`, `create`, `update`, `remove` |
| `POST …/products/from-retail` | Copy from retail | `fromRetail` |
| `POST …/{id}/skus`, `PATCH`, `DELETE …/skus/{skuId}` | SKUs | `addSku`, `updateSku`, `removeSku` |
| `PUT …/skus/{skuId}/stock` | Set stock | `setStock` |
| `GET …/{id}/stock-movements` | Stock history | `stockMovements` |
| `POST …/{id}/images`, `PUT …/images/order`, `PUT`, `PATCH`, `DELETE …/images/{imageId}` | Pictures of a product | `uploadImages`, `reorderImages`, `replaceImage`, `patchImage`, `removeImage` |
| `POST /v1/admin/wholesale/import/preview`, `POST …/import`, `GET …/export` | The sheets | `api.wholesaleSheets.preview`, `run`, `export` |
| `GET /v1/admin/products` | The search of "Copy from retail" | `useProducts` of `src/features/catalogue/queries.ts` |

All functions are in `src/lib/api/endpoints/wholesale.ts`. `api.wholesaleCategories.get` exists there but no view calls it: the category page reads the category from the list.

Query keys are `queryKeys.wholesale.*` in `src/lib/api/query-keys.ts` (`categories`, `categoryProducts`, `products`, `product`, `stockMovements`). Every write carries `meta.invalidates = invalidation.wholesale`, which reloads everything under `wholesale` and under `quotations`, because the quotation pages show the stock of the SKUs. The answer of a write replaces the cached record at once (`keepCategory`, `keepProduct`).

Errors land where they belong (`productErrorField`, `categoryErrorField`):

| Code | Shown |
| ---- | ----- |
| `WHOLESALE_PRODUCT_SLUG_TAKEN`, `WHOLESALE_CATEGORY_SLUG_TAKEN` | Under the English slug. |
| `WHOLESALE_CATEGORY_NOT_FOUND` | Under the category select. |
| `WHOLESALE_SKU_TAKEN` | Under the article number of the row. |
| `WHOLESALE_SKU_INVALID` | Above the SKU table ("The SKUs do not fit together"). |
| `WHOLESALE_SKU_LAST` | At the row, with "Disable it instead". |
| `VALIDATION_FAILED` | On the named fields (`applyFieldErrors` with `PRODUCT_FIELD_ALIASES` and `skuFieldAliases`). |
| `WHOLESALE_PRODUCT_NOT_FOUND` | The page says "This product does not exist". |

The sentences come from `src/lib/api/error-text.ts`. How the panel talks to the API is described in [`api/README.md`](../api/README.md).

## Source files

| File | Role |
| ---- | ---- |
| `src/features/wholesale/products-view.tsx` | The product list. |
| `src/features/wholesale/product-new-view.tsx` | The page of a new product. |
| `src/features/wholesale/product-view.tsx` | The page of a product: header, jump links, record card, delete. |
| `src/features/wholesale/product-form.tsx` | The product form for both cases, the save sequence and where refusals are placed. |
| `src/features/wholesale/sku-rows.tsx` | The SKU table of the form. |
| `src/features/wholesale/product-schema.ts` | Validation, form defaults, what the API gets (`toProductInput`, `planOf`), error placement. |
| `src/features/wholesale/stock-dialog.tsx`, `stock-history.tsx` | "Set stock" and the ledger card. |
| `src/features/wholesale/rules.ts` | Words for cartons and shortages, `readStockChange`. |
| `src/features/wholesale/copy-from-retail.tsx` | The "Copy from retail" dialog. |
| `src/features/wholesale/categories-view.tsx`, `category-view.tsx` | The category list; the category form, its picture and its products in order. |
| `src/features/wholesale/category-schema.ts` | Validation and requests of a category. |
| `src/features/wholesale/sheets.ts` | The wholesale parameters of the import and export dialog. |
| `src/features/wholesale/queries.ts` | Every read and write, `wholesaleImages`. |
| `src/lib/api/endpoints/wholesale.ts`, `src/lib/api/types/wholesale.ts` | Endpoint functions, types and `WHOLESALE_RULES`. |
| `src/features/wholesale/wholesale-flows.test.tsx`, `product-schema.test.ts`, `rules.test.ts` | Component and unit tests. |
| `e2e/wholesale.spec.ts` | Browser tests. |
| `mocks/modules/wholesale.ts`, `mocks/modules/wholesale-sheets.ts` | The mock API. |

## Not built, limits and known gaps

- No prices in the wholesale catalogue, by design of the API: prices exist only on quotation lines.
- The stock of a SKU cannot be typed in the SKU row once the SKU is saved; it changes only through "Set stock", an import or an accepted quotation, because the API refuses `stock` on `PATCH …/skus/{skuId}`.
- A copy from retail is always created as a draft; the panel does not offer another status although the API accepts `status`.
- The stock history has no export and no filter by reason or date; the API offers only `skuId` and pages.
- `WHOLESALE_RULES.imagesMax` in `src/lib/api/types/wholesale.ts` is not read anywhere; the limit in use is `IMAGE_LIMITS.wholesaleProduct` in `src/lib/api/types/catalog.ts` (both are 12).
- Comments in the source still name the backend documents by their old path (`doc/WHOLESALE_CATALOG.md`); the copies are now under `docs/reference/backend/`.
