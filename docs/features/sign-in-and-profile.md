# Sign-in and profile

**Status:** Implemented
**API reference:** section 1 (authentication) of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: none copied to `reference/backend/`

The screens an admin meets before and around the panel: signing in with email, password and the code of an authenticator app; setting the authenticator up at the first sign-in; choosing an own password when one was set by someone else; signing in again over the page when a session ends; and the profile page with password, two-factor and sessions.

This document describes the screens. How the session works (cookies, refresh, the events that end it, the route gate) is in [authentication](../security/authentication.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/sign-in` | `src/app/(auth)/sign-in/page.tsx` | `SignInView` (`src/features/auth/sign-in-view.tsx`) with `SignInFlow` | The sign-in in two steps. Takes `?returnTo=`. |
| `/change-password` | `src/app/(auth)/change-password/page.tsx` | `ChangePasswordView` (`src/features/auth/change-password-view.tsx`) | The forced password change. |
| `/profile` | `src/app/(panel)/profile/page.tsx` | `ProfileView` (`src/features/profile/profile-view.tsx`) | The signed-in admin: account, role, password, two-factor, sessions. |
| over any panel page | none | `ReauthDialog` in `src/components/shell/app-shell.tsx` | "Sign in again" when the session ended while working. |

The two `(auth)` pages share `src/app/(auth)/layout.tsx`: the logo, a card of glass (`glass-panel edge-brand`) with the form, the line "Radhe Foods back office. For the shop team only.", and from `lg` on a decorative band of deep leaf green (`hero-band`, `aria-hidden`) with the feather and three steps "Keep stock", "Sell", "Deliver". The profile is reached from the account menu ("Profile and security"): the card at the foot of the sidebar on wide screens, the avatar in the top bar below `lg` (`src/components/shell/account-menu.tsx`). It is not an entry of the navigation.

## Permissions

None. Every signed-in admin can open the profile and change their own password. The sign-in pages are open to anyone.

Two links on the profile depend on the Team permissions: with `admin_users.read` the words "Team page" are a link; with `admin_users.manage` the text adds "Your role includes that permission: you can reset your own there."

## What an admin can do

### Sign in

`SignInFlow` (`src/features/auth/sign-in-flow.tsx`) has two steps.

**Step 1, email and password.** Title "Sign in", "With your email, your password and the code of your authenticator app." Fields Email and Password (with a show/hide button), button "Continue". The panel checks the schema, then calls `api.auth.login`. The answer decides the next screen:

| Answer of the API | Next |
| ----------------- | ---- |
| `authenticated` | Signed in. |
| `mfa_required` | Step 2 with the `mfaToken` of this attempt. |
| `mfa_setup_required` | The panel asks `api.auth.mfaSetup` for the secret and shows step 2 with the setup guide. |
| an error | The sentence for the error in a red notice; the password is cleared and focused. |

**Step 2, authenticator code.** Field "Authenticator code": six digits, large, centred, in `font-mono`, with `autoComplete="one-time-code"` and a numeric keyboard on a phone. Spaces typed between the digits are ignored. When six digits are in the field the form submits by itself; the button "Sign in" does the same. "Start again" goes back to step 1.

| Error at step 2 | What happens |
| --------------- | ------------ |
| `ADMIN_MFA_TOKEN_INVALID` (the attempt took too long) | Back to step 1 with the sentence in a gold notice. |
| `ADMIN_ACCOUNT_LOCKED`, `ADMIN_ACCOUNT_DISABLED` | Back to step 1 with the sentence. |
| `ADMIN_MFA_SETUP_REQUIRED` | The setup guide is loaded and shown. |
| any other (a wrong code) | The sentence in a red notice; the field is emptied and focused. |

After signing in, `SignInView` goes to `/change-password` when the account must change its password, otherwise to `returnTo`. `safeReturnTo` (`src/lib/routes.ts`) accepts only an address inside the panel; anything else leads to the start page.

While the panel asks the API who is signed in, the page shows "Checking your session". When the API cannot be reached it shows "The API could not be reached" with "Try again".

### First-time setup of the authenticator

When the account has no authenticator, step 2 starts with `SetupGuide`:

| Part | Content |
| ---- | ------- |
| Explanation | "Every admin signs in with a second step. Scan the code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy), then enter the six digits it shows." |
| QR code | `QRCodeSVG` from `qrcode.react` with the `otpauthUrl` of the API, 148 px, on white (`bg-paper`) in both themes. |
| The key as text | "Cannot scan? Enter this key:", the secret in groups of four, and "Copy the key". |
| Notice "Keep a way back in" | There are no recovery codes; another admin with the Team permission removes the authenticator if the phone is lost; add the key to a second device or a password manager now. |

The field is then labelled "First code from the app" and the button "Activate and sign in". Entering the first code activates the authenticator and signs in (`api.auth.mfaVerify`).

### Forced password change

An admin whose password was set by someone else (a new account, or after a reset) is sent to `/change-password` by `PanelGate` and can open nothing else until it is done.

1. Title "Set your own password": "Your password was set by another admin. Choose one only you know before anything else. Other devices are signed out."
2. `ChangePasswordForm` (`src/features/auth/change-password-form.tsx`): Current password, New password (hint "At least 12 characters. A long sentence is better than a short puzzle."), New password again. Button "Set password and continue".
3. On success the panel asks the API again who is signed in, shows the toast "Password changed" and goes to the start page.
4. "Sign out instead" ends the session.

Opened by an admin who does not have to change the password, the same page reads "Change your password" with the button "Change password". Without a session, or when the session ends on this page, it goes to `/sign-in`.

### Sign in again when a session ends

When the API reports that the session ended while the admin is working, the page stays as it is, with its half-filled forms, and `ReauthDialog` opens over it. It cannot be closed: no close button, Esc and clicks outside do nothing. The global search does not open over it.

| Reason | Text of the dialog | Content |
| ------ | ------------------ | ------- |
| `expired` | "Admin sessions end after 12 hours without use, and after 72 hours in any case. What you were working on is still here." | The sign-in with the email fixed and read-only, the focus on the password; link "Sign in as someone else". |
| `revoked` | "Your session was ended: you signed out everywhere, or your account or role changed. …" | The same. |
| `disabled` | "This account was disabled. Ask another admin. …" | No sign-in; link "Back to the sign-in". |

The request is always sent with the email of the admin whose page is underneath. After signing in as the same admin the data on the page is fetched again; if another admin signed in, everything the first had loaded is discarded first (`completeSignIn` in `src/lib/auth/auth-provider.tsx`).

### The profile

`/profile`, title "Profile and security". Two columns from `xl` on.

| Card | Shows | Actions |
| ---- | ----- | ------- |
| Account | Initials, name, email; Role (name and key), Status (`StatusBadge kind="admin"`), Last sign-in, Admin since. | None: "Your name, role and status are changed by an admin with the Team permission." |
| What the role "<name>" allows | A table of every area with what it covers and a check or a dash under Read and Manage. A role with `*` says "Everything, including what is added to the panel later." An area that can only be read shows a dash under Manage, "not offered by the API". | None. |
| Password | `ChangePasswordForm`. | "Change password". Afterwards the toast "Password changed: Your other devices were signed out." The admin stays signed in here. |
| Two-factor sign-in | A badge "Set up" or "Not set up", a sentence about the state, the warning "There are no recovery codes", and three points: keep the authenticator on a second device; to move to a new phone an admin with the Team permission resets it on the Team page; a sole admin who loses the phone needs the server command `npm run reset:mfa -- <email>`. | None on this page. The reset is on the Team page (see [Team and Roles](team-and-roles.md)). |
| Sessions | "A session ends by itself after 12 hours without use, and after 72 hours in any case." | "Sign out" (this device, at once) and "Sign out everywhere" (after a danger confirmation "Sign out everywhere?", cancel label "Stay signed in"). |

A sign-out the API could not complete leaves the admin signed in and says so: a toast "You are still signed in" for this device; the error inside the confirmation for every device.

The same "Sign out" is in the account menu.

## Rules and calculations

| Field | Rule checked by the panel | Schema (`src/features/auth/schemas.ts`) |
| ----- | ------------------------- | ------ |
| Email | Required, at most 254 characters, an email address. | `credentialsSchema` |
| Password at sign-in | Required, at most 128 characters. | `credentialsSchema` |
| Code | Exactly six digits after removing spaces. | `codeSchema` |
| Current password | Required, at most 128 characters. | `changePasswordSchema` |
| New password | 12 to 128 characters (`PASSWORD_MIN`, `PASSWORD_MAX`); must differ from the current one. | `changePasswordSchema` |
| New password, again | The same as the new password. | `changePasswordSchema` |

What the API decides: whether the credentials and the code are right, when an account is locked, how long a session lasts, and which sessions a password change ends. The durations named on the screens (12 hours, 72 hours) are texts in the panel, not values read from the API.

The profile's table of access is computed in the browser from the permissions of the signed-in admin's role with `defaultCatalogue()` and `hasPermission` (`src/features/roles/matrix.ts`, `src/lib/auth/permissions.ts`): the list of areas is the panel's own (`PERMISSIONS`), not the API's.

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `POST /v1/admin/auth/login` | Step 1 | `api.auth.login` |
| `POST /v1/admin/auth/mfa/setup` (body `{ mfaToken }`) | The QR code and the key | `api.auth.mfaSetup` |
| `POST /v1/admin/auth/mfa/verify` (body `{ mfaToken, code }`) | Step 2 | `api.auth.mfaVerify` |
| `GET /v1/admin/auth/me` | Who is signed in; again after a password change | `api.auth.me` |
| `POST /v1/admin/auth/change-password` | The password form | `api.auth.changePassword` |
| `POST /v1/admin/auth/logout` | "Sign out" | `api.auth.logout` |
| `POST /v1/admin/auth/logout-all` | "Sign out everywhere" | `api.auth.logoutAll` |

All are in `src/lib/api/endpoints/auth.ts`.

No query keys: the signed-in admin lives in `AuthProvider` (`useAuth`, `useAdmin`, `useCan`), not in the query cache. Signing out clears the query cache. The password mutation is `silent`: field errors of the API go to the fields through `useSubmit`, the rest into `FormError`. The sign-in steps show `errorMessage(error)` themselves. The sentences for the codes (`ADMIN_CREDENTIALS_INVALID`, `ADMIN_ACCOUNT_LOCKED`, `ADMIN_ACCOUNT_DISABLED`, `ADMIN_MFA_TOKEN_INVALID`, `ADMIN_MFA_CODE_INVALID`, `ADMIN_MFA_SETUP_REQUIRED`, `ADMIN_PASSWORD_CHANGE_REQUIRED`) are in `src/lib/api/error-text.ts`.

## Source files

| File | Role |
| ---- | ---- |
| `src/app/(auth)/layout.tsx` | The frame of the sign-in and password pages. |
| `src/features/auth/sign-in-view.tsx` | `SignInView`: the page, the redirect after signing in. |
| `src/features/auth/sign-in-flow.tsx` | `SignInFlow` with `CredentialsStep`, `CodeStep`, `CodeInput`, `SetupGuide`; used by the page and by `ReauthDialog` (`lockedEmail`). |
| `src/features/auth/change-password-view.tsx` | `ChangePasswordView`. |
| `src/features/auth/change-password-form.tsx` | `ChangePasswordForm` (`submitLabel`, `onChanged`); used by the page and the profile. |
| `src/features/auth/schemas.ts` | `credentialsSchema`, `codeSchema`, `changePasswordSchema`, `PASSWORD_MIN`, `PASSWORD_MAX`; also the temporary password helpers of the Team page. |
| `src/features/profile/profile-view.tsx` | `ProfileView`, `RoleAccess`. |
| `src/features/profile/profile-view.test.tsx` | Component tests: the account and the role's access, the two-factor explanation, the password change, both sign-outs. |
| `src/components/shell/app-shell.tsx` | `PanelGate` (redirects, the splash) and `ReauthDialog`. |
| `src/components/shell/account-menu.tsx` | The account menu with "Profile and security", the theme and "Sign out"; shown by the sidebar and, below `lg`, by the top bar. |
| `src/lib/auth/auth-provider.tsx` | `AuthProvider`, `AuthState`, `completeSignIn`, `signOut`, `signOutEverywhere`, `reload`. |
| `src/lib/routes.ts` | `routes.signIn`, `routes.changePassword`, `routes.profile`, `safeReturnTo`. |
| `e2e/auth.spec.ts` | Browser tests: password then code, coming back to the page asked for, a wrong password, a wrong code, the lock after five wrong passwords, a new admin setting up the authenticator and then a password, a session that ended asking for a sign-in over the page and keeping the form, signing out. |
| `e2e/accessibility.spec.ts` | Runs axe on both steps of the sign-in and on `/profile`. |

The mock API signs in with `owner@radhefoods.de` / `radhe-owner-2026` and the code `000000`; more accounts, among them one that must set up the authenticator and change the password, are in `mocks/seed.ts` (`CONTRIBUTING.md`, "The mock API").

## Not built, limits and known gaps

- No "forgot password" on the sign-in. A password is reset by an admin with the Team permission.
- No recovery codes and no self-service change of the authenticator, by decision; the profile explains the way (`DECISIONS.md`, "What the API cannot do", and the open item about a sole super admin).
- No list of the admin's sessions or devices: only "this device" and "every device".
- The admin cannot change their own name or email on the profile.
- The `/change-password` screen has no sign-in of its own to open over it: a session that ends there goes back to `/sign-in`.
- There is no component test file under `src/features/auth/`; the sign-in screens are covered by `e2e/auth.spec.ts` only.
