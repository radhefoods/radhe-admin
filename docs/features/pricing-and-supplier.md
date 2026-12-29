# Pricing and supplier

**Status:** Partial
**API reference:** section 31 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/supplier-import.md`](../reference/backend/supplier-import.md)

The retail catalogue comes from the supplier's daily file, and selling prices are calculated from buying prices by a price rule the admin sets. The panel has the pricing half: the price rule of the shop with the safety buffer, the brand list and the switch "Check before activation"; the buying price, the price mode and an own price rule on every pack size; own values of the rule on a product and on a category; and a block "Pricing" on the product page that shows how each price comes about and what it earns. Since 7 December 2026 the rule is a **margin**: two values, fulfilment and margin, each a share of the result ([`DECISIONS.md`](../../DECISIONS.md), "From markup to margin"). The supplier half (uploading the file, the review list, merging products, the readiness checklist) is **not built**; see the last section for the exact list.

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
| `catalog.read` | Seeing the tab "Pricing & supplier", the block "Pricing", buying prices, margins and the supplier's line. |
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
| Fulfilment (%) | `pricing.fulfilmentPercent` | 0 to 99.99, two decimals |
| Margin (%) | `pricing.marginPercent` | 0 to 99.99, two decimals |
| Safety buffer (units) | `safetyUnits` | whole, 0 to 1000 |
| Check before activation (switch) | `publishCheck` | |

- The card says how the two values work: "Fulfilment and margin are shares of the result: price without VAT = buying price ÷ (1 − fulfilment) ÷ (1 − margin)." A value of 100 and more is refused with "A margin must be below 100 %.": a share of 100 % has no price.
- An example under the fields follows the typing: a pack bought for €100.00 at 7 % VAT, row by row: buying price, fulfilment, buying cost without VAT, VAT of the supplier, paid to the supplier, margin, price without VAT, VAT, selling price, VAT to pay. With 10 % and 40 % it reads 100.00 → 111.11 → 185.18 → 198.14, the owner's example. It is the panel's own calculation (`priceFromCost`), shown as an illustration.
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
| VAT of the supplier | `costVatRate` | Optional. Percent, 0 to 100, sent in hundredths of a percent (`7` is `700`). Empty: the VAT rate of the product counts. Emptied on a saved pack size: sent as `null`. It changes no price, only what the supplier is paid and the VAT left to pay. |
| Price follows the buying price | `priceMode` | On is `auto`, off is `manual`. |
| Regular price | `regularPrice` | An input also while the switch is on (since 2026-12-28): typing it changes the margin of the pack size. Read-only only on a new row whose price the rule filled in. |

- A **new** pack size needs a regular price even in `auto`. The form fills in what the rule gives and locks the field; while the rule is not known or there is no buying price, the price is typed.

### Regular price and margin while the switch is on

On a saved pack size in `auto`, regular price and margin are the two ends of one calculation (API reference, section 31, "Regular price and margin"). The admin types either and the API answers the other. The panel calculates neither.

- **The call.** `POST …/variants/{variantId}/price-calculation` (`api.products.priceCalculation`), 400 ms after the typing rests and when the field is left (`usePriceLink` in `price-link.ts`). It saves nothing. It is asked exactly what a save would send of the price (`priceCalculationInput`), so the answer is what the save will store.
- **A regular price typed**: the body is `{ regularPrice }`, and `rule.marginPercent` of the answer goes into the Margin field. **A margin typed**: the body is `{ priceRule }` with the own values of the pack size, and `regularPrice` of the answer goes into the Regular price field. A buying price, a VAT rate of the supplier and a fulfilment of the pack size go along only while the form holds values for them that are not saved; when one of them changes after a price or a margin was typed, the API is asked again.
- **Which one was changed last** is kept in the row (`priceLead`: `""`, `price` or `margin`). It is not a field of the pack size.
- **Saving** (`pricePatch`). Price last: `priceMode: "auto"` together with `regularPrice`, because a price without a mode would make the pack size `manual`. The margin in the field is never sent with it: a margin that differs from the one in force would count before the price. A changed fulfilment goes along with the margin as it was loaded. Margin last: `priceRule` as before, without a regular price. Neither: as before, nothing of the price.
- **`exact: false`**: no margin gives the price typed. When the field is left it takes `regularPrice` of the answer, and the hint says "No margin gives exactly €16.13. The nearest price is €16.12."
- **`400 PRODUCT_PRICE_INVALID` with `details.lowestPrice`**, from the calculation and from the save: "This price is below what the pack costs. The lowest price is €10.70. To sell for less, switch off 'Price follows the buying price'." under the Regular price field (`errorMessage`). The margin stays as it was.
- **`cost: null`**: no buying price, nothing to calculate. The margin stays as it was, and the price is saved as typed.
- **The hint under the price**: "Changing the price changes the margin of this pack size. The buying price, fulfilment and VAT stay as they are." Two notes of before stay: "Calculated. After saving: about €2.73." while neither price nor margin was typed and the buying price or rule in the form gives another price, and "Calculated, but there is no buying price yet: it stays as it is."
- **One limit of the API**: a regular price that equals the one the pack size has is not taken as typed. With another buying price or fulfilment in the same form, the save calculates a new price by the margin in force; the hint then says "Calculated. After saving: about …" with the price of the answer.
- Switching the switch off gives the price back to the admin: a margin the API answered for a typed price is taken out of the field again.

### Give a pack size a price rule of its own

Under the buying price every row has "Price rule of this pack size": the two values of the rule, each optional. Under an empty field stands the value that counts instead and who sets it ("Empty: 40 % from the shop."). "Follow the product" empties the two fields. The values are saved with the row as `priceRule`: only the values that are set and that differ from the level above, as a whole when the admin changed one, and `null` when none is left (see "A rule that says nothing new is not saved" below). A row with a saved rule carries the badge "Own price rule". For a pack size priced by hand the row says that its rule changes only the profit shown, not the price.

### Give a product or a category its own values

- **Product**: the form "Price rule of this product" at the foot of the block "Pricing". Saved by itself with `PATCH /products/{id}` (`pricing`, or `null` when no value of its own is left). Saving values the product has already, or values it follows anyway, says "Nothing to save".
- **Category**: the section "Price rule of this category" in the category dialog, saved with the dialog (`pricing`), as typed: a category is a level others follow, so its values are not compared with the shop's. The switch "Goods that are not food" (`nonFood`) is next to it; it counts for the categories below and switches off the food checks before activation.

In both, an empty field shows the inherited value and its source. The API calculates the prices under the product or category again in the same request.

### A rule that says nothing new is not saved

A product or a pack size that carries a copy of the rule above it stops following: a later change of the shop's rule would not reach it. So the forms of a product and of a pack size (`overrideChange`, `withoutRepeats` in `pricing.ts`):

- send **nothing** for a rule the admin did not touch, whatever is stored. A stored value with more than two decimals is shown with two and is not sent back because of that;
- leave out a value that equals the value of the level above, compared at two decimals. The field then says "The same as the shop: it is not stored, and the value keeps following.";
- send `null` when no value of its own is left, which removes the rule.

When the admin changes one of two stored values, the other is sent along as the form shows it, at two decimals, because the API replaces a rule as a whole.

### Read how a price comes about

The block "Pricing" asks `GET /supply/products/{id}/pricing` and shows the pack size chosen in its select:

- badges "Follows the buying price" or "Price set by hand", "On sale", "Own price rule";
- the calculation, in this order: buying price, fulfilment (with its percentage and who sets it: the shop, the category, this product, this pack size), buying cost without VAT, VAT of the supplier (with its rate, or "the rate of the product" when the pack size has none), paid to the supplier, margin (percentage and source), price without VAT, VAT, calculated price;
- what customers pay now, and what that earns: the price without VAT, the costs of the pack, the profit per pack, the margin really made, and the VAT to pay;
- a warning "This price is below what the pack costs" when the profit is negative, or a note when a price set by hand differs from what the rule would give;
- the supplier's line the pack size follows: its name, the quantity at the supplier, when it was last in the file, "Not in the supplier's file since …", and hints as badges.

Without a buying price the block says that nothing can be calculated. Every figure is the API's.

## Rules and calculations

How a selling price is calculated, the four levels of the rule and the two price modes are explained once, in [`business-logic/pricing-and-profit.md`](../business-logic/pricing-and-profit.md). Specific to these screens:

- Percentages are plain numbers (40 is 40 %) from 0 to 99.99 with two decimals, read by `parseRulePercent`; the buying price keeps its decimals (`0.662258` euros is 66.2258 cents).
- `priceFromCost` follows the API step by step: every step is rounded to the cent (half up), and the buying cost is never below the buying price. The owner's example is a test: 100.00 at 10 % and 40 %, 7 % VAT, gives 111.11, 185.18, VAT 12.96, 198.14; VAT of the supplier 7.78, paid to the supplier 118.89, profit 74.07, VAT to pay 5.18.
- The panel calculates a price in three places, all previews: the example of the settings page, "about €x" under a regular price, and the regular price a new `auto` pack size is sent with (which the API then calculates over). They use `priceFromCost` and `resolveRule` in `src/features/supply/pricing.ts`, with the category and VAT rate as the form has them.
- An override is replaced as a whole on every write; `toOverride` reads only the values that are set and `null` when none is. Whether it is sent at all, and without which values, is decided by `overrideChange` (above).
- The fields of the rule of before (`markupPercent`, `extraPercent`, `extraAmount`) are sent nowhere: the API refuses them with `400 VALIDATION_FAILED`.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/supply/settings` | Both cards; the inherited values under empty fields | `api.supply.getSettings` (`src/lib/api/endpoints/supply.ts`) |
| `PUT /v1/admin/supply/settings` | Saving the rule card or the brand list | `api.supply.putSettings` |
| `GET /v1/admin/supply/products/{id}/pricing` | The block "Pricing" | `api.supply.productPricing` |
| `PATCH /v1/admin/products/{id}` with `pricing` | The rule of a product | product calls in `src/lib/api/endpoints/catalog.ts` |
| `POST` / `PATCH …/products/{id}/variants…` with `cost`, `costVatRate`, `priceMode`, `priceRule` | The pack-size rows | same |
| `POST` / `PATCH /v1/admin/categories…` with `pricing`, `nonFood` | The category dialog | same |

Query keys: `supply.settings` and `products.pricing(id)`. The second is a key of the products, so whatever loads a product again loads its pricing again. A save of the supply settings writes the answer into the cache and invalidates `products.all`, because prices changed. Failures: a failed load shows a notice with "Try again"; a refused brand list shows the API's sentence in the card; field errors of the forms land on their fields.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/pricing-section.tsx` | `PricingSection`: `PriceRuleForm`, `BrandList`, `brandProblems`, `prefixKey`, `repricedText`. |
| `src/features/supply/pricing.ts` | `priceFromCost`, `resolveRule`, `categoryOverrides`, the readers and schemas of the rule and of an override, `overrideChange` and `withoutRepeats`. |
| `src/features/supply/queries.ts` | `useSupplySettings`, `useSaveSupplySettings`, `useProductPricing`, `inheritedRule`. |
| `src/features/supply/rule-fields.tsx` | `RuleOverrideFields`: the two optional fields, shared by pack size, product and category. |
| `src/features/catalogue/pricing-panel.tsx` | `PricingPanel`, `VariantBreakdown`, `ProductRuleForm`. |
| `src/features/catalogue/variant-rows.tsx`, `product-schema.ts`, `product-form.tsx` | The row fields, `toVariantInput` / `toVariantPatch`, and the `quote` that previews a price. |
| `src/features/catalogue/price-link.ts` | `usePriceLink`: the call to the price calculation and what its answer puts into the row. |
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

- **No page "Supplier file"**: no call of `POST /supply/import/preview`, `POST /supply/import` or `GET /supply/imports`, and no handling of `SUPPLY_FILE_INCOMPLETE`. The report of an upload therefore has no screen either, `changes.costVatRate` (the VAT rate of the supplier an upload set) included. Until it exists the file is uploaded from the terminal of the API (`npm run supply:import`, see the backend document).
- **No page "Supplier lines"**: no call of `GET /supply/items/counts`, `GET /supply/items`, `PATCH /supply/items/{id}` or `POST /supply/items/{id}/resolve`.
- **No merge**: no call of `POST /supply/products/{id}/merge`.
- **No readiness checklist**: `GET /products/{id}/readiness` is not called, `publishWaivers` is not in the product types or the form, and `PRODUCT_NOT_READY` is not among the codes the panel knows (`src/lib/api/errors.ts`, `error-text.ts`). With the switch on, activating an incomplete product is refused by the API, and the panel reports the unknown code as an internal error: a general sentence, without the list of what is missing and without a way to waive a check.
- The safety buffer and the brand list are therefore settings for an upload the panel cannot start yet.
- The source of a value under an empty field is resolved in the panel from the settings and the category list (`inheritedRule`); the block "Pricing" shows the API's own `sources`.
