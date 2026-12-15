# Automatic discounts

**Status:** Implemented (met only the mock API so far; not seen in a browser)
**API reference:** section 40 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/automatic-discounts.md`](../reference/backend/automatic-discounts.md)

A rule that takes a whole percentage off the regular price of every pack size of some brands or categories, for a period, without a code. The customer sees the reduced price everywhere in the retail shop, with the regular price crossed out. An admin creates rules here, sees what each would do before saving it, switches them and deletes them. The wholesale site is not involved. Discount codes are a different thing with a page of their own: [`discount-codes.md`](discount-codes.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/automatic-discounts` | `src/app/(panel)/catalogue/automatic-discounts/page.tsx` | `AutomaticDiscountsView` (`rules-view.tsx`) | The list with search, state filter, the switch, Edit and Delete |
| `/catalogue/automatic-discounts/new` | `…/automatic-discounts/new/page.tsx` | `AutomaticDiscountNewView` (`rule-view.tsx`) | The form with its preview |
| `/catalogue/automatic-discounts/{id}` | `…/automatic-discounts/[id]/page.tsx` | `AutomaticDiscountView` (`rule-view.tsx`) | The form, "State and reach", the preview, Delete |

Addresses are `routes.automaticDiscounts`, `routes.automaticDiscountNew` and `routes.automaticDiscount(id)`. The navigation entry is "Automatic discounts" in the group "Catalogue", directly after "Discount codes".

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `discounts.read` | The list, the page of a rule and its preview, the list of brands; the navigation entry; the link from a product's badge to the rule |
| `discounts.manage` | New rule, save, the switch, delete, and the quick actions of the preview |

Without `discounts.manage`: the form is a disabled `fieldset`, the switch is disabled, "New rule", "Save changes" and "Delete" are disabled with a hint, the list has no column with "Edit" and "Delete", and the preview has no quick actions. `/catalogue/automatic-discounts/new` needs `discounts.manage` as a page.

Two parts of the form read the catalogue and need `catalog.read` as well: the list of categories and the product search of the exclusions. Without it they say so and stay closed; what the rule already holds is still shown by name, because the rule itself carries the names. The list of brands needs only `discounts.read`. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find a rule

The list state lives in the address: `q` (searches the name), `status` (the API's state: active, scheduled, expired, inactive) and `page`; 24 rules per page. Columns: the name with "Applied to N pack sizes of M products" beneath (`applied` of the API: what the rule gives the price of at this moment), Discount ("−10 %"), Applies to ("Rice · Daawat", `scopeText`), State, Period (German time), the switch, and Edit and Delete.

### Switch a rule

The switch sends `PATCH …/{id}` with `isActive` alone. The toast is written from the state the API answers (`switchedText`) and says how many prices changed.

### Create a rule

| Field | Notes |
| ----- | ----- |
| Name | For the team only. |
| Discount | A whole percent off the regular price. |
| Brands | Several, from `GET …/brands` (each with its number of products). |
| Categories | Several, from the category tree; "Sub-categories are included." |
| Excluded products | Found with the product search; the whole product with every pack size. |
| Excluded pack sizes | A product is searched and opened, then its pack sizes are ticked by their label. |
| Start, End | German time. An empty start of a new rule means now; an empty end means no end. |
| Active | Default on. |

At least one brand or one category is needed: until then the line under the two fields reads "Choose at least one brand or category." and Save is disabled with that hint. With both filled the line reads "A product must be in one of the categories and of one of the brands."

Next to the fields stand the four rules of the shop, word for word from the brief (`RULE_HELP`): exclusions always win; of several rules the highest counts, never the sum; a sale price entered on a pack size stays and the customer pays the lower of the two; regular prices are never changed and go back by themselves.

After the creation the toast says "Saved. N prices updated." (`prices.variants` of the answer) and the admin lands on the page of the rule.

### The preview

A card under the form (`RulePreview`). Nothing is saved by looking.

- **Which request.** A new rule, and a rule whose terms were changed in the form, are previewed with `POST …/preview` and what the form holds (`percent`, `categoryIds`, `brands`, both exclusion lists, and `ruleId` when a rule is edited). A saved rule whose terms are untouched is previewed with `GET …/{id}/preview`. The form rests for 400 ms before a changed draft is asked for; the table is dimmed meanwhile.
- **Summary.** "N pack sizes get the discount · N excluded · N keep a lower sale price · N have a higher automatic discount, of N products." It counts the whole scope, whatever the page and the filter.
- **Table.** A product (name, brand, category, its status when it is not active) with its pack sizes: pack size and article number, regular price, current price, price with this rule, percent, and the outcome as a badge: "Gets the discount", "Excluded", "Sale price is lower", "Higher discount applies" (a link to the other rule). Ten products per page.
- **Filter** by outcome, answered by the API (`outcome=`).
- **Quick actions** (with `discounts.manage`): "Exclude product" under a product, "Exclude this pack size" in a row; both read "Include again" for what the form excludes. They change the two exclusion lists of the form, so the chips above and the preview follow, and nothing is saved until Save.
- While there is no brand, no category or no valid percentage the card says what is missing and asks nothing.

### Change a rule

The same form on the page of the rule, filled from `scope` and `exclusions`. "Save changes" sends `PATCH …/{id}` with only what changed (`toRulePatch`); a list that changed goes whole, since the API replaces it; an emptied end goes as `null`. A product or pack size deleted since reads "Deleted product" or "Deleted pack size"; a deleted category "Deleted category". When the rule changes underneath (the switch, another admin), untouched fields follow (`useFollowRecord`).

Beside the form, "State and reach": state, discount, scope, what the rule reaches at this moment, period, who created it and when.

### Delete a rule

"Delete" on the page and in the list, after a confirmation. It is always possible; the prices go back at once and orders keep what was paid.

### On the product pages

- **Product list and pack sizes.** `pricing.price` is what the customer pays and is what the panel shows as the price. While `pricing.automaticDiscount` is set, a badge "Automatic discount −N %" stands next to it (`AutomaticDiscountBadge`), a link to the rule for an admin with `discounts.read`.
- **The sale-price field** stays bound to `pricing.salePrice`, which is only what was typed on the pack size. The price of a rule is never written into it, so saving a product does not turn a rule's price into a sale price.
- **Price history.** An entry with `automaticDiscountId` is labelled "Automatic discount"; the entry after the rule stopped, "Automatic discount ended".

## Rules and calculations

Limits are `AUTOMATIC_DISCOUNT_RULES` in `src/lib/api/types/automatic-discounts.ts`; the schema is `ruleSchema` (new) and `ruleEditSchema` (existing rule) in `rule-schema.ts`.

| Field | Rule |
| ----- | ---- |
| Name | 1 to 120 characters |
| Discount | A whole number from 1 to 95 |
| Brands, Categories | Up to 200 each; at least one of the two |
| Exclusions | Up to 2,000 products and 2,000 pack sizes |
| Period | The end must be after the start. An existing rule keeps a start: the API cannot be told "now" on a change, so the form does not let the field look empty. |

The panel calculates no price. The price with a rule, the percentage, the outcome of a pack size, the state of a rule and every count come from the API. How the shop decides (the highest rule, the lower of rule and sale price, rounding down to the cent): `automatic-discounts.md`, section 2.

## API calls

All in `automaticDiscountsApi` (`src/lib/api/endpoints/automatic-discounts.ts`), reached as `api.automaticDiscounts`.

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /automatic-discounts` | The list | `list` |
| `GET /automatic-discounts/brands` | The brands to choose from (also in the form of a discount code) | `brands` |
| `GET /automatic-discounts/{id}` | The page of a rule | `get` |
| `POST /automatic-discounts` | Create | `create` |
| `PATCH /automatic-discounts/{id}` | Save, the switch | `update` |
| `DELETE /automatic-discounts/{id}` | Delete | `remove` |
| `POST /automatic-discounts/preview` | The preview of the form | `preview` |
| `GET /automatic-discounts/{id}/preview` | The preview of a saved rule | `previewOf` |

Query keys: `automaticDiscounts.list(query)`, `.detail(id)`, `.brands()`, `.preview(subject, query)`. A write invalidates `invalidation.automaticDiscount`: the rules and the products, whose prices follow. A write to the catalogue invalidates the rules too, since what a rule reaches changes with the products.

| Error | What the admin sees |
| ----- | ------------------- |
| `400 AUTOMATIC_DISCOUNT_INVALID`, `details.field: scope` | At Brands: "Choose at least one brand or category." |
| …, `categoryIds`, `excludedProductIds`, `excludedVariantIds` | At that field: "A selected entry no longer exists." |
| …, `endsAt` | At End: "The end must be after the start." |
| `404 AUTOMATIC_DISCOUNT_NOT_FOUND` | In the list: a toast, and the list is loaded again. On the page: "This automatic discount does not exist". |

Both codes are in the list of known codes (`src/lib/api/errors.ts`) with their sentences in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/automatic-discounts/rules-view.tsx` | The list, its switch, the delete confirmation |
| `src/features/automatic-discounts/rule-view.tsx` | The form, the help card, the facts, the two pages |
| `src/features/automatic-discounts/rule-preview.tsx` | The preview card |
| `src/features/automatic-discounts/exclusion-fields.tsx` | Excluded products and excluded pack sizes |
| `src/features/automatic-discounts/rule-schema.ts` | Schemas, defaults, `toRuleInput`, `toRulePatch`, `toPreviewInput`, error placement |
| `src/features/automatic-discounts/rules.ts` | Texts: percentage, period, reach, the summary, the outcome labels |
| `src/features/automatic-discounts/queries.ts` | Queries and mutations |
| `src/features/discounts/scope-fields.tsx` | The pickers for categories and brands, shared with the discount codes; `scopeText` |
| `src/features/catalogue/automatic-discount-badge.tsx` | The badge on the product pages |
| `src/features/automatic-discounts/rule-flows.test.tsx`, `rule-schema.test.ts` | Tests |
| `mocks/modules/automatic-discounts.ts` | The mock API, with the price run of the shop |

## Not built, limits and known gaps

- No browser spec. The two list addresses are in `e2e/accessibility.spec.ts`, which has not been run with them.
- The mock decides prices the way the backend source does; nothing of this has met the real API.
- A rule cannot be copied, and there is no export of what a rule reaches.
- The preview of a draft that names something deleted meanwhile is refused by the API like the save; the card then says so above the last answer it has.
