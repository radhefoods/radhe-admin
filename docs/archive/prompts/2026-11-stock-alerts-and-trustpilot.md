# Prompt for the admin panel agent: back-in-stock emails and Trustpilot

Copy everything below the line into the agent that works on the admin panel (`radhe-admin`).

---

You are working on the Radhe Foods admin panel (`radhe-admin`, Next.js). The API has two new features, both switched off until the admin switches them on in the panel. Build the screens for them.

1. **Back-in-stock emails.** A customer who finds a pack size sold out asks to be told when it can be ordered again, and gets one email when it can. The admin sees who waits for what (which is also what customers want that the shop does not have), sets the rules, and can tell the customers of a pack size by hand.
2. **Trustpilot.** A few days after a delivery Trustpilot emails the customer an invitation to review Radhe Foods, and the shop shows the TrustScore and the newest reviews. The admin sees whether the Trustpilot account works, sets the rules, and follows every invitation.

**Read first**, in the `radhe-api` repository (the sibling folder `../radhe-api`): [stock-alerts.md](../../features/stock-alerts.md) and [trustpilot.md](../../features/trustpilot.md), all of both; section 4 of each says what the panel does. Sections 35 and 36 of [admin-api.md](../../api/admin-api.md) list every call with its body and answer. This prompt is the summary; where they differ, the documents are right. If you cannot read that repository, ask for the files. All calls use the existing admin session and API client.

**Do not change the theme, colours, fonts, typography or any unrelated functionality.** Reuse what the panel has: the list, filter, pagination and detail patterns of `src/features/notifications` and `src/features/reviews`, the tables of `src/components/data/`, the settings cards (`src/features/settings/settings-card.tsx`), the navigation in `src/components/shell/nav.ts`, the API client and query keys in `src/lib/api/`.

## Part 1: Back-in-stock emails

A page **"Back in stock"** under Communication, shown for `notifications.read`; every action needs `notifications.manage`.

1. **Summary** (`GET /v1/admin/stock-alerts/summary`): customers waiting (`waiting`), emails sent and failed (`emails.sent`, `emails.failed`, the failed ones linking to the notifications list with `type=back_in_stock&status=failed`), and a notice "Switched off: customers cannot ask" while `enabled` is `false`.
2. **Tab "Demand"** (`GET /v1/admin/stock-alerts/demand`, pages with `page` and `limit`; `waitingOnly=false` as a toggle "Show pack sizes nobody waits for any more"): product, pack size, SKU, brand, `waiting`, `notified`, `stock`, and a badge: "Back in stock" for `isBack`, "Can be ordered" for `canOrder` alone, otherwise "Not available". A row opens the requests of that pack size.
   - **"Notify now"** on a row: `POST /v1/admin/stock-alerts/variants/{variantId}/notify` → `{ waiting, queued }`: "`queued` of `waiting` customers are being told." `409 STOCK_ALERT_NOT_IN_STOCK`: "This pack size cannot be ordered, so nobody is told about it."
3. **Tab "Requests"** (`GET /v1/admin/stock-alerts`, cursor pages; `GET …/count` for the total): filters `status` (default `active`), `source` (`account`, `guest`), `variantId`, `q` (the beginning of the address or of the SKU). Columns: address, customer (a link) or "Guest", pack size, asked at, status, and the email (`notification.status`, with `notification.lastError` for a failed one and a link to the notification). Detail from `GET …/{id}`: the consent (`consent.at`, `confirmedAt`), how often the address asked (`requests`), who told or closed it. **"Cancel"** for `unconfirmed` and `active`: `POST …/{id}/cancel` with an optional `reason`.
4. **Rules** (`GET` / `PUT /v1/admin/stock-alerts/settings`, the whole object each time): `enabled`, `automatic` ("Send by themselves when a pack size is back"), `guestConfirmation` ("Visitors confirm their address first"; warn when it is switched off: anybody can then enter anybody's address), `minStock` (1 to 10,000), `perUnit` (0 to 1000; 0 = "everybody at once"), `expireAfterDays` (0 to 3650; 0 = "never"). `400 VALIDATION_FAILED`: the messages of `error.details` at the fields.
5. **"Check now"**: `POST /v1/admin/stock-alerts/run` → `{ run: { checked, back, queued, expired, removed } }`; show the five numbers.
6. **Notifications list:** add the types `back_in_stock` and `back_in_stock_confirm` to the labels and the type filter (`src/features/notifications/labels.ts`).

## Part 2: Trustpilot

A page **"Trustpilot"**, shown for `reviews.read`; every action needs `reviews.manage`. A page of its own next to "Reviews", not a tab of it: order reviews and Trustpilot reviews are two things.

1. **Connection** (`GET /v1/admin/trustpilot/status`): four rows from `configured` ("API key", "API secret", "Business unit", "Business user": set or not set, never a value), what is still missing (`missing.display`, `missing.invitations`: names of server variables, with "These are set on the server, not here"), and the last test: three rows from `check.publicData`, `check.authentication`, `check.invitations`, each with a tick or its `error`, and `check.at`.
   - **"Test connection"**: `POST /v1/admin/trustpilot/check`.
   - **"Find our business unit"**: `POST /v1/admin/trustpilot/lookup` `{ domain }` → show `businessUnit.id` with its name, to be set on the server; "Trustpilot knows no such domain" for `null`.
2. **Settings** (`GET` / `PUT /v1/admin/trustpilot/settings`, the whole object each time): the switch `enabled`; under "Invitations": the switch, `delayDays` (0 to 90), `repeatAfterDays` (0 to 365; 0 = "after every order"), a template per language from `GET /v1/admin/trustpilot/templates` (with "Default of the account" = `null`), `senderName` and `replyTo` (empty = the company's); under "In the shop": `display.reviews`, `display.reviewCount` (1 to 20), `display.cacheMinutes` (15 to 1440).
   - `503 TRUSTPILOT_NOT_CONFIGURED`: "Trustpilot is not set up on the server" with `details.missing`. `409 TRUSTPILOT_SETTINGS_INVALID`: "Test the connection first: invitations can be switched on once the test passed." `400 TRUSTPILOT_SETTINGS_INVALID`: "Invitations need the integration to be switched on."
3. **Test invitation**: `POST /v1/admin/trustpilot/invitations/test` `{ email, name?, locale }` → "Trustpilot accepted it. Check the inbox." Say clearly that this sends a real invitation. `502 TRUSTPILOT_ERROR`: show `error.message` (what Trustpilot said).
4. **Statistics** (`GET /v1/admin/trustpilot/statistics`): TrustScore, stars, number of reviews, the distribution, the newest reviews with the reply, links to the profile, "read at `fetchedAt`", and `error` when the last reading failed. **"Refresh"**: `POST /v1/admin/trustpilot/refresh`. Empty state for `available: false`: "Nothing was read from Trustpilot yet."
5. **Invitations** (`GET /v1/admin/trustpilot/invitations`, cursor pages; counts per status from `status.invitations`): tabs by status; columns order (a link), customer or "Guest", address, language, due (`sendAt`), sent (`sentAt`), status, reason. Detail (`GET …/{id}`): every attempt of `history`. **"Send again"** for `failed` (`POST …/{id}/retry`), **"Withdraw"** for `scheduled` (`POST …/{id}/cancel`); `409 TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED`: reload the invitation.
6. **Order page:** a line "Trustpilot invitation: `status`" from `GET /v1/admin/trustpilot/invitations?orderNumber=…`, linking to the invitation. Nothing when there is none.

## Rules

- Both features are **off by default**; the pages must work while they are off, so that the admin can prepare.
- No new permission: `notifications.*` for back-in-stock, `reviews.*` for Trustpilot. Hide what the admin may not do.
- **Trustpilot's rule: every customer is invited alike.** No filter by rating, no bulk "withdraw", no text that suggests inviting only pleased customers, nothing that offers a reward for a review.
- Never show or ask for a Trustpilot key or secret: they live on the server.
- Give every new error code a text in `src/lib/api/error-text.ts` (`STOCK_ALERTS_DISABLED`, `STOCK_ALERT_NOT_IN_STOCK`, `STOCK_ALERT_NOT_FOUND`, `TRUSTPILOT_NOT_CONFIGURED`, `TRUSTPILOT_ERROR`, `TRUSTPILOT_SETTINGS_INVALID`, `TRUSTPILOT_INVITATION_NOT_FOUND`, `TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED`): an unknown code shows as a server error today.
- Loading: placeholders of the final size. Empty: one sentence that says why ("Nobody is waiting for a product."). Errors: the text of the code, with "Try again".

## How to work

Write your plan first (pages, components, API calls, states, where each existing file changes) and wait for my go before coding. Then implement, add tests in the style of the neighbouring `*.test.tsx` files, run the panel's lint, type check and tests, and report what you built, what you left out and anything in the documents that did not match the API.
