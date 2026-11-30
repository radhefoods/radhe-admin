# Prompt for the admin panel agent: box-based shipping

Copy everything below the line into the agent that works on the admin panel (`radhe-admin`).

---

You are working on the Radhe Foods admin panel (`radhe-admin`, Next.js). The API has a new way to price delivery: **by the boxes an order needs, with one free box every time the goods reach a threshold** (for example: every 39 € of goods make one box of up to 25 kg free; every other box costs 4.99 €). The admin sets the rules, enters the shipping weight of every pack size, and sees the boxes of every order. Build the screens for it.

**Read first:** `doc/BOX_BASED_SHIPPING_ADMIN_INTEGRATION.md` in the `radhe-api` repository (the sibling folder `../radhe-api`), all of it. It has every call with its request, a real answer, the validation rules and a suggested page structure. `doc/BOX_BASED_SHIPPING.md` there explains the rule and its limits. This prompt is the summary; where they differ, the documents are right. If you cannot read that repository, ask for the files. All calls use the existing admin session and API client.

**Do not change the theme, colours, fonts, typography or any unrelated functionality.** Reuse what the panel has: the settings cards (`src/features/settings/settings-card.tsx`, `settings-index.tsx`), the tier editor of the delivery fee (`delivery-fee-section.tsx`, `delivery-fee.ts`) as the model for the fee tiers, `src/components/data/` for the table, filters and pagination, the money inputs, and the patterns of `src/features/catalogue/variant-rows.tsx` for pack-size fields.

## Units

Amounts are **whole cents** with VAT included. Weights are **whole grams**. Show euros and kilograms, send cents and grams, convert with whole-number arithmetic. Never work out a delivery fee in the panel: the API's calculator does that.

## What to build

1. **Settings → Shipping rules** (a new card above "Delivery fee").
   - Read `shipping` from `GET /v1/admin/settings`; save the whole document with `PUT /v1/admin/settings/shipping` (`settings.manage`).
   - Fields: the switch `enabled`; `freeThresholdPerBox` (money, or "no free delivery by order value" → `null`); `maxBoxWeight` and `boxTareWeight` (kg), with "a box holds … kg"; `feeTiers` as rows "Goods up to [amount] → [fee] per paid box" plus a last row "Goods above → [fee]" that cannot be removed (`upTo: null`). Under "Advanced": `estimate.packagingPercent`, `estimate.defaultWeight`, `overweight` (`own_parcel` / `not_orderable`), `countries` (only `DE`, read-only).
   - `400 VALIDATION_FAILED`: show the messages of `error.details` at the fields.
   - **Try it:** `POST /v1/admin/shipping/preview` with `{ orderValue, packs: [{ weight, quantity }], rules: <the form> }` answers the boxes, how many are free and paid, and the fee, without saving. Show a small calculator and a table of examples that follows the form (call it with a short delay after typing).
   - Before the switch goes on, show from `GET /v1/admin/shipping/weights?limit=1` → `summary`: how many pack sizes have no shipping weight (`estimated`) and how many are heavier than a box (`overweight`). Warnings only.
   - On the existing "Delivery fee" card, while the switch is on: "Not charged while box-based shipping is on."

2. **Catalogue → Shipping weights** (a new page).
   - `GET /v1/admin/shipping/weights` (`catalog.read`): `state` (`all`, `missing`, `recorded`, `overweight`, `separate`), `status`, `q`, `brand`, `sort` (`name`, `sku`, `weight_desc`, `weight_asc`), `page`, `limit`. Answers `items`, the page fields, `summary { total, recorded, estimated, overweight, separate }`, `box` and `estimate`.
   - A row: product name, SKU, brand, pack size, an editable "Shipping weight (kg)" (placeholder: `estimatedWeight`, badge "estimated" while `source` is `estimated`), a checkbox "Own parcel" (`shipsSeparately`), a badge when `overweight`.
   - Tabs or chips from `summary`. One "Save" sends the changed rows: `PUT /v1/admin/shipping/weights` with `{ items: [{ variantId, shippingWeight?, shipsSeparately? }] }` (`catalog.manage`, up to 500, all or none; `shippingWeight: null` removes the weight). `404 PRODUCT_VARIANT_NOT_FOUND`: "Some pack sizes no longer exist. Nothing was saved." and reload.

3. **Product page.** Every pack size has `shippingWeight` (grams or `null`) and `shipsSeparately`. Add both to the pack-size form; they go in the calls the form already makes (`POST /v1/admin/products`, `POST …/variants`, `PATCH …/variants/{variantId}`). A weight is a whole number of grams from 1 to 1,000,000; an empty field sends `null`.

4. **Catalogue import and export.** Two new columns of the pack size: `shipping_weight_kg` (kilograms, up to three decimals; `0` removes) and `ships_separately` (`yes` / `no`). Add them to the column lists and the help text of `import-export-dialog.tsx` / `sheets.ts`.

5. **Discount codes.** A third type, `free_delivery`: nothing off the goods, the delivery of the order is free. In the form (`discount-schema.ts`, `discount-view.tsx`): a third option "Free delivery" that hides the value field and sends `value: 0`; hide "applies to sale items" for it. In lists and on orders (`rules.ts`, `order-items.tsx`): show "Free delivery" instead of a percentage or an amount.

6. **Order page.** `GET /v1/admin/orders/{id}` has `shipping` (or `null` for orders under the flat fee): `requiredBoxes`, `freeBoxes`, `paidBoxes`, `feePerPaidBox`, `fee`, `regularFee`, `freeByCode`, `weight { goods, packaging, total, estimated }`, `boxes[] { number, weight, free, fee, separate, overweight }` and `rules`. Lines have `unitWeight` and `weightEstimated`. Add a "Delivery" card: "2 boxes · 41.05 kg · 1 free, 1 paid at 4.99 €", the boxes with their weights, "weight partly estimated" and "free delivery by code" where they apply. It is a record: never recalculate it.

7. **Order costs** (`order-costs-section.tsx`): change the hints of the delivery cost and the packaging cost to "per order, or per box while box-based shipping is on". The profit screen itself needs no change.

8. **Types and errors.** Extend `src/lib/api/types/settings.ts`, `orders.ts` and the catalogue and discount types. Give `PRODUCT_VARIANT_NOT_FOUND` on the weights page and `DISCOUNT_VALUE_INVALID` a text in `src/lib/api/error-text.ts` if they have none: an unknown code shows as a server error today.

## Rules

- The feature is **off by default**. With `shipping.enabled: false` nothing about the shop changes; the panel must still show the card and the weights page so the admin can prepare.
- No new permission: `settings.read` / `settings.manage` for the rules and the calculator, `catalog.read` / `catalog.manage` for the weights. Hide what the admin may not do.
- Orders keep the rules they were placed with. Do not show today's rules on an old order.

## How to work

Write your plan first (pages, components, API calls, states, where each existing file changes) and wait for my go before coding. Then implement, add tests in the style of the neighbouring `*.test.tsx` files, run the panel's lint, type check and tests, and report what you built, what you left out and anything in the documents that did not match the API.
