# Newsletter and marketing consent

The yes to news by email, wherever it is given: the field in the footer, the box when an account is made, the box at checkout and the switch in the account. **A yes counts at once** (the owner's decision of 2026-12-28): an address is subscribed from the moment the box is ticked or the footer form is sent, with nothing to click. An address that was signed up without a sign-in to its account gets one plain notice that says so and carries the link that ends it. Every yes leaves a proof record with its date and time, the words agreed to, the IP address and the browser, every marketing email carries a link that unsubscribes without a sign-in, and a no stops the news at once, also the ones that wait in the queue.

| | |
| --- | --- |
| **Status** | Implemented. On from the start (`enabled`); the admin can switch the sign-up off |
| **Since** | 2026-12-18 (footer sign-up); 2026-12-20 (subscription source, customers in the admin's list); 2026-12-26: the box at sign-up and at checkout, the consent records, queued news stopped by a no; **2026-12-28: no confirmation link any more (subscribed at once, with a notice), the owner's words beside the box (version 3), every yes in force allows a reminder of a cart**; 2027-01-02: version 4 of the words (deals, promotions and recipes) |
| **Code** | `src/modules/newsletter`, `src/modules/marketing-consent`; the sending in `src/modules/announcements/announcements.service.ts` and `src/modules/email-composer` |
| **Collections** | `newsletterSubscribers`, `marketingConsents`; the switch of an account is on `customers`; the emails are records of `notifications` |
| **Setting** | `newsletter` |
| **Permissions** | `notifications.read`, `notifications.manage` |
| **Admin panel** | The page is built; to follow: the consent records ([prompt](../integration/prompts/admin-panel-compliance-2026-12-26.md)) and the proof "Subscribed without a confirmation link" with the heading of the box ([prompt](../integration/prompts/admin-panel-changes-2026-12-28.md)) |
| **Retail website** | The footer field is built; to follow: the three boxes ([prompt](../integration/prompts/retail-website-compliance-2026-12-26.md)), and the changes of 2026-12-28: no "check your inbox" any more, the heading and the words of the box, the notice at account creation ([prompt](../integration/prompts/retail-website-changes-2026-12-28.md)) |
| **Tests** | `test/newsletter.e2e-spec.ts`, `test/marketing-consent.e2e-spec.ts`, `src/modules/newsletter/newsletter-token.spec.ts` |

What an announcement is and how an email is queued, sent and retried is in [notifications](notifications.md); the account is in [customer accounts](customer-accounts.md); the request "Notify me" keeps its confirmation by link and is in [stock alerts](stock-alerts.md).

## 1. The law behind it

Read on 2026-12-26 at gesetze-im-internet.de (UWG, BGB) and in the text of the General Data Protection Regulation, Regulation (EU) 2016/679, as the Publications Office of the European Union serves it. Not legal advice.

| Rule | What it says | Where the shop does it |
| --- | --- | --- |
| § 7 (2) Nr. 2 UWG | Advertising by email needs the **prior express consent** of the recipient | No marketing email without `marketingOptIn` of the account or a `subscribed` address |
| § 7 (3) UWG | The exception for own similar goods to existing customers, with a notice at collection and in every email | **Not used**: the shop sends marketing only with consent |
| § 7 (2) Nr. 3 c UWG | Every such message names an address where it can be stopped at no more than the basic cost | The unsubscribe link in the foot and the `List-Unsubscribe` header |
| Art. 4 Nr. 11, Art. 7 (2) GDPR, recital 32 | Consent is a clear affirmative act, separate from other matters; a pre-ticked box is none | A box of its own, never ticked for the customer, apart from the terms, the privacy notice and the cookies |
| Art. 7 (1), Art. 5 (2) GDPR | The controller must be able to **demonstrate** the consent | `marketingConsents`: who, when, where, which words, from which IP address and browser, and how the yes was given |
| Art. 7 (3) GDPR | Withdrawing must be as easy as giving, at any time | The link without a sign-in, the switch in the account |
| Art. 7 (4) GDPR | A contract must not depend on a consent that is not needed for it | An account and an order are possible with the box empty |
| Art. 17 (3) e, Art. 5 (1) e GDPR; §§ 195, 199 BGB | The proof may be kept while claims can be made: three years from the end of the year (the regular limitation period) | A withdrawn record deletes itself three years after the end of the year of the withdrawal (the owner's rule of 2026-12-26) |

**The confirmation by link (double opt-in) is not used for the newsletter since 2026-12-28**, by the owner's decision. No statute asks for it by that name; it is the usual way to show that a yes came from the holder of the address, which is what Art. 7 (1) GDPR and the case law on § 7 UWG ask for. What the shop holds instead for a yes given without a sign-in: the date and time, the words, the IP address and the browser of the request, and the notice sent to the address at once. That shows that somebody ticked the box for the address, not that it was the holder of the address: a weaker proof than a used link. Whether it is enough is the owner's judgement, to be confirmed by their legal adviser.

**What is recorded of the device:** the IP address and the `User-Agent` header of the request, both sent by every browser with every request. No cookie is set for it, nothing is read from the device, and nothing is combined into a fingerprint.

## 2. Rules

**The box and its words**

- The words beside the box are the same in every place and come from the API: `GET /v1/store/settings` → `marketingConsent { version, label { en, de }, text { en, de } }`; the website shows the ones of the page's language.
- **Version 4, since 2027-01-02, the owner's words, word for word:** "I agree to receive exclusive deals, special promotions and delicious recipes. I can unsubscribe at any time." / „Ich stimme zu, exklusive Angebote, Sonderaktionen und leckere Rezepte per E-Mail zu erhalten. Ich kann mich jederzeit abmelden.“ Nothing is added to them and nothing is left out.
- **`label` is the heading above the box**, not part of the words: "Marketing emails" / „Marketing-E-Mails“. It says what the box is about, since the English words do not name emails (the German ones say „per E-Mail“ since version 4).
- Version 3, 2026-12-28 to 2027-01-02, the owner's words too: "I agree to receive exclusive deals and special promotions. I can unsubscribe at any time." / „Ich stimme zu, exklusive Angebote und Sonderaktionen zu erhalten. Ich kann mich jederzeit abmelden.“ Version 2, 2026-12-27 to 2026-12-28: "Send me news, offers and reminders of products left in my cart from Radhe Foods by email. I can unsubscribe at any time." / „Ich möchte Neuigkeiten, Angebote und Erinnerungen an Produkte in meinem Warenkorb von Radhe Foods per E-Mail erhalten. Die Abmeldung ist jederzeit möglich.“ Version 1, until then: "Send me news and offers from Radhe Foods by email. I can unsubscribe at any time." / „Ich möchte Neuigkeiten und Angebote von Radhe Foods per E-Mail erhalten. Die Abmeldung ist jederzeit möglich.“
- **Every yes in force allows every marketing email of the shop, the reminder of a cart included** (the owner's decision of 2026-12-28), whichever version it was given to. Until then a yes to version 1 allowed no reminder. A record keeps the words its person saw; it takes the words of today only when the person agrees again in the account (`marketingWordingVersion` of `PATCH /v1/store/me/communication`), and then keeps what it said before under `earlier` ([shopping carts](shopping-carts.md#81-who-may-be-reminded)).
- The box is **never ticked for the customer** and is **never required**. The API has no way to require it.
- It is separate from the acceptance of the terms, from the privacy notice and from the cookie consent: its own field in every request (`marketingOptIn`, or `consent` of the newsletter calls).
- A changed text gets a new `version` in `src/modules/marketing-consent/marketing-consent.ts`. Each proof record keeps the version and the words the person saw.

**Where a yes can be given, and when it counts**

| Place | Call | Counts |
| --- | --- | --- |
| Footer (and any other form of a visitor) | `POST /v1/store/newsletter` `{ email, consent: true }` | At once. Without the session of the account of the address, the address gets the notice |
| Signed in, own address | `POST /v1/store/me/newsletter` `{ consent: true }` | At once |
| Creating an account | `marketingOptIn: true` in `POST /v1/store/auth/signup` | When the account is created, which needs the code sent to the address: the address is proven by then |
| Checkout, signed in | `marketingOptIn: true` in `POST /v1/store/checkout` | At once, for the account |
| Checkout, guest | `marketingOptIn: true` in `POST /v1/store/guest/checkout`, or in the start of the [checkout on Stripe's page](stripe-checkout.md) | At once, when the order is made, for the address of the order; the address gets the notice |
| [Checkout on Stripe's page](stripe-checkout.md#3-what-stripes-page-asks-for) (since 2026-12-29) | The first entry of the optional list "Marketing emails" on Stripe's page: the consent sentence itself | At once, when the order is paid: for the account of a signed-in customer, else for the address of the order, which gets the notice. No answer and "No, thank you" change nothing |
| My Account | `PATCH /v1/store/me/communication` `{ marketingOptIn }` | At once; `false` is the no. With `marketingWordingVersion` (since 2026-12-27) a yes that is on already is renewed with the words of today |

- **Signed in to the account of the address** is the one case without an email: the address was confirmed by a code when the account was made, and the session shows who asks.
- **Everybody else is subscribed at once and told so**, whoever the address belongs to. The address of an account that is typed in without its session has the news of that account switched on, and gets the notice. A blocked account gets nothing, and the answer is the same.
- The box at checkout is read **only when the order was created by this call**. A repeated checkout call (the same idempotency key) records nothing twice. A yes at checkout never fails the order: if recording it fails, the order stands and `newsletter` in the answer is `null`.
- A sign-up with `marketingOptIn` never fails because of it either.

**The notice of a subscription**

- Type `newsletter_subscribed`, subject "Your subscription to emails from Radhe" / „Ihre Anmeldung für E-Mails von Radhe“. It says that the address was subscribed, on which date and at which time, quotes the words that were agreed to, and has one button, "Unsubscribe" / „Abmelden“, to `<SHOP_URL>/unsubscribe/<token>`; the same link is its `List-Unsubscribe` header.
- **It advertises nothing** and asks for nothing: there is no link to confirm. It is what tells a person whose address somebody else typed, and gets them out with one click.
- It goes **only when the sign-up switched the news on**: an address that gets the news already receives nothing, however often it is typed.
- It goes to an address that was signed up **without a sign-in to its account**. A signed-in customer gets none: they see the result on the page and in My Account.
- It is not a marketing email: it is sent whatever the address said before, and a later no does not cancel it.
- The sign-up counts even when the notice cannot be queued or delivered.
- **The answer to a visitor is always the same**: `{ subscribed: true, alreadySubscribed: false, confirmationRequired: false }`, whether the address is new, is subscribed already or belongs to an account. Nobody finds out by typing an address whether it gets the news.

**Confirmation links of 2026-12-26 to 2026-12-28**

- For those three days a visitor's sign-up waited for a link (`newsletter_confirm`, `<SHOP_URL>/newsletter/confirm?token=…`). No such email is sent any more.
- `POST /v1/store/newsletter/confirm` still serves the links of those emails: a request that waits is subscribed by it (proof `double_opt_in`), a link that was used answers as it did, and one whose request is gone answers `404 NEWSLETTER_TOKEN_INVALID`. A waiting request deletes itself 7 days after it was made; one whose address signs up again is subscribed at once.
- The token is the request and its address, encrypted with a key derived from `LINK_HMAC_SECRET` (AES-256-GCM). Only the API can make one.

**One address, one place**

- **An address without an account** has a record in `newsletterSubscribers` (`subscribed` or `unsubscribed`; `pending` only for a request of 2026-12-26 to 2026-12-28 that still waits). A guest who only ordered counts as a visitor.
- **The address of an account** is kept on the account (`communication.marketingOptIn`), exactly as the switch in the profile sets it. A sign-up for it without its session switches the account on.
- **The admin's list shows both**, each read from where it is kept.
- **A visitor who creates an account later** keeps a `subscribed` subscription: the account starts with the news on and the record of the address is deleted. A `pending` request of before is deleted: the account has its own box.
- **Closing an account** deletes whatever is recorded here for its address, withdraws its consent record (`account_closed`) and stops queued news.

**The proof of a yes** (`marketingConsents`)

One record per yes, written when the yes starts to count, never changed afterwards except to record its end.

| Field | Content |
| --- | --- |
| `email`, `customerId` | The address, and the account when it has one |
| `status` | `active`: in force. `withdrawn`: taken back |
| `place` | Where the box was ticked: `footer`, `checkout`, `registration`, `profile` |
| `proof` | How the yes was given: `account` (signed in to the account of the address), `single_opt_in` (since 2026-12-28: the box or the footer form without a sign-in, no confirmation link; the address got the notice), `double_opt_in` (the link of a confirmation email, 2026-12-26 to 2026-12-28), `recorded_earlier` (a yes of before 2026-12-26, taken over as it was) |
| `signedIn` | Whether the person was signed in to the account of the address |
| `wording { version, label, text }` | The words beside the box and, from version 3, the heading above it, in the language shown. Absent on a yes of before 2026-12-26 |
| `givenAt`, `ip`, `userAgent`, `locale` | The date and time the box was ticked, the IP address and the browser (`User-Agent`) of that request, and the language of the page |
| `confirmedAt`, `confirmedIp`, `confirmedUserAgent` | When and from where the link was used (`double_opt_in`) |
| `withdrawnAt`, `withdrawnBy`, `withdrawnByAdmin` | The end: `link` (the unsubscribe link), `profile` (the switch), `admin`, `account_closed` |
| `purgeAt` (`deleteAfter` in the API) | Set with the withdrawal: when the record deletes itself |

- **Kept as long as the consent is in force, and three years after it ended, counted from the end of that calendar year**: a yes withdrawn on 10 May 2026 is kept until the end of 2029 and deleted on 1 January 2030 (a TTL index).
- At most one `active` record per address. A new yes after a no is a new record; the withdrawn one stays until its day.
- The record of a closed account keeps the address for those three years: it is the proof that news were sent with consent.
- An `unsubscribed` address record in `newsletterSubscribers` deletes itself on the same day as its proof.
- **Yeses of before 2026-12-26** are taken over by `npm run db:indexes` (`recordEarlierConsents`): one record per customer with the news on and per subscribed address, `proof: "recorded_earlier"`, with the date, IP address and browser that were recorded then. They stay subscribed. An address that subscribed in the footer under the old rule was never confirmed, and the record says so.

**The subscription source**

Every entry of the admin's list says how its yes was given (`subscriptionSource`). It is recorded with the yes, never worked out later from who the customer is today.

| Value | The panel shows | When |
| --- | --- | --- |
| `signed_in` | Signed in | The customer was signed in to the account of the address: `POST /v1/store/me/newsletter`, the switch of the profile, or the footer call carrying the session of that account |
| `guest` | Guest | Without a sign-in: an address without an account, or the address of an account typed into the footer with no session of that account. A signed-in customer who types **another** address is a guest for that address: nothing shows that it is theirs |
| `unknown` | Unknown | A yes from before 2026-12-20 where it cannot be told any more: the address of an account typed into the footer, when the session was not looked at |

A yes from before 2026-12-20 is told where the facts allow it: a customer whose yes left no record gave it in the profile, which needs a sign-in (`signed_in`); an address without an account had no account to sign in to (`guest`). Nothing was written to old records for this.

A `guest` yes counts at once since 2026-12-28. From 2026-12-26 until then it counted after its confirmation; `consent.confirmedAt` of such an entry says when.

**Announcements and other marketing emails**

- An announcement goes to the active customers with `marketingOptIn` **and** to every `subscribed` address, each once ([notifications](notifications.md#4-announcements)). The [email composer](email-composer.md) follows the same rule for an email marked as marketing.
- An address without an account gets it **by email only**, in the language of its sign-up, greeted without a name.
- **Checked again at the moment of sending**: a marketing message to an account whose news were switched off meanwhile is skipped, not sent.
- **A no stops what is queued**: unsubscribing by link, the switch, the admin and closing the account cancel the marketing messages that wait in the queue for the address.
- Transactional emails (order, payment, delivery, return, withdrawal, account, the back-in-stock email a customer asked for) need no marketing consent and are not touched by a no.

**Unsubscribing**

- Every marketing email carries the link `<SHOP_URL>/unsubscribe/<token>` at its foot and as the `List-Unsubscribe` header.
- `POST /v1/unsubscribe/{token}` needs **no sign-in**, serves the links of customers and of addresses and answers both the same: `200 { email, marketingOptIn: false }`.
- It takes effect at once: the account's switch goes off (and My Account shows it), or the address becomes `unsubscribed`; a request of before 2026-12-28 that still waits is deleted; the consent record is withdrawn (`link`); queued news are cancelled.
- The token of an address begins with `n.` and is the address itself, encrypted. Because it carries the address and not the id of a record, **a link in an old email keeps working** after the address got an account.
- Using a link twice changes nothing.
- The admin can unsubscribe an address or a customer for a person who asks another way (`admin`), and delete an address record for good for a person who asks for erasure. A customer entry is not deleted there (`409 NEWSLETTER_SUBSCRIBER_IS_CUSTOMER`): it is the account.

**The setting** (`newsletter`, replaced as a whole)

| Field | Default | Means |
| --- | --- | --- |
| `enabled` | `true` | Whether the shop takes sign-ups. Off: `GET /v1/store/settings` says so, the shop hides the field, and the newsletter calls answer `409 NEWSLETTER_DISABLED`. Who is subscribed stays subscribed; the unsubscribe links keep working. The box at checkout then records nothing (`newsletter: null`), so the website hides it; the box at sign-up and the switch of the account are not affected |

## 3. Statuses

| Status | Means | Next |
| --- | --- | --- |
| `pending` | Only a request of 2026-12-26 to 2026-12-28 that still waits for its confirmation link. Gets nothing. No sign-up makes one any more | `subscribed` (the link, or a new sign-up); deleted after 7 days, by an unsubscribe, or when the address gets an account |
| `subscribed` | Gets the announcements | `unsubscribed` (the link, or the admin); deleted when the address gets an account |
| `unsubscribed` | Gets nothing. Kept until its proof is deleted | `subscribed` when the address signs up again |

A customer in the list is `subscribed` while `communication.marketingOptIn` is on, and `unsubscribed` when it was on once and is off. A customer who never said yes is no entry.

## 4. API

**Retail website**

<!-- docs:routes /v1/store/newsletter -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| POST | `/v1/store/newsletter` | Public | Sign up for the newsletter with an email address |
| POST | `/v1/store/newsletter/confirm` | Public | The link of a confirmation email of before 2026-12-28 |

<!-- docs:end -->

| Call | Body | Answer |
| --- | --- | --- |
| `POST /v1/store/newsletter` | `{ email, consent: true, locale? }` | `200 { subscribed, alreadySubscribed, confirmationRequired }`. A visitor: `true, false, false`, always. With the session of the account of the address: `true, <was on before>, false`. `confirmationRequired` is always `false` since 2026-12-28; the field stays for websites that read it. 5 calls per minute per IP |
| `POST /v1/store/newsletter/confirm` | `{ token }` (from the link `/newsletter/confirm?token=…` of an email of 2026-12-26 to 2026-12-28) | `200 { subscribed: true, email }`, `email` masked (`gi***@example.com`). `404 NEWSLETTER_TOKEN_INVALID` for a link that is not genuine or whose request is gone |
| `POST /v1/store/me/newsletter` | `{ consent: true }` | `200 { subscribed: true, alreadySubscribed, confirmationRequired: false }`, for the address of the signed-in customer. Listed with [customer accounts](customer-accounts.md#9-api) |
| `POST /v1/store/auth/signup` | `…, marketingOptIn?: boolean` | Unchanged. The yes is applied when the account is created |
| `POST /v1/store/checkout`, `POST /v1/store/guest/checkout` | `…, marketingOptIn?: boolean` | The answer gains `newsletter`: the three fields above, or `null` when the box was empty, the order existed already, or nothing could be recorded |
| `GET /v1/store/settings` | | `marketingConsent { version, label { en, de }, text { en, de } }` and `newsletter { enabled }` |
| `GET /v1/store/me`, `PATCH /v1/store/me/communication` | `communication.marketingOptIn`; `{ marketingOptIn }` | The switch of the account: what is true now, whichever place set it |
| `POST /v1/unsubscribe/{token}` | | `200 { email, marketingOptIn: false }`. 10 per minute. Listed with [customer accounts](customer-accounts.md#9-api) |

`locale` (`en`, `de`) is the language of the emails; without it the `Accept-Language` header.

**Admin panel**

<!-- docs:routes /v1/admin/newsletter -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/newsletter/consents` | Admin: `notifications.read` | The proof of every yes to news, newest first |
| GET | `/v1/admin/newsletter/consents/{id}` | Admin: `notifications.read` | One consent record |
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
| `GET /v1/admin/newsletter/summary` | | `{ enabled, subscribers: { pending, subscribed, unsubscribed }, customers, recipients, sources: { signed_in, guest, unknown }, consents: { active, withdrawn } }`. `recipients`: how many an announcement by email reaches, `subscribers.subscribed + customers`; `pending` counts the requests of before 2026-12-28 that still wait, and they are not in it |
| `GET /v1/admin/newsletter/subscribers` | `status?` (`pending`, `subscribed`, `unsubscribed`), `subscriptionSource?`, `locale?`, `q?`, `limit`, `cursor`, `sort` | `{ items, nextCursor }`. `status=pending` lists addresses only: a customer is never pending |
| `GET /v1/admin/newsletter/subscribers/count` | the same filters | `{ total }` |
| `GET /v1/admin/newsletter/subscribers/{id}` | | `{ subscriber }` |
| `POST /v1/admin/newsletter/subscribers/{id}/unsubscribe` | | `{ subscriber }`. For a customer the news of the account are switched off. A pending request is deleted. Queued news are cancelled |
| `DELETE /v1/admin/newsletter/subscribers/{id}` | | `204`. The address record is gone; its consent record is withdrawn (`admin`) and kept for its three years. `409 NEWSLETTER_SUBSCRIBER_IS_CUSTOMER` for a customer |
| `GET /v1/admin/newsletter/consents` | `status?` (`active`, `withdrawn`), `q?` (the beginning of the address), `customerId?`, `page`, `limit` | `{ items, page, limit, total, totalPages }`, newest first. Read only |
| `GET /v1/admin/newsletter/consents/{id}` | | `{ consent }`; `404 NEWSLETTER_SUBSCRIBER_NOT_FOUND` |

**A subscriber, for the admin**

| Field | Content |
| --- | --- |
| `id` | Of the address record; for a customer, the id of the customer |
| `email`, `locale` | The address, and the language of the emails |
| `status` | `pending`, `subscribed`, `unsubscribed` |
| `subscriptionSource` | `signed_in`, `guest`, `unknown` |
| `customer` | `{ id, name }` when the entry is a customer account; `null` for an address without an account |
| `source` | Where the yes was given: `footer`, `checkout`, `registration`, `profile` |
| `subscribedAt` | The date of the yes in force, or of the last one |
| `consent` | `{ source, at, ip, userAgent, confirmedAt }`; `confirmedAt` is when a confirmation link was used (2026-12-26 to 2026-12-28), `null` for every other yes |
| `unsubscribedAt`, `unsubscribedBy`, `unsubscribedByAdmin` | `null` while subscribed. `unsubscribedBy`: `link`, `admin`, `profile` |
| `createdAt`, `updatedAt` | Of the record |

**A consent record, for the admin:** `id`, `email`, `customerId`, `status`, `place`, `proof` (`account`, `single_opt_in`, `double_opt_in`, `recorded_earlier`), `signedIn`, `locale`, `wording { version, label, text } | null` (`label` is `null` before version 3), `coversCartReminders` (true while the record is in force), `earlier[]`, `givenAt`, `ip`, `userAgent`, `confirmedAt`, `confirmedIp`, `confirmedUserAgent`, `withdrawnAt`, `withdrawnBy`, `withdrawnByAdmin { id, name } | null`, `deleteAfter`, `createdAt`.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `NEWSLETTER_DISABLED` | 409 | The shop does not take sign-ups (`enabled: false`) |
| `NEWSLETTER_TOKEN_INVALID` | 404 | A confirmation link of 2026-12-26 to 2026-12-28 that is not genuine, or whose request is gone (7 days, or unsubscribed meanwhile) |
| `NEWSLETTER_SUBSCRIBER_NOT_FOUND` | 404 | No subscriber, or no consent record, with this id |
| `NEWSLETTER_SUBSCRIBER_IS_CUSTOMER` | 409 | "Delete" on an entry that is a customer account |
| `AUTH_TOKEN_INVALID` | 401 | `POST /v1/store/me/newsletter` without a session |
| `CUSTOMER_NOT_FOUND` | 404 | An unsubscribe link that is not genuine ("This link is not valid.") |
| `VALIDATION_FAILED` | 400 | No valid address, no `consent: true`, an unknown `locale`, an unknown field |
| `RATE_LIMITED` | 429 | More than 5 sign-ups per minute from one IP address |

## 5. Admin panel

A page "Newsletter" under Communication, for `notifications.read`; the actions need `notifications.manage`.

- **Summary** from `GET …/summary`: "`recipients` people get your announcements", how many unsubscribed. `subscribers.pending` is zero unless a request of before 2026-12-28 still waits.
- **The list** from `GET …/subscribers`: address, language, status (a badge; `pending` reads "Waiting for confirmation" and can only be a request of before 2026-12-28), date, where the yes was given ("Footer", "Checkout", "Sign-up", "Profile"), the subscription source. Filters: status, subscription source, language, the search.
- **A row** opens the details: the consent (date, IP address, browser, "Confirmed on …" from `consent.confirmedAt`), a link to the customer, and when and how the address unsubscribed.
- **"Unsubscribe"** on a subscribed or pending row; **"Delete"** on a row without an account. There is no "Add subscriber": only the person can give the yes.
- **A second tab "Consent records"** from `GET …/consents`: address, status (In force / Withdrawn), where, proof ("Signed in", "Subscribed without a confirmation link" for `single_opt_in`, "Confirmed by email link", "Recorded before 26 Dec 2026"), given on, withdrawn on and how, "Deleted after" (`deleteAfter`). Filter by status, search by address. A row opens everything of the record, with the words of the box. Read only: no button changes a record. On the page of a customer, the same list with `customerId`.
- The announcement form needs no change.
- **Since 2026-12-27:** a consent record answers `coversCartReminders` and `earlier`. Show the earlier words of a renewed yes in its details. **Since 2026-12-28** `coversCartReminders` is true for every record in force, so a column for it says nothing new; the details show the heading (`wording.label`) above the words.

## 6. Retail website

- **The words of the box** come from `GET /v1/store/settings` → `marketingConsent.text.en` / `.de`, and the heading above the box from `marketingConsent.label.en` / `.de`. Do not write them into the website, and show the words exactly as they come.
- **Footer**: field, button, the heading and the words beside it. On `200`: "You are subscribed" / "You are already subscribed" (`alreadySubscribed`). There is no "check your inbox" any more: `confirmationRequired` is always `false`. `409 NEWSLETTER_DISABLED`: hide the field.
- **Signed in, and the address typed is the one of the account:** `POST /v1/store/me/newsletter` through the client that renews the session.
- **The page `/newsletter/confirm?token=…`** (and its German path) stays for the links of emails sent from 2026-12-26 to 2026-12-28: a button "Confirm subscription" that calls `POST /v1/store/newsletter/confirm` (not on page load: programs that check the links of an email open them), then "Thank you, `email` is subscribed." `404 NEWSLETTER_TOKEN_INVALID`: "This link is not valid any more. Please sign up again." Not indexed, `referrer: no-referrer`.
- **Create your account**: the heading, the box with the words, unticked, optional; send `marketingOptIn: true` with the sign-up call when ticked. Above the button, the notice of the owner (2026-12-28), with links to the two legal pages: "By creating an account, you agree to our Terms of Service and acknowledge our Privacy Policy." / „Mit der Erstellung eines Kontos stimmen Sie unseren Allgemeinen Geschäftsbedingungen zu und nehmen unsere Datenschutzerklärung zur Kenntnis.“ The notice is text of the website: the sign-up call takes no acceptance for it.
- **Checkout**: the box below the acknowledgement of the terms and above the button that buys; unticked, optional; send `marketingOptIn: true` with the checkout call when ticked. Hide the box for a signed-in customer whose news are on already, and while `newsletter.enabled` is `false`. A guest who ticked it is subscribed with the order and gets the notice; the website shows nothing more for it.
- **My Account**: the switch shows `communication.marketingOptIn` of `GET /v1/store/me` and writes it with `PATCH /v1/store/me/communication`. It is the truth for every place: a yes in the footer, at checkout or by a link, and a no by an unsubscribe link, show here.
- **The page `/unsubscribe/<token>`** exists and needs no change.
- **Since 2026-12-28:** the words are the owner's (version 3; version 4 since 2027-01-02). `communication.marketingCoversCartReminders` equals `communication.marketingOptIn`, so the box "agree to the words of today" of 2026-12-27 has nothing to ask for and is not shown ([shopping carts](shopping-carts.md#811-retail-website)).

## 7. Data and connections

- `newsletterSubscribers`: one record per address without an account: `email`, `locale`, `status`, `consent` (`source`, `at`, `ip`, `userAgent`, `signedIn`, `confirmedAt`, `confirmedIp`, `confirmedUserAgent`), `subscribedAt`, how it was unsubscribed, and `purgeAt`: the day of its proof for an unsubscribed one, 7 days for a request of before 2026-12-28 that still waits (a TTL index). Such a waiting request also holds `confirmationsSent` and `confirmationSentAt`.
- `marketingConsents`: the proof records of section 2. Indexes in [database-indexes](../architecture/database-indexes.md): one active record per address, the list by status, the TTL on `purgeAt`.
- `customers.communication`: `marketingOptIn`, `marketingOptInAt`, `marketingConsent` (`source`: `footer`, `profile`, `checkout`, `registration`), `marketingOptOutAt`, `marketingOptOutBy`, `marketingOptOutByAdmin`.
- **One way in for an account**: `CustomersService.setCommunication` switches the news and writes or withdraws the consent record. Every place calls it.
- The announcements and the email composer read their recipients here; the completed sign-up and the closing of an account call it (`adopt`, `forgetAddress`); the checkout calls `subscribeAtCheckout`.
- Deploying: `npm run db:indexes` creates the indexes of both collections, takes the earlier yeses over as consent records and gives unsubscribed address records their deletion day ([deployment](../architecture/deployment.md#5-commands-for-the-server)). It can be run again: it adds only what is missing.

## 8. Code map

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

<!-- docs:files src/modules/marketing-consent -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/marketing-consent/marketing-consent.module.ts` | Module | The proof of every yes to news by email and of the no that ended it. |
| `src/modules/marketing-consent/marketing-consent.schema.ts` | Schema | The proof of every yes to news by email, and of the no that ended it. |
| `src/modules/marketing-consent/marketing-consent.service.ts` | Service | The proof of every yes to news by email. |
| `src/modules/marketing-consent/marketing-consent.ts` | Rules and helpers | The rules of the yes to news by email that need no database. |

<!-- docs:end -->
