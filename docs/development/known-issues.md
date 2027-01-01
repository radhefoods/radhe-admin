# Known issues and gaps

Found while the documentation was written from the code on 25 November 2026. **Nothing here was fixed**: the documentation task did not touch application code. On 29 November 2026 the backend answered twenty questions about these entries; its answers are added to the rows they concern ("Backend, 29 November 2026") and recorded in [`DECISIONS.md`](../../DECISIONS.md). Fixing what the answers make possible is still open. Each entry names the file so that it can be checked; remove an entry when it is fixed. Open questions for the backend and decisions already taken are in [`DECISIONS.md`](../../DECISIONS.md) and are not repeated.

Severity is a judgement: **A** can lose money or mislead an admin, **B** is a real defect with a limited effect, **C** is tidiness.

## 1. Not built (described by the API or a brief, no screen in the panel)

| # | What | Where it is described | State in the code |
| - | ---- | --------------------- | ----------------- |
| 1.1 | **Supplier file upload** (daily stock and buying prices) | Brief `docs/archive/prompts/2026-11-supply-pricing-images.md` step 5; API reference section 31 | No page, no call of `POST /supply/import/preview`, `POST /supply/import`, `GET /supply/imports`. The backend's terminal command is the only way to import. The safety buffer and the brand list in the settings are inputs for an upload the panel cannot start. Backend, 29 November 2026: every supply endpoint is live and stable, including `GET /supply/items/counts`, `PATCH /supply/items/{id}`, `POST /supply/items/{id}/resolve` and `GET /supply/products/{id}/pricing`. |
| 1.2 | **Review list of supplier items** | Same brief, step 6 | No page, no `/supply/items` calls. |
| 1.3 | **Merge of products** | Same brief, step 7 | No call of `POST /supply/products/{id}/merge`. |
| 1.4 | **Check before activation on the product page** | Same brief, step 4; `docs/reference/backend/variant-images.md` | No call of `GET /products/{id}/readiness`, no checklist, no `publishWaivers`. Only the settings switch and the category switch `nonFood` exist. See 2.1. |
| 1.5 | **Copy a product** | API reference section 8, `POST /products/{id}/duplicate` | Deliberately not used (`DECISIONS.md`, "One product, one form, one save button"). |
| 1.6 | **Back-in-stock notifications** | API reference section 35 (backend built on 25 November 2026) | **Built on 29 November 2026**: [back in stock](../features/back-in-stock.md). Left out: the optional line per pack size on the product page. |
| 1.7 | **Trustpilot** | API reference section 36 (backend built on 25 November 2026) | Built on 29 November 2026 and **removed on 28 December 2026**, when the API dropped the integration by the owner's decision (section 36 of the reference). No code of it is left; the old code is in git up to commit `3ccd81e`. |
| 1.8 | **Brand management** | Named in the documentation brief | `brand` is a free-text field of a product. The only brand list maps the supplier's name prefixes to brands in Settings, Pricing & supplier. |
| 1.9 | **A general audit log of admin actions** | Named in the documentation brief | Backend, 29 November 2026: not built, nothing agreed. No endpoint and no page; only the histories of single records ([audit and history](../security/audit-and-history.md)). |
| 1.10 | **Profit across orders** (a report, a list column, a dashboard figure) | Named in the documentation brief | Backend, 29 November 2026: not built, nothing agreed. Profit is shown per order only; the API offers nothing across orders ([order costs and profit](../features/order-costs-and-profit.md)). |
| 1.11 | Bring an earlier legal version back | `docs/reference/backend/legal-pages.md`, workflow 6 | A new version always starts from the latest one (`src/features/legal/new-version-dialog.tsx`). |
| 1.12 | A link from a product to the tracker filtered to it | `docs/reference/backend/fulfilment-returns.md` 5.2 | The `productId` filter of `/fulfilment` works but nothing links to it. |
| 1.13 | ~~Brand filter on the shipping weights page~~ | API section 34 | **Gone on 8 December 2026:** the API removed the shipping weights and the panel removed the page. Kept as a row so that the numbers stay. |
| 1.14 | "Pack sizes without picture" filter on the product list | `variant-images.md`, panel item 5 (optional) | Not built. |
| 1.15 | Both sheets in one import request | `docs/reference/backend/csv-import-export.md` section 5 | One sheet type per request; categories must be imported before products. |
| 1.16 | Wishlists | `docs/reference/backend/customer-accounts.md` section 6 | Shop only; the admin API has no endpoint, the panel no screen. |
| 1.17 | **Parts of the chosen lab design that were not built** (Leaf Glass, design 01): a bottom bar or dock for the navigation on phones; the "New" menu, the delivery countdown and the bell with a notification centre in the top bar; bulk actions on orders and customers; the capacity calendar of the date picker; the settings as area cards with a side panel | Admin UI Lab, https://claude.ai/artifact/YNkUdGWPF8yo31goSTVHxL; `DECISIONS.md`, "Leaf Glass" | The look and the shell were built (`docs/design-system/`). These parts need endpoints the API does not have, or, for the bottom bar on phones, a decision: five forms keep their save bar on that edge. |

## 2. Defects

| # | Sev. | What | File |
| - | ---- | ---- | ---- |
| 2.1 | A | `PRODUCT_NOT_READY` (409, API section 31) is not a known error code. Setting an incomplete product active against the real API with the check switched on shows a generic internal-error sentence and no list of what is missing. **Backend, 29 November 2026:** the code is raised only by `PATCH /products/{id}` when the status goes to active, with `details { missing[], warnings[] }` as the readiness answer; a sheet import reports it as a problem of the row; a product created directly as active is not checked (a gap of the backend). | `src/lib/api/errors.ts`, `src/lib/api/error-text.ts`, `src/features/catalogue/product-form.tsx` |
| 2.2 | A | A refund is sent without the `Idempotency-Key` header the API reference (section 11) recommends; only the pending state of the dialog guards against a double refund. **Backend, 29 November 2026:** the key is stored on the refund and a repeat answers the same refund (201), without expiry; 8 to 64 letters, digits, hyphens or underscores (a UUID fits); a malformed key answers `400 IDEMPOTENCY_KEY_REQUIRED`. | `src/lib/api/endpoints/orders.ts` (`createRefund`) |
| 2.3 | B | The approve dialog of a return shows units × list price, the completion dialog what was paid. On an order with a discount code or coins the two amounts differ for the same units. **Backend, 29 November 2026:** `requestedAmount` is the requested units times the unit price of the order line (sale price included, before code and coins); what was paid is known only at completion, as `creditAmount`. | `src/features/returns/return-view.tsx`, `src/features/orders/bill.ts` |
| 2.4 | B | Stripe is offered for a refund whenever a payment intent exists, also when Stripe is no longer connected; the API then answers `503 PAYMENTS_NOT_CONFIGURED`. The hint text says otherwise. **Backend, 29 November 2026:** `stripePossible` only means the order was paid through Stripe; the panel should also read `payments.stripeConnected` of `GET /settings`. Without keys the call answers 503 and leaves a pending refund that has to be cancelled. | `src/features/orders/order-payment.tsx` |
| 2.5 | B | "Ask Stripe" is offered only for a `processing` refund; the API also allows it for a `failed` Stripe refund. **Backend, 29 November 2026:** `sync` is also for a `failed` refund; it is refused for none, and does nothing for completed, cancelled and manual refunds. | `src/lib/status/transitions.ts` (`refundActions`), `src/features/payments/refunds.tsx` |
| 2.6 | B | The search rewrites 3 to 9 digits to an order number for customers as well, so a customer cannot be found by a short phone fragment although the empty-result text says so. **Backend, 29 November 2026:** the customer search matches the beginning of a word only; a phone number is split at spaces and signs ("151" finds "+49 151 2345678"; the last digits never match). | `src/features/search/classify.ts` (`planSearch`) |
| 2.7 | B | The notice shown when WhatsApp is on says customers get "the dispatch, payment and news messages"; payment messages are email only. | `src/features/notifications/whatsapp-state.tsx` |
| 2.8 | B | The fulfilment tracker is not refetched after a dispatch, a completed return or a refunded report (stale for up to 20 seconds). | `src/lib/api/query-keys.ts` (`invalidation.order`, `.payment`, `.return`, `.issue`) |
| 2.9 | B | The adjustment form of the tracker accepts up to seven digits; the documented limit of 1,000,000 units (`FULFILMENT_ADJUSTMENT_RULES.unitsMax`) is never read. **Backend, 29 November 2026:** dispatched and returned are each between −1,000,000 and 1,000,000. | `src/features/fulfilment/fulfilment.ts`, `src/lib/api/types/fulfilment.ts` |
| 2.10 | B | A branch tests for `payments.read` but its text says deciding needs "Payments: manage". | `src/features/orders/order-payment.tsx` (about line 619) |
| 2.11 | B | Order links in the refund list and detail are not gated by `orders.read` (the invoice pages gate the same link). | `src/features/payments/refunds.tsx` |
| 2.12 | B | An admin with only `content.read` can open a FAQ question and type; only the save button is disabled. Blog and settings lock their fields. | `src/features/faq/faq-view.tsx`, `faq-dialog.tsx` |
| 2.13 | B | `ORDER_CHANGED_MEANWHILE` with `details.settling` gets the general sentence, not "try again in a few seconds". **Backend, 29 November 2026:** `details.settling: true` is stable. | `src/lib/api/error-text.ts` |
| 2.14 | B | The API's checks of a whole record that answer `VALIDATION_FAILED` with `details` as strings are not put on a field outside the shipping form (the tracker's dates, the row limit of an import). **Backend, 29 November 2026:** treat this as permanent. `VALIDATION_FAILED` has three forms: `[{ field, problems[] }]`, strings `"field: problem"`, and no details at all (the delivery-fee tiers). | `src/lib/api/errors.ts` (`fieldProblems`) |
| 2.15 | C | `public/templates/categories-example.csv` has no `listing_view` column although the dialog says "The template has every column". | `public/templates/`, `src/features/catalogue/import-export-dialog.tsx` |
| 2.16 | C | The link text for the wholesale template reads "wholesale products-example.csv"; the file is `wholesale-products-example.csv`. The download works. | `src/features/catalogue/import-export-dialog.tsx` |
| 2.17 | C | The button "Save the return window" also saves the problem-report window. | `src/features/settings/orders-section.tsx` |
| 2.18 | C | No chip shows that a list is narrowed to one customer (returns, problem reports, referrals); the orders list has one. | `src/features/returns/returns-view.tsx`, `src/features/issues/issues-view.tsx`, `src/features/referrals/referrals-view.tsx` |
| 2.19 | C | "Product order" of a category is enabled by a count that includes sub-categories and can open an empty list. | `src/features/catalogue/categories-view.tsx` |
| 2.20 | C | The blog status filter has no "Scheduled" although the table shows that badge. **Backend, 29 November 2026:** the API knows only `draft` and `published` as a status (`status=scheduled` answers 400); each post carries `visibility` (draft, scheduled, published). A "Scheduled" filter needs the backend first. | `src/features/blog/posts-view.tsx` |
| 2.21 | C | `CustomerFilters` leaves out `kind` although the view passes it; `kind` is also sent to the count endpoint, which the reference does not list (already an open question in `DECISIONS.md`). **Backend, 29 November 2026:** `GET /customers/count` accepts `kind`; what is left is the type. | `src/features/customers/queries.ts`, `customers-view.tsx` |
| 2.22 | C | The two tabs of `/rewards` share the `sort` parameter, so a sort does not survive a tab switch. | `src/features/rewards/accounts-tab.tsx`, `ledger-tab.tsx` |
| 2.23 | C | Messages without an order or announcement show a dash under "About"; the quotation filter chip shows a short id. | `src/features/notifications/notifications-view.tsx` |
| 2.24 | B | The accessibility spec and the sideways-scroll check of the phone spec do not list the newer pages (`/fulfilment`, `/issues`, `/quotations`, wholesale, `/referrals`, `/reviews`, `/rewards`, banners, discounts, blog, FAQ, six settings sections), although `CONTRIBUTING.md` asks for every page. Dialogs are never analysed. | `e2e/accessibility.spec.ts`, `e2e/phone.spec.ts` |
| 2.25 | B | The forms for an admin and a role are keyed by id and `updatedAt`: when the record changes elsewhere while the dialog is open, what was typed is lost without notice. | `src/features/team/edit-admin-dialog.tsx`, `src/features/roles/role-dialog.tsx` |
| 2.26 | B | The attention counts in the sidebar are asked only with `orders.read`; a role without it sees no counts for quotations, reviews, refunds or messages. Whether this is the rule of the API for `/attention` was not checked. **Backend, 29 November 2026:** `GET /attention` needs `orders.read` for the whole answer and answers 403 otherwise, so the panel is right not to ask. | `src/components/shell/sidebar.tsx` |
| 2.27 | C | The role matrix and the profile describe the legal resource as "Terms and the privacy policy"; the panel has seven legal pages. | `src/lib/auth/permissions.ts` (`RESOURCE_LABELS.legal`) |
| 2.28 | C | The tooltip of a date (full date, how long ago) cannot be reached with the keyboard. | `src/components/domain/values.tsx` (`DateTime`) |
| 2.29 | C | The colour of the browser bar follows the device, not the theme chosen in the account menu. | `src/app/layout.tsx` (`viewport.themeColor`) |
| 2.30 | C | The style guide still shows a confirmation in the wording of the old pre-order shop, and has no sections for tables, filters, pagination, charts, tabs, menus or plain dialogs. Nothing links to it. | `src/features/styleguide/styleguide-view.tsx`, `src/lib/routes.ts` |
| 2.31 | C | The tab title of `/change-password` says "Set your password" also for the unforced change. | `src/app/(auth)/change-password/page.tsx` |
| 2.32 | C | The type filter of the notifications log lacks three types the backend sends: `issue_received`, `issue_resolved`, `issue_rejected` (`NOTIFICATION_TYPES` of `radhe-api`, seen on 24 December 2026). A message of such a type is listed and named by its API name made readable; it cannot be filtered for. | `src/lib/api/types/notifications.ts`, `src/features/notifications/labels.ts` |

## 3. Unused code

Harmless; listed so that nobody builds on it by mistake.

| What | File |
| ---- | ---- |
| `categoriesApi.get`, `queryKeys.categories.detail` | `src/lib/api/endpoints/catalog.ts`, `src/lib/api/query-keys.ts` |
| `bannersApi.get` | `src/lib/api/endpoints/banners.ts` |
| `wholesaleCategories.get` | `src/lib/api/endpoints/wholesale.ts` |
| `faqGroups.get`, `faqs.get`, `blogCategories.get`; `FaqGroupList.ungrouped` | `src/lib/api/endpoints/faq.ts`, `blog.ts` |
| `WHOLESALE_RULES.imagesMax` (the limit in use is `IMAGE_LIMITS.wholesaleProduct`) | `src/lib/api/types/wholesale.ts` |
| `blockReasonSchema` (used only by its test) | `src/features/customers/schemas.ts` |
| `vatInside`, `feeFor` (called only by their tests) | `src/lib/format/money.ts`, `src/features/settings/delivery-fee.ts` |
| `ORDER_TRANSITIONS`, `ORDER_CANCELLABLE_IN` (read only by their test; intended, the API's `allowedStatuses` decides) | `src/lib/status/transitions.ts` |
| A class branch that does nothing; two conditions repeated after a guard | `src/features/wholesale/copy-from-retail.tsx`, `src/features/announcements/announcements-view.tsx`, `announcement-preview.tsx` |
| `Separator`, `InputGroup`, `DropdownMenuCheckboxItem`, `DropdownMenuGroup`, `PopoverAnchor`, `PopoverClose`, `SheetTrigger`, `SheetClose`, `DayField`; button variant `soft` and size `xl` (style guide only) | `src/components/ui/`, `src/components/form/fields.tsx` |
| `nav-progress` utility and keyframes, `--deep`, `--accent-hover`, `animate-sheet-in` and `animate-sheet-out` (no right-hand sheet is rendered); `feather-eye` is kept by decision | `src/app/globals.css` |
| `adminUsers.get` (not called by the Team or Roles pages) | `src/lib/api/endpoints/auth.ts` |

## 4. Comments and documents that are out of date

| What | Where |
| ---- | ----- |
| 60 comments in 57 files cite `doc/…` paths that moved. Map: [moved files](moved-files.md). | `src/`, `mocks/` |
| Section numbers in comments: notifications and announcements are cited as 14 and 15 (they are 13 and 14); refunds as "12.4" and invoices as "13" (they are 11 and 12). | `src/lib/api/endpoints/communication.ts`, `src/features/notifications/labels.ts`, `src/features/announcements/`, `src/features/payments/refunds.tsx`, `invoices.tsx` |
| The comment of `formatShortDateTime` promises "Yesterday"; the code has no such case. The comment of `redemptionExample` says it returns `null`; it never does. | `src/lib/format/dates.ts`, `src/features/rewards/rules.ts` |
| `DECISIONS.md`, open items: "an emptied tracking number is not sent" is only true for the dispatch dialog now; "rows followed by their place in the list" is no longer true (rows are matched by id); the Analytics entry speaks of four chart shapes, the code has five. | `DECISIONS.md` |
| The root `README.md` section "What is in the panel" predates several features; the [index](../README.md) is the current list. | `README.md` |
| The header comment of the style sheet says "Three depths of glass" and lists five classes. The comment on `HandoverDialog` says the API sends no email, but invitations are emailed. | `src/app/globals.css`, `src/features/team/temporary-password.tsx` |
| `CONTRIBUTING.md`, "Where things live": names "global search" under `src/components/shell/` (the file is `command-palette.tsx`) and leaves `controls.tsx`, `spinner.tsx` and `confirm-dialog.tsx` out of the `ui/` line. | `CONTRIBUTING.md` |

## 5. Inconsistencies inside the copies from the backend

These are the backend's documents and are not edited here ([about the copies](../reference/backend/README.md)).

| What | Where |
| ---- | ----- |
| Product reviews and an order `feedback` block are still described, although order reviews replaced them. | `docs/reference/backend/customer-accounts.md` section 8 |
| Rewards for referrals are called "not built" in one place and described in another. | API reference section 27 against section 30; `customer-accounts.md` section 7 |
| The quotation number is `Q-<year>-<0001>` in one copy and `RFQ-2026-1051` in the other. The panel only displays the number. Backend, 29 November 2026: `RFQ-2026-1051` is current (per year, from 1051); older quotations keep `Q-2026-0001`. | `docs/reference/backend/quotations.md` against API reference section 24 |
| Banner widths: 768, 1536 and 2560 in the text, 2400 in the example. Backend, 29 November 2026: the three widths are maximums and a picture is never enlarged; 2400 is the recommended width of an upload. | API reference section 20 |
| `GET /supply/settings`: the table leaves `publishCheck` out, the paragraph below has it. | API reference section 31 |
| Links to `doc/examples/*.csv`. | `docs/reference/backend/csv-import-export.md` |

## 6. Not verified

| What | State on 25 November 2026 |
| ---- | ------------------------- |
| The complete Vitest suite | All 117 files passed on 26 December 2026 (1,756 tests, after the shopping carts, the cookie consent and the discount code figures), run in parts with one worker because of the memory of the machine. A test that waits for a search result can run out of time inside a long part and pass when its file runs alone: on that day two tests of `billing/documents/document-flows.test.tsx` in one run, and one test of `billing/entries/entry-flows.test.tsx` in a later one. |
| The Leaf Glass look (30 November 2026) | Never seen in a browser, in either theme or at any width. Checked by the type check, the linter, the unit tests, a compile of the stylesheet (every class name the work relies on exists) and contrast arithmetic for 93 pairs of text and ground. The browser specs find the navigation, the account button and the pager by the same names as before, but none was run. The collapsed sidebar, the folding groups, the menu filter and the numbered pager have unit tests for their logic only. |
| Browser tests | The whole Playwright suite ran once, on 5 and 6 November 2026 (52 tests passed). The specs written since, `fulfilment`, `shipping` and `back-in-stock`, have never been run (`trustpilot` was removed with its page on 28 December 2026), and nothing has been rerun after the features added since then. |
| Areas without a test of their own | Return decisions (`src/features/returns`), the refund and invoice pages (`src/features/payments`), the Decisions tab (`src/features/today`), the sign-in screens as components (`src/features/auth`, covered by `e2e/auth.spec.ts` only); notifications, announcements, legal texts and most settings tabs have no browser test beyond the accessibility and phone specs. |
| The work of 24 December 2026 | YouTube in the footer settings, the withdrawal declarations (card on the order page, the list, linking, the count of the menu) and the two new legal pages have only met the mock API and were never seen in a browser. The copies of the backend documents in this repository are older than the three additions. |
| Customer eligibility of discount codes (24 December 2026) | The three choices, the list of email addresses and the confirmation before a list is removed have only met the mock API and were never seen in a browser. No browser spec covers them. |
| The long description of a category (25 December 2026) | The page with the two editors, the marks in the tree and the rich text editor itself (Tiptap) have only met the mock API and jsdom, which has no layout: the toolbar, the table handling, the cursor, a paste from Word or a web page and the look of the text were never seen in a browser. No production build was made with the new library. No browser spec covers the page. |
| The email composer (25 December 2026) | The list, the composer (recipients, the editor with pictures, signature, attachments, preview, test email, send, discard), the page of a sent email, the card on the customer page and the tab "Email Settings" (the senders and the signature, moved there from the shop settings on the same day, with the switch of the logo) have only met the mock API and jsdom. The brief of the move asks to open the tab against real data and to see the saved senders, the default sender and the signature unchanged: that look is still owed, as is the redirect from `/settings/email-senders` in a running panel. Nothing was seen in a browser, no build was run and there is no browser spec. The mock's preview is a plain stand-in: the real look of an email is the API's and was not seen. Uploads (files, pictures) were tested with the stand-in for the browser's upload. |
| The two addresses of an order (25 December 2026) | The blocks "Shipping address" and "Billing address" of the order page and of the page of an invoice have only met the mock API and jsdom. Nothing was seen in a browser and no build was run; that the two blocks stand side by side in the Delivery card on the owner's screen is worked out from the widths, not seen. |
| The ways of paying (25 December 2026) | The box "Payment methods" of Settings → Payments, and "Apple Pay", "Google Pay" and "Klarna" on the order page and in the Analytics tab, have only met the mock API and jsdom. Nothing was seen in a browser, no build was run, and `GET /v1/admin/payment-methods` of the real API was never asked: what the box shows with the live Stripe account (and with a restricted key) is still to be looked at. No browser spec covers it. |
| Shopping carts, cookie consent, discount code figures, the new bill, Link (26 December 2026) | The Shopping Carts pages, the tabs "Cookie consent" and "Shopping carts" of the Shop Settings, the section "Discount codes" of the Analytics tab, the bill of an order as Subtotal, Product discount and Discount with the code, and Link as a way of paying have only met the mock API and jsdom. Nothing was seen in a browser, no build was run and there is no browser spec. Against the real API still to be looked at: that the cart list keeps up with a busy shop at one read every 30 seconds, the figures of a real period, the sentences of the API when the periods of the carts contradict each other, and the bill of an old order that has no `regularSubtotal`. |
| The real backend | Box-based shipping, the back-in-stock emails and several newer calls have only met the mock API. |
| A production build and a look in a browser | Not done for the box-based shipping screens. |
| The documentation itself | Written from reading the code; no test was run to confirm a described behaviour. |
