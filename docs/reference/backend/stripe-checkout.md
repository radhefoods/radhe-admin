# Checkout on Stripe's page

The checkout without a checkout page of the shop: the customer goes from the cart straight to Stripe, gives name, email and addresses there (a phone number if they like), reads the notice of the legal texts above the pay button and pays, and comes back to an order confirmation. The order is made **after** the bank approved the payment, of the bill the cart showed.

| | |
| --- | --- |
| **Status** | Implemented in the API (2026-12-28). Since 2026-12-30 the same checkout also has a front on the website itself, with Stripe's payment fields inside the checkout page of the shop and the form of the shop for name and addresses: [checkout on the page of the shop](checkout-on-the-shop.md). Both work side by side, and so does the older checkout with a page of the shop that makes the order before the payment |
| **Since** | 2026-12-28 |
| **Code** | `src/modules/payments/hosted-checkout.service.ts` (the checkout), `hosted-checkout-rules.ts` (name, address, a code typed at Stripe, the sentences on the page), `hosted-checkout.controller.ts`, `stripe-code-sync.service.ts` (the discount codes at Stripe), `src/modules/discounts/stripe-codes.ts` (which codes Stripe can take), `src/modules/orders/orders.service.ts` (`priceCheckout`, `placePriced`) |
| **Collection** | `hostedCheckouts` (one per attempt; deleted 30 days after it was made) |
| **Permissions** | None for the shop routes. The admin sees the state of a code at Stripe with `discounts.read` |
| **Admin panel** | To build: the `stripe` part of a discount code ([prompt](../integration/prompts/admin-panel-stripe-checkout.md)) |
| **Retail website** | To build: the cart with its new parts, the redirect, the confirmation page; the checkout page goes ([prompt](../integration/prompts/retail-website-stripe-checkout.md)) |
| **Tests** | `test/hosted-checkout.e2e-spec.ts`, `src/modules/payments/hosted-checkout-rules.spec.ts`, `src/modules/discounts/stripe-codes.spec.ts` |

Related: [cart and checkout](cart-and-checkout.md) (the bill, the checkout with a page of the shop), [payments and refunds](payments-and-refunds.md) (settling, the webhook, the look of Stripe's page, the ways of paying), [discount codes](discount-codes.md), [rewards](rewards.md), [customer accounts](customer-accounts.md) (guest orders), [legal pages](legal-pages.md), [Stripe setup](../setup/stripe.md).

## 1. How it goes

1. **The cart.** Everything the shop decides stays in the cart: the products, the discount code of the shop, the coins, the delivery fee, the note. The cart shows the bill (`GET /v1/store/cart`, or `POST /v1/store/cart/preview` for a visitor).
2. **Start.** The website sends `POST /v1/store/checkout/sessions` (signed in) or `POST /v1/store/guest/checkout/sessions` (visitor) with the total the customer saw. The API prices the cart again, checks that it can be ordered, makes the page at Stripe and answers its address (`url`). **No order exists, and nothing is held back:** no stock, no use of a discount code, no coins.
3. **Stripe's page.** The customer gives email, name, delivery address and billing address, may give a phone number and answer the question about marketing emails, may type a discount code (when the page has the field, section 4), and pays. Above the pay button stands the notice of the legal texts; there is no box to tick (since 2026-12-29). The bank approves the amount; nothing is captured yet.
4. **The order.** Stripe tells the API (`checkout.session.completed`). The API reads what the customer gave, makes the order of the bill it kept, and settles it the way every order is settled: the stock is taken, the money captured, the invoice issued, the cart emptied, the code used, the coins spent, the confirmation sent ([payments and refunds](payments-and-refunds.md)).
5. **Back in the shop.** Stripe sends the customer to `<shop>/<language>/checkout/complete?checkout=<id>&token=<token>`. That page asks `GET /v1/store/checkout/sessions/{id}?token=…` and shows the order. Turning back on Stripe's page leads to `<shop>/<language>/cart?checkout=cancelled`.

The order is made by whoever comes first: Stripe's webhook, the customer's return (the status route asks Stripe), or the checkout job. One worker makes it (the record is claimed with a lease of five minutes), and the order carries the key `stripe:<checkoutId>`, so it is never made twice.

## 2. Starting a checkout

| Field | Customer | Visitor | What it is |
| --- | --- | --- | --- |
| `Idempotency-Key` header | required | required | One attempt to order. The same key answers the same page while it is open (`200`, `created: false`) |
| `expectedTotal` | required | required | The total the cart showed, in cents |
| `items[]` | – | required | `variantId` and `quantity`, as the browser keeps them. The cart of a customer is the one on the server |
| `cartKey` | – | optional | The key of `POST /v1/store/cart/track`: the record of the cart follows it ([shopping carts](shopping-carts.md)) |
| `discountCode` | – | optional | The code of the cart. A customer's code is on their cart (`PUT /v1/store/checkout/discount`) |
| `email`, `discountEmailToken` | – | optional | Only for a code that is for some email addresses: the address and its proof. Stripe's page then starts with the address and does not let it be changed |
| `note` | optional | optional | A note for Radhe Foods, typed in the cart |
| `marketingOptIn` | optional | optional | `true`: the customer ticked a box of the shop for marketing emails before leaving for Stripe, and Stripe's page does not ask again. Left out or `false`: Stripe's page asks (section 3) |
| `language` | optional | optional | `en` or `de`: the language of Stripe's page, of the order and of its emails. Default: the language of the account, or the `Accept-Language` header |

The answer is `{ created, checkout }`:

| Field | Content |
| --- | --- |
| `checkoutId`, `token` | What the website asks about the checkout with. The token is a signature of the id; it is also in the address Stripe sends the customer back to |
| `status` | `open` |
| `url` | The page at Stripe: send the customer there. `null` once the checkout was paid |
| `expiresAt` | When the page closes (the setting `payments.checkoutMinutes`) |
| `codeField` | Whether Stripe's page has a field for a discount code (section 4) |
| `order`, `failure` | `null` at this point |

What is checked, in this order: online payment is set up and the company's details are complete; the account may order; the code and the coins of the cart still apply; every line can be ordered; the total is the one the customer saw; the terms and the privacy policy are published. The refusals are those of the cart: `409 CART_EMPTY`, `409 ORDER_ITEMS_NOT_ORDERABLE`, `409 ORDER_TOTAL_CHANGED`, `409 ORDER_TOTAL_TOO_LOW`, `409 DISCOUNT_NOT_APPLICABLE`, `409 REWARDS_NOT_APPLICABLE`, `409 LEGAL_DOCUMENTS_MISSING`, `403 CUSTOMER_BLOCKED`, `409 COMPANY_DETAILS_MISSING`, `503 PAYMENTS_NOT_CONFIGURED`, `502 PAYMENT_PROVIDER_ERROR`.

**One page per cart.** A new checkout of the same customer, or of the same `cartKey`, closes the page of the earlier one at Stripe (`replaced`), so nobody pays for the same cart twice. A page that was paid in that moment is not closed: its order is made.

**The step of the funnel.** Starting a checkout counts as "checkout viewed" in the [shopping carts](shopping-carts.md) analysis; the order links the record of the cart, and the payment converts it, as before.

## 3. What Stripe's page asks for

| On the page | How | Note |
| --- | --- | --- |
| Email | Typed by a visitor. Fixed for a customer (the email of the account) and for a visitor who proved an address for a code | Stripe does not let a fixed address be changed |
| Name | One field | Divided into first and last name: the last word is the last name |
| Phone number | **Optional** (since 2026-12-29): a text field of the shop's, "Phone number" / "Telefonnummer", up to 30 characters. It starts with the number of the account's default address, else of the account | Stripe's own phone field cannot be left empty, so it is not used. The field takes any text: a number in international format is kept; one typed the German way ("0151 …", "0049 151 …", "+49 (0) 151 …") is put into that format when the delivery address is in Germany; anything else is left out, and the order is made without a number |
| Delivery address | Required; only the countries of `shippingRules.countries` (Germany) | Stripe has one line for street and house number; section 5 says how it is divided |
| Billing address | Required | Any country. Kept on the order only when it differs from the delivery address, as before ([billing address](billing-address.md)) |
| Discount code | A field, when the cart has no code and no coins | Section 4 |
| Marketing emails | **Optional**, a list to choose from, with no answer chosen: "Marketing emails" / "Marketing-E-Mails" with the two entries below. Not on the page when the cart sent `marketingOptIn: true` or the account gets marketing emails already. **Since 2027-01-02 not on the page at all**: the consent sentence is longer than an entry of the list may be | "The question about marketing emails" below |
| Above the pay button | The notice of the legal texts, then a sentence | "By placing your order, you agree to our Terms and Conditions and acknowledge our Privacy Policy and Right of Withdrawal." (until 2026-12-31: "… and Cancellation Policy.") with each text a link to `<shop>/<language>/legal/terms`, `/privacy`, `/withdrawal`; then, unchanged: "By clicking the button you place a binding order with an obligation to pay. All prices include VAT. Your invoice comes by email." |
| Products, discount, delivery | As on every payment page | [What the payment page shows](payments-and-refunds.md#what-the-payment-page-shows) |
| Ways of paying, look | As on every payment page | [Payments and refunds](payments-and-refunds.md) |

- **Language.** The page is asked for in the language of the request (`locale`); the sentences of the shop, the labels of its two fields and the links are in that language. They are fixed in `hosted-checkout-rules.ts` (`legalNotice`, `checkoutTexts`, `checkoutFields`).
- **The notice of the legal texts** is the owner's wording of 2026-12-29, word for word. German: "Mit Ihrer Bestellung stimmen Sie unseren Allgemeinen Geschäftsbedingungen zu und nehmen unsere Datenschutzerklärung sowie unsere Widerrufsbelehrung zur Kenntnis." It took the place of the box the customer had to tick from 2026-12-28 to 2026-12-29. The versions of the legal texts are recorded as before (section 5).
- **The question about marketing emails.** Stripe's page has no tick box with the shop's words: its consent box for promotional emails is for businesses and customers in the US only, and the fields a shop can add are a text field, a number field and a list to choose from. So the question is a list with two entries: the consent sentence of the shop, word for word (`marketingConsent.text`), and "No, thank you" / "Nein, danke", so that a yes can be taken back before paying. Nothing is chosen for the customer, and the page can be paid without an answer. Only the first entry subscribes: once the order is paid, the address of the order (a visitor) or the account (a signed-in customer) is subscribed at once and gets the notice of its subscription, with the proof of the words agreed to and the place `checkout` ([newsletter](newsletter.md)). No answer and the no change nothing.
- **Since 2027-01-02 Stripe's page has no such question.** An entry of Stripe's list takes 100 characters. The sentence of version 3 fitted (89 and 99 characters: "I agree to receive exclusive deals and special promotions. I can unsubscribe at any time." / "Ich stimme zu, exklusive Angebote und Sonderaktionen zu erhalten. Ich kann mich jederzeit abmelden."); the one of version 4 does not (108 and 127: [newsletter](newsletter.md), section 2). The page never asks with other words than the ones the proof of a yes records, and Stripe would refuse a page with a longer entry, so the list is left out (`checkoutFields` in `hosted-checkout-rules.ts`) and the page is the usual one otherwise, with the phone number. It comes back by itself with a sentence of at most 100 characters in the language of the page. Nothing changes for the checkout page of the shop ([checkout on the page of the shop](checkout-on-the-shop.md)), which shows a box of its own with the words of the API, nor for a cart that sends `marketingOptIn: true`.
- **Starting with what the account has.** For a signed-in customer the API keeps a customer at Stripe (`stripeCustomerId` on the customer record): email, name, phone number and the default address of the account, written again at every start. Stripe fills the page in from it and saves what the customer changes there. When Stripe cannot be told (a key without the right, section 9), the page starts with the email alone; a checkout never fails over it. The customer at Stripe is deleted when the account is closed.
- **A real tick box is possible in the cart only.** A website that wants the tick box itself shows it in the cart, with the heading and the words of `marketingConsent`, optional and never ticked for the customer, and sends `marketingOptIn: true` when it is ticked; Stripe's page then does not ask again. The box of a signed-in customer counts from the start call; a visitor's address is known only after the payment. A website without such a box sends nothing, and Stripe's page asks (while the sentence fits an entry of its list, see above).
- **The note is not on Stripe's page.** It stays in the cart and travels with the start call.
- **When Stripe refuses a page**, simpler ones are tried, as for every payment page ([payments and refunds](payments-and-refunds.md#what-the-payment-page-shows)). The last of them, the bare page, has the notice of the legal texts and the addresses, and leaves out the two optional fields: such an order has the phone number Stripe knows of the customer, if any, and nobody is asked about marketing emails.
- **What cannot be arranged on Stripe's page** (Stripe's documentation, read on 2026-12-29): the address form is Stripe's own. The name is one field (two fields, first and last name, do not exist), street and house number are one line, then postal code and city, and the country; the rows and their order cannot be changed, and "Billing address is the same as shipping address" is Stripe's own box, which stays. Which ways of paying stand as buttons at the top and in which order the others are listed is Stripe's decision too ([payments and refunds](payments-and-refunds.md#the-ways-of-paying)). Section 5 says how the one name and the one street line become the fields of an order.
- **The notice of account creation is not on Stripe's page, because no account is made there.** A visitor who pays on Stripe's page places a guest order; a signed-in customer has the account already. The notice "By creating an account, you agree to our Terms of Service and acknowledge our Privacy Policy." belongs to the sign-up page of the website. What stands above the pay button of Stripe's page is the notice about the order (above), not this one.

## 4. Discount codes

Codes are managed in the admin panel and nowhere else. A customer can use one in two places:

| Where | Which codes | Who checks |
| --- | --- | --- |
| **In the cart** | Every code, with every rule | The shop, as before. The page at Stripe then shows the code as its discount and has no code field |
| **On Stripe's page** | Only codes whose every rule Stripe can check | Stripe, by itself, while the customer is on its page. The field is there when the cart has no code and no coins |

**Why not both at once:** Stripe takes one discount per page. The code or the coins of the cart are that discount.

**Which codes Stripe can check** (`stripe-codes.ts`): a percentage or an amount off the goods, for all products, for every customer, with any of: an end date, a number of uses, a minimum value of the goods. A code is kept to the cart by any of these rules, which the admin answer names as `stripe.blockers`:

| Blocker | The rule Stripe cannot check |
| --- | --- |
| `free_delivery` | The code makes the delivery free; Stripe takes nothing off a delivery |
| `scope` | The code is for some categories or brands |
| `sale_items` | The code leaves out products on sale |
| `customers` | The code is for customers with an account, or for some email addresses |
| `once_per_customer` | The code is for one order per customer |

**Synchronization** (`StripeCodeSyncService`). Stripe keeps a code as a coupon with a promotion code. The API tells Stripe about every code Stripe can take while it can be used (switched on, begun, not over, uses left), and switches it off there otherwise. A promotion code cannot be changed in what matters, so a code that changed gets a new one and the old one is switched off. It runs when the admin saves or deletes a code, with the checkout job, and before a page with the code field is made. Stripe not answering never fails a save: the reason is kept (`stripe.error`), and a later run tries again: saving the code tries at once, a run over all codes leaves a refused code alone for 30 minutes, so that a key without the right is not asked for every code with every checkout.

- The uses left are told as `maxUses − usedCount`. Uses that orders hold while they wait for their payment are not taken off. A use made through the cart lowers what is left, so a code with a limit is replaced at Stripe with the next run after such an order; a use made in between is honoured.
- **Test and live are two accounts at Stripe.** What Stripe was told is remembered with the mode of the key, so every code told to the test account is told again, by the next run, once the live key is in place. Nothing has to be done by hand.
- The start date is not known to Stripe: a code is told to Stripe once it has begun (the job does it, so up to one interval late).
- The admin answer of a code has `stripe`: `eligible`, `blockers[]`, `active` (Stripe knows the code as it stands), `syncedAt`, `error`.

**A code typed on Stripe's page** becomes the discount of the order:

- The amount is the one Stripe took off (`total_details.amount_discount`). It is spread over the lines in proportion to their value, as a code of the cart is, and the VAT is computed on what is really paid. Stripe rounds a percentage per line, so the amount can differ by a cent from the shop's own arithmetic; the order records what the customer paid.
- **The delivery fee stays what the page showed.** Stripe cannot change it once the page is open. A code that brings the goods under the threshold of free delivery leaves the delivery free for that order.
- The use is counted on the code of the shop, also when the last use went to another order a moment before: Stripe took the code and the customer paid the reduced amount.
- A code whose minimum the goods do not reach is refused by Stripe with Stripe's own sentence, which the shop cannot change. The amount that is missing is said where the shop checks the code: in the cart ([discount codes](discount-codes.md), section 5).
- A promotion code that was made by hand in the Stripe Dashboard is not a code of the shop. The order is accepted with the discount under the text of the code; no use is counted, and the log says so. Do not make codes in the Dashboard.

## 5. The order

What the order is made of:

| Part of the order | From |
| --- | --- |
| Lines, prices, VAT, delivery fee, costs, boxes | The bill kept when the checkout started: the prices the page showed |
| Discount code of the cart, coins | The bill kept at the start; the use and the coins are taken now, when the order is written |
| Discount code typed at Stripe | Stripe (section 4) |
| Email | The account of a signed-in customer; else what Stripe has |
| Delivery address | Stripe's shipping details |
| Phone number | The field of the shop on the page, when it holds a number (section 3); else none |
| Billing address | Stripe's billing details, when they differ from the delivery address |
| Note, language | The start call |
| Consent | The versions of the terms and the privacy policy in force when the page was made, and of the other legal pages (`applicable`); `acceptedAt` is the moment the payment was approved; IP address and browser are those of the start call. Unchanged by the notice that took the place of the box on 2026-12-29: the notice names the texts, and the order records which versions they were |

**Name and street.** Stripe asks for a name in one field and for street and house number in one line. The last word of the name is the last name. Of the street line, a number at the end is the house number (`Hauptstraße 12a`), else a number at the start (`12 Main Street`), else the last word; a line of one word gets `-`. Every document of the shop prints street and house number side by side, so the line reads as the customer wrote it, or in the German order.

**Whose order it is.**

- Signed in: the account. An ordinary order.
- A visitor: the guest record of the email given at Stripe (made when there is none), a guest order opened with its token.
- **A visitor whose email is the one of an account: the order is kept under that account** (the owner's decision of 2026-12-28) and is found in the account's order list. It stays a guest order: opened with its token, it earns no coins, nothing of the account (name, phone number) is copied onto it, and the cart of the account is not emptied, because nobody has shown that the address is theirs.

**After the order is written** the payment at Stripe gets the order number (description "Radhe – order RF-…", metadata `orderId`, `orderNumber`), so it is found in the Dashboard and Stripe's later news about the payment is about the order.

## 6. A payment the shop cannot accept

The order is checked when it is made, after the bank approved. When it cannot be accepted, the approval is let go of (**nothing is charged**), the checkout is `failed`, and the customer gets the email `checkout_not_accepted` with the reason.

| `failure.reason` | When |
| --- | --- |
| `discount_unavailable` | The code of the cart was used up, switched off or deleted while the customer was at Stripe; or the customer used a code for one order per customer before |
| `rewards_unavailable` | The coins of the cart were spent elsewhere meanwhile |
| `sold_out` | A product sold out before the payment was completed. The order exists as cancelled, and its own email tells the customer |
| `customer_blocked` | The account or the guest record of the email cannot place orders |
| `address_unusable` | Stripe gave no complete delivery address, or one in a country the shop does not deliver to |
| `email_mismatch` | The email on the page is not the one a code was proven for (cannot happen while Stripe keeps the address fixed) |
| `terms_not_accepted` | Only on records of 2026-12-28 and 2026-12-29, when the page had a box of the terms. Not given any more |
| `amount_mismatch` | Stripe's page came to another amount than the bill |
| `no_payment` | Nothing was left to pay after a code typed at Stripe, or no payment came with the page |
| `payment_failed` | The payment did not go through after the approval; the order waits and can be paid from its page |

An error that is not a decision (the database or Stripe did not answer) changes nothing: Stripe sends its news again, and the job tries too.

## 7. Asking how a checkout stands

`GET /v1/store/checkout/sessions/{checkoutId}?token=…`, with or without a session. When the news of the payment has not arrived yet, Stripe is asked, so the answer is right the moment the customer comes back.

| `status` | Meaning | What the website shows |
| --- | --- | --- |
| `open` | Not paid; `url` is the page | The cart, or a link back to the page |
| `processing` | Paid; the order is being made | "One moment"; ask again |
| `completed` | `order` has `orderNumber`, `isGuest`, `token` (guest orders), `url` | The confirmation |
| `failed` | `failure.reason`; nothing was charged | The reason, and the way back to the cart |
| `expired`, `replaced` | The page closed unpaid | The cart |

`404 CHECKOUT_NOT_FOUND` for an unknown checkout or a wrong token.

## 8. What the job does

With every run of the checkout job (`POST /v1/jobs/run`, also by the API itself; [deployment](../architecture/deployment.md)): the discount codes are brought in line with Stripe; pages past their time are asked about (paid: the order is made; else they are closed, `expired`); orders that were left half made are finished. Records are deleted 30 days after they were made (a TTL index).

## 9. What Stripe cannot do, and what follows

| Limit of Stripe's page | What the shop does |
| --- | --- |
| It checks a code by itself and knows only percentage, amount, end, uses and minimum | Other codes work in the cart only (section 4) |
| One discount per page | The code field is there only without a code and coins in the cart |
| The delivery fee cannot change once the page is open | A code typed at Stripe leaves the fee as shown |
| A consent box for promotional emails is for the US only, and the page has no tick box with the shop's own words (its own fields: text, number, list; three at most) | The question is a list to choose from, optional and with no answer chosen; a real tick box is possible in the cart (section 3) |
| The phone field of Stripe cannot be left empty | The phone number is a text field of the shop's, optional (section 3) |
| The address form cannot be rearranged: one field for the name, one line for street and house number | Section 5 divides them. Two fields for the name, or a row "street, house number", need a checkout form of the shop's own: since 2026-12-30 that is the [checkout on the page of the shop](checkout-on-the-shop.md), which the owner asked for |
| The order of the ways of paying and the buttons at the top are Stripe's | The shop names its ways in the owner's order; all of them are switched on in the Dashboard ([payments and refunds](payments-and-refunds.md#the-ways-of-paying)) |
| No account is made on Stripe's page | The notice of account creation is shown where an account is made: on the sign-up page of the website |
| A required box of the terms moves Apple Pay and Google Pay from the express row into the list of the ways of paying, and needs the address of the terms in the Stripe Dashboard | The page has no such box since 2026-12-29: a notice above the pay button names the legal texts. The wallets can stand as buttons at the top again, and the Dashboard needs no address of the terms |
| Stripe records no IP address | The IP address of the start call is kept |
| The label of the pay button is Stripe's | A sentence next to it says that the click orders with an obligation to pay (section 10) |
| The email of a visitor is known only after the payment | The order is made after the payment; a blocked address is refused then, and nothing is charged |
| No order exists before the payment | There is no order number on the page, no order that waits, and no "pay again" for an abandoned checkout: the customer starts again from the cart |
| The page is filled in from a customer at Stripe only | The API keeps one per account; the key needs the right to write customers |

## 10. Legal points

- **The button (§ 312j BGB).** German law asks that the button that places the order says so in words like "zahlungspflichtig bestellen". Stripe does not let the label of its button be changed. The API puts the sentence "Mit Klick auf den Button geben Sie eine zahlungspflichtige Bestellung ab." next to it. **Whether that is enough is for the legal adviser to confirm before the website switches** (the owner's decision of 2026-12-28); until then the checkout with a page of the shop stays in use.
- **The terms.** Since 2026-12-29 a notice above the pay button names the terms, the privacy policy and the withdrawal instruction, each as a link, in the owner's words; no box is ticked (the owner's decision of 2026-12-29, which replaced the required box of 2026-12-28, on the condition that it stays legally compliant). The order keeps the versions in force when the page was made. A notice with links before the order is placed is the usual way of making terms part of a contract, and the privacy policy and the withdrawal instruction are information that needs no consent; **the legal adviser who looks at the button should confirm the notice with it.**
- **Marketing emails.** The yes is optional, never chosen for the customer, in the owner's words, and separate from the order: the page can be paid without it. It is given by choosing an entry of a list, not by ticking a box, because Stripe's page has no box for it. Whether the adviser prefers the tick box in the cart is a question to ask with the two above.
- **The withdrawal link** leads to `<shop>/<language>/legal/withdrawal`. The page must exist on the website in both languages.
- **The summary before the order** (products, prices, delivery, total) is Stripe's page itself.

## 11. Setup

Two things in the Stripe Dashboard and the key, described in [Stripe setup](../setup/stripe.md#12-the-checkout-on-stripes-page): the rights of the restricted key (customers, coupons and promotion codes: write), and nothing new for the webhook (the same events). The address of the terms of service in the public details is no longer needed (since 2026-12-29, the page has no box of the terms). Then `npm run db:indexes` for the indexes of `hostedCheckouts`.

## 12. API

<!-- docs:routes /v1/store/checkout/sessions /v1/store/guest/checkout/sessions !/v1/store/checkout/sessions/:checkoutId/form -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/store/checkout/sessions` | Customer | Start the checkout of the cart: the address of Stripe's page, or what the checkout page of the shop shows Stripe's payment fields with |
| POST | `/v1/store/guest/checkout/sessions` | Public | Start the checkout without an account: the address of Stripe's page, or what the checkout page of the shop shows Stripe's payment fields with |
| GET | `/v1/store/checkout/sessions/{checkoutId}` | Public | How a checkout stands, for the page the customer comes back to |

<!-- docs:end -->

The two start routes take `ui: "elements"` since 2026-12-30, and the form route belongs to that front: [checkout on the page of the shop](checkout-on-the-shop.md). Without `ui` they answer Stripe's page, as before; the answer has three fields more (`ui: "hosted"`, `clientSecret: null`, `publishableKey: null`).

The routes of the older checkout with a page of the shop (`POST /v1/store/checkout`, `POST /v1/store/guest/checkout`) are in [cart and checkout](cart-and-checkout.md) and [customer accounts](customer-accounts.md). They are unchanged.

## 13. The record

`hostedCheckouts`: the customer (signed in) or nothing, `ownerKey`, the `Idempotency-Key`, the `cartKey` and the proven email of a visitor, language, note, the marketing box, IP address and browser of the start call, the bill (`priced`), the code of the cart, whether the page has the code field, the legal versions, the page at Stripe (`sessionId`, `url`, `expiresAt`), `status`, the lease, the payment, the order that came of it, the failure, `purgeAt`. No name and no address: those go from Stripe onto the order. (A checkout on the page of the shop keeps the form of that page while it is open: [its record](checkout-on-the-shop.md#13-the-record).)

## 14. What is not there

- Pay later for an abandoned checkout, and an order that waits for a payment made on Stripe's page.
- A code field on Stripe's page beside a code or coins of the cart.
- Codes with rules Stripe cannot check, on Stripe's page.
- A delivery fee that follows a code typed at Stripe.
- Stripe Tax: the VAT is the shop's own arithmetic, as before; the prices on the page include it.
