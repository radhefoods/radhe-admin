# The mock API

`mocks/` is a stand-in for `radhe-api`: it answers the admin endpoints in the shapes and with the error codes of the [API reference](../api/admin-api-reference.md), from demo data kept in memory. It is used in three ways: as a development server (`npm run dev:mock`, port 3000), inside component tests (`src/test/api.ts`), and by the browser tests.

It is not the backend. Where the two disagree, the backend is right and the mock is fixed. A feature that has only met the mock says so in its document.

## Structure

| File                        | Role                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `server.ts`                 | The Node http server around the mock (run directly with Node 24, no build step).             |
| `app.ts`                    | `createMockApi`: routing, CORS, the control endpoints, `reset`.                              |
| `router.ts`, `http.ts`      | Route matching, request parsing, the error format.                                           |
| `auth.ts`                   | Sign-in, authenticator codes, cookies, sessions, lockout, the permission check.              |
| `db.ts`, `seed.ts`          | The data in memory and the demo data it starts with (admins, roles, products, orders in every status, and so on). |
| `domain.ts`, `order-ops.ts`, `time.ts`, `media.ts`, `pdf.ts` | Shared rules: totals, order steps, the clock, pictures, a small PDF. |
| `pricing.ts`, `shipping.ts` | Ports of the backend's price rule and box-based delivery calculation.                        |
| `modules/*.ts`              | One file per area of the API (25 files: `orders`, `payments`, `catalog`, `shipping`, and so on). |
| `modules/email-testing.ts`  | **Temporary** (section 37), removed with the feature. It answers a small fixed page as the preview, the 26 types and 21 designs of the backend, `sent` with a made-up message id, and `failed` for two addresses: `refused@example.com` (not to be tried again) and `timeout@example.com` (can be tried again). Unknown `type` or `design`: `400`. Ten sends and sixty previews a minute, then `429`. `emailTestingMock.provider` (for tests) names the mail service; `console` shows the notice of a server that delivers nothing. |
| `accounting/*.ts`, `modules/accounting.ts` | Tax & Accounting (section 38), in a folder of its own because of its size: `core.ts` (who gets in, the date filter, closed months, the history), `setup.ts` (access, settings, categories, option lists), `documents.ts`, `money.ts` (sales, accounts, movements, marketing, inventory), `figures.ts` (the entries and every figure worked out from them), `closing.ts` (tax calendar, Gewerbesteuer, closing, reports and exports), `state.ts` (the data and its seed). `modules/accounting.ts` registers them. The routes are open to every signed-in admin and guarded inside (`guard`), because the role's permissions do not decide here. Months older than about 60 days are closed. Files that are exported are small stand-ins with the backend's names. |

Two things the mock does over time, as the backend does: a queued back-in-stock email is taken by the stand-in provider two seconds after it is due, and only then is its request told; and "Run the queue now" leaves a message alone whose next attempt is not due yet. An email to an address ending in `.invalid` gets the delivery report `bounced`.

## Switches (environment)

| Variable        | Default | Meaning                                                      |
| --------------- | ------- | ------------------------------------------------------------ |
| `MOCK_API_PORT` | 3000    | The port.                                                    |
| `MOCK_DELAY_MS` | 150     | How long every answer waits, to see loading states.          |
| `MOCK_STRIPE`   | off     | `on`: Stripe counts as connected, refunds can go through it. |
| `MOCK_WHATSAPP` | off     | `on`: WhatsApp counts as configured.                         |
| `MOCK_TRUSTPILOT` | off   | `on`: the Trustpilot account counts as set on the server, tested and switched on, with invitations and figures. Off: the page shows what has to be prepared. |

## Demo admins

The sign-ins are listed in the root [`README.md`](../../README.md) (`mocks/seed.ts`, `DEMO_ADMINS`): an owner with everything, an order manager, a viewer who reads everything and changes nothing, a newcomer for the first-time setup, a disabled account, and two tax advisers (`adviser` without grants, `adviserGranted` with some). Every one accepts the code `000000`; a real authenticator code works too.

## Control endpoints (for tests)

| Call                           | Effect                                                                 |
| ------------------------------ | ---------------------------------------------------------------------- |
| `POST /__mock/reset`           | The demo data is put back; optional overrides for Stripe, WhatsApp and Trustpilot (`trustpilot: true` puts the account "on the server" and seeds invitations and figures). |
| `POST /__mock/config`          | Changes the Stripe and WhatsApp switches while running; `trustpilot` puts the account on or off the server without touching the data; `trustpilotError` (a text, or `null`) makes the stand-in for Trustpilot refuse every call with that answer. |
| `POST /__mock/expire-access`   | Every access token is over: the next call must refresh.                |
| `POST /__mock/expire-sessions` | Every session is over, as after a long time without use.               |
| `POST /__mock/revoke-sessions` | Signed out everywhere.                                                 |
| `GET /health`, `/health/live`  | For the test runner to wait on.                                        |

## Adding an endpoint

1. It must be in the API reference first.
2. Add the route to the module of its area in `mocks/modules/`, with the permission check and the documented error codes.
3. Extend `db.ts` and `seed.ts` if it needs data.
4. Write the component test that uses it.
