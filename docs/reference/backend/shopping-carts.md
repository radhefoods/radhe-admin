# Shopping Carts (cart monitoring and analytics)

The Shopping Carts module of the admin panel shows every cart of the shop: of customers who are signed in, and of visitors who allow analytics. Each cart is recorded once, from its first product to its order: what is in it, what happened to it, whether it went to the checkout and whether it was paid. The lists All, Active, Abandoned and Converted are one list with a filter, and the figures are counted from the same records. Since 2026-12-27 a record also says what is known of the visit it came from (the kind of device, the language, where the visit came from, how far the cart came), and the figures count the carts by it.

| | |
| --- | --- |
| **Status** | Implemented in the API. On from the start (`enabled`). Reminder emails for abandoned carts are **not** built: the API only says whether one would be allowed |
| **Since** | 2026-12-26; the analysis of the visit (section 1, "What is known of the visit") since 2026-12-27 |
| **Code** | `src/modules/shopping-carts`; the hooks in `src/modules/cart/cart.controller.ts`, `src/modules/cart/checkout-discount.controller.ts`, `src/modules/cart/cart.service.ts` and `src/modules/payments/payments.service.ts` |
| **Collection** | `shoppingCarts`; the periods are the key `shopping_carts` of `settings` |
| **Permissions** | `carts.read` (lists, one cart, figures, reading the periods), `settings.manage` (changing the periods) |
| **Admin panel** | Not started ([prompt](../integration/prompts/admin-panel-carts-consent-discount-analytics.md)); the analysis of the visit: [prompt](../integration/prompts/admin-panel-cart-insights.md) |
| **Retail website** | Not started: the cart of a visitor is recorded only once the website sends it ([prompt](../integration/prompts/retail-website-bill-consent-carts-payments.md)). The cart of a signed-in customer is recorded without any change of the website, with the kind of device and the language. Where a visit came from and the checkout step need the website: [prompt](../integration/prompts/retail-website-cart-insights.md) |
| **Tests** | `test/shopping-carts.e2e-spec.ts`, `test/shopping-cart-insights.e2e-spec.ts`, `src/modules/shopping-carts/shopping-cart-rules.spec.ts`, `src/modules/shopping-carts/shopping-cart-insights.spec.ts` |

The cart a customer orders from is described in [cart and checkout](cart-and-checkout.md); it is not changed by this module. Whether a visitor allows analytics is asked from [cookie consent](cookie-consent.md).

## 1. Rules

**One record per cart**

- The cart a customer orders from stays where it was: the collection `carts`, one per account, emptied when an order is paid, deleted after 90 days without a change. A visitor's cart stays in the browser. Checkout, payment and those rules are untouched.
- `shoppingCarts` is the **record** of a cart, and the single place the module reads. A record begins with the first product and ends with the paid order; the next product after that begins a new record. So a customer has one record per round of shopping, and at most one that is open.
- **No cart is recorded twice.** A unique index allows one open record per account and one per browser key; two requests at the same moment end in one record.
- Every record has a **Cart ID** for people, `CRT-` and eight letters and digits without 0, O, 1, I and L (`CRT-7K3M9QX2`).
- **Nothing about a person is copied into a record.** A customer is named by the id of the account, a guest by the order once there is one; name and email are read from there when a list is shown. A visitor who never reaches the checkout stays unnamed. The key of a browser is kept as its SHA-256 hash only. Of the visit, kinds are kept and never what they were read from: no `User-Agent` text, no IP address, no address of a page.

**What is recorded when**

| Event | What the record does | Entry of the history |
| --- | --- | --- |
| A signed-in customer changes the cart (`PUT`, `DELETE` of an item, `DELETE` of the cart, `POST …/merge`) | Takes the lines, their prices and the bill as they are now; `lastActivityAt` is now. The first product creates the record | `created`, then per pack size `added`, `removed`, `quantity_changed` (with the quantity before and after) |
| A visitor's cart is sent with `POST /v1/store/cart/track` | The same, under the browser key. Only with a yes to analytics | the same |
| Looking at the cart, or sending it again unchanged | Nothing: no activity | none |
| A visitor signs in and the browser cart is taken over (`cartKey` with `POST /v1/store/cart/merge`) | The visitor's record becomes the customer's; when the customer has an open record already, the visitor's is deleted and the customer's goes on | `linked`, or `merged` |
| The checkout starts (an order waits for its payment) | Takes the lines and the bill of the order, and its number | `checkout_started` |
| The payment of the order is confirmed (Stripe's webhook, or the API asking Stripe) | Converted: `open` false, `convertedAt`, `convertedTotal` = what was paid | `converted` |
| Shopping goes on in a cart that was abandoned | `abandonedAt` is kept (the first time it was abandoned) | `reactivated` |
| The checkout page is opened with the cart (the website says so) | `checkoutViewedAt`, the first time. No activity | `checkout_viewed` |
| A discount code is tried (`PUT /v1/store/checkout/discount`; for a visitor `POST /v1/store/cart/preview` with `cartKey`) | `discount` = the code and `accepted` or `refused` with the reason. No activity | `discount_accepted`, `discount_refused` (with `code`, `reason`) |
| The customer takes the code off | `discount` is removed | `discount_removed` |
| A pack size of the cart is found sold out, at a change or when the cart is looked at | `stockIssueAt`, the first time. No activity | `out_of_stock`, per pack size |

- **Converted means paid, and nothing else.** A checkout that was started, a payment that failed and an order that was given up convert nothing. The conversion is written under the condition that the record is still open, so two confirmations of one payment convert once.
- The history keeps the newest 300 entries (`MAX_CART_EVENTS`).
- A cart that was emptied stays recorded with 0 packs.
- **The recorder never stops the shop.** Whatever goes wrong while a record is written is logged and swallowed: a cart, a checkout and a payment never fail because of it.
- An order from before 2026-12-26 has no record. A customer whose cart was filled before that day gets a record at the next change, or at the checkout.

**What is known of the visit** (since 2026-12-27)

| Field | Values | Where it comes from | Needs a yes to analytics |
| --- | --- | --- | --- |
| `client.device` | `mobile`, `tablet`, `desktop`, `other` | The `User-Agent` header of the request that begins the record. The header is read and not kept | No for a customer; a visitor's cart is recorded only with it anyway |
| `client.os` | `android`, `ios`, `windows`, `macos`, `linux`, `chromeos`, `other` | The same header | The same |
| `client.browser` | `chrome`, `safari`, `firefox`, `edge`, `samsung`, `opera`, `other` | The same header | The same |
| `locale` | `en`, `de` | `locale` of the request, else its `Accept-Language` | The same |
| `source` | `direct`, `search`, `social`, `email`, `ads`, `referral` | The website sends the page the visitor came from and the `utm_…` tags of the first address; the API sorts them into a kind and keeps only the kind | **Yes, always**: the website has to remember them from the first page to the cart |
| `campaign` | `source`, `medium`, `name` | The `utm_source`, `utm_medium`, `utm_campaign` tags, in lower case, letters, digits and `space _ . + -` only, 80 characters | **Yes, always** |
| `customerKind` | `new`, `returning` | Whether the account had paid for an order when the record began. Absent for a visitor | No |
| `checkoutViewedAt` | a time | The website says that the checkout page was opened | No |
| `freeDelivery` | `true`, `false` | Whether the goods reached the value from which delivery is free, at the last change of the cart | No |
| `stockIssueAt` | a time | A pack size of the cart was found sold out | No |
| `discount` | `code`, `outcome` (`accepted`, `refused`), `reason` | The discount code that was tried | No |

- **Each is set once**: the device, the language, the source and the campaign are those of the request that said them first. A cart begun on the phone and finished at the desk counts as a phone cart.
- **How the source is found.** A tagged link decides: `utm_medium` (email or newsletter → `email`; cpc, ppc, paid, display, banner, affiliate, ads → `ads`; social → `social`; organic → `search`), else the name in `utm_source`, else `referral`. Without tags the host of the page the visitor came from: a mailbox (mail.google.com, outlook, gmx, web.de) is `email`, a search engine `search`, a social network `social`, the shop itself or nothing `direct`, anything else `referral`. When the website sends nothing, the source is not known (`null`, `unknown` in the figures). The lists are in `src/modules/shopping-carts/shopping-cart-insights.ts`.
- **How far a cart came** is not stored: `step` is `paid` for a converted cart, `payment` once the checkout started (an order waits for its payment), `checkout` once the checkout page was opened, else `cart`.
- An iPad that asks for desktop pages names itself a Mac and counts as `desktop`, `macos`. A program that is no browser counts as `other`.
- **Not built, on purpose: the town of a visitor.** It would be looked up from the IP address, which is often wrong for mobile connections and needs a database of addresses on the server. Where the orders go is counted from the delivery addresses instead: [dashboard](dashboard.md), `GET /v1/admin/analytics/regions`.

**Visitors**

- The website makes a random UUID once (`cartKey`), keeps it with the browser cart, and sends the whole cart after every change to `POST /v1/store/cart/track` together with the `consentId` of the cookie choice.
- The cart is recorded **only** when the newest cookie choice under that id allows `analytics` and is still valid. Otherwise the answer is `{ tracked: false }` and nothing is kept. The API checks this itself; it does not rely on the website.
- A guest checkout carries `cartKey` too (`POST /v1/store/guest/checkout`), so the record follows the cart to its order. Without a recorded cart, a guest checkout leaves no record.

## 2. Statuses

What a cart counts as is **not stored**. It follows, at the moment of asking, from `open`, `units`, `lastActivityAt` and the periods of the settings. That is why a list is always right, a change of the periods shows at once, and no job has to run.

| Status | Means | Next |
| --- | --- | --- |
| `active` | Not paid; changed within `inactiveAfterMinutes` (default 30) | `inactive`, `converted` |
| `inactive` | Not paid; no change for longer than that, and not yet abandoned. An **empty** cart stays here: it is never abandoned | `active` (a change), `abandoned`, `converted` |
| `abandoned` | Not paid; something in it; no change for `abandonedAfterHours` (default 24) | `active` (shopping goes on: `reactivated`), `converted` (then `recovered`) |
| `converted` | The order of the cart was paid | final |

`recovered` is not a fifth status but a mark on a converted cart: it had been abandoned before it was paid. `status=recovered` filters for it.

Worked example, confirmed by `src/modules/shopping-carts/shopping-cart-rules.spec.ts`: a cart last changed 30 minutes ago is active, 31 minutes ago inactive, 24 hours ago inactive, 24 hours and one minute ago abandoned; with nothing in it, inactive however long.

## 3. Settings and retention

| Setting | Default | Range | Means |
| --- | --- | --- | --- |
| `enabled` | `true` | | Off: no cart is recorded any more. What is recorded stays until its time is up, and a paid order still converts its record |
| `inactiveAfterMinutes` | 30 | 5 to 1440 | A cart without a change for this long is inactive |
| `abandonedAfterHours` | 24 | 1 to 720 | A cart without a change for this long, and never paid, is abandoned |
| `retentionDays` | 90 | 7 to 730 | A record is deleted this many days after its last change |

- A cart must become inactive before it is abandoned, and be kept longer than that: `inactiveAfterMinutes < abandonedAfterHours × 60` and `retentionDays × 24 > abandonedAfterHours`, else `400 VALIDATION_FAILED`.
- **Retention:** a job deletes the records whose last change is older than `retentionDays`, once a day and with `POST /v1/jobs/run`. Converted records go the same way; the order itself stays. The figures of a period older than that therefore hold fewer carts than there were.
- **A closed account** takes its records with it (`CartService.forgetCustomer`).
- **Legal basis, as built.** The cart of a signed-in customer is kept by the shop anyway; showing it in the panel reads data the shop has. The cart of a visitor is recorded only with consent to analytics. Say both in the privacy policy.
- **The visit (since 2026-12-27).** The kind of device and the language are read from what a browser sends with every request; nothing is read from or stored on the device for them (§ 25 TDDDG), and only the kind is kept. Where a visit came from has to be remembered by the website between the first page and the cart, which is storing on the device: it is kept only with a yes to analytics, which the API checks itself. Not legal advice; a sentence for the privacy policy, for the owner to check and place:
  - English: "When you put products into the cart, we record for our own statistics the type of device, operating system and browser (for example 'mobile, Android, Chrome') and the language of the shop. We do not store your IP address or the technical identifier of your browser for this. If you have allowed analytics, we also record how you came to our shop (for example through a search engine or a newsletter link). The legal basis is our legitimate interest in improving our shop (Art. 6 (1) (f) GDPR) and, where you have allowed analytics, your consent (Art. 6 (1) (a) GDPR, § 25 (1) TDDDG). These records are deleted after 90 days."
  - German: "Wenn Sie Produkte in den Warenkorb legen, erfassen wir für unsere eigene Statistik die Art des Geräts, des Betriebssystems und des Browsers (zum Beispiel „Mobilgerät, Android, Chrome“) sowie die Sprache des Shops. Ihre IP-Adresse und die technische Kennung Ihres Browsers speichern wir dafür nicht. Wenn Sie Statistik-Cookies erlaubt haben, erfassen wir außerdem, wie Sie zu unserem Shop gekommen sind (zum Beispiel über eine Suchmaschine oder einen Link im Newsletter). Rechtsgrundlage ist unser berechtigtes Interesse an der Verbesserung unseres Shops (Art. 6 Abs. 1 Buchst. f DSGVO) und, soweit Sie Statistik-Cookies erlaubt haben, Ihre Einwilligung (Art. 6 Abs. 1 Buchst. a DSGVO, § 25 Abs. 1 TDDDG). Diese Aufzeichnungen werden nach 90 Tagen gelöscht."
  - The 90 days are `retentionDays`; change the sentence with the setting. **Reminder emails are marketing** and need a yes to marketing emails (§ 7 UWG): `reminder.allowed` of a cart is true only for an abandoned cart whose address is known and whose owner agreed (the switch of the account, or the newsletter for a guest). No email is sent by this module.

## 4. API

**Admin panel**

<!-- docs:routes /v1/admin/shopping-carts -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/shopping-carts` | Admin: `carts.read` | The recorded carts, the last changed first |
| GET | `/v1/admin/shopping-carts/analytics` | Admin: `carts.read` | The figures of the carts created in a period |
| GET | `/v1/admin/shopping-carts/settings` | Admin: `carts.read` | The periods of the Shopping Carts module |
| PUT | `/v1/admin/shopping-carts/settings` | Admin: `settings.manage` | Change the periods of the Shopping Carts module |
| GET | `/v1/admin/shopping-carts/{id}` | Admin: `carts.read` | One cart in full |

<!-- docs:end -->

**`GET /v1/admin/shopping-carts`**, the one list:

| Parameter | Values |
| --- | --- |
| `status` | `active`, `inactive`, `abandoned`, `converted`, `recovered`. Left out: all carts |
| `customerType` | `registered`, `guest` |
| `from`, `to` | The days the carts were created, `YYYY-MM-DD`, both or neither |
| `productId` | Carts that hold the product |
| `categoryId` | Carts that hold a product of the category or of one below it |
| `brand` | Carts that hold a product of the brand, however it is typed |
| `minValue`, `maxValue` | Cents of the total of the cart |
| `search` | A Cart ID (`CRT-…`, or its beginning), an order number, or words of a name or an email address |
| `device`, `os`, `browser` | The kind of device the cart was begun on (the values of the table in section 1) |
| `source` | `direct`, `search`, `social`, `email`, `ads`, `referral` |
| `language` | `en`, `de` |
| `step` | `cart`, `checkout`, `payment`, `paid` |
| `sort` | `lastActivityAt:desc` (default), `createdAt`, `value`, each `:asc` or `:desc` |
| `limit`, `cursor` | Pages of 25 (1 to 100); `nextCursor` of the answer is the next `cursor` |

```json
{
  "items": [
    {
      "id": "6770…",
      "cartId": "CRT-7K3M9QX2",
      "status": "abandoned",
      "recovered": false,
      "customerType": "registered",
      "customer": { "id": "66d1…", "name": "Anna Schmidt", "email": "anna@example.com" },
      "marketingConsent": true,
      "lines": 1,
      "units": 2,
      "totals": { "subtotal": 2000, "discount": 0, "deliveryFee": 499, "total": 2499 },
      "createdAt": "2026-12-25T09:00:00.000Z",
      "lastActivityAt": "2026-12-25T09:20:00.000Z",
      "abandonedAt": null,
      "convertedAt": null,
      "convertedTotal": null,
      "step": "checkout",
      "client": { "device": "mobile", "os": "android", "browser": "chrome" },
      "language": "de",
      "source": "email",
      "campaign": { "source": "newsletter", "medium": "email", "name": "diwali 2026" },
      "customerKind": "returning",
      "discount": { "code": "WELCOME10", "outcome": "accepted", "reason": null },
      "freeDelivery": false,
      "stockIssueAt": null,
      "checkout": { "viewedAt": "2026-12-25T09:18:00.000Z", "status": "not_started", "startedAt": null, "orderId": null, "orderNumber": null, "orderStatus": null, "paymentStatus": null }
    }
  ],
  "nextCursor": null,
  "counts": { "total": 5, "active": 2, "inactive": 1, "abandoned": 0, "converted": 2, "recovered": 1 }
}
```

- `customer` is the account, or the guest as the order names them (`id: null`); `null` for a visitor who has not reached the checkout.
- `marketingConsent`: the switch of the account, for a guest whether the address is subscribed to the newsletter, `null` while nobody is known.
- `totals` is the bill when the cart last changed; `discount` is what a code and coins took off.
- `abandonedAt` is set once the cart was found abandoned at a later change, checkout or payment: it is what makes a converted cart `recovered`. A cart that is abandoned now and untouched since has `status: "abandoned"` and `abandonedAt: null`.
- `checkout.status`: `not_started`; `started` while the order waits for its payment; `paid`; `given_up` when the order was cancelled unpaid. `orderStatus` and `paymentStatus` are what the order says now.
- `counts` comes with the first page only: how many carts match the other filters by status, whatever `status` asks for. They are the numbers of the tabs.
- `step`, `client`, `language`, `source`, `campaign`, `customerKind`, `discount`, `freeDelivery`, `stockIssueAt` and `checkout.viewedAt` are what is known of the visit (section 1). Each is `null` where the record does not say: a cart from before 2026-12-27, a source without a yes to analytics, `customerKind` of a visitor. `discount.reason` is the reason of a refused code, as the checkout names it (`not_found`, `expired`, `below_minimum`, …; the list is in [discount codes](discount-codes.md)).

**`GET /v1/admin/shopping-carts/{id}`** answers `{ cart }`: the row above, and

```json
{
  "items": [
    {
      "productId": "66f6…", "name": { "en": "Bhakhri Atta" }, "brand": "Aashirvaad",
      "image": { "…the panel's image view…": "" },
      "variantId": "66f7…", "sku": "RF-00012", "packSize": { "value": 1, "unit": "kg" },
      "quantity": 2, "unitPrice": 1000, "lineTotal": 2000
    }
  ],
  "history": [
    { "at": "2026-12-25T09:00:00.000Z", "type": "created" },
    { "at": "2026-12-25T09:00:00.000Z", "type": "added", "product": { "…as an item…": "" }, "quantity": 2, "previousQuantity": null },
    { "at": "2026-12-25T09:20:00.000Z", "type": "quantity_changed", "product": { "…": "" }, "quantity": 3, "previousQuantity": 2 },
    { "at": "2026-12-26T10:00:00.000Z", "type": "checkout_started", "orderNumber": "RF-1090" }
  ],
  "reminder": { "allowed": false, "reason": "not_abandoned" }
}
```

Prices are the ones of the last change. A product or pack size that was deleted since has `name`, `sku` and `packSize` `null`. `history` is the oldest first; its `type` is one of `created`, `added`, `removed`, `quantity_changed`, `reactivated`, `linked`, `merged`, `checkout_started`, `converted`, and since 2026-12-27 `checkout_viewed`, `discount_accepted`, `discount_refused`, `discount_removed` (these three with `code`, a refusal with `reason`) and `out_of_stock` (with `product` and `quantity`). `reminder.reason` is `not_abandoned`, `no_email`, `no_marketing_consent`, or `null` when `allowed`.

**`GET /v1/admin/shopping-carts/analytics`** takes the ranges of the [dashboard](dashboard.md#2-ranges-and-comparison), `customerType` and `limit` (the length of the product rankings, default 10). It counts the carts **created** in the period by what they count as **now**:

```json
{
  "range": { "…": "" },
  "periods": { "inactiveAfterMinutes": 30, "abandonedAfterHours": 24, "retentionDays": 90 },
  "counts": { "total": 5, "active": 2, "inactive": 1, "abandoned": 0, "converted": 2, "recovered": 1 },
  "value": { "total": 9496, "active": 3998, "inactive": 1500, "abandoned": 0, "converted": 3998, "recovered": 2499 },
  "conversionRate": 40,
  "abandonmentRate": 0,
  "averageCartValue": 1899,
  "recoveredRevenue": 2499,
  "customerTypes": {
    "registered": { "counts": { "…": 0 }, "value": { "…": 0 }, "conversionRate": 33.3, "abandonmentRate": 0, "averageCartValue": 2166, "recoveredRevenue": 2499 },
    "guest": { "…the same…": "" }
  },
  "products": {
    "added": [ { "productId": "66f6…", "name": { "en": "Bhakhri Atta" }, "brand": "Aashirvaad", "image": null, "units": 6, "carts": 3, "times": 4 } ],
    "removed": [ { "…": "", "units": 3, "carts": 1, "times": 1 } ],
    "abandoned": [ { "…": "", "units": 2, "carts": 1 } ],
    "purchased": [ { "…": "", "units": 3, "carts": 2 } ]
  }
}
```

- `value` is cents: the bill of an open cart, and what was paid for a converted one. `value.recovered` and `recoveredRevenue` are what was paid for carts that had been abandoned.
- `conversionRate` = converted ÷ all carts, `abandonmentRate` = abandoned now ÷ all carts, in percent with one decimal. `averageCartValue` = `value.total` ÷ `counts.total`.
- `products.added` and `.removed` rank by the packs that went in and out (`times`: how often), `.abandoned` by the packs in abandoned carts, `.purchased` by the packs of converted carts.
- **Converted counts carts, not orders:** a paid order whose cart was not recorded (a guest without consent, an order before 2026-12-26) is not in these figures. The orders themselves are in the [dashboard](dashboard.md).

The answer also carries `insights`: the same carts by what is known of their visit.

```json
{
  "insights": {
    "funnel": [
      { "step": "cart", "carts": 40, "share": 100, "fromPrevious": null },
      { "step": "checkout", "carts": 18, "share": 45, "fromPrevious": 45 },
      { "step": "payment", "carts": 12, "share": 30, "fromPrevious": 66.7 },
      { "step": "paid", "carts": 10, "share": 25, "fromPrevious": 83.3 }
    ],
    "devices": [
      { "key": "mobile", "carts": 26, "converted": 5, "abandoned": 9, "value": 71240, "conversionRate": 19.2, "abandonmentRate": 34.6 },
      { "key": "desktop", "carts": 12, "converted": 5, "abandoned": 2, "value": 48810, "conversionRate": 41.7, "abandonmentRate": 16.7 },
      { "key": "unknown", "carts": 2, "converted": 0, "abandoned": 1, "value": 3100, "conversionRate": 0, "abandonmentRate": 50 }
    ],
    "operatingSystems": [ { "key": "android", "…": 0 } ],
    "browsers": [ { "key": "chrome", "…": 0 } ],
    "languages": [ { "key": "de", "…": 0 } ],
    "sources": [ { "key": "search", "…": 0 }, { "key": "unknown", "…": 0 } ],
    "campaigns": [ { "key": "diwali 2026", "…": 0 } ],
    "customers": [ { "key": "guest", "…": 0 }, { "key": "returning", "…": 0 }, { "key": "new", "…": 0 } ],
    "valueBands": [ { "key": "under_25", "from": 0, "to": 2500, "…": 0 }, { "key": "over_100", "from": 10000, "to": null, "…": 0 } ],
    "freeDelivery": [ { "key": "reached", "…": 0 }, { "key": "not_reached", "…": 0 }, { "key": "unknown", "…": 0 } ],
    "stockIssue": [ { "key": "yes", "…": 0 }, { "key": "no", "…": 0 } ],
    "discounts": [ { "key": "accepted", "…": 0 }, { "key": "refused", "…": 0 }, { "key": "none", "…": 0 } ],
    "discountCodes": [ { "code": "WELCOME10", "carts": 6, "accepted": 5, "refused": 1, "converted": 4 } ],
    "weekdays": [ { "weekday": 1, "carts": 4, "converted": 1 } ],
    "hours": [ { "hour": 0, "carts": 0, "converted": 0 } ],
    "timeToBuy": {
      "carts": 10,
      "averageMinutes": 95,
      "bands": [
        { "key": "within_1_hour", "from": 0, "to": 60, "carts": 6 },
        { "key": "within_1_day", "from": 60, "to": 1440, "carts": 3 },
        { "key": "within_3_days", "from": 1440, "to": 4320, "carts": 1 },
        { "key": "longer", "from": 4320, "to": null, "carts": 0 }
      ]
    }
  }
}
```

- Every list but `funnel`, `discountCodes`, `weekdays`, `hours` and `timeToBuy` has the same row: `key`, `carts`, `converted`, `abandoned` (now), `value` (cents, as above), `conversionRate` and `abandonmentRate` in percent of the carts of that key. The most carts first; `valueBands`, `freeDelivery`, `stockIssue` and `discounts` keep a fixed order and list a key with no carts too.
- **`unknown`** stands for the carts whose record does not say: a cart from before 2026-12-27; for `sources` a cart without a yes to analytics, or a website that does not send the visit yet; for `customers` an account's cart from before; for `freeDelivery` a cart that went to the checkout without a change since that day.
- `funnel`: every step counts the carts that reached it, so a paid cart is in all four. `share` is in percent of all carts, `fromPrevious` in percent of the step before. A cart can reach `payment` without a recorded `checkout` (the website did not say that the page was opened): it counts in `checkout` too.
- `customers`: `new` and `returning` for accounts, `guest` for visitors.
- `valueBands`: by `value`, `from` included and `to` excluded, in cents: under 25 euros, 25 to 50, 50 to 75, 75 to 100, 100 and more.
- `discounts` counts the carts by the code they hold now: one that applies, the last one refused, or none tried. `discountCodes` lists the codes, the most carts first, `limit` of them.
- `weekdays` (1 is Monday, 7 Sunday) and `hours` (0 to 23) say when the carts were begun, in the time of the shop (Europe/Berlin), always seven and twenty-four entries.
- `timeToBuy`: of the converted carts, the minutes from the first product to the payment; the bands are within one hour, one day, three days, and longer.
- `customerType` narrows `insights` like the other figures.

**`GET` and `PUT /v1/admin/shopping-carts/settings`** answer `{ shoppingCarts: { enabled, inactiveAfterMinutes, abandonedAfterHours, retentionDays } }`; `PUT` takes any part of it.

**Retail website**

The call is listed with the other cart routes in [cart and checkout](cart-and-checkout.md#4-api).

`POST /v1/store/cart/track`, public, 60 calls a minute per IP address:

```json
{
  "cartKey": "5e0c2a0e-4b6b-4c53-9b0a-7d2f6a1c9e10",
  "consentId": "0b7c1c0e-6f5a-4f0e-9d58-1f6d0f0f4a11",
  "items": [ { "variantId": "66f7…", "quantity": 2 } ]
}
```

`items` is the whole cart, empty when the visitor emptied it (at most 100 lines, no pack size twice). The answer is `200 { "tracked": true }`, or `{ "tracked": false }` when nothing was recorded (no valid yes to analytics, or the module is off). Two existing calls take one more optional field, `cartKey`: `POST /v1/store/cart/merge` and `POST /v1/store/guest/checkout`.

Since 2026-12-27 the call takes an optional `visit`, and the kind of device and the language (`?locale=`, else `Accept-Language`) are read from the request:

```json
{
  "cartKey": "5e0c2a0e-4b6b-4c53-9b0a-7d2f6a1c9e10",
  "consentId": "0b7c1c0e-6f5a-4f0e-9d58-1f6d0f0f4a11",
  "items": [ { "variantId": "66f7…", "quantity": 2 } ],
  "visit": {
    "referrer": "https://www.google.de/",
    "utmSource": "newsletter",
    "utmMedium": "email",
    "utmCampaign": "diwali-2026",
    "step": "checkout"
  }
}
```

| Field of `visit` | Means |
| --- | --- |
| `referrer` | The page the visitor came to the shop from, as the browser named it on the first page of the visit; its origin is enough. An empty text when there was none (`direct`). Left out: the source stays unknown. Cut at 300 characters; only its kind is kept |
| `utmSource`, `utmMedium`, `utmCampaign` | The tags of the address the visit began with. Cut at 200 characters, cleaned, kept as `campaign` |
| `step` | `checkout`: the checkout page was opened. Send the unchanged cart with it. Any other value: `400 VALIDATION_FAILED` |

`POST /v1/store/cart/visit`, for a **signed-in customer**, 30 calls a minute:

```json
{ "referrer": "https://www.google.de/", "utmSource": "newsletter", "utmMedium": "email", "utmCampaign": "diwali-2026", "step": "checkout", "consentId": "0b7c1c0e-…" }
```

The same fields, and `consentId`: the source and the campaign are kept only when the cookie choice under it allows analytics; the step is noted either way. The answer is `200 { "recorded": true }`, or `{ "recorded": false }` when the customer has no recorded cart (send it after the first product is in the cart) or the module is off. `401` without a sign-in.

`POST /v1/store/cart/preview` takes one more optional field, `cartKey`: the discount code that was tried and a sold-out pack size are then noted on the visitor's record, when there is one. Send it only while the visitor allows analytics.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `SHOPPING_CART_NOT_FOUND` | 404 | The record does not exist, or was deleted when its time was up |
| `VALIDATION_FAILED` | 400 | A status or customer type that does not exist, a `sort` the list cannot be sorted by, periods that contradict each other |
| `ANALYTICS_RANGE_INVALID` | 400 | A range of the figures that is not valid; `from` without `to` in the list, or `to` before `from` |

## 5. Admin panel

A menu **Shopping Carts** with five entries, the first four one page with a preset filter:

1. **All Carts**, **Active Carts** (`status=active`), **Abandoned Carts** (`status=abandoned`), **Converted Carts** (`status=converted`). Tabs with the numbers of `counts`; add Inactive and Recovered as tabs or as values of a status filter.
2. The table: Cart ID, customer (name, email, a badge Registered or Guest; "Visitor" when `customer` is null), packs, total, status (with a mark "Recovered"), created, last activity, order number (a link to the order), marketing consent. Filters: date range, status, customer type, product, category, brand, value from/to; a search field.
3. **Real time** means: the list is right at the moment it is asked. Reload it every 30 seconds while the page is open, and on demand; there is no push channel.
4. **Cart details** (`GET …/{id}`): the head (Cart ID, status, customer, type, consent), the products with picture, name, pack size, quantity, price and amount, the bill (subtotal, discount, shipping, total), created and last activity, the checkout and payment status with the order number, and the history as a timeline.
5. **Cart Analytics** (`GET …/analytics`): tiles for the six counts and their values, conversion and abandonment rate, average cart value, recovered revenue; registered against guest side by side; the four product rankings. With the range picker of the dashboard.
6. **The analysis of the visit** (`insights` of the same answer): the funnel as four bars with the loss between them; one small table or bar list each for device, operating system, browser, language, source, campaign, customer (new, returning, guest), cart value, free delivery, sold-out contact and discount code, each row with carts, conversion rate and abandonment rate; the discount codes; carts by weekday and by hour; the time to buy. Show `unknown` as "Not known" and explain it once. In the list: columns or a details line for device and source, filters for `device`, `source`, `language` and `step`; in the cart details a box "Visit" and the new entries of the history.
7. **Settings**: a box "Shopping carts" in the Shop Settings with the switch and the three periods (`GET`, `PUT …/settings`).
8. The permission `carts.read` hides the menu when missing.

## 6. Retail website

1. Make a random UUID once per browser cart (`crypto.randomUUID()`), keep it beside the cart in the browser, and drop it when an order was placed or the visitor signed in.
2. While the visitor is not signed in **and** the cookie choice allows `analytics`: after every change of the cart (add, remove, quantity, empty), send the whole cart to `POST /v1/store/cart/track` with `cartKey` and `consentId`. Wait about a second after the last change before sending, and ignore the answer: the call must never hold up the cart.
3. Send `cartKey` with `POST /v1/store/cart/merge` when a visitor signs in, and with `POST /v1/store/guest/checkout`.
4. Nothing is needed for signed-in customers to be recorded.
5. **The visit (since 2026-12-27).** The kind of device and the language need nothing: send `?locale=` as on every call. For the source: on the first page of a visit, **only while the cookie choice allows `analytics`**, keep the origin of `document.referrer` and the `utm_source`, `utm_medium`, `utm_campaign` of the address for the visit (session storage), and never without that yes. Send them as `visit` with `POST /v1/store/cart/track` (a visitor), or once with `POST /v1/store/cart/visit` together with `consentId` after the first product went into the cart (a customer).
6. **The checkout page was opened:** a visitor sends the unchanged cart with `visit: { "step": "checkout" }`, a customer `POST /v1/store/cart/visit` with `{ "step": "checkout" }`. This one needs no yes to analytics for a customer.
7. A visitor's `POST /v1/store/cart/preview` carries `cartKey` while analytics is allowed.
8. Every one of these calls is fire and forget: ignore the answer, never hold up the cart or the checkout.

## 7. Data and connections

`shoppingCarts` refers to `customers` (the account), `orders` (the order of the checkout), `products` and their pack sizes (by id; names and pictures are read when shown). It reads `newsletterSubscribers` for the marketing consent of a guest, and `cookieConsents` (through the cookie consent module) before it records a visitor.

## 8. Code map

<!-- docs:files src/modules/shopping-carts -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/shopping-carts/admin-shopping-carts.controller.ts` | Controller | The Shopping Carts module of the panel. |
| `src/modules/shopping-carts/shopping-cart-insights.spec.ts` | Unit tests | 10 tests |
| `src/modules/shopping-carts/shopping-cart-insights.ts` | Rules and helpers | What a cart record knows about the visit it came from, free of the database. |
| `src/modules/shopping-carts/shopping-cart-jobs.service.ts` | Service | Deletes the records of carts that are older than the shop keeps them. |
| `src/modules/shopping-carts/shopping-cart-rules.spec.ts` | Unit tests | 9 tests |
| `src/modules/shopping-carts/shopping-cart-rules.ts` | Rules and helpers | The rules of the Shopping Carts module, free of the database. |
| `src/modules/shopping-carts/shopping-cart-tracker.service.ts` | Service | Keeps the record of every cart for the Shopping Carts module. |
| `src/modules/shopping-carts/shopping-cart.schema.ts` | Schema | One pack size in the cart, as it was when the cart last changed. |
| `src/modules/shopping-carts/shopping-carts.module.ts` | Module | The Shopping Carts module of the panel. |
| `src/modules/shopping-carts/shopping-carts.service.ts` | Service | The Shopping Carts module of the panel. |
| `src/modules/shopping-carts/dto/shopping-cart.dto.ts` | Requests | Query parameters and request bodies of the Shopping Carts module. |

<!-- docs:end -->

<!-- docs:files src/modules/shopping-carts/dto -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/shopping-carts/dto/shopping-cart.dto.ts` | Requests | Query parameters and request bodies of the Shopping Carts module. |

<!-- docs:end -->
