# Newsletter

**Status:** Implemented (met only the mock API so far; no browser spec)
**API reference:** section 41 of `docs/api/admin-api.md` in `radhe-api` · backend rules: `docs/features/newsletter.md` in `radhe-api`. The copies in this repository (`docs/api/admin-api-reference.md`, `docs/reference/backend/`) do not hold them yet; they are replaced from `radhe-api`, never edited here.

A visitor of the shop signs up for the newsletter in the footer with an email address and is subscribed at once: no account, no confirmation email (the owner's decision of 18 December 2026). Such an address gets the announcements the admin sends, by email. This page lists these addresses, shows how many people an announcement reaches, and holds the switch of the sign-up. The brief is `docs/integration/prompts/admin-panel-newsletter-subscribers.md` in `radhe-api`.

**The list holds the addresses without an account only.** A customer who switched the news on in the account is a customer ([customers](customers.md)); the summary counts them. An address that gets an account moves there by itself and leaves this list.

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/communication/newsletter` | `src/app/(panel)/communication/newsletter/page.tsx` | `NewsletterView` | The summary, the switch of the sign-up, the list of subscribers. |

The address is `routes.newsletter` in `src/lib/routes.ts`. "Newsletter" follows "Announcements" in the Communication group of `src/components/shell/nav.ts`.

The details of an address are a dialog, kept in the address as `?subscriber=<id>`; there is no page per address. The filters and the sort are kept in the address too (`status`, `locale`, `q`, `sort`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `notifications.read` | The page, the list, the details of an address. |
| `notifications.manage` | The switch, "Unsubscribe", "Delete". |

The page is wrapped in `RequirePermission permission="notifications.read"`. Without `notifications.manage` the switch is disabled, the buttons of a row are not rendered (`Can`), and the two buttons of the details stay visible, disabled, with a hint (`ActionButton`). No new permission was added. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Summary

From `GET /newsletter/summary`, in one card: "**`recipients` people get your announcements**: `subscribers.subscribed` newsletter subscribers and `customers` customers." Under it, quieter: "`subscribers.unsubscribed` unsubscribed". The panel prints the numbers of the API and adds nothing up (`summaryText` in `rules.ts` only chooses "person gets" or "people get").

### The switch

"Newsletter sign-up in the shop", from `GET /newsletter/settings`. It saves at once with `PUT /newsletter/settings` and the whole setting `{ enabled }`; there is no save button, because the setting is this one value. The note under it: "Off: the field disappears from the shop. Subscribers stay subscribed and keep getting announcements." While `enabled` is `false` the page shows the notice **"The sign-up is switched off."**

### The list

From `GET /newsletter/subscribers`, 25 per request, with "Load more" by `nextCursor` and the total of `GET /newsletter/subscribers/count` ("Showing 25 of 39 subscribers"). Under its title "Subscribers" stands what the list is not: "Addresses that signed up in the shop without an account. Customers who get the news are counted above."

| Column | From |
| ------ | ---- |
| Email address | `email`; pressing it opens the details |
| Language | `locale`: "English", "German" |
| Status | `status`, as a badge: "Subscribed" (green), "Unsubscribed" (grey) |
| Date | `subscribedAt`, the sign-up in force |
| Source | `source`: "Footer" |
| (actions) | "Unsubscribe" on a subscribed row, "Delete" on every row |

- **Filters:** Status (all by default), Language, and the search by the beginning of the address. `q` is sent from 2 characters on; a shorter text is never sent, and the field says so.
- **Sort:** Date newest or oldest first (`subscribedAt`), Address A to Z or Z to A (`email`), Subscribed first or Unsubscribed first (`status`). Without a choice the API sorts newest first.
- **Empty:** "Nobody has signed up yet." With filters set: "No subscriber matches", with "Clear the filters".
- There is **no "Add subscriber"**, no import and no way to change an address: only the person can give the yes.

### The details of an address

A dialog (`GET /newsletter/subscribers/{id}`; the row of the list is shown while it loads):

- **The address:** email address, language of the emails, "Signed up" (`subscribedAt`), "First signed up" (`createdAt`).
- **Consent:** where (`consent.source`: "Footer"), when (`consent.at`), the IP address (`consent.ip`) and the browser (`consent.userAgent`); "Not recorded" for `null`. A sentence says that this is all there is to show for the yes: no email confirmed the address.
- **Unsubscribed**, only for an unsubscribed address: when (`unsubscribedAt`) and how: `link` → "By the link in an email", `admin` → "By `unsubscribedByAdmin.name`" ("By an admin" when the API names nobody).

### Unsubscribe

On a subscribed address, in its row and in the details. A question first: "This address will get no more announcements. It stays in the list as unsubscribed, and the person can sign up again in the shop." Then `POST /newsletter/subscribers/{id}/unsubscribe`; the row takes over the answer at once, and the lists, the count and the summary are read again.

### Delete

On every address. The question says that it cannot be undone, that the record of the consent goes with the address, and that an email already queued for it still goes out. Then `DELETE /newsletter/subscribers/{id}` (`204`); the row leaves the list at once, and the count and the summary are read again.

### Errors

`NEWSLETTER_SUBSCRIBER_NOT_FOUND` (the address got an account, or was deleted): shown in the question or in the details, and the lists, the count and the summary are read again (`reloadIfGone`). `NEWSLETTER_DISABLED` is a code of the shop's route; it has a sentence in `error-text.ts` so that it never reads as a server error.

## Announcements and the log of messages

- The preview of an announcement counts these addresses in `recipients.email`. Under the two counts the preview says "Includes newsletter subscribers without an account." ([announcements](announcements.md)). The labels there still say "customers" for the count.
- An email to such an address is a message of the log with the address in `to` and no customer: the list shows the address, and the page of the message shows no customer link ([notifications](notifications.md)). Nothing had to change for it.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/newsletter/newsletter-view.tsx` | The page: notice, summary, switch. |
| `src/features/newsletter/subscribers-list.tsx` | The list, its filters, "Load more", the two questions. |
| `src/features/newsletter/subscriber-dialog.tsx` | The details of an address. |
| `src/features/newsletter/rules.ts` | Labels, the sort options, the sentence of the summary, how an address unsubscribed. |
| `src/features/newsletter/queries.ts` | Reads and writes. |
| `src/lib/api/endpoints/newsletter.ts`, `src/lib/api/types/newsletter.ts` | Endpoint functions, types, `NEWSLETTER_RULES`. |
| `src/lib/status/index.ts` | `NEWSLETTER_STATUS`, the tones of the badge. |
| `src/features/newsletter/newsletter-flows.test.tsx` | Component tests against the mock: every workflow above. |
| `mocks/modules/newsletter.ts` | The mock API: the eight routes, nine demo addresses in both statuses and languages. `mocks/modules/communication.ts` counts the subscribed addresses in the preview of an announcement and queues an email for each. |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** The page has only met the mock; there is no browser spec.
- **The wording of the announcements still says "customers"** ("Send to 49 customers") although the count now holds addresses without an account. The brief asked for no change there.
- The page does not show the emails that went to one address. They are in the log of messages; its search is by customer, order and announcement, not by address.
