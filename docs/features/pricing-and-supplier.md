# Pricing and supplier

**Status:** Partial
**API reference:** section 31 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/supplier-import.md`](../reference/backend/supplier-import.md)

The retail catalogue comes from the supplier's daily file, and selling prices are calculated from buying prices by a price rule the admin sets. The panel has the pricing half: the price rule of the shop with the safety buffer, the brand list and the switch "Check before activation"; the buying price, the price mode and an own price rule on every pack size; own values of the rule on a product and on a category; and a block "Pricing" on the product page that shows how each price comes about and what it earns. The supplier half (uploading the file, the review list, merging products, the readiness checklist) is **not built**; see the last section for the exact list.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/pricing` | `src/app/(panel)/settings/(shop)/pricing/page.tsx` | `PricingSection` (`src/features/settings/pricing-section.tsx`) | Two cards: "Price rule" (with the safety buffer and the check before activation) and "Brand list". |
| `/catalogue/products/{id}` | `src/app/(panel)/catalogue/products/[id]/page.tsx` | `PricingPanel` (`src/features/catalogue/pricing-panel.tsx`), in the side column | The block "Pricing": one pack size at a time, and the price rule of the product. |
| `/catalogue/products/{id}` and `/catalogue/products/new` | same, and `…/products/new/page.tsx` | `VariantRows` (`src/features/catalogue/variant-rows.tsx`) | In every pack-size row: buying price, "Price follows the buying price", "Price rule of this pack size". |
| `/catalogue/categories` | `src/app/(panel)/catalogue/categories/page.tsx` | `CategoryDialog` (`src/features/catalogue/category-dialog.tsx`) | The section "Price rule of this category" and the switch "Goods that are not food". |

"Pricing & supplier" is a tab of the shop settings (`SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx`). The product and category pages as a whole are described in [`products.md`](products.md) and [`categories.md`](categories.md).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `catalog.read` | Seeing the tab "Pricing & supplier", the block "Pricing", buying prices, markups and the supplier's line. |
| `catalog.manage` | Saving the price rule, the brand list, a product's or category's own rule, and the pack-size rows. |

- Without `catalog.read` the supply endpoints are not asked (`useSupplySettings`, `useProductPricing`), and the tab is hidden. The settings area opens for a role that holds only `catalog.read`, with this tab alone.
- With `catalog.read` only, the forms are shown locked: fields disabled, the brand list read-only with "Your role can read the list, not change it.", save buttons disabled with a hint.
- The link to "Order costs" under the price rule is shown only with `finance.read`.

See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Set the price rule of the shop

Card "Price rule" on `/settings/pricing`.

| Field | Sent as | Limit |
| ----- | ------- | ----- |
| Fulfilment cost (%) | `pricing.fulfilmentPercent` | 0 to 1000, two decimals |
| Other expenses (%) | `pricing.extraPercent` | 0 to 1000, two decimals |
| Other expenses per pack (euros) | `pricing.extraAmount`, whole cents | up to €1,000.00 |
| Markup (%) | `pricing.markupPercent` | 0 to 1000, two decimals |
| Safety buffer (units) | `safetyUnits` | whole, 0 to 1000 |
| Check before activation (switch) | `publishCheck` | |

- An example under the fields follows the typing: a pack bought for €1.38 at 7 % VAT, step by step to the selling price (€2.19 with 10 % and 35 %). It is the panel's own calculation (`priceFromCost`), shown as an illustration.
- **A changed value of the rule is confirmed first**: "Change the price rule of the shop?" lists each changed value as before → after and says that every price that follows a buying price is calculated again at once. A change of the buffer or the switch alone is saved without asking.
- The card sends `safetyUnits`, `pricing` and `publishCheck` and leaves `brands` out, so the list stays. The message afterwards says how many calculated prices changed (`repriced`).
- **Safety buffer**: units of the supplier's stock that are never offered. It applies from the next upload of the supplier's file; the page says so.
- **Check before activation**: on, the API lets a product be activated only when it is complete (a category, and for food the German name, ingredients, allergens and the responsible business). The panel only switches it; see the gaps below.

### Keep the brand list

Card "Brand list" on the same page: rows of a prefix (the text before the colon in the supplier's names, up to 60 characters) and a brand (up to 80 characters; empty means "not a brand"). At most 2,000 rows. A filter field narrows the rows shown; "Add a prefix" puts a new row first.

- The panel refuses an empty prefix and two rows for one prefix, compared as the import compares them (`prefixKey`: case, accents and punctuation do not matter), because the API would merge them silently.
- "Save the brand list" sends the list together with the rule and the buffer **as they are saved**, which the API requires and which recalculates nothing. The list is used for products created from the next upload on.

### Give a pack size its buying price and price mode

In each row of the pack-size table (`Row` in `variant-rows.tsx`, schema in `product-schema.ts`):

| Control | Field | Notes |
| ------- | ----- | ----- |
| Buying price | `cost` | Euros with up to six decimals, up to €100,000; sent as cents with up to four decimals (`parseCost`). Emptied on a saved pack size: sent as `null`, which removes it. |
| Price follows the buying price | `priceMode` | On is `auto`, off is `manual`. |
| Regular price | `regularPrice` | Read-only while the switch is on. |

- While the switch is on, the form **never sends a regular price** for a saved pack size: the API would take a price without a mode as the admin's and make the pack size `manual` (`toVariantPatch`).
- The hint under the price says what will happen: "Calculated from the buying price.", "Calculated. After saving: about €2.19." (when the typed buying price or rule gives another price), or "Calculated, but there is no buying price yet: it stays as it is."
- A **new** pack size needs a regular price even in `auto`. The form fills in what the rule gives and locks the field; while the rule is not known or there is no buying price, the price is typed.

### Give a pack size a price rule of its own

Under the buying price every row has "Price rule of this pack size": the four values of the rule, each optional. Under an empty field stands the value that counts instead and who sets it ("Empty: 35 % from the shop."). "Follow the product" empties the four fields. The values are saved with the row as `priceRule`: only the values that are set, as a whole when one changed, and `null` when none is left. A row with a saved rule carries the badge "Own price rule". For a pack size priced by hand the row says that its rule changes only the profit shown, not the price.

### Give a product or a category its own values

- **Product**: the form "Price rule of this product" at the foot of the block "Pricing". Saved by itself with `PATCH /products/{id}` (`pricing`, or `null` when every field is empty). Saving values that are already there says "Nothing to save".
- **Category**: the section "Price rule of this category" in the category dialog, saved with the dialog (`pricing`). The switch "Goods that are not food" (`nonFood`) is next to it; it counts for the categories below and switches off the food checks before activation.

In both, an empty field shows the inherited value and its source. The API calculates the prices under the product or category again in the same request.

### Read how a price comes about

The block "Pricing" asks `GET /supply/products/{id}/pricing` and shows the pack size chosen in its select:

- badges "Follows the buying price" or "Price set by hand", "On sale", "Own price rule";
- the calculation: buying price, fulfilment cost and markup each with its percentage and who sets it (the shop, the category, this product, this pack size), other expenses when not 0, price before VAT, VAT, calculated price;
- what customers pay now, and what that earns: the price without VAT, the costs of the pack, the profit per pack, and the profit as a markup on the costs and as a margin of the price;
- a warning "This price is below what the pack costs" when the profit is negative, or a note when a price set by hand differs from what the rule would give;
- the supplier's line the pack size follows: its name, the quantity at the supplier, when it was last in the file, "Not in the supplier's file since …", and hints as badges.

Without a buying price the block says that nothing can be calculated. Every figure is the API's.

## Rules and calculations

How a selling price is calculated, the four levels of the rule and the two price modes are explained once, in [`business-logic/pricing-and-profit.md`](../business-logic/pricing-and-profit.md). Specific to these screens:

- Percentages are plain numbers (35 is 35 %), read by `parseRulePercent`; amounts are euros read as whole cents; the buying price keeps its decimals (`0.662258` euros is 66.2258 cents).
- The panel calculates a price in three places, all previews: the example of the settings page, "about €x" under a regular price, and the regular price a new `auto` pack size is sent with (which the API then calculates over). They use `priceFromCost` and `resolveRule` in `src/features/supply/pricing.ts`, with the category and VAT rate as the form has them.
- An override is replaced as a whole on every write; `toOverride` sends only the values that are set and `null` when none is.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/supply/settings` | Both cards; the inherited values under empty fields | `api.supply.getSettings` (`src/lib/api/endpoints/supply.ts`) |
| `PUT /v1/admin/supply/settings` | Saving the rule card or the brand list | `api.supply.putSettings` |
| `GET /v1/admin/supply/products/{id}/pricing` | The block "Pricing" | `api.supply.productPricing` |
| `PATCH /v1/admin/products/{id}` with `pricing` | The rule of a product | product calls in `src/lib/api/endpoints/catalog.ts` |
| `POST` / `PATCH …/products/{id}/variants…` with `cost`, `priceMode`, `priceRule` | The pack-size rows | same |
| `POST` / `PATCH /v1/admin/categories…` with `pricing`, `nonFood` | The category dialog | same |

Query keys: `supply.settings` and `products.pricing(id)`. The second is a key of the products, so whatever loads a product again loads its pricing again. A save of the supply settings writes the answer into the cache and invalidates `products.all`, because prices changed. Failures: a failed load shows a notice with "Try again"; a refused brand list shows the API's sentence in the card; field errors of the forms land on their fields.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/pricing-section.tsx` | `PricingSection`: `PriceRuleForm`, `BrandList`, `brandProblems`, `prefixKey`, `repricedText`. |
| `src/features/supply/pricing.ts` | `priceFromCost`, `resolveRule`, `categoryOverrides`, the readers and schemas of the rule and of an override. |
| `src/features/supply/queries.ts` | `useSupplySettings`, `useSaveSupplySettings`, `useProductPricing`, `inheritedRule`. |
| `src/features/supply/rule-fields.tsx` | `RuleOverrideFields`: the four optional fields, shared by pack size, product and category. |
| `src/features/catalogue/pricing-panel.tsx` | `PricingPanel`, `VariantBreakdown`, `ProductRuleForm`. |
| `src/features/catalogue/variant-rows.tsx`, `product-schema.ts`, `product-form.tsx` | The row fields, `toVariantInput` / `toVariantPatch`, and the `quote` that previews a price. |
| `src/features/catalogue/category-dialog.tsx`, `category-schema.ts` | The rule and `nonFood` of a category. |
| `src/lib/api/types/supply.ts` | `PriceRule`, `PricingOverride`, `SupplySettings`, `ProductPricing`, `PRICE_RULE_LIMITS`. |
| `src/features/supply/pricing.test.ts`, `pricing-flows.test.tsx`, `src/features/catalogue/variant-pricing.test.ts` | The calculation and the levels; the settings page, the block, the rows, the category; what a row sends. |
| `mocks/pricing.ts`, `mocks/modules/supply.ts` | The mock: a port of the API's price calculation, and the three supply calls. |

## Not built, limits and known gaps

The brief [`archive/prompts/2026-11-supply-pricing-images.md`](../archive/prompts/2026-11-supply-pricing-images.md) had seven steps. Checked against the code:

| Step | What | State |
| ---- | ---- | ----- |
| 1 | Pictures per pack size | Built. See [`products.md`](products.md). |
| 2 | Pricing settings (rule, buffer, brands, switch) | Built. |
| 3 | Buying price, price mode, the block "Pricing", overrides on product and category; plus a rule per pack size (brief [`2026-11-sku-price-rule.md`](../archive/prompts/2026-11-sku-price-rule.md)) | Built. |
| 4 | The check before activation on the product page | **Not built.** |
| 5 | Uploading the supplier's file | **Not built.** |
| 6 | The review list of supplier lines | **Not built.** |
| 7 | Merging two products | **Not built.** |

What that means in the code: `src/lib/api/endpoints/supply.ts` has three functions only, and the mock has the same three calls.

- **No page "Supplier file"**: no call of `POST /supply/import/preview`, `POST /supply/import` or `GET /supply/imports`, and no handling of `SUPPLY_FILE_INCOMPLETE`. Until it exists the file is uploaded from the terminal of the API (`npm run supply:import`, see the backend document).
- **No page "Supplier lines"**: no call of `GET /supply/items/counts`, `GET /supply/items`, `PATCH /supply/items/{id}` or `POST /supply/items/{id}/resolve`.
- **No merge**: no call of `POST /supply/products/{id}/merge`.
- **No readiness checklist**: `GET /products/{id}/readiness` is not called, `publishWaivers` is not in the product types or the form, and `PRODUCT_NOT_READY` is not among the codes the panel knows (`src/lib/api/errors.ts`, `error-text.ts`). With the switch on, activating an incomplete product is refused by the API, and the panel reports the unknown code as an internal error: a general sentence, without the list of what is missing and without a way to waive a check.
- The safety buffer and the brand list are therefore settings for an upload the panel cannot start yet.
- The source of a value under an empty field is resolved in the panel from the settings and the category list (`inheritedRule`); the block "Pricing" shows the API's own `sources`.
