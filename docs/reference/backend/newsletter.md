# Newsletter sign-up for visitors

Anyone can sign up for the newsletter in the footer of the shop with an email address. The address is subscribed **at once**: no account, no sign-in, no email that confirms it (the owner's decision of 2026-12-18). It then gets the announcements the admin sends, like a customer who switched the news on in the account, and every such email carries a link that unsubscribes it.

| | |
| --- | --- |
| **Status** | Implemented. On from the start (`enabled`); the admin can switch the sign-up off |
| **Since** | 2026-12-18; the subscription source and the customers in the admin's list since 2026-12-20 |
| **Code** | `src/modules/newsletter`; the sending in `src/modules/announcements/announcements.service.ts` |
| **Collection** | `newsletterSubscribers`; the yes of an account is on `customers`; the emails are records of `notifications` |
| **Setting** | `newsletter` |
| **Permissions** | `notifications.read`, `notifications.manage` |
| **Admin panel** | The page is built; the column "Subscription source", its filter and the customers in the list (2026-12-20) are not started |
| **Retail website** | The field in the footer is built; the call of the signed-in customer (2026-12-20) is not started |
| **Tests** | `test/newsletter.e2e-spec.ts`, `src/modules/newsletter/newsletter-token.spec.ts` |

What an announcement is and how an email is queued, sent and retried is in [notifications](notifications.md); the switch of a signed-in customer is in [customer accounts](customer-accounts.md).

## 1. Rules

**Signing up**

- `POST /v1/store/newsletter` with `{ email, consent: true, locale? }`. Public, 5 calls per minute per IP address.
- `consent` must be `true`: the form says what is sent, and the sign-up records when it was agreed to. Anything else is `400 VALIDATION_FAILED`, and so is a text that is not an email address.
- The address is trimmed and stored in lower case, so `Gita@Example.com` and `gita@example.com` are one subscriber.
- The answer is `200 { subscribed: true, alreadySubscribed }`. `alreadySubscribed` is `true` when the address was subscribed before this call; nothing is changed then, and the first yes stays on record.
- An address that unsubscribed earlier is subscribed again, with the new yes in place of the old one and the language of this call.
- **No email is sent** by a sign-up, and there is no call that confirms one.
- While the setting is off the call answers `409 NEWSLETTER_DISABLED`.
- **A signed-in customer** signs up with `POST /v1/store/me/newsletter` and `{ consent: true }`: the address is the one of the account, and the answer is the same. The call needs the session (`401 AUTH_TOKEN_INVALID` without one, which makes the shop renew an expired session and repeat the call), so the yes is known to be given signed in.

**One address, one place**

- **An address without an account** gets a record in `newsletterSubscribers`. A guest who only ordered without an account counts as a visitor here: a guest has no switch to look at.
- **The address of an account** (a customer who signs in) gets no record. The sign-up switches the news of that account on (`communication.marketingOptIn`), exactly as the switch in the profile does, and `alreadySubscribed` says whether it was on already. The account keeps what there is to show for this yes in `communication.marketingConsent` (below).
- **The admin's list shows both**, each read from where it is kept: the addresses without an account, and the active customers whose news are on or were switched off again. Nothing is copied from one place to the other, so no address is in the list twice.
- **A visitor who creates an account later** keeps the subscription: when the sign-up is completed, the account starts with the news on (`marketingOptIn: true`, `marketingOptInAt` = the time of the newsletter sign-up) and the record of the address is deleted. An address that had unsubscribed starts with the news off; its record is deleted too. From then on the switch of the profile decides.
- **Closing an account** deletes whatever is recorded here for its address.
- Should a record and an account ever exist for one address (two requests at the same moment), **the account decides**: the record is not written to, and the next sign-up of the address removes it.

**What is recorded as the yes**

No confirmation proves that the person who typed the address owns it, so the sign-up records what it can:

| Field | Content |
| --- | --- |
| `consent.source` | `footer` |
| `consent.at` | When the address signed up |
| `consent.ip` | The IP address of the request |
| `consent.userAgent` | The browser, at most 300 characters |
| `consent.signedIn` | Whether the yes was given signed in to the account of the address. Always `false` for an address without an account |

For an address with an account the same values are kept on the customer as `communication.marketingConsent`, for a yes in the footer (`source: "footer"`) and, since 2026-12-20, for a yes in the profile too (`source: "profile"`, `signedIn: true`). They are written when a yes switches the news on, so a yes in force keeps its first record, and the next yes after a no replaces it. Neither is answered by any route of the shop.

**The subscription source**

Every entry of the admin's list says how its yes was given (`subscriptionSource`). It is recorded with the yes, never worked out later from who the customer is today.

| Value | The panel shows | When |
| --- | --- | --- |
| `signed_in` | Signed in | The customer was signed in to the account of the address: `POST /v1/store/me/newsletter`, the switch of the profile, or the footer call carrying the session of that account |
| `guest` | Guest | Without a sign-in: an address without an account, or the address of an account typed into the footer with no session of that account. A signed-in customer who types **another** address is a guest for that address: nothing shows that it is theirs |
| `unknown` | Unknown | A yes from before 2026-12-20 where it cannot be told any more: the address of an account typed into the footer, when the session was not looked at |

A yes from before 2026-12-20 is told where the facts allow it: a customer whose yes left no record gave it in the profile, which needs a sign-in (`signed_in`); an address without an account had no account to sign in to (`guest`). Nothing was written to old records for this.

**Announcements**

- An announcement goes to the active customers with `marketingOptIn` **and** to every subscribed address, each once ([notifications](notifications.md#4-announcements)).
- An address without an account gets it **by email only**, in the language of its sign-up, greeted without a name ("Hello," / "Hallo,"). An announcement that goes by WhatsApp alone reaches none of them.
- The record of an address that has an account, or that belongs to a customer the announcement already reaches, is left out. Nobody gets the news twice.
- `recipients.email` of the preview and `recipients` of an announcement count customers and addresses together.
- Each email is a record of `notifications` with the type `announcement`, the address in `to` and no `customerId`.

**Unsubscribing**

- Every announcement to such an address carries the link `<SHOP_URL>/unsubscribe/<token>` at its foot and as the `List-Unsubscribe` header: the same page customers use.
- `POST /v1/unsubscribe/{token}` serves both kinds of link and answers both the same: `200 { email, marketingOptIn: false }`. The page of the shop needs no change.
- The token of an address begins with `n.` and is the address itself, encrypted with a key derived from `LINK_HMAC_SECRET` (AES-256-GCM). Only the API can make one, a changed one is refused (`404 CUSTOMER_NOT_FOUND`, "This link is not valid."), and the address stands in no link, browser history or server log.
- Because the token carries the address and not the id of a record, **a link in an old email keeps working** after the address got an account: it then switches the news of that account off.
- Using a link twice changes nothing. The record stays, as `unsubscribed`, with the date and `unsubscribedBy: "link"`.
- The admin can unsubscribe an address for a person who asks another way (`unsubscribedBy: "admin"`), and delete a record for good for a person who asks for their data to be erased.
- **A customer** who says no is kept the same way on the account: `communication.marketingOptOutAt` and, since 2026-12-20, how (`marketingOptOutBy`: `profile`, `link`, `admin`) and by which admin. The admin can unsubscribe a customer in the list (the news of the account are switched off) but not delete one there: the entry is the account, which the customer closes (`409 NEWSLETTER_SUBSCRIBER_IS_CUSTOMER`).

**The setting** (`newsletter`, replaced as a whole)

| Field | Default | Means |
| --- | --- | --- |
| `enabled` | `true` | Whether the shop takes sign-ups. Off: `GET /v1/store/settings` says so, the shop hides the field, and the call answers `409 NEWSLETTER_DISABLED`. Who is subscribed stays subscribed and keeps getting announcements; the unsubscribe links keep working |

## 2. Statuses

| Status | Means | Next |
| --- | --- | --- |
| `subscribed` | Gets the announcements | `unsubscribed` (the link, or the admin); deleted when the address gets an account |
| `unsubscribed` | Gets nothing. Kept, so that the admin sees it | `subscribed` when the address signs up again |

A customer in the list is `subscribed` while `communication.marketingOptIn` is on, and `unsubscribed` when it was on once and is off (`marketingOptOutAt`). A customer who never said yes is no entry. An account that is blocked or closed gets no news and is not listed.

## 3. API

**Retail website**

<!-- docs:routes /v1/store/newsletter -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/store/newsletter` | Public | Sign up for the newsletter with an email address |

<!-- docs:end -->

| Call | Body | Answer |
| --- | --- | --- |
| `POST /v1/store/newsletter` | `{ email, consent: true, locale? }` | `200 { subscribed: true, alreadySubscribed }`. 5 calls per minute per IP. With the session of the account of the address the yes counts as given signed in |
| `POST /v1/store/me/newsletter` | `{ consent: true }` | The same answer, for the address of the signed-in customer. `401 AUTH_TOKEN_INVALID` without a session; 5 calls per minute. Listed with [customer accounts](customer-accounts.md#9-api) |
| `POST /v1/unsubscribe/{token}` | | `200 { email, marketingOptIn: false }`. 10 per minute. Listed with [customer accounts](customer-accounts.md#9-api) |

`locale` (`en`, `de`) is the language of the emails; without it the `Accept-Language` header. `GET /v1/store/settings` carries `newsletter { enabled }`: the shop shows the field only while it is `true`.

**Admin panel**

<!-- docs:routes /v1/admin/newsletter -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/newsletter/settings` | Admin: `notifications.read` | Whether the shop takes newsletter sign-ups |
| PUT | `/v1/admin/newsletter/settings` | Admin: `notifications.manage` | Switch the newsletter sign-up of the shop on or off |
| GET | `/v1/admin/newsletter/summary` | Admin: `notifications.read` | How many get the news |
| GET | `/v1/admin/newsletter/subscribers` | Admin: `notifications.read` | Everybody who subscribed, latest yes first unless sorted |
| GET | `/v1/admin/newsletter/subscribers/count` | Admin: `notifications.read` | How many subscribers match the filters of the list |
| GET | `/v1/admin/newsletter/subscribers/{id}` | Admin: `notifications.read` | One subscriber |
| POST | `/v1/admin/newsletter/subscribers/{id}/unsubscribe` | Admin: `notifications.manage` | Unsubscribe an address or a customer |
| DELETE | `/v1/admin/newsletter/subscribers/{id}` | Admin: `notifications.manage` | Delete an address for good |

<!-- docs:end -->

| Call | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/newsletter/settings` | | `{ settings: { enabled } }` |
| `PUT /v1/admin/newsletter/settings` | `{ enabled }` | `{ settings }`; `400 VALIDATION_FAILED` |
| `GET /v1/admin/newsletter/summary` | | `{ enabled, subscribers: { subscribed, unsubscribed }, customers, recipients, sources: { signed_in, guest, unknown } }`. `subscribers`: the addresses without an account; `customers`: the customers with the news on; `recipients`: how many an announcement by email reaches, `subscribers.subscribed + customers`; `sources`: the same recipients by subscription source |
| `GET /v1/admin/newsletter/subscribers` | `status?` (`subscribed`, `unsubscribed`), `subscriptionSource?` (`signed_in`, `guest`, `unknown`), `locale?` (`en`, `de`), `q?` (the beginning of the address, at least 2 characters), `limit`, `cursor`, `sort` (`subscribedAt`, `createdAt`, `email`, `status`) | `{ items, nextCursor }`, the latest yes first (`subscribedAt:desc`) unless sorted |
| `GET /v1/admin/newsletter/subscribers/count` | the same filters | `{ total }` |
| `GET /v1/admin/newsletter/subscribers/{id}` | | `{ subscriber }` |
| `POST /v1/admin/newsletter/subscribers/{id}/unsubscribe` | | `{ subscriber }`. For a customer the news of the account are switched off. Who is unsubscribed already stays as it is |
| `DELETE /v1/admin/newsletter/subscribers/{id}` | | `204`. The record is gone for good; an email that is queued for the address already still goes out. `409 NEWSLETTER_SUBSCRIBER_IS_CUSTOMER` for a customer |

**A subscriber, for the admin**

| Field | Content |
| --- | --- |
| `id` | Of the address record; for a customer, the id of the customer |
| `email`, `locale` | The address, and the language of the emails (for a customer, the one of the account) |
| `status` | `subscribed`, `unsubscribed` |
| `subscriptionSource` | `signed_in`, `guest`, `unknown` (section 1) |
| `customer` | `{ id, name }` when the entry is a customer account, for a link to the customer; `null` for an address without an account. `name` can be `null` |
| `source` | Where the yes was given: `footer`, `profile` |
| `subscribedAt` | The date of the yes in force, or of the last one |
| `consent` | `{ source, at, ip, userAgent }`; `ip` and `userAgent` are `null` where they were not kept |
| `unsubscribedAt` | `null` while subscribed |
| `unsubscribedBy` | `link`, `admin`, `profile`; `null` while subscribed, and for a customer who said no before 2026-12-20 |
| `unsubscribedByAdmin` | `{ id, name }` or `null` |
| `createdAt`, `updatedAt` | Of the record: for an address its first sign-up, for a customer the account |

**The list holds everybody who said yes:** the addresses without an account and the customers, in one order and with one cursor. The `id` of an entry works in every call of the list, whichever kind it is.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `NEWSLETTER_DISABLED` | 409 | The shop does not take sign-ups (`enabled: false`) |
| `NEWSLETTER_SUBSCRIBER_NOT_FOUND` | 404 | No subscriber with this id |
| `NEWSLETTER_SUBSCRIBER_IS_CUSTOMER` | 409 | "Delete" on an entry that is a customer account |
| `AUTH_TOKEN_INVALID` | 401 | `POST /v1/store/me/newsletter` without a session |
| `CUSTOMER_NOT_FOUND` | 404 | An unsubscribe link that is not genuine ("This link is not valid.") |
| `VALIDATION_FAILED` | 400 | No valid address, no `consent: true`, an unknown `locale` or `subscriptionSource`, an unknown field |
| `RATE_LIMITED` | 429 | More than 5 sign-ups per minute from one IP address |

## 4. Admin panel

A page "Newsletter" under Communication, next to the announcements, for `notifications.read`; the actions need `notifications.manage`.

- **Summary** from `GET /v1/admin/newsletter/summary`: "`recipients` people get your announcements: `subscribers.subscribed` newsletter subscribers and `customers` customers", and how many unsubscribed.
- **The switch** "Newsletter sign-up in the shop" from `GET` / `PUT …/settings`, with the note: "Off: the field disappears from the shop. Subscribers stay subscribed."
- **The list** from `GET …/subscribers`: address, language, status (a badge), date (`subscribedAt`), source ("Footer", "Profile"), and the column **"Subscription source"** with a tag from `subscriptionSource`: "Signed in", "Guest", "Unknown". Filters: status (all by default), subscription source ("All subscribers", "Signed-in subscribers", "Guest subscribers"; "Unknown" where the panel wants it), language, the search by the beginning of the address. The total from `…/count`.
- **A row** opens the details: the consent (date, IP address, browser; "Not recorded" for `null`), a link to the customer where `customer` is set, and when and how the address unsubscribed (`unsubscribedBy`: "by the link in an email", "in the profile", or "by `unsubscribedByAdmin.name`").
- **"Unsubscribe"** on a subscribed row (`POST …/{id}/unsubscribe`), after a question. **"Delete"** on a row without an account (`customer: null`; `DELETE …/{id}`), after a question that says it cannot be undone. A customer row has no "Delete".
- There is no "Add subscriber": only the person can give the yes.
- **The announcement form** needs no change: its preview counts these addresses in `recipients.email`. A line there can say that newsletter subscribers are included.
- The emails to an address are in the list of notifications (`to` is the address, `customer` is `null`).

## 5. Retail website

- Read `newsletter.enabled` from `GET /v1/store/settings`. While it is `false`, show nothing of this.
- **In the footer:** a field for the email address and a button "Subscribe", with the text of what is agreed to next to it (what is sent, that it can be stopped with the link in every email, and a link to the privacy page). Pressing the button is the yes: send `consent: true` only then.
- Send `locale`, the language of the page, so that the emails come in it.
- `200` with `alreadySubscribed: false`: "Thank you, you are subscribed." With `true`: "You are already subscribed." No email follows either.
- `400 VALIDATION_FAILED`: "Please enter a valid email address." `409 NEWSLETTER_DISABLED`: hide the field. `429`: "Please try again in a moment."
- The field is the same for a signed-in customer: with the address of the account it switches the news of the account on, and the switch in the profile shows it.
- **Signed in, and the address typed is the one of the account:** send `POST /v1/store/me/newsletter` with `{ consent: true }` through the client that renews the session, in place of the public call. Only then is the yes surely recorded as "Signed in": the access cookie lives 15 minutes, and the public call cannot tell a customer whose cookie ran out from a guest. Any other address, and a visitor who is not signed in, use the public call as before.
- **The page `/unsubscribe/<token>`** exists and needs no change: it passes the token through to `POST /v1/unsubscribe/{token}` and shows `email` from the answer. It should call the API only when the button is pressed: programs that check the links of an email open them.

## 6. Data and connections

- `newsletterSubscribers`: one record per address: `email`, `locale`, `status`, `consent`, `subscribedAt`, and how it was unsubscribed (`unsubscribedAt`, `unsubscribedBy`, `unsubscribedByAdmin`). Indexes in [database-indexes](../architecture/database-indexes.md).
- `customers.communication.marketingConsent`: the same proof for an account, with `source` (`footer`, `profile`) and `signedIn`; `marketingOptOutBy` and `marketingOptOutByAdmin` say how the news were switched off.
- The admin's list is one aggregation over `newsletterSubscribers` and `customers` (`newsletter-entries.ts`): each collection is filtered by its own indexes first, then both are put in one order. No new index and no migration.
- The module reads and writes customers through `CustomersService`. The announcements read their recipients here; the completed sign-up of an account and the closing of an account call it (`adopt`, `forgetAddress`).
- The unsubscribe route moved here from the customers module, unchanged for customers, because it now serves both kinds of link.
- Deploying: `npm run db:indexes` creates the indexes of the collection ([deployment](../architecture/deployment.md#5-commands-for-the-server)). Until it has run on the server, one address is kept to one record by the sign-up itself, except for two sign-ups of a new address at the very same moment.

## 7. Code map

<!-- docs:files src/modules/newsletter -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/newsletter/admin-newsletter.controller.ts` | Controller | The newsletter for the admin. |
| `src/modules/newsletter/newsletter-entries.ts` | Rules and helpers | The admin's list of who gets the news. |
| `src/modules/newsletter/newsletter-subscriber.schema.ts` | Schema | An email address that gets the news without an account. |
| `src/modules/newsletter/newsletter-token.spec.ts` | Unit tests | 5 tests |
| `src/modules/newsletter/newsletter-token.ts` | Rules and helpers | The unsubscribe link of an address without an account. |
| `src/modules/newsletter/newsletter.module.ts` | Module | The newsletter for visitors. |
| `src/modules/newsletter/newsletter.service.ts` | Service | The newsletter for visitors. |
| `src/modules/newsletter/store-newsletter.controller.ts` | Controller | The newsletter field in the footer of the shop. |
| `src/modules/newsletter/unsubscribe.controller.ts` | Controller | The link at the foot of marketing emails. |
| `src/modules/newsletter/dto/newsletter.dto.ts` | Requests | Request bodies and query parameters of the newsletter routes, with their validation. |

<!-- docs:end -->
