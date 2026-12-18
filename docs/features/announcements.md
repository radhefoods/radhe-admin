# Announcements

**Status:** Implemented
**API reference:** section 14 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: none of its own

News about a product or an offer, written by an admin and sent to the customers who opted in to news: by email, and by WhatsApp to those who also opted in to WhatsApp when it is configured. Nothing goes out by itself, and nothing goes out before the admin has seen the API's preview and confirmed the real numbers. Every message lands in the [notifications log](notifications.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/communication/announcements` | `src/app/(panel)/communication/announcements/page.tsx` | `AnnouncementsView` | The history, newest first |
| `/communication/announcements/new` | `src/app/(panel)/communication/announcements/new/page.tsx` | `AnnouncementComposeView` | Write, preview, send |
| `/communication/announcements/[id]` | `src/app/(panel)/communication/announcements/[id]/page.tsx` | `AnnouncementView` | Progress, content, details, cancel |

Navigation: "Announcements" in the Communication group.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `notifications.read` | The history and the page of an announcement |
| `notifications.manage` | The compose page (preview and send), "Cancel what has not gone out" |
| `catalog.read` | Choosing the product the news is about (`ProductPicker`); without it the field says the role does not include the catalogue |

Without `notifications.manage`: "New announcement" and the cancel button stay visible and disabled with a hint, and `/communication/announcements/new` shows the permission notice. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Write and send (two steps)

1. **Write.** Subject and Message in English (required) and German; an optional Link and Button label; an optional Product; the channels Email (on by default) and WhatsApp. The WhatsApp box is disabled unless the summary of the notifications says WhatsApp is on.
2. **"Preview"** sends `POST /announcements/preview`. Nothing is sent to customers. The form is replaced by the preview (`AnnouncementPreviewPanel`): who gets it by email and by WhatsApp, where the button leads, the WhatsApp template with its values, and the rendered email per language in a sandboxed frame (`sandbox=""`, the targets of its links removed by `withoutLinkTargets`).
3. "Back to editing" returns to the form with everything typed.
4. **"Send to N customers"** is blocked while the preview reached nobody. It opens a confirmation that restates the subject, the customers per channel and the number of messages, then sends `POST /announcements`. The panel opens the page of the announcement. A second send is prevented while the page changes.

A changed form asks before the page is left (`UnsavedGuard`).

### The history

Columns: Announcement (English subject and message, "Cancelled" when it was), About (the product, or "General news"), Channels, Recipients with the progress in words ("12 sent, 1 waiting, 1 failed", `progressText`), Sent. 25 per request with "Load more". `?productId=` narrows the list to one product and shows as a removable chip.

### One announcement

- **Progress**: a table of both channels by the six statuses of a message. A number above 0 links to those messages in the notifications log. While messages are queued or sending, the page reads the numbers again every 10 seconds.
- **Content** in both languages, and **Details**: product, channels, recipients, messages queued, where the button leads, its label, when and by whom it was sent, when it was cancelled.
- **"Open its messages"** leads to the log filtered by `announcementId`.
- **"Cancel what has not gone out"** is blocked when no message is queued. The confirmation restates the waiting messages per channel; afterwards the toast names how many were cancelled (the difference of the API's cancelled counts before and after).

## Rules and calculations

| Field | Rule (`schema.ts`) |
| ----- | ------------------ |
| Subject | English required, 160 characters per language |
| Message | English required, 2,000 characters per language; line breaks are kept |
| Link | Optional, an absolute `http://` or `https://` address, 500 characters |
| Button label | Optional, 160 characters; a German label needs the English one |
| Channels | At least one |

- Empty optional fields are left out of the request (`toAnnouncementInput`).
- "N customers" is `max(recipients.email, recipients.whatsapp)` of the preview (`customersReached`): the WhatsApp recipients are among the email recipients. "Messages in all" is their sum (`messagesQueued`). Both numbers come from the API's preview; who is a recipient is decided by the API (the customer's opt-in).
- Since 18 December 2026 `recipients.email` also counts the addresses that signed up for the newsletter in the shop without an account ([newsletter](newsletter.md)), and so does `recipients` of an announcement. The preview says so under the two counts: "Includes newsletter subscribers without an account." The labels still say "customers".
- Without a link the button leads to the product page when a product is chosen, else to the shop; the preview shows the address the API resolved.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/announcements` | The history, by cursor, with `progress` | `api.announcements.list` |
| `GET /v1/admin/announcements/{id}` | One announcement with its progress | `api.announcements.get` |
| `POST /v1/admin/announcements/preview` | Recipients and rendered messages | `api.announcements.preview` |
| `POST /v1/admin/announcements` | Send | `api.announcements.send` |
| `POST /v1/admin/announcements/{id}/cancel` | Withdraw the queued messages | `api.announcements.cancel` |
| `GET /v1/admin/products?q=&limit=8` | The product picker (from 2 characters) | `api.products.list` |
| `GET /v1/admin/notifications/summary` | Whether WhatsApp is on | `api.notifications.summary` |

Query keys: `queryKeys.announcements.list(query)` and `.detail(id)`. Send and cancel invalidate `invalidation.notification` (notifications, announcements, the attention overview, quotations). Errors of the preview appear in the form (`FormError`, field errors at their fields); `ANNOUNCEMENT_NO_RECIPIENTS` and other refusals of the send appear in the confirmation dialog; `ANNOUNCEMENT_NOT_FOUND` shows "This announcement does not exist".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/announcements/announcements-view.tsx` | The history, `AnnouncementAbout`, `progressText` |
| `src/features/announcements/announcement-compose-view.tsx` | The two steps and the send confirmation |
| `src/features/announcements/announcement-preview.tsx` | The preview panel and the sandboxed email frame |
| `src/features/announcements/announcement-view.tsx` | Progress, content, details, cancel |
| `src/features/announcements/product-picker.tsx` | The product search |
| `src/features/announcements/schema.ts` | Schema, input builder, `customersReached`, `messagesQueued`, `withoutLinkTargets` |
| `src/features/announcements/queries.ts` | Queries and mutations |
| `src/features/notifications/whatsapp-state.tsx`, `queries.ts` | The WhatsApp notice and `useWhatsappEnabled` |
| `src/lib/api/endpoints/communication.ts`, `src/lib/api/types/notifications.ts` | Endpoint functions and types |
| `src/features/announcements/announcement-flows.test.tsx`, `schema.test.ts` | Component and unit tests |
| `mocks/modules/communication.ts` | The mock API |

## Not built, limits and known gaps

- No drafts and no scheduling: an announcement exists only once it is sent.
- No choice of recipients: it goes to every customer who opted in to news; there are no segments and no test send to one address.
- A sent announcement cannot be edited or sent again; only its queued messages can be withdrawn.
- The history has no search; its only filter is the product from the address.
- No picture and no formatting in the message; the wording around it is the API's template.
- No browser test of its own; the pages are part of `e2e/accessibility.spec.ts` and `e2e/phone.spec.ts`.
