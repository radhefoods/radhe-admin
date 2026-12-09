# Prompt for the admin panel agent: email testing, the delivery of emails, "Notify now", the new PDFs

Copy everything below the line into the agent that works on the admin panel (`radhe-admin`).

---

You are working on the Radhe Foods admin panel (`radhe-admin`, Next.js). The backend (`radhe-api`) changed in four places on 2026-12-09. Bring the panel in line with it: one section is new, two screens show more, and one thing needs no code at all.

1. **New, temporary: "Email testing" in the Shop Settings.** An admin previews any email of the shop, or sends it to an address of their own, in the design in use or in one of twenty others. The owner uses it to choose the design of the emails; afterwards the section is removed again. Build it so that it can be deleted in one step.
2. **Emails have a delivery status.** `sent` means the email provider has taken the email. What became of it afterwards (delivered, bounced, marked as spam) is a second fact, `delivery`, on every notification and on the email of a back-in-stock request.
3. **Back in stock ("Notify me") was fixed in the backend.** A request counts as told only when the provider has taken its email, "Notify now" answers four numbers instead of two, and "Check now" says why it looked at nothing. The panel's texts have to follow.
4. **The packing list and the invoice PDF were redrawn by the backend.** Nothing to build: the panel shows the file as before. Only two sentences of the panel change.

## Read first

These documents were copied into this repository on 2026-12-09. Read them before planning; this prompt is the summary, and where they differ the documents are right.

| Document | What to read |
| --- | --- |
| `docs/reference/backend/email-testing.md` | All of it: section 1 (the rules), section 2 (the three calls with their answers), **section 3 ("Admin panel")**, section 5 (how it is removed) |
| `docs/reference/backend/notifications.md` | Section 3, "**Delivery: what became of an email**"; section 5, "Pictures in an email" |
| `docs/reference/backend/stock-alerts.md` | Section 1 ("When the email goes out"), section 2 (the statuses), section 3 (the answers of `run` and `notify`, the fields of a request), **section 4 ("Admin panel")** |
| `docs/reference/backend/orders.md` | **Section 3.1** ("The packing list"): what is on it now |
| `docs/reference/backend/invoices.md` | Section 2 ("The PDF") |
| `docs/reference/backend/aws-ses-setup.md` | "Delivery reports": why `delivery` is `null` on a server where they are not set up |
| `docs/api/admin-api-reference.md` | Section 9 (`GET /v1/admin/orders/{id}/packing-list`), section 12 (the invoice PDF), **section 13.2** (`delivery` on the notification object), section 18 (the row "Delivery reports of emails"), **section 35** (back-in-stock: `run`, `notify`, the request), **section 37** (email testing) |

The panel's own documents that describe what is built today, and that you update at the end: `docs/features/shop-settings.md`, `docs/features/notifications.md`, `docs/features/back-in-stock.md`, `docs/features/orders.md`, `docs/features/payments-refunds-invoices.md`, `docs/api/endpoints.md`, `docs/development/mock-api.md`.

**Do not change the theme, colours, fonts, typography, layout or any unrelated functionality.** Reuse what the panel has (the settings frame, `PdfDialog`, `StatusBadge`, `ActionButton`, `RequirePermission`, the toasts, the form fields). The panel styles nothing of an email and nothing of a PDF: both are drawn by the backend.

## 1. Email testing (new, temporary)

**Where.** A new section of the Shop Settings: `routes.settingsEmailTesting` = `/settings/email-testing`, a page under `src/app/(panel)/settings/(shop)/email-testing/`, and an entry at the end of `SETTINGS_SECTIONS` in `src/features/settings/settings-frame.tsx` with the label "Email testing" and `requires: "settings.manage"`. Mark the section as temporary in its heading ("Temporary: for choosing the design of the emails").

**Keep it in one folder**, `src/features/email-testing/` (view, queries, types, tests), with its endpoints and its mock module in files of their own, so that removing it later is: delete the folder, the page, the route, the entry of `SETTINGS_SECTIONS`, the endpoints file, the mock module, and the rows in the documents.

**The calls** (all three need `settings.manage`):

| Call | Body | Answer |
| --- | --- | --- |
| `GET /v1/admin/email-testing/options` | | `{ types: [{ type, group, label, locales }], designs: [{ id, name, summary }], locales, provider }` |
| `POST /v1/admin/email-testing/preview` | `{ type, design, locale }` | `{ type, design, locale, subject, html, text }` |
| `POST /v1/admin/email-testing/send` | `{ type, design, locale, to }` | `200` with `status: "sent"` or `status: "failed"` |

**The form**

- **Email type:** a select grouped by `group` (Account, Orders, Payments, Returns, Problem reports, Back in stock, News, Wholesale), each option `label`. 26 types.
- **Design:** `current` ("Current design") first, then `01` to `20`, each as "`id` · `name`", with `summary` as the hint under the field.
- **Language:** English or German, but only the `locales` of the chosen type. Four types exist in English only (`locales: ["en"]`): offer English alone for them, and switch the choice back to English when such a type is picked.
- **Recipient:** an email address, required for sending only, not for the preview.

**Preview.** `POST …/preview` when the admin asks for it (a button; not on every keystroke: 60 calls per minute are allowed). Show `subject` above the frame and put `html` into an `iframe` with `srcdoc` and `sandbox=""` (no scripts, no same origin). The pictures are inside the HTML already. Offer two widths of the frame, about 640 px and about 390 px: the email is built for both. Do not restyle or wrap the HTML.

**Send test email.** `POST …/send`. The answer is `200` in both cases:

- `status: "sent"`: "Sent to `<to>`." with `subject` (it starts with `[Test <design>]`), `provider`, and `messageId` when it is not `null`. Add: "The email service has taken the email. Look into the mailbox, and into its spam folder."
- `status: "failed"`: "Not sent." with `error.message` as the provider wrote it, and a "Try again" button when `error.retryable` is `true`.
- `400 VALIDATION_FAILED`: the message at its field. `403`: the permission notice the panel uses. `429 RATE_LIMITED`: "Too many test emails. Try again in a minute." (10 sends per minute).

**While `provider` is `"console"`**, show a notice above the button: "This server prints emails to its log and delivers none." A send still answers `sent` there.

**What to tell the admin on the page**, in one short paragraph: test emails use sample data of a customer who does not exist; they create no order, payment, stock change or message to a customer; the products shown are products of the shop where it has some with a picture; a test email carries no invoice or quotation attachment.

**Mock API.** A module of its own in `mocks/modules/` that answers the three calls in the shapes above (a small fixed HTML for the preview; `sent` with a made-up `messageId`; `failed` for one address you choose, so the failure can be seen), with the permission check and `400` for an unknown `type` or `design`.

**Tests.** The section is listed only with `settings.manage`; the language follows the type; the preview is put into the frame; `sent` and `failed` are both shown from a `200`; `429` and `400` show their sentences.

## 2. The delivery of an email

Every notification now carries `delivery`: `null`, or `{ status, at, detail }` with `status` one of `delivered`, `delayed`, `bounced`, `complained`, `rejected`.

- **Types.** Add `delivery` to the notification in `src/lib/api/types/notifications.ts`, and to `notification` of a request in `src/lib/api/types/stock-alerts.ts`.
- **The list of messages** (`src/features/notifications/notifications-view.tsx`): next to the status of a `sent` email, a second small badge from `delivery.status`: "Delivered", "Delayed", "Bounced", "Marked as spam", "Rejected by the provider". Nothing when `delivery` is `null`.
- **The detail of a message** (`notification-view.tsx`): a line "Delivery" with the badge, the time `at`, and `detail` when it is not `null` (it is the provider's own text, for example "Permanent · General · smtp; 550 5.1.1 user unknown"). When `delivery` is `null` on a `sent` email: "No report from the email provider." Say under the status what `sent` means: "Sent: the email provider has taken the email."
- **Never read `null` as "not delivered".** A server without delivery reports answers `null` for every message (section 18 of the reference).
- Colours: reuse the tones `StatusBadge` has; `delivered` as a success, `delayed` as neutral or a warning, `bounced`, `complained` and `rejected` as a danger. Add the kind to `StatusBadge` the way the other kinds are added, and its labels to `src/features/notifications/labels.ts`.
- **Mock API:** `delivery` on the seeded notifications (some `null`, one of each status).

## 3. Back in stock

The screens stay as they are; what they say changes. All in `src/features/stock-alerts/`.

**When a request counts as told.** A request stays `active` while its email is in the queue, and becomes `notified` only when the provider has taken the email. An email that failed for good leaves the request `active` with `notification.status: "failed"`.

- `rules.ts`: the explanation of `notified` ("The email is queued or sent.") becomes "The email provider has taken the email."; the explanation of `active` gains "also while its email is on its way, or after it failed".
- `requests-tab.tsx` and `request-dialog.tsx`: show `notification.delivery` with the badge of section 2, next to `notification.status`. A request that is `active` with a `failed` email gets the hint: "The email failed. “Notify now” on this pack size sends it again." (the message itself is retried in the list of messages, as today).
- `rules.ts`, `demandState`: "the emails go out with the next run" becomes "the emails go out a few seconds after stock comes in, and with the next run". This is true only while the rule "automatic" is on.

**"Notify now"** (`POST /v1/admin/stock-alerts/variants/{variantId}/notify`) answers `{ waiting, queued, retried, pending }`.

- `StockAlertNotifyResult` in `src/lib/api/types/stock-alerts.ts` gets `retried` and `pending`.
- `notifiedText` in `rules.ts` builds the sentence from all four: `waiting` 0: "Nobody was waiting for this pack size." Otherwise the parts that are above 0, joined: "`queued` emails are being sent", "`retried` failed emails are being sent again", "`pending` are still on their way from before". All three 0 with `waiting` above 0: "Everybody who waits has an email on its way or was told already."
- After a successful call, read the requests and the demand again a few seconds later (the emails leave at once; a request turns `notified` when the provider has taken its email).

**"Check now"** (`POST /v1/admin/stock-alerts/run`) answers the five numbers and, only when it looked at no pack size, `skipped: "disabled" | "automatic_off"`.

- `StockAlertRun` gets `skipped?`.
- With `skipped`, show the reason in place of the five numbers: `automatic_off`: "The emails are not sent automatically, so nothing was checked. Switch on “Send by themselves when a pack size is back” in the rules, or use “Notify now”." `disabled`: "Back-in-stock emails are switched off." (`runSendsNothing` says this from the summary already; keep the two in step.)

**A standing notice while `automatic` is off.** The summary (`GET /v1/admin/stock-alerts/summary`) carries `automatic`. While `enabled` is `true` and `automatic` is `false`, show a notice at the top of the page, next to the one for `enabled: false`: "Automatic sending is off. Customers are told only when you press “Notify now”." with a link to the Rules tab. This is the setting that kept the emails from going out by themselves in the shop; an admin must see it without pressing anything.

**Mock API** (`mocks/modules/stock-alerts.ts`): `retried` and `pending` in the answer of `notify`, `skipped` in the answer of `run` while a rule is off, a request that stays `active` with a queued and with a failed email, `delivery` on the email of a request.

## 4. The packing list and the invoice PDF

Both are drawn by the backend in the look of the shop: the logo (always), a picture of every product, and on the packing list the total weight at the end. **The panel keeps showing the file in `PdfDialog`; build nothing.**

- **The packing list no longer shows the email address or the phone number of the customer**, and it ends with the products, the packs and the total weight (pack size times packs, without packaging; "Incomplete" when a pack size sold by the piece states no weight). Change the line of the viewer from "What goes into the parcel. No prices." to "What goes into the parcel and what it weighs. No prices, no contact details." Check `src/features/orders/packing-list.tsx` and `docs/features/orders.md` for any sentence that still says the list shows the email or the phone.
- **The invoice** shows the VAT in a summary of its own; a row names its VAT rate only when the invoice has several rates. Every amount is the one the panel shows already. Nothing to change in the panel.
- Do not work out a weight, a VAT amount or a total in the panel.

## 5. Finishing

1. Types, endpoints, queries, views, mock modules and tests as above; `npm run lint`, the type check and the tests pass.
2. Update the panel's documents: a part "Email testing (temporary)" in `docs/features/shop-settings.md` with how to remove it; `delivery` in `docs/features/notifications.md`; the new answers and texts in `docs/features/back-in-stock.md`; the packing list line in `docs/features/orders.md`; one sentence on the redrawn PDF in `docs/features/payments-refunds-invoices.md`; the three new calls in `docs/api/endpoints.md`; the new mock module in `docs/development/mock-api.md`; the number of copied backend documents in `docs/README.md` (four were added: `email-testing.md`, `notifications.md`, `invoices.md`, `aws-ses-setup.md`).
3. Move this prompt to `docs/archive/prompts/2026-12-email-testing-delivery-notify-me.md` with its outcome, as the other briefs are.

## What the backend does not do (do not build around it)

- No test email is stored: there is no history of test emails to list.
- There is no call that changes the design in use. The owner names a number; the backend team makes it the design of every email, and this section is removed.
- `delivery` is reported only where the server has delivery reports set up (Amazon SES with an SNS topic). On other servers it is always `null`.
- A bounce does not stop later emails to the same address.

---

## Outcome (9 December 2026)

Built in one go on the day of the brief; this brief asked for no plan first. What the panel does is in the feature documents; this is what became of each part.

| Part | Outcome |
| --- | --- |
| 1. Email testing | **Built**, as a tab "Email testing" at the end of the Shop Settings, listed and opened only with `settings.manage`. One folder (`src/features/email-testing/`), an endpoints file and a mock module of their own. How to remove it: [shop settings](../../features/shop-settings.md), "Email testing (temporary)" |
| 2. The delivery of an email | **Built**: a second badge in the log, a line "Delivery" on the page of a message, the status kind `emailDelivery`. `null` is shown as nothing in the list and as "No report from the email provider." on a sent email. See [notifications](../../features/notifications.md) |
| 3. Back in stock | **Built**: the meanings of `active` and `notified`, the delivery badge and the hint of a failed email on a request, the sentence of "Notify now" from its four numbers with a re-read 3 and 10 seconds later, `skipped` in place of the five numbers of "Check now", the standing notice "Automatic sending is off". See [back in stock](../../features/back-in-stock.md) |
| 4. Packing list and invoice | **Nothing built**, as asked. The line of the viewer and the sentences in the component and in [orders](../../features/orders.md) were changed; one sentence on the redrawn invoice in [payments, refunds and invoices](../../features/payments-refunds-invoices.md) |
| 5. Finishing | Type check, linter, format check and the unit and component tests pass. The browser tests were not run (two specs were edited to the new texts, unrun) |

Decided while building (also in [`DECISIONS.md`](../../../DECISIONS.md), "Email testing, delivery, back in stock"):

- **The preview takes the targets off the links of the email.** The brief says not to restyle or wrap the HTML. Nothing is restyled or wrapped; the `href` of every link is removed (the helper the preview of an announcement uses), because a click would otherwise try to load the shop into the sandboxed frame, which the panel's content security policy refuses.
- **A preview has its own sentence for `429`** ("Too many previews. Try again in a minute."); the brief names only the one for test emails.
- **`automatic_off`**: the brief's sentence is used, with the switch named by the label the Rules tab gives it ("Send by themselves when a pack size is back").
- **An answer of a run without `skipped`** (an older API) is read from the summary only when the run did nothing at all; otherwise the five numbers are shown.

Not checked against the real API: everything above was tested against the mock, whose emails are a small fixed page. Nobody has seen the pages in a browser.
