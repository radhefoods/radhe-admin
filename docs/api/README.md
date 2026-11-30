# API integration

How the panel talks to the admin API of `radhe-api`. Three documents:

| Document                                             | Content                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| This guide                                           | The transport, the session, errors, caching, uploads and files.         |
| [`endpoints.md`](endpoints.md)                       | Every call the panel makes: function, method, path (260 calls).         |
| [`admin-api-reference.md`](admin-api-reference.md)   | The backend's own reference, copied from `radhe-api`. **The authority** for every endpoint, field, status, permission and error code. Not edited here. |

Rule of the project: the panel does not invent endpoints, fields, statuses, transitions, permissions or error codes. What the reference does not say is asked, not assumed.

## Layers

| Layer            | File                                   | Role                                                                           |
| ---------------- | -------------------------------------- | ------------------------------------------------------------------------------ |
| Configuration    | `src/config/env.ts`                    | `env.apiUrl` from `NEXT_PUBLIC_API_URL`.                                       |
| HTTP             | `src/lib/api/http.ts`                  | `send`: one `fetch` with `credentials: "include"`, `cache: "no-store"`, JSON or multipart body; turns every non-2xx answer and every network failure into an `ApiError`. `assertApiPath` refuses a path that is not plain segments. |
| Session          | `src/lib/api/session.ts`               | `createSessionTransport`: `request` (JSON), `raw` (a file), `upload` (multipart with progress), the refresh-and-retry, the session events. |
| Endpoints        | `src/lib/api/endpoints/*.ts`           | One typed function per call, grouped by resource.                              |
| The client       | `src/lib/api/admin-api.ts`, `client.ts` | `createAdminApi` assembles the groups; `client.ts` exports the one `session` and the one `api` of the tab. |
| Types            | `src/lib/api/types/*.ts`               | The shapes of requests and answers as the reference documents them.            |
| Errors           | `src/lib/api/errors.ts`, `error-text.ts` | Every documented error code, and one sentence for each.                      |
| Cache keys       | `src/lib/api/query-keys.ts`            | `queryKeys` and `invalidation`.                                                |

Components and features import `api` and nothing below it:

```ts
import { api } from "@/lib/api/client";
const { order } = await api.orders.get(id, signal);
```

## Requests

- Base address: `env.apiUrl`, paths start with `/v1/admin/`.
- Authentication: the API's cookies, sent by the browser. The panel never sees a token and stores none. See [authentication](../security/authentication.md).
- Bodies are JSON; pictures and sheets are `multipart/form-data`.
- Query parameters: empty values are left out; a list is sent as a repeated parameter (`brand=TRS&brand=Heera`).
- Path safety: an id usually comes from the address of the page. `assertApiPath` allows only segments of letters, digits, `-`, `_`, `~` and inner dots, so `../customers`, an encoded dot or a `?` in place of an id cannot reach another endpoint with the admin's session. A refused path reads as "not found".
- A cancelled request (`AbortSignal`) is passed through as an abort, not as an error.
- Money in requests and answers is whole cents, weights whole grams, times ISO strings in UTC ([money, VAT and units](../business-logic/money-vat-and-units.md)).

## The session in the transport

On `401 AUTH_TOKEN_INVALID` the transport asks `POST /v1/admin/auth/refresh` once and repeats the call. Refresh tokens rotate, so refreshes never run side by side: calls of one tab share one refresh, tabs of one browser take turns (Web Locks), and a tab that waited for another tab's refresh does not refresh again. Sign-in, the authenticator steps, the refresh itself and the plain sign-out are called without this handling.

The transport reports three events that `AuthProvider` listens to: the session ended (`expired`, `revoked`, `disabled`), a password change is required, a call was refused for a missing permission. Details in [authentication](../security/authentication.md).

## Errors

Every failure is an `ApiError` (`src/lib/api/errors.ts`) with `status`, `code`, `message`, `details` and `requestId`.

- `API_ERROR_CODES` lists every code the reference documents. Three codes are the panel's own: `NETWORK_ERROR` (the API could not be reached), `UNEXPECTED_RESPONSE` (an answer that is not the API's error format), `UPLOAD_ABORTED`.
- `ERROR_TEXT` in `error-text.ts` has one sentence per code, in the words of the panel. A test checks that every code has one. `errorMessage` adds the numbers from `details` where they help (minutes of a lockout, the permission that is missing, the allowed picture sizes).
- `describeError` gives a toast or an alert what it needs. For unexpected errors (5xx, `INTERNAL_ERROR`, `UNEXPECTED_RESPONSE`, `BAD_REQUEST`) it adds the API's own text and the request id, so that whoever looks into it can find the request in the logs.
- `fieldProblems` reads the `details` of `VALIDATION_FAILED` (`[{ field, problems }]`) so that `useSubmit` can put each problem on its form field.
- Helpers: `isApiError`, `hasErrorCode`, `isSessionError`, `isUnexpectedError`, `isRetryable`.

Where errors appear: on the field for field problems; in `FormError` above the buttons for the rest of a form; inside a confirmation dialog for its action; as a toast for a write nobody else shows; as a notice in place of the page for a read with nothing to show.

When the backend adds an error code: add it to `API_ERROR_CODES` and give it a sentence in `ERROR_TEXT` (the type checker asks for both).

## Caching and refetching

Covered in [state and data](../architecture/state-and-data.md). In short: reads are fresh for 20 seconds, refetched on window focus, retried only for network failures, 429 and 502 to 504; writes are never retried and invalidate the keys named in `invalidation`.

## Uploads and files

- `upload` sends `FormData` with `XMLHttpRequest` so that a progress bar can be shown, with the same session handling.
- `raw` returns the `Response` for a file. Invoices, credit notes and quotations are fetched as a PDF with the session, turned into a `blob:` address by `pdfBlob`, and shown in the panel's PDF viewer; the browser never opens an API address directly.
- Sheets (CSV, Excel) are exported as files and imported with a preview step first ([catalogue import and export](../features/catalogue-import-export.md)).

## Pagination

The API has two list forms and the panel shows each as it is: numbered pages (`PageResult`, with `Pagination`) and cursors (`CursorResult`, with `LoadMore`). Several lists have a `count` endpoint asked beside the list. Limits are the API's.

## Limits to know

- The API allows a number of requests per minute; a `429` is retried for reads and shown as "too many requests" for writes.
- The panel has only ever been built and tested against the mock API for some newer calls; each feature document says so where it applies. The mock is described in [mock API](../development/mock-api.md).
