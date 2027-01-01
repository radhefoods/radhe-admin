# Notifications

**Status:** Implemented
**API reference:** section 13 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) (13.2: the delivery of an email) · backend rules: [`reference/backend/notifications.md`](../reference/backend/notifications.md); WhatsApp readiness is section 18

The log of every message the shop sends: emails, and WhatsApp messages when WhatsApp is configured. The API queues, sends and retries the messages by itself. An admin reads what was sent, to whom and how it went, sends a failed message again and withdraws a queued one. The panel composes no message here; news written by hand are [announcements](announcements.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/communication/notifications` | `src/app/(panel)/communication/notifications/page.tsx` | `NotificationsView` | Counts per status, the state of WhatsApp, the log |
| `/communication/notifications/[id]` | `src/app/(panel)/communication/notifications/[id]/page.tsx` | `NotificationView` | One message |

Navigation: "Notifications" in the Communication group, with the number of failed messages as a red badge (`attention.notifications.failed`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `notifications.read` | Both pages, the summary |
| `notifications.manage` | "Run the queue now", "Send again", "Cancel the message" |
| `customers.read`, `orders.read`, `catalog.read` | The name of a customer, an order or a product next to its id in a filter chip or the "About" card (`useRecordName`); without it the short id is shown |

Without `notifications.read` both pages show the permission notice. Without `notifications.manage` the three actions stay visible and disabled with a hint (`ActionButton`). See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### The log

1. **Counts per status** (`StatusCounts`, from `GET …/summary`): Queued, Sending, Sent, Failed, Skipped, Cancelled. A count is a button that filters the log to that status; pressing it again removes the filter.
2. **The state of WhatsApp** (`WhatsappState`, from `whatsappEnabled` of the summary): "WhatsApp is on" or "WhatsApp is not set up", with a link "Show the skipped WhatsApp messages" while it is off.
3. **Filters**, all in the address: Status, Type, Channel, a sort (Newest first, Oldest first, By status, By type, By channel), and chips for `customerId`, `orderId`, `orderNumber`, `announcementId` and `quotationId` that arrive through links from other pages.
4. **The table**: Message (type; the last error in red for a failed one, else the subject), Channel, Recipient, About (the order, or the announcement), Status, Attempts ("1 of 6"), Created. 50 messages per request, "Load more", with the total from `GET …/count`. Next to the status stands a second small badge for the **delivery** of an email when the provider reported one (`DeliveryBadge`); nothing while `delivery` is `null`.
5. **"Run the queue now"** works the queue at once and shows what the run did ("3 sent, 1 retried, 0 failed, 0 skipped, 0 recovered"). The queue also runs by itself every five minutes.

### One message

- **Outcome** first: why a failed message was given up (the provider's last answer), why a skipped or cancelled one was not sent (`reason`), when a queued one is tried next.
- **Message**: recipient, subject, type, channel, language, status, attempts, next attempt, the dates, the provider's message id, the last error, the reason. Under the status of a sent message stands what "sent" says: "Sent: the email provider has taken the email."
- **Delivery** (emails only, `DeliveryLine`): the badge, when the provider reported it (`delivery.at`), what the report means, and `delivery.detail` in the provider's own words. A sent email without a report reads "No report from the email provider."; an email that is not sent yet shows a dash.
- **Rendered from**: the values of `data` the message was built from, one row each (`dataRows`). The body of the email itself is not shown.
- **Attachments**: an invoice PDF links to the invoice.
- **About**: links to the customer, order, quotation, return, refund, announcement and product the message belongs to, and "All messages to this customer".
- **Attempts**: the history, newest first.

| Action | Offered when | Confirmation | Request |
| ------ | ------------ | ------------ | ------- |
| Send again | Status failed, skipped or cancelled (`canRetry`) | Recipient, message and status are restated | `POST …/{id}/retry` |
| Cancel the message | Status queued (`canCancel`) | Optional reason, at most 500 characters | `POST …/{id}/cancel` |

"Send again" is blocked before any request for a WhatsApp message whose type has no WhatsApp template, or while WhatsApp is not configured (`retryBlocked`). When the API answers `NOTIFICATION_TRANSITION_NOT_ALLOWED`, the dialog stays open, explains it (`refusalText`) and the message is read again.

## What triggers a message

The panel sends no message itself. It knows these types (`NOTIFICATION_TYPES` in `src/lib/api/types/notifications.ts`); when each is sent is the API's rule, section 13.1.

| Type | About | WhatsApp too |
| ---- | ----- | ------------ |
| `order_confirmed`, `order_cancelled`, `order_delivered` | An order | No |
| `order_dispatched` | An order, with the tracking | Yes |
| `payment_failed` | A payment attempt on a pending order | No |
| `checkout_not_accepted` | A payment on Stripe's page that the shop could not accept as an order (since 2026-12-28): "Order not accepted after the payment". Nothing was charged; to the address given at Stripe | No |
| `return_requested`, `return_approved`, `return_rejected`, `return_completed` | A return | No |
| `refund_completed` | A refund | No |
| `announcement` | News written by an admin | Yes |
| `quotation_received`, `quotation_request_admin`, `quotation_sent` | A wholesale quotation | No |
| `back_in_stock`, `back_in_stock_confirm` | A pack size a customer waits for: the email itself, and the one that asks a visitor to confirm the address ([back in stock](back-in-stock.md)) | No |

| `withdrawal_received`, `withdrawal_received_admin` | A declaration of withdrawal from the shop: "Withdrawal: confirmation of receipt" to the address of the declaration, "Withdrawal: heads-up to the company" to the company email ([withdrawals](withdrawals.md)) | No |
| `withdrawal_accepted`, `withdrawal_rejected` | The decision of the shop on a declaration (since 2026-12-26): "Withdrawal accepted", "Withdrawal not accepted" | No |
| `newsletter_confirm` | The link that confirmed an address for the newsletter (2026-12-26 to 2026-12-28; not sent any more, kept for the messages on record): "Newsletter: confirm the address" ([newsletter](newsletter.md)) | No |
| `newsletter_subscribed` | The notice to an address that was subscribed without a sign-in, with an unsubscribe link (since 2026-12-28): "Newsletter: subscription notice" ([newsletter](newsletter.md)) | No |

| `composed_email` | An email an admin wrote with the [email composer](email-composer.md): "Email written by an admin", one record per message that left. The record names its email (`emailId`), the sender (`from`) and the copies (`cc`, `bcc`). | No |

A record with an `emailId` links to its email in the log ("Email" in the "About" column) and on its page ("Open the email with its text"), where From, CC and BCC are shown too. The list accepts `?emailId=` (the messages of one email), shown as the chip "Email"; the page of a sent email links every message here.

The list also accepts `?productId=` (the back-in-stock emails of a product), shown as a chip with the product's name; nothing in the panel links with it yet.

Actions elsewhere in the panel cause messages through the API: a status change of an order, a decided return, a completed refund, a sent quotation, an announcement. Their mutations invalidate `queryKeys.notifications.all`, so the log follows.

**Back-in-stock notifications do not exist.** There is no such message type, no subscription list, no setting and no screen in the panel, the mock API or the copied API reference. A message record has a `productId`, shown as a link, but nothing in the panel creates a message for a product coming back into stock.

## Rules and calculations

- Statuses and their meaning (`STATUS_MEANING` in `labels.ts`): queued (waiting, or due for another attempt), sending, sent (the provider has taken the message, which does not say that it arrived), failed (given up: refused, or six attempts failed), skipped (not sent on purpose, for example while WhatsApp is not configured), cancelled (withdrawn by an admin).
- **The delivery of an email** (`delivery: null | { status, at, detail }` on every notification, since 2026-12-09) is what the provider reported after it took the email. The status kind is `emailDelivery` in `src/lib/status/index.ts`, the explanations `DELIVERY_MEANING` in `labels.ts`:

  | `delivery.status` | Badge | Tone |
  | ----------------- | ----- | ---- |
  | `delivered` | Delivered | success |
  | `delayed` | Delayed | attention |
  | `bounced` | Bounced | danger |
  | `complained` | Marked as spam | danger |
  | `rejected` | Rejected by the provider | danger |

  **`null` is never read as "not delivered".** It means that nothing was reported: the server has delivery reports only where they are set up ([`reference/backend/aws-ses-setup.md`](../reference/backend/aws-ses-setup.md), "Delivery reports"), and without them every message answers `null`. "Delivered" says that the mail server of the recipient took the email, not that it lies in the inbox. A bounce does not stop later emails to the address; the panel offers nothing for that.
- Retry delays stated on the page: 1 min, 5 min, 30 min, 2 h, 12 h. They are text; the API schedules.
- In "Rendered from", a whole number under a key that names an amount (`amount`, `total`, `price`, `fee`, `due`, `paid`, `refunded`) is printed as money in whole cents; an ISO moment as a date and time in German time; an address as a link.
- `orderNumber` in the address is made upper-case before it is sent.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/notifications` | The log, by cursor | `api.notifications.list` |
| `GET /v1/admin/notifications/count` | The total under the filters | `api.notifications.count` |
| `GET /v1/admin/notifications/summary` | Counts per status, `whatsappEnabled` | `api.notifications.summary` |
| `GET /v1/admin/notifications/{id}` | One message with `data` | `api.notifications.get` |
| `POST …/{id}/retry` | Send again | `api.notifications.retry` |
| `POST …/{id}/cancel` | Withdraw | `api.notifications.cancel` |
| `POST /v1/admin/notifications/run` | Work the queue now | `api.notifications.run` |

Query keys: `queryKeys.notifications.list(query)`, `.count(query)`, `.summary()`, `.detail(id)`. Retry, cancel and run invalidate `invalidation.notification`: notifications, announcements, the attention overview and quotations (whose pages show their emails). `NOTIFICATION_NOT_FOUND` shows "This message does not exist".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/notifications/notifications-view.tsx` | The log, the counts, the filters |
| `src/features/notifications/notification-view.tsx` | The page of one message |
| `src/features/notifications/notification-actions.tsx` | "Send again" and "Cancel the message" with their dialogs |
| `src/features/notifications/labels.ts` | Type and channel names, status meanings, `sentMeaning`, `DELIVERY_MEANING`, `NO_DELIVERY_REPORT`, `canRetry`, `canCancel`, `retryBlocked`, `dataRows`, `runResultText` |
| `src/features/notifications/delivery.tsx` | `DeliveryBadge`, `DeliveryLine`: the delivery of an email, also used by [back in stock](back-in-stock.md) |
| `src/features/notifications/whatsapp-state.tsx`, `filter-chip.tsx` | The WhatsApp notice; the removable chip of a filter from the address |
| `src/features/notifications/queries.ts` | Queries, mutations, `useWhatsappEnabled`, `useRecordName` |
| `src/lib/api/endpoints/communication.ts`, `src/lib/api/types/notifications.ts` | Endpoint functions and types |
| `src/features/notifications/notification-flows.test.tsx`, `labels.test.ts` | Component and unit tests |
| `e2e/accessibility.spec.ts`, `e2e/phone.spec.ts` | The page is part of the accessibility and phone runs; it has no browser test of its own |
| `mocks/modules/communication.ts` | The mock API. The demo emails carry a delivery (`seedDeliveries` in `mocks/seed.ts`): most delivered, every fifth without a report, one each delayed, bounced, marked as spam and rejected |

## Not built, limits and known gaps

- No filter by delivery: the API has none, so bounced emails cannot be listed by themselves.
- The delivery was tested against the mock only.
- No template editor, no preview of a sent email, no resend to another address, no bulk retry or bulk cancel.
- No text search in the log; the filters above are all there is.
- The "About" column of the list names an order or an announcement only; the message of a quotation, or of a return or refund without an order number, shows a dash there (its page has the links). The quotation chip shows a short id, not the quotation number.
- The messages are for customers and wholesale requesters; there is no notification centre for admins. What needs an admin is on the [start page](dashboard.md).
