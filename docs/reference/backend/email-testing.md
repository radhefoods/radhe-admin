# Email testing (temporary)

The owner chooses the colour of the banner the shop's emails have in dark mode. The banner is the head of an email: the top of its sheet, where the logo stands. To choose, an admin sends any email of the shop to an address of their own, in the design in use or with one of twenty banner colours, and sees it in the mail programs customers read it in. **This feature is temporary:** once a design is chosen it becomes the design in use, and the feature is removed (section 5).

Since 2026-12-29 the design in use has a dark head of its own, the deep green of the owner's reference picture (`#183824`, the name of the shop in cream). The twenty colours stay to look at until the owner has the feature removed.

| | |
| --- | --- |
| **Status** | Implemented; temporary |
| **Since** | 2026-12-09 |
| **Code** | `src/modules/email-testing`; the twenty banner colours in `src/mail/designs` |
| **Data** | None: nothing is stored. Reads up to three products of `products` for their names and pictures |
| **Permissions** | `settings.manage` |
| **Admin panel** | Built |
| **Retail website** | Not involved |
| **Tests** | `test/email-testing.e2e-spec.ts`, `src/mail/designs/designs.spec.ts` |

How an email is built, which pictures it carries and what keeps it readable is in [notifications](notifications.md#how-an-email-looks).

## 1. Rules

**A test email is a real email.** It is written by the template of its type, drawn by the renderer every email is drawn by (`MailComposer`), and sent by the mail service every email is sent with (`MailService`, to the provider of `MAIL_PROVIDER`). Only its content differs: it comes from sample data that belongs to nobody.

- **Nothing of the shop is touched.** A test email creates no order, no payment, no invoice, no stock movement and no entry in the list of messages, and no customer gets anything: it goes to the one address the admin typed. A test counts the records of every collection before and after a send and finds them the same.
- **The sample data is fictional:** Anna Beispiel, Musterstraße 12, 80331 München, the order `RF-TEST-1084`, the invoice `RE-TEST-0318`, the discount code `TEST10`. Every link of a test email leads to the start page of the shop, so that no test opens a page that acts on something.
- **The products are real where the shop has them.** The sample order shows up to three active products of the catalogue that have a picture, with their names, pack sizes, prices and pictures, so that a test shows product pictures the way a real order does. The catalogue is only read. Where the shop has fewer than three such products, drawn sample products fill up.
- **A test email is recognisable.** Its subject starts with `[Test <design>]` ("[Test 07] Radhe Order RF-TEST-1084 is confirmed"), and it carries the header `X-Radhe-Email-Test: <type>; design=<id>`.
- **No attachment.** The real `order_confirmed` carries the invoice as a PDF and the real `quotation_sent` the quotation; a test email carries neither, because no such document exists.
- **Language.** English or German. Five emails exist in English only (`admin_invitation`, `withdrawal_received_admin`, and the three quotation emails `quotation_received`, `quotation_request_admin` and `quotation_sent`): asked for in German, they are sent in English, and the answer says so in `locale`.
- **Who may send one.** An admin with `settings.manage`. No session: `401`; without the permission: `403`.
- **Limits.** At most 10 sends and 60 previews per minute and address of the caller (`429 RATE_LIMITED` above that).
- **Every send is logged** on the server: the type, the design, the language, the recipient (masked, `a***@example.com`), the admin, and what the mail service answered.

**The designs**

| Id | What it is |
| --- | --- |
| `current` | The design every email of the shop is sent in (`PRODUCTION` in `src/mail/templates/theme.ts`) |
| `01` to `20` | The design in use with another **banner in dark mode**: twenty colours, each with a name and a sentence (`GET …/options`), from "Forest Night" and "Emerald Glass" over "Midnight Navy", "Plum Wine" and "Turmeric Gold" to "Black Pepper". By day all twenty are the design in use, unchanged |

- **No email of the shop is sent in a design `01` to `20`.** They are drawn only when this feature asks for one.
- **A dark banner shows where the mail program shows the dark head of an email**: with the device in dark mode in Apple Mail on Mac, iPhone and iPad and in others that honour `prefers-color-scheme`, and in the Gmail app on a phone always, by day too ([why](notifications.md#how-an-email-looks)). Gmail in a browser and Outlook for Windows show the white head of the day, the same for all twenty. In the preview of the panel, the browser or the system has to be in dark mode.
- Every design says the same as the one in use: the same text, the same links, the same logo and product pictures. No text stands on a banner: it holds one picture, the logo with the tagline "Bringing Home Closer." under it (since 2026-12-30), which by night shows the name in cream and the tagline in a light green, so every dark colour leaves it readable; `src/mail/designs/designs.spec.ts` checks that each design differs from the one in use in the head of the night and in nothing else, and the two rules of readability for each.
- The twenty full designs of 2026-12-09 are gone from the code; they are in the history of the repository.

**The email types**

Every email the shop can send has a sample, in these groups: Account (`signup_code`, `discount_email_code`, `welcome`, `password_reset`, `account_deleted`, `admin_invitation`), Orders (`order_confirmed`, `order_dispatched`, `order_delivered`, `order_cancelled`, `order_cancelled_by_shop`, `order_cancelled_sold_out`), Payments (`payment_failed`, `checkout_not_accepted`, `refund_completed`), Returns (`return_requested`, `return_approved`, `return_rejected`, `return_completed`), Problem reports (`issue_received`, `issue_resolved`, `issue_rejected`), Withdrawals (`withdrawal_received`, `withdrawal_received_admin`), Back in stock (`back_in_stock_confirm`, `back_in_stock`), News (`announcement`), Wholesale (`quotation_received`, `quotation_request_admin`, `quotation_sent`). The three cancellations are one type of email with three texts.

## 2. API

<!-- docs:routes /v1/admin/email-testing -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/email-testing/options` | Admin: `settings.manage` | What a test email can be: the types, the designs, the languages |
| POST | `/v1/admin/email-testing/preview` | Admin: `settings.manage` | A test email as a page, without sending it |
| POST | `/v1/admin/email-testing/send` | Admin: `settings.manage` | Send a test email |

<!-- docs:end -->

All three need `settings.manage`.

**`GET /v1/admin/email-testing/options`** answers what the form offers:

```json
{
  "types": [
    { "type": "order_confirmed", "group": "Orders", "label": "Order confirmed", "locales": ["en", "de"] },
    { "type": "quotation_sent", "group": "Wholesale", "label": "Quotation sent", "locales": ["en"] }
  ],
  "designs": [
    { "id": "current", "name": "Current design", "summary": "The design in use for every email today." },
    { "id": "01", "name": "Forest Night", "summary": "The deep green of the shop, from almost black to leaf green." }
  ],
  "locales": ["en", "de"],
  "provider": "ses"
}
```

`types` come in the order of the groups above. `provider` is the mail service of the server: `ses`, `smtp` or `console`. **With `console` nothing is delivered**: the email is printed in the log of the server, and a send still answers `sent`.

**`POST /v1/admin/email-testing/preview`** with `{ type, design, locale }` answers the email as a page, without sending it:

```json
{ "type": "order_confirmed", "design": "07", "locale": "de", "subject": "Radhe Bestellung RF-TEST-1084 ist bestätigt", "html": "<!doctype html>…", "text": "…" }
```

`html` is the whole document with its pictures written into it (`data:` addresses), so a browser shows it as it is. `locale` is the language the email is written in.

**`POST /v1/admin/email-testing/send`** with `{ type, design, locale, to }` sends it. **The answer is `200` whether or not the mail service took the email**; `status` says which:

```json
{ "status": "sent", "type": "order_confirmed", "design": "07", "locale": "de", "to": "owner@example.com", "subject": "[Test 07] Radhe Bestellung RF-TEST-1084 ist bestätigt", "provider": "ses", "messageId": "test-1", "pictures": 5 }
```

```json
{ "status": "failed", "type": "welcome", "design": "current", "locale": "en", "to": "owner@example.com", "subject": "[Test current] Welcome to Radhe Foods", "provider": "ses", "error": { "message": "Email address is not verified.", "retryable": false } }
```

| Field | Means |
| --- | --- |
| `status` | `sent`: the mail service has taken the email. `failed`: it refused it or could not be reached |
| `messageId` | The id the mail service gave the email, or `null` when it gives none |
| `pictures` | How many pictures travel inside the email: the logo twice (for a light and for a dark head) and the products |
| `error.message` | What the mail service answered, in its words |
| `error.retryable` | Whether sending again can help (a timeout, a busy service) or not (a refused address) |

`sent` is the acceptance by the mail service, not the arrival in a mailbox: look into the mailbox, and into its spam folder.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | An unknown `type`, a `design` that is not `current` or `01` to `20`, a `locale` that is not `en` or `de`, a `to` that is no email address, an unknown field |
| `ADMIN_PERMISSION_DENIED` | 403 | The admin has no `settings.manage` |
| `RATE_LIMITED` | 429 | More than 10 sends or 60 previews in a minute |

## 3. Admin panel

A section "Email testing" in the Shop Settings, shown to admins with `settings.manage`, marked as temporary.

1. Read `GET /v1/admin/email-testing/options` once. Offer the email type (grouped by `group`, labelled by `label`), the design (`current` first, then `01` to `20` with `name`; `summary` as a hint), the language (only the `locales` of the chosen type: a type with `["en"]` offers English only), and a field for the recipient.
2. **Preview:** `POST …/preview` with the three choices; show `subject` and put `html` into a sandboxed `iframe` (`srcdoc`, no scripts). The email is drawn for a width of 600 px and for phones; a switch between a wide and a narrow frame shows both.
3. **Send test email:** `POST …/send` with the choices and `to`. `status: "sent"`: "Sent to `<to>`" with `subject` and `messageId`. `status: "failed"`: "Not sent" with `error.message`, and "Try again" when `error.retryable`. `400`: the message of the field. `429`: "Too many test emails. Try again in a minute."
4. While `provider` is `console`, say so above the button: "This server prints emails to its log and delivers none."

The panel styles nothing of an email: what the preview shows is what the backend drew.

## 4. Choosing a design

The owner names a number. Its two values (the colour `palette.banner` and the gradient `images.banner` of that design in `src/mail/designs/index.ts`) are then written into `PRODUCTION` of `src/mail/templates/theme.ts`, every email is sent with it from that release on, and the tests of the look (`src/mail/templates/layout.spec.ts`) keep checking it. Until then the head of the design in use is the deep green of the reference picture in dark mode (`#183824`, since 2026-12-29; a plain dark plate before).

## 5. Removing the feature

Nothing else in the backend knows this feature. To remove it:

1. Delete `src/modules/email-testing` and `src/mail/designs`.
2. Take `EmailTestingModule` out of `src/app.module.ts`.
3. Delete `test/email-testing.e2e-spec.ts`.
4. Delete this document, its rows in [features](README.md) and [overview](../architecture/overview.md#4-modules), section 37 of [admin-api.md](../api/admin-api.md), and run `node docs/tools/docs.mjs generate`.

`Look`, `defineLook` and `withLook` in `src/mail/templates/theme.ts` and the checks in `src/mail/templates/look-checks.ts` stay: the design in use is drawn with them.

## 6. Code map

<!-- docs:files src/modules/email-testing -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/email-testing/admin-email-testing.controller.ts` | Controller | Test emails for choosing the design of the emails, for the Shop Settings of the admin panel (temporary). |
| `src/modules/email-testing/email-samples.ts` | Rules and helpers | What a test email says (temporary, with the rest of this folder). |
| `src/modules/email-testing/email-testing.module.ts` | Module | Test emails for choosing the design of the emails (temporary). |
| `src/modules/email-testing/email-testing.service.ts` | Service | Previews and sends the test emails (temporary, with the rest of this folder). |
| `src/modules/email-testing/sample-pictures.ts` | Rules and helpers | Pictures for the sample order of a test email, when the shop has no product with a picture to show (temporary, with the rest of this folder). |
| `src/modules/email-testing/dto/email-test.dto.ts` | Requests | The bodies of the email testing routes, with their validation (temporary, with the rest of this folder). |

<!-- docs:end -->
