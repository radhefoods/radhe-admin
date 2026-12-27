# Back in stock

**Status:** Implemented (met only the mock API so far; the browser spec was never run)
**API reference:** section 35 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/stock-alerts.md`](../reference/backend/stock-alerts.md)

Back-in-stock emails ("Notify me"). A customer who finds a pack size sold out asks in the shop to be told when it can be ordered again, and gets one email when it can; a visitor confirms the address first. In the panel an admin sees who waits for which pack size (which is also what customers want that the shop does not have), reads the requests one by one, takes a request back, sets the rules, and tells the customers of a pack size by hand. The feature is **off in the API until an admin switches it on**; the page works while it is off, so that the rules can be set first. The brief is [`archive/prompts/2026-11-stock-alerts-and-trustpilot.md`](../archive/prompts/2026-11-stock-alerts-and-trustpilot.md).

**Since 2026-12-26 a request is kept only while it waits** (brief: `docs/integration/prompts/admin-panel-compliance-2026-12-26.md` in `radhe-api`). It is deleted as soon as its email was sent, when it is taken back, and after the days of the rules at the latest (1 to 365). A visitor always confirms the address first. So the records are `unconfirmed` and `active` only; `notified`, `cancelled` and `expired` are ends of requests of before that date, deleted by the next run (`purged`). How many customers were told is the count of sent `back_in_stock` emails, which stay in the log of messages.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/communication/back-in-stock` | `src/app/(panel)/communication/back-in-stock/page.tsx` | `BackInStockView` | The summary, "Check now", and three tabs kept in the address (`?tab=`): Demand, Requests, Rules. |

The address is `routes.backInStock` in `src/lib/routes.ts`. "Back in stock" is the last entry of the Communication group in `src/components/shell/nav.ts`.

The detail of a request is a dialog on the Requests tab, kept in the address as `?request=<id>`; there is no page per request. The emails themselves are messages of the log ([notifications](notifications.md)), where a failed one is sent again.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `notifications.read` | The page, the three tabs, the detail of a request. |
| `notifications.manage` | "Check now", "Notify now", "Cancel" on a request, "Save the rules". |

The page is wrapped in `RequirePermission permission="notifications.read"`. Without `notifications.manage`: "Check now" and "Notify now" stay visible, disabled, with a hint (`ActionButton`); the "Cancel" button of a row is not rendered (`Can`); the rules form is locked and its save button disabled. No new permission was added. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Summary and "Check now"

Above the tabs, from `GET /stock-alerts/summary`:

- three tiles: **Customers waiting** (with the visitors who still have to confirm), **Customers told** (`emails.sent`, with "Show the emails": the log of messages filtered to `type=back_in_stock`; the requests themselves are deleted), **Emails failed** (red when above 0, with a link to the log of messages filtered to `type=back_in_stock&status=failed`);
- the notice **"Switched off: customers cannot ask"** while `enabled` is `false`, with a button to the Rules tab;
- the notice **"Automatic sending is off"** while `enabled` is `true` and `automatic` is `false`: "Customers are told only when you press “Notify now”.", with the button "Open the rules". It stands there without anything being pressed.

**"Check now"** in the page header calls `POST /stock-alerts/run`, which does at once what the API does by itself: a few seconds after stock comes in, and for the whole catalogue every five minutes. The numbers of the answer are shown under the tiles ("Pack sizes checked", "Back", "Emails queued", "Deleted: waited too long", "Deleted: pack size gone", "Old finished requests deleted" for `purged`) with the time.

When the run looked at nothing, the answer says why (`skipped`), and that sentence stands **in place of the numbers** under "Nothing was checked at …" (`RUN_SKIPPED`, `runSkipped`), and in the toast:

| `skipped` | Sentence |
| --------- | -------- |
| `disabled` | "Back-in-stock emails are switched off." |
| `automatic_off` | "The emails are not sent automatically, so nothing was checked. Switch on “Send by themselves when a pack size is back” in the rules, or use “Notify now”." |

Requests that waited longer than the rules allow are deleted by such a run all the same, and so are old finished ones; their numbers are said in lines under the sentence.

### Demand

`DemandTab` lists `GET /stock-alerts/demand`: one row per pack size, the most wanted first, by numbered pages of 25. Columns: pack size (its full name, with the SKU under it), brand, waiting, told, stock, and a badge:

| Badge (`demandState`) | When |
| --------------------- | ---- |
| Back in stock | `isBack`: the emails go out a few seconds after stock comes in, and with the next run. While `automatic` is off, the hint of the badge says that its customers are told with "Notify now" (`demandMeaning`). |
| Can be ordered | `canOrder` without `isBack`: it has fewer units than the rules ask for. |
| Not available | Neither. |

- The switch **"Show pack sizes nobody waits for any more"** sends `waitingOnly=false`.
- **A row leads to the Requests tab** narrowed to its pack size (`?tab=requests&variantId=`), with every status when nobody waits any more.
- **"Notify now"** on a row tells the customers of that pack size without waiting for the run, also while the emails do not go out by themselves. The button is disabled with a hint when nobody waits or the pack size cannot be ordered. A confirmation restates the pack size, how many wait and the stock, and says that an email that failed before is sent again. The answer `{ waiting, queued, retried, pending }` is shown as one sentence built from all four numbers (`notifiedText`): "3 emails are being sent, 1 failed email is being sent again, 2 are still on their way from before."; "Nobody was waiting for this pack size." when `waiting` is 0; "Everybody who waits has an email on its way or was told already." when nothing was queued, retried or pending. The toast is a success only when something was put on its way (`notifySentSomething`). Because a request counts as told only once the email provider has taken its email, the page reads the figures again by itself 3 and 10 seconds later (`NOTIFY_REREAD_MS`). When the API refuses (`409 STOCK_ALERT_NOT_IN_STOCK`), the confirmation shows "This pack size cannot be ordered, so nobody is told about it."
- A pack size that left the catalogue shows its remembered SKU and "No longer in the catalogue".

### Requests

`RequestsTab` lists `GET /stock-alerts`, by cursor (50 per request) with the total of `GET /stock-alerts/count`.

- Filters: status ("Waiting", "Not confirmed" and "All"; it **starts on "Waiting"**, the API's `active`. The ended statuses are not offered any more: such requests are deleted), "Asked as" (signed in or visitor), the pack size a row of the demand led to (a chip that can be removed), and a search for the beginning of the email address or of the SKU (sent from two characters on). Sorts: newest, oldest, asked first, asked last, by status.
- Columns: email address, customer (a link) or "Guest", pack size, asked, status, and how the email went: its status, the **delivery** the provider reported as a second badge (`notification.delivery`; nothing while it is `null`, see [notifications](notifications.md)), a link to the message, and the error of a failed one.
- **A request whose email failed keeps waiting** (`active` with a `failed` email, `emailFailed`). Its row and its detail say: "The email failed. “Notify now” on this pack size sends it again."
- **The address opens the detail** (`RequestDialog`, `GET /stock-alerts/{id}`): the request, the consent (how it was given, when it was agreed to, when the address was confirmed, when an unconfirmed request deletes itself), how often the address asked, how the customer was told and by whom ("Not yet: the email is on its way" or "No: the email failed" while it was not), the email with its delivery ("No report from the email provider." for a sent email without one), and how the request ended. The IP address the API answers with the consent is not shown.
- **"Cancel"** is offered for a request that waits (`unconfirmed`, `active`), on the row and in the detail. Cancelling **deletes** the request. The confirmation "Cancel and delete this request?" restates the address and the pack size and says what goes with it (`cancelText`): for a visitor the email address too, because the request is the only place it is kept; for a customer the account and its address stay. It takes an optional reason (at most 200 characters), which is sent with the call and not kept on a record. When the request was gone already (told, taken back or deleted meanwhile) the panel says so instead of "cancelled and deleted".

Statuses as the panel names them (`STOCK_ALERT_STATUS` in `src/lib/status/index.ts`): `unconfirmed` "Not confirmed", `active` "Waiting", `notified` "Told", `cancelled` "Cancelled", `expired` "Expired" (the last three only on requests of before 2026-12-26, until the next run deletes them). What two of them mean since 2026-12-09 (`STATUS_MEANING` in `rules.ts`): **`active`** waits for the pack size, also while its email is on its way, or after it failed; **`notified`** says that the email provider has taken the email, not that it arrived (that is the delivery).

### Rules

`RulesTab` is one form for the rules; saving sends all six fields (`PUT /stock-alerts/settings`), because the API replaces them as a whole.

| Field | Rule |
| ----- | ---- |
| Customers can ask to be told (`enabled`) | Off: the shop offers no "Notify me" and nothing is sent; requests that wait are kept. |
| Send by themselves when a pack size is back (`automatic`) | Off: only "Notify now" sends. |
| Visitors always confirm their address (`guestConfirmation`) | A fixed fact since 2026-12-26, shown as a line with "Always on: this cannot be switched off." and no switch. The panel sends `true`, as the API answers it. |
| Stock from which customers are told (`minStock`) | 1 to 10,000 units. |
| Emails per unit in stock (`perUnit`) | 0 to 1,000; 0 reads "Everybody who waits is told at once". |
| Days until a request is deleted (`expireAfterDays`) | 1 to 365 days. A stored `0` or more than 365 is shown as 365, as the API reads it (`expiryDays`). The note under the field: "A request is deleted as soon as its email was sent, when the customer unsubscribes, and after this many days at the latest." |

### In the log of messages

The types `back_in_stock` and `back_in_stock_confirm` have labels ("Back in stock", "Back in stock: confirm the address") and are offered by the type filter of [notifications](notifications.md). The list there also accepts `?productId=`, shown as a chip with the product's name.

## Rules and calculations

The panel calculates nothing here. Whether a pack size is back, who is told, how many per run, when a request counts as told and when it is deleted are decided by the API ([backend rules](../reference/backend/stock-alerts.md)); the panel reads `canOrder` and `isBack` and names them.

Checked before sending (`settings-schema.ts`, `STOCK_ALERT_RULES` in `src/lib/api/types/stock-alerts.ts`): the three numbers are whole numbers inside the limits above; the reason of a cancellation stops at 200 characters; the search is sent from 2 characters on and cut at 100. The names of the form fields are those of the API, so a `VALIDATION_FAILED` answer lands on its field.

The sentence next to "per unit" (`perUnitMeaning`) and the note of the days (`DELETION_NOTE`) only restate the rule; the example "3 units and 5 per unit tell 15 customers" is the one of the backend document.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/stock-alerts/summary` | The tiles and the notice | `api.stockAlerts.summary` |
| `POST /v1/admin/stock-alerts/run` | "Check now" | `api.stockAlerts.run` |
| `GET /v1/admin/stock-alerts/demand` | The Demand tab | `api.stockAlerts.demand` |
| `POST /v1/admin/stock-alerts/variants/{variantId}/notify` | "Notify now" | `api.stockAlerts.notify` |
| `GET /v1/admin/stock-alerts`, `…/count` | The Requests tab | `api.stockAlerts.list`, `count` |
| `GET /v1/admin/stock-alerts/{id}` | The detail of a request | `api.stockAlerts.get` |
| `POST /v1/admin/stock-alerts/{id}/cancel` | "Cancel" | `api.stockAlerts.cancel` |
| `GET`, `PUT /v1/admin/stock-alerts/settings` | The Rules tab | `api.stockAlerts.getSettings`, `putSettings` |

The functions are in `src/lib/api/endpoints/stock-alerts.ts`. Query keys: `queryKeys.stockAlerts.settings`, `summary`, `demand(query)`, `list(query)`, `count(query)`, `detail(id)`.

- A cancellation, a run and "Notify now" reload everything under `stockAlerts` and the messages (`invalidation.stockAlert`); "Notify now" does so again 3 and 10 seconds later.
- Saving the rules puts the answer in the cache and reloads the summary and the demand.

Errors: `STOCK_ALERT_NOT_IN_STOCK` and `PRODUCT_VARIANT_NOT_FOUND` are shown in the confirmation of "Notify now"; `STOCK_ALERT_NOT_FOUND` in the detail; `VALIDATION_FAILED` at the field of the rules form. `STOCK_ALERTS_DISABLED` is a code of the shop's routes; it has a sentence in `error-text.ts` so that it never reads as a server error.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/stock-alerts/back-in-stock-view.tsx` | The page: summary, "Check now", the last run, the tabs. |
| `src/features/stock-alerts/demand-tab.tsx` | The demand and "Notify now". |
| `src/features/stock-alerts/requests-tab.tsx`, `request-dialog.tsx` | The requests, their detail, "Cancel". |
| `src/features/stock-alerts/rules-tab.tsx`, `settings-schema.ts` | The rules form, its validation, `toSettings`. |
| `src/features/stock-alerts/rules.ts` | The badge rule, labels, the sentences of a run and of "Notify now", the hint of a failed email. |
| `src/features/notifications/delivery.tsx` | The delivery badge and line of the email. |
| `src/features/stock-alerts/queries.ts` | Reads and writes. |
| `src/lib/api/endpoints/stock-alerts.ts`, `src/lib/api/types/stock-alerts.ts` | Endpoint functions, types, `STOCK_ALERT_RULES`. |
| `src/features/notifications/labels.ts`, `notifications-view.tsx` | The two message types and the product filter. |
| `src/features/stock-alerts/rules.test.ts`, `settings-schema.test.ts` | Unit tests. |
| `src/features/stock-alerts/stock-alert-flows.test.tsx` | Component tests against the mock: every workflow above. |
| `e2e/back-in-stock.spec.ts` | Browser tests (never run). |
| `mocks/modules/stock-alerts.ts` | The mock API: the rules, the run with `skipped`, "Notify now" with its four numbers, demo requests in every status (one waiting with a failed email, one with an email in the queue, told ones with and without a delivery report). A queued email is taken by the stand-in provider two seconds after it is due, and only then is its request told (`settleStockAlerts`). |

## Not built, limits and known gaps

- **The Demand tab still shows "Told"** (`notified` of a row) and the switch "Show pack sizes nobody waits for any more" (`waitingOnly=false`). With requests deleted once they are told, both show what the API still answers and may be empty; they were left as they are.
- **The reason of a cancellation is kept nowhere the panel can read:** the request is deleted.

- **The line per pack size on the product page** (`GET …/demand?productId=…&waitingOnly=false`) is not built; the API reference calls it optional. The Demand tab shows the same figures.
- **The panel was never run against the real API** for this feature: everything above was tested against the mock.
- The Requests tab has no filter by customer in its controls; the API takes `customerId` and `productId`, which the panel does not send.
- No export of the demand or the requests.
- The shop side ("Notify me", the confirmation and unsubscribe pages) belongs to the website, not to the panel.
- A request cannot be created or told again from the panel: a customer asks in the shop.
