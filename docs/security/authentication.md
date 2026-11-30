# Authentication and sessions

How an admin signs in and how the panel keeps, renews and ends the session. The screens are described in [sign-in and profile](../features/sign-in-and-profile.md); the contract is sections 0.4 and 1 of the [API reference](../api/admin-api-reference.md).

## What the panel holds

Nothing secret. The session is two cookies set by the API (an access cookie and a rotating refresh cookie, `HttpOnly`); the browser sends them with every call (`credentials: "include"`). The panel cannot read them, stores no token, and has no secrets of its own. This is why the panel and the API must share a parent domain in production (`admin.<domain>`, `api.<domain>`, `COOKIE_DOMAIN=.<domain>`) and why the API's `CORS_ORIGINS` must name the panel.

Two things are kept in `localStorage`, neither of them a credential: the theme, and `rf.admin.refreshed-at`, the time of the last successful refresh, which lets tabs avoid refreshing twice.

## Signing in

The steps are the API's (`src/lib/api/endpoints/auth.ts`, `src/features/auth`):

1. Email and password.
2. The code of the authenticator app. Every admin has two-factor authentication; there is no way to switch it off in the panel.
3. On a first sign-in: the authenticator setup with a QR code, then the forced password change (`/change-password`).

A locked account answers `ADMIN_ACCOUNT_LOCKED` with the seconds to wait; the panel shows the minutes. After the sign-in `AuthProvider.completeSignIn` stores the admin with the role and its permissions.

## The states of a session

`AuthProvider` (`src/lib/auth/auth-provider.tsx`) asks `GET /v1/admin/auth/me` when the panel opens.

| State             | Meaning                                                      | What the admin sees (`PanelGate`, `src/components/shell/app-shell.tsx`) |
| ----------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `loading`         | Asking the API.                                              | "Opening the panel…"                                                    |
| `unreachable`     | The API could not be reached; nobody knows.                  | "The API could not be reached" with Try again. Not a sign-out.          |
| `signedOut`       | No session.                                                  | A redirect to `/sign-in?returnTo=<the address>`.                        |
| `authenticated`   | Signed in.                                                   | The panel. With `mustChangePassword`, a redirect to `/change-password`. |
| `expired`         | The session ended while the admin was working.               | The page stays as it is, with its unsaved form, and a sign-in dialog opens over it (`ReauthDialog`). |

## Renewal

In `src/lib/api/session.ts`:

- A call answered `401 AUTH_TOKEN_INVALID` triggers one `POST /v1/admin/auth/refresh`, then the call is repeated once.
- Refresh tokens rotate, and a refresh that loses the rotation is answered with cleared cookies. So refreshes never run side by side: calls of one tab share one promise; tabs of one browser take turns through the Web Locks API (`rf.admin.refresh`); a tab that waited checks the stamp and does not refresh again.
- A network failure during a refresh does not end the session: the call fails, the session may well be alive.

## How a session ends

| Cause                                                   | Signal from the API                         | Result                         |
| ------------------------------------------------------- | ------------------------------------------- | ------------------------------ |
| The refresh is refused                                  | `AUTH_REFRESH_INVALID`                      | `expired`, reason "expired"    |
| The session was revoked (signed out everywhere, a reset) | `AUTH_SESSION_REVOKED`                     | `expired`, reason "revoked"    |
| The account was disabled                                | `ADMIN_ACCOUNT_DISABLED`                    | `expired`, reason "disabled"   |
| The admin signs out                                     | `POST /v1/admin/auth/logout`                | `signedOut`, cache cleared     |
| The admin signs out everywhere                          | `POST /v1/admin/auth/logout-all`            | `signedOut`, cache cleared     |

A sign-out whose request failed has signed nobody out (the cookies are the API's to clear): the panel stays as it is and says so. "Nobody is signed in here" counts as success for a plain sign-out, not for "everywhere".

After a new sign-in over an expired session: the same admin keeps the page and everything is refetched; a different admin gets an empty cache, so that nobody sees what the one before had loaded.

## Other signals

- `ADMIN_PASSWORD_CHANGE_REQUIRED` on any call: the admin is marked as having to change the password and is sent to `/change-password`.
- `ADMIN_PERMISSION_DENIED` on any call: the role may have been edited, so the panel asks `me` again and the interface follows the new permissions ([permissions](permissions.md)).

## What an admin cannot do alone

An admin who loses the authenticator can only be helped by another admin with `admin_users.manage` (reset in [team and roles](../features/team-and-roles.md)). Hence the open item in [`DECISIONS.md`](../../DECISIONS.md): create a second super admin before the first real use.

## Source files

| File                                   | Role                                                   |
| -------------------------------------- | ------------------------------------------------------ |
| `src/lib/api/session.ts`, `session.test.ts` | Refresh and retry, the cross-tab lock, the events. |
| `src/lib/api/endpoints/auth.ts`        | Sign-in, authenticator, refresh, sign-out, `me`, password. |
| `src/lib/auth/auth-provider.tsx`       | The states, `can`, sign-out.                           |
| `src/components/shell/app-shell.tsx`   | `PanelGate`.                                           |
| `src/features/auth/`                   | The screens and the dialog over the page.              |
| `e2e/auth.spec.ts`                     | Sign-in, first-time setup, lockout, a session that ends while a form is open. |
