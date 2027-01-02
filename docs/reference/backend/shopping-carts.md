# Shopping Carts (cart monitoring and analytics)

The Shopping Carts module of the admin panel shows every cart of the shop: of customers who are signed in, and of visitors who allow analytics. Each cart is recorded once, from its first product to its order: what is in it, what happened to it, whether it went to the checkout and whether it was paid. The lists All, Active, Abandoned and Converted are one list with a filter, and the figures are counted from the same records. Since 2026-12-27 a record also says what is known of the visit it came from (the kind of device, the language, where the visit came from, how far the cart came), and the figures count the carts by it.

| | |
| --- | --- |
| **Status** | Implemented in the API. On from the start (`enabled`). Reminder emails for abandoned carts (section 8): by hand at once, the automatic one off until the owner switches it on |
| **Since** | 2026-12-26; the analysis of the visit (section 1, "What is known of the visit") and the reminder emails (section 8) since 2026-12-27; since 2026-12-28 every yes to marketing emails in force allows a reminder (8.1); since 2026-12-30 a reminder that failed says why, one that could not be queued does not use up the stretch of its cart, and a run says why carts got none (8.3, 8.7); since the evening of 2026-12-30 the carts that are due are looked for every minute, and a run says whether the reminders are on, after how many hours, and why the other carts wait (8.3); since 2027-01-01 the carts that are due are looked for every 15 minutes (8.3) |
| **Code** | `src/modules/shopping-carts`; the email in `src/mail/templates/cart-reminder.templates.ts`; the words of the consent in `src/modules/marketing-consent/marketing-consent.ts`; the hooks in `src/modules/cart/cart.controller.ts`, `src/modules/cart/checkout-discount.controller.ts`, `src/modules/cart/cart.service.ts` and `src/modules/payments/payments.service.ts` |
| **Collection** | `shoppingCarts`; the periods are the key `shopping_carts` of `settings` |
| **Permissions** | `carts.read` (lists, one cart, figures, reading the periods and the reminder settings, the preview), `settings.manage` (changing the periods and the reminder settings, the test email), `carts.manage` (sending a reminder) |
| **Admin panel** | Not started ([prompt](../integration/prompts/admin-panel-carts-consent-discount-analytics.md)); the analysis of the visit: [prompt](../integration/prompts/admin-panel-cart-insights.md); the reminders: [prompt](../integration/prompts/admin-panel-cart-reminders.md) |
| **Retail website** | Not started: the cart of a visitor is recorded only once the website sends it ([prompt](../integration/prompts/retail-website-bill-consent-carts-payments.md)). The cart of a signed-in customer is recorded without any change of the website, with the kind of device and the language. Where a visit came from and the checkout step need the website: [prompt](../integration/prompts/retail-website-cart-insights.md). The page of the link of a reminder: [prompt](../integration/prompts/retail-website-cart-reminders.md); the renewed yes of that prompt is not needed any more ([prompt of 2026-12-28](../integration/prompts/retail-website-changes-2026-12-28.md)) |
| **Tests** | `test/shopping-carts.e2e-spec.ts`, `test/shopping-cart-insights.e2e-spec.ts`, `test/cart-reminders.e2e-spec.ts`, `src/modules/shopping-carts/shopping-cart-rules.spec.ts`, `src/modules/shopping-carts/shopping-cart-insights.spec.ts`, `src/modules/shopping-carts/shopping-cart-reminder-rules.spec.ts` |

The cart a customer orders from is described in [cart and checkout](cart-and-checkout.md); it is not changed by this module. Whether a visitor allows analytics is asked from [cookie consent](cookie-consent.md).

## 1. Rules

**One record per cart**

- The cart a customer orders from stays where it was: the collection `carts`, one per account, emptied when an order is paid, deleted after 90 days without a change. A visitor's cart stays in the browser. Checkout, payment and those rules are untouched.
- `shoppingCarts` is the **record** of a cart, and the single place the module reads. A record begins with the first product and ends with the paid order; the next product after that begins a new record. So a customer has one record per round of shopping, and at most one that is open.
- **No cart is recorded twice.** A unique index allows one open record per account and one per browser key; two requests at the same moment end in one record.
- Every record has a **Cart ID** for people, `CRT-` and eight letters and digits without 0, O, 1, I and L (`CRT-7K3M9QX2`).
- **Nothing about a person is copied into a record.** A customer is named by the id of the account, a guest by the order once there is one; name and email are read from there when a list is shown. A visitor who never reaches the checkout stays unnamed. The key of a browser is kept as its SHA-256 hash only. Of the visit, kinds are kept and never what they were read from: no `User-Agent` text, no IP address, no address of a page.

**The cart of a signed-in customer and the cookie choice (since 2026-12-31).** Before, the cart of a signed-in customer was recorded whatever the visitor had chosen in the cookie banner. Now the four calls that change the cart (`PUT /v1/store/cart/items/{variantId}`, `DELETE` of an item, `DELETE /v1/store/cart`, `POST /v1/store/cart/merge`) take the query parameter `consentId` (the id of the cookie choice, a UUID), and the record follows it:

| The website sends | The customer | The record |
| --- | --- | --- |
| a `consentId` whose choice allows analytics | anyone | recorded |
| a `consentId` whose choice does not allow analytics (or is unknown, or too old) | has said yes to marketing emails | recorded: the cart reminder the customer asked for needs it |
| the same | has not | **not recorded, and the open record of the account is deleted** |
| no `consentId` | anyone | recorded, as before 2026-12-31 |

The last row is there so that nothing changes before the website is updated. **A website that has a cookie banner has to send `consentId` with these four calls**; until it does, the privacy policy of 2026-12-31 (section 4.8) says more than the shop does. Finished records (converted, abandoned and closed) are not touched by a no; they go after their 90 days.

**What is recorded when**

| Event | What the record does | Entry of the history |
| --- | --- | --- |
| A signed-in customer changes the cart (`PUT`, `DELETE` of an item, `DELETE` of the cart, `POST …/merge`) | Takes the lines, their prices and the bill as they are now; `lastActivityAt` is now. The first product creates the record | `created`, then per pack size `added`, `removed`, `quantity_changed` (with the quantity before and after) |
| A visitor's cart is sent with `POST /v1/store/cart/track` | The same, under the browser key. Only with a yes to analytics. With a no (since 2026-12-31) the open record under that key is **deleted** and the answer is `{ tracked: false }` | the same |
| Looking at the cart, or sending it again unchanged | Nothing: no activity | none |
| A visitor signs in and the browser cart is taken over (`cartKey` with `POST /v1/store/cart/merge`) | The visitor's record becomes the customer's; when the customer has an open record already, the visitor's is deleted and the customer's goes on | `linked`, or `merged` |
| The checkout starts (an order waits for its payment) | Takes the lines and the bill of the order, and its number | `checkout_started` |
| The payment of the order is confirmed (Stripe's webhook, or the API asking Stripe) | Converted: `open` false, `convertedAt`, `convertedTotal` = what was paid | `converted` |
| Shopping goes on in a cart that was abandoned | `abandonedAt` is kept (the first time it was abandoned) | `reactivated` |
| The checkout page is opened with the cart (the website says so) | `checkoutViewedAt`, the first time. No activity | `checkout_viewed` |
| A discount code is tried (`PUT /v1/store/checkout/discount`; for a visitor `POST /v1/store/cart/preview` with `cartKey`) | `discount` = the code and `accepted` or `refused` with the reason. No activity | `discount_accepted`, `discount_refused` (with `code`, `reason`) |
| The customer takes the code off | `discount` is removed | `discount_removed` |
| The mail provider took a reminder email of the cart (section 8) | The reminder is `sent`. No activity | `reminder_sent` |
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
  - The 90 days are `retentionDays`; change the sentence with the setting. **Reminder emails are marketing** and need a yes that names them (§ 7 UWG): section 8.

## 4. API

**Admin panel**

<!-- docs:routes /v1/admin/shopping-carts -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/shopping-carts` | Admin: `carts.read` | The recorded carts, the last changed first |
| GET | `/v1/admin/shopping-carts/analytics` | Admin: `carts.read` | The figures of the carts created in a period |
| GET | `/v1/admin/shopping-carts/settings` | Admin: `carts.read` | The periods of the Shopping Carts module |
| PUT | `/v1/admin/shopping-carts/settings` | Admin: `settings.manage` | Change the periods of the Shopping Carts module |
| GET | `/v1/admin/shopping-carts/reminders/settings` | Admin: `carts.read` | The settings of the reminder emails of abandoned carts |
| PUT | `/v1/admin/shopping-carts/reminders/settings` | Admin: `settings.manage` | Change the settings of the reminder emails |
| POST | `/v1/admin/shopping-carts/reminders/preview` | Admin: `carts.read` | A look at the reminder email |
| POST | `/v1/admin/shopping-carts/reminders/test` | Admin: `settings.manage` | Send the reminder email as a test |
| GET | `/v1/admin/shopping-carts/{id}` | Admin: `carts.read` | One cart in full |
| POST | `/v1/admin/shopping-carts/{id}/reminder` | Admin: `carts.manage` | Send the reminder email of an abandoned cart |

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
  "reminders": { "count": 0, "last": null, "recovered": false, "items": [] },
  "reminder": { "allowed": false, "reason": "not_abandoned" }
}
```

Prices are the ones of the last change. A product or pack size that was deleted since has `name`, `sku` and `packSize` `null`. `history` is the oldest first; its `type` is one of `created`, `added`, `removed`, `quantity_changed`, `reactivated`, `linked`, `merged`, `checkout_started`, `converted`, and since 2026-12-27 `checkout_viewed`, `discount_accepted`, `discount_refused`, `discount_removed` (these three with `code`, a refusal with `reason`) and `out_of_stock` (with `product` and `quantity`), and `reminder_sent`. `reminders` and `reminder` are described in section 8.7; both are on every row of the list too (without `reminders.items`). Until 2026-12-27 `reminder.allowed` was true for any abandoned cart whose owner had the news switched on; since then the yes must name reminders (8.1).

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

The answer also carries `reminders`, the figures of the reminder emails (section 8.8), and `insights`: the same carts by what is known of their visit.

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

**`GET` and `PUT /v1/admin/shopping-carts/settings`** answer `{ shoppingCarts: { enabled, inactiveAfterMinutes, abandonedAfterHours, retentionDays, reminders } }`; `PUT` takes any part of the first four. `reminders` is read here and changed with its own form (section 8.6). `retentionDays × 24` must stay longer than `reminders.afterHours`.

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
| `CART_REMINDER_NOT_ALLOWED` | 409 | A reminder may not go to this cart; `details.reason` says why (section 8.7) |
| `CART_RECOVERY_LINK_INVALID` | 404 | The link of a reminder is not genuine, its time is up, or its record was deleted |
| `EMAIL_TEST_FAILED` | 503 | The mail provider did not take the test email of the reminder |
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
9. **The reminder emails**: section 8.10.

## 6. Retail website

1. Make a random UUID once per browser cart (`crypto.randomUUID()`), keep it beside the cart in the browser, and drop it when an order was placed or the visitor signed in.
2. While the visitor is not signed in **and** the cookie choice allows `analytics`: after every change of the cart (add, remove, quantity, empty), send the whole cart to `POST /v1/store/cart/track` with `cartKey` and `consentId`. Wait about a second after the last change before sending, and ignore the answer: the call must never hold up the cart.
3. Send `cartKey` with `POST /v1/store/cart/merge` when a visitor signs in, and with `POST /v1/store/guest/checkout`.
4. Nothing is needed for signed-in customers to be recorded.
5. **The visit (since 2026-12-27).** The kind of device and the language need nothing: send `?locale=` as on every call. For the source: on the first page of a visit, **only while the cookie choice allows `analytics`**, keep the origin of `document.referrer` and the `utm_source`, `utm_medium`, `utm_campaign` of the address for the visit (session storage), and never without that yes. Send them as `visit` with `POST /v1/store/cart/track` (a visitor), or once with `POST /v1/store/cart/visit` together with `consentId` after the first product went into the cart (a customer).
6. **The checkout page was opened:** a visitor sends the unchanged cart with `visit: { "step": "checkout" }`, a customer `POST /v1/store/cart/visit` with `{ "step": "checkout" }`. This one needs no yes to analytics for a customer.
7. A visitor's `POST /v1/store/cart/preview` carries `cartKey` while analytics is allowed.
8. Every one of these calls is fire and forget: ignore the answer, never hold up the cart or the checkout.
9. **The link of a reminder email**: section 8.11.

## 7. Data and connections

`shoppingCarts` refers to `customers` (the account), `orders` (the order of the checkout), `products` and their pack sizes (by id; names and pictures are read when shown). It reads `newsletterSubscribers` for the marketing consent of a guest, and `cookieConsents` (through the cookie consent module) before it records a visitor. For the reminders it reads the switch of the account and the subscription of the address (whether a yes is in force), queues its emails in `notifications` (type `cart_reminder`), and reads the catalogue for the prices of the moment.

## 8. Reminder emails of abandoned carts

Since 2026-12-27 the module sends a reminder email for a cart that was left behind: by itself after a period without a change, and by hand with the button **Send reminder** of an abandoned cart. The email shows the products of the cart at the prices of the moment it is sent, a button back to the cart and an unsubscribe link.

**A reminder is marketing.** It is advertising by email (§ 7 (2) Nr. 2 UWG) and rests on consent (Art. 6 (1) (a) GDPR). It goes only to an address that is known and for which **a yes to marketing emails is in force**. Whatever is not certain is a no. The exception for existing customers (§ 7 (3) UWG) is not used.

### 8.1 Who may be reminded

- **Every yes to marketing emails that is in force allows a reminder** (the owner's decision of 2026-12-28): the switch of an account that is on, or an address that is subscribed to the newsletter. It makes no difference which words the yes was given to, when it was given, or whether it was taken over from before 2026-12-26.
- **It does not depend on the cookie choice.** A reminder needs the yes to marketing emails and nothing of the cookie banner. (Whether the cart of a *visitor* is recorded at all depends on the yes to analytics; that is a rule of the recording, section 1.)
- The words beside the box are version **4** since 2027-01-02 (version 3 from 2026-12-28 until then), the owner's words, word for word (`MARKETING_CONSENT_WORDING`, shown by the shop from `marketingConsent` of `GET /v1/store/settings`):
  - English: "I agree to receive exclusive deals, special promotions and delicious recipes. I can unsubscribe at any time."
  - German: „Ich stimme zu, exklusive Angebote, Sonderaktionen und leckere Rezepte per E-Mail zu erhalten. Ich kann mich jederzeit abmelden.“
- **These words do not name reminders of a cart.** The owner decided that the yes to them covers the reminders; whether it does is for their legal adviser to confirm (8.9).
- **What was different from 2026-12-27 to 2026-12-28:** the words (version 2) named the reminders, and only a yes to them allowed one; a yes to version 1 ("news and offers") did not, and the cart then answered the reason `consent_without_reminders`. That reason no longer exists.
- **A record keeps the words its person saw.** A signed-in customer can still agree to the words of today in the account: `PATCH /v1/store/me/communication` with `{ "marketingOptIn": true, "marketingWordingVersion": 4 }`. The record takes the new words, time and place, and keeps what it said before under `earlier`. Without `marketingWordingVersion`, or with another number than the version in force, nothing changes. Nothing depends on it any more.
- `GET /v1/store/me` and the answer of `PATCH /v1/store/me/communication` still carry `communication.marketingCoversCartReminders`, for websites that read it; it now equals `marketingOptIn`.
- The panel still gets `coversCartReminders` (true for every record in force) and `earlier` per record in `GET /v1/admin/newsletter/consents`.

### 8.2 Who gets one

| Cart of | Address | Verified by | The yes |
| --- | --- | --- | --- |
| An account | The email of the account | The code of the sign-up (`emailVerifiedAt`); the account is active | The switch of the account is on |
| A guest whose cart went to the checkout | The email of the order | Not confirmed by a link since 2026-12-28: the address was typed at the checkout or into the newsletter form, and got the notice of its subscription | The address is subscribed to the newsletter |
| A guest who ordered with the address of an account | The email of the account | As for an account | As for an account |
| A visitor who never reached the checkout | none | | No reminder: nobody is known |
| A visitor who left on Stripe's payment page | none | | No reminder: nobody is known (`no_email`) |

No address is copied into the record of a cart: it is read from the account or the order at the moment of sending.

**A visitor and Stripe's page (in the API since 2026-12-28).** The second row needs an order that waits for its payment, which only the checkout of the shop itself makes (`POST /v1/store/guest/checkout`). With [Stripe's page](stripe-checkout.md) the address is typed on that page and the order is made when the payment is approved: until then the shop knows no address, and the box for marketing emails of the cart counts from the payment too. So the cart of a visitor who leaves there cannot be reminded, by hand or by itself, whatever was ticked. A customer who is signed in can: the cart is the one of the account. Whether a visitor who left on Stripe's page is to be reminded is a decision of the owner; nothing is built for it.

### 8.3 When a reminder goes

**The automatic reminder** (off until the owner switches it on):

- The cart is not paid for, holds something, and was not changed for `afterHours` (default 24). It need not count as abandoned in the lists: the two periods are separate settings.
- **One per stretch without a change.** A cart gets no second reminder, automatic or by hand, until it is changed again (`remindedAt` is later than `lastActivityAt`). A change begins the next stretch, which gets one reminder again after `afterHours`.
- **Never to a cart left long ago.** The reminder goes within 48 hours after it became due (`AUTOMATIC_WINDOW_HOURS`) and not later. So switching the reminders on, a server that was down, or a yes given days later mails no old cart.
- **The hours are the ones of the panel, read at every look**: `afterHours` of the reminder settings ("Send after"), nothing else. With 1 a reminder goes one hour after the last change of the cart. `abandonedAfterHours` of the periods is a different setting: it decides what the lists call abandoned, and with it when the button **Send reminder** works.
- A job looks for the carts that are due ten seconds after the start of the process and then **every 15 minutes** while it is up (the owner's decision of 2027-01-01: a reminder can leave up to a quarter of an hour after its hour; from 2026-12-30 until then the look came every minute), and with `POST /v1/jobs/run`. A look is one read of the settings and one query on an index. **While the process is not running, nothing is looked for**: a reminder then goes at the next run, as long as that is inside the 48 hours. On a host that stops an idle process this is what the cron job of [deployment](../architecture/deployment.md#4-scheduled-jobs) is for; without it a reminder leaves only when the next visitor starts the process.
- **Why the automatic reminder of a cart does not go while the button works for it**, the first that holds: the automatic reminder is switched off; `afterHours` is longer than the cart was left; a reminder went since the cart last changed, the one sent by hand included (one per stretch); the cart was left more than `afterHours` + 48 hours ago; nothing ran the look. The answer of a run names each of them.
- **What a run says** (`shoppingCarts.reminders` of `POST /v1/jobs/run`): `automatic` (true when the reminders are switched on and carts are recorded), `afterHours` (the hours it used), `due` (carts of a known person that were left for `afterHours` and have no reminder in this stretch), `queued` (emails handed to the queue), `refused`: the carts that were due and got none, counted by the reason, for example `{ "no_marketing_consent": 2 }`, and `waiting`: the other carts of a known person with something in them, counted by why their reminder is not due now: `not_yet` (changed within `afterHours`), `reminded` (a reminder went since the last change), `too_late` (left before the 48 hours). `waiting` is counted for this call only, not by the timer. The last look of the process is also in the reminder settings (`lastRun`, 8.6). The reasons are the ones of `reminder.reason` (8.7), and `not_queued` when the email could not be put into the queue. A cart without a yes stays due, and is counted again by every run, until the 48 hours are over. A run that had something due writes one line to the log ("Cart reminders: 3 due, 1 queued, none for no_marketing_consent: 2"), and not again while the next runs find the same.
- Nothing goes while the module records no carts (`enabled: false`): a record could be out of date.

**By hand:** `POST /v1/admin/shopping-carts/{id}/reminder` for a cart that is `abandoned` now. Not again within 24 hours after the last reminder of the cart (`MANUAL_GAP_HOURS`). It needs the permission `carts.manage`.

**A reminder that could not be queued** (the database refused the message, or the yes was withdrawn at that very moment) is kept as `failed` with the reason "The email could not be queued.", is not counted as queued, and gives the cart its stretch back: the next run, or the button, tries again. No email left, so none can leave twice. Until 2026-12-30 such a cart counted as reminded and as queued.

**Checked twice.** The address and its yes are read when the reminder is queued, and again by the queue at the moment the email leaves (`NotificationGateRegistry`). At that moment the email is held back for good (`skipped`, with the reason on the reminder) when the cart was paid for, was emptied, was changed since (shopping went on), or the yes is not in force any more. Unsubscribing also withdraws every reminder that still waits in the queue for the address (`cancelMarketingTo`).

### 8.4 The email

- The Radhe design of every email, with logo and tagline (`src/mail/templates/cart-reminder.templates.ts`), in the language of the account, or of the order for a guest.
- Subject and text come from the settings, per language. The subject is also the heading. The text is plain: line breaks are kept, no HTML.
- The products of the cart with picture, name and pack size ("Bhakhri Atta (1 kg)"), quantity, the price of one pack and the amount. **Prices are read from the catalogue when the email is written**, never from the record; a reduced product shows its regular price struck through. A product that cannot be ordered any more is left out; a quantity the stock does not cover is lowered to what there is; when nothing of the cart can be ordered, no reminder goes (`nothing_to_order`). The email reserves nothing and says so.
- The button **Back to my cart** (8.5), and the unsubscribe link of every marketing email (`/unsubscribe/{token}`, also as `List-Unsubscribe` header for the one-click button of mail programs). One sentence says why the reader gets the email.
- No tracking pixel and no counted links: opening and clicking are not recorded.

### 8.5 The link back to the cart

`{SHOP_URL}/cart/recover?token=…`. The token is the id of the record, the moment it stops working (30 days after the email) and an HMAC signature over both with `LINK_HMAC_SECRET`. It cannot be guessed, changed or prolonged, and it names nobody.

<!-- docs:routes /v1/store/cart-recovery -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/cart-recovery/{token}` | Public | The cart a reminder email leads back to |

<!-- docs:end -->

`GET /v1/store/cart-recovery/{token}`, public, 20 calls a minute:

```json
{ "recovery": { "status": "ready", "customerType": "guest", "signInRequired": false, "items": [ { "productId": "66f6…", "variantId": "66f7…", "quantity": 2 } ] } }
```

| Field | Means |
| --- | --- |
| `status` | `ready`; `ordered` when the cart was paid for meanwhile; `empty` when nothing is left in it |
| `customerType` | `registered` or `guest` |
| `signInRequired` | True for the cart of an account that is `ready`: the cart is in the account and shows after signing in |
| `items` | Only for the cart of a guest that is `ready`: the pack sizes and quantities to put into the cart of the browser. Prices and availability come from the cart preview, as always |

The answer holds no name, no address and, for an account, no product: whoever holds a forwarded link learns nothing about the customer. `404 CART_RECOVERY_LINK_INVALID` for a token that is not genuine, whose time is up, or whose record was deleted.

### 8.6 Settings, preview and test

`GET` and `PUT /v1/admin/shopping-carts/reminders/settings` answer

```json
{
  "reminders": {
    "automatic": false,
    "afterHours": 24,
    "subject": { "en": "You left something in your cart", "de": "Sie haben etwas in Ihrem Warenkorb gelassen" },
    "message": { "en": "The products below are still in your cart at Radhe. …", "de": "Die folgenden Produkte liegen noch in Ihrem Warenkorb bei Radhe. …" },
    "lastRun": { "at": "2026-12-30T17:05:10.000Z", "automatic": false, "afterHours": 24, "due": 0, "queued": 0, "refused": {} },
    "rules": { "automaticWindowHours": 48, "manualGapHours": 24, "linkDays": 30, "attributionDays": 7 },
    "consent": { "version": 4, "coversFromVersion": 1, "label": { "en": "Marketing emails", "de": "Marketing-E-Mails" }, "text": { "en": "I agree to receive exclusive deals, special promotions and delicious recipes. …", "de": "Ich stimme zu, exklusive Angebote, Sonderaktionen und leckere Rezepte per E-Mail zu erhalten. …" } }
  }
}
```

| Setting | Default | Range | Means |
| --- | --- | --- | --- |
| `automatic` | `false` | | On: the reminder goes by itself. Off: only by hand |
| `afterHours` | 24 | 1 to 720, shorter than `retentionDays` | Hours without a change after which the automatic reminder goes |
| `subject.en`, `subject.de` | see above | 1 to 150 characters | The subject and heading |
| `message.en`, `message.de` | see above | 1 to 2000 characters | The text above the products |

`PUT` takes any part, a single language included; what is left out stays. `lastRun` (since 2026-12-30) is only read: the last time this process looked for carts that are due, and what it found (`at`, and `automatic`, `afterHours`, `due`, `queued`, `refused` as in 8.3); null before the first look after a start. While the automatic reminder is on, an `at` that is more than a few minutes old says that nothing runs the look. **The message the shop starts with** names the shop "Radhe" since 2026-12-30; a stored message that is still the first text of before ("… in your cart at Radhe Foods. …"), word for word, reads as the text of today, and a message somebody wrote stays as written. `rules` and `consent` are fixed and only read; `coversFromVersion: 1` says that a yes to any version allows a reminder, and `label` is the heading above the box. The settings are part of the key `shopping_carts` of `settings` (`reminders`); `GET /v1/admin/shopping-carts/settings` shows them too, and its `PUT` leaves them alone.

`POST …/reminders/preview` with `{ "locale": "de", "subject": "…", "message": "…" }` answers `{ preview: { subject, html, text } }`: the email as a reader gets it, with up to three products of the shop in the place of a cart and the pictures inside the HTML (for an iframe). `subject` and `message` are optional: the texts of the form when sent, else the saved ones, so a change is seen before it is saved.

`POST …/reminders/test` takes the same and `to` (left out: the address of the admin who asks), sends that email at once with "[Test]" before the subject, and answers `{ test: { to, messageId } }`. Nothing is recorded, no cart is touched.

### 8.7 What the panel sees

A row of the list and the cart in full carry

```json
{
  "reminders": { "count": 1, "last": { "at": "2026-12-27T09:00:00.000Z", "kind": "automatic", "status": "sent", "sentAt": "2026-12-27T09:00:02.000Z" }, "recovered": false },
  "reminder": { "allowed": false, "reason": "reminded_recently" }
}
```

and the cart in full also `reminders.items`, the oldest first: `id`, `at`, `kind` (`automatic`, `manual`), `status`, `sentAt`, `reason`, `language`, `adminId` (who sent it by hand). The history gets an entry `reminder_sent` when the mail provider took the email.

| `status` of a reminder | Means |
| --- | --- |
| `queued` | Waits for the mail provider |
| `sent` | The provider took it |
| `failed` | The mail provider refused it for good, or did not take it at any of the attempts of the queue: `reason` is "The mail provider did not take the email: …" with what the provider said (up to 300 characters; since 2026-12-30). Or the email could not be queued: `reason` is "The email could not be queued." |
| `skipped` | Held back at the last moment; `reason` says why |

While the provider fails and the queue tries again (after 1, 5 and 30 minutes, 2 and 12 hours), the reminder stays `queued`; the message itself shows each attempt (`GET /v1/admin/notifications?type=cart_reminder`). A reminder that is `failed` or `skipped` after it was queued has used the stretch of its cart: none goes again until the cart changes.

| `reminder.reason` | Means |
| --- | --- |
| `recording_off` | The module records no carts |
| `not_abandoned` | The cart is paid for, empty, or not left long enough |
| `no_email` | Nobody is known for the cart |
| `email_not_verified` | The account has no confirmed address, or is blocked |
| `no_marketing_consent` | No yes to news by email is in force |
| `reminded_recently` | A reminder went within the last 24 hours |
| `nothing_to_order` | Only as the answer of sending: no product of the cart can be ordered any more |

`POST /v1/admin/shopping-carts/{id}/reminder` answers `201 { reminder: { id, at, kind, status, sentAt, reason, language } }`, or `409 CART_REMINDER_NOT_ALLOWED` with `details.reason`. The record keeps the newest 20 reminders of a cart.

### 8.8 Figures

`GET /v1/admin/shopping-carts/analytics` carries `reminders`:

```json
{
  "reminders": {
    "sent": 12, "queued": 0, "failed": 1, "skipped": 2,
    "cartsReminded": 11,
    "recoveredCarts": 3, "recoveredRevenue": 8100, "recoveryRate": 27.3,
    "byKind": {
      "automatic": { "sent": 10, "recoveredCarts": 2, "recoveredRevenue": 5400 },
      "manual": { "sent": 2, "recoveredCarts": 1, "recoveredRevenue": 2700 }
    },
    "attributionDays": 7
  }
}
```

- It counts the reminders that were **queued in the period**, whenever their carts were created (the other figures count the carts created in the period). `customerType` narrows it.
- **Recovered revenue counts once, and only after the payment was confirmed.** When the payment of an order converts its cart, the conversion looks for the last reminder the provider took within 7 days before it (`ATTRIBUTION_DAYS`) and writes it onto the record (`reminderRecovery`) in the same update that closes the cart. A cart converts once, so its payment is credited once, to one reminder; a second confirmation of the same payment changes nothing. An order that only waits for its payment recovers nothing.
- `recoveredRevenue` is what was paid for those carts (cents), credited to the period of the reminder. `recoveryRate` is `recoveredCarts` in percent of `cartsReminded`.
- This is a different figure from `recoveredRevenue` at the top of the answer, which counts every converted cart that had been abandoned, reminded or not.
- **Limits.** A guest who comes back in another browser fills a new cart there: its payment converts the new record, and the old one, which holds the reminder, stays abandoned and is not credited. The figure is therefore a lower bound for guests. Records are deleted after `retentionDays`, so older periods hold fewer reminders than there were.

### 8.9 Privacy and law, as built

Not legal advice; for the owner to check with their adviser.

- **Consent:** only with a yes to marketing emails in force, proven in `marketingConsents` with the words, the time, the IP address and the browser, and how the yes was given (Art. 7 (1) GDPR). **Two points for the adviser, both the owner's decisions of 2026-12-28:** the words of the box do not name reminders of a cart, and a yes given without a sign-in is no longer confirmed by a link ([newsletter](newsletter.md#1-the-law-behind-it)). Withdrawal is as easy as the yes: the link of every reminder, the switch of the account (Art. 7 (3) GDPR), and it counts at once, for what waits in the queue too.
- **No profile beyond the cart:** the reminder uses the cart the shop keeps anyway and the address the customer gave. Nothing new is collected, no opening or click is recorded.
- **The record of a cart** says when a reminder went and how it ended, not to whom. It is deleted with the record (`retentionDays`) and with a closed account.
- **Sentences for the privacy policy**, for the owner to check and place under the newsletter:
  - English: "If you have agreed to receive our emails, we may also remind you by email of products you left in your cart. For this we use your email address and the contents of your cart. The legal basis is your consent (Art. 6 (1) (a) GDPR, § 7 (2) Nr. 2 UWG). You can withdraw it at any time with the unsubscribe link in every email or in your account; we then send no further reminders."
  - German: "Wenn Sie dem Erhalt unserer E-Mails zugestimmt haben, erinnern wir Sie gegebenenfalls auch per E-Mail an Produkte, die Sie in Ihrem Warenkorb gelassen haben. Dafür verwenden wir Ihre E-Mail-Adresse und den Inhalt Ihres Warenkorbs. Rechtsgrundlage ist Ihre Einwilligung (Art. 6 Abs. 1 Buchst. a DSGVO, § 7 Abs. 2 Nr. 2 UWG). Sie können die Einwilligung jederzeit über den Abmeldelink in jeder E-Mail oder in Ihrem Kundenkonto widerrufen; wir senden Ihnen dann keine weiteren Erinnerungen."
- **Going live:** the texts of the box on the website must be the ones of the API (version 4 since 2027-01-02) before the automatic reminder is switched on. Everybody whose yes is in force can be reminded, the customers who agreed before 2026-12-28 included.

### 8.10 Admin panel

1. **Cart Analytics** gets a section **Abandoned Cart Reminders** with: the switch for the automatic reminder, the hours, subject and text in English and German, a **Preview** (the HTML of `…/reminders/preview` in an iframe, per language, with the unsaved texts), a **Send test email** field, and a **Save** button. Show the fixed rules as help text (`rules`) and the words of the consent (`consent.label`, `consent.text`).
2. Tiles for the figures of `reminders` in Cart Analytics: sent, carts reminded, recovered carts, recovered revenue, recovery rate; automatic against by hand.
3. A button **Send reminder** on an abandoned cart, in the list and in the cart details: enabled when `reminder.allowed`, else disabled with the reason as a hint. After sending, show the status of the answer and reload the cart.
4. In the cart details a box "Reminders" (`reminders.items`) and the history entry `reminder_sent`; in the list a small mark when `reminders.count > 0` and "Recovered by reminder" when `reminders.recovered`.
5. Permissions: `carts.read` reads, `settings.manage` saves the settings and sends the test, `carts.manage` sends a reminder.

### 8.11 Retail website

1. A page **`/cart/recover`**: read `token` from the address, call `GET /v1/store/cart-recovery/{token}`, then: `ready` and `signInRequired` → send to the sign-in and from there to the cart; `ready` for a guest → put `items` into the cart of the browser (replace it only when it is empty, else add what is missing), then open the cart; `ordered` → "You have already ordered this cart"; `empty` → the empty cart; `404` → "This link is not valid any more", with a link to the shop.
2. **The words of the box** for news by email come from `marketingConsent` of `GET /v1/store/settings` wherever the box is shown (sign-up, checkout, footer, account). Never type them into the website.
3. **No renewed yes any more (2026-12-28):** `marketingCoversCartReminders` is true whenever `marketingOptIn` is, so the box "agree to the words of today" in the account has nothing to ask for. A website that built it shows nothing, without a change; one that did not build it leaves it out.
4. The unsubscribe page stays as it is: the link of a reminder is the one of every marketing email.


## 9. Code map

<!-- docs:files src/modules/shopping-carts -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/shopping-carts/admin-shopping-carts.controller.ts` | Controller | The Shopping Carts module of the panel. |
| `src/modules/shopping-carts/shopping-cart-insights.spec.ts` | Unit tests | 10 tests |
| `src/modules/shopping-carts/shopping-cart-insights.ts` | Rules and helpers | What a cart record knows about the visit it came from, free of the database. |
| `src/modules/shopping-carts/shopping-cart-jobs.service.ts` | Service | Deletes the records of carts that are older than the shop keeps them, once a day, and sends the reminders of abandoned carts that are due, every 15 minutes, while the process is up; both whenever `POST /v1/jobs/run` is called. |
| `src/modules/shopping-carts/shopping-cart-jobs.spec.ts` | Unit tests | 4 tests |
| `src/modules/shopping-carts/shopping-cart-reminder-rules.spec.ts` | Unit tests | 15 tests |
| `src/modules/shopping-carts/shopping-cart-reminder-rules.ts` | Rules and helpers | The rules of the reminder email of a cart, free of the database. |
| `src/modules/shopping-carts/shopping-cart-reminders.service.ts` | Service | The reminder emails of abandoned carts. |
| `src/modules/shopping-carts/shopping-cart-rules.spec.ts` | Unit tests | 9 tests |
| `src/modules/shopping-carts/shopping-cart-rules.ts` | Rules and helpers | The rules of the Shopping Carts module, free of the database. |
| `src/modules/shopping-carts/shopping-cart-tracker.service.ts` | Service | Keeps the record of every cart for the Shopping Carts module. |
| `src/modules/shopping-carts/shopping-cart.schema.ts` | Schema | One pack size in the cart, as it was when the cart last changed. |
| `src/modules/shopping-carts/shopping-carts.module.ts` | Module | The Shopping Carts module of the panel. |
| `src/modules/shopping-carts/shopping-carts.service.ts` | Service | The Shopping Carts module of the panel. |
| `src/modules/shopping-carts/store-cart-recovery.controller.ts` | Controller | The link of a reminder email. |
| `src/modules/shopping-carts/dto/shopping-cart.dto.ts` | Requests | Query parameters and request bodies of the Shopping Carts module. |

<!-- docs:end -->

<!-- docs:files src/modules/shopping-carts/dto -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/shopping-carts/dto/shopping-cart.dto.ts` | Requests | Query parameters and request bodies of the Shopping Carts module. |

<!-- docs:end -->
