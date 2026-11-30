# Categories

**Status:** Implemented
**API reference:** section 7 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/product-display-order.md`](../reference/backend/product-display-order.md)

The tree of the retail shop, at most three levels deep. A product belongs to one category. An admin creates, moves, orders, hides and deletes categories here, gives each a picture and a way of listing its pack sizes, and sets the order of the products directly in a category.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/categories` | `src/app/(panel)/catalogue/categories/page.tsx` | `CategoriesView` (`src/features/catalogue/categories-view.tsx`) | The tree with the visibility switch, the product count, the row menu and the import and export button. |
| `/catalogue/categories/{id}/products` | `src/app/(panel)/catalogue/categories/[id]/products/page.tsx` | `CategoryProductsView` (`src/features/catalogue/category-products-view.tsx`) | The products directly in the category, in display order. |

Addresses are `routes.categories` and `routes.categoryProducts(id)` in `src/lib/routes.ts`. A category has no page of its own: it is created and changed in a dialog (`CategoryDialog`). The navigation entry is "Categories" in the group "Catalogue".

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | Both pages; the category list is only asked of the API with it (`useCategories`). |
| `catalog.manage` | Create, edit, move, reorder, hide and show, delete, the picture, saving a product order, the import. |

Without `catalog.manage`: the row menu is not rendered, the name still opens the dialog but its fields are disabled and its button says "Close", the drag handles and the visibility switch are disabled, the position of a product is plain text instead of a field, and "New category" and "Save order" are `ActionButton`s with a hint. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Read the tree

The API answers a flat list in display order with `level` and `parentId`; `buildTree` (`category-tree.ts`) makes the tree. A row shows the thumbnail, the English name, the German name or a badge "German is missing", a badge "Hidden", the switch, and the product count as a link to the product list filtered by the category. The count includes the categories below.

### Create and edit

"New category", "Add a sub-category" (row menu, not on level 3) and "Edit" open `CategoryDialog` (`category-dialog.tsx`). A click outside does not close it while something is unsaved.

| Field | Notes |
| ----- | ----- |
| Name | English required, German optional, 160 characters. |
| Parent | "None: a main category" or a category from `parentChoices`: never itself, nothing below it, and no parent that would push it or what is below it past level 3. Changing it moves the category with everything below it, to the last place there. |
| Visible in the shop | Default on. |
| How the shop lists the pack sizes | `listingView`: one card per product, one card per pack size with the sizes of a product together, or one card per pack size in rounds (the default, `variants_by_size`). |
| Price rule of this category | Four optional values that override the shop's rule for the products here and below. See [`pricing-and-supplier.md`](pricing-and-supplier.md). |
| Goods that are not food | `nonFood`: the food checks before activation do not apply here and below. See [`pricing-and-supplier.md`](pricing-and-supplier.md). |
| Picture and its description | See "Picture". |
| Tagline, Description, SEO title, SEO description | 300; 20,000; 300; 300 characters per language. |
| Address in the shop (slug) | Generated from the name when empty on a new category; cannot be emptied afterwards. |

A new category sends `POST /categories` with what is filled (`toCategoryInput`). An existing one sends `PATCH /categories/{id}` with only what changed (`toCategoryPatch`); translated objects go whole. When the price rule changed, the toast says that the calculated prices below were calculated again.

### Picture

One picture per category (`category-picture.tsx`), under the same file rules as product pictures (`imageProblem` in `image-rules.ts`). On an existing category a chosen file is uploaded at once with `PUT …/image` and the delete asks first. On a new category the file is kept in the form and uploaded right after the creation; a refused upload keeps the category and says "created without its picture". The description (alt text, 300 characters per language) is a field of the form and saved through `PATCH …/image` when it changed. The reason is in [`DECISIONS.md`](../../DECISIONS.md), "What the API cannot do".

### Order

Categories of one parent are reordered by dragging the handle, with the keyboard on the handle (Space, arrow keys), or with "Move up" and "Move down" in the row menu (`SortableList` in `sortable.tsx`). Each change sends `PUT /categories/order` with the parent and every child id. The tree follows at once (`reorderSiblings`); on a refusal the old order comes back, except for `CATEGORY_ORDER_INVALID`, where the tree is loaded again. Moving to another parent is done in the dialog, not by dragging.

### Hide and show

The switch of a row. Showing saves at once. Hiding asks first, with the number of products in it and below and the number of sub-categories.

### Delete

Only an empty category is offered for deletion: the panel checks `productCount === 0` and no children before asking. Otherwise `NotEmptyDialog` explains what is still in it and offers "Open the products" and "Hide it instead". The confirmation says when the picture goes with it.

### The products of a category in order

"Product order" in the row menu (disabled while the count is 0) opens `/catalogue/categories/{id}/products`. The page lists the products directly in the category, every status, with place, thumbnail, name, status and pack sizes. A row is moved by dragging, by keyboard, or by typing its place (1 first; Enter or leaving the field moves it; an invalid number is put back). The page keeps a draft; "Save order" sends the whole list once with `PUT /categories/{id}/products/order`, and the answer replaces the list. "Discard changes" drops the draft. An unsaved draft is guarded (`UnsavedGuard`). A note links the sub-categories, which have an order of their own.

When the API answers `CATEGORY_PRODUCT_ORDER_INVALID`, the page names the products from `details.unknown` that left the category, drops the draft and loads the list again.

## Rules and calculations

- Three levels at most (`MAX_CATEGORY_LEVEL`).
- Slug: lower-case letters, digits, single hyphens, up to 120 characters (`category-schema.ts`).
- The API counts positions from 0; the order page shows places from 1.
- The product count of a category includes its sub-categories, but the order page lists only the products directly in it. A parent whose products all sit in sub-categories has an enabled "Product order" that opens an empty list with the links to the sub-categories.
- The saved product order reaches the shop "within five minutes" according to the toast; that is the backend's cache, see `product-display-order.md`.
- Listing views and where the shop uses them: `product-display-order.md`, sections 4 and 8.

## API calls

All in `categoriesApi` (`src/lib/api/endpoints/catalog.ts`), reached as `api.categories`.

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /categories` | The tree, the category selects of the product form and list | `list` |
| `POST /categories` | Create | `create` |
| `PATCH /categories/{id}` | Edit, move, hide and show | `update` |
| `PUT /categories/order` | Order among siblings | `reorder` |
| `DELETE /categories/{id}` | Delete | `remove` |
| `GET /categories/{id}/products` | The order page | `products` |
| `PUT /categories/{id}/products/order` | Save the product order | `reorderProducts` |
| `PUT`, `PATCH`, `DELETE /categories/{id}/image` | Picture, its description, its removal | `putImage`, `patchImage`, `removeImage` |

Query keys: `categories.list()` and `categories.products(id)`. Create, edit and delete invalidate `invalidation.catalog`; the picture calls and the reorder invalidate `categories.all`; saving a product order writes the answer into `categories.products(id)` and invalidates `products.all`.

Errors placed at a field (`categoryErrorField`): `CATEGORY_PARENT_INVALID` and `CATEGORY_TOO_DEEP` at Parent, `CATEGORY_SLUG_TAKEN` at the English slug. `CATEGORY_HAS_CHILDREN` and `CATEGORY_HAS_PRODUCTS` have sentences in `src/lib/api/error-text.ts` for the case that the list was stale. See [`api/README.md`](../api/README.md).

## Source files

| File | Role |
| ---- | ---- |
| `src/features/catalogue/categories-view.tsx` | The tree page, hide and delete dialogs. |
| `src/features/catalogue/category-dialog.tsx` | The form in a dialog. |
| `src/features/catalogue/category-schema.ts` | Schema, converters, listing view labels, error placement. |
| `src/features/catalogue/category-tree.ts` | Tree helpers: `buildTree`, `parentChoices`, `reorderSiblings`, `categoryPath`, `moveItem`. |
| `src/features/catalogue/category-picture.tsx` | The picture inside the form. |
| `src/features/catalogue/category-products-view.tsx` | The product order page. |
| `src/features/catalogue/sortable.tsx` | Drag and keyboard ordering, shared with banners and pictures. |
| `src/features/catalogue/queries.ts` | Queries and mutations (section "Categories"). |
| `src/features/catalogue/category-tree.test.ts`, `category-products-flows.test.tsx`, `catalogue-flows.test.tsx` | Tests. |
| `mocks/modules/catalog.ts` | The mock API. |

Import and export of categories: [`catalogue-import-export.md`](catalogue-import-export.md). The wholesale categories are a separate, flat list: [`wholesale-catalogue.md`](wholesale-catalogue.md).

## Not built, limits and known gaps

- A category cannot be moved to another parent by dragging; only in the dialog.
- No bulk actions and no search in the tree.
- `GET /categories/{id}` is offered by the API and has an endpoint function (`get`) and a query key (`categories.detail`), but nothing calls them: the panel always works from the whole list.
- The picture of a category is never part of a sheet.
