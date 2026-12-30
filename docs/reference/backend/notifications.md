# Notifications and announcements

What Radhe Foods tells its customers, and how: emails about orders, returns, payments and problem reports; one WhatsApp message when an order is dispatched; and news to the customers who asked for it. Every message is a record that is queued, sent, or failed with the reason, and the admin can see and retry it.

| | |
| --- | --- |
| **Status** | Implemented. WhatsApp is **partially implemented**: built and tested, and switched on only when the server has the WhatsApp credentials ([setup/whatsapp.md](../setup/whatsapp.md)) |
| **Since** | The first version of the shop; quotation emails since 2026-10-25; problem report emails since 2026-11-01; pictures inside the email and delivery reports since 2026-12-09 |
| **Code** | `src/notifications` (the queue; `delivery/` for the reports of the provider), `src/mail` (sending email, the templates), `src/modules/announcements` |
| **Collections** | `notifications`, `announcements` |
| **Permissions** | `notifications.read`, `notifications.manage` |
| **Admin panel** | Built |
| **Retail website** | The two consents in the account, and the unsubscribe page |
| **Tests** | `test/notifications.e2e-spec.ts`, `src/mail/templates/layout.spec.ts` (the look and every template), `src/mail/mail-composer.service.spec.ts` (the pictures), `src/notifications/notification-dispatcher.spec.ts`, `test/ses-events.e2e-spec.ts` and `src/notifications/delivery/delivery-reports.spec.ts` (delivery reports), `src/notifications/whatsapp/whatsapp-templates.spec.ts`; WhatsApp is replaced by `test/fake-whatsapp.ts` |

Setting up the mail provider is in [setup/aws-ses.md](../setup/aws-ses.md); the variables are in [configuration](../architecture/configuration.md).

## 1. The messages

| Type | Sent when | Channel |
| --- | --- | --- |
| `order_confirmed` | The payment is captured. Carries the invoice as a PDF. Names the delivery address, and the billing address when the order has one of its own. Says the coins the order earned and the coins the customer can redeem (since 2026-12-30) | email |
| `order_dispatched` | The admin moves the order to dispatched. Carries the tracking link | email, WhatsApp |
| `order_delivered` | The admin moves the order to delivered | email |
| `order_cancelled` | By the customer, the admin, or because a product sold out. Carries the cancellation invoice as a PDF when the order had an invoice ([invoices](invoices.md)) | email |
| `payment_failed` | Stripe reports a failed payment | email |
| `checkout_not_accepted` | A [checkout on Stripe's page](stripe-checkout.md#6-a-payment-the-shop-cannot-accept) was paid and the shop could not accept the order (a code or coins gone meanwhile, an address the shop does not deliver to, ...). Says that nothing was charged, why, and links the cart. To the email given at Stripe | email |
| `refund_completed` | A refund is complete | email |
| `return_requested`, `return_approved`, `return_rejected`, `return_completed` | The steps of a [return](returns.md) | email |
| `issue_received`, `issue_resolved`, `issue_rejected` | The steps of a [problem report](problem-reports.md) | email |
| `announcement` | The admin sends news | email, WhatsApp |
| `cart_reminder` | A cart was left behind: the reminder with its products and a link back, sent by itself or by an admin ([shopping carts](shopping-carts.md#8-reminder-emails-of-abandoned-carts)). Marketing | email |
| `composed_email` | The admin sends an email written in the [email composer](email-composer.md). One message per email that leaves: to one address, or to several at once with copies | email |
| `withdrawal_received` | A [declaration of withdrawal](withdrawals.md) arrived: the confirmation of receipt, to the address the declaration named | email |
| `withdrawal_received_admin` | To Radhe Foods, when a declaration of withdrawal arrives | email |
| `withdrawal_accepted` | The admin accepted a declaration of withdrawal: what happens next (the order is cancelled, or the goods are to be sent back by a date), when the money comes back, and the link to the status page | email |
| `withdrawal_rejected` | The admin did not accept a declaration of withdrawal: the reason and the admin's note, and the link to the status page | email |
| `newsletter_subscribed` | Since 2026-12-28: an address was subscribed to the marketing emails without a sign-in to its account (the footer field, the box of a guest's order). The notice says so, with the date and time and the words agreed to, and has one button that unsubscribes. No advertising, nothing to confirm ([newsletter and marketing consent](newsletter.md)) | email |
| `newsletter_confirm` | Not sent any more since 2026-12-28; kept for the records of 2026-12-26 to 2026-12-28, when somebody who was not signed in was asked to confirm the address with a link ([newsletter and marketing consent](newsletter.md)) | email |
| `back_in_stock_confirm` | A visitor asked to be told when a pack size is back: please confirm the address ([back-in-stock emails](stock-alerts.md)) | email |
| `back_in_stock` | A pack size a customer waits for can be ordered again. Once per request | email |
| `quotation_received`, `quotation_sent` | To the business that asked for a [quotation](quotations.md), at the address of the request | email |
| `quotation_request_admin` | To Radhe Foods, when a quotation request arrives | email |

A step back in the way of an order (a corrected mistake) sends nothing.

**Emails that are not in the queue.** The sign-up code, the welcome, the password reset link, the goodbye after an account was closed and the invitation of a new admin are sent directly at the moment they are needed. They are not in the list of messages and are not retried.

**Language.** A message about an order is in the language of the order. Templates exist in English and German.

**The subject of an email about an order** names the order as "Radhe Order RF-1116", in German "Radhe Bestellung RF-1116" (since 2026-12-25; "Your order RF-1116" and "Order RF-1116" before), so the inbox shows which shop writes. The words come from one place, `orderInSubject` in `src/mail/templates/order.templates.ts`; the order number and the status behind it are as before. Emails that were queued before the change leave with the subject they were written with.

| Type | English | German |
| --- | --- | --- |
| `order_confirmed` | Radhe Order RF-1116 is confirmed | Radhe Bestellung RF-1116 ist bestätigt |
| `order_dispatched` | Radhe Order RF-1116 is on its way | Radhe Bestellung RF-1116 ist unterwegs |
| `order_delivered` | Radhe Order RF-1116 delivered | Radhe Bestellung RF-1116 geliefert |
| `order_cancelled` | Radhe Order RF-1116 cancelled | Radhe Bestellung RF-1116 storniert |
| `payment_failed` | Payment for Radhe Order RF-1116 did not go through | Zahlung für Radhe Bestellung RF-1116 nicht erfolgreich |
| `checkout_not_accepted` | Your order could not be accepted | Ihre Bestellung konnte nicht angenommen werden |
| `refund_completed` | Refund for Radhe Order RF-1116 | Erstattung für Radhe Bestellung RF-1116 |

The subjects of returns and problem reports name their own number (`RF-1116-R1`, `RF-1116-P1`) and are unchanged, as is the message to Radhe Foods about a withdrawal. The text inside an email keeps "your order".

## 2. Consent

| Message | Needs |
| --- | --- |
| Emails about the customer's own orders, returns, payments and reports | Nothing: they are part of the contract |
| `order_dispatched` by WhatsApp | A WhatsApp number (or the phone of the profile) and `whatsappOptIn` |
| `back_in_stock` | The request itself: the customer asked for this one email, and a visitor confirmed the address first. Not `marketingOptIn` |
| `announcement` by email | `marketingOptIn` of a customer, or the newsletter sign-up of an address without an account ([newsletter](newsletter.md)) |
| `announcement` by WhatsApp | `marketingOptIn` **and** `whatsappOptIn`, and a number |
| `cart_reminder` | A yes to marketing emails in force: the switch of the account, or the subscription of the address (since 2026-12-28 whichever words it was given to). Asked when the reminder is queued and again at the moment it leaves: the module that queued it registers a check with `NotificationGateRegistry`, and a refusal ends the message as `skipped` |

Both consents are set by the customer in the account, dated, and can be taken back at any time ([customer accounts](customer-accounts.md)). A visitor without an account gives the yes to news in the footer of the shop ([newsletter](newsletter.md)). Every marketing message carries an unsubscribe link (`POST /v1/unsubscribe/{token}`), which needs no sign-in and serves customers and newsletter addresses alike. A blocked or closed account gets no news.

Since 2026-12-26 a no also reaches what is queued already: unsubscribing (the link, the switch of the account, the admin, closing the account) sets every queued marketing message to the address to `cancelled` with the reason "The address unsubscribed from news.", and a marketing message to a customer is checked once more at the moment of sending and `skipped` when the news are off by then. Messages about orders, payments, returns, withdrawals and the account are never touched by this.

## 3. The queue

```
queued ──► sending ──► sent
              │
              ├──► failed    (after the last attempt, or at once when trying again cannot help)
              └──► skipped   (the channel is not available: WhatsApp not configured, no consent any more)
queued ──► cancelled         (withdrawn by the admin)
```

- **The record is the queue.** A message is written to `notifications` with the data it needs and rendered when it is sent. Nothing is lost when the process restarts, and no second service is needed.
- **Sending starts at once** when a message is queued. The scheduler looks at the queue every `NOTIFICATION_INTERVAL_SECONDS` for retries that are due, and `POST /v1/jobs/run` does the same from outside ([deployment](../architecture/deployment.md)).
- **One claim per message.** A message is claimed with one atomic update, so several processes can share the queue. A message that stays `sending` for more than 10 minutes was lost with its process and is queued again.
- **Retries.** After a failure the next attempt comes after 1 minute, 5 minutes, 30 minutes, 2 hours and 12 hours: six attempts in all. A failure that trying again cannot help (the provider refused the request) ends at once. Then the message stays `failed` with the reason.
- **A message can name its own sender.** `from`, `replyTo`, `cc` and `bcc` on the record are used when it is sent; without them an email leaves from the sender of the server (`MAIL_FROM`) to `to` alone. `to` is one address, or several separated by commas. Only the [email composer](email-composer.md) sets them, with `emailId`, the email the message belongs to.
- **Attachments** (the invoice, the quotation PDF, the files of a composed email) are drawn when the message is sent; a module that can attach something registers with `AttachmentRegistry`.
- **`sent` means the provider has taken the message**, and nothing more: for an email, that Amazon SES (or the SMTP server) accepted it, with its id in `providerMessageId`. A message is never `sent` before that. A module that queued a message can hear how its sending ended (`NotificationOutcomeRegistry`): the [back-in-stock emails](stock-alerts.md) count a customer as told only then.
- **The admin** sees every message with what it said, filters by `status`, `type`, `channel`, `customerId`, `orderId`, `orderNumber`, `productId`, `announcementId`, `quotationId` and `emailId`, retries a failed, skipped or cancelled message (a full round of attempts again), and withdraws one that is still queued.

### Delivery: what became of an email

Whether an email that the provider took reached the mailbox is a second fact, kept apart from the status: `delivery { status, at, detail }` on the notification, `null` until something was reported.

| `delivery.status` | Means |
| --- | --- |
| `delivered` | The mail server of the recipient took it. Whether it lies in the inbox or the spam folder, no provider can tell |
| `delayed` | SES could not hand it over yet and keeps trying |
| `bounced` | The mail server of the recipient refused it; `detail` says why ("Permanent · General · 550 5.1.1 user unknown") |
| `complained` | The recipient marked it as spam |
| `rejected` | SES itself did not send it |

- **Where the reports come from.** Amazon SES publishes these events to an SNS topic, and the topic calls `POST /v1/webhooks/ses`. That needs a configuration set with an event destination and the two variables `SES_CONFIGURATION_SET` and `SES_EVENTS_TOPIC_ARN` ([setup/aws-ses.md](../setup/aws-ses.md#delivery-reports)). **Until that is set up, `delivery` stays `null` for every message**, and the address answers `404`. With `smtp` and `console` there are no reports.
- **Only Amazon is believed.** A message is taken when it names the topic of `SES_EVENTS_TOPIC_ARN`, is signed by Amazon SNS (the certificate is fetched from an SNS address only, and checked) and is not older than an hour. Anything else answers `400 WEBHOOK_SIGNATURE_INVALID`. The address also confirms the subscription of that one topic.
- **Events arrive twice and out of order.** A report only replaces what it may: a delay ends in a delivery or a bounce, a complaint follows a delivery, a late "delayed" never hides how it ended, and nothing replaces a complaint.
- The status of the message is not changed by a report: a bounced email stays `sent`, with `delivery.status: "bounced"`. The email is found by the id SES gave it (`providerMessageId`, with an index of its own).

## 4. Announcements

The admin writes a subject and a message in English (German optional), optionally with a link, a label for the button and a product; chooses the channels (email by default); **previews** who would get it and how it reads; and sends.

- Recipients are the active customers with `marketingOptIn`; by WhatsApp those who also have `whatsappOptIn` and a number. Without any recipient, sending answers `409 ANNOUNCEMENT_NO_RECIPIENTS`.
- The addresses that signed up for the newsletter without an account get it too, by email only, in the language of their sign-up and with an unsubscribe link of their own. The preview and `recipients` count them with the customers. An address that is a customer the announcement reaches is written to once ([newsletter](newsletter.md)).
- Every recipient gets a notification record, so the history and the failures are where all messages are. The announcement shows how its messages are doing.
- `POST /v1/admin/announcements/{id}/cancel` withdraws the messages that have not gone out yet.

## 5. Email and WhatsApp providers

| | Options |
| --- | --- |
| Email (`MAIL_PROVIDER`) | `ses` (Amazon SES, production), `smtp`, `console` (prints to the log; refused in production) |
| WhatsApp | The WhatsApp Cloud API, on when `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are both set. Messages use templates that must be approved in the WhatsApp account |

### Pictures in an email

**The logo with the tagline and the pictures of the products travel inside the email**, as inline parts the HTML names by `cid:`. No mail program has to fetch them from an address: many do not until the reader allows it, and a picture whose address is not reachable would simply be missing. `MailComposer` (`src/mail/mail-composer.service.ts`) builds every email, the queued ones and the direct ones.

- **The logo** is the one of the company settings (`logoUrl`), or the one built into the API where none is set or the set one cannot be read. It stands centred at the top of the email, without a ground of its own, **with the tagline of the shop, "Bringing Home Closer.", centred directly under it** and nothing else, no address (the tagline is back since 2026-12-30, the owner's decision; on 2026-12-29 the head showed the logo alone). **The logo and the tagline are one picture**: the tagline is drawn in the italics the shop writes it in (`src/common/brand-tagline.ts`) and is never text, because a mail program that turns the colours of an email around could turn text into dark letters on the dark head. The picture says the tagline to who cannot see it (`alt`: "Radhe Foods. Bringing Home Closer."). Every email carries the picture twice, in the same size (388 × 218 pixels, shown at half of that): one for the white head by day (the logo as it is, the tagline in the dark green of the shop) and one for the dark green head (the name in cream, the feather in its colours, the tagline in a light green), and the mail program shows the one that fits. The picture for the day has a thin, soft white edge that is not seen on the white sheet: where a mail program darkens the sheet by itself and still shows the head of the day, the green letters stand out by it. A logo of the company settings, of which nobody knows whether it reads on a dark ground, stands on a small cream plate by night. `GET /v1/brand/logo.png` still serves the built-in logo for whoever links to it.
- **Product pictures** are in the emails that list products of an order: `order_confirmed`, the four return emails and the three problem report emails. A row shows the small picture its order kept (`items[].imageKey`), made into a 112 px JPEG (the catalogue stores WebP, which several mail programs do not show) and shown at 48 px. A product without a picture, or whose picture is gone, shows an empty frame; a list where no row has a picture shows no frames at all. One email carries at most 40 product pictures (`MAX_PICTURES`).
- The invoice attached to `order_confirmed` shows the same pictures ([invoices](invoices.md#2-the-pdf)).
- A preview (of an announcement, of a test email) writes the pictures into the HTML itself as `data:` addresses, because a browser knows no `cid:`.

### How an email looks

Every email has the same look, the shop's own: **one sheet** with round corners that begins with its head, goes on with the whole message and ends with its foot. Nothing stands between the three: no gap, no box, no frame (since 2026-12-29, after the owner's reference pictures; before, the head and the foot were boxes of their own above and below the sheet). The canvas behind the sheet is one plain colour, and the shadow of the sheet is soft and lies under it. On a phone the sheet is as wide as the screen, without the canvas and without round corners. The label, the headline, the steps of the order and the buttons are centred; the text, the products and the figures are left-aligned. The look was chosen by the owner on 2026-12-07.

**The head** holds the logo and, directly under it, the tagline "Bringing Home Closer.", both centred, and nothing else (the tagline since 2026-12-30). The two are one picture ("Pictures in an email"). The head is drawn twice, and a mail program shows one of the two:

| Head | How it looks | Where it is shown |
| --- | --- | --- |
| By day | The top of the sheet itself, white as the sheet, with a thin green line at the very top of the email, the logo in the green of the shop and the tagline in the same dark green | Everywhere by day, and in Outlook for Windows always |
| By night | The deep green of the shop (`#183824`) with the name in cream and the tagline in a light green, as the reference picture shows it, joined to the dark sheet under it | Where the mail program is in dark mode and follows the dark rules of an email (Apple Mail and others), and **in the Gmail app on a phone always, by day too** |

The Gmail apps darken an email by themselves and do not tell the email, so an email cannot show its dark head there only at night. They turn colours around but leave a picture as it is: the deep green of the night head is therefore written as a colour and as a picture of that one colour, and stays what it is. Without this, Gmail's dark mode showed the old light head in a dark email (the first reference picture). What the choice costs: the Gmail app shows the dark green head over the white message by day. The rule is one line (`u + .body` in `SMALL` of `src/mail/templates/theme.ts`); without it Gmail keeps the white head, and in its dark mode shows the green logo with its light edge on Gmail's dark ground.

**The foot** closes the sheet in a quiet tone of its own, left-aligned. First come three columns of links, **side by side on every screen, on a phone too** (since 2026-12-30, the owner's decision: under each other, as they stood on a phone before, they made the foot a long way to scroll); under a thin line the company. On a phone the columns stand closer, the links are 13 px instead of 14 px and the titles 10 px instead of 11 px, and each column is as wide as what it holds needs instead of a third of the sheet: the legal pages have the longest names and get the widest column, in English and in German. A name of several words that is too long for its column goes on in a second line ("Terms and Conditions" on a narrow phone); every link stays a line of its own to tap. The rules are `fc`, `fe`, `ft` and `fl` in `SMALL` of `src/mail/templates/theme.ts`. A mail program that reads no stylesheet shows the three columns as on a wide screen:

| Column | Link | Where it leads |
| --- | --- | --- |
| Help / Hilfe | Contact us / Kontakt | An email to the address of the company settings (the shop has no contact page) |
| | Delivery / Lieferung | The FAQ of the shop, which holds the answers about delivery (the shop has no delivery page) |
| | FAQ | `{SHOP_URL}/{en or de}/faq` |
| Your Order / Ihre Bestellung | Order status / Bestellstatus | The page of the order the email is about (`orderUrl`), else the orders of the account: `{SHOP_URL}/{en or de}/account/orders` |
| | Invoice / Rechnung | The same page: the invoice is downloaded there |
| | My account / Mein Konto | `{SHOP_URL}/{en or de}/account` |
| Legal / Rechtliches | Legal notice / Impressum | `{SHOP_URL}/en/legal/{slug}`, `{SHOP_URL}/de/rechtliches/{slug}` with the slug of the [legal page](legal-pages.md) `imprint` |
| | Privacy Policy / Datenschutzerklärung | The legal page `privacy` |
| | Terms and Conditions / AGB | The legal page `terms` |
| | Cancellation Policy / Widerrufsbelehrung | The legal page `withdrawal` |

| Under the line | What it holds |
| --- | --- |
| The name of the company | Bold, a link to the shop |
| The company | The address, the VAT ID ("USt-IdNr."), and the commercial register entry when the company settings have one (`registration`). Nothing is shown for what the settings do not hold: no placeholder |
| Unsubscribe | Only in a marketing email, on a line of its own and underlined: "Unsubscribe" / "Abbestellen" |

- **The links follow who reads the email** (`reader` of `EmailContent`). A customer gets all three columns. A company that asked for a quotation (`business`: `quotation_received`, `quotation_sent`) gets "Contact us", "Legal notice" and "Privacy Policy" only: it has no account and no order in the shop. The staff of the shop (`staff`: the invitation of an admin, the quotation request and the withdrawal that go to the shop) gets no columns, the company alone.
- **The four legal links are always there**, whether the text of a page is published in the panel or not: the website shows a page at each of the four addresses. The slugs are those of `LegalService.pages()`, so a page whose address the admin changed is linked at its new address.
- The addresses are put together in one place, `src/mail/shop-places.ts`, and are those of the website: **when the website changes the path of its FAQ, its account or its legal pages, that file must follow.** The German paths of the account are not written there; the website sends `/de/account` on to `/de/konto` by itself.
- The plain-text twin of an email lists the same links as `label: address` and signs with the name of the shop and its tagline, as before.

The line "Questions? Just reply to this email" with the address and the phone number of the shop stays where it was: the last part of the message, above the foot.

**Two rules keep every email readable**, whatever a mail program does to its colours; `src/mail/templates/look-checks.ts` checks them for the look in use and for every other look:

1. **No text stands on a gradient or on the canvas.** A mail program that darkens an email turns colours around and leaves gradients and pictures as they are, which would leave the text on a ground it was not written for. Every text has a surface with a background colour of its own that is at least 90 % opaque: the sheet and its foot. The canvas has no lights of its own any more (since 2026-12-29): where a mail program darkened it, they stayed on it as pale stains. The head holds a picture and no text: the tagline under the logo is part of that picture.
2. **Every text has a contrast of at least 4.5 to 1 against its ground** (WCAG AA), by day and in dark mode.

The look lives in three files, and no template holds any markup:

| File | What it holds |
| --- | --- |
| `src/mail/templates/theme.ts` | A look as data (`Look`): the colours by day and in dark mode, the corners, the shadows, where the logo stands, how the parts are laid out. `PRODUCTION` is the look every email is sent in |
| `src/mail/templates/components.ts` | The parts an email is made of: logo, label, headline, steps of the order, text, code, products, summary, notice, buttons, help, footer |
| `src/mail/templates/layout.ts` | What an email can hold (`EmailContent`), the order of its parts, and the plain-text twin |

**A new email** is a function that returns an `EmailContent`: it gets the look by itself. **A change of the look** (a colour, a size, a corner) is made once, in `PRODUCTION` of `theme.ts`, and reaches every email. **A new kind of content** gets a part in `components.ts` and a place in `renderEmail`.

**The order confirmation** shows the order without boxes. Every product is a row with its picture, name, quantity, the price of one and the amount of the row (quantity × price); **a product ordered at a reduced price shows its regular price crossed out above the price, which is red** as on the website. **No row carries a tag of a discount code** (since 2026-12-30, the owner's decision; before, a row the code reduced showed a small green tag with the code and what it took off that row): the code is named once, in the bill, with all it took off, in the HTML and in the plain-text twin. An email that was queued with such a tag is sent without it. Under the rows stands the bill, labels left and amounts right: Subtotal (the goods at their regular prices), Product discount (only when a product was ordered reduced), Discount with its code (only when one was used), Coins redeemed (only when any were), Shipping, Total excl. Tax, Sales Tax as one amount without a rate, and under a thin line, bold and in the size of the amounts above it: Paid. Every reduction is a row with a minus sign and is taken off once: Subtotal − Product discount − Discount − Coins + Shipping = Paid (since 2026-12-26; before, the product discount was a note "included in prices" and the Sales Tax had a row per rate). Under the amount, small and green, "You saved €1.70": the product discount plus what the discount code took off. An email queued before that day is sent as it was written. Then the order number and the delivery address, without a frame. All amounts are the ones the order stores. The invoice PDF shows the same bill ([invoices](invoices.md#2-the-pdf)).

**The coins of the order (since 2026-12-30).** When the order earned coins ([rewards](rewards.md)), the confirmation carries a note box "Your coins" / "Ihre Coins" under the delivery details, in the HTML and in the plain-text twin: "You earned 22 coins with this order. They can be redeemed from 14 Jan 2027 and are valid until 30 Dec 2027." and "Coins you can redeem now: 141 (worth €1.41)." The first day is 15 days after the payment; "valid until" is left out for coins that do not expire; the second sentence counts the coins that can be redeemed at the moment of the payment, without the pending ones, at 100 coins for one euro. The data of the email keeps `coins { earned, availableOn, expiresOn?, balance, balanceValue }`, dates and the value written out in the language of the customer and the time zone of the shop. An order that earned nothing (a guest order, the program or order earning switched off, an order from before that day) has no box, and an email queued before is sent as it was written.

**The final amount of a summary is never larger than the amounts beside it** (since 2026-12-25, as on the website): Paid or Total in the bill of an order, and the amount in the summary panel of an email (To pay, Refunded, Credited, the total of a quotation). It is bold and stands under a thin line; "You saved" under it is unchanged. The same holds for every document drawn as PDF: the invoice and the credit note of the shop, the documents of billing (invoice, correction, reminder) and the quotation. The sizes are kept once: `AMOUNT` (the bill) and `FIGURE` (the summary panel) in `src/mail/templates/components.ts` for the emails, `PDF_AMOUNT_SIZE` in `src/common/pdf/pdf-theme.ts` for the PDFs. An email queued before that day is sent as it was written, and a document of billing that was issued before keeps its archived PDF.

**Twenty colours for the head in dark mode** (`src/mail/designs`, numbered `01` to `20`) were made for choosing one. Each is the look in use with another head by night and nothing else. They are drawn only by the [email testing](email-testing.md) of the admin panel; no email of the shop is sent in one of them. Since 2026-12-29 the look in use has a night of its own, the deep green of the reference picture; each of the twenty replaces that green by its own colours. Both are temporary and stay until the owner has them removed.

What a mail client shows:

| Client | What it shows |
| --- | --- |
| Apple Mail (Mac, iPhone, iPad) | Everything. In dark mode the dark colours and the dark green head with the cream logo |
| Gmail in a browser | The email of the day. Gmail in a browser does not darken an email |
| Gmail app (Android, iPhone) | Always the dark green head with the cream logo. The rest by day as written; in dark mode the app darkens the sheet, the foot and the text by itself, and the head stays the deep green it is |
| Outlook for Windows (the classic one, which lays out with Word) | The same layout with solid colours and square corners: no transparency, gradient, round corner or shadow. It gets the head of the day only. Where it darkens the email by itself, the logo keeps readable by its light edge |
| A mail program that reads no stylesheet | The head of the day |

- On a screen narrower than 620 px the sheet is as wide as the screen, the padding shrinks, the buttons are as wide as the sheet, and the figures of the summary and the columns of the foot stand under each other.
- An email loads nothing from the web: no font, no icon, and its pictures are inside it. It uses Inter where it is installed and the system's own font everywhere else.
- A word that is longer than its line breaks, so an email is never wider than a phone screen. Outlook for Windows does not do this: a very long web address in an announcement makes the email wider there.
- The picture of the logo is shown 80 px high, with both sides stated, so that Outlook for Windows does not stretch it. It is 160 px high in the email, for sharp screens, and about 11 kB (the one for the night about 9 kB).
- The two heads change places by rules of the email: `prefers-color-scheme` for dark mode, and `u + .body` at the width of a phone for the Gmail app (Gmail alone puts a `<u>` in front of the email). A mail program that knows no such rule shows the head of the day. The stylesheet of an email has about 3,500 characters; Gmail drops one above 8,192.
- Every surface has a solid colour first, for Outlook for Windows, and only then the transparency, the gradient, the round corners, the shadow and the blur for the programs that draw them.
- Text from outside (names, products, the message of an announcement) is always escaped.

`src/mail/templates/layout.spec.ts` renders every template in both languages and checks that all of its content and links are in the HTML and in the plain text, that the markup is what the clients need, and the two rules above. The look was looked at in a browser (light, dark, and at the width of a phone) and in Word, which lays out as Outlook for Windows does; not in the mail programs themselves.

## 6. API

<!-- docs:routes /v1/admin/notifications /v1/admin/announcements /v1/brand /v1/webhooks/ses -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/brand/logo.png` | Public | The logo of the shop, as the emails show it |
| GET | `/v1/brand/icon.png` | Public | The logo of the shop on a white square, as the payment page shows it |
| POST | `/v1/admin/announcements/preview` | Admin: `notifications.manage` | See who would get the news and how it reads |
| POST | `/v1/admin/announcements` | Admin: `notifications.manage` | Send the news |
| GET | `/v1/admin/announcements` | Admin: `notifications.read` | Announcements, newest first |
| GET | `/v1/admin/announcements/{id}` | Admin: `notifications.read` | One announcement and how its messages are doing |
| POST | `/v1/admin/announcements/{id}/cancel` | Admin: `notifications.manage` | Withdraw the messages that have not gone out yet |
| GET | `/v1/admin/notifications` | Admin: `notifications.read` | Messages to customers, newest first unless sorted |
| GET | `/v1/admin/notifications/count` | Admin: `notifications.read` | How many messages match the filters of the list |
| GET | `/v1/admin/notifications/summary` | Admin: `notifications.read` | How many messages there are of each status, and whether WhatsApp is on |
| POST | `/v1/admin/notifications/run` | Admin: `notifications.manage` | Send what is queued now |
| GET | `/v1/admin/notifications/{id}` | Admin: `notifications.read` | One message, with what it said |
| POST | `/v1/admin/notifications/{id}/retry` | Admin: `notifications.manage` | Send a failed, skipped or cancelled message again |
| POST | `/v1/admin/notifications/{id}/cancel` | Admin: `notifications.manage` | Withdraw a message that is still queued |
| POST | `/v1/webhooks/ses` | Public | Amazon SES delivery events, by Amazon SNS |

<!-- docs:end -->

The unsubscribe route and the consents are listed with [customer accounts](customer-accounts.md); the newsletter sign-up and its subscribers with [newsletter](newsletter.md). Sections 13 and 14 of [admin-api.md](../api/admin-api.md) have the fields.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `NOTIFICATION_NOT_FOUND`, `ANNOUNCEMENT_NOT_FOUND` | 404 | |
| `NOTIFICATION_TRANSITION_NOT_ALLOWED` | 409 | Retrying a message that is not failed, skipped or cancelled; withdrawing one that is not queued |
| `WEBHOOK_SIGNATURE_INVALID` | 400 | `POST /v1/webhooks/ses` got a body that is no message of Amazon SNS, of another topic, too old, or not signed by Amazon |
| `NOT_FOUND` | 404 | `POST /v1/webhooks/ses` while `SES_EVENTS_TOPIC_ARN` is not set |
| `ANNOUNCEMENT_NO_RECIPIENTS` | 409 | No customer and no newsletter address has asked for news |

## 7. Code map

<!-- docs:files src/notifications src/mail src/modules/announcements -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/mail/brand.controller.ts` | Controller | The logo of the shop, served by the API itself so that every email can show it, whatever the company settings say. |
| `src/mail/mail-composer.service.spec.ts` | Unit tests | 10 tests |
| `src/mail/mail-composer.service.ts` | Service | Turns what a template wrote into an email that shows its pictures in every mail client. |
| `src/mail/mail.module.ts` | Module | Wires the module. |
| `src/mail/mail.provider.ts` | Rules and helpers | An email as it is handed to a mail provider, and what a provider is. |
| `src/mail/mail.service.ts` | Service |  |
| `src/mail/shop-places.ts` | Rules and helpers | Where the pages of the shop are that the foot of every email leads to. |
| `src/mail/designs/designs.spec.ts` | Unit tests | 7 tests |
| `src/mail/designs/index.ts` | Rules and helpers | Twenty colours for the head of the emails in dark mode, to choose from (temporary). |
| `src/mail/providers/console-mail.provider.ts` | Rules and helpers | Development only. |
| `src/mail/providers/ses-mail.provider.ts` | Rules and helpers | Amazon SES through its API, with Nodemailer building the message. |
| `src/mail/providers/smtp-mail.provider.ts` | Rules and helpers | Works with any SMTP service. |
| `src/mail/templates/account.templates.ts` | Templates | The emails of the customer account. |
| `src/mail/templates/admin-invitation.template.ts` | Rules and helpers | A new admin account, with the temporary password. |
| `src/mail/templates/cart-reminder.templates.ts` | Templates | One pack size of the cart, as the reminder shows it. |
| `src/mail/templates/components.ts` | Rules and helpers | The parts every email of Radhe Foods is made of. |
| `src/mail/templates/composed.templates.ts` | Templates | An email an admin wrote in the panel, as it was fixed when it was sent. |
| `src/mail/templates/discount.templates.ts` | Templates | The email of a discount code that is for some email addresses. |
| `src/mail/templates/issue.templates.ts` | Templates | The emails about a problem report. |
| `src/mail/templates/journey.ts` | Rules and helpers | The way of every order, for the progress strip of the emails about it. |
| `src/mail/templates/layout.spec.ts` | Unit tests | 33 tests |
| `src/mail/templates/layout.ts` | Rules and helpers | Every email of Radhe Foods. |
| `src/mail/templates/look-checks.ts` | Rules and helpers | What a look must keep, whatever it looks like. |
| `src/mail/templates/marketing.templates.ts` | Templates | News about products and offers, written by the admin. |
| `src/mail/templates/newsletter.templates.ts` | Templates | The newsletter. |
| `src/mail/templates/order.templates.ts` | Templates | What the customer reads about an order. |
| `src/mail/templates/payment.templates.ts` | Templates | What the customer reads about money that comes back, and about a payment that did not go through. |
| `src/mail/templates/quotation.templates.ts` | Templates | What a wholesale customer reads about a quotation, and what the company reads about a new request. |
| `src/mail/templates/return.templates.ts` | Templates |  |
| `src/mail/templates/rich-text.spec.ts` | Unit tests | 7 tests |
| `src/mail/templates/rich-text.ts` | Rules and helpers | The body of an email an admin writes in an editor. |
| `src/mail/templates/stock-alert.templates.ts` | Templates | "Tell me when it is back". |
| `src/mail/templates/theme.ts` | Rules and helpers | The look of every email of Radhe Foods. |
| `src/mail/templates/withdrawal.templates.ts` | Templates | A customer declared to withdraw from a contract. |
| `src/modules/announcements/admin-announcements.controller.ts` | Controller | "Notify customers" about a product. |
| `src/modules/announcements/announcement.schema.ts` | Schema | News the admin sends to the customers who asked for it. |
| `src/modules/announcements/announcements.module.ts` | Module | News about products, sent by the admin to the customers who asked for it and to the addresses that signed up for the newsletter. |
| `src/modules/announcements/announcements.service.ts` | Service | News to those who asked for it. |
| `src/modules/announcements/dto/announcement.dto.ts` | Requests | The message. |
| `src/notifications/admin-notifications.controller.ts` | Controller | Every message to a customer. |
| `src/notifications/attachments.registry.ts` | Registry | Files are made by the modules that own them, when the message is sent. |
| `src/notifications/brand.ts` | Rules and helpers | The head and foot of every email, from the company settings. |
| `src/notifications/email-content.ts` | Rules and helpers |  |
| `src/notifications/notification-dispatcher.service.ts` | Service | Sends what is queued. |
| `src/notifications/notification-dispatcher.spec.ts` | Unit tests | 5 tests |
| `src/notifications/notification-gates.registry.ts` | Registry | Lets the module that queued a message say, right before it is sent, whether it may still go, without the queue having to know that module. |
| `src/notifications/notification-outcomes.registry.ts` | Registry | Lets the module that queued a message hear how its sending ended, without the queue having to know that module. |
| `src/notifications/notification-scheduler.service.ts` | Service | Looks at the queue every interval, for the retries that are due and for anything a lost process left behind. |
| `src/notifications/notification-types.ts` | Rules and helpers | What Radhe Foods tells its customers, and how. |
| `src/notifications/notification.schema.ts` | Schema |  |
| `src/notifications/notification.view.ts` | View | What the admin sees of a message. |
| `src/notifications/notifications.module.ts` | Module | Messages to customers by email and WhatsApp. |
| `src/notifications/notifications.service.ts` | Service | Queues messages and keeps their history. |
| `src/notifications/delivery/delivery-reports.spec.ts` | Unit tests | 11 tests |
| `src/notifications/delivery/ses-event.ts` | Rules and helpers | What Amazon SES reports about an email after it has taken it. |
| `src/notifications/delivery/ses-events.controller.ts` | Controller | Receives what Amazon SES reports about sent emails. |
| `src/notifications/delivery/ses-events.service.ts` | Service | Takes what Amazon SES reports about emails it accepted. |
| `src/notifications/delivery/sns-message.ts` | Rules and helpers | Amazon SNS delivers the events of Amazon SES to an HTTPS address. |
| `src/notifications/delivery/sns.gateway.ts` | Gateway | The two things the receiver of SES events asks of Amazon SNS itself. |
| `src/notifications/dto/notification.dto.ts` | Requests | Request bodies and query parameters, with their validation. |
| `src/notifications/whatsapp/whatsapp-cloud.provider.ts` | Rules and helpers | The Cloud API of Meta. |
| `src/notifications/whatsapp/whatsapp-templates.spec.ts` | Unit tests | 4 tests |
| `src/notifications/whatsapp/whatsapp-templates.ts` | Rules and helpers | The templates that must exist, approved, in the WhatsApp Manager of the business, with exactly these names and body variables. |
| `src/notifications/whatsapp/whatsapp.provider.ts` | Rules and helpers | WhatsApp Business, behind one interface. |

<!-- docs:end -->
