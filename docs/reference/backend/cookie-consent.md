# Cookie consent and preferences

The cookie banner of the shop asks every visitor which kinds of cookies they allow. The API holds what the banner asks (four kinds, their names and texts, as the admin set them), keeps a record of every decision as its proof, and tells the admin how visitors decide. The banner itself is drawn by the shop, and the choice of a visitor is kept in their browser.

| | |
| --- | --- |
| **Status** | Implemented in the API. On from the start (`enabled`) |
| **Since** | 2026-12-26 |
| **Code** | `src/modules/cookie-consent` |
| **Collection** | `cookieConsents`; the settings are the key `cookie_consent` of `settings` |
| **Permissions** | `settings.read` (settings, the proof of a decision), `settings.manage` (changing them), `analytics.read` (the figures) |
| **Admin panel** | Not started ([prompt](../integration/prompts/admin-panel-carts-consent-discount-analytics.md)) |
| **Retail website** | The website has a banner of its own; reading the kinds from the API and recording the decisions is not started ([prompt](../integration/prompts/retail-website-bill-consent-carts-payments.md)) |
| **Tests** | `test/cookie-consent.e2e-spec.ts`, `src/modules/cookie-consent/cookie-consent.spec.ts` |

How settings behave in general is in [settings](settings.md). The [Shopping Carts](shopping-carts.md) module asks here whether a visitor allows analytics.

## 1. Rules

**The four kinds**

| `id` | Name (en / de) | Can be refused | Default |
| --- | --- | --- | --- |
| `required` | Required / Erforderlich | No: always on, no switch | on |
| `personalization` | Personalization / Personalisierung | Yes | off until allowed |
| `marketing` | Marketing / Marketing | Yes | off until allowed |
| `analytics` | Analytics / Statistik | Yes | off until allowed |

- **Required cookies are not a choice.** No request can switch them off, no record holds them, and every answer states `required: true`. They are what the shop cannot work without: the session, the cart, the checkout, the cookie choice itself.
- **The three buttons** (`action`): `accept_all` allows every kind the shop offers; `decline_all` allows none, and required cookies stay; `custom` is "Save my choice" and keeps what the visitor ticked. A kind that is left out of a `custom` choice is refused. What was sent in `choices` is not read for the two other buttons.
- **A kind the admin switched off** (`categories.<kind>.enabled: false`) is not offered by the banner and counts as refused, whatever is sent.
- **The banner can be switched off** (`enabled: false`): the shop then shows no banner and uses required cookies only, and `POST /v1/store/cookie-consent` answers `409 COOKIE_CONSENT_DISABLED`.
- **A choice lasts** `renewAfterDays` (default 180, 1 to 730). After that, and whenever the `version` of the settings is not the one the choice was made for, the shop asks again (`valid: false`).
- **The version** starts at 1 and is raised by one when a kind that was off is switched on (nobody decided about it), and when the admin asks everybody again (`askAgain: true`). A change of a text, of a period or of the main switch asks nobody again.
- **Refusing is as easy as accepting.** The banner shows "Accept all", "Decline all" and "Manage preferences" side by side; the preferences show the four kinds with "Accept all", "Decline all" and "Save my choice". No optional kind is ticked beforehand.

**The record of a decision**

- Every decision is one record in `cookieConsents`: the `consentId`, the `version`, the `action`, where the button was (`source`: `banner` or `preferences`), the three choices, the language, the time. Records are only added: a visitor who changes their mind adds a record, and the newest counts. The same decision sent twice is recorded once.
- **Nothing in a record says who the visitor is:** no account, no email address, no IP address, no browser. The `consentId` is a random UUID. The API makes it with the first decision; the shop keeps it in the browser beside the choice and sends it with every later decision. A visitor reads it in the preferences of the shop and can name it to the shop to have their decisions looked up.
- A record is deleted `keepRecordsDays` after it was made (default 1095, three years; 30 to 3650), by a job that runs once a day and with `POST /v1/jobs/run`.
- `POST /v1/store/cookie-consent` takes 20 calls a minute per IP address, `GET` 60.

**Asking whether a kind is allowed**

`CookieConsentService.allows(consentId, kind)` is true only when the banner is on, the kind is offered, and the newest record under the id allows it and is still valid. No id, no record, an old choice: false. The Shopping Carts module records the cart of a visitor only with a yes to `analytics`.

## 2. API

**Retail website**

<!-- docs:routes /v1/store/cookie-consent -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/store/cookie-consent` | Public | What the cookie banner asks, and the choice of this browser |
| POST | `/v1/store/cookie-consent` | Public | Record the decision of a visitor at the cookie banner |

<!-- docs:end -->

`GET /v1/store/cookie-consent?consentId=…` (the id is optional):

```json
{
  "enabled": true,
  "version": 1,
  "renewAfterDays": 180,
  "categories": [
    { "id": "required", "required": true, "title": { "en": "Required", "de": "Erforderlich" }, "description": { "en": "These cookies are needed for the shop to work: …", "de": "…" } },
    { "id": "personalization", "required": false, "title": { "en": "Personalization", "de": "Personalisierung" }, "description": { "en": "…", "de": "…" } },
    { "id": "marketing", "required": false, "title": { "en": "Marketing", "de": "Marketing" }, "description": { "en": "…", "de": "…" } },
    { "id": "analytics", "required": false, "title": { "en": "Analytics", "de": "Statistik" }, "description": { "en": "…", "de": "…" } }
  ],
  "consent": null
}
```

`categories` is what to show, in order. A text without `de` is shown in English. With a `consentId` that has a record, `consent` is the newest decision (the shape below); `valid: false` means: ask again.

`POST /v1/store/cookie-consent`:

```json
{ "consentId": "0b7c1c0e-6f5a-4f0e-9d58-1f6d0f0f4a11", "action": "custom", "choices": { "analytics": true }, "source": "preferences", "locale": "de" }
```

`consentId` is left out the first time; `choices` is read for `custom` only; `source` defaults to `banner`, `locale` to the `Accept-Language` header. The answer, `200`:

```json
{
  "consent": {
    "consentId": "0b7c1c0e-6f5a-4f0e-9d58-1f6d0f0f4a11",
    "version": 1,
    "action": "custom",
    "choices": { "required": true, "personalization": false, "marketing": false, "analytics": true },
    "decidedAt": "2026-12-26T10:15:00.000Z",
    "expiresAt": "2027-06-24T10:15:00.000Z",
    "valid": true
  }
}
```

**Admin panel**

<!-- docs:routes /v1/admin/cookie-consent -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/cookie-consent` | Admin: `settings.read` | The settings of the cookie banner |
| PUT | `/v1/admin/cookie-consent` | Admin: `settings.manage` | Change the settings of the cookie banner |
| GET | `/v1/admin/cookie-consent/stats` | Admin: `analytics.read` | How visitors decided at the cookie banner in a period |
| GET | `/v1/admin/cookie-consent/records` | Admin: `settings.read` | Every decision recorded under one consent id: the proof |

<!-- docs:end -->

`GET /v1/admin/cookie-consent` and `PUT` answer `{ cookieConsent }`:

```json
{
  "cookieConsent": {
    "enabled": true,
    "version": 1,
    "renewAfterDays": 180,
    "keepRecordsDays": 1095,
    "required": { "title": { "en": "Required", "de": "Erforderlich" }, "description": { "en": "…", "de": "…" } },
    "categories": {
      "personalization": { "enabled": true, "title": { "en": "Personalization", "de": "Personalisierung" }, "description": { "en": "…", "de": "…" } },
      "marketing": { "enabled": true, "title": { "…": "" }, "description": { "…": "" } },
      "analytics": { "enabled": true, "title": { "…": "" }, "description": { "…": "" } }
    }
  }
}
```

`PUT /v1/admin/cookie-consent` takes any part of it, and `askAgain: true`; a part that is left out stays. A text is `{ en, de? }`, `en` 1 to 600 characters; an empty `de` removes the German text. `version` cannot be set.

`GET /v1/admin/cookie-consent/stats?range=…` (the ranges of the [dashboard](dashboard.md#2-ranges-and-comparison)):

```json
{
  "range": { "…": "" },
  "visitors": 3,
  "decisions": 5,
  "actions": {
    "acceptAll": { "count": 1, "share": 33.3 },
    "declineAll": { "count": 1, "share": 33.3 },
    "custom": { "count": 1, "share": 33.3 }
  },
  "categories": {
    "personalization": { "count": 1, "share": 33.3 },
    "marketing": { "count": 1, "share": 33.3 },
    "analytics": { "count": 2, "share": 66.7 }
  }
}
```

`visitors` are the browsers that decided in the period. A browser that decided more than once counts once, with its last decision; `decisions` counts them all. `share` is percent of the visitors.

`GET /v1/admin/cookie-consent/records?consentId=…` answers `{ items }`: every decision under the id, the newest first, each as `consent` above plus `source`, `locale` and `latest`.

### Errors

| Code | Status | When |
| --- | --- | --- |
| `COOKIE_CONSENT_DISABLED` | 409 | A decision is sent while the banner is switched off |
| `COOKIE_CONSENT_NOT_FOUND` | 404 | The admin asks for the records of an id that has none |
| `VALIDATION_FAILED` | 400 | An `action` that is not one of the three, a `consentId` that is no UUID, a choice for a kind that does not exist (`required` among them) |

## 3. Admin panel

- A box **Cookie consent** in the Shop Settings: the main switch; for each of the three kinds a switch, title and description in English and German; title and description of the required cookies (no switch); "Ask again after … days"; "Keep records for … days"; and a button **Ask all visitors again** (`askAgain: true`, behind a confirmation). The current `version` is shown beside it.
- Switching a kind on that was off raises the version: say so before saving ("Every visitor will be asked again").
- A small panel with the figures of `stats` for the range of the dashboard: visitors, the three buttons with their share, the three kinds with their share.
- A field "Look up a consent ID" that shows the records of `records`.

## 4. Retail website

1. On every page load, read `GET /v1/store/cookie-consent` (it may be cached for a few minutes). `enabled: false`: no banner, required cookies only.
2. Compare with the choice kept in the browser (`consentId`, `version`, `choices`, `expiresAt`). No choice, another `version`, or `expiresAt` passed: show the banner. Until the visitor decides, no optional kind is on.
3. The banner: **Accept all**, **Decline all**, **Manage preferences**. The preferences: the kinds of `categories` in order, `required` shown as on without a switch, and **Accept all**, **Decline all**, **Save my choice**.
4. Every button sends `POST /v1/store/cookie-consent`, keeps the answer in the browser, and applies it at once: scripts and cookies of a kind run only while `choices.<kind>` is true, and what a kind had set is removed when it is refused.
5. A link "Cookie settings" in the footer opens the preferences at any time, with the current choice and the `consentId`.
6. Keeping the choice itself in the browser needs no consent: it is a required cookie.

## 5. Data and connections

`cookieConsents` refers to nothing: it holds no account and no order. The settings are one document of `settings`. Nothing here is linked to the marketing consent of emails (`communication.marketingOptIn`, the newsletter): that is a yes to emails, this is a yes to cookies.

## 6. Code map

<!-- docs:files src/modules/cookie-consent -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/cookie-consent/admin-cookie-consent.controller.ts` | Controller | The cookie banner in the panel. |
| `src/modules/cookie-consent/cookie-consent-jobs.service.ts` | Service | Deletes the records of cookie choices that are older than the shop keeps them. |
| `src/modules/cookie-consent/cookie-consent.module.ts` | Module | The cookie banner of the shop. |
| `src/modules/cookie-consent/cookie-consent.schema.ts` | Schema | What the visitor allowed. |
| `src/modules/cookie-consent/cookie-consent.service.ts` | Service | The cookie banner of the shop. |
| `src/modules/cookie-consent/cookie-consent.spec.ts` | Unit tests | 7 tests |
| `src/modules/cookie-consent/cookie-consent.ts` | Rules and helpers | The rules of the cookie banner, free of the database. |
| `src/modules/cookie-consent/store-cookie-consent.controller.ts` | Controller | The cookie banner of the shop. |
| `src/modules/cookie-consent/dto/cookie-consent.dto.ts` | Requests | Request bodies and query parameters of the cookie consent routes. |

<!-- docs:end -->

<!-- docs:files src/modules/cookie-consent/dto -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/cookie-consent/dto/cookie-consent.dto.ts` | Requests | Request bodies and query parameters of the cookie consent routes. |

<!-- docs:end -->
