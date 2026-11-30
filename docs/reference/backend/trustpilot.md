# Trustpilot

Radhe Foods asks every customer for a review on Trustpilot a few days after the delivery, and shows what Trustpilot says about the shop: the TrustScore, the number of reviews and the newest ones. Trustpilot sends the invitation and holds the reviews; the API decides who is invited and when, and keeps a copy of the figures so that the shop never waits for Trustpilot.

Trustpilot reviews are about the company and live on Trustpilot. They are separate from the [order reviews](order-reviews.md) of the shop, which the admin moderates, and from the [coins](rewards.md): nothing is ever given for a review on Trustpilot, and no invitation depends on what a customer thinks of an order.

| | |
| --- | --- |
| **Status** | Partially implemented: built and tested against a stand-in; needs the Trustpilot account in the environment, a test of the connection, and the frontends. Off until then |
| **Since** | 2026-11-25 |
| **Code** | `src/modules/trustpilot` |
| **Collections** | `trustpilotInvitations`, `trustpilotSnapshots` |
| **Setting** | `trustpilot` |
| **Permissions** | `reviews.read`, `reviews.manage` |
| **Admin panel** | Not started ([prompt](../integration/prompts/admin-panel-stock-alerts-and-trustpilot.md)) |
| **Retail website** | Not started ([prompt](../integration/prompts/retail-website-stock-alerts-and-trustpilot.md)) |
| **Tests** | `test/trustpilot.e2e-spec.ts`, `src/modules/trustpilot/trustpilot-rules.spec.ts`, `src/modules/trustpilot/trustpilot-live.gateway.spec.ts`; Trustpilot is replaced by `test/fake-trustpilot.ts` |

Getting the account, the four variables and the first test: [setup/trustpilot.md](../setup/trustpilot.md).

## 1. Rules

### Switching it on

Three things must hold before a customer is invited, in this order:

1. **The account is in the environment** (`TRUSTPILOT_API_KEY`, `TRUSTPILOT_API_SECRET`, `TRUSTPILOT_BUSINESS_UNIT_ID`, `TRUSTPILOT_BUSINESS_USER_ID`; [configuration](../architecture/configuration.md#trustpilot)). The figures need the key and the business unit; invitations need all four. Saving `enabled: true` without them answers `503 TRUSTPILOT_NOT_CONFIGURED` with the missing names.
2. **The connection was tested** (`POST /v1/admin/trustpilot/check`) and the test found the Invitation API working. Saving `invitations.enabled: true` before that answers `409 TRUSTPILOT_SETTINGS_INVALID`: the first invitation to a customer is never the first call ever made.
3. **The admin switches on** `enabled`, and `invitations.enabled` for the invitations.

The test makes three calls and says for each whether this account may use it, with what Trustpilot answered when not. That is how the API finds out what the plan of the account allows:

| Part of `check` | Call | Needed for |
| --- | --- | --- |
| `publicData` | The business unit, with the API key | The figures and reviews in the shop |
| `authentication` | An access token, with the key and the secret | Invitations |
| `invitations` | The invitation templates, with the token; also fails without `TRUSTPILOT_BUSINESS_USER_ID` or without a template for service reviews | Invitations |

### Who is invited

The rules look at the order alone and are the same for every customer. Nothing in them knows whether the customer was pleased, complained, returned goods or reviewed the order in the shop: Trustpilot asks a business to invite everybody alike.

- **One invitation per order**, for guests and customers with an account alike (`orderId` is unique). It is created when the order becomes `delivered`, and is due `delayDays` after the delivery (default 3; 0 to 90).
- Not invited, and recorded as `skipped` with the reason:

| Reason | When |
| --- | --- |
| `no_address` | The order has no email address an invitation could go to (a closed account) |
| `not_paid` | Nothing was paid for the order |
| `recently_invited` | The same address has an invitation that waits or was sent, due within `repeatAfterDays` before this one would be (default 30; 0: after every order) |

- When the invitation is due, the order is looked at again. It is withdrawn (`cancelled`) with the reason `order_cancelled` (the order was cancelled meanwhile), `order_not_delivered` (the delivery was taken back; when the order is delivered again, the same invitation waits again from that delivery), `order_gone`, or `too_late` (due for more than 30 days, `TOO_LATE_MS`, because invitations were switched off or the account did not work).
- **An order that was delivered and then returned in full is invited** like every other: the customer had the service.
- Orders delivered while invitations are switched off get no invitation later. Invitations that are scheduled wait while they are switched off.
- The admin can withdraw an invitation that waits (a test order, a mistake). It is recorded with the admin (`by_admin`).
- Closing an account withdraws what waits (`account_closed`) and removes the address and the name from every invitation of the account.

### Sending

```
order delivered ──► scheduled, due at deliveredAt + delayDays        (or skipped)
                        │  the run: every five minutes, and with POST /v1/jobs/run
                        ▼
                    sending ──► Trustpilot is asked to email the invitation ──► sent
                        │
                        ├─ no answer, 429 or 5xx ──► scheduled again: 5 min, 30 min, 2 h, 12 h, 24 h later; failed after the sixth attempt
                        └─ refused (4xx) ──► failed at once: asking again cannot help
```

- **Trustpilot sends the email**, with its own template; this API sends none. Per invitation it hands over the customer's name and address, the order number as the reference Trustpilot shows with the review, the language (`en-GB` or `de-DE`, the language of the order), the template, the sender name and the reply address.
- **The template** is the one the admin chose for the language (`invitations.templates.en`, `.de`); without a choice the default template of the account for service reviews in that language, else its default in any language (`templateFor` in `src/modules/trustpilot/trustpilot-rules.ts`).
- **Sender and reply address:** `invitations.senderName`, else the name of the company; `invitations.replyTo`, else the email address of the company, else `MAIL_REPLY_TO`.
- **No invitation twice:** an invitation is claimed with one atomic update before Trustpilot is asked, so two runs never send the same one. One that stays `sending` for more than 10 minutes was lost with its process and is scheduled again.
- **Rate limits:** one run hands over at most 100 invitations (`MAX_INVITATIONS_PER_RUN`). When Trustpilot answers 429 the run stops and the wait Trustpilot asked for is kept.
- **Access tokens** are asked for with the key and the secret, kept in memory until shortly before they expire, and asked for once more when Trustpilot answers 401. Every call has a timeout of 15 seconds.
- A `failed` invitation can be sent again by the admin, with a full round of attempts.

### The figures

- The profile is read from Trustpilot **by the run, never by a visitor**: the business unit (score, stars, number of reviews with their distribution), the addresses of the profile in English and German, and the newest reviews. It is kept in `trustpilotSnapshots` and read again when it is older than `display.cacheMinutes` (default 360; 15 to 1440). The shop is always answered from the copy, with `Cache-Control: public, max-age=300`.
- When a reading fails, what was read before stays, the reason is kept (`error`, `errorAt`), and the next try waits as long as after a good reading.
- **Reviews are shown as Trustpilot shows them:** the newest ones whatever their stars, with the reply of the company. None is left out, reordered or shortened. `display.reviews: false` gives the shop the figures without reviews; `display.reviewCount` says how many (default 6; 1 to 20).
- While the integration is off, or was never read, the shop is answered `available: false` with empty figures and shows nothing.

### The settings (`trustpilot`, replaced as a whole)

| Field | Default | Means |
| --- | --- | --- |
| `enabled` | `false` | The integration as a whole |
| `invitations.enabled` | `false` | Whether a delivered order gets an invitation |
| `invitations.delayDays` | `3` | Days after the delivery (0 to 90) |
| `invitations.repeatAfterDays` | `30` | Days in which the same address is not invited again; 0: after every order (0 to 365) |
| `invitations.templates { en, de }` | `null`, `null` | The id of the Trustpilot template per language; `null`: the default of the account |
| `invitations.senderName` | `null` | Who the invitation comes from; `null`: the name of the company |
| `invitations.replyTo` | `null` | Where a reply goes; `null`: the email address of the company |
| `display.reviews` | `true` | Whether the shop is given the newest reviews, besides the figures |
| `display.reviewCount` | `6` | How many reviews (1 to 20) |
| `display.cacheMinutes` | `360` | Minutes the figures are kept before Trustpilot is asked again (15 to 1440) |

## 2. Statuses of an invitation

| Status | Means | Next |
| --- | --- | --- |
| `scheduled` | Waits until it is due (`nextAttemptAt`) | `sending`; `cancelled` |
| `sending` | Claimed by a run; Trustpilot is being asked | `sent`, `scheduled` (another attempt), `failed`, `cancelled` |
| `sent` | Trustpilot accepted it and emails the customer | – |
| `failed` | Refused, or six attempts did not get through (`lastError`, `history[]`) | `scheduled`, by the admin's retry |
| `skipped` | Not due at all, by the rules of section 1 (`reason`) | – |
| `cancelled` | Withdrawn before it went out (`reason`) | `scheduled`, only for `order_not_delivered` when the order is delivered again |

## 3. API

**Admin panel**

<!-- docs:routes /v1/admin/trustpilot -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/trustpilot/settings` | Admin: `reviews.read` | The Trustpilot settings |
| PUT | `/v1/admin/trustpilot/settings` | Admin: `reviews.manage` | Set the Trustpilot settings |
| GET | `/v1/admin/trustpilot/status` | Admin: `reviews.read` | How the integration stands |
| POST | `/v1/admin/trustpilot/check` | Admin: `reviews.manage` | Test the connection to Trustpilot |
| POST | `/v1/admin/trustpilot/lookup` | Admin: `reviews.manage` | Find the business unit of a domain |
| GET | `/v1/admin/trustpilot/templates` | Admin: `reviews.read` | The invitation templates of the Trustpilot account |
| GET | `/v1/admin/trustpilot/statistics` | Admin: `reviews.read` | The figures of the Trustpilot profile |
| POST | `/v1/admin/trustpilot/refresh` | Admin: `reviews.manage` | Read the figures from Trustpilot now |
| GET | `/v1/admin/trustpilot/invitations` | Admin: `reviews.read` | Review invitations, newest first unless sorted |
| GET | `/v1/admin/trustpilot/invitations/count` | Admin: `reviews.read` | How many invitations match the filters of the list |
| POST | `/v1/admin/trustpilot/invitations/test` | Admin: `reviews.manage` | Send one test invitation to an address of your own |
| GET | `/v1/admin/trustpilot/invitations/{id}` | Admin: `reviews.read` | One invitation with every attempt |
| POST | `/v1/admin/trustpilot/invitations/{id}/retry` | Admin: `reviews.manage` | Send a failed invitation again |
| POST | `/v1/admin/trustpilot/invitations/{id}/cancel` | Admin: `reviews.manage` | Withdraw an invitation that waits |

<!-- docs:end -->

| Call | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/trustpilot/settings` | | `{ settings }` |
| `PUT /v1/admin/trustpilot/settings` | `{ enabled, invitations { enabled, delayDays, repeatAfterDays, templates { en, de }, senderName, replyTo }, display { reviews, reviewCount, cacheMinutes } }` | `{ settings }`. An empty text field means `null` |
| `GET /v1/admin/trustpilot/status` | | `{ enabled, invitationsEnabled, configured { apiKey, apiSecret, businessUnitId, businessUserId }, missing { display[], invitations[] }, check, figures { fetchedAt, error, errorAt }, invitations { scheduled, sending, sent, failed, skipped, cancelled } }`. Asks Trustpilot nothing; never answers a value of the account |
| `POST /v1/admin/trustpilot/check` | | `{ check: { at, publicData { ok, error }, authentication { ok, error }, invitations { ok, error }, templates } }`; kept, and shown by `status` |
| `POST /v1/admin/trustpilot/lookup` | `{ domain }` | `{ businessUnit }` (`id`, `displayName`, `identifyingName`, `websiteUrl`, `country`, `status`, `trustScore`, `stars`, `numberOfReviews`), or `null`: the id for `TRUSTPILOT_BUSINESS_UNIT_ID` |
| `GET /v1/admin/trustpilot/templates` | | `{ items: [{ id, name, isDefaultTemplate, locale, language, type }] }`: the templates for service reviews, read from Trustpilot |
| `GET /v1/admin/trustpilot/statistics` | | The profile as the shop gets it (below) with up to 20 reviews, and `businessUnit`, `links { en, de }`, `error`, `errorAt` |
| `POST /v1/admin/trustpilot/refresh` | | Reads Trustpilot now, then answers as `statistics` |
| `GET /v1/admin/trustpilot/invitations` | `status?`, `orderNumber?`, `customerId?`, `q?` (the beginning of the address), `limit`, `cursor`, `sort` (`createdAt`, `sendAt`, `status`) | `{ items, nextCursor }` |
| `GET /v1/admin/trustpilot/invitations/count` | the same filters | `{ total }` |
| `GET /v1/admin/trustpilot/invitations/{id}` | | `{ invitation }` |
| `POST /v1/admin/trustpilot/invitations/test` | `{ email, name?, locale }` | `{ sent: true, templateId, locale, referenceNumber }`: one real invitation of Trustpilot to an address of the admin. Works while the integration is off; belongs to no order and is not kept |
| `POST /v1/admin/trustpilot/invitations/{id}/retry` | | `{ invitation }`, `scheduled`; only for `failed` |
| `POST /v1/admin/trustpilot/invitations/{id}/cancel` | | `{ invitation }`, `cancelled` with `by_admin`; only for `scheduled` |

**An invitation:** `id`, `orderId`, `orderNumber`, `customerId`, `customer`, `isGuest`, `email`, `name`, `locale`, `status`, `reason`, `deliveredAt`, `sendAt`, `nextAttemptAt`, `sentAt`, `attempts`, `templateId`, `lastError`, `changedBy` (the admin who withdrew it or sent it again), `history[] { at, ok, status, error }`, `createdAt`.

**Retail website**

<!-- docs:routes /v1/store/trustpilot -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/trustpilot` | Public | The Trustpilot figures of the shop: score, reviews, links |

<!-- docs:end -->

`GET /v1/store/trustpilot?locale=` (no session). The answer of the test "reads the figures and gives them to the shop", shortened to one review:

```json
{
  "enabled": true,
  "available": true,
  "trustScore": 4.6,
  "stars": 4.5,
  "reviewCount": 14,
  "distribution": { "1": 1, "2": 0, "3": 2, "4": 4, "5": 7 },
  "profileUrl": "https://uk.trustpilot.com/review/radhefoods.de",
  "reviewUrl": "https://uk.trustpilot.com/evaluate/radhefoods.de",
  "reviews": [
    {
      "id": "r3",
      "stars": 2,
      "title": "Late",
      "text": "The parcel came a week late.",
      "language": "en",
      "createdAt": "2026-11-20T10:00:00Z",
      "consumerName": "Tom",
      "isVerified": true,
      "reply": { "text": "We are sorry.", "createdAt": "2026-11-21T08:00:00Z" }
    }
  ],
  "fetchedAt": "2026-11-25T06:00:00.000Z"
}
```

With `available: false` every figure is `null` and `reviews` is empty. `locale` (`en`, `de`) chooses which of the two pairs of addresses is answered: the ones Trustpilot gives for `en-GB` or for `de-DE`. `trustScore` is 1.0 to 5.0 as Trustpilot calculates it; `stars` is what Trustpilot shows, in halves. `reply` is `null` without an answer of the company.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `TRUSTPILOT_NOT_CONFIGURED` | 503 | The environment lacks what the call needs (`details.missing[]`: the names of the variables) |
| `TRUSTPILOT_ERROR` | 502 | Trustpilot refused or did not answer; the message is what Trustpilot said (`details.status`: its HTTP status, or `null`) |
| `TRUSTPILOT_SETTINGS_INVALID` | 400 / 409 | Invitations without the integration (400); invitations before a test that found the Invitation API working (409, `details.check`) |
| `TRUSTPILOT_INVITATION_NOT_FOUND` | 404 | |
| `TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED` | 409 | Retry of an invitation that is not `failed`; cancel of one that is not `scheduled` (`details.status`) |

## 4. Admin panel

A page "Trustpilot" for `reviews.read`; every action needs `reviews.manage`. It is a page of its own, not a tab of the order reviews.

1. **Connection** from `GET …/status`: for each of the four variables whether it is set (never a value), what is missing for the figures and for invitations, and the last test with a tick or the error of each of its three parts. "Test connection" calls `POST …/check`. "Find our business unit" (`POST …/lookup` with the shop's domain) shows the id to put on the server. While `missing.display` is not empty the switches are disabled, with the names to set.
2. **Settings** (`GET` / `PUT …/settings`): the two switches, the delay in days, the days before the same address is invited again, a template per language from `GET …/templates` (with "Default of the account" for `null`), sender name and reply address with the company values as placeholders, and the three display fields. `503 TRUSTPILOT_NOT_CONFIGURED`: show `details.missing`. `409 TRUSTPILOT_SETTINGS_INVALID`: "Test the connection first."
3. **Test invitation** (`POST …/invitations/test`): an address, a name and a language; on success "Trustpilot accepted it. Check the inbox." `502 TRUSTPILOT_ERROR`: show the message.
4. **Statistics** from `GET …/statistics`: TrustScore, stars, number of reviews, the distribution, the newest reviews, links to the profile, `fetchedAt`, and the last error when there is one. "Refresh" calls `POST …/refresh`.
5. **Invitations** from `GET …/invitations`: tabs by status with the counts of `status.invitations`; per row the order (a link), the customer or "Guest", the address, the language, due and sent dates, the status and the reason. The detail shows every attempt (`history`). "Send again" for `failed`, "Withdraw" for `scheduled`.

No text of the panel may suggest inviting only some customers, and there is no filter by rating: the rules are the same for all.

## 5. Retail website

- **Rating strip** (footer or home page) from `GET /v1/store/trustpilot`: the stars, "TrustScore 4.6", "128 reviews", linking to `profileUrl`. Render it only while `available` is `true`.
- **Reviews** (home page or a section of the reviews page) from `reviews[]`: stars, title, text, `consumerName`, the date, a "Verified" mark for `isVerified`, and the reply of Radhe Foods. Show them as they come: all of them, in this order, unshortened or with a "read more" that shows the whole text. Hide the section while `reviews` is empty.
- **"Write a review on Trustpilot"**: a link to `reviewUrl`, where a page offers one. It must not promise anything in return.
- Name the source ("Reviews from Trustpilot") and follow Trustpilot's guidelines for showing its name, logo and stars.
- Keep this apart from the shop's own order reviews ("What our customers say"): two sources, two sections.

## 6. Data and connections

- `trustpilotInvitations`: one record per delivered order (`orderId` unique): order number, customer, guest flag, address, name, language, status, reason, delivery and due dates, attempts, template, the last error, every attempt, the admin who changed it.
- `trustpilotSnapshots`: one record (`_id: "current"`): the figures, the links, the reviews, when they were read, the last error, the last test of the connection.
- The module registers with the order hooks (`onDelivered`) and reads orders; it changes no order. It does not touch `reviews` or the coins.
- Outside calls go to `api.trustpilot.com` and `invitations-api.trustpilot.com` over HTTPS, behind `TrustpilotGateway` (`src/modules/trustpilot/trustpilot.gateway.ts`). Without the variables a stand-in is used that calls nothing.
- Deploying: `npm run db:indexes` creates the indexes of the two collections.

## 7. Code map

<!-- docs:files src/modules/trustpilot -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/trustpilot/admin-trustpilot.controller.ts` | Controller | Trustpilot for the admin. |
| `src/modules/trustpilot/store-trustpilot.controller.ts` | Controller | What the shop shows of Trustpilot. |
| `src/modules/trustpilot/trustpilot-invitations.service.ts` | Service | Invitations to review the service on Trustpilot. |
| `src/modules/trustpilot/trustpilot-jobs.service.ts` | Service | Hands the invitations that are due to Trustpilot and reads the figures when they are old. |
| `src/modules/trustpilot/trustpilot-live.gateway.spec.ts` | Unit tests | 23 tests |
| `src/modules/trustpilot/trustpilot-live.gateway.ts` | Gateway | Trustpilot's APIs, as documented on developers.trustpilot.com (read on 2026-11-25). |
| `src/modules/trustpilot/trustpilot-rules.spec.ts` | Unit tests | 19 tests |
| `src/modules/trustpilot/trustpilot-rules.ts` | Rules and helpers | The rules of the Trustpilot integration, without a database or a network. |
| `src/modules/trustpilot/trustpilot.gateway.ts` | Gateway | What the API needs from Trustpilot. |
| `src/modules/trustpilot/trustpilot.module.ts` | Module | Trustpilot. |
| `src/modules/trustpilot/trustpilot.schema.ts` | Schema | The review invitations that go out through Trustpilot, one per delivered order, and the copy of the figures of the Trustpilot profile the shop is answered from. |
| `src/modules/trustpilot/trustpilot.service.ts` | Service | The Trustpilot account. |
| `src/modules/trustpilot/dto/trustpilot.dto.ts` | Requests | Request bodies and query parameters of the Trustpilot routes, with their validation. |

<!-- docs:end -->
