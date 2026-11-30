# Shipping: rules, weights and the delivery fee

**Status:** Implemented
**API reference:** sections 5 and 34 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/box-based-shipping.md`](../reference/backend/box-based-shipping.md), [`reference/backend/box-based-shipping-admin-integration.md`](../reference/backend/box-based-shipping-admin-integration.md)

The shop can charge delivery in two ways. The flat **delivery fee** is a set of tiers by the value of the goods. **Box-based shipping** prices an order by the boxes it needs: every time the goods reach a value again, one more box is delivered free, and every other box costs a fee. Box-based shipping is off until an admin switches it on; while it is on, the flat fee is not charged. An admin sets both sets of rules, tries the box rules in a calculator before saving, and records what every pack size weighs. **The panel never works out a delivery fee**: the calculator, the examples and the record on an order are the API's figures. The rule itself is explained in [`business-logic/delivery-and-shipping.md`](../business-logic/delivery-and-shipping.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/shipping` | `src/app/(panel)/settings/(shop)/shipping/page.tsx` | `ShippingSection` (`src/features/settings/shipping-section.tsx`) | The form "Shipping rules", and next to it "Try it" and "Examples". |
| `/settings/delivery-fee` | `src/app/(panel)/settings/(shop)/delivery-fee/page.tsx` | `DeliveryFeeSection` (`src/features/settings/delivery-fee-section.tsx`) | The tiers of the flat fee, and "What customers pay" in sentences. |
| `/catalogue/shipping-weights` | `src/app/(panel)/catalogue/shipping-weights/page.tsx` | `ShippingWeightsView` (`src/features/shipping/weights-view.tsx`) | Every pack size with its shipping weight, to work through. |
| `/catalogue/products/{id}`, `/catalogue/products/new` | product pages | `VariantRows` (`src/features/catalogue/variant-rows.tsx`) | Two fields per pack size: "Shipping weight (kg)" and "Ships as a parcel of its own". |
| `/orders/{id}` (card "Delivery") | order page | `OrderBoxes` (`src/features/orders/order-shipping.tsx`) | The boxes of an order placed under the box rules. See [`orders.md`](orders.md). |

"Shipping rules" and "Delivery fee" are tabs of the shop settings, in that order (`SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx`). "Shipping weights" is an entry of the Catalogue group in the navigation.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `settings.read` | Seeing both settings tabs, and using the calculator and the examples. |
| `settings.manage` | Saving the shipping rules and the delivery fee. |
| `catalog.read` | Opening "Shipping weights"; the counts of missing and overweight pack sizes on the rules page. |
| `catalog.manage` | Changing a weight or the "own parcel" mark, in the list or on a product. |

- Without `settings.manage` both forms are locked and the save button is disabled with a hint; the calculator still works.
- Without `catalog.read` the rules page shows no counts and asks none (`useShippingWeightSummary`), and "Shipping weights" in its notes is plain text instead of a link.
- Without `catalog.manage` the weights are read-only: "Your role can read the weights, not change them."
- The button "Shipping rules" on the weights page is shown only with `settings.read`.

There is no permission of its own for shipping. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Set the shipping rules

The form holds the whole document `shipping` of `GET /settings` and sends it whole with `PUT /settings/shipping`.

| Group | Field | Sent as | Limit checked in the panel |
| ----- | ----- | ------- | -------------------------- |
| | Box-based shipping (switch) | `enabled` | |
| Free delivery | Goods value per free box | `freeThresholdPerBox`, whole cents | €0.01 to €100,000.00 |
| Free delivery | No free delivery by order value (switch) | `freeThresholdPerBox: null` | |
| Box | Maximum weight per box | `maxBoxWeight`, whole grams | 0.1 kg to 1,000 kg |
| Box | Weight of the empty box | `boxTareWeight`, whole grams | 0 to 1,000 kg, below the maximum weight |
| Fee per paid box | Rows "Goods up to" with a fee, and a last row "Goods above" | `feeTiers` (`upTo`, `fee`; the last has `upTo: null`) | at most 10 tiers with the last one; no two rows end at the same value; amounts up to €100,000.00 |
| Advanced | Packaging allowance | `estimate.packagingPercent` | 0 to 100, two decimals |
| Advanced | Weight of a pack sold by the piece | `estimate.defaultWeight`, whole grams | 0.001 kg to 1,000 kg |
| Advanced | A pack heavier than a box may be | `overweight`: `own_parcel` or `not_orderable` | |
| Advanced | Delivery countries | `countries`, sent back as it came | read-only; only Germany can be chosen today |

- The form explains itself as it is typed: what the threshold means for one, two and three boxes (`thresholdText`), "A box holds 24.5 kg of goods" (`boxCapacity`), and the tiers in sentences (`tierTexts`).
- The last tier is not a row of the list and cannot be removed, so "exactly one tier without an upper limit" always holds.
- **Changing the switch asks first.** "Switch box-based shipping on?" restates the threshold, the box weight and, with `catalog.read`, how many pack sizes have no shipping weight or are heavier than a box. Switching off asks as well. Other changes are saved without a question.
- A notice under the switch warns about pack sizes without a weight and pack sizes heavier than a box, with a button to the weights list filtered to them. Neither stops the switch.
- A refusal of the API lands on its field in both forms the API uses: `details` as fields, and as texts "field: message" (`textFieldProblems`, with `shippingAliases` translating `feeTiers.2.fee` to the third row). What fits no field is listed under "The API did not accept the rules".
- If `GET /settings` has no `shipping` group (an older API), the page says that the API does not offer box-based shipping yet.

### Try the rules: calculator and examples

Both stand next to the form and follow the rules **as typed**, saved or not, 0.7 seconds after the typing stops. They wait while the form is not complete. The rules are sent as switched on (`previewRules`), so the switch itself asks nothing.

- **Try it** (`ShippingTrial`): the value of the goods, one or more rows of "so many packs of this weight" with the checkbox "Each of these packs ships as a parcel of its own", and the checkbox "With a free-delivery code". It starts with €59.00 and 40 packs of 1 kg. The answer shows the boxes, weight, free and paid boxes, the delivery fee, each box with how full it is, and what is missing for the next free box (`QuoteResult`).
- **Examples** (`ShippingExamples`): the owner's ten example orders of the backend document (`EXAMPLE_ORDERS`), one request each, a weight as so many packs of a kilogram.

An answer is kept for five minutes per order and set of rules, and a refused request is not repeated by itself. When the API answers `RATE_LIMITED`, the last figures stay and a sentence asks to wait a minute.

### Set the flat delivery fee

One to ten tiers "Order value from" and "Delivery fee", in euros, sent as whole cents with `PUT /settings/delivery-fee`. The panel checks what the API checks (`tierProblems`): one tier starts at €0.00, no two tiers start at the same value, amounts up to €100,000.00. The card "What customers pay" says the tiers in sentences as they stand in the form (`tierSentences`): "Below €50.00 delivery costs €4.99." "From €50.00 delivery is free."

**The note on this page:** while the saved shipping rules are switched on, a notice says "Not charged while box-based shipping is on." with a link to the shipping rules. The tiers stay saved and are charged again when box-based shipping is switched off.

### Record shipping weights

`/catalogue/shipping-weights` is a work list of 50 rows a page.

- **Filter**: a segmented control by state with counts (All, Without weight, With weight, Heavier than a box, Own parcel), a search (at least two characters), the product status, and a sort (name by default; article number, heaviest first, lightest first). All of it lives in the address.
- **Each row**: product, pack size, article number, status, a weight field in kilograms and the mark "own parcel". An empty field shows the estimate as its placeholder and the badge "estimated"; a changed row shows "Changed".
- **One save for all changed rows**: `PUT /shipping/weights` with only what differs (`entryOf`). The API writes all of them or none. The bar at the bottom says how many changes are not saved, also those on another page; "Discard changes" drops them. At most 500 pack sizes fit into one save; the page asks to save first when the limit is reached.
- An emptied field removes the weight (`shippingWeight: null`): the pack size is estimated again.
- If a pack size was deleted meanwhile (`PRODUCT_VARIANT_NOT_FOUND` with `details.variantIds`), nothing was written: the changes of the missing rows are dropped, the others stay to be saved again, and the list is reloaded.
- On a phone every row is a card with the same field.

A line above the table states the rules the figures were worked out with (`rulesText`).

### The two fields on a pack size

In the pack-size row of the product form: "Shipping weight (kg)" (optional, placeholder "Estimated") and the checkbox "Ships as a parcel of its own". They are saved with the row as `shippingWeight` (whole grams, `null` removes it) and `shipsSeparately`. See [`products.md`](products.md). The catalogue spreadsheet has the columns `shipping_weight_kg` and `ships_separately`; see [`catalogue-import-export.md`](catalogue-import-export.md).

### On an order

The card "Delivery" of an order placed under the box rules has a region "Boxes" (`OrderBoxes`): the summary line, the fee and the value of goods it was based on, the list of boxes, the badges "Free delivery by code" and "Weight partly estimated", and the rules the order was placed with (`orderRulesText`). It is a record: nothing is recalculated. An order that paid the flat fee shows none of it.

## Rules and calculations

- Amounts are typed in euros and sent as whole cents; weights are typed in kilograms with up to three decimals and sent as whole grams (`src/lib/format/weight.ts`). See [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).
- The limits are `SHIPPING_LIMITS` in `src/lib/api/types/shipping.ts`; the reading and checking of the form is `readRules` in `src/features/shipping/rules.ts`.
- A weight in the list or on a pack size: 0.001 kg to 1,000 kg, or empty (`weightProblem`).
- The tiers are sent in the order of the form with the open one last; the API sorts them.
- The panel computes only helper texts from what is typed (what a box holds, the threshold times two and three, the tier sentences). Boxes, fees, estimates and the `overweight` flag come from the API.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/settings` | Both forms (`shipping`, `deliveryFee`) | `api.settings.get` (`src/lib/api/endpoints/shop.ts`) |
| `PUT /v1/admin/settings/shipping` | Saving the rules | `api.settings.putShipping` |
| `PUT /v1/admin/settings/delivery-fee` | Saving the flat fee | `api.settings.putDeliveryFee` |
| `POST /v1/admin/shipping/preview` | Calculator and examples | `api.shipping.preview` (`src/lib/api/endpoints/shipping.ts`) |
| `GET /v1/admin/shipping/weights` | The list, and the counts (`limit=1`) | `api.shipping.weights` |
| `PUT /v1/admin/shipping/weights` | Saving changed rows | `api.shipping.setWeights` |

Query keys: `settings`, `shipping.weights(query)`, `shipping.preview(input)`. Saving the rules writes the answered group into `settings` and also invalidates `shipping.weightsAll`, because estimates and the overweight flag follow the rules. Saving weights invalidates `invalidation.shippingWeights`: the weights list and `products.all`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/shipping-section.tsx` | `ShippingSection`, the form, the confirmation of the switch, `WeightsNotice`. |
| `src/features/shipping/rules.ts` | `readRules`, `shippingSchema`, `shippingDefaults`, `shippingAliases`, `textFieldProblems`, the sentences, `readTrial`, `EXAMPLE_ORDERS`. |
| `src/features/shipping/shipping-trial.tsx` | `ShippingTrial`, `ShippingExamples`, `QuoteResult`. |
| `src/features/shipping/words.ts` | `boxSummary`, `boxSplit`, `orderRulesText`, `boxName`: how the API's figures are said. |
| `src/features/shipping/weights-view.tsx`, `weights.ts` | The weights page; the edits not saved yet (`withEdit`, `readEdits`, `entryOf`, `weightProblem`). |
| `src/features/shipping/queries.ts` | `useShippingWeights`, `useShippingWeightSummary`, `useSaveShippingWeights`, `useShippingPreview`, `useShippingExamples`. |
| `src/features/settings/delivery-fee-section.tsx`, `delivery-fee.ts` | The flat fee: form, `tierProblems`, `tierSentences`, the note. |
| `src/features/settings/queries.ts` | `useSaveShipping`, `useSaveDeliveryFee`. |
| `src/features/orders/order-shipping.tsx` | `OrderBoxes`. |
| `src/lib/api/types/shipping.ts`, `src/lib/format/weight.ts` | Types and limits; grams and kilograms. |
| `src/features/shipping/rules.test.ts`, `weights.test.ts`, `weights-flows.test.tsx` | Reading the form, the edits, the weights page. |
| `src/features/settings/shipping-flows.test.tsx`, `delivery-fee.test.ts` | The rules page with calculator, examples and permissions; the flat tiers. |
| `src/features/orders/order-shipping.test.tsx`, `src/features/catalogue/variant-shipping.test.tsx` | The boxes of an order; the two fields of a pack size. |
| `e2e/shipping.spec.ts` | Calculator, switch, a weight saved in the list, an order with boxes, a viewer. |
| `mocks/shipping.ts`, `mocks/modules/shipping.ts`, `mocks/shipping.test.ts` | The mock: a port of the API's `shipping-rules.ts`, checked against the owner's table. |

## Not built, limits and known gaps

- **Delivery countries cannot be changed**; the API accepts only `DE` today.
- **No brand filter** on the weights page, although `GET /shipping/weights` takes `brand` and `ShippingWeightQuery` types it.
- **Calculated boxes, not shipped parcels.** There is no field for the number of parcels an order really left in; the backend lists this as an open point (section 11 of the specification).
- Not offered by the API and therefore not in the panel: free delivery for everybody in a period without a code, products excluded from the free-delivery value, a maximum of boxes per order, volume.
- Free-delivery discount codes are created on the discount pages; see [`discount-codes.md`](discount-codes.md).
- `feeFor` in `src/features/settings/delivery-fee.ts` (the fee of an order under the flat tiers) is used by its test only; no screen calls it.
