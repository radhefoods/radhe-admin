# Back-in-stock emails ("Notify me")

A customer who finds a pack size sold out asks to be told when it can be ordered again, and gets **one email** when it can. Visitors ask with an email address and confirm it by a link first; signed-in customers ask with the address of their account. **A request is kept only while it waits**: it is deleted when its email was sent, when it is taken back and when it waited twelve months. The admin sees who waits for what, which is also what customers want that the shop does not have, and sets the rules.

| | |
| --- | --- |
| **Status** | Implemented. Off until the admin switches it on (`enabled`), and the emails go out by themselves only while `automatic` is on |
| **Since** | 2026-11-25; requests deleted at their end, the confirmation of a visitor always on, twelve months at most since 2026-12-26 |
| **Code** | `src/modules/stock-alerts`; the two emails in `src/mail/templates/stock-alert.templates.ts`; the announcement of arriving stock in `src/modules/catalog/products/stock-arrival.registry.ts` |
| **Collection** | `stockAlerts`; the emails are records of `notifications` |
| **Setting** | `stock_alerts` |
| **Permissions** | `notifications.read`, `notifications.manage` |
| **Admin panel** | Built; to follow the deletion rules ([prompt](../integration/prompts/admin-panel-compliance-2026-12-26.md)) |
| **Retail website** | Built; small changes ([prompt](../integration/prompts/retail-website-compliance-2026-12-26.md)) |
| **Tests** | `test/stock-alerts.e2e-spec.ts`, `src/modules/stock-alerts/stock-alert-rules.spec.ts`; the delivery reports in `test/ses-events.e2e-spec.ts` |

When a pack size can be ordered is the rule of [stock](stock.md); how an email is queued, sent and retried is in [notifications](notifications.md).

## 1. Rules

**Who can ask, and for what**

- A request is for **one pack size** (`variantId`), never for a product as a whole: 1 kg can be back while 5 kg is not.
- A request is possible when the shop shows the pack size (the product is `active`, the pack size switched on) and it **cannot be ordered at this moment**: sold out, or the product switched off for ordering (`ordering.canOrder` is `false`, [stock](stock.md)). A pack size that can be ordered answers `409 STOCK_ALERT_NOT_NEEDED`; one the shop does not show answers `404 PRODUCT_VARIANT_NOT_FOUND`.
- **A signed-in customer** asks with the address of the account. The request counts at once. A blocked account answers `403 CUSTOMER_BLOCKED`.
- **A visitor** asks with an email address and must agree to get the email (`consent: true`). The address gets one email with a link, and the request counts once the link is used (double opt-in): nothing else is ever sent to an address nobody confirmed. **This is always so since 2026-12-26**: the setting `guestConfirmation` is still answered, always `true`, and no longer read. A request that is not confirmed deletes itself after 7 days (`UNCONFIRMED_TTL_MS`).
- The same holds for a customer who is **not signed in**: an address typed into the visitor's form is a visitor's address, whoever it belongs to.
- **One request per address and pack size** (a unique index). Asking again while waiting changes nothing and sends nothing. A visitor is answered the same `202` whether or not the address was waiting already, so nobody finds out what another person waits for by typing their address.
- An address waits for at most 50 pack sizes at a time (`MAX_WAITING_ALERTS_PER_EMAIL`) and has at most 5 requests that wait for their confirmation (`MAX_UNCONFIRMED_ALERTS_PER_EMAIL`): `409 STOCK_ALERT_LIMIT_REACHED`.
- A customer who signs in and asks for a pack size the same address asked for as a visitor takes that request over; the account proves the address, so an unconfirmed one counts from then on.

**When the email goes out**

- A pack size is **back** when the shop shows it, it can be ordered by the rule the cart uses, and it has at least `minStock` units (default 1). A product that is held back until its information is complete (the purchase check, [supplier import and pricing](supplier-import-and-pricing.md#before-a-product-is-sold)) counts like one that is switched off: a customer can ask, and nobody is told while it is held.
- **Two checks find a pack size that is back.**
  - **At once, when units come in.** Every place that writes stock (the stock service and the bulk service: the admin panel, a spreadsheet import, the supplier's file, a cancelled order, a return) announces the pack sizes whose stock went up (`StockArrivalRegistry`). Five seconds later (`STOCK_ARRIVAL_DELAY_MS`), so that the changes of one action are taken together, those pack sizes are looked at and their customers are told. Announcing never fails and never waits: a change of stock is not slowed down or undone by it.
  - **Every five minutes, the whole catalogue** (`STOCK_ALERT_INTERVAL_MS`, and with every `POST /v1/jobs/run`). This run catches what no change of stock announces: a product switched on again, a pack size enabled, a product that is no longer held back, and a check that was lost with its process.
- **One email per request.** The email is queued under a key of its own (`back_in_stock:<request>:<round>`), and the queue takes a key once: a run that stops half way, two runs at the same moment, or the two checks above together cannot send a second one. Customers are told in the order they asked.
- **A customer counts as told when the email provider has taken the email, not before.** While the email is in the queue the request keeps waiting (`active`) and remembers its email (`notification`). The queue reports how the sending ended (`NotificationOutcomeRegistry`): taken by the provider, **the request is deleted at once** (section "When a request is deleted"). An email that failed for good, was skipped or was withdrawn leaves the request `active`: the admin sees the failed email on the request, and nobody is recorded as told who was not.
- **A failed email is not lost and not doubled.** The automatic checks leave it alone: the queue has tried it six times already. It is sent again by "Notify now" for its pack size (counted as `retried`) or by retrying the message in the list of notifications; when the provider takes it, the request is deleted.
- **What became of the email afterwards** (delivered, bounced, marked as spam) is not known from sending it. Where Amazon SES reports it, it is shown as `notification.delivery` ([notifications](notifications.md#delivery-what-became-of-an-email)).
- **Waves.** With `perUnit: 0` (the default) everybody who waits is told at once. With `perUnit` above 0 one run tells `max(1, stock × perUnit)` customers per pack size, the ones who asked first; the rest follow in later runs while the pack size is still back. Example, confirmed by `stock-alert-rules.spec.ts`: 3 units in stock and `perUnit: 5` tell 15 customers in this run.
- One run queues at most 2000 emails (`MAX_EMAILS_PER_RUN`); what is left follows in the next.
- **Asking again later is a new request**: the old one is gone. It gets a new email when the pack size is back again.
- With `automatic: false` **nothing goes out by itself**, neither at once nor with the run: the admin tells the customers of a pack size by hand ("Notify now"). A run then answers `skipped: "automatic_off"` and looks at no pack size; requests that waited too long are still deleted.
- A request that waited longer than `expireAfterDays` without an email is deleted. The requests of a pack size that left the catalogue are deleted by the run.
- While `enabled` is `false` nobody can ask and nothing is sent by itself (a run answers `skipped: "disabled"`); the requests that wait are kept and go on when it is switched on again.

**When a request is deleted** (the owner's rules of 2026-12-26, for visitors and customers alike)

| When | What happens |
| --- | --- |
| **The email was sent** (the provider took it) | The request is deleted at once. The email stays in the list of notifications, as every email does |
| **The customer takes it back** (the account, or the unsubscribe link) or the admin cancels it | Deleted at once. The answer still says what was taken back (`status: "cancelled"`), built from the request before it went |
| **It waited twelve months** without an email (`expireAfterDays`, at most 365) | Deleted by the run. The admin can set fewer days, never more; an older "0: never" counts as 365 |
| The pack size left the catalogue | Deleted by the run |
| A visitor never confirmed | Deletes itself after 7 days |
| The account is closed | Its requests, and those of its address, are deleted |

- **A visitor's request is the only place its email address is kept**, so deleting the request deletes the address with it. **A customer's address belongs to the account** and stays there: only the request goes.
- Requests that had ended before 2026-12-26 and were still on record (`notified`, `cancelled`, `expired`) are deleted by the first run after the release (`run.purged`).
- What is kept of an answered request is its email in `notifications` (address, subject, when it was sent). The email log has no deletion rule of its own.
- **The unsubscribe link of the email "back in stock" still answers after its request is gone.** Its token carries what the answer needs (the pack size, the address), encrypted with a key derived from `LINK_HMAC_SECRET`, so no record is needed. With `all` it still takes back the other requests of the address.
- Taking back a request that is gone already answers `404 STOCK_ALERT_NOT_FOUND` (the account) or `404 STOCK_ALERT_TOKEN_INVALID` (an old link of the kind that names a record).

**The emails**

| Type | To | Says | Subject (English / German) |
| --- | --- | --- | --- |
| `back_in_stock_confirm` | A visitor's address | Please confirm the address; without the confirmation no further message comes. No unsubscribe link: nothing is subscribed yet | "Please confirm your notification" / "Bitte bestätigen Sie Ihre Benachrichtigung" |
| `back_in_stock` | Everybody who waits | The pack size with its brand and price, a button to its page, and that the email reserves nothing | "Back in stock: Basmati Rice (1 kg)" / "Wieder da: Basmati Reis (1 kg)" |

Both are in the language of the request. `back_in_stock` carries the unsubscribe link at its foot and as the `List-Unsubscribe` header. They are sent, retried and listed like every message ([notifications](notifications.md#3-the-queue)): six attempts, then `failed` with the reason, and the admin can retry.

**Taking a request back, and consent**

- A signed-in customer takes a request back in the account. A visitor uses the unsubscribe link of an email; with `all` every request of the address that still waits is taken back. A visitor who confirmed can also change their mind before the email comes: the answer to the confirmation link carries the token that takes the request back.
- The links need no sign-in. A token is the id of the request and a signature of it with `LINK_HMAC_SECRET`; the confirming and the unsubscribing link have different signatures, so one can never do the work of the other.
- The request records what was agreed to and when: `consent { source, at, confirmedAt, ip, userAgent }`, for as long as the request exists.
- This is not marketing consent: the one email is the service the customer asked for. It does not need `marketingOptIn` and does not set it.
- Closing an account deletes its requests, and those of its address.

**The settings** (`stock_alerts`, replaced as a whole)

| Field | Default | Means |
| --- | --- | --- |
| `enabled` | `false` | Whether customers can ask, and whether anything is sent |
| `automatic` | `true` | Whether the emails go out by themselves when a pack size is back |
| `guestConfirmation` | `true` | Always `true` since 2026-12-26, whatever is sent: a visitor confirms the address by a link first. Kept in the answer so that the panel does not break |
| `minStock` | `1` | Units a pack size must have before anybody is told (1 to 10,000) |
| `perUnit` | `0` | Emails per unit in stock and run; 0: everybody at once (0 to 1000) |
| `expireAfterDays` | `365` | Days after which a request that got no email is deleted: 1 to 365. A stored `0` or a value above 365 is read as 365. A value saved earlier (180 on the live shop) stays |

## 2. Statuses

| Status | Means | Next |
| --- | --- | --- |
| `unconfirmed` | A visitor asked; the confirmation link was not used yet. Deletes itself after 7 days | `active` (the link, or the same address asks while signed in), deleted |
| `active` | Waits for the pack size. Also while its email is in the queue, and after its email failed (`notification` says which) | deleted: when its email was sent, when taken back, after twelve months |
| `notified`, `cancelled`, `expired` | Ends of requests of before 2026-12-26, deleted by the next run. `cancelled` is also what the answer of a call that took a request back says | |

Since 2026-12-26 only `unconfirmed` and `active` requests are on record.

## 3. API

**Retail website**

<!-- docs:routes /v1/store/stock-alerts /v1/store/me/stock-alerts -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/store/stock-alerts` | Public | Ask for an email when a pack size is back, without an account |
| POST | `/v1/store/stock-alerts/confirm` | Public | Confirm the address of a request, with the token of the email |
| POST | `/v1/store/stock-alerts/unsubscribe` | Public | Take a request back, with the token of the email |
| GET | `/v1/store/me/stock-alerts` | Customer | What the customer waits for, newest first |
| POST | `/v1/store/me/stock-alerts` | Customer | Ask for an email when a pack size is back |
| DELETE | `/v1/store/me/stock-alerts/{id}` | Customer | Take a request back |

<!-- docs:end -->

| Call | Body | Answer |
| --- | --- | --- |
| `POST /v1/store/stock-alerts` | `{ variantId, email, consent: true, locale? }` | `202 { variantId, productId, confirmationRequired }`. `confirmationRequired: true`: the address gets the confirmation email (none comes to an address that waits already). 10 calls per minute per IP |
| `POST /v1/store/stock-alerts/confirm` | `{ token }` (from the link `/stock-alerts/confirm?token=…`) | `200 { alert, unsubscribeToken }`. Using the link twice changes nothing. 20 per minute |
| `POST /v1/store/stock-alerts/unsubscribe` | `{ token, all? }` (from the link `/stock-alerts/unsubscribe?token=…`, or `unsubscribeToken`) | `200 { alert, cancelled, waiting }`: how many requests were taken back by this call, and how many of the address still wait. 20 per minute |
| `GET /v1/store/me/stock-alerts` | `?locale=` | `{ items: [ own request ] }`: what the customer waits for, newest first |
| `POST /v1/store/me/stock-alerts` | `{ variantId, locale? }` | `201 { alert, created: true }`, or `200 { alert, created: false }` when the customer waited for it already. 30 per minute |
| `DELETE /v1/store/me/stock-alerts/{id}` | | `200 { alert }`, `cancelled`: the request is deleted. Another customer's request, or one that is gone already, answers `404 STOCK_ALERT_NOT_FOUND` |

`locale` (`en`, `de`) is the language of the emails; without it the `Accept-Language` header, for a customer the language of the account. `GET /v1/store/settings` carries `stockAlerts { enabled }`: the shop offers "Notify me" only while it is `true`.

**A visitor's request** (`alert` of confirm and unsubscribe): `variantId`, `productId`, `status`, `email` (masked: `gi***@example.com`), `requestedAt`. Never the id of the request.

**An own request:** `id`, `variantId`, `productId`, `status`, `requestedAt`, `product` (the pack size as listings show it, with `ordering`; `null` when it left the shop).

**Admin panel**

<!-- docs:routes /v1/admin/stock-alerts -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/stock-alerts/settings` | Admin: `notifications.read` | The rules of the back-in-stock emails |
| PUT | `/v1/admin/stock-alerts/settings` | Admin: `notifications.manage` | Set the rules of the back-in-stock emails |
| GET | `/v1/admin/stock-alerts/summary` | Admin: `notifications.read` | How many requests and emails there are of each status |
| GET | `/v1/admin/stock-alerts/demand` | Admin: `notifications.read` | What customers wait for: the demand per pack size |
| GET | `/v1/admin/stock-alerts` | Admin: `notifications.read` | Requests, newest first unless sorted |
| GET | `/v1/admin/stock-alerts/count` | Admin: `notifications.read` | How many requests match the filters of the list |
| POST | `/v1/admin/stock-alerts/run` | Admin: `notifications.manage` | Look for pack sizes that are back and queue the emails now |
| POST | `/v1/admin/stock-alerts/variants/{variantId}/notify` | Admin: `notifications.manage` | Tell the customers who wait for a pack size now |
| GET | `/v1/admin/stock-alerts/{id}` | Admin: `notifications.read` | One request, with its email |
| POST | `/v1/admin/stock-alerts/{id}/cancel` | Admin: `notifications.manage` | Take a request back |

<!-- docs:end -->

| Call | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/stock-alerts/settings` | | `{ settings }` |
| `PUT /v1/admin/stock-alerts/settings` | the six fields, all of them | `{ settings }`; `400 VALIDATION_FAILED` |
| `GET /v1/admin/stock-alerts/summary` | | `{ enabled, automatic, waiting, alerts: { unconfirmed, active, notified, cancelled, expired }, emails: { queued, sending, sent, failed, skipped, cancelled }, confirmations: { … } }`. `notified`, `cancelled` and `expired` are 0 once the old records are gone: **how many customers were told is `emails.sent`** |
| `GET /v1/admin/stock-alerts/demand` | `productId?`, `waitingOnly?` (default `true`), `page`, `limit` | `{ items, page, limit, total, totalPages }`: one row per pack size, the most wanted first |
| `GET /v1/admin/stock-alerts` | `status?`, `variantId?`, `productId?`, `customerId?`, `source?` (`account`, `guest`), `q?` (the beginning of the address or of the SKU), `limit`, `cursor`, `sort` (`createdAt`, `requestedAt`, `status`) | `{ items, nextCursor }` |
| `GET /v1/admin/stock-alerts/count` | the same filters | `{ total }` |
| `GET /v1/admin/stock-alerts/{id}` | | `{ alert }` |
| `POST /v1/admin/stock-alerts/{id}/cancel` | `{ reason? }` | `{ alert }` with `status: "cancelled"`: the request as it was, which is deleted. A second call answers `404 STOCK_ALERT_NOT_FOUND` |
| `POST /v1/admin/stock-alerts/run` | | `{ run: { checked, back, queued, expired, removed, purged, skipped? } }`: what the scheduled run does, at once. `expired`: deleted after waiting too long; `removed`: deleted because the pack size left the catalogue; `purged`: old ended requests deleted. `skipped` is there only when no pack size was looked at, and says why: `disabled` (`enabled` is off) or `automatic_off` |
| `POST /v1/admin/stock-alerts/variants/{variantId}/notify` | | `{ waiting, queued, retried, pending }`: tells the customers who wait for the pack size now. `waiting`: requests that waited; `queued`: emails queued by this call; `retried`: emails that had failed and were queued again; `pending`: emails of an earlier call that are still on their way. Works while `automatic` is off; `minStock` does not count, one unit that can be ordered is enough. A customer who was told is not told again: a second call answers `queued: 0` |

**A request, for the admin:** `id`, `status`, `email`, `source`, `customerId`, `customer`, `locale`, `product { productId, variantId, sku, name, displayName, packSize, brand, inCatalogue }`, `requestedAt`, `requests` (how often this address asked for this pack size), `consent { at, confirmedAt, ip }`, `notifiedAt`, `trigger` (`automatic`, `manual`), `notifiedBy`, `notification { id, status, sentAt, delivery { status, at, detail } | null, attempts, lastError } | null`, `closedAt`, `closedBy` (`customer`, `admin`, `system`), `closedByAdmin`, `closeReason`, `expiresAt` (while unconfirmed), `createdAt`.

**A row of the demand:** the `product` fields, then `waiting`, `unconfirmed`, `notified`, `total`, `firstRequestedAt`, `lastRequestedAt`, `stock`, `productStatus`, `isAvailable`, `isEnabled`, `canOrder`, `isBack` (the emails would go out now).

**The emails themselves** are notifications: `GET /v1/admin/notifications?type=back_in_stock` lists them (also `productId=`), `POST /v1/admin/notifications/{id}/retry` sends a failed one again ([notifications](notifications.md#6-api)).

### Errors

| Code | Status | When |
| --- | --- | --- |
| `STOCK_ALERTS_DISABLED` | 409 | The shop does not offer the emails (`enabled: false`) |
| `STOCK_ALERT_NOT_NEEDED` | 409 | The pack size can be ordered now (`details.ordering`) |
| `PRODUCT_VARIANT_NOT_FOUND` | 404 | The pack size is not in the shop |
| `STOCK_ALERT_LIMIT_REACHED` | 409 | 50 waiting requests of the address (`details.maximum`), or 5 unconfirmed ones (`details.unconfirmed: true`) |
| `STOCK_ALERT_TOKEN_INVALID` | 404 | The link is not genuine, or it names a request that is gone: never confirmed, answered, taken back or deleted after twelve months |
| `STOCK_ALERT_NOT_FOUND` | 404 | No such request, or not the customer's own |
| `STOCK_ALERT_NOT_IN_STOCK` | 409 | The admin wants to tell customers about a pack size that cannot be ordered (`details.ordering`) |
| `CUSTOMER_BLOCKED` | 403 | A blocked account asks |
| `VALIDATION_FAILED` | 400 | No `consent: true`, no valid address, an unknown field |

## 4. Admin panel

A page "Back in stock" under Communication, for `notifications.read`; the actions need `notifications.manage`.

- **Summary** from `GET /v1/admin/stock-alerts/summary`: customers waiting, emails sent, emails failed (a link to the notifications list with `type=back_in_stock&status=failed`), and a notice while `enabled` is `false`.
- **Demand** (the first tab) from `GET …/demand`: product, pack size, SKU, brand, waiting, told, stock, and a badge from `canOrder` and `isBack`. A row opens the requests of the pack size (`GET /v1/admin/stock-alerts?variantId=`). "Notify now" on a row calls `POST …/variants/{variantId}/notify` and says what happened from the four numbers: "`queued` emails are being sent", and where they are above 0 "`retried` failed emails are being sent again" and "`pending` are still on their way"; all three 0 with `waiting` 0: "Nobody is waiting for this pack size." `409 STOCK_ALERT_NOT_IN_STOCK`: "This pack size cannot be ordered, so nobody is told about it." The requests are read again a few seconds later: a request becomes `notified` when the email provider has taken its email.
- **Requests** (the second tab) from `GET /v1/admin/stock-alerts`: the status filter (`active` by default), `source`, the search, and per row the address, the customer (a link) or "Guest", the pack size, the date, the status, and how the email went: `notification.status` with `lastError`, and `notification.delivery` where there is one (`delivered`, `bounced`, `complained`, `rejected`, `delayed`, with `detail`). A request that is `active` with a `failed` email is one to look at: "Notify now" on its pack size sends the email again. "Cancel" for a request that waits, with an optional reason.
- **Rules** (`GET` / `PUT …/settings`): the fields with the explanations of the table in section 1. `guestConfirmation` is no longer a switch: show "Visitors always confirm their address" or leave it out. `expireAfterDays` takes 1 to 365.
- **A standing notice** while `enabled` is `true` and `automatic` is `false` (both in the summary): "Automatic sending is off. Customers are told only when you press 'Notify now'."
- **"Check now"** calls `POST …/run` and shows the five numbers of `run`. With `run.skipped` it says instead why nothing was looked at: `automatic_off`: "The emails are not sent by themselves, so nothing was checked. Switch that on in the rules, or use 'Notify now'."; `disabled`: "Back-in-stock emails are switched off."
- On the page of a product, a line per pack size from `GET …/demand?productId=…&waitingOnly=false` is optional.

## 5. Retail website

- Read `stockAlerts.enabled` from `GET /v1/store/settings`. While it is `false`, show nothing of this feature.
- **On a product page and a product card**, for the chosen pack size with `ordering.canOrder: false`: a "Notify me" control in place of "Add to cart".
  - Signed in: one click, `POST /v1/store/me/stock-alerts`. `201` or `200`: "We will email you at `<address of the account>` when it is back." The control then reads "We will notify you" with "Cancel" (`DELETE /v1/store/me/stock-alerts/{id}`). Which pack sizes the customer waits for comes from `GET /v1/store/me/stock-alerts`.
  - Not signed in: a field for the email address and a required checkbox with the text of what is agreed to, then `POST /v1/store/stock-alerts`. `202` with `confirmationRequired: true`: "Please check your inbox and confirm your address." With `false`: "We will email you when it is back."
  - `409 STOCK_ALERT_NOT_NEEDED`: the pack size came back meanwhile: reload the product and show "Add to cart". `409 STOCK_ALERT_LIMIT_REACHED`: with `details.unconfirmed` "Please confirm the requests we already emailed you about first", otherwise "You are waiting for the maximum number of products". `409 STOCK_ALERTS_DISABLED` and `404`: hide the control. `429`: "Please try again in a moment."
- **Two pages the emails link to**, both without sign-in, not indexed and with `referrer: no-referrer` (the address carries a token): `/stock-alerts/confirm?token=…` calls `POST /v1/store/stock-alerts/confirm` once from the browser and shows "Confirmed" with a link to the product (`alert.productId`), keeping `unsubscribeToken` for a "Cancel this notification" link; `/stock-alerts/unsubscribe?token=…` shows a button that calls `POST …/unsubscribe` (nothing before the button is pressed: programs that check the links of an email open them), then "You will not be notified", and, while `waiting` is above 0, a second button for the other requests of the address (`all: true`). `404 STOCK_ALERT_TOKEN_INVALID`: "This link is no longer valid."
- **The account** gets a list "Notifications" from `GET /v1/store/me/stock-alerts`: the product card of each request with "Cancel"; empty: "You are not waiting for any product."
- Send `locale` with every call, so the email comes in the language of the page.

## 6. Data and connections

- `stockAlerts`: one record per address and pack size **while the address waits**: `productId`, `variantId`, `sku`, `email`, `customerId`, `locale`, `status`, `consent`, `requestedAt`, `cycle`, and its email (`notificationId`, from the moment it is queued; `trigger`, `notifiedBy`). Indexes in [database-indexes](../architecture/database-indexes.md).
- The emails are records of `notifications` with the types `back_in_stock` and `back_in_stock_confirm`, the product in `productId`, and the keys above as `dedupeKey`.
- The feature reads the catalogue and never writes to it; it reads no orders and changes no stock. The catalogue does not know the feature either: it announces arriving stock to whoever listens (`StockArrivalRegistry`), and the queue reports the end of an email to whoever queued it (`NotificationOutcomeRegistry`).
- Deploying: `npm run db:indexes` creates the indexes of the collection ([deployment](../architecture/deployment.md#5-commands-for-the-server)).

## 7. Code map

<!-- docs:files src/modules/stock-alerts -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/stock-alerts/admin-stock-alerts.controller.ts` | Controller | "Tell me when it is back", for the admin. |
| `src/modules/stock-alerts/stock-alert-rules.spec.ts` | Unit tests | 19 tests |
| `src/modules/stock-alerts/stock-alert-rules.ts` | Rules and helpers | The rules of "tell me when it is back", without a database. |
| `src/modules/stock-alerts/stock-alert-view.service.ts` | Service | Turns requests into what the API answers. |
| `src/modules/stock-alerts/stock-alert.schema.ts` | Schema | A request to be told when a pack size can be ordered again. |
| `src/modules/stock-alerts/stock-alerts-jobs.service.ts` | Service | Looks for pack sizes that are back and queues the emails. |
| `src/modules/stock-alerts/stock-alerts.module.ts` | Module | "Tell me when it is back". |
| `src/modules/stock-alerts/stock-alerts.service.ts` | Service | "Tell me when it is back". |
| `src/modules/stock-alerts/store-stock-alerts.controller.ts` | Controller | "Tell me when it is back", for visitors. |
| `src/modules/stock-alerts/dto/stock-alert.dto.ts` | Requests | Request bodies and query parameters of the back-in-stock routes, with their validation. |

<!-- docs:end -->
