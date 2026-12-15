# Testing

Three kinds of tests. Quick start and demo sign-ins are in the root [`README.md`](../../README.md).

| Kind                        | Where                                    | Runs in                                | Covers                                                                 |
| --------------------------- | ---------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------- |
| Unit                        | `src/**/*.test.ts`, `mocks/**/*.test.ts` | Vitest, Node                           | Pure logic: money, weights, German time, permissions, status tables, the session, form models, the mock's ports of backend calculations. |
| Component, against the mock | `src/**/*.test.tsx`                      | Vitest, jsdom (per file, with `// @vitest-environment jsdom` in the first line) | Whole flows of a page: the real client and session handling against the mock API running inside the test. |
| Browser                     | `e2e/*.spec.ts` (20 specs)               | Playwright, desktop Chrome and a phone | Sign-in, the ways of an order, sheets, uploads, the phone jobs, and axe (WCAG 2.1 A and AA) on every page in both themes. |

There are 81 Vitest files.

## Commands

| Command                              | What it runs                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `npm test`                           | All Vitest files once.                                                          |
| `npm run test:watch`                 | Vitest in watch mode.                                                           |
| `npx vitest run src/features/orders` | One folder or file.                                                             |
| `npm run test:e2e`                   | Playwright. Builds and starts the panel and the mock when they are not running. |
| `npm run check`                      | Type check, lint, format check and `npm test`.                                  |

On GitHub the workflow "Checks" (`.github/workflows/ci.yml`) runs the same four steps for every push to `main` and every pull request, and before a deployment to Oracle Cloud. It does not run the browser tests. It had not run yet when this was written (29 November 2026).

On a machine with little memory, run Vitest in parts with one worker (`npx vitest run <folder> --maxWorkers=1`). A 20 second timeout that appears only under load and passes alone is not a regression.

## Helpers (`src/test`)

| File                  | Gives                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `setup.ts`            | jest-dom matchers, cleanup, a fake `next/navigation` and `next/link`.                              |
| `api.ts`              | `installTestApi()`: the mock API behind `fetch` with a cookie jar; `signIn(who)`, `request(...)` to arrange and check, and `calls`, the list of every request the panel made. |
| `render.tsx`          | `renderPanel(ui, options)`: the providers of the panel around a view; `testAdmin(permissions)` for a role. |
| `navigation.ts`       | The address of the test: read where the view navigated to, set query parameters. It follows the router and `history.pushState`/`replaceState`, and keeps `window.location` in step. |
| `upload.ts`, `png.ts` | A stand-in for the upload with progress, and a real PNG of a given size.                           |


`renderPanel` takes `role` beside `permissions`: `role: "steuerberater"` renders a view as a tax adviser, with `api.signIn("adviser")` (no grants) or `api.signIn("adviserGranted")` for the session. `installUpload` sends only the files of a form, not its text fields.

A component test therefore checks three things at once: what the admin sees, which requests were sent (`calls`), and what the data of the mock looks like afterwards.

## What to test

From [`CONTRIBUTING.md`](../../CONTRIBUTING.md): a flow that can lose money or data when wrong gets a component test against the mock; a rule (a conversion, a transition, a form model) gets a unit test; a journey across pages gets a browser test. Permission gating is tested with `testAdmin([...])`.

## Browser tests

`playwright.config.ts`: one worker, no parallel runs, because the tests change the data of the mock and reset it before each test (`POST /__mock/reset`, `e2e/support.ts`). Do not run them against a mock you are working in. Two projects: `desktop` (1440 × 900) for everything except `phone.spec.ts`, and `phone` (Pixel 7) for that file. Locale `en-GB`, time zone Europe/Berlin.

## What has not been run

As of 15 December 2026: Automatic discounts and the scope of a discount code have component tests and no browser spec; the two new addresses in `e2e/accessibility.spec.ts` have never been run. On that day every Vitest suite of the project was run in parts with one worker and passed, but for one test: "says that the month is closed when a movement of a closed month is changed" in `src/features/accounting/payments/payment-flows.test.tsx`. It depends on the day it runs: the demo dates its unassigned movement 75 days back (`mocks/accounting/money.ts`), and only months that ended more than 60 days ago are closed, so the movement is in a closed month on some days of a month and not on others (it was on 13 December, it is not from 15 December). It was left as it is. The browser tests were not run.

As of 14 December 2026: the page Search synonyms has component tests and no browser spec; its entry in `e2e/accessibility.spec.ts` has never been run. On that day its tests and the tests of `src/lib`, `src/components`, the mock, the roles and the global search passed (24 files, 295 tests); the other feature suites were not run again.

As of 13 December 2026: Tax & Accounting has no browser spec, and its 18 pages in `e2e/accessibility.spec.ts` have never been run. On that day the tests of Tax & Accounting, the shell, `src/lib`, `src/components`, the mock and the team, roles, search and profile pages passed; the other feature suites were not run again after that work (a background run was stopped by the machine for lack of memory).

As of 29 November 2026 the newest browser specs (`fulfilment`, `shipping`, `back-in-stock`, `trustpilot`) have never been run. All 78 Vitest files passed on that day (1,066 tests), run in parts with one worker. On 30 November 2026, after the move to the Leaf Glass look, all 81 files passed (1,086 tests), run the same way; the browser specs were not run, so the new look has not been checked in a browser. The list is in [known issues](known-issues.md); each feature document says so where it applies.
