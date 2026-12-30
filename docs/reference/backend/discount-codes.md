# Discount codes (retail shop)

Promotional codes of the retail shop: the admin creates them in the panel, a customer enters one on the checkout page, and the bill, the order, the invoice and any credit note carry the discount. A code takes a percentage or an amount off the goods, or makes the delivery free. The wholesale site and its quotations are not involved.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-10-28; customer eligibility 2026-12-24 (section 2.2); codes for categories and brands 2026-12-14 (section 2.1); guests 2026-11-01; free-delivery codes 2026-11-20; a code is used only by a paid order, and an unpaid checkout no longer blocks it, since 2026-12-08 (section 1.1) |
| **Code** | `src/modules/discounts`; the arithmetic and the rules in `src/modules/discounts/discount-rules.ts`; priced into a bill by `src/modules/cart/quote.service.ts`; the proof of a guest's address in `src/modules/discounts/discount-email-proof.service.ts` |
| **Collections** | `discountCodes`, `discountUses`, `discountEmailCodes` |
| **Permissions** | `discounts.read`, `discounts.manage` |
| **Admin panel** | Built, except customer eligibility and how a code is shown (section 10) |
| **Retail website** | Built for percentage and fixed codes; `free_delivery` as above; customer eligibility and how a code is shown open (section 10) |
| **Tests** | `test/discount-eligibility.e2e-spec.ts`, `test/discount-scope.e2e-spec.ts`, `test/discounts.e2e-spec.ts`, `test/discount-redemption.e2e-spec.ts`, `test/shipping.e2e-spec.ts`, `src/modules/discounts/discount-rules.spec.ts` |

## 1. How it works

```text
Shop (checkout page)                   API                                   Admin panel
────────────────────                   ───                                   ───────────
                                                                             POST /v1/admin/discounts   DIWALI10, 10 %, max 100 uses
PUT /v1/store/checkout/discount ─────► the code is checked against the cart
  { code: "diwali10" }                 and kept with the cart; the bill
                                       answers with the discount taken off
GET /v1/store/cart ───────────────────► the same bill, until the code is removed or the order paid
POST /v1/store/checkout ─────────────► the order is made with the discount;
                                       one use of the code is HELD while the
                                       payment page is open (reservedCount + 1)
   payment succeeds (Stripe webhook) ► the use is COUNTED (usedCount + 1, reservedCount − 1)
   the page closes unpaid, the order
   is cancelled, given up or replaced ► the use is RELEASED (reservedCount − 1)
```

- **One code per order.** Applying another code replaces the first.
- **The checkout page only.** The cart page shows no code field; the bill of every cart endpoint still carries the discount once applied, so the totals are the same everywhere.
- **A code is used when an order is paid with it, and by nothing else.** Applying it to the cart, making an order or opening the payment page uses nothing. A checkout that was abandoned, cancelled, expired or failed leaves the code free for the same customer (section 1.1).
- **Nothing is counted before the payment.** Two orders at the same moment cannot both take the last use: the hold is one atomic step in the database with the limit in its condition.
- **A paid order keeps its use** even if it is cancelled or refunded later. A use is given back only when the order was never paid.
- **Old orders are untouched.** Orders from before this feature have no `discount` and answer `totals.discount: 0`.

## 1.1 When a code counts as used

The only event that uses a code is the **confirmed payment** of an order: Stripe's signed webhook (or the question the API asks Stripe itself) settles the order, and in the same database transaction that marks the order paid the use becomes `used` and `usedCount` goes up. Stripe sending the event twice, or the webhook and the customer's return arriving together, counts one use: the event id is kept, and the use changes state once.

Before that an order only **holds** a use, so that the last use of a limited code cannot be promised to two people who are both at the payment page. A hold is temporary, and it never stands in the customer's own way:

| What happens | The use of the code |
| --- | --- |
| The customer applies the code to the cart | Nothing is held. The cart only remembers the text of the code. |
| Checkout: the order is made, the payment page opens | Held (`reserved`) |
| The customer pays | Used (`used`), with the payment, in one transaction |
| The customer leaves the payment page, comes back and applies the code again | Accepted. Their own held use does not make the code `already_used` or `exhausted` for them. |
| The customer checks out again with the same limited code (changed cart, or the same) | The earlier unpaid order with that code is **replaced**: its payment page is closed at Stripe, its use released, the order removed. The new order holds the use. If the earlier order turns out to be paid at that very moment, it is settled and keeps the code; the new checkout is then refused with `already_used` or `exhausted`, as it must be. |
| The payment page expires, or the payment fails (`checkout.session.expired`, `checkout.session.async_payment_failed`) | Released. The order stays and can still be paid ("pay again"). |
| The customer or an admin cancels the unpaid order | Released |
| An unpaid order sits without an open payment page | Released by the cleanup job within minutes (`DISCOUNT_RELEASE_GRACE_MS`, five minutes without a change), whatever happened to the webhook |
| The customer asks to pay an order whose use was released ("pay again") | The use is taken again before a new payment page opens. If the code is gone by then (someone else took the last use, or the customer paid another order with it), the order is cancelled and the call answers `409 ORDER_NOT_PAYABLE` with `details.reason: "discount_unavailable"` and `details.discount { code, reason }`: the customer orders again at the price that applies now. |
| A payment arrives for an order whose use was released (a page that was still open in another tab) | The use is taken again before any money is captured. If that is not possible, the bank's approval is let go: **no money is taken**, the order is cancelled, and the customer is told the payment did not go through. |
| An order of 72 hours without payment | Removed with its hold, as before |

"Limited" is a code with `oncePerCustomer` or `maxUses`. A code without either has nothing to run out of: an earlier unpaid order with it is left alone and can still be paid.

A paid order keeps its use, also when it is cancelled or refunded later.

**Why this changed (2026-12-08).** Before, the hold of an unpaid order counted against the customer for as long as the order existed: up to 72 hours. A customer who went to Stripe, came back without paying and changed the cart was told the code had "already been used" (once per customer) or was "exhausted" (the last use), although nobody had paid with it.

**Checking the records.** `npm run discounts:reconcile` reports, without writing, every held use whose order is gone, cancelled, already paid or has let it go, and every code whose `usedCount` or `reservedCount` differs from its uses. `npm run discounts:reconcile -- --apply` releases what is held for nothing, counts what was paid, and corrects the counters by the difference. It is safe to run at any time and more than once; holds of orders with a payment in progress are left alone, and an order whose page simply closed is left to the cleanup job. The same logic is `DiscountReconciliationService` (`src/modules/orders/discount-reconciliation.service.ts`).

**The cleanup job** (`POST /v1/jobs/run`, and by the API itself) answers `checkout: { expired, settled, purged, released }`; `released` counts the holds it let go in that run.

## 2. The rules of a code

| Rule | Field | Meaning |
| --- | --- | --- |
| Kind and size | `type`, `value` | `percent` with a whole percent (1–100), or `fixed` with cents (up to 1,000,000 = 10,000 €). A fixed amount never exceeds the value of the goods it applies to. Since 2026-11-20 also `free_delivery` with the value 0: nothing off the goods, and the order is delivered free ([shipping](shipping/README.md), section 6). |
| Scope | `categoryIds`, `brands` | Which products the code is for: all (both empty, as every code made before 2026-12-14), some categories, some brands, or both. Section 2.1. Not for `free_delivery`. |
| Customers | `customerEligibility`, `eligibleEmails` | Who may use the code: all customers (default, as every code made before 2026-12-24), customers with an account, or the people behind some email addresses. Section 2.2. |
| Products on sale | `appliesToSaleItems` | `true` (default): every product gets the discount, on its sale price where there is one. `false`: lines whose unit price is a reduced one are left out. |
| Minimum | `minOrderValue` | Cents the goods in the cart must be worth **before** the discount (all lines that can be ordered, delivery not counted). A cart below it is told the amount that is missing (section 5). |
| Period | `startsAt`, `expiresAt` | Optional instants. Before `startsAt` the code is `scheduled`; from `expiresAt` on it is `expired`. |
| Limit | `maxUses` | How often the code may be used in all; nothing means without limit. `usedCount + reservedCount` counts against it: paid orders, and orders at the payment page right now. A customer's own held use does not count against that customer. |
| One per customer | `oncePerCustomer` | The customer may pay one order with it. Only a paid order counts: an order that waits for its payment, was abandoned, cancelled or expired does not. |
| Switch | `isActive` | Off: the code cannot be applied, whatever else. Orders that used it are not affected. |

**State** (derived, in this order): `inactive` → `scheduled` → `expired` → `exhausted` → `active`.

### 2.1 Codes for categories and brands

A code can be for selected categories, selected brands, or both. Several categories and several brands can be named on one code.

| Code | `categoryIds` | `brands` | Takes its discount off |
| --- | --- | --- | --- |
| `ALL10` | | | every product (as before) |
| `RICE10` | Rice | | the rice in the cart |
| `SNACKS10` | Snacks, Sweets | | the products of either category |
| `DAAWAT15` | | Daawat | Daawat products of any category |
| `BRANDS20` | | Balaji, Haldiram | the products of either brand |
| `RICE5` | Rice | Daawat | Daawat rice only: a product must match a category **and** a brand |

- **Only the products in the scope are reduced.** The percentage is taken off their lines; a fixed amount is spread over their lines and is never more than they cost. The rest of the cart is paid in full: `lines[].discountAmount` is 0 there.
- **A category includes its sub-categories.** A product carries its category and every category above it, so a code for "Snacks" counts a product of "Snacks › Namkeen".
- **Brands are compared as the products name them**, exactly, like the brand filter of the shop. `GET /v1/admin/automatic-discounts/brands` lists them with their number of products.
- **Every other setting works as before, inside the scope.** `appliesToSaleItems: false` leaves out the reduced products of the scope (reduced by a sale price or by an [automatic discount](automatic-discounts.md)). `minOrderValue` still counts the goods of the whole cart. Period, limit, once per customer and the counting of uses with the payment are untouched.
- **A cart with none of its products** is refused with the reason `no_matching_products`.
- **Free delivery is for the order.** A code of the type `free_delivery` cannot have a scope (`400 DISCOUNT_SCOPE_INVALID`).
- **Codes made before** have no scope and are for all products; nothing was migrated.

**Code text:** letters, digits and hyphens, 4 to 20 characters, stored upper case. Customers may type it in any case. A generated code has 8 characters from `A–Z 2–9` without `I`, `O`, `0`, `1`.

### 2.2 Who may use a code (customer eligibility)

Since 2026-12-24 a code says which customers it is for. `customerEligibility` has one of three values:

| `customerEligibility` | In the panel | Who may use the code |
| --- | --- | --- |
| `all` (default) | All customers | Everybody: customers who are signed in, and guests. |
| `registered` | Registered customers only | Customers who have an account and are signed in. A visitor and a guest are refused (`sign_in_required`). |
| `emails` | Specific email addresses | The people behind the addresses in `eligibleEmails`, with or without an account, once the address is proven to be theirs. |

- **Codes made before** carry no value and are for all customers. Nothing was migrated, and nothing about them changed.
- **The addresses of an `emails` code.** 1 to 500, each a valid address, each once. They are stored trimmed and in lower case, and the address of the customer is compared the same way, so capitals never matter: `Anna@Example.com` on the code is `anna@example.com` at the checkout. The same address twice (in any capitals) is refused. `PATCH` with `eligibleEmails` **replaces** the list: to add, change or remove an address, send the new list. The other two kinds keep no addresses: a code that changes from `emails` to another kind loses its list, and addresses sent along with `all` or `registered` are not stored.
- **The address must be proven to belong to the person** before the code takes anything off:
  - **A customer with an account** uses the address of the account. It was proven by the six-digit code of the sign-up (`customers.emailVerifiedAt`), and an account cannot change its address, so there is nothing for the customer to do. An account cannot be made without that proof; should one be without it all the same, it is answered `email_verification_required`.
  - **A guest** proves the address at the checkout: the shop asks for a six-digit code to the address, the guest types it in, and the API answers a token that counts for two hours (section 5.1). The token is sent with the address to `POST /v1/store/cart/preview` and `POST /v1/store/guest/checkout`. It proves that one address and nothing else.
- **When it is checked.** Every time a bill is made: when the code is applied (`PUT /v1/store/checkout/discount`, `POST /v1/store/cart/preview`), on every later bill of the cart, and **again when the order is made**, immediately before the payment page opens (`POST /v1/store/checkout`, `POST /v1/store/guest/checkout`). A customer who may not use the code by then (the admin took the address off, the token ran out) gets `409 DISCOUNT_NOT_APPLICABLE`, and no order is made. An order that was made keeps its code: "pay again" does not ask who the customer is a second time, as it does not ask for the period or the switch of the code.
- **Counting is unchanged.** A use is held while the payment page is open and counted with the confirmed payment only (section 1.1).
- **Every other setting works as before**, together with the eligibility: scope (categories, brands), products on sale, minimum, period, limit and once per customer. "Once per customer" counts per customer record; a guest's record is the one of the email address, and it becomes the account when that person signs up, so the one order stays the one order.
- **The addresses are told to nobody but the admin.** Only `GET /v1/admin/discounts` and `…/{id}` (permission `discounts.read`) answer them. No answer of the shop carries them, and none tells whether somebody else's address is on a code:
  - an address that is not proven is answered `email_verification_required`, whether it is on the code or not;
  - asking for the confirmation code is always answered the same way, and a code is sent only to an address the discount code names;
  - a wrong confirmation code, a dead one and an address nobody sent a code to are answered the same way;
  - `email_not_eligible` is told only to somebody who proved the address, about their own address.
- **Order of the checks:** the code exists → its state (`inactive`, `not_started`, `expired`, `exhausted`) → who the customer is → once per customer → the cart (minimum, scope, sale).

**The reasons of a refusal that come with it**, each with its text in both languages (`details.messages` of the error, `discount.message` of the bill):

| `reason` | When | English | German |
| --- | --- | --- | --- |
| `sign_in_required` | a `registered` code, and nobody is signed in | This code is for customers with an account. Please sign in to use it. | Dieser Code gilt für Kundinnen und Kunden mit Konto. Bitte melden Sie sich an, um ihn einzulösen. |
| `email_required` | an `emails` code, and the guest gave no address yet | This code is for certain email addresses. Please enter your email address first. | Dieser Code gilt für bestimmte E-Mail-Adressen. Bitte geben Sie zuerst Ihre E-Mail-Adresse ein. |
| `email_verification_required` | an `emails` code, and the address is not proven (no token, a token of another address, a token that ran out) | This code is for certain email addresses. Please confirm your email address to use it. | Dieser Code gilt für bestimmte E-Mail-Adressen. Bitte bestätigen Sie Ihre E-Mail-Adresse, um ihn einzulösen. |
| `email_not_eligible` | an `emails` code, and the proven address is not one of its addresses | This code is not valid for your email address. | Dieser Code gilt nicht für Ihre E-Mail-Adresse. |

The nine reasons there were before have a German text now too (`REFUSAL_MESSAGES_DE` in `src/modules/discounts/discount-rules.ts`).

## 3. The arithmetic: VAT, lines, returns

The discount comes off the **goods**, never off the delivery fee, and is spread over the lines that qualify **in proportion to their value**:

- `amount` = round(eligible goods × percent / 100), or min(fixed value, eligible goods).
- Each eligible line carries its share, rounded down; the cents that rounding leaves over go to the lines with the largest remainders, so the shares add up exactly and no line goes below zero.
- `lineTotal` of a line = units × unit price − its share. **VAT is computed on what is really paid** (the reduced price is the taxable amount, as German VAT law requires), once per rate on the sum of that rate, as before.
- `totals.subtotal` is the goods **before** the discount, `totals.discount` the amount taken off, `totals.total = subtotal − discount + deliveryFee`.
- **Free delivery** is reached with what is paid for the goods after the discount.
- **Returns and corrections:** a returned unit is refunded at what was paid for it: unit price less the proportional part of the line's discount (`round(discountAmount × units / quantity)`). `finalTotals` carries `discount` the same way, so credit notes stay exact.
- **Invoices and credit notes** list the products at their unit prices and then one negative line per VAT rate, `Discount DIWALI10` / `Rabatt DIWALI10`, so the reduction is on the document and the VAT summary matches. The PDF shows these lines once, as the row "Discount DIWALI10" of its bill between "Subtotal" and "Shipping", not as rows of its table.

Example (10 % on 2 × 3.99 at 7 % and 1 × 9.99 at 19 %, delivery 4.99):

| | before | discount | paid |
| --- | --- | --- | --- |
| Atta 2 × 3.99 | 7.98 | 0.80 | 7.18 |
| Ghee 1 × 9.99 | 9.99 | 1.00 | 8.99 |
| Goods | 17.97 | 1.80 | 16.17 |
| Delivery | | | 4.99 |
| **Total** | | | **21.16** |

One bag of atta returned: refund 3.99 − 0.40 = **3.59**; the credit note shows `1 × Atta 3.99` and `Discount DIWALI10 −0.40` at 7 %.

## 4. Data model

**`discountCodes`**

| Field | Type | Notes |
| --- | --- | --- |
| `code` | string | upper case, unique |
| `note` | string? | internal, ≤ 200 |
| `type` | `percent` \| `fixed` \| `free_delivery` | `free_delivery`: `value` and `amount` are 0; the delivery fee of the bill is 0 |
| `value` | int | whole percent, or cents |
| `appliesToSaleItems` | boolean | default true |
| `categoryIds` | ObjectId[] | the categories the code is for, sub-categories included; empty or absent = every category |
| `brands` | string[] | the brands the code is for; empty or absent = every brand |
| `customerEligibility` | `all` \| `registered` \| `emails` | who may use the code; absent (codes made before 2026-12-24) = `all` |
| `eligibleEmails` | string[] | the addresses of an `emails` code, trimmed and lower-case, 1 to 500; empty for the other kinds |
| `minOrderValue` | int? | cents, goods before the discount |
| `startsAt`, `expiresAt` | Date? | |
| `maxUses` | int? | nothing = unlimited |
| `oncePerCustomer` | boolean | default false |
| `isActive` | boolean | default true |
| `usedCount` | int | orders paid with the code |
| `reservedCount` | int | uses held right now: orders with the code whose payment is under way |
| `stripe` | object? | how the code stands at Stripe, for the [checkout on Stripe's page](stripe-checkout.md#4-discount-codes): `promotionCodeId`, `couponId`, `signature` (what they were made of), `syncedAt`, `error` |
| `createdBy` | ObjectId | admin |
| `createdAt`, `updatedAt` | Date | |

Indexes: unique `code`; `(isActive, _id)`.

**`discountUses`** — one record per order made with a code.

| Field | Type | Notes |
| --- | --- | --- |
| `codeId`, `code` | | |
| `customerId`, `customerEmail` | | |
| `orderId`, `orderNumber` | | |
| `amount` | int | cents taken off the order |
| `state` | `reserved` \| `used` \| `released` | held for an order at the payment page; paid; let go. A released use of an order that still waits is taken again (`reserved`) when the customer pays after all |
| `counts` | boolean | true while reserved or used |
| `perCustomer` | boolean | copied from the code |
| `settledAt` | Date? | paid, or let go; absent while held |

Indexes: unique `orderId`; unique `(codeId, customerId)` **partial on `perCustomer: true, counts: true`** (this is what holds a customer to one order, whatever arrives at the same moment); `(codeId, _id)`.

**`discountEmailCodes`** — a confirmation code that waits to be typed in by a guest; one per address. Gone once the code was typed in, and by itself when the code is dead.

| Field | Type | Notes |
| --- | --- | --- |
| `email` | string | trimmed and lower-case |
| `codeHash` | string | keyed hash (`LINK_HMAC_SECRET`) of the six digits; the code itself is only in the email |
| `expiresAt` | Date | 15 minutes after the code was sent |
| `attempts` | int | wrong codes since the last one was sent; 5 at most |
| `sends` | int | codes sent while the record lives; 5 at most |
| `lastSentAt` | Date | a new code at the earliest 60 seconds later |

Indexes: unique `email`; `expiresAt` with `expireAfterSeconds: 0` (the database removes the record).

The proof itself is not stored: the token is the time it ends plus a signature of the address and that time (`LINK_HMAC_SECRET`).

**`carts.discountCode`** (string?): the code of the checkout page, kept until the order is paid (the cart is emptied then) or the customer removes it.

**`orders`**: `discount { codeId, code, type, value, amount, state }` when a code was applied; `items[].discountAmount` (cents taken off the line); `totals.discount` and `finalTotals.discount`.

**`invoices`**: the discount lines (negative, per VAT rate) and `totals.discount`.

Run `npm run db:indexes` after deploying: the two collections and their indexes are new. The change of 2026-12-08 needs no new index and no migration. The change of 2026-12-24 needs no migration (a code without `customerEligibility` is for all); `npm run db:indexes` adds the two indexes of `discountEmailCodes`, which the guest's confirmation works without, but which keep the collection to one record per address and empty it by itself.

## 5. Store API (checkout page)

<!-- docs:routes /v1/store/checkout/discount -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| PUT | `/v1/store/checkout/discount` | Customer | Apply a discount code to the cart |
| DELETE | `/v1/store/checkout/discount` | Customer | Remove the discount code from the cart |
| POST | `/v1/store/checkout/discount/email-verification` | Public | Send a guest the code that confirms their email address |
| POST | `/v1/store/checkout/discount/email-verification/confirm` | Public | Confirm the email address of a guest with the code |

<!-- docs:end -->

All with the customer session. The answer of every call below is **the full bill** of section 8.1 of [store-api.md](../api/store-api.md), which now carries:

```json
{
  "lines": [{ "…": "", "unitPrice": 399, "discountAmount": 80, "lineTotal": 718, "vatAmount": 47 }],
  "totals": { "currency": "EUR", "subtotal": 1797, "discount": 180, "deliveryFee": 499, "total": 2116, "netTotal": 1886, "vatTotal": 230, "vat": ["…"] },
  "delivery": { "fee": 499, "freeFrom": 5000, "missingForFree": 3383 },
  "discount": { "code": "DIWALI10", "type": "percent", "value": 10, "amount": 180, "applied": true, "reason": null, "message": null, "minOrderValue": null, "missingAmount": null, "scope": null }
}
```

`discount.message` (since 2026-12-24) is `null` for a code that is applied, else the text for `reason` in the language of the request (`?locale=` or `Accept-Language`), ready to show.

`discount.minOrderValue` and `discount.missingAmount` (since 2026-12-29) say what a cart lacks for the minimum of a code. Both are `null`, except while `reason` is `below_minimum`: then `minOrderValue` is the goods value the code requires and `missingAmount` what the goods in the cart are short of it, in cents, and `message` says the amount instead of a general sentence:

```json
"discount": { "code": "SAVE5", "type": "fixed", "value": 500, "amount": 0, "applied": false, "reason": "below_minimum", "message": "Add €10.50 more to your cart to use this discount code.", "minOrderValue": 2000, "missingAmount": 1050, "scope": null }
```

In German: "Legen Sie noch Artikel im Wert von 10,50 € in den Warenkorb, um diesen Rabattcode zu nutzen." The amount is worked out with every bill, by the rule of section 2 that decides the refusal (`minimumGapOf` beside `cartRefusalOf`): the goods of all lines that can be ordered, before the discount, delivery not counted. So it follows the cart: it shrinks as products are added, and once the minimum is reached the code applies, `message` is `null` again and both fields are `null`. Nothing about the rule changed; the bill only says the figure the rule already used.

`discount.scope` is `null` for a code for all products, else `{ categories: [{ id, slug, name }], brands: [] }` in the language of the request: what the code is for, so the page can say "10 % off Rice". Only the lines of those products carry a `discountAmount`.

`discount` is `null` while no code is entered. When a code was applied and later stops applying (the cart shrank below the minimum, the code ran out), it stays on the bill with `applied: false`, `amount: 0` and a `reason`, so the page can say so; the checkout then refuses and removes it (below).

### `PUT /v1/store/checkout/discount`

Body `{ "code": "diwali10" }` (any case, ≤ 40 characters). Checks the code against the current cart and keeps it with the cart. Rate limit 20 per minute.

- `200`: the bill with the discount.
- `400 DISCOUNT_NOT_APPLICABLE` with `details: { code, reason, messages: { en, de } }`; nothing is kept. `reason` is one of `not_found`, `inactive`, `not_started`, `expired`, `exhausted`, `already_used`, `below_minimum`, `nothing_eligible` (every product in the cart that the code is for is on sale, and the code excludes those), `no_matching_products` (the code is for some categories or brands, and the cart has none of their products), and since 2026-12-24 `email_not_eligible` (the code is for some email addresses, and the address of the account is not one of them; section 2.2). `already_used` means the customer **paid** an order with a once-per-customer code; an unpaid order of theirs never causes it. `exhausted` does not count the customer's own unpaid order either. `details.messages` (since 2026-12-24) carries the text for the reason in English and German; the `message` of the error is the English one, as before.
- For `below_minimum` (since 2026-12-29) the texts say the amount to add ("Add €10.50 more to your cart to use this discount code."), and `details` carries two more fields in cents: `minOrderValue` and `missingAmount`. The cart still keeps nothing: a page that wants the code to apply once the cart is large enough sends the call again after the cart changed. The same answer twice is one entry in the record of the cart ([shopping carts](shopping-carts.md)), not two.
- A customer who is signed in never gets `sign_in_required` or `email_required`, and `email_verification_required` only in the case section 2.2 names (an account without a proven address, which cannot be made).

### `DELETE /v1/store/checkout/discount`

Removes the code. `200` with the bill.

### `POST /v1/store/checkout`

The request carries no code: the order is made with the code kept on the cart, and `expectedTotal` is the `totals.total` of the bill with the discount. Who may use the code is checked again here. Refusal of its own: `409 DISCOUNT_NOT_APPLICABLE` with `details: { code, reason, messages: { en, de } }` when the code stopped applying (for `below_minimum` with `minOrderValue`, `missingAmount` and the amount in the texts, as on apply); the code is removed from the cart, and the page should load the bill again. The answer's `order` carries `discount { code, type, value, amount, state }` (`state: "reserved"`), `items[].discountAmount` and `totals.discount`. With a limited code, an earlier unpaid order of the customer with the same code is replaced by this one (section 1.1); the website has nothing to do for it.

The order (`GET /v1/store/orders/{orderNumber}`) carries the same `discount` block with `state` `reserved`, `used` or `released`, plus `finalTotals.discount`. `released` on an order that still waits for its payment means only that no payment page is open; the price of the order is unchanged and "pay again" takes the code back.

**Pay again** (`POST /v1/store/orders/{orderNumber}/pay`, `POST /v1/store/guest/orders/{orderNumber}/pay`): besides its other refusals, `409 ORDER_NOT_PAYABLE` with `details: { status: "cancelled", paymentStatus, reason: "discount_unavailable", discount: { code, reason } }` when the code of the order is no longer available. The order is cancelled by then. The website should say so ("The discount code of this order is no longer available. Please order again.") and lead back to the cart. Invoices and credit notes (`GET /v1/store/invoices/{number}`) list the discount lines and `totals.discount`.

### 5.1 A guest confirms the email address

Only for a code with `customerEligibility: "emails"`, and only for somebody who is not signed in. The page learns that it is needed from the bill: `POST /v1/store/cart/preview` with `discountCode` answers `discount.applied: false` with `reason: "email_required"` (send `email` too) or `"email_verification_required"` (confirm the address, below).

**`POST /v1/store/checkout/discount/email-verification`** — body `{ "discountCode": "VIP10", "email": "gita@example.com" }`; `?locale=` or `Accept-Language` chooses the language of the email. No session. Rate limit 5 per minute.

- Always `202 { "accepted": true, "validMinutes": 15, "resendAfterSeconds": 60 }`, whatever happened. A six-digit code is emailed only when the discount code is switched on, is for some addresses, and names this one; and not within 60 seconds of the last code to the address, nor more than five times while a code is alive. The page says "If this code is for your address, we have sent you a confirmation code", and offers "send again" after `resendAfterSeconds`.
- The email (EN/DE) has the subject "482913 is your Radhe Foods confirmation code" / "482913 ist Ihr Bestätigungscode für Radhe Foods".

**`POST /v1/store/checkout/discount/email-verification/confirm`** — body `{ "email": "gita@example.com", "verificationCode": "482913" }`. No session. Rate limit 10 per minute.

- `200 { "discountEmailToken": "mjq3x1a0.Jk…", "expiresAt": "2026-12-24T16:05:00.000Z" }`. The token counts for two hours and for this address only. The code is used up.
- `400 DISCOUNT_EMAIL_CODE_INVALID` with `details.messages { en, de }` for a wrong code, a code that ran out (15 minutes, or five wrong codes) and an address no code was sent to, all alike. The guest asks for a new code.
- `400 VALIDATION_FAILED` for an address that is none or a code that is not six digits.

**Then:** `POST /v1/store/cart/preview` with `{ items, discountCode, email, discountEmailToken }` answers the bill with the discount, or `reason: "email_not_eligible"` when the proven address is not on the code. `POST /v1/store/guest/checkout` takes `discountEmailToken` next to `discountCode`; its `email` is the address that counts. Without the token, with one of another address or with one that ran out, the checkout answers `409 DISCOUNT_NOT_APPLICABLE` with `reason: "email_verification_required"`, and no order is made: the guest confirms again. A token that is malformed is `400 VALIDATION_FAILED`.

## 6. Admin API

<!-- docs:routes /v1/admin/discounts -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/discounts` | Admin: `discounts.read` | Discount codes, newest first |
| POST | `/v1/admin/discounts` | Admin: `discounts.manage` | Create a discount code |
| GET | `/v1/admin/discounts/{id}` | Admin: `discounts.read` | One discount code with its counts |
| PATCH | `/v1/admin/discounts/{id}` | Admin: `discounts.manage` | Change a discount code, switch it on or off |
| DELETE | `/v1/admin/discounts/{id}` | Admin: `discounts.manage` | Delete a discount code nobody has used |
| GET | `/v1/admin/discounts/{id}/uses` | Admin: `discounts.read` | The orders made with the code, newest first |

<!-- docs:end -->

Base `/v1/admin/discounts`. The code object:

```json
{
  "id": "6720…", "code": "DIWALI10", "note": "Diwali newsletter",
  "type": "percent", "value": 10, "appliesToSaleItems": true,
  "scope": { "kind": "categories", "categories": [{ "id": "6701…", "name": { "en": "Rice", "de": "Reis" } }], "brands": [] },
  "customerEligibility": "emails", "eligibleEmails": ["anna@example.com", "gita@example.com"],
  "minOrderValue": null, "startsAt": null, "expiresAt": "2026-11-15T23:00:00.000Z",
  "maxUses": 100, "oncePerCustomer": true, "isActive": true,
  "usedCount": 12, "reservedCount": 1, "remainingUses": 87, "state": "active",
  "createdBy": { "id": "…", "name": "Vrushabh" }, "createdAt": "…", "updatedAt": "…"
}
```

| Endpoint | Permission | Body / query | Answer |
| --- | --- | --- | --- |
| `GET /v1/admin/discounts?q=&status=&page=&limit=` | `discounts.read` | `q` searches code and note; `status` one of `active`, `inactive`, `scheduled`, `expired`, `exhausted` | page `{ items, page, limit, total, totalPages }`, newest first |
| `POST /v1/admin/discounts` | `discounts.manage` | `{ code?, note?, type, value, appliesToSaleItems?, categoryIds?, brands?, customerEligibility?, eligibleEmails?, minOrderValue?, startsAt?, expiresAt?, maxUses?, oncePerCustomer?, isActive? }`; without `code` one is generated; without `customerEligibility` the code is for `all` | `201 { discount }` |
| `GET /v1/admin/discounts/{id}` | `discounts.read` | | `{ discount }` |
| `PATCH /v1/admin/discounts/{id}` | `discounts.manage` | any field of the create body; a field that is left out stays as it is; `null` removes `note`, `minOrderValue`, `startsAt`, `expiresAt`, `maxUses` (an empty `note` removes it too); `isActive` switches the code on or off; `categoryIds` and `brands` replace the list that was there, and `null` or `[]` opens the code to every category or brand; `eligibleEmails` replaces the list of addresses, and `customerEligibility` other than `emails` removes it | `{ discount }` |
| `DELETE /v1/admin/discounts/{id}` | `discounts.manage` | | `204`; `409 DISCOUNT_IN_USE` once an order used or reserved it (switch it off instead) |
| `GET /v1/admin/discounts/{id}/uses?page=&limit=` | `discounts.read` | | page of `{ id, orderId, orderNumber, customer { id, email }, amount, state, at, settledAt }`, newest first |

`stripe` (since 2026-12-28) says whether a customer can type the code on Stripe's page ([checkout on Stripe's page](stripe-checkout.md#4-discount-codes)): `{ eligible, blockers[], active, syncedAt, error }`. `eligible` is `true` when Stripe can check every rule of the code; otherwise `blockers` names the rules that keep it to the cart: `free_delivery`, `scope`, `sale_items`, `customers`, `once_per_customer`. `active` is `true` while Stripe knows the code as it stands (a code that is switched off, not begun, over or used up is not active at Stripe). `error` is Stripe's reason when it could not be told; the next run of the job tries again. Saving a code never fails over Stripe.

`scope.kind` is `all`, `categories`, `brands` or `categories_and_brands`. `scope.categories[].name` is `null` for a category deleted since. The choices for a form: the category tree of `GET /v1/admin/categories`, and the brands of `GET /v1/admin/automatic-discounts/brands`.

`customerEligibility` is `all`, `registered` or `emails` (section 2.2), on every code, in the list and in the detail; a code made before 2026-12-24 answers `all`. `eligibleEmails` is the list of addresses of an `emails` code, lower-case, in the order they were sent, and `[]` for the other two kinds.

Orders (`GET /v1/admin/orders`, `…/{id}`) carry `discountCode` in the summary and `discount { code, type, value, amount, state }`, `items[].discountAmount`, `totals.discount`, `finalTotals.discount` in the detail.

## 7. Validation and errors

| Rule | Error |
| --- | --- |
| `code` 4–20 characters of `A–Z 0–9 -`, starting and ending with a letter or digit | `400 VALIDATION_FAILED` |
| `value` 1–1,000,000 for `percent` and `fixed` (0 is refused with `400 DISCOUNT_VALUE_INVALID`); a `percent` value at most 100; `free_delivery` is stored with 0 whatever is sent | `400 VALIDATION_FAILED` / `400 DISCOUNT_VALUE_INVALID` |
| `expiresAt` after `startsAt` | `400 DISCOUNT_SCHEDULE_INVALID` |
| `categoryIds` are ObjectIds, at most 200; `brands` texts of at most 80 characters, at most 200 | `400 VALIDATION_FAILED` |
| a category that does not exist (`details.categoryIds`), or a scope on a `free_delivery` code | `400 DISCOUNT_SCOPE_INVALID` |
| `customerEligibility` one of `all`, `registered`, `emails`; `eligibleEmails` a list of at most 500 addresses, each a valid address of at most 254 characters, none twice (capitals do not count) | `400 VALIDATION_FAILED` |
| `customerEligibility: "emails"` without an address: on create, or after a change (the list emptied, or the kind set to `emails` on a code that has none) | `400 DISCOUNT_ELIGIBILITY_INVALID` |
| a wrong or dead confirmation code of a guest, or an address no code was sent to (store) | `400 DISCOUNT_EMAIL_CODE_INVALID`; `details.messages { en, de }` |
| the code text exists | `409 DISCOUNT_CODE_TAKEN` |
| the text of a used code, or deleting a used code | `409 DISCOUNT_IN_USE` (details `usedCount`, `reservedCount`) |
| unknown id | `404 DISCOUNT_NOT_FOUND` |
| a code that cannot be applied (store) | `400 DISCOUNT_NOT_APPLICABLE` on apply, `409 DISCOUNT_NOT_APPLICABLE` at checkout; `details { code, reason, messages { en, de } }`, and for `below_minimum` also `minOrderValue` and `missingAmount` |

## 7.1 Analytics

What the codes did in a period is a section of the dashboard, not of this module: `GET /v1/admin/analytics/discounts` (permission `analytics.read`) answers the orders paid with a code, what the codes took off, the revenue of those orders, the customers and the first-time buyers, a series per day, week or month, and the same per code, each against the period before. It is counted from the paid orders, so it agrees with `usedCount` of a code for the same time. Definitions and the full answer: [dashboard](dashboard.md#get-v1adminanalyticsdiscounts). Since 2026-12-26.

## 8. Permissions

`discounts.read` to see codes and their uses, `discounts.manage` to create, change, switch and delete. Super admins have everything. Grant them to the roles that run promotions.

## 9. Guests

A visitor can order without an account ([customer accounts](customer-accounts.md)). `POST /v1/store/cart/preview` takes `discountCode` and answers the bill with `discount`, and `POST /v1/store/guest/checkout` takes `discountCode` too; the use is reserved for the guest record of the email, so "once per customer" counts per email address. Nothing else changes.

Since 2026-12-24 (section 2.2): a guest cannot use a code for `registered` customers (`sign_in_required`). For a code for some email addresses both calls take two more fields: `POST /v1/store/cart/preview` takes `email` and `discountEmailToken`, `POST /v1/store/guest/checkout` takes `discountEmailToken` (its `email` is there already). The token comes from confirming the address (section 5.1). The preview never refuses a code: its bill says `discount.applied`, or `reason` and `message`.

## 10. Admin panel and retail website

**Checkout on Stripe's page (2026-12-28, open in both frontends).** The cart takes over the code field of the checkout page, with the same calls and reasons. A code without special rules can also be typed on Stripe's page; the panel shows for each code whether that is so (`stripe`). Briefs: [admin-panel-stripe-checkout.md](../integration/prompts/admin-panel-stripe-checkout.md), [retail-website-stripe-checkout.md](../integration/prompts/retail-website-stripe-checkout.md).

**Built in both frontends (seen on 2026-12-17):** the scope in the form and the list of the panel, and the reason `no_matching_products` and `discount.scope` on the checkout page.

**Admin panel:** a "Discount codes" page under the shop's marketing or catalogue area with the list (code, kind and value, state badge, uses "12 of 100 · 1 at checkout" (`usedCount`, `maxUses`, `reservedCount`: a held use is a customer at the payment page, not a redemption, and goes away by itself), period, switch), a form (code with "Generate" button, kind, value, applies to sale items, minimum, period, limit, once per customer, note, active), and a detail with the uses table. Delete only when `usedCount + reservedCount === 0`; otherwise offer "Switch off". Add `discounts.read` / `discounts.manage` to the roles form. On the order detail show the code and the discount row.

**Retail website:** on the checkout page a "Discount code" field with Apply, calling `PUT /v1/store/checkout/discount`; on success render the bill it answers (a "Discount DIWALI10 −€1.80" row between goods and delivery; the per-line amounts are not shown, see "How a code is shown" below) and a "Remove" link calling `DELETE`; on `400` show a message by `reason`. Send `expectedTotal` from that bill. On `409 DISCOUNT_NOT_APPLICABLE` at checkout, reload the bill and tell the customer the code was removed. The cart page shows no field, but may show the applied code and the discount row since the bill carries them. Order and invoice pages show the discount row.

**Customer eligibility (2026-12-24, open in both frontends).** Section 2.2 has the rules, section 5.1 the guest's confirmation, section 6 the fields.

- **Admin panel:** the discount form gets "Customer eligibility" with three choices (All customers, Registered customers only, Specific email addresses) and, for the third, a list of email addresses to add, edit and remove; the list and the detail show who a code is for; two more error codes. Brief: [admin-panel-discount-customer-eligibility.md](../integration/prompts/admin-panel-discount-customer-eligibility.md).
- **Retail website:** four more reasons on the checkout page, the texts of `discount.message` and `details.messages`, and for a guest the confirmation of the email address (ask for the code, type it in, send `email` and `discountEmailToken` with the preview and the guest checkout). Brief: [retail-website-discount-customer-eligibility.md](../integration/prompts/retail-website-discount-customer-eligibility.md).

**How a code is shown (2026-12-30, the owner's decision; open in both frontends).** A code is named in one place: the row of the bill, with all it took off. Two rules, the same on the website, in the panel, on the invoice, the cancellation invoice and the credit note, and in the emails about an order (the PDFs and the emails are drawn by the API and follow them already: [invoices](invoices.md#2-the-pdf), [notifications](notifications.md#how-an-email-looks)):

1. **No product carries a tag of the code.** No row of a cart, of the checkout, of an order (account, guest, confirmation) or of an invoice shows the code or the share of it that fell to that row, neither beside nor under the product. What a row keeps: its unit price, the regular price crossed out beside a reduced one, the percentage of a product discount, the quantity and its amount. The API answers what it answered: `lines[].discountAmount` of a bill, `items[].discountAmount` of an order and the code of the bill or the order are still there, and the share of a row is still what a return is credited at (section 3). They are not drawn on a row.
2. **The row of the bill reads "Discount" and the code**: "Discount DWARKA5", in German "Rabatt DWARKA5", never "Discount code DWARKA5" or "Rabattcode DWARKA5". The code is the one of the bill or the order (`discount.code`), written as the API answers it; the amount is `totals.discount` with a minus sign. The row "Product discount" / "Produktrabatt" keeps its name. Every other text about discount codes stays as it is: the field in which a code is typed, its messages, the pages on which the admin manages codes.

- **Admin panel:** the bill of an order reads "Discount" and the code already, and no row of an order shows a share of the code (seen in `radhe-admin` on 2026-12-30). To do: the strip above the bill of an order that reads "Discount code" before the code reads "Discount"; a check that no other summary of amounts names the row "Discount code". Brief: [admin-panel-discount-label-and-tag.md](../integration/prompts/admin-panel-discount-label-and-tag.md).
- **Retail website:** to do: the tag of the code leaves the rows of the order page (the only place that draws it, seen in `radhe-web` on 2026-12-30), and the row of the bill reads "Discount DWARKA5" / "Rabatt DWARKA5" in the cart, at the checkout and on every order page. Brief: [retail-website-discount-label-and-tag.md](../integration/prompts/retail-website-discount-label-and-tag.md).

**The amount missing for the minimum (2026-12-29, open in the website).** Section 5 has the two fields and the texts.

- **Admin panel:** nothing to do. The minimum of a code is set as before.
- **Retail website:** the message of a code whose minimum the cart does not reach says the amount to add, follows the cart and goes away when the minimum is reached. Brief: [retail-website-discount-minimum-message.md](../integration/prompts/retail-website-discount-minimum-message.md).

## 11. Code map

<!-- docs:files src/modules/discounts -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/discounts/admin-discounts.controller.ts` | Controller | 6 routes under `/v1/admin/discounts`. |
| `src/modules/discounts/discount-code.schema.ts` | Schema | A discount code of the retail shop. |
| `src/modules/discounts/discount-email-code.schema.ts` | Schema | A code that waits to be typed in by somebody without an account, to show that an email address is theirs. |
| `src/modules/discounts/discount-email-proof.service.ts` | Service | How somebody without an account shows that an email address is theirs, for a discount code that is for some addresses only. |
| `src/modules/discounts/discount-rules.spec.ts` | Unit tests | 18 tests |
| `src/modules/discounts/discount-rules.ts` | Rules and helpers | The arithmetic and the rules of a discount code, with no database in sight. |
| `src/modules/discounts/discount-use.schema.ts` | Schema | One order made with a discount code. |
| `src/modules/discounts/discounts.module.ts` | Module | Discount codes of the retail shop. |
| `src/modules/discounts/discounts.service.ts` | Service | Discount codes of the retail shop. |
| `src/modules/discounts/store-discount-email.controller.ts` | Controller | A guest shows that an email address is theirs, for a discount code that is for some addresses only. |
| `src/modules/discounts/stripe-codes.spec.ts` | Unit tests | 5 tests |
| `src/modules/discounts/stripe-codes.ts` | Rules and helpers | Which discount codes a customer can type on Stripe's payment page, and what Stripe is told about them, with no database and no Stripe in sight. |
| `src/modules/discounts/dto/discount.dto.ts` | Requests | Everything may change; `null` removes a minimum, a date or the limit, and `null` or an empty list opens the code to every category or brand. |

<!-- docs:end -->
