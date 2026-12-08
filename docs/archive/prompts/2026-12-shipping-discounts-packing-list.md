# Prompt for the admin panel agent: simpler shipping, discount code uses, packing list

Copy everything below the line into the agent that works on the admin panel (`radhe-admin`).

---

You are working on the Radhe Foods admin panel (`radhe-admin`, Next.js). The backend (`radhe-api`) changed in three places on 2026-12-08. Bring the panel in line with it: one thing is removed, one is reworded, one is new.

1. **Box-based shipping is simpler.** The weight of a pack is now its pack size (500 g counts as 500 g, 5 kg as 5000 g, 250 ml as 250 g, times the quantity). Nothing is entered per product and nothing is added for packaging. The page "Shipping weights", the notice "Shipping weights of the catalogue", the weight field of a pack size, the weight of the empty box and the packaging percent go. Everything else of box-based shipping stays, the "Try it" calculator and its examples included.
2. **A discount code is used only by a paid order.** An unpaid, abandoned, cancelled or expired checkout no longer uses a code up. The panel's wording for the uses of a code has to say so.
3. **New: the packing list of an order**, a PDF for the warehouse, opened in the panel and downloaded from the order page.

## Read first

These documents were copied into this repository on 2026-12-08. Read them before planning; this prompt is the summary, and where they differ the documents are right.

| Document | What to read |
| --- | --- |
| `docs/reference/backend/box-based-shipping-admin-integration.md` | **Section 0** ("What changed on 2026-12-08": a table of before, now, and what the panel does), then sections 3, 4, 6, 9 and 10 |
| `docs/reference/backend/box-based-shipping.md` | Section 3 (the weight of a pack), section 5 (the settings) |
| `docs/reference/backend/discount-codes.md` | **Section 1.1** ("When a code counts as used"), sections 4 and 10 |
| `docs/reference/backend/orders.md` | **Section 3.1** ("The packing list") |
| `docs/reference/backend/csv-import-export.md` | The table of columns: `shipping_weight_kg` is gone |
| `docs/api/admin-api-reference.md` | Section 5 (`PUT /v1/admin/settings/shipping`), section 8 (pack sizes), section 8.2 (the spreadsheet), section 9 (`GET /v1/admin/orders/{id}/packing-list`), section 26 (discount codes), section 34 (box-based shipping) |

The panel's own documents that describe what is built today, and that you update at the end: `docs/features/shipping.md`, `docs/features/products.md`, `docs/features/catalogue-import-export.md`, `docs/features/discount-codes.md`, `docs/features/orders.md`, `docs/api/endpoints.md`.

**Do not change the theme, colours, fonts, typography, layout or any unrelated functionality.** Reuse what the panel has. Never work out a delivery fee, a weight of an order or a box count in the panel: the API does that.

## 1. Shipping: what to remove and what to keep

The old panel keeps working against the new API except for the weights page, whose two calls now answer `404`. Fields the backend no longer uses are still accepted when sent, so nothing breaks half way through this work.

**Remove**

- **The page "Shipping weights":** `src/app/(panel)/catalogue/shipping-weights/page.tsx`, `src/features/shipping/weights-view.tsx`, `weights.ts`, `weights.test.ts`, `weights-flows.test.tsx`; its navigation entry in `src/components/shell/nav.ts`; `routes.shippingWeights` in `src/lib/routes.ts`; `useShippingWeights`, `useShippingWeightSummary` and `useSaveShippingWeights` in `src/features/shipping/queries.ts`; the `weights` keys in `src/lib/api/query-keys.ts`; the `weights` calls of the shipping endpoints in `src/lib/api/endpoints/`; the weight-list types in `src/lib/api/types/shipping.ts` (`WEIGHT_STATES`, `WEIGHT_SORTS`, `ShippingWeightRow`, `ShippingWeightSummary`, `ShippingWeightList`, `ShippingWeightQuery`, `ShippingWeightInput`); the `PRODUCT_VARIANT_NOT_FOUND` details type for `PUT /shipping/weights` in `src/lib/api/errors.ts`; `estimatedText` and `overweightText` in `src/features/shipping/words.ts` if nothing else uses them. The list and the bulk update under `/v1/admin/shipping/weights` no longer exist.
- **The notice "Shipping weights of the catalogue"** on the shipping rules: `WeightsNotice` in `src/features/settings/shipping-section.tsx` and its call, and the note "What every pack size weighs is entered on the page Shipping weights (… without a weight)" further down. Put one sentence in its place: "One pack weighs what its pack size says: 500 g counts as 500 g, 5 kg as 5 kg. Packaging is not added."
- **"Weight of the empty box"** (`boxTareWeight`) and the line "A box holds … kg": the field, its validation in `src/features/shipping/rules.ts` (`readRules`, `shippingDefaults`, `boxCapacity`), its place in the form values and aliases. A box holds `maxBoxWeight`.
- **"Packaging percent"** (`estimate.packagingPercent`): the field, its validation, `SHIPPING_LIMITS.packagingPercentMax`.
- **"Shipping weight (kg)" of a pack size:** the field in `src/features/catalogue/variant-rows.tsx`, `shippingWeight` in `src/features/catalogue/product-schema.ts` (the schema, the defaults, the create input and the patch) and in `src/lib/api/types/catalog.ts` (the answer and the inputs). Product answers no longer have `shippingWeight`.
- **The column `shipping_weight_kg`:** its help text in `src/features/catalogue/import-export-dialog.tsx`, any column list that names it, and the column in `public/templates/products-example.csv`. The export no longer writes it; a file that still has it imports, and the preview names it under `unknownColumns`.

**Stop sending** `boxTareWeight` and `estimate.packagingPercent` in `PUT /v1/admin/settings/shipping` and in the `rules` of `POST /v1/admin/shipping/preview`. Send `estimate: { defaultWeight }`. The answers still carry both, always `0`: keep them optional in the types and show neither.

**Keep, unchanged**

- The switch, the free-delivery threshold, "Maximum weight per box" (`maxBoxWeight`), the fee tiers, the delivery countries, `overweight` (`own_parcel` / `not_orderable`), the "Delivery fee" card and its note.
- **"Try it" and the table of examples** (`src/features/shipping/shipping-trial.tsx`, `useShippingPreview`, `useShippingExamples`). The weight typed for a pack is its pack size. In the answer `weight.packaging` and `box.tareWeight` are always `0`, `weight.total` equals `weight.goods` and `box.capacity` equals `box.maxWeight`: do not show a packaging row. A good example to add to the table: 4 × 500 g + 3 × 5 kg + 3 × 1 kg = 20 kg → one box of 25 kg with 5 kg of room.
- The checkbox **"Ships as a parcel of its own"** (`shipsSeparately`) of a pack size, and the column `ships_separately`.
- Free-delivery discount codes, the costs per box, the delivery card of an order.

**Reword**

- `estimate.defaultWeight`: label "Weight of a pack sold by the piece", hint "A pack size in pieces states no weight; every such pack counts with this weight." It stays under "Advanced".
- "Maximum weight per box": hint "Counted from the pack sizes of the products. Packaging is not added."
- **The order page** (`src/features/orders/order-items.tsx`, `order-shipping.tsx`, `src/features/shipping/words.ts`): `weightEstimated` of a line and `weight.estimated` of an order are now true only for packs sold by the piece. Change "(estimated)" to "(sold by the piece)" or drop it, and reword any "weight partly estimated" note the same way. **Orders placed before 2026-12-08 are shown as stored:** they can have `weight.packaging` above 0 and a `rules.boxTareWeight`; show a packaging row and "… of it the box itself" only when the value is above 0.

## 2. Discount codes: wording only

No call, field or type changed. What changed is what the numbers mean:

- `usedCount`: orders **paid** with the code. Only a payment uses a code.
- `reservedCount`: uses **held right now** by orders whose customer is at the payment page. A hold is released by itself when the page closes unpaid, when the order is cancelled, or when the customer checks out again; it is never a redemption. Before, it stayed for up to 72 hours and blocked the customer.
- A use (`GET /v1/admin/discounts/{id}/uses`) has `state`: `reserved` (held, payment under way), `used` (paid), `released` (let go, not paid). A released use of an order that still waits is taken again if the customer pays after all.

Change in `src/features/discounts/rules.ts`, `discount-view.tsx`, `discounts-view.tsx`:

- "12 of 100 · 1 pending" → "12 of 100 · 1 at checkout".
- The count shown next to `reservedCount` on the detail: label "At checkout now", hint "Held while a customer is at the payment page. Released by itself if the payment does not come."
- State of a use: `reserved` → "At checkout", `used` → "Paid", `released` → "Not paid".
- The sentence that explains why a code cannot be deleted ("… orders waiting for payment") stays true; delete is still possible only when `usedCount + reservedCount === 0`.

## 3. New: the packing list of an order

`GET /v1/admin/orders/{id}/packing-list` answers a PDF (`application/pdf`), not JSON. Permission `orders.read`, which everybody who can open an order has.

| Query | Values | Meaning |
| --- | --- | --- |
| `download` | `true`, or left out | `true`: `Content-Disposition: attachment`; otherwise `inline` |
| `locale` | `en` (default), `de` | the language of the labels and product names |

The file is named `packing-list-<order number>.pdf`. It shows the logo, the order number and date, the customer's name and email, the delivery address, and a table of picture, product name with pack size, and quantity. It has no prices and no totals. A4, as many pages as the order needs.

Build:

- **API client:** `packingList(id, signal)` in the orders endpoints (`src/lib/api/endpoints/orders.ts`), fetched with the session like `invoicesApi.pdf` (`raw(…, { headers: { Accept: "application/pdf" } })`, then `pdfBlob`). Add `locale: "de"` only if you add a language choice; English is the default and enough.
- **Order page** (`src/features/orders/order-view.tsx`): an action **"Packing list"** that opens the PDF in the panel's viewer (`PdfDialog` and `usePdfFile` from `src/components/domain/pdf-viewer`, as `src/features/payments/invoices.tsx` and `src/features/quotations/quotation-view.tsx` do), with the viewer's way out to a tab and its download. The download is named `packing-list-<order number>.pdf`: hand the viewer that name where it takes the number of the document. Title: `Packing list <order number>`; description: "What goes into the parcel. No prices."
- **When to show it:** for orders in `confirmed`, `processing`, `dispatched`, `delivered` or `returned`, behind `orders.read`. Not for `pending_payment` and `cancelled`: the API answers `409 ORDER_NOT_PACKABLE` for those.
- **Optional, if it fits the list without crowding it:** the same action in the row menu of the orders list.
- **Errors:** add `ORDER_NOT_PACKABLE` to the known codes in `src/lib/api/errors.ts` and give it a text in `src/lib/api/error-text.ts`: "This order has nothing to pack: it waits for its payment or was cancelled." An unknown code shows as "Something went wrong on the server" today, which looks like a crash and is not one. `404 ORDER_NOT_FOUND` and `403` are handled as for the order itself.

## Rules

- Scope: only what is listed here. No change to the theme or to unrelated screens.
- The backend calculates; the panel shows. No weight or fee arithmetic in the panel beyond formatting grams as kilograms.
- Old orders keep what they were placed with. Do not hide their packaging figures, and do not show today's rules on them.
- Keep the permission checks as they are: `settings.read` / `settings.manage` for the rules and the calculator, `catalog.manage` for a pack size, `discounts.read` / `discounts.manage`, `orders.read`.

## How to work

1. Read the documents above, then the files named here. Write a short plan (what is deleted, what changes, what is new, which tests go and which are added) and wait for my go before coding.
2. Implement. Delete the tests of what is removed (`weights*.test.*`, the weight cases of `variant-shipping.test.tsx`, `product-schema.test.ts`, `shipping-flows.test.tsx`, `rules.test.ts`, `import-export-flows.test.tsx`), adjust the ones that send `boxTareWeight`, `packagingPercent` or `shippingWeight`, and add tests in the style of the neighbouring files for: the rules form without the removed fields and what it sends; no request to `/shipping/weights` on the rules page; the reworded discount counts; the packing list action (shown for a confirmed order, hidden for a pending and a cancelled one, the request to `/v1/admin/orders/{id}/packing-list`, the PDF in the viewer).
3. Run the panel's lint, type check and tests.
4. Update the panel's own documents named under "Read first", and file this brief as `docs/archive/prompts/2026-12-shipping-discounts-packing-list.md` with its row in `docs/archive/README.md`.
5. Report what you removed, changed and built, what you left out, and anything in the documents that did not match the API.

Deploy note for the owner: put the API and the panel live close together. Between the two, the old panel's page "Shipping weights" shows an error; everything else keeps working.
