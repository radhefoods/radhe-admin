# Shipping: rules and the delivery fee

**Status:** Implemented
**API reference:** sections 5 and 34 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/box-based-shipping.md`](../reference/backend/box-based-shipping.md), [`reference/backend/box-based-shipping-admin-integration.md`](../reference/backend/box-based-shipping-admin-integration.md)

The shop can charge delivery in two ways. The flat **delivery fee** is a set of tiers by the value of the goods. **Box-based shipping** prices an order by the boxes it needs: every time the goods reach a value again, one more box is delivered free, and every other box costs a fee. Box-based shipping is off until an admin switches it on; while it is on, the flat fee is not charged. An admin sets both sets of rules and tries the box rules in a calculator before saving. **One pack weighs what its pack size says** (500 g counts as 500 g, 5 kg as 5 kg), so nothing about weights is entered per product. **The panel never works out a delivery fee**: the calculator, the examples and the record on an order are the API's figures. The rule itself is explained in [`business-logic/delivery-and-shipping.md`](../business-logic/delivery-and-shipping.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/shipping` | `src/app/(panel)/settings/(shop)/shipping/page.tsx` | `ShippingSection` (`src/features/settings/shipping-section.tsx`) | The form "Shipping rules", and next to it "Try it" and "Examples". |
| `/settings/delivery-fee` | `src/app/(panel)/settings/(shop)/delivery-fee/page.tsx` | `DeliveryFeeSection` (`src/features/settings/delivery-fee-section.tsx`) | The tiers of the flat fee, and "What customers pay" in sentences. |
| `/catalogue/products/{id}`, `/catalogue/products/new` | product pages | `VariantRows` (`src/features/catalogue/variant-rows.tsx`) | One field per pack size: the checkbox "Ships as a parcel of its own". |
| `/orders/{id}` (card "Delivery") | order page | `OrderBoxes` (`src/features/orders/order-shipping.tsx`) | The boxes of an order placed under the box rules. See [`orders.md`](orders.md). |

"Shipping rules" and "Delivery fee" are tabs of the shop settings, in that order (`SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx`).

**Changed on 8 December 2026.** Until then the panel had a page "Shipping weights" (`/catalogue/shipping-weights`), a field "Shipping weight (kg)" on every pack size, and two more fields in the rules ("Weight of the empty box", "Packaging allowance"). The API dropped all of it: the address of the page is gone, and the navigation has no such entry. See "What changed on 8 December 2026" below.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `settings.read` | Seeing both settings tabs, and using the calculator and the examples. |
| `settings.manage` | Saving the shipping rules and the delivery fee. |
| `catalog.manage` | Setting the mark "Ships as a parcel of its own" on a pack size. |

- Without `settings.manage` both forms are locked and the save button is disabled with a hint; the calculator still works.
- The rules page asks nothing of the catalogue: it needs no `catalog.read`.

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
| Fee per paid box | Rows "Goods up to" with a fee, and a last row "Goods above" | `feeTiers` (`upTo`, `fee`; the last has `upTo: null`) | at most 10 tiers with the last one; no two rows end at the same value; amounts up to €100,000.00 |
| Advanced | Weight of a pack sold by the piece | `estimate.defaultWeight`, whole grams | 0.001 kg to 1,000 kg |
| Advanced | A pack heavier than a box may be | `overweight`: `own_parcel` or `not_orderable` | |
| Advanced | Delivery countries | `countries`, sent back as it came | read-only; only Germany can be chosen today |

- **What is sent.** `enabled`, `freeThresholdPerBox`, `maxBoxWeight`, `feeTiers`, `countries`, `estimate: { defaultWeight }` and `overweight`. The API still answers `boxTareWeight` and `estimate.packagingPercent`, always `0`: the types keep them optional, the form neither shows nor sends them (`readRules`, `shippingDefaults`).
- The hint of "Maximum weight per box": "Counted from the pack sizes of the products: 500 g counts as 500 g. Packaging is not added." The explanation of "Weight of a pack sold by the piece": "A pack size in pieces states no weight; every such pack counts with this weight."
- The form explains itself as it is typed: what the threshold means for one, two and three boxes (`thresholdText`), and the tiers in sentences (`tierTexts`). The notes at its foot say "One pack weighs what its pack size says: 500 g counts as 500 g, 5 kg as 5 kg. Packaging is not added."
- The last tier is not a row of the list and cannot be removed, so "exactly one tier without an upper limit" always holds.
- **Changing the switch asks first.** "Switch box-based shipping on?" restates the threshold and the box weight. There is nothing to prepare in the catalogue before the switch. Switching off asks as well. Other changes are saved without a question.
- A refusal of the API lands on its field in both forms the API uses: `details` as fields, and as texts "field: message" (`textFieldProblems`, with `shippingAliases` translating `feeTiers.2.fee` to the third row). What fits no field is listed under "The API did not accept the rules".
- If `GET /settings` has no `shipping` group (an older API), the page says that the API does not offer box-based shipping yet.

### Try the rules: calculator and examples

Both stand next to the form and follow the rules **as typed**, saved or not, 0.7 seconds after the typing stops. They wait while the form is not complete. The rules are sent as switched on (`previewRules`), so the switch itself asks nothing.

- **Try it** (`ShippingTrial`): the value of the goods, one or more rows of "so many packs of this weight" with the checkbox "Each of these packs ships as a parcel of its own", and the checkbox "With a free-delivery code". It starts with €59.00 and 40 packs of 1 kg. The answer shows the boxes, weight, free and paid boxes, the delivery fee, each box with how full it is, what is missing for the next free box, and the room left in the last box (`QuoteResult`). There is no packaging row: the weight of the goods is the weight.
- **Examples** (`ShippingExamples`): eleven example orders (`EXAMPLE_ORDERS`), one request each. Ten are the owner's table of the backend document, a weight as so many packs of a kilogram. The eleventh is the owner's example of 8 December 2026 with mixed pack sizes: 4 × 500 g, 3 × 5 kg and 3 × 1 kg for €45.00, which is 20 kg in one box of 25 kg with 5 kg of room.

An answer is kept for five minutes per order and set of rules, and a refused request is not repeated by itself. When the API answers `RATE_LIMITED`, the last figures stay and a sentence asks to wait a minute.

### Set the flat delivery fee

One to ten tiers "Order value from" and "Delivery fee", in euros, sent as whole cents with `PUT /settings/delivery-fee`. The panel checks what the API checks (`tierProblems`): one tier starts at €0.00, no two tiers start at the same value, amounts up to €100,000.00. The card "What customers pay" says the tiers in sentences as they stand in the form (`tierSentences`): "Below €50.00 delivery costs €4.99." "From €50.00 delivery is free."

**The note on this page:** while the saved shipping rules are switched on, a notice says "Not charged while box-based shipping is on." with a link to the shipping rules. The tiers stay saved and are charged again when box-based shipping is switched off.

### The one field on a pack size

In the pack-size row of the product form: the checkbox "Ships as a parcel of its own", saved with the row as `shipsSeparately`. See [`products.md`](products.md). The catalogue spreadsheet has the column `ships_separately`; see [`catalogue-import-export.md`](catalogue-import-export.md). There is no field and no column for a weight.

### On an order

The card "Delivery" of an order placed under the box rules has a region "Boxes" (`OrderBoxes`): the summary line, the fee and the value of goods it was based on, the list of boxes, the badges "Free delivery by code" and "Weight partly estimated", and the rules the order was placed with (`orderRulesText`). It is a record: nothing is recalculated. An order that paid the flat fee shows none of it.

- **"Weight partly estimated" today** means that a pack sold by the piece is in the order: "Includes packs sold by the piece, counted with 0.5 kg each." (the weight is `rules.estimate.defaultWeight` of the order). Such a line of the items table reads "0.5 kg each (sold by the piece)".
- **An order placed before 8 December 2026 is shown as it was stored.** With `weight.packaging` above 0 the card adds "Of the weight, 41.05 kg are goods and 1 kg packaging."; with a `rules.boxTareWeight` above 0 the rules read "a box up to 25 kg, 0.5 kg of it the box itself". "Estimated" meant "no shipping weight on record" then: a line that is estimated and not sold by the piece keeps "(estimated)", and the note reads "A pack size had no shipping weight on record when the order was placed." The panel tells the two apart by the pack unit of the line (`estimateNote`, `soldByThePiece` in `order-shipping.tsx`), never by a date.
- An order of today has none of these additions.

## Rules and calculations

- Amounts are typed in euros and sent as whole cents; weights are typed in kilograms with up to three decimals and sent as whole grams (`src/lib/format/weight.ts`). See [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).
- The limits are `SHIPPING_LIMITS` in `src/lib/api/types/shipping.ts`; the reading and checking of the form is `readRules` in `src/features/shipping/rules.ts`.
- **The weight of a pack is its pack size**, and the API counts it: grams as stated, a kilogram as 1000 g, a millilitre as a gram, a litre as 1000 g, and a pack in pieces with `estimate.defaultWeight`, whatever the count. Nothing is added for packaging and the box itself is not weighed.
- The tiers are sent in the order of the form with the open one last; the API sorts them.
- The panel computes only helper texts from what is typed (the threshold times two and three, the tier sentences). Boxes, fees, weights and the `overweight` flag come from the API; the panel only formats grams as kilograms.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/settings` | Both forms (`shipping`, `deliveryFee`) | `api.settings.get` (`src/lib/api/endpoints/shop.ts`) |
| `PUT /v1/admin/settings/shipping` | Saving the rules | `api.settings.putShipping` |
| `PUT /v1/admin/settings/delivery-fee` | Saving the flat fee | `api.settings.putDeliveryFee` |
| `POST /v1/admin/shipping/preview` | Calculator and examples | `api.shipping.preview` (`src/lib/api/endpoints/shipping.ts`) |

Query keys: `settings`, `shipping.preview(input)`. Saving the rules writes the answered group into `settings`. No call goes to `/v1/admin/shipping/weights`: both routes answer `404` since 8 December 2026.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/shipping-section.tsx` | `ShippingSection`, the form, the confirmation of the switch. |
| `src/features/shipping/rules.ts` | `readRules`, `shippingSchema`, `shippingDefaults`, `shippingAliases`, `textFieldProblems`, the sentences, `readTrial`, `EXAMPLE_ORDERS`. |
| `src/features/shipping/shipping-trial.tsx` | `ShippingTrial`, `ShippingExamples`, `QuoteResult`. |
| `src/features/shipping/words.ts` | `boxSummary`, `boxSplit`, `orderRulesText`, `boxName`: how the API's figures are said. |
| `src/features/shipping/queries.ts` | `previewRules`, `useShippingPreview`, `useShippingExamples`. |
| `src/features/settings/delivery-fee-section.tsx`, `delivery-fee.ts` | The flat fee: form, `tierProblems`, `tierSentences`, the note. |
| `src/features/settings/queries.ts` | `useSaveShipping`, `useSaveDeliveryFee`. |
| `src/features/orders/order-shipping.tsx` | `OrderBoxes`, `estimateNote`. |
| `src/lib/api/types/shipping.ts`, `src/lib/format/weight.ts` | Types and limits; grams and kilograms. |
| `src/features/shipping/rules.test.ts` | Reading the form, what it sends, the examples. |
| `src/features/settings/shipping-flows.test.tsx`, `delivery-fee.test.ts` | The rules page without the removed fields, what it sends, no request to `/shipping/weights`, calculator, examples and permissions; the flat tiers. |
| `src/features/orders/order-shipping.test.tsx`, `src/features/catalogue/variant-shipping.test.tsx` | The boxes of an order of today and of one from before; the mark of a pack size. |
| `e2e/shipping.spec.ts` | Calculator, switch, no weights page, an order with boxes, an order from before, a viewer. Not run since the change of 8 December 2026. |
| `mocks/shipping.ts`, `mocks/modules/shipping.ts`, `mocks/shipping.test.ts` | The mock: a port of the API's `shipping-rules.ts`, checked against the owner's table. A pack weighs its pack size; the two fields out of use are accepted and answered as `0`; the demo has one order of today and one from before 8 December 2026 with its packaging weight. |

## What changed on 8 December 2026

The backend made the weight of a pack its pack size (`reference/backend/box-based-shipping-admin-integration.md`, section 0). The panel followed the same day:

| Removed | Where it was |
| ------- | ------------ |
| The page "Shipping weights" with its navigation entry, route, hooks, query keys, endpoint calls and types | `/catalogue/shipping-weights`, `src/features/shipping/weights-view.tsx`, `weights.ts` |
| The notice "Shipping weights of the catalogue" and the two counts in the switch-on question | `shipping-section.tsx` |
| "Weight of the empty box" and the line "A box holds … kg" | the rules form; `boxTareWeight` |
| "Packaging allowance" | the rules form; `estimate.packagingPercent` |
| "Shipping weight (kg)" of a pack size | `variant-rows.tsx`, `product-schema.ts`; `shippingWeight` |
| The column `shipping_weight_kg` | the help text of the import dialog, `public/templates/products-example.csv` |

Kept as they were: the switch, the threshold, "Maximum weight per box", the fee tiers, the countries, `overweight`, the calculator and the examples, the mark "Ships as a parcel of its own" and its column, free-delivery codes, the costs per box, the delivery card of an order.

## Not built, limits and known gaps

- **Delivery countries cannot be changed**; the API accepts only `DE` today.
- **Calculated boxes, not shipped parcels.** There is no field for the number of parcels an order really left in; the backend lists this as an open point (section 11 of the specification).
- Not offered by the API and therefore not in the panel: free delivery for everybody in a period without a code, products excluded from the free-delivery value, a maximum of boxes per order, volume.
- Free-delivery discount codes are created on the discount pages; see [`discount-codes.md`](discount-codes.md).
- `feeFor` in `src/features/settings/delivery-fee.ts` (the fee of an order under the flat tiers) is used by its test only; no screen calls it.
