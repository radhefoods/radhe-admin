# The mock API

`mocks/` is a stand-in for `radhe-api`: it answers the admin endpoints in the shapes and with the error codes of the [API reference](../api/admin-api-reference.md), from demo data kept in memory. It is used in three ways: as a development server (`npm run dev:mock`, port 3000), inside component tests (`src/test/api.ts`), and by the browser tests.

It is not the backend. Where the two disagree, the backend is right and the mock is fixed. A feature that has only met the mock says so in its document.

## Structure

| File                        | Role                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `server.ts`                 | The Node http server around the mock (run directly with Node 24, no build step).             |
| `app.ts`                    | `createMockApi`: routing, CORS, the control endpoints, `reset`.                              |
| `router.ts`, `http.ts`      | Route matching, request parsing, the error format.                                           |
| `auth.ts`                   | Sign-in, authenticator codes, cookies, sessions, lockout, the permission check.              |
| `db.ts`, `seed.ts`          | The data in memory and the demo data it starts with (admins, roles, products, orders in every status, and so on). One demo order in nine has a billing address of its own (section 45), picked by its order number; its invoice is made out to that address and carries `deliveryAddress`. |
| `domain.ts`, `order-ops.ts`, `time.ts`, `media.ts`, `pdf.ts` | Shared rules: totals, order steps, the clock, pictures, a small PDF. |
| `pricing.ts`, `shipping.ts` | Ports of the backend's price rule and box-based delivery calculation.                        |
| `modules/*.ts`              | One file per area of the API (32 files: `orders`, `payments`, `catalog`, `shipping`, and so on). |
| `modules/shop.ts`           | Customers, the settings (section 5) and the eight legal pages (the guarantee and the accessibility statement start without a version). Among the settings `PUT /settings/footer`: every part optional and kept when left out, the links as a whole list (five sites with YouTube, each site once, an `https://` address, switched on unless told otherwise), the opening texts with `de: null` while there is no German, and the part `company` written into the company details with the other company fields kept. The footer starts with the default of the backend: the four profiles, switched on, and the opening times in both languages. |
| `modules/emails.ts`         | The email composer (section 44): all fifteen routes with the backend's rules (the senders of one domain, an address named once, the cleaned text with only uploaded pictures, `problems`, marketing consent, files checked by ending and content, the test email, one notification per message that leaves). The preview is a plain stand-in page, not the backend's design; it draws a small plate above the signature while `signature.logo` of the setting is on (a sent email keeps what it left with) and makes links of the web and email addresses of the signature. The setting starts with the API's default signature of 25 December 2026 (two lines, the logo on). A test email from a sender that is not verified is refused with `503 EMAIL_TEST_FAILED`; an address under `.invalid` bounces. Demo data: two senders (one not verified), four sent emails, three drafts. |
| `modules/payments.ts`       | Payments, refunds and invoices (sections 11 and 12). Among them `GET /payment-methods` (`paymentMethodsOf`): the six ways of paying of the shop that are in `db.stripePaymentMethods`, the stand-in for the payment method settings of the Stripe account (cards, Apple Pay, Klarna, Google Pay, PayPal, Link and `amazon_pay` at the start, so `excluded` names `amazon_pay`), in the order of the shop (card, Apple Pay, Klarna, Google Pay, PayPal, Link); a wallet only with cards. `source: "fallback"` with cards and PayPal while Stripe is not connected (`MOCK_STRIPE` off, the default), while the list is `null` (a key that may not read the settings) or has no cards. `checkedAt` is the moment of the call: the mock keeps no answer for five minutes. The payment block of an order answers `wallet`; among the paid demo orders every fourth card payment came from Apple Pay or Google Pay and every third other payment is Klarna, picked by the order number. |
| `modules/shopping-carts.ts` | Shopping Carts (section 47): the list with every filter, the sorts, the cursor and `counts` on the first page, one cart with its history and `reminder`, the figures of a period, and the settings with the two rules of the periods (`400 VALIDATION_FAILED` with the backend's sentences). The status of a cart is worked out at the request from the saved periods, as the backend does. About twelve demo carts in every state. |
| `modules/cookie-consent.ts` | Cookie consent (section 46): the settings with the version rule (a kind switched on that was off, or `askAgain`, raises it), the figures of a period (a visitor counts once, with the last decision), and the records of a consent ID (`404 COOKIE_CONSENT_NOT_FOUND`, `400` for anything but a UUID). Nine demo decisions; `DEMO_CONSENT_ID` has two records. |
| `modules/withdrawals.ts`    | Declarations of withdrawal (section 43 of the backend's reference): the list with `orderId`, `linked` and `email`, its count, one declaration, and `PUT …/order` with the backend's rules (`409 WITHDRAWAL_LINK_FIXED` for a link the customer's words made, `404 ORDER_NOT_FOUND`, `404 WITHDRAWAL_NOT_FOUND`). Four demo declarations: one linked by itself, one linked by an admin, two without an order. It queues no emails. |
| `modules/homepage.ts`       | The homepage sections (section 42): the ten routes with the rules of the backend (sources per type, the period, entries of the right kind, named once and in the catalogue, the order with every id), `displayLayout` of a section (`horizontal_scroll` unless told otherwise, another value refused), what the shop makes of each entry (`shown`, `issue`), and the preview with the cards of the shop. Seven demo sections, the page switched off, two of them as a full grid: one of each status, a manual products section with a sold-out pack size, a draft product, a switched-off pack size and two entries beyond its limit, a categories section with a hidden category, a brands section with a brand the shop does not offer. Knowingly simpler: bestsellers are counted from the mock's paid orders, and the pictures of the cards are the mock's. |
| `modules/billing.ts`, `billing/*.ts` | Billing & Accounting (section 40, consumers only): all 55 routes, with the rules ported from the backend (`billing/totals.ts` for the bill, `documents.ts`, `entries.ts`, `reports.ts`) and a seed of its own (`billing/seed.ts`: six contacts, invoices in every payment state, a correction and a cancellation, quotations, a delivery note, two drafts, nine entries, one filed and one overdue VAT period, 50 audit records). The seed is dated from the mock's clock, so a test that expects a number or a date fixes the clock or reads the record through the API. Every price of a document includes VAT (`billing/totals.ts` takes the VAT out once per rate). What the API removed on 17 December 2026 is refused as the API refuses it: the fields (`customerType`, `vatIdConfirmation`, a buyer's `vatId`, `texts.intraCommunity`, and so on) and the query parameters `customerType` and `segment` with `400 VALIDATION_FAILED`, the three routes (`vat-id-check`, `from-quotation`, `xml`) with `404`. Markers for "Read e-invoice" on an expense: an uploaded XML with `CrossIndustryInvoice` is read as one fixed supplier invoice, one with only `Invoice` as a reverse-charge invoice with a missing VAT ID. Knowingly simpler: no payment fees, no email, stand-in PDF and DATEV files, approximate CSV columns, a ZUGFeRD PDF is not read; `BILLING_OSS_RATE_MISSING` is answered for a missing rate only, and a body sent to `issue` is ignored, not refused. |
| `modules/email-testing.ts`  | **Temporary** (section 37), removed with the feature. It answers a small fixed page as the preview, the 28 types (with the group "Withdrawals") and 21 designs of the backend, `sent` with a made-up message id, and `failed` for two addresses: `refused@example.com` (not to be tried again) and `timeout@example.com` (can be tried again). Unknown `type` or `design`: `400`. Ten sends and sixty previews a minute, then `429`. `emailTestingMock.provider` (for tests) names the mail service; `console` shows the notice of a server that delivers nothing. |

Two things the mock does over time, as the backend does: a queued back-in-stock email is taken by the stand-in provider two seconds after it is due, and only then is its request told; and "Run the queue now" leaves a message alone whose next attempt is not due yet. An email to an address ending in `.invalid` gets the delivery report `bounced`. An announcement also goes to the subscribed addresses of the newsletter (section 41, `modules/newsletter.ts`): the preview counts them, and each gets an email with the address in `to` and no customer.

## Switches (environment)

| Variable        | Default | Meaning                                                      |
| --------------- | ------- | ------------------------------------------------------------ |
| `MOCK_API_PORT` | 3000    | The port.                                                    |
| `MOCK_DELAY_MS` | 150     | How long every answer waits, to see loading states.          |
| `MOCK_STRIPE`   | off     | `on`: Stripe counts as connected, refunds can go through it. |
| `MOCK_WHATSAPP` | off     | `on`: WhatsApp counts as configured.                         |
| `MOCK_DELIVERY_REPORTS` | on | `off`: the server gets no delivery reports; `deliveryReports` of the email composer is `false` and the status of an email ends at "sent". |
| `MOCK_TRUSTPILOT` | off   | `on`: the Trustpilot account counts as set on the server, tested and switched on, with invitations and figures. Off: the page shows what has to be prepared. |

## Demo admins

The sign-ins are listed in the root [`README.md`](../../README.md) (`mocks/seed.ts`, `DEMO_ADMINS`): an owner with everything, an order manager, a viewer who reads everything and changes nothing, a newcomer for the first-time setup, and a disabled account. Every one accepts the code `000000`; a real authenticator code works too.

## Control endpoints (for tests)

| Call                           | Effect                                                                 |
| ------------------------------ | ---------------------------------------------------------------------- |
| `POST /__mock/reset`           | The demo data is put back; optional overrides for Stripe, WhatsApp and Trustpilot (`trustpilot: true` puts the account "on the server" and seeds invitations and figures). |
| `POST /__mock/config`          | Changes the Stripe and WhatsApp switches while running; `trustpilot` puts the account on or off the server without touching the data; `trustpilotError` (a text, or `null`) makes the stand-in for Trustpilot refuse every call with that answer. |
| `POST /__mock/expire-access`   | Every access token is over: the next call must refresh.                |
| `POST /__mock/expire-sessions` | Every session is over, as after a long time without use.               |
| `POST /__mock/revoke-sessions` | Signed out everywhere.                                                 |
| `GET /health`, `/health/live`  | For the test runner to wait on.                                        |

## Adding an endpoint

1. It must be in the API reference first.
2. Add the route to the module of its area in `mocks/modules/`, with the permission check and the documented error codes.
3. Extend `db.ts` and `seed.ts` if it needs data.
4. Write the component test that uses it.
