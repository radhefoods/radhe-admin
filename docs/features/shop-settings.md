# Shop settings

**Status:** Implemented
**API reference:** section 5 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) (and sections 31, 32 and 34 for three of the tabs) · backend rules: the specifications named with each tab below; for Footer Settings [`reference/backend/footer.md`](../reference/backend/footer.md)

The business rules of the shop that an admin sets without a developer: who the seller is, what delivery costs, how prices come about, what an order costs the shop, until when customers can cancel or return, how long a payment page stays open, and what the footer of the shop shows. Each section is its own page with its own form and its own save button, because every `PUT` of the API replaces one group. A saved rule applies at once.

This document covers the frame, Company, Orders and returns, Payments and Footer Settings in full. Shipping rules, Delivery fee, Pricing & supplier and Order costs get one paragraph each and are documented in their own files. The last tab, **Email testing, is temporary** and has a part of its own below, with how to remove it.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings` | `src/app/(panel)/settings/page.tsx` | `SettingsIndex` | Nothing: it redirects to the first tab the admin may open |
| `/settings/company` | `src/app/(panel)/settings/(shop)/company/page.tsx` | `CompanySection` | The seller on invoices and in emails |
| `/settings/shipping` | `…/(shop)/shipping/page.tsx` | `ShippingSection` | The rules of delivery by the box, with a calculator |
| `/settings/delivery-fee` | `…/(shop)/delivery-fee/page.tsx` | `DeliveryFeeSection` | The flat delivery fee in tiers |
| `/settings/pricing` | `…/(shop)/pricing/page.tsx` | `PricingSection` | The price rule, the safety buffer, the brand list |
| `/settings/order-costs` | `…/(shop)/order-costs/page.tsx` | `OrderCostsSection` | What one order costs the shop |
| `/settings/orders` | `…/(shop)/orders/page.tsx` | `OrdersSection` | Cancellation rule, delivery method and estimate, return and report windows |
| `/settings/payments` | `…/(shop)/payments/page.tsx` | `PaymentsSection` | Connected services, minutes of the payment page, the box "Payment methods" (read only) |
| `/settings/footer` | `…/(shop)/footer/page.tsx` | `FooterSection` | The social media links, and the company and contact information of the shop's footer |
| `/settings/cookie-consent` | `…/(shop)/cookie-consent/page.tsx` | `CookieConsentSection` | What the cookie banner asks, its version, how visitors decided, the records of a consent ID |
| `/settings/shopping-carts` | `…/(shop)/shopping-carts/page.tsx` | `ShoppingCartsSection` | Whether carts are recorded, and the periods that make a cart inactive, abandoned and deleted |
| `/settings/email-testing` | `…/(shop)/email-testing/page.tsx` | `EmailTestingSection` | **Temporary.** Preview and send a test of any email of the shop, in the design in use or in one of twenty others |

All tabs share `src/app/(panel)/settings/(shop)/layout.tsx`, which renders `SettingsFrame`. Legal texts, Team and Roles sit in the same navigation group but are pages of their own: [`legal-texts.md`](legal-texts.md), [`team-and-roles.md`](team-and-roles.md).

## Permissions

The tabs and what opens each (`SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx`), in the order they are shown:

| Tab | To see | To save |
| --- | ------ | ------- |
| Company | `settings.read` | `settings.manage` |
| Shipping rules | `settings.read` | `settings.manage` |
| Delivery fee | `settings.read` | `settings.manage` |
| Pricing & supplier | `catalog.read` | `catalog.manage` |
| Order costs | `finance.read` | `finance.manage` |
| Orders and returns | `settings.read` | `settings.manage` |
| Payments | `settings.read` | `settings.manage` |
| Footer Settings | `settings.read` | `settings.manage` |
| Cookie consent | `settings.read` (the figures also `analytics.read`) | `settings.manage` |
| Shopping carts | `carts.read` | `settings.manage` |
| Email testing (temporary) | `settings.manage` | Nothing is saved; previewing and sending need `settings.manage` too |

- The navigation entry "Shop settings" is shown with `settings.read`, `catalog.read`, `finance.read` or `carts.read` (`orWith` in `src/components/shell/nav.ts`).
- A tab is drawn only with its permission. An admin who may open none sees the permission notice for `settings.read`. An address whose tab the role does not include shows the notice for that tab's permission.
- `GET /v1/admin/settings` is asked only with `settings.read`. Pricing & supplier and Order costs load their own documents.
- Without the manage permission the fields are locked (`LockableFields`), the footer says "Your role can read the settings, not change them." and the save button stays visible and disabled with a hint.
- Two extras inside tabs: the weight warnings of Shipping rules need `catalog.read`; the pricing tab shows a link to the order costs with `finance.read`.

See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### The frame

One header ("Shop settings"), the tabs as links, and a warning that stays on every `settings.read` tab while `company.missingForInvoices` is not empty: "Invoices cannot be issued yet", naming what is missing, with a link to the company details. The Company tab carries a dot while it is incomplete. Every form follows the saved values when another admin saves and nothing was typed here (`useFollowSaved`), and keeps what was typed otherwise.

### Company

One form: company name, 1 to 5 address lines (add and remove), email, phone, website, VAT id, tax number, commercial register, logo address, footer of the invoice. Next to it "As customers read it" previews the seller as the form stands, including the logo loaded from the typed address. Saving sends the whole group. A changed form asks before the page is left.

### Orders and returns

Three cards, three endpoints, three save buttons:

1. **Cancellation by customers.** One of "While the order is confirmed", "Until the order is dispatched", "Never", each with its explanation (`CANCELLATION_RULES`).
2. **Delivery.** The method every new order gets (`radhe_delivery`, `dhl` or `hermes`; customers never choose) and the delivery estimate in words, in English and German. Orders that exist keep their method.
3. **Returns and problem reports.** The return window and the days to report a problem, both in days after delivery. 0 switches the function off, and the card warns about it.

### Payments

- **Connected services** (read only, from `settings.integrations`): Online payment (Stripe) and WhatsApp, each On or Off with what that means. They are set on the server, not in the panel.
- **Payments**: how many minutes a Stripe payment page stays open.
- **Payment methods** (read only, built on 2026-12-25; brief: `docs/integration/prompts/admin-panel-payment-methods.md` in `radhe-api`; the rules are in [`reference/backend/payments-and-refunds.md`](../reference/backend/payments-and-refunds.md), sections 1 and 5). The box reads `GET /v1/admin/payment-methods` by itself and shows:
  - the ways of paying in the order of `methods`, each with its English name, the German name under it when it differs, and for cards the networks of `brands` ("Visa, Mastercard, American Express"; a network the panel has no name for as the API names it). A wallet (`kind: "wallet"`) carries "Shown to customers whose device has it"; Link (since 2026-12-26), the wallet of Stripe itself, carries "Shown to customers who saved their card with Link". The panel draws no mark for any way of paying;
  - `source: "stripe"`: the badge "Read from Stripe" with the time of `checkedAt` in the header;
  - `source: "fallback"`: the warning "Stripe could not be asked": the shop names cards and PayPal meanwhile, and this happens when no Stripe keys are set on the server or the key of the API may not read payment method configurations. The time of `checkedAt` stands in the warning as "Last tried";
  - `excluded`, when not empty: "Switched on at Stripe, not offered by the shop:" with the names as Stripe has them (`amazon_pay`);
  - one sentence under the list: a way of paying is switched on or off in the Stripe Dashboard (Settings > Payments > Payment methods), not here, and the shop follows within about ten minutes.

  The box has no switch, no field and no button, and sends nothing. When the call fails (an API from before 2026-12-25 answers `404`), the box says "The payment methods could not be loaded" with "Try again"; the payment setting above it stays usable.

### Cookie consent and Shopping carts

Two tabs built on 2026-12-26, each documented in its own file: [cookie consent](cookie-consent.md) (API section 46) and the periods of the [shopping carts](shopping-carts.md) (API section 47). Both follow Footer Settings in the row of tabs.

### Footer Settings

What the footer of the shop shows about the company, built on 2026-12-20 (brief: `docs/integration/prompts/admin-panel-homepage-layout-and-footer.md` in `radhe-api`). The tab reads `footer` and `company` from `GET /settings` and saves with `PUT /settings/footer`. Every part of that body is optional and a part that is left out stays, so each card sends only its own part. The answer is `{ footer, company }`, and both are put into the cached settings.

**Card "Social media links".** The list `footer.socialLinks` in display order, as a sortable list like the sections of the homepage.

| Part of a row | What it is |
| ------------- | ---------- |
| Site | Instagram, Facebook, X (Twitter), Reddit or YouTube (`NETWORK_LABEL`); each site once at most. YouTube is the fifth site since 2026-12-24. The API has no default link for it: it is in the list only after an admin adds it. |
| Address | The `https://` address, as a link that opens in a new tab. |
| Switch "Active" | `isActive`. "Only active links are shown on the website." |
| Menu | "Edit", "Move up", "Move down", "Remove". |

- **Add link** opens a dialog with the site, the address and the switch "Active" (on). It offers only the sites that are not in the list; with all five in the list the button is disabled with a hint. A new link goes last.
- **Edit** opens the same dialog with the site fixed.
- **Remove** asks first (`ConfirmDialog`), naming the address.
- **Order:** drag a row by its handle (pointer, touch, or Space and the arrow keys), or "Move up"/"Move down".
- **Every change sends the whole list**: `{ "socialLinks": [ { network, url, isActive } ] }`. The list follows at once and is put back when the API refuses. While a save is on its way, the switches, the menus and the handles wait.
- Without a link the card says that the footer shows no row of buttons.

**Card "Company and contact information".** One form with one save button: company name, email address, phone number, 1 to 5 address lines ("street, postcode and city, without the country"), and under "Opening times" the opening days and the opening hours, each in English and German.

- The four company fields are filled from `company.name`, `company.email`, `company.phone` and `company.addressLines`, the opening times from `footer.openingDays` and `footer.openingHours`.
- **The four company fields are the company details themselves, not a copy.** The card says so: "These are your company details. They are also printed on new invoices and shown in emails." After a save the Company tab shows the same values, because both read the same cached `company`. The other company fields (website, VAT id, tax number, register, logo, invoice footer) are not sent and stay.
- Save sends `{ company: { name, email, phone, addressLines }, openingDays, openingHours }` (`toContactInput`). An emptied phone number is `null`. An opening text with both languages empty is `null`; German is left out while it is empty (the shop falls back to English). The links are not sent.
- The warning "Invoices cannot be issued yet" of the frame follows the `company` of the answer.

Without `settings.manage` both cards are read only: the switches are disabled, the handles and menus are not drawn, and "Add link" and the save button stay visible, disabled, with a hint.

The Company tab is unchanged.

### The other tabs

**Shipping rules.** Delivery priced by the boxes an order needs: a switch "Box-based shipping", the goods value per free box (or no free delivery by order value), the maximum weight of a box, the fee per paid box in tiers, the weight of a pack sold by the piece, and a calculator that asks the API for the delivery of a made-up order. The group belongs to `GET /settings` and is saved with `PUT /settings/shipping`. See [`shipping.md`](shipping.md).

**Delivery fee.** The flat fee by the value of the goods (VAT included), in 1 to 10 tiers, with a preview of what customers pay. While box-based shipping is on, a notice says these tiers are not charged; they stay saved and apply again when it is switched off. See [`shipping.md`](shipping.md).

**Pricing & supplier.** The price rule of the shop (fulfilment and margin, each a share of the result) with a worked example, the safety buffer of the supplier's stock, the check before a product is activated, and the brand list that maps the supplier's prefixes to brands. Changing the rule is confirmed because prices are calculated again at once. It reads and writes `/v1/admin/supply/settings`. See [`pricing-and-supplier.md`](pricing-and-supplier.md).

**Order costs.** Delivery cost (what the delivery service is paid, VAT included) with the VAT rate of the delivery service, packaging cost and other costs of one order, and the estimate of the payment fee (a percentage plus an amount per payment), all without VAT except the delivery cost; the profit of an order is worked out with them. It reads and writes `/v1/admin/finance/settings`. See [`order-costs-and-profit.md`](order-costs-and-profit.md).

**Email senders and signature: moved.** Until 25 December 2026 a tab of the shop settings held the senders and the signature of the email composer. They are the tab "Email Settings" of the Emails page now (Communication → Emails, `/communication/emails?tab=settings`); the old address `/settings/email-senders` redirects there. The setting and its two calls did not change. Documented in [`email-composer.md`](email-composer.md).

### Email testing (temporary)

**Temporary: for choosing the design of the emails.** The backend's rules are in [`reference/backend/email-testing.md`](../reference/backend/email-testing.md), the calls in section 37 of the API reference. Built on 2026-12-09; it is removed when the design is chosen (see "How to remove it" below).

The tab is listed last and only with `settings.manage`, because it sends emails; without it the address shows the permission notice and nothing is asked of the API. The section loads `GET /email-testing/options` by itself and is one page with two cards:

- **The form.** *Email type*: the emails of the shop under the headings of their groups (Account, Orders, Payments, Returns, Problem reports, Withdrawals, Back in stock, News, Wholesale), as the API lists them (28 in the mock, with the two emails about a declaration of withdrawal since 2026-12-24); the order confirmation is chosen first. *Design*: "Current design" first, then `01` to `20` as "07 · Soft Pill", with the design's one sentence under the field. *Language*: only the languages the chosen email exists in; four emails exist in English only, and choosing one takes the language back to English. *Recipient*: needed for sending only.
- **"Preview"** asks `POST /email-testing/preview` and shows the subject above the email. The email is put into an `iframe` by `srcdoc` with `sandbox=""`: no script runs in it, no form is sent, and it cannot reach the panel. **The panel styles nothing of the email**; it only takes the targets off the links (`withoutLinkTargets`, as the preview of an announcement does), so that a click does not try to load the shop into the frame. Two widths: "Wide, 640 px" and "Narrow, 390 px". When the choices change after a preview, a line says that the preview is no longer the one chosen; a preview is asked for only by the button (60 a minute).
- **"Send test email"** checks the address and asks `POST /email-testing/send`. The API answers `200` in both cases and `status` says which:

| Answer | What the page shows |
| ------ | ------------------- |
| `status: "sent"` | "Sent to `<to>`." with the subject, the email service (`provider`) and the message id when the service gave one, and "The email service has taken the email. Look into the mailbox, and into its spam folder." |
| `status: "failed"` | "Not sent." with `error.message` in the words of the email service, and "Try again" when `error.retryable` |
| `400 VALIDATION_FAILED` | The message at its field |
| `403` | The permission notice of the panel |
| `429 RATE_LIMITED` | "Too many test emails. Try again in a minute." (ten a minute); for a preview "Too many previews. Try again in a minute." |

- While `provider` of the options is `console`, a notice stands above the buttons: "This server prints emails to its log and delivers none."
- One paragraph says what a test email is: sample data of a customer who does not exist; no order, payment, stock change or message to a customer; the products shown are products of the shop where it has some with a picture; no invoice or quotation attachment.

Nothing is stored: there is no history of test emails, and no call that changes the design in use (choosing one is a change of the backend).

**How to remove it.** Everything of the feature is in places of its own, so that removing it is deleting:

1. the folder `src/features/email-testing/` (view, queries, types, test);
2. the page `src/app/(panel)/settings/(shop)/email-testing/`;
3. `settingsEmailTesting` in `src/lib/routes.ts`;
4. its entry at the end of `SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx`, the half sentence about it in the comment above, and its address in the list of tabs in `src/features/settings/settings-flows.test.tsx`;
5. `src/lib/api/endpoints/email-testing.ts` and its two lines in `src/lib/api/admin-api.ts`;
6. `mocks/modules/email-testing.ts` and its two lines in `mocks/app.ts`;
7. the rows and parts that name it in this document, in `docs/api/endpoints.md`, `docs/development/mock-api.md` and `docs/README.md`, and the copy `docs/reference/backend/email-testing.md` with its row in `docs/reference/backend/README.md`.

Marked `Temporary (37)` in every one of these files; a search for that finds them. The new status kind `emailDelivery` and everything about `delivery` stay: they belong to [notifications](notifications.md).

## Configurable business rules

| Business rule | Where it is set | Endpoint |
| ------------- | --------------- | -------- |
| Seller on invoices and in emails (name, address, contact, VAT id or tax number, register, logo, invoice footer) | Company | `PUT /v1/admin/settings/company` |
| Until when a customer can cancel a paid order | Orders and returns, "Cancellation by customers" | `PUT /v1/admin/settings/order-policy` |
| Delivery method of every new order | Orders and returns, "Delivery" | `PUT /v1/admin/settings/delivery` |
| Delivery estimate shown at checkout and in emails (English, German) | Orders and returns, "Delivery" | `PUT /v1/admin/settings/delivery` |
| Return window in days after delivery (0 = off) | Orders and returns, "Returns and problem reports" | `PUT /v1/admin/settings/return-policy` |
| Days to report a problem after delivery (0 = off) | Orders and returns, "Returns and problem reports" | `PUT /v1/admin/settings/return-policy` |
| Minutes a payment page stays open | Payments | `PUT /v1/admin/settings/payments` |
| Social media links of the shop's footer: which sites, their addresses, their order, which are shown | Footer Settings, "Social media links" | `PUT /v1/admin/settings/footer` (`socialLinks`) |
| Opening days and opening hours in the shop's footer (English, German) | Footer Settings, "Company and contact information" | `PUT /v1/admin/settings/footer` (`openingDays`, `openingHours`) |
| Company name, email address, phone number and address, as the footer, invoices and emails name them | Footer Settings, "Company and contact information", or Company | `PUT /v1/admin/settings/footer` (`company`), `PUT /v1/admin/settings/company` |
| Flat delivery fee by goods value | Delivery fee | `PUT /v1/admin/settings/delivery-fee` |
| Box-based shipping on or off, free box threshold, maximum weight per box, fee per paid box, weight of a pack sold by the piece | Shipping rules | `PUT /v1/admin/settings/shipping` |
| Price rule (fulfilment, margin), safety buffer, check before activation, brand list | Pricing & supplier | `PUT /v1/admin/supply/settings` |
| Delivery, packaging and other costs per order, payment fee estimate | Order costs | `PUT /v1/admin/finance/settings` |
| Stripe keys, WhatsApp credentials | Not in the panel: on the server; shown under Payments | none |
| Which ways of paying the shop offers (cards, Apple Pay, Google Pay, PayPal, Klarna) | Not in the panel: in the Stripe Dashboard (Settings > Payments > Payment methods); shown under Payments | none (`GET /v1/admin/payment-methods` reads) |

Rules set elsewhere in the panel (the price rule of a category or pack size, discount codes, reward rules, legal texts, roles) are in the documents of those features.

## Rules and calculations

Checked before sending:

| Field | Rule |
| ----- | ---- |
| Company name | Required, 120 characters |
| Address | 1 to 5 lines, each at most 120 characters; empty lines are dropped |
| Email | Required, an email address |
| Phone, tax number | 40 characters |
| Website | Optional, an `http` or `https` address |
| VAT id | Optional; spaces, dots and hyphens are removed and letters made upper-case, then two letters and 2 to 13 letters or digits |
| Commercial register | 160 characters |
| Logo | Optional, an `https` address (a link, not an upload) |
| Invoice footer | 1,000 characters |
| Delivery estimate | Both languages required, 1 to 120 characters each |
| Return window, problem report window | Whole days, 0 to 365 |
| Payment page | Whole minutes, 30 to 1440 |
| Address of a social media link | Required; begins with `https://`, no spaces, at most 2,000 characters (`linkSchema`) |
| Site of a social media link | `instagram`, `facebook`, `x`, `reddit` or `youtube` (`SOCIAL_NETWORKS`), each once, so five links at most: the dialog offers only the free ones |
| Footer: company name, email, address | The rules of the Company tab (`companySchema`): name required and at most 120 characters, an email address, 1 to 5 lines of at most 120 characters |
| Footer: phone number | Optional, 40 characters; empty is sent as `null` |
| Opening days, opening hours | Each language at most 120 characters. Both empty: none stated. German without English is refused |

Whether invoices can be issued (`missingForInvoices`: the name, the address, the email, a VAT id or a tax number) is decided by the API; the panel only names what is missing. Money in the other tabs is whole cents, weights whole grams: [`business-logic/money-vat-and-units.md`](../business-logic/money-vat-and-units.md).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/settings` | Every `settings.read` tab, the frame's warning | `api.settings.get` |
| `PUT /v1/admin/settings/company` | Company | `api.settings.putCompany` |
| `PUT /v1/admin/settings/order-policy` | Cancellation rule | `api.settings.putOrderPolicy` |
| `PUT /v1/admin/settings/delivery` | Method and estimate | `api.settings.putDelivery` |
| `PUT /v1/admin/settings/return-policy` | Both windows, in one body | `api.settings.putReturnPolicy` |
| `PUT /v1/admin/settings/payments` | Minutes of the payment page | `api.settings.putPayments` |
| `GET /v1/admin/payment-methods` (section 11) | The box "Payment methods" | `api.paymentMethods.get` (`src/lib/api/endpoints/orders.ts`) |
| `PUT /v1/admin/settings/delivery-fee` | Flat fee tiers | `api.settings.putDeliveryFee` |
| `PUT /v1/admin/settings/shipping` | Box rules | `api.settings.putShipping` |
| `PUT /v1/admin/settings/footer` | Footer Settings: the links (`{ socialLinks }`), or the company fields and opening times (`{ company, openingDays, openingHours }`) | `api.settings.putFooter` |

Email testing (temporary) calls `GET /v1/admin/email-testing/options`, `POST …/preview` and `POST …/send` (`api.emailTesting.options`, `preview`, `send`); its query key is local to its folder.

Query keys: `queryKeys.settings`, and `queryKeys.paymentMethods` for the box "Payment methods" (`usePaymentMethods`, asked with `settings.read`; no save touches it). Every save puts the answered group into the cached settings and invalidates the key (`useSaveGroup` in `queries.ts`). The footer answers two groups, `footer` and `company`, and both are put there (`useSaveFooterContact`); the links are saved optimistically (`useSaveSocialLinks`: the cached list follows at once and is put back on a failure). Errors: a field the API names is shown at that field (address lines are mapped from `addressLines.1`, or `company.addressLines.1` on the footer tab, to the form's rows; a link from `socialLinks.2.url` to the address field of the dialog, when it is the link in the dialog); anything else in the card's `FormError`. A refused switch, move or removal of a link is a toast. A load failure shows "The settings could not be loaded" with the request id and "Try again".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/settings-frame.tsx` | `SettingsFrame`, `SETTINGS_SECTIONS`, `firstSettingsSection`, `missingForInvoicesText`, `useCurrentSettings` |
| `src/features/settings/settings-index.tsx` | The redirect of `/settings` |
| `src/features/settings/settings-card.tsx` | `SettingsFormCard`, `SettingRow`, `LockableFields` |
| `src/features/settings/company-section.tsx` | Company form and preview |
| `src/features/settings/orders-section.tsx` | The three cards of Orders and returns |
| `src/features/settings/payments-section.tsx` | Connected services, payment page |
| `src/features/settings/payment-methods-card.tsx` | `PaymentMethodsCard`: the read-only box "Payment methods" |
| `src/features/payments/payment-method.ts` | `cardBrandLabel` (and `paymentMethodLabel` of the order page) |
| `src/features/settings/footer-section.tsx` | Footer Settings: the list of links with its dialog, the contact form |
| `src/features/settings/footer-schema.ts` | The rules of the footer: `linkSchema`, `contactSchema`, `toContactInput`, the list helpers (`withLink`, `withoutLink`, `inOrder`, `freeNetworks`), `NETWORK_LABEL` |
| `src/features/settings/shipping-section.tsx`, `delivery-fee-section.tsx`, `delivery-fee.ts`, `pricing-section.tsx`, `order-costs-section.tsx` | The other tabs (documented elsewhere) |
| `src/features/settings/queries.ts` | `useSettings`, the save mutations, `useFollowSaved` |
| `src/features/email-testing/` (`email-testing-section.tsx`, `queries.ts`, `types.ts`, `email-testing-flows.test.tsx`), `src/lib/api/endpoints/email-testing.ts`, `mocks/modules/email-testing.ts` | Email testing, temporary: everything of it |
| `src/lib/api/endpoints/shop.ts` (`settingsApi`), `src/lib/api/types/settings.ts` | Endpoint functions and types |
| `src/features/settings/settings-flows.test.tsx`, `shipping-flows.test.tsx`, `footer-flows.test.tsx`, `delivery-fee.test.ts` | Component and unit tests |
| `e2e/shipping.spec.ts`, `e2e/accessibility.spec.ts` (also `/settings/footer`), `e2e/phone.spec.ts` | Browser tests that open the settings |
| `mocks/modules/shop.ts`, `mocks/modules/supply.ts`, `mocks/modules/finance.ts`, `mocks/modules/shipping.ts` | The mock API |

## Not built, limits and known gaps

- The logo is a typed address; the panel has no upload for it.
- Stripe and WhatsApp cannot be connected, tested or switched in the panel; the tab only reports the server's state. When `integrations` is missing from the answer, the card is not drawn.
- No history of who changed a setting and when; the API keeps none.
- The box "Payment methods" met only the mock API and was not seen in a browser. A way of paying cannot be switched in the panel, and the box has no button to ask Stripe again: the API asks every five minutes (every minute while it could not), and the panel reads the answer when the tab is opened.
- The delivery methods are the fixed list of the API; none can be added.
- No currency, language, VAT rate or tax setting exists in the panel or in section 5 of the API. The opening times of the footer are two texts, not a timetable.
- Footer Settings met only the mock API, and was not seen in a browser. The tab is in the list of `e2e/accessibility.spec.ts`; that spec was not run since, and no other browser test opens the tab.
- The social media sites are the fixed five of the API; a site cannot be added and has no icon in the panel. There is no preview of the footer.
- The retail website did not read the footer from the API when this was built (`reference/backend/footer.md`, "Retail website: Not started"): until it does, a change here does not show on the website. The four company fields apply to new invoices and emails at once.
- The address rows of the footer card repeat the markup of the Company tab's; the Company tab was left untouched.
- The save button of the third card of Orders and returns reads "Save the return window" although it saves both windows.
- Email testing was tested against the mock only; the mock answers a small fixed page, not the emails of the backend. The navigation entry "Shop settings" is not shown to a role that has `settings.manage` without any of `settings.read`, `catalog.read` or `finance.read`; such a role reaches the tab by its address.
