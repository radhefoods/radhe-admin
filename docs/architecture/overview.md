# Architecture overview

The admin panel is a Next.js 16 application (App Router, React 19, TypeScript) that renders in the browser and talks to one backend, the admin API of `radhe-api`. It has no database, no server-side business logic and no secrets of its own.

```
Browser ── pages (src/app) ── views (src/features) ── api (src/lib/api) ──► radhe-api  /v1/admin/*
                                   │                        ▲
                                   └── TanStack Query cache ┘   cookies of the API travel with every call
```

## Stack

| Concern        | Choice                                                         | Where                                   |
| -------------- | -------------------------------------------------------------- | --------------------------------------- |
| Framework      | Next.js 16.4 (App Router, typed routes), React 19.2             | `next.config.ts`, `src/app`             |
| Language       | TypeScript 5, strict                                           | `tsconfig.json`                         |
| Styling        | Tailwind CSS 4 with design tokens, light and dark themes       | `src/app/globals.css`                   |
| Primitives     | `radix-ui` (dialogs, menus, tabs, tooltips), `lucide-react` icons | `src/components/ui`                  |
| Server state   | TanStack Query 5                                               | `src/lib/query/client.ts`               |
| Tables         | TanStack Table 9                                               | `src/components/data/data-table.tsx`    |
| Forms          | react-hook-form with zod 4 schemas                             | `src/components/form`, `src/lib/validation.ts` |
| Rich text      | Tiptap 3 (ProseMirror), writing HTML                           | `src/components/rich-text`              |
| Unit and component tests | Vitest 5, Testing Library, the mock API in-process   | `vitest.config.mts`, `src/test`         |
| Browser tests  | Playwright with axe                                            | `playwright.config.ts`, `e2e/`          |
| Mock backend   | A Node server that speaks the admin API with demo data in memory | `mocks/`                              |

Node.js 24 is required (`.nvmrc`, `package.json` `engines`).

## Folder structure

| Path                 | Holds                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `src/app`            | Routes only. A `page.tsx` is a few lines: metadata and one view from `src/features`. Layouts, error pages, icons, `robots.ts`. See [routes](routes.md). |
| `src/features/<area>` | Everything an area of the panel needs: views, dialogs, form schemas, `queries.ts` (query and mutation hooks), pure helper modules, their tests. 30 areas. |
| `src/components/ui`  | Generic building blocks without knowledge of the shop (button, input, dialog, tabs, toast).             |
| `src/components/data` | Tables, filters, pagination, charts.                                                                   |
| `src/components/form` | Form fields bound to react-hook-form, the unsaved-changes guard, the form error.                       |
| `src/components/domain` | Parts that know the shop: status badge, money, date and time, permission gates, timeline, PDF viewer. |
| `src/components/shell` | The frame around every page: app shell, sidebar, top bar, navigation list, command palette, theme, page header, crash screen. |
| `src/lib/api`        | The only way to the backend: transport, session, typed endpoint functions, types, error codes and their sentences, query keys. See [API integration](../api/README.md). |
| `src/lib/auth`       | Who is signed in and what the role allows. See [security](../security/authentication.md).               |
| `src/lib/format`     | Money, weights, dates in German time, names.                                                            |
| `src/lib/status`     | The labels and tones of every status, and the documented status transitions.                            |
| `src/lib/hooks`      | `useUrlState`, `useSearchText`, `useDebounced`, `useHotkey`, `useNow`.                                                   |
| `src/lib/query`      | The query client and the helper that turns a query into loading, failed or ready (`page-state.ts`).     |
| `src/lib/security/csp.ts`, `src/proxy.ts` | The content security policy. See [headers and CSP](../security/headers-and-csp.md). |
| `src/lib/routes.ts`  | Every address of the panel in one place.                                                                |
| `src/lib/links.ts`   | Links out of the panel (the customer shop).                                                             |
| `src/config/env.ts`  | The two public environment values.                                                                      |
| `src/test`           | Test setup and helpers (render with providers, the mock API in-process, a fake router).                  |
| `mocks/`             | The mock admin API. See [mock API](../development/mock-api.md).                                         |
| `e2e/`               | Playwright specs.                                                                                       |
| `public/brand`, `public/templates` | The logo files and the example sheets offered for download in the import dialogs.         |
| `scripts/shoot.mjs`  | Takes a screenshot of a page of the running panel.                                                      |

The dependency direction is one way: `app` → `features` → `components` and `lib`. A feature may use another feature's exported parts (the order page shows a return), but `lib` and `components` never import from `features`.

## Rendering

- Every page is a client-rendered view. `page.tsx` files are server components only to set the page title; all data is fetched in the browser from the API with the admin's cookies.
- `src/proxy.ts` (the Next.js 16 name for middleware) runs for every page request and sets a content security policy with a fresh nonce. Because of the nonce, each page shell is rendered per request: the panel needs a Node.js host and cannot be exported as static files.
- `src/app/layout.tsx` reads the nonce, sets the theme before React starts (one inline script), and wraps everything in `Providers` (`src/components/providers.tsx`): theme, query client, auth, tooltips, toasts.
- Route groups: `(auth)` for sign-in and the forced password change (no shell), `(panel)` for everything else. `(panel)/layout.tsx` renders `PanelGate`, which decides between the splash, a redirect to sign-in and the app shell. `(panel)/settings/(shop)/layout.tsx` adds the settings tabs.
- Errors: `src/app/(panel)/error.tsx` and `src/app/error.tsx` catch a crash of a page, `global-error.tsx` a crash of the root layout, `not-found.tsx` an unknown address.

## State

| Kind of state                     | Kept in                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| Data of the shop                  | TanStack Query cache, keyed by `src/lib/api/query-keys.ts`. See [state and data](state-and-data.md). |
| Who is signed in                  | `AuthProvider` (React context).                                                             |
| Filters, search, sort, page, tab  | The address (`useUrlState`), so a list can be linked, reloaded and gone back to.            |
| A form being edited               | react-hook-form, with the unsaved-changes guard.                                            |
| Theme                             | `localStorage` and a `data-theme` attribute (`src/components/shell/theme.tsx`).             |
| How the sidebar was left          | `localStorage` key `rf.admin.sidebar`: rail or full, folded groups (`sidebar-state.ts`).    |
| Cross-tab refresh stamp           | `localStorage` key `rf.admin.refreshed-at` (`src/lib/api/session.ts`).                      |

There is no global client store (no Redux, Zustand or similar) and none is needed.

## Principles the code follows

1. **The API is the authority.** The panel shows statuses, allowed actions, totals and permissions as the API answers them. It does not add figures up, and it does not guess a transition. Previews it does calculate are marked as previews ([money, VAT and units](../business-logic/money-vat-and-units.md)).
2. **One way to the backend.** Every call goes through `api` from `src/lib/api/client.ts`; components never call `fetch`.
3. **Permissions shape the interface, the API enforces them.** See [permissions](../security/permissions.md).
4. **Money is whole cents, weights whole grams, times German time.** Conversion happens at the edge of a form field and nowhere else.
5. **A write is never retried automatically and always invalidates what it touched.**

Conventions for writing code are in [`CONTRIBUTING.md`](../../CONTRIBUTING.md); reasons for decisions in [`DECISIONS.md`](../../DECISIONS.md). The platform behind the panel (modules, data model, status models of the backend) is described in [`reference/backend/platform-architecture.md`](../reference/backend/platform-architecture.md).
