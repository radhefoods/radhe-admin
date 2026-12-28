# Payments and refunds

How an order is paid, and how money goes back. The customer pays on Stripe's page; the bank approves the amount; the API takes the stock and only then captures the money. Nothing is reserved before, and nothing is charged for an order that sold out meanwhile.

| | |
| --- | --- |
| **Status** | Implemented |
| **Since** | 2026-10-16 (pay at checkout); the real Stripe fee on the order since 2026-11-11; the products on the payment page since 2026-11-25; the ways of paying read from Stripe and the look of the page since 2026-12-25 |
| **Code** | `src/modules/payments` |
| **Collections** | `orders.payment` (the payment of an order), `refunds`, `paymentEvents` (Stripe events already handled) |
| **Permissions** | `payments.read`, `payments.manage` |
| **Admin panel** | Built; the box of the ways of paying (section 5) in progress ([prompt](../integration/README.md)) |
| **Retail website** | Built; the logos and texts of the ways of paying (section 6) in progress ([prompt](../integration/README.md)) |
| **Tests** | `test/payments.e2e-spec.ts`, `test/checkout-page.e2e-spec.ts`, `src/modules/payments/checkout-page.spec.ts`, `src/modules/payments/stripe-live.gateway.spec.ts`, `src/modules/payments/payment-methods.spec.ts`; Stripe is replaced by `test/fake-stripe.ts` |

Setting Stripe up (keys, webhook, the ten events, going live) is in [setup/stripe.md](../setup/stripe.md). The checkout that creates the order is in [cart and checkout](cart-and-checkout.md).

## 1. The way of a payment

Since 2026-12-28 there is a second way into the same payment: the [checkout on Stripe's page](stripe-checkout.md), where the customer gives name and addresses at Stripe and the order is written only after the bank's approval. From "settle" on, both go the way drawn here.

```
POST /v1/store/checkout ──► order: pending_payment / pending ──► Stripe payment page (approval only)
                                                                        │ customer pays
                              webhook checkout.session.completed  ◄─────┤
                              or the customer comes back to the shop ◄──┘
                                              │
                                              ▼  settle (one worker only)
                              claim the order: paymentStatus = authorized
                                              │
                          take the stock ─────┼──── a product sold out ──► let the approval go, order cancelled (sold_out), nothing charged
                                              ▼
                              capture the money at Stripe
                                              ▼  one transaction
                              order confirmed / paid · invoice issued · cart emptied · code and coins "used"
                                              ▼
                              confirmation email with the invoice
```

| `paymentStatus` | Means |
| --- | --- |
| `pending` | The customer has not paid yet |
| `authorized` | The bank approved the amount; the stock is being taken and the money captured. Lasts a moment |
| `paid` | Captured |
| `failed` | The last attempt did not go through, or the page expired. The customer can pay again |
| `refunded` | Everything that was paid went back |

Rules:

- **The payment page** is a Stripe Checkout Session with manual capture, for the total of the order, in the language of the order, showing the products of the order ([below](#what-the-payment-page-shows)). It stays open for `payments.checkoutMinutes` (60 by default, 30 to 1440; [settings](settings.md)). It offers the ways of paying of the shop that are switched on in the Stripe account: cards, Apple Pay, Google Pay, PayPal and Klarna ([below](#the-ways-of-paying)). No way of paying is asked for by name any more, so one that is not switched on at Stripe is simply not offered, and the page is created all the same.
- **A page that is still open is handed out again.** "Pay now" (`POST /v1/store/orders/{orderNumber}/pay`) answers the open page, or a new one when it expires within five minutes. The order stays payable for 72 hours after the checkout (`pendingUntil`), however many pages expired.
- **Settling is safe to repeat.** The webhook and the customer's return can arrive together: one worker claims the order, the other is told it is being settled. A settlement that was begun and not finished (a crash) is taken over after five minutes.
- **Approved twice** (on an older page): the second approval is let go of. **Approved for another amount** than the order: let go of, the payment marked failed.
- **Cancelled while paying:** the approval is let go of; nothing is taken.
- **The amount paid is what Stripe reports as received**, kept as `payment.paidAmount`, with the payment type, the charge and the receipt link.
- **The fee Stripe took** is kept as `payment.feeAmount` when Stripe reports it with the capture; a job asks for it later when it was not known yet (for 14 days). Until then the [profit of an order](order-profit.md) shows the estimate of the settings.

### What the payment page shows

Stripe's page shows the order as it was placed: every product with its picture, name, pack size, brand, price and quantity, then the discount, the delivery and the total. It is built from the stored order (`src/modules/payments/checkout-page.ts`): nothing a browser sent is used, and nothing is calculated anew.

| On the page | From the order | Sent to Stripe as |
| --- | --- | --- |
| A line per product | `items[]`: the name in the language of the order with the pack size ("Banno Basmati Rice (1 kg)"), under it the brand and the article number ("Banno · Art. RF-00041"), the small picture of the pack size, `unitPrice`, `quantity` | `line_items[]` with `price_data { currency, unit_amount, product_data { name, description, images } }` and `quantity` |
| The discount | `totals.discount + totals.rewards`: what the code and the coins took off, as one amount named after them ("SAVE10", "250 coins", "SAVE10 + 250 coins") | A coupon made for this page alone (`amount_off`, usable once, until an hour after the page closes), named in `discounts`. Stripe takes one discount per page |
| The delivery | `totals.deliveryFee` and the delivery time of the settings (`delivery.estimate`): "Standard · 2 to 4 working days", or "Free · 2 to 4 working days" at 0, with the number of boxes under [box-based shipping](shipping/README.md) ("Standard · 2 to 4 working days (2 boxes)"). Stripe prints this name under its own word "Shipping" and needs one, so it says what the word above it does not (since 2026-12-26; "Delivery" before). Without a delivery time in the settings: "Delivery", "Free delivery" | `shipping_options[]` with `shipping_rate_data` of a fixed amount |
| VAT | Nothing of the order: the sentence names no rate and no amount (since 2026-12-26) | A sentence next to the pay button (`custom_text.submit.message`): "All prices include VAT. Your invoice comes by email." / "Alle Preise enthalten die Mehrwertsteuer. Sie erhalten Ihre Rechnung per E-Mail." |

- **The page comes to the total of the order to the cent, or it is not used.** Three checks stand behind that. No page is built unless `Σ unit_amount × quantity − discount + delivery = payment.amount`. After Stripe made the page, its `amount_total` is compared with the order, and a page that came to another sum is closed at once. And the settlement refuses an approval for another amount than the order, as before.
- **Worked examples**, confirmed by `test/checkout-page.e2e-spec.ts`: 1 × 3.61 € + 1 × 6.57 € = 10.18 €, delivery 6.99 €, total 17.17 € (`amount_total` 1717). With a code of 10 %: 2 × 3.61 € + 6.57 € + 2.99 € = 16.78 €, discount "SAVE10" 1.68 €, delivery 6.99 €, total 22.09 €. The lines keep their prices; the discount is one row.
- **A page can never stop a payment.** An order is shown in the best way Stripe accepts:

| Way | Shows | Used |
| --- | --- | --- |
| `itemised` | The table above | First |
| `plain` | A line per product at what is paid for it after the code and the coins ("2 × Banno Basmati Rice (1 kg)", with "incl. €0.72 discount" under it), and the delivery as a line of its own. Lines only: no coupon, no shipping option. A line that costs nothing is left out | When Stripe refused the itemised page (a restricted key that may not create coupons, for example) or added it up to another sum |
| One line | "Radhe Foods – order RF-1001" for the total, as before 2026-11-25 | When Stripe refused the plain page too, or the stored order does not add up to its total |
| One line, bare | The same line, asked for with nothing else: no look of the shop, no way of paying left out, no word about Link. Stripe makes the page from the settings of the account alone | When Stripe refused the one-line page as well. An error in the log: `Stripe refused the payment page with the shop's look and ways of paying` |

  Only a refusal leads to the next way: Stripe answered and said no to the request as it was sent (`details.refused: true`). When Stripe does not answer, is busy (429) or does not know the key (401), nothing else is tried and the checkout answers `502 PAYMENT_PROVIDER_ERROR` as before. Each fallback is a line in the log (`Stripe refused the itemised payment page`).
- **Stripe adds no tax.** No tax rates are sent and Stripe Tax is not used: the prices include VAT, the invoice states it, and Stripe's own rounding per line could differ from the invoice by a cent. The page names the amounts of the order.
- **Pictures** are sent only as public HTTPS addresses (`MEDIA_PUBLIC_BASE_URL`). A line without one is shown without a picture.
- **Large orders.** Stripe takes 100 lines (`MAX_CHECKOUT_LINES`). Beyond that the last lines become one, "41 more products", for their sum.
- **The brand** of a line is kept with the order (`items[].brand`) since 2026-11-25; the lines of older orders show the article number alone.
- **Unchanged:** manual capture, `client_reference_id` and the metadata (`orderId`, `orderNumber`), the addresses the customer returns to, the expiry, one idempotency key per attempt, the webhook, the settlement, refunds. A payment made on a page with product lines carries "Radhe Foods – order RF-…" as its description at Stripe.
- **Logo and colours** of the page are sent with it ([below](#the-look-of-the-payment-page)).

### The ways of paying

The shop has six ways of paying. They are kept in one list, `SHOP_PAYMENT_METHODS` in `src/modules/payments/payment-methods.ts`, in the order the shop shows them; everything that names a way of paying reads it from there.

| `id` | Name (en / de) | `kind` | Notes |
| --- | --- | --- | --- |
| `card` | Credit or debit card / Kredit- oder Debitkarte | `card` | `brands`: `visa`, `mastercard`, `amex`, the card networks whose marks the shop shows |
| `apple_pay` | Apple Pay | `wallet` | A card kept in Apple Wallet. Stripe offers it with cards, to a customer whose device and browser have it |
| `klarna` | Klarna | `redirect` | The customer confirms at Klarna, which decides what it offers to whom |
| `google_pay` | Google Pay | `wallet` | A card kept in Google Wallet. As Apple Pay |
| `paypal` | PayPal | `redirect` | The customer confirms at PayPal |
| `link` | Link | `wallet` | Stripe's own wallet: card and address saved with Stripe, confirmed with a code. Since 2026-12-26 |

- **Which of them are offered is decided at Stripe, in one place.** A payment page is asked for without a list of ways of paying (Stripe calls this dynamic payment methods): Stripe offers the ways that are switched on in the payment method settings of the account (**Settings** > **Payments** > **Payment methods**, the default configuration) and that fit the order: EUR, manual capture, the country of the customer, the limits of the provider. The test account and the live account have settings of their own, so a way of paying is tried in the test account before it is switched on in the live one ([setup/stripe.md](../setup/stripe.md#the-ways-of-paying)).
- **The shop names the same ways, and no other.** `GET /v1/store/payment-methods` answers the ways of the list above that Stripe reports as offered (`available` in the default payment method configuration: switched on, and the account allowed to take it). The website takes every logo and every sentence about ways of paying from this answer. Stripe is asked at most every five minutes (`FRESH_MS` in `payment-methods.service.ts`) and the answer may be kept by a browser for five more: a change in the Stripe Dashboard shows in the shop within about ten minutes, without a release.
- **A wallet needs cards.** Apple Pay and Google Pay are named only while cards are on.
- **Nothing else is offered.** A way of paying that is on at Stripe and not in the list (Amazon Pay, Revolut Pay, ...) is left out of every page by name (`excluded_payment_method_types`) and is not named by the shop. **Link** is in the list since 2026-12-26: the API no longer hides it (`wallet_options.link` is not sent), so it shows on the page, and the shop names it, when it is switched on at Stripe.
- **What Stripe decides, and the API cannot:** the order of the ways of paying in the list of the page, which of them stand as buttons at its top (the "express" row: Stripe puts the wallets and redirects there that the device and the customer can use, PayPal among them), the heading "Pay Radhe Foods · …" with the amount (its words follow the name of the page, it cannot be removed), and the word "each" under a line with more than one pack. The owner's wish of 2026-12-26 (express: Apple Pay, Klarna, Link; list: Card, Apple Pay, Klarna, Google Pay, PayPal) is met where the API has a say: the shop names the ways in that order, and Link is no longer held back.
- **While Stripe cannot be asked** (no keys; a restricted key without the right to read payment method configurations; Stripe did not answer yet since the API started), the shop names cards and PayPal, what it offered before 2026-12-25 (`FALLBACK_PAYMENT_METHODS`), and no way of paying is left out of a page. The log warns once, and Stripe is asked again every minute. Once Stripe has answered, a missing answer changes nothing: what Stripe said last holds. `GET /v1/admin/payment-methods` says which of the two it is (`source`).
- **What an order was paid with** is kept on it: `payment.paymentType` as Stripe names it (`card`, `paypal`, `klarna`), and `payment.wallet` (`apple_pay`, `google_pay`, `link`) when a card payment came from a wallet. The confirmation email names it ("by Apple Pay", "per Klarna"). No other email names a way of paying: a failed payment can be tried again "with another payment method", a refund goes back "to the payment method you paid with".
- **Settling does not depend on the way of paying.** All of them take an approval that is captured afterwards, report through the same events, and are refunded through Stripe in the same way. Stripe states for PayPal and for Klarna that a payment can be refunded for 180 days.
- **What the API cannot arrange** ([Stripe's documentation](https://docs.stripe.com/payments/payment-methods/dynamic-payment-methods), read on 2026-12-25): the order of the ways of paying on the page, and which of them stand as buttons at the top. Stripe orders them by itself, by what it expects the customer to use, and shows Apple Pay or Google Pay as a button at the top when the device has one. A hosted payment page takes no order from the API. Apple Pay, Google Pay and Link cannot be left out by name either; Link has the switch above, the two wallets are switched in the Dashboard only.
- **Klarna in the words of the shop.** The shop names Klarna as a way of paying and shows its mark. It does not advertise paying later or in instalments in words of its own: Stripe's rules for Klarna ask for Klarna's own approved wording for that, and since 2026-11-20 for the disclosures of the EU consumer credit rules ([Comply with Klarna rules](https://docs.stripe.com/payments/klarna/compliance)).

### The look of the payment page

Every page carries the look of the shop (`checkoutBranding` in `src/modules/payments/checkout-branding.ts`), so the test account and the live account show the same without anything being set by hand:

| On the page | Value | Sent to Stripe as |
| --- | --- | --- |
| The name at the top | The name of the company from the settings and the tagline: "Radhe Foods · Bringing Home Closer." | `branding_settings.display_name` |
| The picture beside it | The logo of the shop on a white square of 512 pixels, served by the API at `GET /v1/brand/icon.png`. Sent only when `API_URL` is an HTTPS address | `branding_settings.icon { type: "url", url }` |
| The ground of the page | `#f1f6f1`, the ground of the shop's own pages | `branding_settings.background_color` |
| The pay button | `#157a4b`, the green of the shop's buttons | `branding_settings.button_color` |
| The typeface | Inter, the typeface of the shop | `branding_settings.font_family: "inter"` |
| The corners | Rounded | `branding_settings.border_style: "rounded"` |
| The language | The language of the order, `en` or `de`: the one the customer used in the shop at checkout | `locale` |

- **The tagline stands in the name.** Stripe's page has no place for a tagline. The name sent here is shown at the top of the page only; receipts, bank statements and the terms keep the business name of the Stripe account.
- **What a page does not say, Stripe takes from the account** (**Settings** > **Branding**). The bare page of the table above says nothing, so the same logo and colours are set there once as well ([setup/stripe.md](../setup/stripe.md#logo-and-colours-of-the-payment-page)).
- **The sizes of the text are Stripe's.** A hosted payment page takes a name, a picture, two colours, one of Stripe's typefaces and the shape of the corners, and nothing else: the amount to pay at the top of the page is drawn larger than the rows under it, as Stripe draws its page today, and the sentence about VAT next to the button is drawn in Stripe's own small type. Neither can be changed by the API or in the Dashboard.

### The webhook

`POST /v1/webhooks/stripe` checks Stripe's signature (`STRIPE_WEBHOOK_SECRET`) on the raw body. Every event id is kept in `paymentEvents`, so an event that Stripe sends twice is handled once.

| Event | What happens |
| --- | --- |
| `checkout.session.completed`, `checkout.session.async_payment_succeeded` | The order is settled |
| `checkout.session.async_payment_failed`, `payment_intent.payment_failed` | The payment is marked `failed` with the reason; the customer gets an email. With the first of the two the payment page is over: a discount code the order held is released ([discount codes](discount-codes.md), section 1.1) |
| `checkout.session.expired` | The page is closed; the order waits on. A discount code it held is released, and taken again if the customer pays after all |
| `refund.created`, `refund.updated`, `refund.failed`, `charge.refund.updated` | The refund follows Stripe's state |
| `charge.refunded` | The refunds listed on the charge are applied like the events above (Stripe API versions before 2022-11-15 report refunds this way) |

An event of a page of the [checkout on Stripe's page](stripe-checkout.md) (its metadata has `checkoutId` and no `orderId`) goes to that checkout: `checkout.session.completed` and `checkout.session.async_payment_succeeded` make the order and settle it, `checkout.session.expired` closes the checkout.

Other events are ignored. A refund the API did not ask for (one made by hand in the Stripe dashboard) matches no refund here: it is logged and **nothing changes**, so the order keeps showing the money as not refunded. Refund through the panel.

### Orders nobody paid for

The cleanup job (every run of `POST /v1/jobs/run`, also by the API itself; [deployment](../architecture/deployment.md)) does three things: an order whose 72 hours are up is asked about at Stripe one last time and then **deleted** (or settled, if it was paid at the last moment); a settlement that was left half done is finished; and unpaid orders that were cancelled are deleted once they are 72 hours old. Since 2026-12-08 it also lets go of the discount code of an unpaid order that has no open payment page (after five minutes without a change, and after asking Stripe whether the page was paid). The answer is `{ expired, settled, purged, released }`.

**A payment for an order that lost its discount code.** An order whose held use was released takes it again when the customer pays. If the code is gone by then, the order is not charged at a price it cannot have: before a payment page opens the order is cancelled and the call answers `409 ORDER_NOT_PAYABLE` (`details.reason: "discount_unavailable"`); when a payment arrives through a page that was still open, the bank's approval is let go before anything is captured, the payment is marked `failed` and the order is cancelled.

## 2. Money that goes back

Nothing is refunded by itself. Cancelling a paid order, completing a return, correcting a delivered quantity and resolving a problem report all leave the order with **`needsRefund`**, and the admin decides the refund.

```
paidAmount ──────────────────────────────────────────────  what the customer paid
creditedAmount ──────────────  what credit notes took off the bill (after a cancellation: all of it)
refundedAmount ───────  what went back already
open refunds ──  decided, not yet complete

maximum   = paidAmount − refundedAmount − open refunds
suggested = min(maximum, called for − refundedAmount − open refunds)
            called for = paidAmount after a cancellation, else creditedAmount
```

`GET /v1/admin/orders/{id}/payment` answers these amounts with the documents and the refunds of the order.

| Refund | How | Statuses |
| --- | --- | --- |
| `stripe` | Asked for at Stripe at once, to the payment the customer made. Completed when Stripe confirms | `pending → processing → completed`, or `failed` (then withdrawn with `cancel`, and decided again) |
| `manual` | The admin sends the money another way (`bank_transfer`, `cash`, `other`, with a reference) and then confirms | `pending → completed`, or `cancelled` |

- Reasons: `return`, `adjustment`, `goodwill`, `duplicate_payment`, `other`.
- A refund can never exceed `maximum`. Two decisions at the same moment follow each other, so together they never exceed what was paid.
- The same request sent twice (`Idempotency-Key`) is the same decision, not a second refund.
- A Stripe refund needs a payment through Stripe (`400 REFUND_METHOD_INVALID` otherwise).
- When a refund completes, `refundedAmount` of the order goes up in the same transaction; when everything paid went back the payment turns `refunded`. The customer gets an email.
- `POST /v1/admin/refunds/{id}/complete` is for a manual refund that is `pending`. `POST /v1/admin/refunds/{id}/cancel` withdraws a refund that is `pending` or `failed`; its amount can then be refunded again. `POST /v1/admin/refunds/{id}/sync` asks Stripe how a refund stands when no event came. Anything else answers `409 REFUND_TRANSITION_NOT_ALLOWED`.
- A goodwill refund without a credit note is possible up to `maximum`; it changes no bill.

## 3. API

**Retail website**

<!-- docs:routes /v1/store/payment-methods /v1/store/orders/:orderNumber/payment /v1/store/orders/:orderNumber/pay /v1/webhooks !/v1/webhooks/ses -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/payment-methods` | Public | The ways of paying the shop offers now |
| GET | `/v1/store/orders/{orderNumber}/payment` | Customer | The payment of an order, and its documents |
| POST | `/v1/store/orders/{orderNumber}/pay` | Customer | Pay for an order that still waits: the address of the payment page |
| POST | `/v1/webhooks/stripe` | Public, Stripe signature | Stripe events |

<!-- docs:end -->

The payment of an order as the customer sees it: `status`, `amount`, `paidAmount`, `creditedAmount`, `refundedAmount`, `method` (`card`, `paypal`, `klarna`: as Stripe names it), `wallet` (`apple_pay`, `google_pay`, or null: the wallet a card payment came from), `paidAt`, `receiptUrl`, `invoice { number, issuedAt, pdfPath }`, `checkout { url, expiresAt } | null`, `canPayOnline`, `lastFailure`. Reading it asks Stripe about an open page first, so it is right when the customer comes back before the webhook.

`GET /v1/store/payment-methods` needs no sign-in and answers `{ methods: [{ id, name: { en, de }, kind, brands? }] }`, in the order to show them:

```json
{
  "methods": [
    { "id": "card", "name": { "en": "Credit or debit card", "de": "Kredit- oder Debitkarte" }, "kind": "card", "brands": ["visa", "mastercard", "amex"] },
    { "id": "apple_pay", "name": { "en": "Apple Pay", "de": "Apple Pay" }, "kind": "wallet" },
    { "id": "paypal", "name": { "en": "PayPal", "de": "PayPal" }, "kind": "redirect" },
    { "id": "klarna", "name": { "en": "Klarna", "de": "Klarna" }, "kind": "redirect" },
    { "id": "google_pay", "name": { "en": "Google Pay", "de": "Google Pay" }, "kind": "wallet" }
  ]
}
```

The list holds only what is offered now; it is never empty (cards are always there). `Cache-Control: public, max-age=300`.

**Admin panel**

<!-- docs:routes /v1/admin/payment-methods /v1/admin/orders/:id/payment /v1/admin/refunds -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/orders/{id}/payment` | Admin: `payments.read` | The payment of an order: amounts, documents, refunds, what can be refunded |
| POST | `/v1/admin/orders/{id}/payment/refunds` | Admin: `payments.manage` | Decide a refund |
| GET | `/v1/admin/refunds` | Admin: `payments.read` | Refunds, newest first unless sorted |
| GET | `/v1/admin/refunds/count` | Admin: `payments.read` | How many refunds match the filters of the list |
| GET | `/v1/admin/refunds/{id}` | Admin: `payments.read` | One refund |
| POST | `/v1/admin/refunds/{id}/complete` | Admin: `payments.manage` | The money was sent by hand: complete the refund |
| POST | `/v1/admin/refunds/{id}/cancel` | Admin: `payments.manage` | Withdraw a refund that is not complete |
| POST | `/v1/admin/refunds/{id}/sync` | Admin: `payments.manage` | Ask Stripe how a refund stands |
| GET | `/v1/admin/payment-methods` | Admin: `settings.read` | The ways of paying the shop offers now, and where the list comes from |

<!-- docs:end -->

`POST /v1/admin/orders/{id}/payment/refunds` `{ amount, reason, method, manual?: { way, reference? }, note? }`. Sections 10 of [store-api.md](../api/store-api.md) and 11 of [admin-api.md](../api/admin-api.md) have every field.

`GET /v1/admin/payment-methods` answers `{ methods, source, excluded, checkedAt }`: `methods` as the shop gets them; `source` `"stripe"` (read from the Stripe account) or `"fallback"` (Stripe could not be asked: cards and PayPal); `excluded`, the ways of paying that are on at Stripe and kept off the payment page (`["amazon_pay"]`); `checkedAt`, when Stripe was asked last. Nothing is saved through the API: a way of paying is switched in the Stripe Dashboard.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `PAYMENTS_NOT_CONFIGURED` | 503 | No Stripe key on the server |
| `PAYMENT_PROVIDER_ERROR` | 502 | Stripe refused or could not be reached. The reason Stripe gave is in the log of the server and, for the known cases, in the message ([setup/stripe.md](../setup/stripe.md)). `details { what, refused }`: which call it was, and whether Stripe answered and said no (`true`) or did not answer (`false`) |
| `ORDER_NOT_PAYABLE` | 409 | The order is paid, cancelled, or its time is up; with `details.reason: "discount_unavailable"`, its discount code is no longer available and the order was cancelled |
| `ORDER_CHANGED_MEANWHILE` | 409 | The payment is being settled right now (`details.settling`) |
| `COMPANY_DETAILS_MISSING` | 409 | No invoice can be issued: the details of the company are incomplete |
| `REFUND_AMOUNT_INVALID` | 400 / 409 | More than `maximum`; or nothing was paid |
| `REFUND_METHOD_INVALID` | 400 | Stripe refund on an order not paid through Stripe; manual refund without the way |
| `REFUND_NOT_FOUND`, `REFUND_TRANSITION_NOT_ALLOWED` | 404, 409 | |
| `WEBHOOK_SIGNATURE_INVALID` | 400 | The signature does not fit the body |

## 4. What is not there

- No partial payments, no payment on delivery, no bank transfer as a way to pay for an order.
- No automatic refund. The admin decides each one.
- No saved cards: the customer pays on Stripe's page every time.
- No payment page of the shop's own: the page is Stripe's, and the API only says what it shows. With the [checkout on Stripe's page](stripe-checkout.md) it also asks for name, phone number and addresses, takes a discount code and the yes to the terms.
- No order of the ways of paying and no text sizes on the payment page: Stripe arranges and draws its page itself.
- No switch for a way of paying in the panel: it is switched in the Stripe Dashboard, and the panel shows the result.
- No Stripe Tax and no tax rates at Stripe: VAT is calculated by the API and stated on the invoice.

## 5. Admin panel

The settings page of the panel that holds the payment settings (how long a payment page stays open) shows a box **Payment methods**, read-only, from `GET /v1/admin/payment-methods` (`settings.read`):

- The ways of paying in the order of `methods`, each with its name; for cards the networks of `brands`.
- `source: "stripe"`: "Read from Stripe" with the time of `checkedAt`. `source: "fallback"`: a warning that Stripe could not be asked, that the shop names cards and PayPal meanwhile, and that the key of the API needs the right to read payment method configurations.
- `excluded`, when not empty: "Switched on at Stripe, not offered by the shop:" and the names as Stripe has them.
- A sentence that a way of paying is switched on or off in the Stripe Dashboard (Settings > Payments > Payment methods), and that the shop follows within about ten minutes. The box has no switch and no save button.

Where the panel shows how an order was paid (`payment.method` of an order), it shows the wallet when `payment.wallet` is set ("Apple Pay", "Google Pay") and knows `klarna` ("Klarna") beside `card` and `paypal`. A way of paying it has no name for is shown as Stripe names it.

## 6. Retail website

The website reads `GET /v1/store/payment-methods` once per page view at most (the answer may be cached for five minutes) and shows from it, in the order of the answer:

- **The footer and the product page:** one mark per entry: for `card` the marks of its `brands` (Visa, Mastercard, American Express), for the others their own mark (Apple Pay, PayPal, Klarna, Google Pay). An entry that is not in the answer has no mark anywhere. The marks are the official ones of each brand, used as its brand rules say (unchanged in colour and proportion, with the clear space they ask for), kept in the repository as SVG files, each with a text alternative from `name`.
- **Every sentence that lists ways of paying** (checkout, cart, product page, help texts in English and German) is made from the names of the answer, not written out by hand: "Pay by credit or debit card, Apple Pay, PayPal, Klarna or Google Pay." / "Zahlen Sie mit Kredit- oder Debitkarte, Apple Pay, PayPal, Klarna oder Google Pay."
- **Klarna** is named and shown like the others. No sentence of the shop's own promises paying later or in instalments.
- **An order that was paid:** `payment.method` with `payment.wallet`: the wallet when it is set ("Apple Pay"), else the way of paying ("Card", "PayPal", "Klarna").
- When the call fails, the website shows no marks and no list rather than a list of its own.

The total on the shop's own pages keeps the size of the other amounts; the payment page of Stripe cannot follow that (section 1).

## 7. Code map

<!-- docs:files src/modules/payments -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/payments/admin-payments.controller.ts` | Controller | The payment of one order. |
| `src/modules/payments/checkout-branding.ts` | Rules and helpers | How the payment page at Stripe looks. |
| `src/modules/payments/checkout-jobs.service.ts` | Service | Gives up orders that waited too long for their payment, and finishes approvals that were left half done. |
| `src/modules/payments/checkout-page.spec.ts` | Unit tests | 18 tests |
| `src/modules/payments/checkout-page.ts` | Rules and helpers | What the customer reads on Stripe's payment page. |
| `src/modules/payments/guest-checkout.controller.ts` | Controller | Ordering without an account. |
| `src/modules/payments/hosted-checkout-rules.spec.ts` | Unit tests | 14 tests |
| `src/modules/payments/hosted-checkout-rules.ts` | Rules and helpers | The rules of the checkout that happens on Stripe's page, with no database and no Stripe in sight. |
| `src/modules/payments/hosted-checkout.controller.ts` | Controller | From the cart of a customer to Stripe's page, where the checkout happens. |
| `src/modules/payments/hosted-checkout.schema.ts` | Schema | How a checkout on Stripe's page stands. |
| `src/modules/payments/hosted-checkout.service.ts` | Service | The checkout on Stripe's page. |
| `src/modules/payments/payment-event.schema.ts` | Schema | Every event Stripe sent, once. |
| `src/modules/payments/payment-methods.controller.ts` | Controller | The ways of paying of the shop, for every page that names them. |
| `src/modules/payments/payment-methods.service.ts` | Service | Which ways of paying the shop offers at this moment. |
| `src/modules/payments/payment-methods.spec.ts` | Unit tests | 15 tests |
| `src/modules/payments/payment-methods.ts` | Rules and helpers | The ways of paying of the shop, in one place. |
| `src/modules/payments/payment-notifications.service.ts` | Service | The messages about money, in the language of the order. |
| `src/modules/payments/payment-view.service.ts` | Service | Turns the records into what the API answers. |
| `src/modules/payments/payments.module.ts` | Module | Paying for orders. |
| `src/modules/payments/payments.service.ts` | Service | Paying for an order. |
| `src/modules/payments/refund.schema.ts` | Schema | A refund is decided by the admin, always. |
| `src/modules/payments/refunds.service.ts` | Service | Refunds. |
| `src/modules/payments/store-payments.controller.ts` | Controller | From the cart to the payment page, and paying for an order later. |
| `src/modules/payments/stripe-code-sync.service.ts` | Service | Keeps Stripe informed about the discount codes of the shop, for the code field of its payment page. |
| `src/modules/payments/stripe-live.gateway.spec.ts` | Unit tests | 13 tests |
| `src/modules/payments/stripe-live.gateway.ts` | Gateway | Stripe itself. |
| `src/modules/payments/stripe.gateway.ts` | Gateway | Everything the payments module asks of Stripe, behind one interface. |
| `src/modules/payments/dto/guest-checkout.dto.ts` | Requests | The delivery address of a guest order. |
| `src/modules/payments/dto/hosted-checkout.dto.ts` | Requests | What a signed-in customer sends to go from the cart to Stripe's page. |
| `src/modules/payments/dto/payment.dto.ts` | Requests | Request bodies and query parameters, with their validation. |

<!-- docs:end -->
