# Discount codes

**Status:** Implemented
**API reference:** section 26 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/discount-codes.md`](../reference/backend/discount-codes.md)

Promotional codes of the retail shop. A customer enters a code on the checkout page; the order reserves a use and the payment counts it. A code takes a whole percentage or a fixed amount off the goods, or makes the delivery free. A code can be for all products or for the products of some categories and brands, and for all customers, for registered customers only, or for the people behind some email addresses. An admin creates codes here, switches them, changes their limits and sees the orders made with each. The wholesale site is not involved.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/catalogue/discounts` | `src/app/(panel)/catalogue/discounts/page.tsx` | `DiscountsView` (`src/features/discounts/discounts-view.tsx`) | The list with search, state filter and the on/off switch. |
| `/catalogue/discounts/new` | `src/app/(panel)/catalogue/discounts/new/page.tsx` | `DiscountNewView` (`src/features/discounts/discount-view.tsx`) | The form alone. |
| `/catalogue/discounts/{id}` | `src/app/(panel)/catalogue/discounts/[id]/page.tsx` | `DiscountView` (`src/features/discounts/discount-view.tsx`) | The form, "Uses and state" and the uses table. |

Addresses are `routes.discounts`, `routes.discountNew` and `routes.discount(id)` in `src/lib/routes.ts`. The navigation entry is "Discount codes" in the group "Catalogue". Why there, and why a page per code: [`DECISIONS.md`](../../DECISIONS.md), "Discount codes".

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `discounts.read` | The list, the page of a code and its uses; the navigation entry; the link from an order to the code. |
| `discounts.manage` | New code, save, the switch, switch off, delete. |

The list is only asked of the API with `discounts.read`. Without `discounts.manage`: the form is a disabled `fieldset`, the switch is disabled, and "New code", "Save changes", "Switch off" and "Delete" are `ActionButton`s with a hint. `/catalogue/discounts/new` needs `discounts.manage` as a page. These are permissions of their own, not part of `catalog.*`. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find a code

The list state lives in the address: `q` (searches the code and the note), `status` (the API's state: active, inactive, scheduled, expired, exhausted) and `page`; 24 codes per page (`DISCOUNT_RULES.pageLimit`). Columns: Code (with a copy button) and note, Discount (`valueText`: "10 %", "€5.00" or "Free delivery") with its kind, Applies to (`scopeText`: "Rice · Daawat" or "All products", and under it who the code is for, `eligibilityText`: "All customers", "Registered customers" or "3 email addresses"; from the `lg` width, on a phone as "For …" and a line of its own), State, Uses (`usesText`: "12 of 100 · 1 at checkout", "12 · unlimited": the orders paid with the code, and the uses held right now by orders at the payment page), Period (German time), Once per customer, and the switch.

### Switch a code

The switch of the list sends `PATCH /discounts/{id}` with `isActive` alone. The toast is written from the state the API answers (`switchedText`): taken now, taken from a date, switched on but expired, switched on but used up, or switched off.

### Create a code

`DiscountForm` without a code.

| Field | Notes |
| ----- | ----- |
| Code | Typed, or "Generate": then no `code` is sent and the API makes one of 8 characters. |
| Note | Optional, for the team only. |
| Kind | "Percentage of the goods" (`percent`), "Fixed amount" (`fixed`) or "Free delivery" (`free_delivery`). |
| Percentage or Amount | A whole percent, or euros sent as whole cents. Not shown for free delivery. |
| Applies to products on sale | Off: lines sold at a reduced price get no discount. Not shown and not sent for free delivery. |
| Applies to | "All products" (default) or "Selected categories and brands"; see below. Not shown for free delivery. |
| Customer eligibility | "All customers" (default), "Registered customers only" or "Specific email addresses" with a list of addresses; see below. |
| Minimum goods value | Optional, euros; the goods before the discount, delivery not counted. |
| Maximum uses | Optional, a whole number; empty means no limit. |
| Start, End | Optional, typed as German time, sent as ISO instants. |
| Once per customer | Default off. |
| Switched on / off | Default on. |

`toDiscountInput` leaves empty optional values out. After the creation the admin lands on the page of the code.

### Categories and brands

Added on 15 December 2026 (section 2.1 of the backend document). With "Selected categories and brands" two fields appear: **Categories**, several from the category tree, with the hint "Sub-categories are included.", and **Brands**, several from `GET /v1/admin/automatic-discounts/brands` (each with its number of products). With both filled a line says "A product must be in one of the categories and of one of the brands." Selected with nothing chosen is refused by the form.

- The form is filled from `scope` of the code (`kind`, `categories`, `brands`). A category deleted since (`name: null`) reads "Deleted category".
- Create sends `categoryIds` and `brands` when a scope exists and neither when the code is for all products. A change sends a list that changed, whole; an emptied list as `[]`. Back to "All products" sends both lists empty.
- A scoped code that becomes a free-delivery code sends both lists empty in the same request: the API refuses a scope on free delivery also when only the kind changes.
- `400 DISCOUNT_SCOPE_INVALID` is shown at Categories: "A selected category no longer exists." when the answer names `details.categoryIds`, else "A free-delivery code cannot be limited to categories or brands."
- The scope stands in the list, and as "Applies to" in "Uses and state" on the page of the code.
- The list of categories needs `catalog.read`; without it the field says so and shows what the code already holds. The pickers are `CategoriesField` and `BrandsField` in `src/features/discounts/scope-fields.tsx`, shared with [automatic discounts](automatic-discounts.md).

### Customer eligibility

Added on 24 December 2026 (section 2.2 of the backend document; section 26 of the API reference, "Customer eligibility"). The form has three choices, each with what it means under its label (`ELIGIBILITY_LABEL`, `ELIGIBILITY_HELP` in `rules.ts`), sent as `customerEligibility`:

| Choice | Value | Text under it |
| ------ | ----- | ------------- |
| All customers | `all` | Signed-in customers and guests. |
| Registered customers only | `registered` | Only customers who have an account and are signed in. |
| Specific email addresses | `emails` | Only customers using one of these email addresses. Customers with an account use the address of the account; guests confirm the address with a code sent to it. |

A new code starts on "All customers". A code that exists shows what the API answers; a code made before 24 December 2026 answers `all` and `[]`.

**The list of addresses** (`EligibleEmailsField` in `eligibility-fields.tsx`) stands under the third choice:

- **Add.** One field "Email addresses" with the button "Add"; Enter adds too and does not save the code. An address is trimmed and put in lower case. Several can be pasted, separated by commas, spaces or line breaks (a semicolon separates as well): a paste of two or more entries is added at once. What is on the list already is left out and counted in a sentence; what is no address stays in the field to be corrected. One typed address that is on the list already stays in the field with "This address is on the list already."
- **Edit.** Every address is a field of its own in a row. It is trimmed and put in lower case when the field is left.
- **Remove.** The button at the end of the row ("Remove anna@example.com").
- The count stands right of the label ("3 of 500"). With no address a line says that nobody can use the code yet.

Checked before a save (`emailProblems` and `discountSchema`), only for "Specific email addresses": every row is a valid address of at most 254 characters ("This is not an email address."), none stands twice in any capitals ("This address is on the list already." at the later row), at least 1 ("Add at least one email address." at the list) and at most 500. Text that still stands in the add field is refused too ("Choose Add to put this on the list, or clear the field."), so that a save never drops a typed address without a word. A problem of the list takes the keyboard to the first row that is wrong, or to the add field.

What is sent:

- **Create** (`POST`): `customerEligibility` always; `eligibleEmails` with the whole list for `emails`, and not at all for the other two.
- **Change** (`PATCH`): only what changed. A changed list goes whole as `eligibleEmails` and replaces the stored one (capitals and spaces around an address are no change). A code that becomes one for email addresses sends `customerEligibility` and `eligibleEmails` together. A code that leaves the email addresses sends `customerEligibility` alone; the API removes its list.
- **Leaving the email addresses asks first.** When the saved code has addresses and another choice is made, a line under the choices says "Saving removes the 3 email addresses of this code", and "Save changes" opens a confirmation ("Remove the 3 email addresses of STAFF50?") before anything is sent. "Not now" sends nothing and keeps the form as it is. A new code, and a code without stored addresses, is saved without the question: nothing stored is lost.
- A request that names neither field leaves both as they are: the switch of the list still sends `isActive` alone.

Errors: `400 DISCOUNT_ELIGIBILITY_INVALID` reads "Add at least one email address." at the list. `400 VALIDATION_FAILED` for `eligibleEmails` shows the field message the API sends, at the list.

Who a code is for stands in the list (second line of "Applies to") and as "Customers" in "Uses and state" on the page of the code; a code for email addresses lists them there under "Email addresses". The addresses are customer data: only `GET /discounts` and `GET /discounts/{id}` answer them, both behind `discounts.read`.

### Free delivery

A code of the kind `free_delivery` takes nothing off the goods. The form shows no value field and sends `value: 0`; a note says that, while delivery is priced by the box, such a code makes every box of the order free, and suggests a minimum or a maximum number of uses. In lists its discount reads "Free delivery" with "Nothing off the goods" beneath. Its uses table has no "Taken off" column, since the amount of every use is 0. How the delivery is priced: [`shipping.md`](shipping.md).

### Change a code

The same form on the page of the code. "Save changes" sends `PATCH /discounts/{id}` with only what changed (`toDiscountPatch`); an emptied minimum, start, end or maximum is sent as `null`; kind and value always travel together. No difference says "Nothing to save". When the code changes underneath (the switch, another admin), untouched fields follow (`useFollowRecord`), so that an older value is not sent back as a change.

Once orders were made with a code (`usedCount + reservedCount > 0`, `inUse`), its text is locked: the field is disabled and says how many orders.

Beside the form: "Uses and state" (state, discount, period, "Applies to", "Customers", "Paid orders", "At checkout now", remaining uses, who created it and when, and the email addresses of a code that is for some) and "Uses", every order made with the code, newest first, 25 per page: order number as a link, customer email, amount taken off, state of the use, when ordered, when settled. The card stands in half the page: where its body is narrower than 768 px (`@3xl`), the table keeps "Order", "Taken off" and "State", the time of the order and the customer email stand with the order number (a long address is cut with "…", the full one is its `title`), and the time the use was settled stands under its state. Nothing leaves the card.

**What the two counts mean** (reworded on 8 December 2026, with the backend):

| Shown as | Field | Meaning |
| -------- | ----- | ------- |
| Paid orders | `usedCount` | Orders paid with the code. Only a confirmed payment uses a code. |
| At checkout now | `reservedCount` | Uses held right now by orders at the payment page. The hint under the number: "Held while a customer is at the payment page. Released by itself if the payment does not come." Never a redemption. |

The state of a use (`DISCOUNT_USE_STATE` in `src/lib/status/index.ts`): `reserved` reads "At checkout", `used` "Paid", `released` "Not paid".

### Switch off or delete

The page offers one of two actions. A code no order used has "Delete", which asks and sends `DELETE /discounts/{id}`. A code in use has "Switch off" instead (blocked with a hint when it is off already); its confirmation names the paid orders and the orders waiting for payment, which keep their discount. If a delete is still refused with `DISCOUNT_IN_USE` (an order came in meanwhile), the dialog offers "Switch it off instead".

### The code at Stripe (since 2026-12-28)

Backend rules: [`reference/backend/stripe-checkout.md`](../reference/backend/stripe-checkout.md), section 4; brief: `docs/integration/prompts/admin-panel-stripe-checkout.md` in `radhe-api`. With the checkout on Stripe's page a customer goes from the cart straight to Stripe's payment page. A code can then be entered in the cart (every code) or typed on Stripe's page, where Stripe checks it by itself: that works only for a code whose every rule Stripe knows. Every code answers `stripe: { eligible, blockers[], active, syncedAt, error }`. **The panel only reads it: nothing is sent, there is no "sync now" and no link to Stripe.** The API tells Stripe when a code is created, changed, switched or deleted.

The four cases (`stripeStanding` in `stripe.tsx`), asked in this order:

| Condition | Badge | Tone | Sentence of the box |
| --------- | ----- | ---- | ------------------- |
| `stripe.error` is set | Stripe: not synced | attention | "Stripe could not be updated: `error`. The shop tries again automatically; the code works in the cart meanwhile." |
| `stripe.active` | Cart and Stripe page | success | "Customers can enter this code in the cart or on Stripe's payment page." |
| `stripe.eligible`, not active | Cart and Stripe page (not active now) | neutral | "Customers can enter this code on Stripe's payment page once it is active, has begun and has uses left." |
| not `stripe.eligible` | Cart only | neutral | "Customers enter this code in the cart. It cannot be typed on Stripe's payment page because:" and one line per entry of `blockers` |

| `blockers` | Line |
| ---------- | ---- |
| `free_delivery` | It makes the delivery free. |
| `scope` | It is limited to categories or brands. |
| `sale_items` | It does not apply to products on sale. |
| `customers` | It is limited to registered customers or to email addresses. |
| `once_per_customer` | It can be used once per customer. |

A blocker the panel does not know is shown as the API names it.

- **The list:** the badge stands under the state badge in the column "State", and beside it on a phone.
- **The page of a code:** the box "Stripe checkout" (`StripeCheckoutCard`) between "Uses and state" and "Uses": the help text "On Stripe's payment page a code field appears only when the cart has no code and no coins. A code typed there does not change the delivery fee.", the badge, the sentence, and "Last updated at Stripe: …" whenever `syncedAt` is set. After a save the box shows what the API answered.
- **The form** (new and saved code): a hint under the last field, worked out from the values of the form with the same five rules (`formBlockers`): kind free delivery; a category or a brand chosen ("Selected categories and brands" with nothing chosen is no rule yet); products on sale left out; customers other than all; once per customer. With one of them: "With these rules the code works in the cart only. Customers cannot type it on Stripe's payment page." Without: "Customers can also type this code on Stripe's payment page." It is a hint and checks nothing: every combination is saved as before.
- **Uses and orders:** unchanged. A use made on Stripe's page counts in `usedCount` and stands in the uses like any other.
- An API that answers no `stripe` (older than 2026-12-28): the badge and the box are left out and nothing else changes; the hint of the form stays.

### The code on an order

- **Order lists** (`DiscountBadge` in `src/features/orders/order-columns.tsx`): the code as a badge next to the order number, from `discountCode` of the summary.
- **Order page** (`DiscountBlock` in `src/features/orders/order-items.tsx`): the code, linked to the discount list searched by it when the admin has `discounts.read` (plain text otherwise); "10 % off the goods · €1.80 taken off", or for a free-delivery code "Free delivery" and, when the order's shipping record says `freeByCode`, the regular fee that was saved; the state of the use with a sentence (counts once paid, counted and not given back by a cancellation or refund, or given back because the order was given up unpaid).
- **Lines and totals**: a line shows no tag of the code (its share `item.discountAmount` is not drawn since 2026-12-26); a "Discount" row appears in the totals when `totals.discount` is above 0.

The order page as a whole: [`orders.md`](orders.md).

## Rules and calculations

Limits are `DISCOUNT_RULES` in `src/lib/api/types/discounts.ts`; the schema is `discountSchema` in `discount-schema.ts`.

| Field | Rule |
| ----- | ---- |
| Code | 4 to 20 characters; letters, digits and hyphens, starting and ending with a letter or digit; typed text is made upper-case. |
| Note | Up to 200 characters. |
| Percentage | A whole number from 1 to 100. |
| Fixed amount | 1 cent to 1,000,000 cents (€10,000). |
| Minimum goods value | 1 cent to 10,000,000 cents, or empty. |
| Maximum uses | 1 to 1,000,000, or empty. |
| Period | The end must come after the start. |
| Categories, Brands | Up to 200 each (`DISCOUNT_RULES.scopeMax`). |
| Email addresses | For "Specific email addresses" only: 1 to 500 (`DISCOUNT_RULES.eligibleEmailsMax`), each a valid address of at most 254 characters, none twice in any capitals; sent trimmed and in lower case. |

The state of a code and the state of a use come from the API and are never worked out in the panel. What a code takes off an order, how it is split over lines and VAT rates, and what happens on returns is the API's arithmetic: `discount-codes.md`, section 3, and [`business-logic/discounts-and-rewards.md`](../business-logic/discounts-and-rewards.md). Money: [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).

## API calls

All in `discountsApi` (`src/lib/api/endpoints/discounts.ts`), reached as `api.discounts`.

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /discounts` | The list | `list` |
| `GET /discounts/{id}` | The page of a code | `get` |
| `POST /discounts` | Create | `create` |
| `PATCH /discounts/{id}` | Save, the switch, switch off | `update` |
| `DELETE /discounts/{id}` | Delete | `remove` |
| `GET /discounts/{id}/uses` | The uses table | `uses` |

Query keys: `discounts.list(query)`, `discounts.detail(id)`, `discounts.uses(id, query)`. A write puts the answered code into the detail and into every cached list page (`keepDiscount`) and invalidates `invalidation.discount` (`discounts.all`). Orders are not invalidated: they keep what they were made with.

Errors placed at a field (`discountErrorField`): `DISCOUNT_CODE_TAKEN` and `DISCOUNT_IN_USE` at Code, `DISCOUNT_VALUE_INVALID` at the value (the API's own message is shown, since two rules answer with this code), `DISCOUNT_SCHEDULE_INVALID` at End, `DISCOUNT_SCOPE_INVALID` at Categories, `DISCOUNT_ELIGIBILITY_INVALID` at the list of email addresses. `DISCOUNT_NOT_FOUND` on the page shows "This code does not exist". See [`api/README.md`](../api/README.md).

## Source files

| File | Role |
| ---- | ---- |
| `src/features/discounts/discounts-view.tsx` | The list and its switch. |
| `src/features/discounts/discount-view.tsx` | The form, the facts, the uses, the two pages, delete and switch off. |
| `src/features/discounts/discount-schema.ts` | Schema, `toDiscountInput`, `toDiscountPatch`, error placement; the checks of the email addresses (`emailProblems`, `splitEmails`, `losesEmails`). |
| `src/features/discounts/rules.ts` | Labels and texts: `valueText`, `usesText`, `periodText`, `inUse`, `eligibilityText` and the labels of the three choices. |
| `src/features/discounts/eligibility-fields.tsx` | "Customer eligibility": the three choices and the list of email addresses. |
| `src/features/discounts/scope-fields.tsx` | The pickers for categories and brands, `scopeText`, `useBrands`. |
| `src/features/discounts/stripe.tsx` | The code at Stripe: `stripeStanding`, the labels, `blockerLine`, `formBlockers`, `StripeBadge` and the box `StripeCheckoutCard`. |
| `src/features/discounts/queries.ts` | Queries and mutations. |
| `src/features/orders/order-columns.tsx`, `src/features/orders/order-items.tsx` | The code on an order. |
| `src/features/discounts/discount-flows.test.tsx`, `discount-schema.test.ts` | Tests. |
| `e2e/discounts.spec.ts` | Switch off from the list, create with a typed text, a read-only role. |
| `mocks/modules/discounts.ts` | The mock API. |

## Not built, limits and known gaps

- **The code at Stripe has only met the mock API** and was never seen in a browser; `e2e/discounts.spec.ts` has no case for it. The badge under the state badge was not seen at the width of the owner's screen.
- The texts of the page still say that a customer enters a code "on the checkout page". With the checkout on Stripe's page the code is entered in the cart; the brief of 2026-12-28 asked to change nothing else of the page, so they stand.
- The hint of the form is the panel's own reading of the five rules. Whether a saved code can be typed at Stripe is what the API answers, in the box.
- A code cannot be limited to single products; the API has no such rule. Categories and brands, and customers: see above.
- Customer eligibility has only met the mock API and was never seen in a browser. `e2e/discounts.spec.ts` has no case for it.
- The list cannot be filtered by who a code is for; the API has no such filter.
- Email addresses are typed or pasted; a file cannot be uploaded. The list of the form draws every address as a row (up to 500) in a frame that scrolls.
- The confirmation before the addresses are removed stands for a saved code only. On a new code, addresses that were added and then left for another choice are not sent and not asked about; they are back when the choice is made again before the save.
- The panel checks an address with its own rule (`z.email()` of zod), the API with its own. An address only the API refuses comes back as its field message at the list.
- No export of the uses and no totals over all codes.
- An order cannot be given a code, or lose one, in the panel; only the customer applies a code at checkout.
- The link from an order leads to the code list searched by the code, not straight to the page of the code: the order carries the text of the code, not its id.
- An emptied note is sent as `""` on a change. Whether the API clears the note with that is an open question in `DECISIONS.md`, "Open items".
