# Trustpilot

**Status:** Implemented (met only the mock API so far; the backend itself was never run against Trustpilot; the browser spec was never run)
**API reference:** section 36 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/trustpilot.md`](../reference/backend/trustpilot.md) · setting the account up: [`reference/backend/trustpilot-setup.md`](../reference/backend/trustpilot-setup.md)

A few days after a delivery Trustpilot emails the customer an invitation to review Radhe Foods, and the shop shows the TrustScore and the newest reviews. In the panel an admin sees whether the Trustpilot account works, sets the rules, reads the figures of the profile and follows every invitation. This is **separate from the order reviews** ([reviews](reviews.md)), which customers write in the shop and an admin moderates, and from the coins: nothing is given for a review on Trustpilot. The integration is **off until the account is on the server, the connection was tested and an admin switches it on**; the page works in each of those states. The brief is [`archive/prompts/2026-11-stock-alerts-and-trustpilot.md`](../archive/prompts/2026-11-stock-alerts-and-trustpilot.md).

Two rules hold for every screen of this feature:

1. **The account lives on the server.** The API key, the API secret, the business unit id and the business user id are environment variables of the API. The API answers only whether each is set. The panel has no field for any of them and never shows a value.
2. **Every customer is invited alike** (Trustpilot's rule for businesses). The panel has no filter by rating, no action on several invitations at once, and no wording that ties an invitation to what a customer thinks.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/trustpilot` | `src/app/(panel)/trustpilot/page.tsx` | `TrustpilotView` | A notice of the state, and four tabs kept in the address (`?tab=`): Connection, Settings, Statistics, Invitations. |

The address is `routes.trustpilot` in `src/lib/routes.ts`. "Trustpilot" follows "Reviews" in the Customers group of `src/components/shell/nav.ts`.

The detail of an invitation is a dialog on the Invitations tab, kept in the address as `?invitation=<id>`. The order page shows one line for the invitation of the order (below).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `reviews.read` | The page, the four tabs, the detail of an invitation, the line on the order page. |
| `reviews.manage` | "Test connection", "Find our business unit", "Save the settings", the test invitation, "Refresh", "Send again", "Withdraw". |

The page is wrapped in `RequirePermission permission="reviews.read"`. Without `reviews.manage`: the buttons stay visible, disabled, with a hint (`ActionButton`); the settings form is locked; the two cards that only act ("Find our business unit", "Test invitation") are not rendered (`Can`). The order page asks for the invitation only with `reviews.read`. No new permission was added. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### The notice above the tabs

From `GET /trustpilot/status`: "The Trustpilot account is not on the server yet" while the figures lack a variable; else "Switched off" while the integration is off; else "Invitations are switched off".

### Connection

`ConnectionTab`, from `GET /trustpilot/status`:

- **The account on the server:** four rows (API key, API secret, Business unit, Business user), each with the name of its variable and "Set" or "Not set". Below: the names still missing for the figures and for invitations, and "These are set on the server, not here."
- **Test of the connection:** "Test connection" calls `POST /trustpilot/check`. The three parts of the last test (Public data, Access token, Invitation API) each show a tick or what Trustpilot answered, with the time and the number of templates for service reviews. The button is disabled, with the names to set, while the figures lack a variable.
- **Find our business unit:** a field for the domain of the shop and "Find" (`POST /trustpilot/lookup`). The domain is cleaned first (`https://www.radhefoods.de/` becomes `www.radhefoods.de`) and must be a domain name. The answer shows the name, the domain, the id with a copy button and the number of reviews, and says to set the id on the server as `TRUSTPILOT_BUSINESS_UNIT_ID`; `null` shows "Trustpilot knows no such domain".

### Settings

`SettingsTab` is one form for the whole setting; saving sends all of it (`PUT /trustpilot/settings`). An empty text field is sent as `null`.

| Group | Fields |
| ----- | ------ |
| The integration | "Trustpilot is on" (`enabled`). |
| Invitations | "Delivered orders are invited" (`invitations.enabled`); days after the delivery (0 to 90); days before the same address is invited again (0 to 365; 0 reads "Every delivered order is invited"); a template per language; sender name (at most 80 characters); reply address. |
| In the shop | "The shop is given the newest reviews" (`display.reviews`); number of reviews (1 to 20); minutes the figures are kept (15 to 1,440). |

- **A switch that is off cannot be switched on while its part of the account is missing**; its hint names the variables. A switch that is on can always be switched off.
- Switching the integration off switches the invitations off in the form, in view, before saving.
- The templates come from `GET /trustpilot/templates`, asked only once the four variables are set; the first choice is "Default of the account" (`null`). A saved template Trustpilot no longer lists stays in the list, so that saving never drops it. When the list cannot be read, the reason and "Try again" stand next to the fields.
- Sender name and reply address show the name and email of the company settings as placeholders (when the role may read the shop settings).
- What the API refuses is shown above the save button: `503 TRUSTPILOT_NOT_CONFIGURED` with the missing names; `409 TRUSTPILOT_SETTINGS_INVALID` "Test the connection first: invitations can be switched on once the test passed."; `400 TRUSTPILOT_SETTINGS_INVALID` "Invitations need the integration to be switched on."

### Test invitation

A card under the settings (`POST /trustpilot/invitations/test`): an address, an optional name, a language. A warning says **"This sends a real invitation"**; the button reads "Send a real invitation". On success: "Trustpilot accepted it. Check the inbox." with the language, the template and the reference. `502 TRUSTPILOT_ERROR` shows "Trustpilot said: …" with what Trustpilot answered. It works while the integration is off and is not kept in the list.

### Statistics

`StatisticsTab`, from `GET /trustpilot/statistics`: TrustScore, stars and number of reviews; the reviews by stars with their share; **the newest reviews as Trustpilot shows them** (every review that was read, in Trustpilot's order, whatever its stars, with the reply of the company and a "Verified" mark); the addresses of the profile per language; when the figures were read; and the reason when the last reading failed. "Refresh" calls `POST /trustpilot/refresh`; when it fails, what was read before stays. With `available: false` the tab shows "Nothing was read from Trustpilot yet."

### Invitations

`InvitationsTab` lists `GET /trustpilot/invitations`, by cursor (50 per request) with the total of `…/count`.

- **By status:** six buttons with the counts of `GET /trustpilot/status` (Scheduled, Sending, Sent, Failed, Skipped, Withdrawn); a pressed one narrows the list.
- A search for the beginning of the email address (from two characters), and chips for an order or a customer that a link brought along. Sorts: newest, oldest, due first, due last, by status.
- Columns: order (a link), customer or "Guest", email address, language, due, sent, status with the reason or the error.
- **The address opens the detail** (`InvitationDialog`, `GET …/{id}`): the facts of the invitation and **every attempt** (`history`) with its outcome, the HTTP status and the error.
- **"Send again"** for a failed invitation and **"Withdraw"** for one that waits, each confirmed for that one invitation. `409 TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED` reloads the invitation and says that it moved on.

Reasons as the panel words them (`reasonText`): `recently_invited`, `no_address`, `not_paid`, `order_cancelled`, `order_not_delivered`, `order_gone`, `too_late`, `account_closed`, `by_admin`.

### On the order page

`OrderTrustpilotLine` (in `src/features/orders/order-view.tsx`, under the review of the order): "Trustpilot invitation: *status*", with the reason and a link to the invitation. Nothing is shown without an invitation, and nothing is asked without `reviews.read`.

## Rules and calculations

The panel decides nothing about who is invited or when: the rules are the API's ([backend rules](../reference/backend/trustpilot.md)). It calculates only the share of each number of stars for the bars (`distributionRows`).

Checked before sending (`settings-schema.ts`, `TRUSTPILOT_RULES` in `src/lib/api/types/trustpilot.ts`): the four numbers are whole numbers inside the limits above; the sender name stops at 80 characters; the reply address is an email address or empty; the test invitation needs an address; the lookup needs a domain name. The names of the form fields are those of the API, so a `VALIDATION_FAILED` answer lands on its field.

The stars of the profile are written as the number Trustpilot gives (in halves), not as star icons, which the panel's `Stars` would round.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/trustpilot/status` | The notice, the Connection tab, the counts of the Invitations tab, what a switch is blocked by | `api.trustpilot.status` |
| `POST /v1/admin/trustpilot/check` | "Test connection" | `api.trustpilot.check` |
| `POST /v1/admin/trustpilot/lookup` | "Find our business unit" | `api.trustpilot.lookup` |
| `GET`, `PUT /v1/admin/trustpilot/settings` | The settings form | `api.trustpilot.getSettings`, `putSettings` |
| `GET /v1/admin/trustpilot/templates` | The template fields | `api.trustpilot.templates` |
| `POST /v1/admin/trustpilot/invitations/test` | The test invitation | `api.trustpilot.testInvitation` |
| `GET /v1/admin/trustpilot/statistics` | The Statistics tab | `api.trustpilot.statistics` |
| `POST /v1/admin/trustpilot/refresh` | "Refresh" | `api.trustpilot.refresh` |
| `GET /v1/admin/trustpilot/invitations`, `…/count` | The Invitations tab; the line on the order page (`orderNumber`) | `api.trustpilot.listInvitations`, `countInvitations` |
| `GET /v1/admin/trustpilot/invitations/{id}` | The detail of an invitation | `api.trustpilot.getInvitation` |
| `POST …/invitations/{id}/retry`, `…/cancel` | "Send again", "Withdraw" | `api.trustpilot.retryInvitation`, `cancelInvitation` |

The functions are in `src/lib/api/endpoints/trustpilot.ts`. Query keys: `queryKeys.trustpilot.settings`, `status`, `templates`, `statistics`, `invitations(query)`, `invitationCount(query)`, `invitation(id)`.

- The templates are not retried by themselves and are not asked again when the window gets the focus: an answer of Trustpilot is not a hiccup.
- "Send again" and "Withdraw" reload the invitations and the status (`invalidation.trustpilotInvitation`).
- `TRUSTPILOT_ERROR` (502) and `TRUSTPILOT_NOT_CONFIGURED` (503) are shown as their sentence without the request id (`isUnexpectedError` in `src/lib/api/errors.ts`), although other 5xx answers show it.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/trustpilot/trustpilot-view.tsx` | The page, the notice, the tabs. |
| `src/features/trustpilot/connection-tab.tsx` | The account, the test, the lookup. |
| `src/features/trustpilot/settings-tab.tsx`, `settings-schema.ts` | The settings form, the test invitation, their validation. |
| `src/features/trustpilot/statistics-tab.tsx` | The figures and the reviews. |
| `src/features/trustpilot/invitations-tab.tsx`, `invitation-dialog.tsx` | The invitations, their detail, "Send again", "Withdraw". |
| `src/features/trustpilot/order-line.tsx` | The line on the order page. |
| `src/features/trustpilot/rules.ts` | The parts of the account and of the test, reasons, template choices, the distribution. |
| `src/features/trustpilot/queries.ts` | Reads and writes. |
| `src/lib/api/endpoints/trustpilot.ts`, `src/lib/api/types/trustpilot.ts` | Endpoint functions, types, `TRUSTPILOT_RULES`. |
| `src/features/trustpilot/rules.test.ts`, `settings-schema.test.ts` | Unit tests. |
| `src/features/trustpilot/trustpilot-flows.test.tsx` | Component tests against the mock, without and with the account. |
| `e2e/trustpilot.spec.ts` | Browser tests (never run). |
| `mocks/modules/trustpilot.ts` | The mock API with a stand-in for Trustpilot's answers; `MOCK_TRUSTPILOT=on` puts the account "on the server". |

## Not built, limits and known gaps

- **Never run against the real API or against Trustpilot.** The backend states the same of itself: its code was tested against a stand-in, and the first real test is "Test connection" once the account is on the server.
- **The legal check before invitations are switched on is the owner's**, not the panel's: see step 7 of the [setup guide](../reference/backend/trustpilot-setup.md). The panel has no setting for it.
- The panel does not show the Trustpilot logo or star images; Trustpilot's brand guidelines apply to the shop, which shows the figures to customers.
- No reply to a Trustpilot review from the panel, no moderation: the reviews live on Trustpilot.
- No action on several invitations at once and no filter by stars, on purpose (Trustpilot's rule).
- The invitations cannot be filtered by customer through a control; `?customerId=` works when a link carries it.
- The page does not poll: after "Send again" the invitation is "Scheduled" until the page is loaded again after the API's next run.
