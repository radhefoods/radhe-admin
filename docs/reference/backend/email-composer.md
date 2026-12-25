# Email composer

An admin writes an email in the panel and sends it to customers or to any address: the sender, the recipients, a subject and the text. The API adds the rest: the Radhe Foods look of every other email (the banner with the logo, the type, light and dark), the signature, and the foot with the company details and the links to the legal pages. An email is a draft until it is sent; after that it is the history, with what became of every message. A marketing email goes only to addresses that asked for news, each on its own, with an unsubscribe link.

| | |
| --- | --- |
| **Status** | Implemented. `delivered` and `bounced` appear only once the delivery reports of Amazon SES are set up on the server ([notifications](notifications.md#delivery-what-became-of-an-email)); until then an email stays `sent` |
| **Since** | 2026-12-25 |
| **Code** | `src/modules/email-composer`; the text and its look in `src/mail/templates/rich-text.ts` and `composed.templates.ts` |
| **Collection** | `composedEmails`; every message that leaves is a record of `notifications` (type `composed_email`) |
| **Setting** | `email_composer`: the senders and the signature |
| **Permissions** | `notifications.read` to look; `notifications.manage` to write, attach, test and send; `settings.manage` to change the senders and the signature. No new permission |
| **Admin panel** | The senders and the signature stand under Shop Settings (the owner, 2026-12-25); to do: move them into a box "Email Settings" in the Email section, with the switch of the logo ([prompt](../integration/prompts/admin-panel-email-settings.md)). The composer: [prompt](../integration/prompts/admin-panel-email-composer.md) |
| **Retail website** | Nothing to build: the links of these emails lead to pages the shop has ([prompt](../integration/prompts/retail-website-email-composer.md)) |
| **Tests** | `test/email-composer.e2e-spec.ts`, `src/mail/templates/rich-text.spec.ts` |

How a message is queued, sent, retried and reported on is in [notifications](notifications.md). Who asked for news is in [newsletter](newsletter.md) and [customer accounts](customer-accounts.md).

## 1. Rules

**Senders**

- The sender of the server (`MAIL_FROM`) is always available: `id: "default"`, `builtIn: true`. It is changed on the server, not in the panel.
- The admin adds further senders in the setting: a name, an address, an optional reply address, a switch. At most 20.
- **A sender must be an address of the domain of the server's sender** (`senderDomain`): the mail provider is verified for that domain. Another domain, an address twice, or the address of the server's sender again is refused (`400 EMAIL_SENDER_INVALID`).
- `verification` says what the provider knows of an address: `verified`, `not_verified`, or `unknown` when the provider cannot be asked (another provider than Amazon SES, or the server may not read identities). It is information: the API does not refuse a sender that is not `verified`. The provider does, and the test email shows it. The answer is remembered for ten minutes.
- One sender is the default a new draft starts with: the one the admin chose while it is active, otherwise the sender of the server.
- An email leaves as `"Name" <address>`. Replies go to the reply address of the sender, otherwise to the sender itself.
- A sent email keeps the name and the address it left with. Removing or changing a sender afterwards changes nothing in the history. A draft whose sender was removed or switched off cannot be sent until another is chosen.

**Recipients**

- A recipient is a customer (`customerId`) or a typed address (`email`). A typed address that belongs to a customer is linked to that customer, so the email appears in the profile.
- A customer who closed the account cannot be chosen (`400 EMAIL_RECIPIENT_INVALID`).
- At most 50 addresses in `to` (`MAX_TO`), 10 in `cc` and 10 in `bcc` (`MAX_COPIES`). An address is named once: in `to` before `cc` before `bcc`.
- **Two ways to send.** `individual: false` (the default): **one email to all** of `to`, with the copies. The recipients see each other's addresses, as in any email program. `individual: true`: **one email per address** of `to`; nobody sees another address, and copies are not possible.
- A marketing email always goes to each address on its own.

**Categories**

| Category | Means | What it changes |
| --- | --- | --- |
| `customer_service` | An answer or a note to a customer. The default | Nothing |
| `transactional` | About an order, a payment, a delivery | Nothing |
| `marketing` | News, offers, anything that advertises | Consent is required, one email per address, no copies, an unsubscribe link in the foot and the `List-Unsubscribe` headers |

The category is stored with the email and can be filtered by. Which category an email is, the admin decides; the API cannot read it from the text.

**Marketing consent**

- An address may get a marketing email when it **asked for news**: an active customer account whose news are switched on (`communication.marketingOptIn`), or an address without an account that signed up for the newsletter and did not unsubscribe. The same rule an announcement goes by.
- With an account, the switch of the account decides. A blocked or closed account never gets one.
- The detail of a marketing draft says for every address of `to` whether it may (`marketingConsent`).
- **Sending is refused as a whole** while one address has not asked for news (`409 EMAIL_MARKETING_CONSENT_MISSING`, the addresses in `details.addresses`). Nothing is sent to anybody; the admin takes the addresses out and sends again.
- Every message carries the unsubscribe link of its address (`{SHOP_URL}/unsubscribe/{token}`, the link every other marketing email of the shop has). Who uses it gets no further marketing email from the composer either.

**The text**

- The body is HTML from the editor, **stored cleaned**. What stays: headings (`h2`–`h4`; an `h1` becomes an `h2`), paragraphs, line breaks, rules, quotations, bold, italic, underline, strike-through, sub- and superscript, lists, links (`http`, `https`, `mailto`, `tel`), tables with `colspan` and `rowspan`, pictures, and `text-align` (left, center, right) on paragraphs, headings and cells. Everything else is removed: scripts, styles, classes, colours, fonts, frames, forms, event handlers.
- Colours, fonts and sizes are not taken from the editor: the email is drawn in the type and the colours of the shop's emails, so it reads the same in light and dark.
- At most 100,000 characters (`EMAIL_BODY_MAX_LENGTH`). The subject has at most 200.
- **Pictures in the text** are uploaded to the draft first; only those stay in the body. Stored as JPEG, at most 1024 pixels wide, shown at most 512 wide. At most 8 per email and 2 MB together (`MAX_IMAGES`, `MAX_IMAGE_BYTES`). A picture has a public address so the editor can show it; when the email is sent, its pictures travel inside it, like the logo. A picture that is not in the text any more when the email is sent is deleted.
- A plain-text twin of the email is made from the same text.

**The signature**

- The setting holds one signature per language, a switch for the signature and a switch for its logo. The defaults (the owner's signature since 2026-12-25: one picture and two lines):

  | English | German |
  | --- | --- |
  | [small logo]<br>Warm regards, Team Radhe<br>www.radhefoods.de | [small logo]<br>Herzliche Grüße, Ihr Team Radhe<br>www.radhefoods.de |

- **The logo** (`signature.logo`, on by default) is the logo of the shop, 40 pixels high, above the lines, as a link to the shop. It is the logo of the company settings, else the one built into the API, and travels inside the email like the logo of the banner. It stands on a small white plate that is part of the picture: on the light sheet the plate is not seen, and where a mail client darkens the email the logo stays readable. The logo is drawn by the API; it is no part of the text, and the plain-text twin of an email has the lines only. `PUT /v1/admin/emails/settings` without `signature.logo` leaves the switch as it is.
- The defaults apply while nobody saved the setting. A signature that was saved in the panel stays as it was saved: only the logo joins it.
- A new draft takes the switch of the setting. Per email the admin can switch the signature off (`signature.enabled: false`) or write other lines for this email only (`signature.text`); `text: null` goes back to the signature of the setting.
- A draft without lines of its own always shows the signature of the setting **in the language of the email**, as it is now, with the logo when the setting has it on. Sending fixes the lines the email left with, and whether it left with the logo (`signatureLogo` on the record). An email with lines of its own shows the logo too; an email without a signature shows none.
- The signature is plain text, at most 1000 characters; web and email addresses in it become links.

**Language**

- `locale` (`en`, `de`) decides the language of what the API adds: the signature, the labels of the foot, the address of the legal pages. The admin writes the text in that language.
- A new draft takes the language of the first customer in `to`, otherwise English.

**The foot**

- The company name, the tagline, the address and the tax number, the link to the shop: as in every email.
- Links to the legal pages **that are published**: the imprint ("Legal notice" / "Impressum"), the privacy policy ("Privacy policy" / "Datenschutz") and the terms ("Terms" / "AGB"), at `{SHOP_URL}/en/legal/{slug}` and `{SHOP_URL}/de/rechtliches/{slug}` with the slugs of the [legal pages](legal-pages.md).
- A marketing email adds "Unsubscribe" / "Abbestellen".

**Attachments**

- At most 10 files per email and 5 MB together (`MAX_ATTACHMENTS`, `MAX_ATTACHMENT_BYTES`). One upload may not be larger than `MEDIA_MAX_UPLOAD_MB` (`413` above it).
- Allowed: `pdf`, `jpg`, `jpeg`, `png`, `webp`, `gif`, `txt`, `csv`, `docx`, `xlsx`, `pptx`, `odt`, `ods`, `doc`, `xls`, `ppt`. **The ending of the name and the content must agree**: a program renamed to `.pdf` is refused (`400 EMAIL_FILE_INVALID`, the names in `details.files`). When one file of an upload is refused, none of it is kept.
- Files are **stored encrypted** (AES-256-GCM, the key derived from `LINK_HMAC_SECRET`) and given back only by this API to a signed-in admin. They have no public address.
- The files of a sent email stay with it and can be downloaded from the history.

**Sending**

- A draft can be sent when it has a sender that is available, at least one address in `to`, a subject and a text; no copies on an email that goes to each address on its own; and, for marketing, consent of every address. The detail of a draft lists what is missing (`problems`); sending answers the same list (`409 EMAIL_NOT_READY`).
- Sending **fixes** the email: sender, recipients, text, signature and files cannot be changed afterwards, and it cannot be sent again or discarded (`409 EMAIL_NOT_DRAFT`).
- The messages go into the notification queue: sent at once, retried after a failure (six attempts over about fifteen hours), and reported on by the provider.
- **The test email** goes to one address at once and outside the queue, as the email stands, with the subject marked `[Test]`. It is no part of the history. When the provider refuses it, the answer says why (`503 EMAIL_TEST_FAILED`).

**History**

- Every sent email keeps: the sender, the recipients, the subject, the text, the signature, the files, the time, the admin who sent it, and one entry per message with its status.
- `GET /v1/admin/emails?customerId=…&status=sent` is the history of one customer, for the profile: every email in which the customer is in `to`, `cc` or `bcc`.
- A sent email is not deleted by this API.

## 2. Statuses

**An email**

| Status | Means | Next |
| --- | --- | --- |
| `draft` | Being written. Can be changed, tested, sent, discarded | `sent`, or deleted by discarding |
| `sent` | Fixed and handed to the queue. The history | Nothing |

**A message** (`messages[].status`, one per email that left)

| Status | Means |
| --- | --- |
| `queued` | Waits to be sent, or is tried again after a failure (`error` says what the last attempt answered) |
| `sent` | The mail provider took it. Nothing more is known unless the provider reports |
| `delivered` | The mail server of the recipient took it |
| `delayed` | The provider could not hand it over yet and keeps trying |
| `bounced` | The mail server of the recipient refused it |
| `complained` | The recipient marked it as spam |
| `failed` | It was not sent after all attempts, or the provider rejected it |
| `cancelled` | An admin withdrew it while it was queued |

`delivered`, `delayed`, `bounced` and `complained` come from the delivery reports of Amazon SES and exist only when those are set up (`settings.deliveryReports: true`). An email to several addresses at once is one message: it has one status for all of them.

**The email as a whole** (`delivery.status`) is the status that asks for attention first: `queued` while any message waits, else `failed`, `bounced`, `complained` or `delayed` if any message is, else `delivered` when all are, else `sent`. `delivery.counts` has the number per status.

## 3. API

**Admin panel**

<!-- docs:routes /v1/admin/emails -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/emails/settings` | Admin: `notifications.read` | The senders, the signature and the limits of the composer |
| PUT | `/v1/admin/emails/settings` | Admin: `settings.manage` | Set the senders and the signature of the composer |
| GET | `/v1/admin/emails` | Admin: `notifications.read` | Drafts and sent emails, newest first unless sorted |
| GET | `/v1/admin/emails/count` | Admin: `notifications.read` | How many emails match the filters of the list |
| POST | `/v1/admin/emails` | Admin: `notifications.manage` | Start a draft |
| GET | `/v1/admin/emails/{id}` | Admin: `notifications.read` | One email with its text, its pictures and its messages |
| PATCH | `/v1/admin/emails/{id}` | Admin: `notifications.manage` | Change a draft |
| DELETE | `/v1/admin/emails/{id}` | Admin: `notifications.manage` | Discard a draft |
| GET | `/v1/admin/emails/{id}/preview` | Admin: `notifications.read` | The email as its readers get it |
| POST | `/v1/admin/emails/{id}/attachments` | Admin: `notifications.manage` | Attach files to a draft |
| GET | `/v1/admin/emails/{id}/attachments/{attachmentId}` | Admin: `notifications.read` | Download a file of an email |
| DELETE | `/v1/admin/emails/{id}/attachments/{attachmentId}` | Admin: `notifications.manage` | Take a file off a draft |
| POST | `/v1/admin/emails/{id}/images` | Admin: `notifications.manage` | Upload a picture for the text of a draft |
| POST | `/v1/admin/emails/{id}/test` | Admin: `notifications.manage` | Send the email to one address as a test |
| POST | `/v1/admin/emails/{id}/send` | Admin: `notifications.manage` | Send a draft |

<!-- docs:end -->

Every field with examples is in the [admin API reference](../api/admin-api.md), section 44.

- `POST /v1/admin/emails` and `PATCH /v1/admin/emails/{id}` take the same body, every field optional: `senderId`, `category`, `locale`, `to`, `cc`, `bcc` (lists of `{ customerId }` or `{ email }`; a list that is sent replaces the list), `individual`, `subject`, `body`, `signature { enabled, text }`.
- Every call that changes a draft answers `{ email }`: the whole email as `GET /v1/admin/emails/{id}` answers it, with `problems`.
- `GET /v1/admin/emails/{id}/preview` answers `{ preview: { subject, html, text } }`: the finished email, ready for a frame.
- The uploads are `multipart/form-data`: `files` (several) for attachments, `file` (one) for a picture of the text.
- The messages of an email are also in `GET /v1/admin/notifications?emailId=…`; a failed one is sent again with `POST /v1/admin/notifications/{id}/retry`, a queued one withdrawn with `…/cancel`.
- The customers to choose from come from the existing `GET /v1/admin/customers?q=…`.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `EMAIL_NOT_FOUND` | 404 | No email with this id |
| `EMAIL_NOT_DRAFT` | 409 | The email was sent: it cannot be changed, sent again or discarded |
| `EMAIL_NOT_READY` | 409 | Sending or testing a draft that misses something. `details.problems[]` with `code` ∈ `sender`, `recipient`, `subject`, `body`, `copies`, `consent` |
| `EMAIL_MARKETING_CONSENT_MISSING` | 409 | A marketing email to addresses that did not ask for news, and nothing else is missing. `details.addresses[]` |
| `EMAIL_RECIPIENT_INVALID` | 400 | A chosen customer does not exist or closed the account |
| `EMAIL_SENDER_INVALID` | 400 | A sender that does not exist or is off; in the settings: another domain, an address twice, a default that is not an active sender |
| `EMAIL_FILE_INVALID` | 400 | A file or picture that is not allowed, too many, or too large together. `details` says which |
| `EMAIL_FILE_NOT_FOUND` | 404 | No such file on this email |
| `EMAIL_TEST_FAILED` | 503 | The mail provider refused the test email. The message carries its reason |
| `CONFLICT` | 409 | Sending a draft that was changed in the same moment: read it again, then send |
| `SERVICE_UNAVAILABLE` | 503 | Sending: the email could not be queued. It is a draft again and nothing was sent |

## 4. Admin panel

**Settings** (`settings.manage`): a box "Email Settings" inside the Email section of the panel (the owner, 2026-12-25), not under Shop Settings. It is the same setting behind the same two calls: only the place in the panel changes, and nothing is stored twice. The list of senders from `GET /v1/admin/emails/settings` with name, address, reply address, switch, the default mark and the `verification` badge; the sender of the server is shown and cannot be changed. Add, edit, remove; choose the default. The signature in English and German with its switch, and the switch "Show the logo above the signature" (`signature.logo`). `PUT /v1/admin/emails/settings` saves the whole setting. Say next to the list that an address must be of `senderDomain` and must be verified with the mail provider.

**Composer** (`notifications.manage`):

1. "New email" calls `POST /v1/admin/emails` (from a customer profile: with `to: [{ customerId }]`) and opens the draft.
2. The form: From (the active senders of the settings), Category, Language, To, CC, BCC (search customers with `GET /v1/admin/customers?q=`, or type an address), the switch "Send separately to each recipient", Subject, the rich text editor, the signature (switch and text field, with "Use the standard signature"), the attachments.
3. Save with `PATCH /v1/admin/emails/{id}` ("Save as draft", and before every preview, test and send). The answer's `body` is the cleaned text: put it back into the editor. `problems` is what the form shows as missing.
4. A picture in the editor: `POST …/images` first, then insert `<img src="{image.url}">`. Any other picture address is removed by the API.
5. Attachments: `POST …/attachments`, `DELETE …/attachments/{attachmentId}`, download with `GET …/attachments/{attachmentId}`.
6. "Preview": `GET …/preview`, `html` in a sandboxed frame (`srcdoc`), with a light/dark toggle if the panel has one for emails.
7. "Send test email": `POST …/test` with an optional address; show the address it went to, or the reason of `EMAIL_TEST_FAILED`.
8. "Send": `POST …/send`. On `EMAIL_NOT_READY` show `details.problems`; on `EMAIL_MARKETING_CONSENT_MISSING` name the addresses and offer to remove them from `to`.
9. "Discard draft": `DELETE /v1/admin/emails/{id}` after a confirmation.

For a marketing draft, mark every recipient whose `marketingConsent` is `false`, and hide CC, BCC and the switch (it always goes separately).

**History** (`notifications.read`): a list with the tabs Drafts and Sent (`status`), the filter Category and a search (`q`). A row: subject, recipients, sender, category, the admin, the time, and a badge from `delivery.status`. The detail of a sent email shows the text (the preview), the files, and the table of `messages` with status, attempts, the report of the provider and the error; "Send again" for a failed message (`POST /v1/admin/notifications/{id}/retry`).

**Customer profile**: a card or tab "Emails" with `GET /v1/admin/emails?customerId={id}&status=sent`, and the button "Write email".

While `settings.deliveryReports` is false, say once in the history that the status ends at "Sent".

## 5. Retail website

Nothing to build. The emails link to pages the shop has: the shop itself, the legal pages (`/en/legal/{slug}`, `/de/rechtliches/{slug}`) and the unsubscribe page (`/unsubscribe/{token}`, which calls `POST /v1/unsubscribe/{token}` as for every other marketing email). **These addresses are part of what the emails say**: when the shop changes the path of its legal pages or of the unsubscribe page, the old paths must keep working or redirect.

## 6. Code map

<!-- docs:files src/modules/email-composer -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/email-composer/admin-emails.controller.ts` | Controller | The email composer. |
| `src/modules/email-composer/composed-email.schema.ts` | Schema | An email an admin writes in the panel. |
| `src/modules/email-composer/email-composer.module.ts` | Module | The email composer of the admin panel. |
| `src/modules/email-composer/email-composer.service.ts` | Service | The email composer of the panel. |
| `src/modules/email-composer/email-files.ts` | Rules and helpers | The files of a written email. |
| `src/modules/email-composer/email.view.ts` | View | What became of one message of an email. |
| `src/modules/email-composer/dto/email.dto.ts` | Requests | Request bodies and query parameters of the email composer, with their validation. |

<!-- docs:end -->

Outside the module: `src/mail/templates/rich-text.ts` cleans and draws the text; `src/mail/templates/composed.templates.ts` is the template; `src/mail/templates/layout.ts` draws the text, the signature and the links of the foot; `src/mail/mail-composer.service.ts` puts the pictures of the text inside the email; `src/notifications` carries the sender, the reply address and the copies of a message (`from`, `replyTo`, `cc`, `bcc`) and the email it belongs to (`emailId`); `src/mail/providers/ses-mail.provider.ts` asks Amazon SES whether an address is verified.
