# Newsletter

**Status:** Implemented (met only the mock API so far; no browser spec)
**API reference:** section 41 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/newsletter.md`](../reference/backend/newsletter.md). Both are copies from `radhe-api`, replaced from there and never edited here.

A visitor of the shop signs up for the newsletter with an email address. **Since 2026-12-28 a yes counts at once in every place** (the owner's decision; brief `docs/integration/prompts/admin-panel-changes-2026-12-28.md` in `radhe-api`): an address signed up without a sign-in is subscribed from that moment and gets one notice by email (`newsletter_subscribed`). From 2026-12-26 until then it got one email with a link and waited as `pending` until the link was used; `pending` can only be such an older request now (it gets nothing and deletes itself after 7 days), and the page no longer says that a visitor has to confirm. Every yes leaves a **consent record**, the proof of it, which nothing can change (brief: `docs/integration/prompts/admin-panel-compliance-2026-12-26.md` in `radhe-api`; before that date an address was subscribed at once, the owner's decision of 18 December 2026). A subscribed address gets the announcements the admin sends, by email. This page lists everybody who said yes, shows how many people an announcement reaches, and holds the switch of the sign-up. The briefs are `docs/integration/prompts/admin-panel-newsletter-subscribers.md` and, for the subscription source and the customers in the list (20 December 2026), `docs/integration/prompts/admin-panel-newsletter-subscription-source.md` in `radhe-api`.

**The list holds everybody who said yes, each once:** the addresses without an account, and the customers whose news are on or were switched off again. The API reads each from where it is kept, so no address is in the list twice. An entry that is a customer carries `customer` (`{ id, name }`), and its `id` is the id of the customer; it works in every call of the list. A customer who never said yes, a blocked or closed account and a guest are no entries. An address that gets an account becomes that customer's entry by itself.

Every entry says **how its yes was given** (`subscriptionSource`), recorded with the yes:

| Value | Tag | Means |
| ----- | --- | ----- |
| `signed_in` | "Signed in" (blue) | The customer was signed in to the account of the address. |
| `guest` | "Guest" (grey) | Without a sign-in: an address without an account, or the address of an account typed into the footer with no session. |
| `unknown` | "Unknown" (quiet, outlined) | A yes from before 20 December 2026 where it cannot be told any more. Hint: "Subscribed before the source was recorded". |

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/communication/newsletter` | `src/app/(panel)/communication/newsletter/page.tsx` | `NewsletterView` | The summary, the switch of the sign-up, and two tabs kept in the address (`?tab=`): **Subscribers** and **Consent records**. |

The address is `routes.newsletter` in `src/lib/routes.ts`. "Newsletter" follows "Announcements" in the Communication group of `src/components/shell/nav.ts`.

The details of an entry are a dialog, kept in the address as `?subscriber=<id>`; there is no page per entry. The filters and the sort are kept in the address too (`status`, `subscriptionSource`, `locale`, `q`, `sort`).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `notifications.read` | The page, the list, the details of an entry, the consent records. |
| `notifications.manage` | The switch, "Unsubscribe", "Delete". |

The page is wrapped in `RequirePermission permission="notifications.read"`. Without `notifications.manage` the switch is disabled, the buttons of a row are not rendered (`Can`), and the two buttons of the details stay visible, disabled, with a hint (`ActionButton`). No new permission was added. The link from a customer entry to the customer page is a link only for an admin with `customers.read`; without it the name stands alone. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Summary

From `GET /newsletter/summary`, in one card: "**`recipients` people get your announcements**: `subscribers.subscribed` newsletter subscribers and `customers` customers." Under it, quieter, the same recipients by subscription source and the addresses that unsubscribed: "`sources.signed_in` signed in, `sources.guest` guests. `subscribers.unsubscribed` addresses without an account unsubscribed." "`sources.unknown` unknown" is added only while it is above 0 (`sourcesText` in `rules.ts`). `subscribers` counts the addresses without an account only, which is why the second sentence says so: the list also shows customers who unsubscribed. The panel prints the numbers of the API and adds nothing up (`summaryText` only chooses "person gets" or "people get"). While `subscribers.pending` is above 0 a line says "`n` addresses wait for their confirmation and get nothing yet." (`pendingText`); they are not in `recipients`.

### The switch

"Newsletter sign-up in the shop", from `GET /newsletter/settings`. It saves at once with `PUT /newsletter/settings` and the whole setting `{ enabled }`; there is no save button, because the setting is this one value. The note under it: "Off: the field disappears from the shop. Subscribers stay subscribed and keep getting announcements." While `enabled` is `false` the page shows the notice **"The sign-up is switched off."**

### The list

From `GET /newsletter/subscribers`, 25 per request, with "Load more" by `nextCursor` and the total of `GET /newsletter/subscribers/count` ("Showing 25 of 39 subscribers"). Under its title "Subscribers" stands what the list holds: "Everybody who said yes to the newsletter, each once: addresses that signed up in the shop without an account, and customers."

| Column | From |
| ------ | ---- |
| Email address | `email`; pressing it opens the details. Under it the name of the customer (`customer.name`), where the entry is an account with a name |
| Language | `locale`: "English", "German" (from 1024 px on) |
| Status | `status`, as a badge: "Waiting for confirmation" (attention), "Subscribed" (green), "Unsubscribed" (grey) |
| Date | `subscribedAt`, the yes in force or the last one |
| Source | `source`, where the yes was given: "Footer", "Profile", "Checkout", "Sign-up" (from 1280 px on) |
| Subscription source | `subscriptionSource`, as a tag: "Signed in", "Guest", "Unknown" (table above); the hint of a tag is its `title` |
| (actions) | "Unsubscribe" on a subscribed and on a pending row; "Delete" on a row without an account (`customer: null`) |

- **Filters:** Status (all by default), **Subscription source**, Language, and the search by the beginning of the address. `q` is sent from 2 characters on; a shorter text is never sent, and the field says so.
- **The filter "Subscription source"** offers "All subscribers" (no parameter; the same as nothing chosen), "Signed-in subscribers" (`subscriptionSource=signed_in`) and "Guest subscribers" (`guest`). It is kept in the address as `subscriptionSource`, sent to the list and to the count, and cleared with "Clear the filters". The API also takes `unknown`; the page does not offer it, and an address of the page that names it is read as no filter.
- **Sort:** Date newest or oldest first (`subscribedAt`), Address A to Z or Z to A (`email`), Subscribed first or Unsubscribed first (`status`). Without a choice the API sorts by the latest yes first (`subscribedAt:desc`).
- **Empty:** "Nobody has signed up yet." With filters set: "No subscriber matches", with "Clear the filters".
- There is **no "Add subscriber"**, no import and no way to change an entry: only the person can give the yes.

### The details of an entry

A dialog (`GET /newsletter/subscribers/{id}`; the row of the list is shown while it loads):

- **The address** (for a customer: **The customer**): email address, for a customer the name as a link to the customer page (`customer.id`; "Open the customer" where the account has no name), language of the emails, "Signed up" (`subscribedAt`), and `createdAt` as "First signed up" for an address and "Account created" for a customer.
- **Consent:** the subscription source (the tag, with its hint written out), where (`consent.source`), when (`consent.at`), the IP address (`consent.ip`) and the browser (`consent.userAgent`); "Not recorded" for `null`; and, when the API sends it, "Confirmed by email link" (`consent.confirmedAt`: the moment, or that no email confirmed it; "Not yet: the link was not used" on a pending address). The full proof is the consent record of the address.
- **Unsubscribed**, only for an unsubscribed entry: when (`unsubscribedAt`) and how: `link` → "By the link in an email", `profile` → "In the profile", `admin` → "By `unsubscribedByAdmin.name`" ("By an admin" when the API names nobody). `unsubscribedBy: null` on an unsubscribed customer means the way was not recorded: the date stands alone.

### Unsubscribe

On a subscribed entry, in its row and in the details. A question first. For an address: "This address will get no more announcements. It stays in the list as unsubscribed, and the person can sign up again in the shop." For a customer ("Unsubscribe this customer?"): "The news of this customer account are switched off: it will get no more announcements. It stays in the list as unsubscribed, and the customer can switch the news on again in the profile." Then `POST /newsletter/subscribers/{id}/unsubscribe`, the same call for both; the row takes over the answer at once, and the lists, the count, the summary and the consent records are read again. News that wait in the queue for the address are cancelled by the API.

On a **pending** address the same button asks "Remove this request?": nothing is subscribed yet, the request is removed and leaves the list, and the link of its confirmation email stops working.

### Delete

On an address without an account only (`customer: null`), in its row and in the details. A customer entry has no "Delete" anywhere: the entry is the account, which the customer closes. The question says that it cannot be undone, that news that wait in the queue for the address are cancelled, and that **its consent record is marked as withdrawn and kept for three years**, as the proof that news were sent with consent. Then `DELETE /newsletter/subscribers/{id}` (`204`); the row leaves the list at once, and the count, the summary and the consent records are read again.

### Consent records (`consent-records.tsx`, 26 December 2026)

The tab "Consent records" lists `GET /newsletter/consents`, newest first, by numbered pages: the proof of every yes to news. **Read only:** there is no button that changes or deletes a record.

| Column | From |
| ------ | ---- |
| Email address | `email`; pressing it opens the record |
| Status | `status`: "In force" (`active`), "Withdrawn" (`NEWSLETTER_CONSENT_STATUS`) |
| Where | `place`: Footer, Checkout, Sign-up, Profile |
| Proof | `proof`: "Signed in" (`account`), "Subscribed without a confirmation link" (`single_opt_in`, since 2026-12-28), "Confirmed by email link" (`double_opt_in`), "Recorded before 26 Dec 2026" (`recorded_earlier`) |
| Given on | `givenAt` |
| Withdrawn on and how | `withdrawnAt` and `withdrawnBy`: by the link in an email, in the profile, by an admin (with the name), with the closed account |
| Deleted after | `deleteAfter`, for a withdrawn record |

- **Filters:** Status, and the search by the beginning of the address (`q`). Filters, page and the open record are kept in the address (`consentStatus`, `consentQ`, `consentPage`, `consent`).
- **The record** opens as a dialog (`GET /newsletter/consents/{id}`) with every field: the address, the customer account as a link, the language, when it was recorded; where and when the yes was given, the proof with its meaning, whether the person was signed in, IP address and browser; **the words beside the box** with their version and, when it is set, the heading above the box over them (`wording.label`, since version 3 of 2026-12-28; `null` on older records) (`wording`; "not recorded" on a yes of before 26 Dec 2026); the confirmation by link with its IP address and browser; the withdrawal with how and when, and the day after which the record deletes itself. Its only button is "Close".
- **Cart reminders are not shown** (removed on 2026-12-28): the API still answers `coversCartReminders`, but it is true for every record in force, whichever words it was given to, so the column, the line of the cards and the line of the record are gone ([shopping carts](shopping-carts.md)). A yes that was renewed to newer words shows what it said before under **Earlier words** (`earlier`, the oldest first): the words with their version, where, the proof and when.
- **On the customer page** the card "Newsletter consent records" shows the records of the account (`customerId`), also for a closed account; it is asked only with `notifications.read`. See [customers](customers.md).

### Errors

`NEWSLETTER_SUBSCRIBER_NOT_FOUND` (the address got an account, or was deleted): shown in the question or in the details, and the lists, the count and the summary are read again (`reloadIfGone`). `NEWSLETTER_SUBSCRIBER_IS_CUSTOMER` (`409`, "Delete" on a customer entry): the page offers no such button, so it can only come from a stale page; its sentence in `error-text.ts` is "This subscriber is a customer account. Unsubscribe it instead." `NEWSLETTER_DISABLED` is a code of the shop's route; it has a sentence in `error-text.ts` so that it never reads as a server error.

## Announcements and the log of messages

- The preview of an announcement counts these addresses in `recipients.email`. Under the two counts the preview says "Includes newsletter subscribers without an account." ([announcements](announcements.md)). The labels there still say "customers" for the count.
- An email to such an address is a message of the log with the address in `to` and no customer: the list shows the address, and the page of the message shows no customer link ([notifications](notifications.md)). Nothing had to change for it.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/newsletter/newsletter-view.tsx` | The page: notice, summary, switch, the two tabs. |
| `src/features/newsletter/consent-records.tsx` | The tab "Consent records", the dialog of a record, and `CustomerConsentRecords` for the customer page. |
| `src/features/newsletter/subscribers-list.tsx` | The list, its filters, "Load more", the two questions. |
| `src/features/newsletter/subscriber-dialog.tsx` | The details of an entry, with the link to the customer. |
| `src/features/newsletter/subscription-source-tag.tsx` | The tag of the subscription source. |
| `src/features/newsletter/rules.ts` | Labels, the tags and the filter of the subscription source, the sort options, the sentences of the summary, how an entry unsubscribed. |
| `src/features/newsletter/queries.ts` | Reads and writes. |
| `src/lib/api/endpoints/newsletter.ts`, `src/lib/api/types/newsletter.ts` | Endpoint functions, types, `NEWSLETTER_RULES`. |
| `src/lib/status/index.ts` | `NEWSLETTER_STATUS`, `NEWSLETTER_CONSENT_STATUS`, the tones of the badges. |
| `src/features/newsletter/newsletter-flows.test.tsx` | Component tests against the mock: every workflow above. |
| `mocks/modules/newsletter.ts` | The mock API: the eight routes over one list of the nine demo addresses and the demo customers whose news are on or were (`subscriptionSource`, `customer`, the filter, `sources` in the summary, `409` for "Delete" on a customer). What an account keeps of its yes and its no is `newsletterCustomerNews` in `mocks/db.ts`; eight customers have a record there, so that the list has all three sources, a yes in the profile, and customers who unsubscribed in the profile, by a link, by an admin and with no way recorded. `mocks/modules/communication.ts` counts the subscribed addresses in the preview of an announcement and queues an email for each. |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** The page has only met the mock; there is no browser spec.
- **A consent record cannot be exported from the panel:** the API offers a list and one record, no file.
- **The fields of 2026-12-26 are optional in the panel's types** (`subscribers.pending`, `consents` of the summary, `consent.confirmedAt`), so that an older answer still reads.
- **The filter does not offer "Unknown".** The brief names three choices; the API takes `subscriptionSource=unknown` too, and the tag shows such entries in the list.
- **"`subscribers.unsubscribed`" counts addresses only.** The API has no count of the customers who unsubscribed; the status filter of the list shows them, with its own total.
- **In the demo data of the mock the sources do not add up to the recipients:** the mock's guests kept the news switched on from an older seed and are counted as customers, but a guest is no entry of the list. The API counts `sources` from the list in the same way.
- **The wording of the announcements still says "customers"** ("Send to 49 customers") although the count now holds addresses without an account. The brief asked for no change there.
- The page does not show the emails that went to one address. They are in the log of messages; its search is by customer, order and announcement, not by address.
