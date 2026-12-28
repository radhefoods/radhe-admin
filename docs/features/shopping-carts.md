# Shopping Carts

**Status:** Implemented (met only the mock API so far; not seen in a browser, no browser spec)
**API reference:** section 47 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/shopping-carts.md`](../reference/backend/shopping-carts.md)

The API records every cart of the shop from its first product to its paid order: of signed-in customers always, of visitors when they allow analytics. The panel shows these carts in one list with a view per status, one cart in full with its history, the figures of a period, and the periods that decide what a cart counts as. **The panel reads, with one exception:** since 2026-12-27 it can send the reminder email of an abandoned cart and keeps the settings of these emails (see "Reminder emails" below). It computes no status, count, rate or amount, changes no cart, and never works out whether a reminder may go. Built on 2026-12-26 (brief: `docs/integration/prompts/admin-panel-carts-consent-discount-analytics.md` in `radhe-api`).

A cart counts as one of four things (`status`), decided by the API at the moment of the request from the periods of the settings:

| `status` | Meaning | Badge |
| -------- | ------- | ----- |
| `active` | Changed within the inactivity period | Active (moving) |
| `inactive` | Quiet for longer, not abandoned yet; an empty cart stays here | Inactive (neutral) |
| `abandoned` | Something in it, unchanged for the abandonment period, never paid | Abandoned (attention) |
| `converted` | Its order was paid | Converted (success) |

`recovered: true` marks a converted cart that had been abandoned before. It is a mark beside the status ("Recovered"), and a filter (`status=recovered`), not a fifth status.

**The visit (since 2026-12-27,** brief: `docs/integration/prompts/admin-panel-cart-insights.md` in `radhe-api`**).** A record also says what is known of the visit it came from, as kinds only: no `User-Agent` text, no IP address, no address of a page.

| Field | Values | Shown as |
| ----- | ------ | -------- |
| `client.device` | `mobile`, `tablet`, `desktop`, `other` | An icon and the word: Mobile, Tablet, Desktop, Other |
| `client.os` | `android`, `ios`, `windows`, `macos`, `linux`, `chromeos`, `other` | Android, iOS, Windows, macOS, Linux, ChromeOS, Other |
| `client.browser` | `chrome`, `safari`, `firefox`, `edge`, `samsung`, `opera`, `other` | Chrome, Safari, Firefox, Edge, Samsung Internet, Opera, Other |
| `language` | `en`, `de` | English, German |
| `source` | `direct`, `search`, `social`, `email`, `ads`, `referral` | Direct, Search, Social, Email, Ads, Referral |
| `campaign` | `source`, `medium`, `name` | The name, and "source / medium" under it |
| `customerKind` | `new`, `returning` | New, Returning |
| `step` | `cart`, `checkout`, `payment`, `paid` | The badge `cartStep`: Cart (neutral), Checkout (moving), Payment (attention), Paid (success) |
| `discount` | `code`, `outcome`, `reason` | The code, "Accepted" (green) or "Refused" (red), and the reason in words |
| `freeDelivery`, `stockIssueAt`, `checkout.viewedAt` | | Yes or No, and the two times |

Each can be `null` (a cart from before 2026-12-27, a source without a yes to analytics, `customerKind` of a visitor): the panel shows a dash, never an error and never a guess. A kind the panel does not know is shown as the API names it (`kindLabel`).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/shopping-carts` | `src/app/(panel)/shopping-carts/page.tsx` | `CartsView` | All Carts |
| `/shopping-carts/active`, `/inactive`, `/abandoned`, `/converted`, `/recovered` | `…/shopping-carts/<status>/page.tsx` | `CartsView status="…"` | The same list with a preset `status` |
| `/shopping-carts/analytics` | `…/shopping-carts/analytics/page.tsx` | `CartAnalyticsView` | Cart Analytics |
| `/shopping-carts/[id]` | `…/shopping-carts/[id]/page.tsx` | `CartView` | One cart |
| `/settings/shopping-carts` | `src/app/(panel)/settings/(shop)/shopping-carts/page.tsx` | `ShoppingCartsSection` | The tab "Shopping carts" of the Shop Settings |

The addresses are `routes.carts`, `cartsActive`, `cartsInactive`, `cartsAbandoned`, `cartsConverted`, `cartsRecovered`, `cartAnalytics`, `cart(id)` and `settingsShoppingCarts`. The menu group **Shopping Carts** (`src/components/shell/nav.ts`, before "Wholesale") has five entries: All Carts, Active Carts, Abandoned Carts, Converted Carts, Cart Analytics. Inactive and Recovered have no entry of their own; they are tabs of the list, and "All Carts" stays marked for them and for the page of a cart.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `carts.read` | The menu group, the lists, a cart, Cart Analytics, reading the tab "Shopping carts" of the Shop Settings (it also opens the entry "Shop settings"), reading the settings of the reminders and their preview |
| `carts.manage` | The button "Send reminder" on an abandoned cart (since 2026-12-27) |
| `settings.manage` | Saving the periods; saving the settings of the reminders and "Send test email" |
| `customers.read`, `orders.read` | The name of the customer and the order number as links |
| `catalog.read` | The filters Product and Category of the list |
| `discounts.read` | The suggestions of the brand filter (the brand list of the catalogue) |

The role editor lists "Shopping carts" with both columns since 2026-12-27; before, it was a read-only row (`src/lib/auth/permissions.ts`). Without `carts.manage` the button "Send reminder" and its column of the list are not shown. Every page is wrapped in `RequirePermission permission="carts.read"`, and nothing is asked of the API without it.

## What an admin can do

### The list

One page for every view (`CartsView`), on `GET /shopping-carts`, 25 per request, with "Load more" by `nextCursor`.

- **Tabs:** All, Active, Inactive, Abandoned, Converted, Recovered. They are links to the six addresses, each with its number from `counts` (answered with the first page only; the counts follow the other filters, not the status). The filters of the address are carried to the next tab.
- **Columns:** Cart ID (link to the cart), Customer, device and source (name, email address, badge Registered or Guest; "Visitor" when `customer` is `null`; under it one quiet line with the device and the source, `VisitLine`), Packs (`units`), Total (`totals.total`), Status and step (the status with the mark "Recovered", under it "Step" with the badge), Created (from 1280 px), Last activity, Order (the number as a link to the order, from 768 px), Marketing consent (Yes, No, "Not known" for `null`; from 1024 px). On phones a card per cart.
- **Device and source have no column of their own.** The table is as wide as the panel's content on the owner's screen already, and the panel has no column chooser; the brief allows them under the customer for that case.
- **Filters,** all kept in the address: search (`search`: Cart ID, order number, name or email address), Customer (`customerType`), Created (`from` and `to`, both days or neither), Cart value (typed in euros, sent in cents as `minValue` and `maxValue`), Product (`productId`), Category (`categoryId`), Brand (`brand`: the whole name), and since 2026-12-27 Device (`device`), Source (`source`), Language (`language`), Step (`step`) and the chip "More filters" with Operating system (`os`) and Browser (`browser`). The six filters of the visit offer exactly the values of the table above; a value in the address that the API does not list is dropped (`param.oneOf`), because the API answers it with `400`. Sorting: last activity (the default, newest first), created, value.
- While the filters cannot be sent (one day of two, the first day after the last, a value that is no amount, the lowest above the highest) the list shows "The filters are not complete" with the reason and asks nothing.
- **Reminders** (since 2026-12-27): beside the status a mark "1 reminder" (`reminders.count`) with the kind, status and time of `reminders.last` as its hint, and the badge "Recovered by reminder" when `reminders.recovered`. With `carts.manage` a last column "Reminder" has the button "Send reminder" on every row the API counts as abandoned (see "Reminder emails").
- **Fresh data:** the list is read again every 30 seconds (`CART_REFRESH_MS`) and with the button "Refresh".

### One cart

`CartView` on `GET /shopping-carts/{id}`, read again every 30 seconds and with "Refresh".

- **Header:** the Cart ID with a copy button, the status, "Recovered", the customer type.
- **Products:** picture, name, pack size, quantity, unit price, amount, then the bill of the API: Subtotal, Discount (only above zero), Shipping, Total. A product that was deleted reads "Deleted product".
- **History:** every event of `history` as a sentence (`cartEventText`), the newest first: `created`, `added`, `removed`, `quantity_changed`, `reactivated`, `linked`, `merged`, `checkout_started`, `converted`, and since 2026-12-27 `checkout_viewed` ("Checkout page opened"), `discount_accepted` ("Discount code X accepted"), `discount_refused` ("Discount code X refused: the reason"), `discount_removed` ("Discount code X removed") `out_of_stock` ("Product was sold out") and `reminder_sent` ("Reminder email sent"). An event type the panel does not know is shown as the API names it, with spaces for the underscores.
- **Visit** (`VisitCard`, since 2026-12-27): device, operating system, browser, language, source, customer (New or Returning), the campaign when there is one, the step, when the checkout page was opened, whether free delivery was reached, the sold-out contact ("None recorded" for `null`), and the discount code with "Accepted" or "Refused" and "Refused because …". With `discounts.read` the code is a link to the list of codes searched for it (`/catalogue/discounts?q=`): the cart names the code, not its id. A note says that source and campaign need a yes to analytics and that older carts say nothing.
- **The reasons of a refused code** are put into words by `discountReasonText` in `carts.ts`: `not_found`, `inactive`, `not_started`, `expired`, `exhausted`, `already_used`, `below_minimum`, `nothing_eligible`, `no_matching_products`, `sign_in_required`, `email_required`, `email_verification_required`, `email_not_eligible` (the list of [`reference/backend/discount-codes.md`](../reference/backend/discount-codes.md)). A reason that is not in the list is shown as it is. The panel had no texts for these reasons before: the discount pages show the state of a code, not the reason of a refusal.
- **Customer:** name (a link with `customers.read`), email address, type, marketing consent. A visitor has none of them.
- **Checkout and payment:** the status of the checkout (`not_started`, `started` "Waiting for payment", `paid`, `given_up`), the order number (a link with `orders.read`), the status of the order and of the payment, what was paid.
- **Times:** created, last activity, and when the cart was abandoned, converted or recovered.
- **Reminders** (`RemindersCard`, since 2026-12-27): every reminder email of the cart from `reminders.items`, the oldest first, and for an abandoned cart the button "Send reminder" with what the API says about the next one. See "Reminder emails".
- `404 SHOPPING_CART_NOT_FOUND`: "This cart is not recorded" (deleted after the retention period).

### Cart Analytics

`CartAnalyticsView` on `GET /shopping-carts/analytics`, with the period picker of the dashboard (`range`, `from`, `to` in the address) and the customer type (All, Registered, Guest).

- Six tiles from `counts`, each with "Worth …" from `value`: Total carts, Active, Inactive, Abandoned, Converted, Recovered.
- Four tiles: Conversion rate, Abandonment rate (percentages as the API answers them), Average cart value, Recovered revenue.
- The table "Registered and guest" from `customerTypes`.
- Four rankings from `products`: Most added to a cart, Most removed from a cart, Most abandoned, Most purchased.
- **Reminder emails** (`ReminderFigures`, from `reminders`, since 2026-12-27), after the table "Registered and guest": see "Reminder emails".
- A footnote with the periods the figures were counted by (`periods`).
- **Abandoned Cart Reminders** (`CartReminderSettingsSection`), the last section of the page, shown whatever the period answers: the settings of the reminder emails, the preview and the test. See "Reminder emails".

**The analysis of the visit** (`CartInsightsSections` in `cart-insights.tsx`, from `insights` of the same answer, since 2026-12-27), below the rankings and narrowed by the same period and customer type:

- **Funnel:** four bars Cart, Checkout, Payment, Paid from `funnel`, each as long as its `share` of all carts, with the carts and the share beside it. Between two steps the loss in red: "−x %", which is 100 minus `fromPrevious` (not shown when the step before has no cart).
- **Eleven breakdowns,** each a small table with the same columns (Carts, Conversion, Abandonment, Value) and a thin bar under the name: Device (`devices`), Operating system (`operatingSystems`), Browser (`browsers`), Language (`languages`), Source (`sources`), Campaign (`campaigns`, by its name as the shop's links wrote it), Customer (`customers`: New, Returning, Guest), Cart value (`valueBands`: "Under €25", "€25 to €50", …, "€100 and more", worded from `from` and `to`), Free delivery (`freeDelivery`: Reached, Not reached), Sold-out contact (`stockIssue`: Yes, No), Discount code (`discounts`: Accepted, Refused, None).
- **`unknown`** is shown as "Not known", last in its list and muted, and explained once above the breakdowns: "carts recorded before 27 December 2026, and for the source: visitors who did not allow analytics."
- **Discount codes:** the table of `discountCodes` (code, carts, accepted, refused, converted). With `discounts.read` a code is a link to the list of codes searched for it; the answer has no id of a code, so the page of the code itself cannot be linked.
- **When carts are begun:** two `BarChart`s from `weekdays` (Mon to Sun) and `hours` (00:00 to 23:00). The bars are `carts`; `converted` stands in the tooltip and in the table for screen readers. Under the hours: "The hours are the time of the shop (Europe/Berlin)", with the time zone of `range.timeZone`.
- **Time to buy:** the tile "Average time to buy" (`timeToBuy.averageMinutes` as minutes, hours and minutes, or days and hours: `durationText`) and the four `bands` as bars (Within 1 hour, Within 1 day, Within 3 days, Longer).
- A period without a cart shows the panel's empty state once ("No cart in this period") instead of the sections. A list that is empty on its own (no campaign, no code) says so in a sentence.

### The periods (Shop Settings, tab "Shopping carts")

`ShoppingCartsSection` on `GET` and `PUT /shopping-carts/settings`: the switch "Record the carts of the shop" (`enabled`), "Inactive after" in minutes (5 to 1440), "Abandoned after" in hours (1 to 720), "Keep the records for" in days (7 to 730). The panel checks the limits; whether the periods fit each other is the API's rule. Its `400 VALIDATION_FAILED` names no field, so the panel shows the sentence of the API in a notice "The periods do not fit each other" ("A cart must become inactive before it is abandoned.", "A cart must be kept longer than it takes to be abandoned."). Without `settings.manage` the form is read only. See [shop settings](shop-settings.md).

### Reminder emails (since 2026-12-27)

Brief: `docs/integration/prompts/admin-panel-cart-reminders.md` in `radhe-api`; backend rules: section 8 of [`reference/backend/shopping-carts.md`](../reference/backend/shopping-carts.md). A reminder is marketing: the API sends it only to a customer with a yes to marketing emails in force (since 2026-12-28 whichever words it was given to; from 2026-12-27 until then only a yes whose words named reminders of a cart), and checks that again when the email leaves. **The panel never works out whether a reminder may go:** it shows `reminder.allowed` and `reminder.reason` of the API.

**"Send reminder"** (`SendReminderButton` in `reminders.tsx`), in the list (an icon button in the column "Reminder", and a button on the phone card) and in the box "Reminders" of a cart:

- Shown only with `carts.manage`, and only on a cart with `status: "abandoned"`.
- Enabled when `reminder.allowed`. Else disabled, with the reason as its hint (`reminderHint` in `carts.ts`): `recording_off` "Cart recording is switched off", `not_abandoned` "The cart is not abandoned", `no_email` "No email address is known for this cart", `email_not_verified` "The email address is not confirmed", `no_marketing_consent` "The customer has not agreed to marketing emails", `reminded_recently` "A reminder was sent in the last 24 hours", `nothing_to_order` "No product of this cart can be ordered any more". **A reason the panel does not know is shown as its plain name,** never as an error. The reason `consent_without_reminders` left the API on 2026-12-28 and has no text any more.
- It asks once ("Send a reminder email to this customer?", with the Cart ID and the customer), then `POST /shopping-carts/{id}/reminder`. `201`: the toast "Reminder queued" (by the `status` of the answer: `reminderOutcome`), and the carts are read again. `409 CART_REMINDER_NOT_ALLOWED`: the dialog closes and a notice "The reminder was not sent" shows the hint of `details.reason`; the carts are read again, so the button then has the answer of the API.

**The box "Reminders"** of a cart lists `reminders.items`, the oldest first: Automatic or By hand (with the admin for one sent by hand), the status as a badge (`queued` Waiting, `sent` Sent, `failed` Failed, `skipped` Not sent), "Queued" with `at`, "Sent" with `sentAt`, the language, and `reason` as the sentence of the API. The header shows "Recovered by reminder" when `reminders.recovered`. For an abandoned cart it says "A reminder email may go to this cart." or "No reminder email may go: <hint>." above the button; without `carts.manage` a line names the permission.

**The figures** (`ReminderFigures`, card "Reminder emails" of Cart Analytics): five tiles Reminders sent (`sent`), Carts reminded (`cartsReminded`), Recovered carts (`recoveredCarts`), **Recovered by reminders** (`recoveredRevenue`, cents) and Recovery rate (`recoveryRate`, as answered); a small table Automatic against By hand from `byKind` (Sent, Recovered carts, Recovered by reminders); a muted line "Also queued in this period: … waiting, … failed, … not sent." for `queued`, `failed` and `skipped` above zero; and the sentence "A paid order counts for the last reminder sent within `attributionDays` days before the payment, and only once." "Recovered by reminders" is not the tile "Recovered revenue" of the carts, which counts every converted cart that had been abandoned, reminded or not.

**The settings** (`ReminderSettingsForm` in `reminder-settings.tsx`, section "Abandoned Cart Reminders" of Cart Analytics, on `GET` and `PUT /shopping-carts/reminders/settings`):

- The switch "Send reminders automatically" (`automatic`), "Send after" in hours (`afterHours`, 1 to 720), Subject (`subject.en`, `subject.de`, 1 to 150 characters) and Message (`message.en`, `message.de`, 1 to 2000 characters, a plain multi-line field: no editor, no HTML).
- "Rules that are fixed", in sentences with the numbers of `rules` (`automaticWindowHours`, `manualGapHours`, `linkDays`), and the note "Who gets a reminder": "Every customer with a yes to marketing emails in force can be reminded, whatever words they agreed to.", then the heading above the box (`consent.label.en`, since 2026-12-28), the words (`consent.text.en`) and their version. `consent.coversFromVersion` is 1 and is not shown.
- Saving sends only what changed, a single language included (`reminderSettingsPatch`). The panel checks the limits; that the reminder must go before the record of the cart is deleted is the API's rule: its `400 VALIDATION_FAILED` names no field, so the sentence of the API is shown in a notice "The hours do not fit the settings". Without `settings.manage` the fields are locked and the button is disabled.
- **Preview** (card "Preview and test email", with a switch English / German): `POST /shopping-carts/reminders/preview` with the subject and the message of the form as they stand, saved or not; the subject and the HTML are shown by `EmailPreviewFrame` (a sandboxed `iframe` with `srcdoc`). It needs only `carts.read`. Changing the language asks again when a preview is open. Texts that are empty or too long are not sent: "Write the subject and the message in English first."
- **Send test email:** a field for the address (empty: the admin's own) and the button, `POST /shopping-carts/reminders/test` with the same body and `to`; "Sent to …" with `test.to`, or the message of the API on `503 EMAIL_TEST_FAILED`. It needs `settings.manage`.

## Rules and calculations

- Amounts are cents; percentages are printed as answered. The panel adds, divides and compares nothing, with these exceptions, none of them a figure of its own: the cart value filter turns euros into cents; the history is shown in reverse order; the loss between two steps of the funnel is 100 minus the API's `fromPrevious` (the brief asks for it); "Not known" is moved to the end of its list; and the length of a bar is the row's part of the longest row.
- A status is never worked out here. After the periods are saved the next read answers every cart by the new periods.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/shopping-carts` | The list and the counts of the tabs | `api.shoppingCarts.list` |
| `GET /v1/admin/shopping-carts/{id}` | One cart | `api.shoppingCarts.get` |
| `GET /v1/admin/shopping-carts/analytics` | Cart Analytics | `api.shoppingCarts.analytics` |
| `GET /v1/admin/shopping-carts/settings` | The periods | `api.shoppingCarts.settings` |
| `PUT /v1/admin/shopping-carts/settings` | Saving the periods | `api.shoppingCarts.putSettings` |
| `GET /v1/admin/shopping-carts/reminders/settings` | The settings of the reminders, the fixed rules, the words of the consent | `api.shoppingCarts.reminderSettings` |
| `PUT /v1/admin/shopping-carts/reminders/settings` | Saving what changed of them | `api.shoppingCarts.putReminderSettings` |
| `POST /v1/admin/shopping-carts/reminders/preview` | The preview with the texts of the form | `api.shoppingCarts.previewReminder` |
| `POST /v1/admin/shopping-carts/reminders/test` | The test email | `api.shoppingCarts.testReminder` |
| `POST /v1/admin/shopping-carts/{id}/reminder` | "Send reminder" | `api.shoppingCarts.sendReminder` |

Query keys: `queryKeys.shoppingCarts.list`, `.detail`, `.analytics`, `.settings`, `.reminderSettings`. Saving the periods puts the answer into the cache and invalidates `queryKeys.shoppingCarts.all`. Saving the reminder settings puts the answer into the cache and reads the periods again; "Send reminder" invalidates `queryKeys.shoppingCarts.all` whether it went or was refused. `ANALYTICS_RANGE_INVALID` shows as "The API refused this period".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/carts/carts-view.tsx` | The list with its tabs, filters and cards |
| `src/features/carts/cart-filters.tsx` | The filters Created, Cart value, Brand, Product and "More filters" (operating system, browser) |
| `src/features/carts/cart-view.tsx` | The page of a cart |
| `src/features/carts/visit.tsx` | `DeviceLabel`, `SourceLabel`, `VisitLine`, `StepBadge` and the box `VisitCard` |
| `src/features/carts/cart-analytics-view.tsx` | Cart Analytics |
| `src/features/carts/cart-insights.tsx` | The analysis of the visit: funnel, breakdowns, discount codes, weekdays and hours, time to buy |
| `src/features/carts/carts.ts` | The views, the words (also of the visit: `kindLabel`, `discountReasonText`, `valueBandLabel`, `durationText`), `cartFilterProblem`, `cartFiltersOf`, `cartEventText`, and the words of the reminders: `reminderHint`, `reminderKindLabel`, `reminderStatus`, `lastReminderText`, `reminderOutcome` |
| `src/features/carts/reminders.tsx` | `ReminderMarks`, `SendReminderButton`, the box `RemindersCard` and the figures `ReminderFigures` |
| `src/features/carts/reminder-settings.tsx` | The section "Abandoned Cart Reminders": the form, the preview and the test email |
| `src/features/carts/queries.ts` | The reads and the writes |
| `src/features/settings/shopping-carts-section.tsx` | The tab of the Shop Settings |
| `src/lib/api/endpoints/shopping-carts.ts`, `src/lib/api/types/carts.ts` | Endpoint functions and types |
| `src/lib/status/index.ts` | The status tables `cart`, `cartCheckout` and `cartStep` |
| `src/features/carts/carts-flows.test.tsx` | The rules, the mock API and every page above |
| `src/features/carts/reminders-flows.test.tsx` | The reminder emails: the mock API, the form, the button in the list and on the cart, the box, the figures |
| `mocks/modules/shopping-carts.ts` | The mock API: the ten routes with the filters of the visit, `insights` and the reminders, and about fourteen demo carts in every state, one of them without a visit |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** No browser spec opens the pages.
- No cart can be changed or deleted: the API offers neither.
- **The reminder emails were never sent by the real API from the panel,** and the preview was only seen as the mock's simple HTML, not as the real email.
- The hint of `reminded_recently` says "in the last 24 hours" as the brief words it; the number is not taken from `rules.manualGapHours` there.
- The words of the consent are shown in English (`consent.text.en`), the language of the panel.
- The mark of the list counts the reminders of the record (`reminders.count`), also one that was not sent; its hint says how the last one ended.
- The brand filter takes the whole name of a brand, as the API does; a part of a name finds nothing.
- The list does not jump to a new cart between two reads; it shows what the API answered at most 30 seconds ago.
- **Device and source are not columns of their own** (see "The list"); they cannot be sorted by, which the API does not offer either.
- **A discount code of a cart links to the list of codes, not to the code:** `discount` and `insights.discountCodes` name the code without its id.
- **The texts are English,** like the rest of the panel: only the Billing area speaks a second language (`useUiText`), and these pages are outside it.
- In the charts of weekdays and hours the converted carts are in the tooltip and in the screen-reader table, not drawn as a second bar.
