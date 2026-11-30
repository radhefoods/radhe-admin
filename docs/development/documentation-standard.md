# Documentation standard

How the documentation of the admin panel is written and kept. It applies to everything under `docs/` except `reference/backend/`, `api/admin-api-reference.md` and `archive/`, which are copies or history (see [the index](../README.md)).

## Principles

1. **The code is the source of truth.** A document says what the code does today. Where a document and the code disagree, the code is right and the document is fixed.
2. **The API is the authority for the contract.** Endpoints, fields, statuses, permissions and error codes are defined by the backend ([`api/admin-api-reference.md`](../api/admin-api-reference.md)). Panel documents link to it; they do not restate request and response bodies in full.
3. **One fact, one place.** A rule is explained once and linked from everywhere else. Reasons for decisions live in [`DECISIONS.md`](../../DECISIONS.md); conventions for writing code in [`CONTRIBUTING.md`](../../CONTRIBUTING.md).
4. **Every claim can be checked.** A document names the source files it describes, with paths relative to the repository root (`src/features/orders/order-view.tsx`).
5. **Nothing invented.** What is not in the code is not documented as existing. It gets a status (below) or is left out.

## Status of a feature

Every feature document starts with one of these, and the index repeats it.

| Status          | Meaning                                                                              |
| --------------- | ------------------------------------------------------------------------------------ |
| **Implemented** | In the code, reachable in the panel, covered by tests.                               |
| **Partial**     | Some of what the backend or a brief describes is built; the document says what is not. |
| **Planned**     | Described in a brief or offered by the API, with no screen in the panel yet.         |
| **Deprecated**  | Still in the code or the documents, no longer used; the document says what replaced it. |

## Where a document goes

| Folder            | Holds                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------- |
| `architecture/`   | How the application is put together: structure, routing, rendering, state, configuration, deployment. |
| `api/`            | How the panel talks to the backend, and the backend's own reference.                   |
| `security/`       | Sign-in, sessions, permissions, protected routes, histories.                            |
| `design-system/`  | Tokens, themes, components, navigation, patterns, accessibility.                        |
| `features/`       | One document per feature an admin uses, written with the [feature template](feature-template.md). |
| `business-logic/` | Rules and calculations that span features: money, pricing and profit, the order lifecycle, delivery. |
| `development/`    | Setting up, testing, the mock API, this standard.                                       |
| `reference/backend/` | The backend's feature specifications, copied from `radhe-api`. Not edited here.      |
| `archive/`        | Implementation briefs that are done. Kept for history, never the source of a fact.      |

File names are lower-case words joined by hyphens. A new folder needs a line in the index.

## Writing

- English, plain, short sentences, written from the side of whoever reads the code next. No marketing words.
- Lead with what the thing is and its status; details after.
- Tables for what is a list of facts (routes, permissions, fields); prose for how things work and why.
- Money is "whole cents", weights "whole grams", times "German time (Europe/Berlin)": say the unit whenever a number is named.
- Use the names of the interface for what an admin sees ("Shipping weights") and the names of the code for what a developer greps (`ShippingWeightsView`).
- Link, do not copy: to the API reference for a contract, to a backend specification for the rule behind it, to `DECISIONS.md` for a reason.
- A bug or an inconsistency found while documenting is not fixed in passing and not hidden: it is listed in [`known-issues.md`](known-issues.md).

## When the code changes

| Change                                    | Documents to touch                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A new feature or page                     | A new `features/<name>.md` from the template; the index; `architecture/routes.md`; `security/permissions.md` if it has a permission; `api/endpoints.md`. |
| A new endpoint, field, status or error    | The copy of the API reference (from `radhe-api`), `api/endpoints.md`, the feature document.         |
| A changed rule or calculation             | The `business-logic/` document that owns it, and the feature documents that link to it only if their text is now wrong. |
| A new shared component, token or pattern  | `design-system/`; `/styleguide` in the panel.                                                       |
| A decision between alternatives           | `DECISIONS.md` (the reason), not the feature document.                                              |
| A feature removed or replaced             | Its status becomes Deprecated, then the document moves to `archive/` once the code is gone.        |

A pull request that changes behaviour changes its document in the same pull request.

## Keeping the copies from the backend current

`api/admin-api-reference.md` and `reference/backend/*.md` are copied from `radhe-api`, which keeps its documents under `docs/` (`docs/api/admin-api.md`, `docs/features/…`). When the backend changes a contract, copy the file again; do not edit the copy. The date and commit of the last copy are noted in [`reference/backend/README.md`](../reference/backend/README.md).
