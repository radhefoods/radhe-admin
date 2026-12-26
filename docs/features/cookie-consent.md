# Cookie consent

**Status:** Implemented (met only the mock API so far; not seen in a browser, no browser spec)
**API reference:** section 46 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/cookie-consent.md`](../reference/backend/cookie-consent.md)

What the cookie banner of the shop asks, and proof of what visitors answered. Required cookies are always on; a visitor can refuse the three other kinds: Personalization, Marketing, Analytics. An admin switches the banner and each kind, writes their titles and descriptions in English and German, sets how long a choice lasts and how long records are kept, can ask every visitor again, sees how visitors decided, and looks up the records of one consent ID. Built on 2026-12-26 (brief: `docs/integration/prompts/admin-panel-carts-consent-discount-analytics.md` in `radhe-api`).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/settings/cookie-consent` | `src/app/(panel)/settings/(shop)/cookie-consent/page.tsx` | `CookieConsentSection` | The tab "Cookie consent" of the Shop Settings: four boxes |

The address is `routes.settingsCookieConsent`. The tab follows "Footer Settings" in `SETTINGS_SECTIONS`; see [shop settings](shop-settings.md).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `settings.read` | The tab, the settings, the version, "Look up a consent ID" |
| `settings.manage` | Saving, "Ask all visitors again" |
| `analytics.read` | The box "Decisions of the visitors" |

Without `settings.manage` the form is read only and both buttons stay visible, disabled, with a hint. Without `analytics.read` the box of the figures is not drawn and `GET …/stats` is not asked.

## What an admin can do

### The settings (box "Cookie consent")

- **Show the cookie banner** (`enabled`): the main switch.
- **Required cookies:** title and description in English and German, with the badge "Always on". There is no switch.
- **Personalization, Marketing, Analytics:** each with the switch "Offer …" (`categories.<kind>.enabled`), a title and a description in English and German.
- **Ask again after** … days (`renewAfterDays`, 1 to 730) and **Keep records for** … days (`keepRecordsDays`, 30 to 3,650).
- "Save the cookie consent" sends the whole form with `PUT /cookie-consent`.
- **A kind that was off and is switched on:** before the save a question, "Every visitor will be asked again", names the kinds; "Save and ask again" sends the form. The API raises the version for it. Switching a kind off, or changing a text or a period, asks nothing and leaves the version.

### The version (box "Version")

Shows "version N" from `version`. **Ask all visitors again** opens a question with the version now and the one after it; confirming sends `PUT /cookie-consent` with `{ askAgain: true }` and nothing else. It cannot be undone. The panel never sends a version: the API counts it.

### The figures (box "Decisions of the visitors")

On `GET /cookie-consent/stats`, with a period picker of its own (the presets of the dashboard): the tiles "Visitors who decided" (`visitors`) and "Decisions recorded" (`decisions`), the share of each button (Accepted all, Declined all, Chose by kind) and the share that allowed each kind, as count and percentage from the API.

### Look up a consent ID

The consent ID is the UUID a browser carries; a customer can read it in the shop. The field takes a UUID (anything else is refused in the panel, without a request), "Look up" asks `GET /cookie-consent/records?consentId=`. The table shows every record under the ID, the newest first: when, what was pressed, where (the banner or the preferences), the kinds allowed, the version, the language, and two badges: "Counts" for the record that is in force (`latest` and `valid`), "Asked again" for a choice made under an older version. `404 COOKIE_CONSENT_NOT_FOUND` reads "Nothing is recorded under this ID". A record holds no name, no email address and no IP address.

## Rules and calculations

- Texts: English is required, 1 to 600 characters; German at most 600. An empty German text is sent empty, and the API removes it (the shop then shows the English one).
- The panel computes no share and no count.
- Which kinds are "switched on that were off" is compared with the settings last read (`kindsSwitchedOn`); the rise of the version itself is the API's.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/cookie-consent` | The settings and the version | `api.cookieConsent.get` |
| `PUT /v1/admin/cookie-consent` | Saving; `{ askAgain: true }` | `api.cookieConsent.put` |
| `GET /v1/admin/cookie-consent/stats` | The figures of a period | `api.cookieConsent.stats` |
| `GET /v1/admin/cookie-consent/records` | The records of a consent ID | `api.cookieConsent.records` |

Query keys: `queryKeys.cookieConsent.settings`, `.stats`, `.records`. A save puts the answer into the cache and invalidates `queryKeys.cookieConsent.all`. A field the API names is shown at that field; anything else in the form's error line.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/settings/cookie-consent-section.tsx` | The tab: the form, the version, the figures, the lookup |
| `src/features/cookie-consent/cookie-consent.ts` | The schema, the defaults, `toCookieConsentInput`, `kindsSwitchedOn`, `isConsentId`, the words |
| `src/features/cookie-consent/queries.ts` | The reads and the write |
| `src/lib/api/endpoints/cookie-consent.ts`, `src/lib/api/types/cookie-consent.ts` | Endpoint functions and types |
| `src/features/cookie-consent/cookie-consent-flows.test.tsx` | The form rules, the mock API and every workflow above |
| `mocks/modules/cookie-consent.ts` | The mock API: the four routes, nine demo decisions, `DEMO_CONSENT_ID` with two records |

## Not built, limits and known gaps

- **Never run against the real API or in a browser.** No browser spec opens the tab.
- The panel shows no preview of the banner; the shop draws it.
- Records cannot be listed without a consent ID, exported or deleted: the API offers none of it.
