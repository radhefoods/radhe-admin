# How the panel is built

The conventions every page of the Radhe Foods admin panel follows. Read this before adding a page. The reasons behind the larger decisions are in `DECISIONS.md`.

## The authority

`docs/api/admin-api-reference.md` is the authority for every endpoint, field, status, transition, permission and error. Do not invent any of them. Where something is missing in the API, say so in `DECISIONS.md` ("What the API cannot do") and work around it.

## Where things live

```text
src/app/(auth)/…            sign-in, forced password change
src/app/(panel)/…           every page behind the sign-in; a page file only sets the title and renders a view
src/features/<area>/        the views, dialogs, queries and tests of one area (orders, catalogue, …)
src/components/ui/          primitives: button, input, dialog, menu, badge, surface (card, alert, empty state), toast, scroll-x
src/components/data/        data-table, filter-bar, pagination (page-based and "load more"), charts (SVG lines, bars, donut, share bars)
src/components/form/        form.tsx (Field, useZodForm, useSubmit, FormError, TextField …), fields.tsx (MoneyField, BilingualField, …), reason-field.tsx
src/components/domain/      status-badge, permission (RequirePermission, ActionButton, Can), values (Money, DateTime, AdminName …), timeline, pdf-viewer (a PDF of the API in a dialog)
src/components/shell/       sidebar, topbar, global search, page header, crash (what a failed page shows)
src/lib/api/                the typed client: types/, endpoints/, errors, error-text, query-keys, session
src/lib/format/             money (cents), weight (grams), dates (German time), names
src/lib/status/             status → label and tone; the documented transitions
src/lib/auth/               who is signed in, permissions
src/lib/routes.ts           every address of the panel
mocks/                      the mock admin API (development and tests)
src/test/                   the test harness: the mock API behind fetch, render helpers, the fake upload (XMLHttpRequest over fetch)
e2e/                        browser tests (Playwright) against the mock API
```

A component two areas share takes what differs as a parameter rather than a copy: the picture manager and the category picture take the record's endpoints (`ImageTarget`, `PictureSubject` in `src/features/catalogue/`; the target also says where the pictures are in the record and how many fit: a pack size of a retail product holds 8, a wholesale product 12), the import dialog takes the catalogue (`SheetCatalogue`); `src/features/wholesale/` uses all three against the wholesale endpoints. The reference feature is `src/features/orders/`: list with URL state and bulk actions (`orders-list.tsx`, `orders-bulk.tsx`), detail (`order-view.tsx`), confirmations with the real numbers (`order-dialogs.tsx`), a card with its own permission and dialog (`order-payment.tsx`), queries (`queries.ts`) and tests (`order-flows.test.tsx`). The small reference for a panel with one dialog and a cursor list is the stock of a product (`src/features/catalogue/stock-panel.tsx`, `stock.ts`, `stock-flows.test.tsx`). The reference for a table inside a form that is saved in a sequence of requests is the pack-size table of the product (`variant-rows.tsx`, `product-schema.ts` with `planOf`, `queries.ts` with `useSaveProduct`, the "pack sizes of a product" tests in `catalogue-flows.test.tsx`).

## Rules

**API calls.** Only through `api` from `@/lib/api/client`. Nothing else builds a URL of the API. Read with `useQuery` and a key from `queryKeys`; write with `useMutation` and name what becomes stale in `meta.invalidates` (see `invalidation` in `query-keys.ts`). A mutation whose error is shown by a form or a dialog sets `meta: { silent: true }`; otherwise a failed mutation is reported as a toast by itself.

**Paths and keys.** An endpoint builds its path from fixed text and ids only; whatever else it needs goes into `query`. The transport refuses any other path (`assertApiPath` in `http.ts`), because an id comes from the address of the page. A cursor list (`useInfiniteQuery`) keeps its pages under `[...queryKeys.x.list(query), "pages"]`: a plain query under the same key holds another shape, and the two break each other.

**A record page.** Its error branch is `if (pageFailed(query))` from `@/lib/query/page-state`, never `if (query.isError)`: a refetch that fails in the background keeps the record and the form on it. A form that saves "what differs from the record" calls `useFollowRecord(form, record, defaults)` (`components/form/form.tsx`), so that a field nobody touched is never sent as a change when the record changed underneath. Navigation made by code asks `heldByUnsavedChanges(href)` (`@/lib/unsaved`) before `router.push`, as the search and the tables do.

**Permissions.** A page wraps its content in `<RequirePermission permission="x.read">`. A button that changes data is an `<ActionButton permission="x.manage">`: without the permission it stays visible, disabled, with a hint. Parts that need another permission than the page (`payments.read` inside an order) check `useCan()` and leave the part out or explain. The API enforces everything anyway; a `403` is still handled.

**Statuses.** Always `<StatusBadge kind="order" value={status} />`. Six tones, one meaning each (see `src/lib/status/index.ts`); never a colour chosen by hand for a status. Buttons for status changes come from what the API allows (`allowedStatuses`, `canCancel`, `needsRefund`, `refundable`, …), never from the panel's own guess. A pending order has no status button: its payment confirms it.

**Lists.** Filters, search, sort and page live in the address (`useUrlState` with `param.*`). Only the filters, search and sorts the documentation states; nothing client-side on top unless the page holds all rows. Page-based lists (products) use `<Pagination>`; cursor lists use `useInfiniteQuery` and `<LoadMore>` (they have no total), which is given `error={list.isFetchNextPageError ? list.error : null}` so that a page that did not come is said under the rows. Every list has an empty state that says what belongs here and what to do next, and shows the API's error with a retry.

**Tables.** `<DataTable>` with `Column<T>[]`. Numbers and money right (`meta.align: "right"`), the first cell holds the real link, `rowHref` makes the row lead there too. Use `meta.from` to drop columns on narrow screens; give lists used on a phone a `card`. A plain `<table>` that can be wider than a phone sits in `<ScrollX label="…">` (`components/ui/scroll-x.tsx`): it scrolls inside its frame, the page never scrolls sideways, and the keyboard can reach it.

**Forms.** `useZodForm(schema)` with a zod schema that mirrors the API's validation, fields from `components/form`, submit through `useSubmit` (it puts the API's `details[].field` errors at the fields) and `<FormError>` for the rest. Money is typed in euros and sent as integer cents (`MoneyField` with `zEuros`); never a float in a payload. A weight is typed in kilograms and sent as whole grams (`parseKilograms`, `gramsToInput`, `formatWeight` in `src/lib/format/weight.ts`). Times are typed and shown as German time (`BerlinDateTimeField`, `zBerlinDateTime`, `formatDateTime`). Content in two languages uses `BilingualField`. A long form gets `<UnsavedGuard when={form.formState.isDirty} />`.

**Confirmations.** Anything destructive or money-moving goes through `<ConfirmDialog>`: a title that asks, a description of what will happen, `facts` with the real numbers from the API, a confirm label that says what it does ("Activate and notify 10 customers"). `tone="danger"` for what cannot be undone; `requireText` for the few actions that would be costly by accident. The dialog shows the error of its own action; `errorHelp` adds what helps with it (a link to where it is fixed).

**Errors.** `errorMessage(error)` / `describeError(error)` from `@/lib/api/error-text`. A documented code gets the panel's sentence; an unexpected error also shows the API's message and the request id. Every documented code has a sentence there (a test checks it).

**Colours and type.** Only the tokens of `src/app/globals.css` (`bg-surface`, `text-ink-muted`, `border-line`, `bg-accent`, the tone colours …). The default Tailwind palette is switched off. Both themes must work: never a literal colour. Leaf green (`accent`) is for the one primary action of a screen and for what is switched on or chosen; gold is time and deadlines. A clickable name or a text link is `text-link hover:underline` (black, white in the dark theme), never `text-accent-text`; that one is for accent-coloured things that are not links (a check mark, an icon chip). Page titles use `font-display`; numbers in columns use `tabular`.

**Glass.** Glass frames the work (the sidebar, the top bar, what floats); the page itself is flat panes on a calm canvas. A pane is chosen by what it is, never drawn by hand: `<Card>` and `<DataTable>` are `glass-card`; a frame inside a card or a dialog is `rounded-lg glass-inset` (a fill, no line: do not add a border to it); a card of a list on a phone is `rounded-xl glass-card glass-lift`; a key figure adds `glow-tile`. Dialogs, menus and toasts are `glass-float` through their components. Do not add `backdrop-blur` to a card: blur belongs to the bars and to what floats (`DECISIONS.md`, Design). A fill that must hide what is under it stays opaque: `bg-head` for the sticky head of a table, `bg-sunken`, `bg-surface`. The gradient of the accent (`bg-grad-accent`) is for the primary action, which `<Button variant="primary">` already has, and for the page number in use, which `<Pagination>` already draws.

**Controls.** A control is a compact rounded rectangle of one height, through its component: `<Button>`, `<Input>`, `<Select>`, `<FilterSelect>`, `<Pagination>`. Never give a control a radius or a height by hand; where a page builds one itself, it takes `rounded-ctl` and `h-ctl` (32 px under a pointer, 40 px under a finger), never `h-8` or `h-9`. A pill (`rounded-full`) is only for what says a state: `<Badge>`, `<CountBadge>`, a dot. A chip a page builds itself takes `chipClass`, `chipTriggerClass` and `chipRemoveClass` from `@/components/data/filter-bar`; a row of links that works like tabs takes `tabListClass` and `tabClass` from `@/components/ui/controls`. Small labels are plain: no `uppercase`. A new size, radius, measure or gradient utility in `globals.css` also needs its line in `src/lib/cn.ts`, or `cn()` drops or keeps it wrongly.

**Copy.** English, plain, written from the admin's side. Buttons say what happens. No em dashes. The exact status names of the API, made readable.

**Accessibility.** Every control has a label; dialogs have titles; icons are decorative (`aria-hidden`) or labelled; focus is visible; nothing depends on colour alone. Text on a tinted or coloured background is never dimmed with `opacity-*`: the tokens are chosen to pass AA as they are. `e2e/accessibility.spec.ts` runs axe on every main page in both themes; add a new page to its list.

**The parts on one page.** `/styleguide` (signed in, not in the navigation) shows the tones, every status of the API, buttons, notices, confirmations, values and form fields. After a change to a token or a shared component, look at it there in both themes.

**When a page fails.** `src/app/(panel)/error.tsx` keeps the navigation and offers "Try again"; `src/app/global-error.tsx` is the last resort. Errors of the API are not thrown into these: they are shown where they happen.

## Checks

```bash
npx tsc --noEmit                       # types (while `next dev` runs, do NOT run `next typegen` or `npm run typecheck`)
npx eslint                             # lint
npx vitest run                         # unit and component tests
npm run test:e2e                       # browser tests against the mock API
```

A component test starts with `// @vitest-environment jsdom`, installs the mock API with `installTestApi()` and renders with `renderPanel()` (see `src/features/orders/order-flows.test.tsx`). Test what loses money or data when wrong: the amounts shown before a confirmation, the request that is sent, the permission gating.

## The mock API

`npm run dev:mock` starts it on port 3000 with demo data (products with their stock, orders in every status, returns, refunds, messages). Sign in with `owner@radhefoods.de` / `radhe-owner-2026` and the code `000000`. More sign-ins (a read-only role, an order manager, a newcomer who must set up the authenticator and change the password) are in `mocks/seed.ts`. The mock keeps everything in memory: a restart brings the demo data back.

## Branches and releases

`main` is the only branch work is committed to, and it is what Hostinger deploys: a push to `main` is live a few minutes later, whether the checks on GitHub pass or not. Run `npm run check` first.

`production/vercel` and `production/oracle` are what Vercel and the Oracle Cloud server deploy. They never get a commit of their own; they are moved forward to `main` (`git push origin main:production/vercel`). What a platform needs lives in files on `main` that only that platform reads (`vercel.json`, `deploy/oracle/`, `.github/workflows/`), or behind an environment variable. The whole picture is in `docs/architecture/configuration-and-deployment.md`.

## Documentation

The documentation lives in `docs/`, with its index in `docs/README.md`. A change of behaviour changes its document in the same pull request: the feature document, the routes table, the permissions table and the list of endpoints where they apply. How documents are written, where a new one goes and the template of a feature document are in `docs/development/documentation-standard.md`. A bug found on the way that is not fixed goes into `docs/development/known-issues.md`. The copies from the backend (`docs/api/admin-api-reference.md`, `docs/reference/backend/`) are replaced from `radhe-api`, never edited here.
