# Email composer

**Status:** Implemented (met only the mock API so far; not seen in a browser, no browser spec)
**API reference:** section 44 "Email composer" of [`admin-api-reference.md`](../api/admin-api-reference.md); section 13 for the messages of an email (retry, the filter `emailId`) · backend rules: [`reference/backend/email-composer.md`](../reference/backend/email-composer.md)

An admin writes an email to customers. The panel holds the form; **the API adds the Radhe Foods look, the signature and the foot**, cleans the text, decides whether the email can be sent, and sends it. The panel does not rebuild the design of the email anywhere: what an email looks like is asked of the API (`GET …/preview`) and shown in a frame. Built on 2026-12-25 (brief: `docs/integration/prompts/admin-panel-email-composer.md` in `radhe-api`).

An email (`ComposedEmail` in `src/lib/api/types/emails.ts`) is a **draft** until it is sent, and fixed afterwards:

| Field | Meaning |
| ----- | ------- |
| `status` | `draft` or `sent`. A sent email cannot be changed, sent again or discarded (`409 EMAIL_NOT_DRAFT`). |
| `category` | `customer_service`, `transactional` or `marketing`. A marketing email goes only to addresses that asked for news, always one email per address, and has no CC and BCC. |
| `locale` | `en` or `de`: the language of the look, the foot and the standard signature. |
| `senderId`, `from` | The sender: one of the senders of the settings. `from` is `null` when the sender of a draft is gone or switched off. |
| `to`, `cc`, `bcc` | `{ email, customer }`; in `to` of a marketing **draft** also `marketingConsent` (`true`, `false`), `null` otherwise. |
| `individual` | One email per address in To instead of one email to all. |
| `subject`, `body` | `body` is the **cleaned** HTML: what the API kept of what was sent. |
| `signature` | `{ enabled, text, custom }`. `text` is what the email ends with: lines of its own (`custom: true`) or the standard signature of the language; `null` while it is switched off. |
| `attachments`, `images` | The files that go with the email, and the pictures that were uploaded for its text. |
| `problems` | For a draft: what is missing before it can be sent (`sender`, `recipient`, `subject`, `body`, `copies`, `consent` with `addresses`). Empty: it can be sent. |
| `delivery`, `messages` | For a sent email: the overall status with counts, and every message that left with its status, attempts, the report of the provider and the error. |

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/communication/emails` | `src/app/(panel)/communication/emails/page.tsx` | `EmailsView` | The tabs "Drafts" and "Sent" with the filter Category and the search, the tab "Email Settings" (`?tab=settings`) with the senders and the signature, "New email" |
| `/communication/emails/[id]` | `src/app/(panel)/communication/emails/[id]/page.tsx` | `EmailView` | A draft: the composer. A sent email: its text, files and messages. |
| `/settings/email-senders` | `src/app/(panel)/settings/email-senders/page.tsx` | (none) | Nothing: the old address of the senders and the signature, which stood under the shop settings until 25 December 2026. It redirects to `/communication/emails?tab=settings`. |
| `/customers/[id]` | (the customer page, see [customers](customers.md)) | `CustomerEmails` | The card "Emails" with "Write email" |

The addresses are `routes.emails`, `routes.email(id)` and `routes.emailSettings` (the Emails page with `tab=settings`). "Emails" follows "Notifications" in the Communication group of `src/components/shell/nav.ts`. The tab, the category and the search of the list are kept in the address (`tab`, `category`, `q`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `notifications.read` | The menu entry, the list, a draft and a sent email to read, the preview, the download of a file, the card on the customer page |
| `notifications.manage` | "New email", "Write email", everything of the composer (save, files, pictures, test email, send, discard), "Send again" |
| `settings.manage` | Saving the senders and the signature on the tab "Email Settings". Without it the tab is read-only. |
| `customers.read` | The search for customers in To, CC and BCC. Without it an address can still be typed. |

The API reads the senders with `notifications.read` (`GET /emails/settings`) and saves them with `settings.manage`. The tab "Email Settings" is therefore seen with `notifications.read`, the permission of the whole page, and saved with `settings.manage`; without `settings.manage` every field of it is locked (`LockableFields`), the button is disabled with a hint, and a line says "Your role can read the email settings, not change them." Without `notifications.manage` a draft is shown read-only: every field disabled, the editor not editable, the buttons disabled with a hint (`ActionButton`), "Preview" still works. No new permission was added.

## What an admin can do

### The list

From `GET /emails`, 25 per request, with "Load more" by `nextCursor`.

- **Tabs:** "Drafts" (`status=draft`, last saved first) and "Sent" (`status=sent`, newest first). Drafts is the tab the page opens with. The third tab, "Email Settings", is described below; while it is open no list is asked for.
- **Columns:** Subject (the link to the email; "No subject yet" for a draft without one), To (the first recipient and "and n more"), From, Category, "Written by" / "Sent by", "Last saved" / "Sent", and on the Sent tab the badge from `delivery.status`.
- **Filter "Category"** (`category`) and **search** (`q`: subject and addresses, as the API searches).
- **"New email"** creates an empty draft (`POST /emails` with `{}`) and opens it.
- **No delivery reports:** while `settings.deliveryReports` is `false`, the Sent tab says once that the server gets no delivery reports and that the status of an email therefore ends at "Sent" (`NO_DELIVERY_REPORTS` in `labels.ts`). The same sentence stands once on the page of a sent email.

### The composer

`Composer` (`composer.tsx`) is the page of a draft. The header has the actions: **Discard draft**, **Preview**, **Send test email**, **Save as draft**, **Send**.

| Part | What it does |
| ---- | ------------ |
| From | The senders that are switched on, with the address and the reply address as a hint. A draft whose sender is gone says so and asks for another. |
| Category, Language | The three categories with a sentence each; English or German. |
| To, CC, BCC | `RecipientField`: typing searches the customers (`GET /customers?q=`, from 2 characters, 8 results); Enter, a comma or "Add" takes a typed address; several pasted addresses are taken at once. A chosen customer is sent as `{ customerId }`, a typed address as `{ email }`. An address is named once across the three lines (the API keeps the first of To, CC, BCC; the field says "is in To already" instead of adding it). Limits from `EMAIL_RULES`: 50 in To, 10 each in CC and BCC. |
| "Send separately to each recipient" | `individual`. Copies do not go with it; the API says so as the problem `copies`. |
| Subject | 200 characters at most. |
| Text | The rich text editor of the panel in its email format (below). 100,000 characters at most, counted on the HTML. |
| Signature | The switch "End the email with a signature"; the text (the standard signature of the language, read-only, until other lines are written); "Use the standard signature" gives lines of its own back (`signature.text: null`). |
| Attachments | "Attach files": stored at once with `POST …/attachments`, not with "Save as draft". The list has a download and a remove button per file. |

**Saving.** "Save as draft" sends the whole form with one `PATCH /emails/{id}`. The answer is the truth afterwards: every field takes the value of the answer unless it was typed on while the request ran, and **`email.body` is put back into the editor** (`handle.load(body, pictures)`), so the editor shows what the API kept. Colours and fonts are removed by the API on purpose. An `UnsavedGuard` asks before the page is left with open changes; the header says "Not saved yet".

**Save first.** Preview, Send test email and Send save the draft before they ask anything of the API (`saved()`), so that they work on what the form shows.

**What is missing.** The form marks what `problems` of the saved draft names: a notice "Before this email can be sent" with one line per problem (`EMAIL_PROBLEM_TEXT` in `error-text.ts`) and the same sentence at the field. **Send is disabled while a problem stands.** A problem whose field was changed since the last save is hidden until the next save answers again (`openProblems` in `draft.ts`), so that typing a subject clears "Enter a subject." at once; Send saves first and stops when the answer still has problems.

**A marketing draft.** CC, BCC and the switch are hidden (a sentence says that copies of the draft are removed with the next save, which sends `cc: []` and `bcc: []`). Every recipient with `marketingConsent: false` carries the badge "Did not ask for news"; the notice of the problem `consent` has the button "Remove this address from To" / "Remove these n addresses from To", which saves the draft without them.

**Preview.** A dialog with the subject and `preview.html` of `GET …/preview` in an `<iframe srcdoc sandbox="">` (`EmailPreviewFrame`): nothing in it runs, and no link leaves the frame (`withoutLinkTargets`). The frame has the two widths of the tab "Email testing" (640 px and 390 px). The panel has no light and dark toggle for emails, so there is none.

**Send test email.** A dialog with one address, prefilled with the admin's own; `POST …/test`. A test needs a subject and a text (the button says so while one is missing). A refusal of the mail provider (`503 EMAIL_TEST_FAILED`) is shown **with the API's message**, which holds the provider's reason. A test email is no part of the history.

**Send.** A question first: "Send this email to n recipients now?" (or "Send n emails now?" for one email per address), that it cannot be changed, stopped or sent again afterwards, and From, the recipients, the copies, the subject and the files. Then `POST …/send`. The page turns into the page of the sent email. When the API answers `409 EMAIL_MARKETING_CONSENT_MISSING`, nothing was sent: a second question names `details.addresses` and offers to remove them from To.

**Discard draft.** A question first, then `DELETE /emails/{id}` and back to the list.

### The text: the editor in its email format

The composer uses `RichTextEditor` of `src/components/rich-text/` with `format="email"` (see [components](../design-system/components.md)): bold, italic, underline, headings, lists, links, tables, alignment, and pictures. What differs from the long description of a category follows what the API keeps of an email:

- **Pictures.** The toolbar has "Picture": a dialog with a file and an optional description. The file is **uploaded first** (`POST …/images`, JPEG, PNG or WebP, 2 MB, 8 per email) and then inserted as `<img src="{image.url}">`. A picture that was not uploaded to this email has no place in the text: pasted and dropped pictures, `data:` addresses and addresses from elsewhere are dropped by the editor, as the API would drop them.
- **Links** start with `https://`, `http://`, `mailto:` or `tel:`; there is no "Open in a new tab".
- **Alignment** is left, centre and right; an email has no justified text.
- The editor's output is not styled by the panel: the look of the email is the API's.

### A sent email

`SentEmail` (`sent-email.tsx`): the badge of `delivery.status` and "Sent … by …" in the header; the details (From, Category, Language, To, CC, BCC with links to the customers, how it was sent); **the text** as the API draws it (`GET …/preview` in the same frame); the files with their downloads; and the table **Messages**, one row per message that left:

| Column | From |
| ------ | ---- |
| To | `messages[].to`, the link to the message in the [notifications log](notifications.md) |
| Status | `messages[].status` as a badge (`StatusBadge kind="emailMessage"`): Queued, Sent, Delivered, Delayed, Bounced, Complained, Failed, Cancelled; the meaning as a tooltip |
| Attempts, Sent | `attempts`, `sentAt` |
| Report of the provider | `delivery.at` and `delivery.detail`, and `error` for a failed message |
| (action) | **"Send again"** for a message with the status `failed`: `POST /notifications/{id}/retry`, then the email is read again |

`null` in `delivery` of a message is "no report yet", never "not delivered".

### The card of a customer

`CustomerEmails` on the customer page, in the right column after "Communication": the five newest sent emails to the customer (`GET /emails?customerId={id}&status=sent`) with subject, date and the delivery badge, and "All emails to this address" (the Sent tab with the address as the search) when there are more. **"Write email"** creates a draft with `to: [{ customerId }]` and opens it; the draft takes the language of the customer. The button is not shown for a closed account (the API refuses a closed account as a recipient). Without `notifications.read` the card is not drawn.

### The tab "Email Settings": senders and signature

`EmailSettings` (`email-settings.tsx`), the third tab of the Emails page, from `GET /emails/settings`, saved with **one** `PUT /emails/settings` that carries the whole setting (`senders`, `defaultSender`, `signature: { enabled, logo, text: { en, de } }`).

**Moved on 25 December 2026.** Until then this form was the tab "Email senders and signature" of the shop settings (`/settings/email-senders`). The owner chose the third tab of the Emails page as its place. Only the place changed: the form, its checks, its words, the two calls and the stored setting are the same, and nothing is kept a second time. The old address redirects to the tab. Brief: `docs/integration/prompts/admin-panel-email-settings.md` in `radhe-api`.

- **The sender of the server** (`builtIn: true`) stands first and is read-only.
- **Senders:** name, address, reply address, the switch "Can be chosen in an email", "Default sender", the badge of what the mail provider knows of the address (`verification`: Verified, Not verified, Not known; "Checked after the save" for a new or changed address), "Remove". "Add a sender" adds a row (20 at most). The default goes back to the sender of the server when its sender is switched off or removed.
- Next to the list: an address must be of `senderDomain` and must be verified with the mail provider. The form checks the domain, an address named twice and the address of the server before the request; a sender that is `not_verified` gets a warning, because the provider refuses to send from it.
- **Signature:** the switch "A new email starts with the signature switched on", the switch **"Show the logo above the signature"** (`signature.logo`, since 25 December 2026) and the text in English and German (1000 characters each). The logo is drawn by the API above the lines, as a link to the shop; it is no part of the text, and the panel draws it nowhere: the preview of an email shows it. The form has no placeholder and no "reset to default": it shows what the API answers, so the default signature of the API (two lines since that day: "Warm regards, Team Radhe" and `www.radhefoods.de`) is spelled only in the mock.
- **An API that answers no `signature.logo`** (one from before that day) gets no switch, and the save sends no `logo`: the API refuses a field it does not know, and `PUT` without `logo` leaves the switch as it is.
- **The button "Save senders and signature"** is disabled until something was changed, so saving without a change sends nothing.
- **Unsaved changes:** leaving the page asks first (`UnsavedGuard`), as under the shop settings. Because the other tabs are on the same page, `EmailsView` also asks "Leave without saving?" before "Drafts", "Sent" or "New email" takes the place of a changed form.
- `400 EMAIL_SENDER_INVALID` with `details.address` is shown at the row of that address.

### The notifications log

Every message of a sent email is a record of the [notifications log](notifications.md) with the type `composed_email` ("Email written by an admin" in `TYPE_LABELS`). The log links such a record to its email, can be filtered by `emailId`, and the page of a message shows From, CC and BCC and the link "Open the email with its text".

### Errors

| Code | Sentence (`error-text.ts`) | Where it shows |
| ---- | -------------------------- | -------------- |
| `EMAIL_NOT_FOUND` (404) | "This email does not exist (any more)." | The page says "This email does not exist"; a write shows the sentence and the lists are read again |
| `EMAIL_NOT_DRAFT` (409) | "This email was sent. It cannot be changed, sent again or discarded." | The composer; the email is read again and the page turns into the sent email |
| `EMAIL_NOT_READY` (409) | "The email cannot be sent yet." with the sentence of every problem of `details.problems` | The composer and the test dialog; the draft is read again, the form marks the problems |
| `EMAIL_MARKETING_CONSENT_MISSING` (409) | "A marketing email goes only to addresses that asked for news." with `details.addresses` | The question that offers to remove them |
| `EMAIL_RECIPIENT_INVALID` (400) | "A chosen customer does not exist any more or has closed the account. Take them out of the recipients." | The composer; the recipient of `details.customerId` is marked "Account closed" |
| `EMAIL_SENDER_INVALID` (400) | By `details`: not an address of the domain, an address named twice, a default that is off, a sender that is gone | The settings row or form; From of the composer; the test dialog |
| `EMAIL_FILE_INVALID` (400) | By `details`: the refused files and the allowed endings, the number of files or pictures, the size together | Attachments; the picture dialog |
| `EMAIL_FILE_NOT_FOUND` (404) | "This file is not on the email any more." | Attachments |
| `EMAIL_TEST_FAILED` (503) | The API's message: "The mail provider did not take the test email: …" | The test dialog |
| `CONFLICT` (409), `SERVICE_UNAVAILABLE` (503) on send | The email is being sent already / the mail service does not answer, nothing was sent | The composer |

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/emails/settings` | Senders, signature, `deliveryReports`, `limits` | `api.emails.settings` |
| `PUT /v1/admin/emails/settings` | The settings tab | `api.emails.putSettings` |
| `GET /v1/admin/emails` | The list (`status`, `category`, `q`, `customerId`, `sort`, `limit`, `cursor`) | `api.emails.list` |
| `GET /v1/admin/emails/count` | A count with the same filters (endpoint function only; no page shows it yet) | `api.emails.count` |
| `POST /v1/admin/emails` | "New email", "Write email" | `api.emails.create` |
| `GET /v1/admin/emails/{id}` | The composer, the sent email | `api.emails.get` |
| `PATCH /v1/admin/emails/{id}` | "Save as draft", and before Preview, test and Send | `api.emails.update` |
| `DELETE /v1/admin/emails/{id}` | "Discard draft" | `api.emails.discard` |
| `GET /v1/admin/emails/{id}/preview` | The preview, the text of a sent email | `api.emails.preview` |
| `POST /v1/admin/emails/{id}/attachments` | "Attach files" (multipart `files`) | `api.emails.attach` |
| `GET /v1/admin/emails/{id}/attachments/{attachmentId}` | The download of a file | `api.emails.attachment` |
| `DELETE /v1/admin/emails/{id}/attachments/{attachmentId}` | Remove a file | `api.emails.detach` |
| `POST /v1/admin/emails/{id}/images` | A picture of the text (multipart `file`) | `api.emails.addImage` |
| `POST /v1/admin/emails/{id}/test` | "Send test email" (`{ to? }`) | `api.emails.test` |
| `POST /v1/admin/emails/{id}/send` | "Send" | `api.emails.send` |
| `GET /v1/admin/customers?q=` | The search for recipients | `api.customers.list` |
| `POST /v1/admin/notifications/{id}/retry` | "Send again" | `api.notifications.retry` |

Query keys: `queryKeys.emails.settings`, `.list`, `.count`, `.detail`, `.preview`. A change of a draft writes the answer into the cache of the detail and reads the lists again (`invalidation.email`); a sent email also reads the notifications again (`invalidation.emailSent`); a retried message reads the emails again (`invalidation.notification`).

## Source files

| File | Role |
| ---- | ---- |
| `src/features/emails/emails-view.tsx` | The Emails page: the three tabs, the two lists with their filters, "New email", the question before unsaved email settings are left |
| `src/features/emails/email-view.tsx` | The page of one email: the composer for a draft, `SentEmail` otherwise |
| `src/features/emails/composer.tsx` | The composer: the form, the saves, the dialogs (preview, test, send, discard, consent), the attachments |
| `src/features/emails/draft.ts` | The form as a value: `draftOf`, `inputOf` (what a save sends), `changedFields`, `mergedDraft`, `openProblems`, `withoutAddresses` |
| `src/features/emails/recipient-field.tsx` | To, CC, BCC: the chips, the customer search, the typed and pasted addresses |
| `src/features/emails/email-preview.tsx` | The sandboxed frame with the two widths |
| `src/features/emails/attachments.tsx` | The list of files with download and remove |
| `src/features/emails/sent-email.tsx` | The page of a sent email with the table of its messages |
| `src/features/emails/customer-emails.tsx` | The card of the customer page |
| `src/features/emails/email-settings.tsx` | The tab "Email Settings": senders and signature (`senders-section.tsx` until 25 December 2026) |
| `src/app/(panel)/settings/email-senders/page.tsx` | The redirect from the old address |
| `src/features/emails/labels.ts`, `queries.ts` | The words and small rules; reads and writes |
| `src/lib/api/endpoints/emails.ts`, `src/lib/api/types/emails.ts` | Endpoint functions, types and `EMAIL_RULES` |
| `src/lib/status/index.ts` | The badges `emailMessage` and `emailSender` |
| `src/components/rich-text/` | The editor with `format="email"` and `pictures` |
| `src/features/emails/email-api.test.ts` | The mock API call by call: the rules the panel is built against |
| `src/features/emails/draft.test.ts` | The rules of the form |
| `src/features/emails/email-flows.test.tsx` | Component tests against the mock: every workflow above, the tab "Email Settings" with the switch of the logo, read-only without `settings.manage`, and the question before a changed form is left |
| `src/features/emails/old-address.test.ts` | The old address `/settings/email-senders` leads to the tab |
| `mocks/modules/emails.ts` | The mock API: all routes with the backend's rules, two senders (one not verified), four sent emails and three drafts |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** The pages have only met the mock; there is no browser spec.
- **The mock's preview is a stand-in**, a plain page with the text, the signature and a foot. The real look is the API's and was not seen. The logo above the signature is a stand-in too: a small plate with the name of the shop.
- **The tab "Email Settings" was not opened against real data.** The brief asks for it after the move (the saved senders, the default sender and the saved signature must show as they did under the shop settings). The form reads and sends the same fields as before, plus `logo`; a look at the live panel is still owed.
- **Pasted and dropped pictures are not uploaded.** A picture enters the text only through the "Picture" button. Whether pasting should upload is open.
- **"Send again" is offered for `failed` only.** The API also retries a `skipped` or `cancelled` notification; the message statuses of an email that map to them (Cancelled) get no button.
- **A role with `settings.manage` and without `notifications.read`** does not see the Emails page and so cannot reach the email settings: the API reads the setting with `notifications.read`.
- **A draft whose signature is switched off but has lines of its own:** the API answers `text: null`, so the form cannot show the lines until the signature is switched on and saved. The form says so and leaves the stored lines alone.
- **Attachments and pictures are stored at once**, not with "Save as draft"; a picture that was uploaded and then taken out of the text stays in `images` of the draft until the API drops it.
- **Two admins on one draft:** the last save wins; the API has no version of a draft. The page takes the answer of every save and reads the draft again when the window gets the focus, without overwriting what was typed since.
- The mock option `MOCK_DELIVERY_REPORTS=off` shows the panel without delivery reports ([mock API](../development/mock-api.md)).
- The brief names the "Liquid Glass theme"; the panel's look since 2026-12-16 is the workbench cut, and the pages are built with its components as they are.
