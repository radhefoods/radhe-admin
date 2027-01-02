# Radhe Foods – Admin API Documentation

For the Next.js Admin Panel. Generated from the implemented NestJS backend (`radhe-api`); every route, field, status and error below exists in the code as of 2026-10-16. Customer-facing APIs are documented separately in [store-api.md](store-api.md).

**What the admin panel manages:** the catalogue (categories, products with their pack sizes, prices and stock per pack size, images), orders and their way to the customer (processing, dispatch with tracking, delivery, corrections, cancellations), returns, payments (invoices and credit notes, refunds), customers, notifications to customers, announcements, settings, legal texts, admin users and roles.

**How the shop sells:** a customer puts products in the cart and pays at checkout through Stripe (cards, Apple Pay, Google Pay, PayPal or Klarna, as far as they are switched on at Stripe). The payment confirms the order: the stock is taken, the money is captured, the invoice is issued and the customer gets the confirmation with the PDF. The admin then prepares, dispatches and delivers the order. Nothing is reserved before the payment, no order is confirmed by hand, and every refund is a decision of the admin.

## Contents

0. Conventions (base URL, responses, errors, auth, cookies, permissions, pagination, formats)
1. Admin authentication (login with two-factor)
2. Admin users
3. Roles and permissions (RBAC)
4. Customers
5. Settings
6. Legal texts
7. Categories
8. Products, stock and images (8.2: CSV import and Excel export of the catalogue)
9. Orders
10. Returns
11. Payments and refunds
12. Invoices and credit notes
13. Notifications
14. Announcements ("Notify customers")
15. Attention overview (start page)
16. Jobs endpoint and Stripe webhook (server-side, not for the panel UI)
17. Reference: enums, state machines, permission matrix, error codes
18. What depends on the server configuration
19. Notes for the panel
20. Homepage banners (hero carousel)
21. Analytics (the second tab of the start page)
22. FAQ
23. Blog
24. Wholesale quotations (B2B)
25. Wholesale catalogue (B2B)
26. Discount codes (retail shop)
27. Referrals
28. Order reviews
29. Problem reports
30. Points and rewards (loyalty coins)
31. Supplier file: import, stock and calculated prices
32. Costs and profit of an order
33. Fulfilment & Returns tracker
34. Box-based shipping (rules, calculator)
35. Back-in-stock emails (rules, demand, requests, "notify now")
36. Trustpilot (removed on 2026-12-28)
37. Email testing (temporary: any email of the shop to an address of your own, in one of 21 designs)
38. Search synonyms (the names the search of the shop treats as one)
39. Automatic discounts (prices reduced by brand and category, without a code)
40. Billing and accounting
41. Newsletter (subscribers without an account, the switch of the sign-up)
42. Homepage management (sections of products, categories and brands, their order, the switch of the page, the preview)
43. Withdrawal declarations (the declarations of an order, the ones without an order, linking by hand)
44. Email composer (emails an admin writes, senders and signature, the history)
45. Billing address of an order (the shipping and the billing address in the order and the invoice)

Added on 2026-11-01 ([customer-accounts.md](../features/customer-accounts.md) has the long version): guest orders and deleted accounts (sections 4 and 9), referrals (27), reviews (28), problem reports (29), the attention overview with reports and reviews (15), `issueWindowDays` in the return policy (5), the permissions `reviews.read` and `reviews.manage`.

---

## 0. Conventions

### 0.1 Base URL and versioning

- Admin routes are under `/v1/admin/...`. Health: `/health` (no version). Interactive OpenAPI docs: `<API>/docs` (development only), JSON at `<API>/docs/openapi.json`.
- Local development: `http://localhost:3000`; production: the API domain (for example `https://api.radhefoods.de`).

### 0.2 Requests and responses

- JSON bodies (`Content-Type: application/json`), except image uploads (`multipart/form-data`).
- Validation is strict: **unknown fields are rejected** (`400 VALIDATION_FAILED`, "property X should not exist"). Strings are trimmed; an empty optional string counts as not provided. `null` is only accepted where documented (it clears the field: `description` of a role, `note` of a legal text, `parentId` and `richDescription` (and its `en` and `de`) of a category, `salePrice`, `discountPercent`, `lowStockThreshold`, `shippingWeight` and `gtin` of a pack size, `brand` and `maxOrderQuantity` of a product, `trackingNumber` of an order).
- No response envelope: each endpoint returns the documented object (`{ product }`, `{ items, page, … }`, …). `204` = empty body.
- Optional header `X-Request-Id` (8–64 chars `[A-Za-z0-9_-]`); every response carries `x-request-id`. Show it on unexpected errors.
- `POST` answers `201` when something was created, `200` otherwise (documented per endpoint).

### 0.3 Error format

```json
{
  "error": {
    "code": "ADMIN_PERMISSION_DENIED",
    "message": "You do not have permission to do this.",
    "details": { "required": ["orders.manage"] }
  },
  "requestId": "3f0c1a2e-8b1d-4c2e-9f3a-1b2c3d4e5f60"
}
```

- `code` is stable; `message` is English for developers. `details` only for some codes (documented per endpoint). For `VALIDATION_FAILED`: `[{ "field": "tiers.0.fee", "problems": ["fee must not be less than 0"] }]`.
- Common codes on every admin route: `401 AUTH_TOKEN_INVALID` (no or expired access token), `401 AUTH_SESSION_REVOKED` (session ended: signed out elsewhere, role changed, password reset…), `403 ADMIN_ACCOUNT_DISABLED`, `403 ADMIN_PASSWORD_CHANGE_REQUIRED` (see 1.9), `403 ADMIN_PERMISSION_DENIED` (`details.required`), `403 ORIGIN_NOT_ALLOWED` (mutation from an unknown origin), `400 VALIDATION_FAILED` (also for a malformed `:id`: "The id in the URL is not valid."), `429 RATE_LIMITED`, `404 NOT_FOUND` (unknown route), `500 INTERNAL_ERROR`.
- Guards run before validation: an auth/permission error comes before a validation error.

### 0.4 Authentication and cookies

Cookie based, like the shop, with separate admin cookies:

| Cookie | Purpose | Path | Lifetime |
| ------ | ------- | ---- | -------- |
| `rf_admin_access` | Access token (JWT), sent with every request | `/` | 15 minutes |
| `rf_admin_refresh` | Refresh token, sent **only** to `/v1/admin/auth/*` | `/v1/admin/auth` | 12 hours, extended on every refresh, at most 72 hours in total |

Attributes: `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Domain` = the configured cookie domain. Tokens are never returned in a body. The guards also accept `Authorization: Bearer <access token>` (useful when a Next.js server component forwards the cookie value).

**What the Next.js admin app must do**

1. `fetch(url, { credentials: 'include' })` on every call; host the panel on an origin in the API's `CORS_ORIGINS` (dev: `http://localhost:3002`).
2. On `401 AUTH_TOKEN_INVALID`: `POST /v1/admin/auth/refresh` once, retry; on `401 AUTH_REFRESH_INVALID` show login. On `401 AUTH_SESSION_REVOKED` show login (no refresh will help).
3. Unlike the customer guard, the admin guard checks the session in the database on **every** request, so sign-out, role changes and account changes take effect immediately.
4. After login, read `admin.permissions` (section 1) and hide what the admin may not do; the API enforces it anyway.
5. Rate limits: 120 requests per minute per IP overall; 10 per minute on login/MFA/change-password, 30 on refresh.

### 0.5 Permissions (RBAC)

Every admin route requires a permission string (listed per endpoint). An admin's role grants a list of permissions; `*` grants everything, `orders.*` grants every `orders.` permission. `read` and `manage` are independent: `orders.manage` does **not** imply `orders.read` — give both. The system role `super_admin` (`["*"]`) always exists and cannot be edited. The full list: `GET /v1/admin/roles/permissions`.

### 0.6 Locale

Admin endpoints return **both** languages for translated fields (`{ "en": "...", "de": "..." }`, `de` may be absent or `null`) so they can be edited; labels such as pack-size labels are English. There is no `locale` parameter on admin routes.

### 0.7 Data formats

| Kind | Representation |
| ---- | -------------- |
| IDs | 24-hex ObjectId strings. |
| Human numbers | Orders `RF-1084`, returns `RF-1084-R1`, refunds `RF-1084-RF1`, invoices `INV-2026-000123`, credit notes `CN-2026-000007`, SKUs `RF-00042`. |
| Money | Integer **cents**, EUR, VAT included. `vatRate` in hundredths of a percent (`700` = 7 %). |
| Date-times | ISO 8601 UTC strings. Inputs accept ISO strings. |
| Images | Absolute `https` WebP URLs in three sizes (section 8.1). |

### 0.8 Pagination

- **Page/limit** (products): `?page=1&limit=24` → `{ items, page, limit, total, totalPages }` (`page` 1–500, `limit` 1–100).
- **Cursor** (customers, orders, returns, refunds, invoices, notifications, announcements, stock movements): `?limit=25&cursor=<nextCursor>` → `{ items, nextCursor }`, newest first, `nextCursor: null` on the last page (`limit` 1–100, default 25). The cursor is an opaque string: pass it back unchanged, with the same filters and the same `sort`; a cursor of another sort answers `400 VALIDATION_FAILED`.
- **Sorting** (customers, orders, returns, refunds, notifications; stock movements by `createdAt` only): `?sort=<field>:<asc|desc>`, default `createdAt:desc`. The fields are listed per endpoint; an unknown field answers `400 VALIDATION_FAILED` with the allowed names in `details`.
- **Counting** (customers, orders, returns, refunds, notifications): `GET …/count` with the same filters as the list answers `{ "total": 42 }`. `limit`, `cursor` and `sort` are ignored. A list answer carries no `total`: call `/count` once when the number is shown.
- Small lists (admin users, roles, categories, legal texts) are returned whole.

### 0.9 Names next to ids

Wherever a record carries the id of an admin or a customer, the answer carries the person as well, looked up when the answer is built:

- next to `adminId`: `"admin": { "id", "name" } | null` (histories of orders, returns and refunds; adjustments and cancellations of orders; stock movements);
- next to `createdBy` / `cancelledBy` of an announcement and `createdBy` of a refund: the same object under `createdByAdmin`, `cancelledByAdmin`;
- next to `customerId` of a return, a refund or a notification: `"customer": { "id", "name": "Priya Shah" | null, "email" } | null`; the `customer` of an order summary carries `name` as well.

`null` when there is no id, or no person with that id any more. The names come without a permission of their own: an admin who may read orders sees who handled them.

---

## 1. Admin authentication

Email + password, then a 6-digit code from an authenticator app (TOTP, RFC 6238). Two-factor is **required** for every admin (`ADMIN_MFA_REQUIRED=true`): an admin without an authenticator is asked to enrol at first login.

### 1.1 The admin object (`admin` in login/me answers)

```json
{
  "id": "66f1a2b3c4d5e6f7a8b9c0f3",
  "email": "admin@radhefoods.de",
  "name": "Owner",
  "status": "active",
  "roleId": "66f1a2b3c4d5e6f7a8b9c0a1",
  "role": { "key": "super_admin", "name": "Super Admin", "permissions": ["*"] },
  "mfaEnabled": true,
  "mustChangePassword": false,
  "lastLoginAt": "2026-09-20T08:00:00.000Z",
  "createdAt": "2026-09-01T10:00:00.000Z",
  "updatedAt": "2026-09-20T08:00:00.000Z"
}
```

`role` is included by login, MFA verify, refresh, `me`, and the admin-user list/detail; it is **absent** in the answers of create/update admin user.

### `POST /v1/admin/auth/login`

**Purpose:** Step 1 of the login.

**Authentication:** none. Rate limit 10 per minute.

**Request Body:**

```json
{ "email": "admin@radhefoods.de", "password": "…" }
```

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `email` | string | yes | email, ≤254 |
| `password` | string | yes | 1–128 |

**Success Response (200)**, one of three:

```json
{ "status": "mfa_required", "mfaToken": "<jwt, 10 minutes>" }
```

```json
{ "status": "mfa_setup_required", "mfaToken": "<jwt, 10 minutes>" }
```

```json
{ "status": "authenticated", "admin": { "…admin object…": "" }, "accessTokenExpiresInSeconds": 900 }
```

`authenticated` directly (cookies set) only happens when two-factor is switched off on the server; with the required setting the answer is always one of the first two.

**Possible Errors:**

- `401 ADMIN_CREDENTIALS_INVALID` – unknown email or wrong password (5 wrong attempts lock the account for 15 minutes).
- `429 ADMIN_ACCOUNT_LOCKED` – `details: { retryAfterSeconds }`.
- `403 ADMIN_ACCOUNT_DISABLED`.
- `400 VALIDATION_FAILED`, `429 RATE_LIMITED`.

### `POST /v1/admin/auth/mfa/setup`

**Purpose:** Enrolment: get the secret for the authenticator app (after `mfa_setup_required`). Show `otpauthUrl` as a QR code and `secret` as text.

**Authentication:** none (the `mfaToken` is the key). Rate limit 10 per minute.

**Request Body:** `{ "mfaToken": "…" }`

**Success Response (200):**

```json
{
  "secret": "JBSWY3DPEHPK3PXP…",
  "otpauthUrl": "otpauth://totp/Radhe%20Foods%20Admin:admin%40radhefoods.de?secret=…&issuer=Radhe+Foods+Admin&algorithm=SHA1&digits=6&period=30"
}
```

**Possible Errors:** `401 ADMIN_MFA_TOKEN_INVALID` (expired/invalid token, or two-factor already set up).

### `POST /v1/admin/auth/mfa/verify`

**Purpose:** Step 2: the authenticator code. Completes the login (and, after `mfa/setup`, activates the authenticator).

**Authentication:** none (`mfaToken`). Rate limit 10 per minute.

**Request Body:**

```json
{ "mfaToken": "…", "code": "123456" }
```

`code`: exactly 6 digits (current code; the previous/next 30-second step is accepted, a code cannot be reused).

**Success Response (200)** + cookies set:

```json
{ "status": "authenticated", "admin": { "…admin object…": "" }, "accessTokenExpiresInSeconds": 900 }
```

**Possible Errors:**

- `401 ADMIN_MFA_TOKEN_INVALID` – token expired (10 minutes) or invalid: start again at login.
- `401 ADMIN_MFA_CODE_INVALID` – wrong or reused code (counts towards the lockout).
- `400 ADMIN_MFA_SETUP_REQUIRED` – no secret pending/active for this token: call `mfa/setup` first.
- `429 ADMIN_ACCOUNT_LOCKED`, `403 ADMIN_ACCOUNT_DISABLED`.

### `POST /v1/admin/auth/refresh`

**Purpose:** New access cookie with the refresh cookie (rotated).

**Authentication:** `rf_admin_refresh` cookie. No body. Rate limit 30 per minute.

**Success Response (200):** `{ "admin": { …admin object… }, "accessTokenExpiresInSeconds": 900 }` (no `status` field).

**Possible Errors (cookies cleared):** `401 AUTH_REFRESH_INVALID`, `403 ADMIN_ACCOUNT_DISABLED`.

### `POST /v1/admin/auth/logout`

**Purpose:** Sign out on this device; cookies cleared. **Authentication:** none required. **Success Response:** `204`.

### `POST /v1/admin/auth/logout-all`

**Purpose:** Sign out everywhere. **Authentication:** any signed-in admin (allowed while a password change is pending). **Success Response:** `204`.

### `GET /v1/admin/auth/me`

**Purpose:** The signed-in admin with role and permissions. Call on app start.

**Authentication:** any signed-in admin (allowed while a password change is pending).

**Success Response (200):** `{ "admin": { …admin object with role… } }`

### `POST /v1/admin/auth/change-password`

**Purpose:** Change own password. Signs out all **other** devices. Clears `mustChangePassword`.

**Authentication:** any signed-in admin (allowed while a password change is pending). Rate limit 10 per minute.

**Request Body:**

```json
{ "currentPassword": "…", "newPassword": "…" }
```

`newPassword`: 12–128 characters, must differ from the current one.

**Success Response:** `204`.

**Possible Errors:** `401 ADMIN_CREDENTIALS_INVALID` (wrong current password; counts towards the lockout), `400 VALIDATION_FAILED`.

### 1.9 Forced password change

New admins and admins whose password was reset get a temporary password and `mustChangePassword: true`. Login works, but every admin route except `GET /v1/admin/auth/me`, `POST /v1/admin/auth/change-password` and `POST /v1/admin/auth/logout-all` answers `403 ADMIN_PASSWORD_CHANGE_REQUIRED`. The panel should route such an admin straight to the change-password screen.

### 1.10 Login flow for the panel

1. `login` → on `mfa_required` ask for the code → `mfa/verify`. On `mfa_setup_required` → `mfa/setup` → show QR → ask for the first code → `mfa/verify`.
2. Store `admin` (permissions) in app state; if `mustChangePassword`, go to the change-password screen.
3. On app load `GET /v1/admin/auth/me`; `401` = signed out.

---

## 2. Admin users

Accounts of the people who use the panel. Creating one sets a temporary password that must be changed at first login.

### `GET /v1/admin/admin-users`

**Purpose:** All admin users, newest first (max 200, no pagination).

**Permission:** `admin_users.read`.

**Success Response (200):** `{ "items": [ { …admin object with role… } ] }`

### `POST /v1/admin/admin-users`

**Purpose:** Create an admin user with a temporary password.

**Permission:** `admin_users.manage`.

**Request Body:**

```json
{ "email": "colleague@radhefoods.de", "name": "Colleague", "temporaryPassword": "temporary-pass-123", "roleId": "66f1a2b3c4d5e6f7a8b9c0a1" }
```

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `email` | string | yes | email, ≤254 |
| `name` | string | yes | 1–120 |
| `temporaryPassword` | string | yes | 12–128; must be changed at first login |
| `roleId` | ObjectId | yes | |
| `sendInvitation` | boolean | no | default `true`: the new admin is emailed the temporary password and the link to the panel (`ADMIN_URL` of the server); `false` when the inviting admin hands it over in person |

**Success Response (201):** `{ "admin": { …admin object without role, "mustChangePassword": true… }, "invitationSent": true | false }`. `invitationSent` is `false` when `sendInvitation` was `false` or the email could not be sent; the account exists either way.

**Possible Errors:** `404 ROLE_NOT_FOUND`, `409 ADMIN_EMAIL_TAKEN`, `400 VALIDATION_FAILED`.

### `GET /v1/admin/admin-users/{id}`

**Permission:** `admin_users.read`. **Success Response (200):** `{ "admin": { …with role… } }`. **Possible Errors:** `404 ADMIN_NOT_FOUND`.

### `PATCH /v1/admin/admin-users/{id}`

**Purpose:** Change name, role or status. A changed role or status signs the admin out everywhere.

**Permission:** `admin_users.manage`.

**Request Body:** `{ "name"?: string (1–120), "roleId"?: ObjectId, "status"?: "active" | "disabled" }`

**Success Response (200):** `{ "admin": { …without role… } }`

**Possible Errors:**

- `403 ADMIN_SELF_MODIFICATION` – changing one's own role or status.
- `409 ADMIN_SELF_MODIFICATION` – would leave no active super admin.
- `404 ADMIN_NOT_FOUND`, `404 ROLE_NOT_FOUND`.

### `POST /v1/admin/admin-users/{id}/reset-password`

**Purpose:** Set a temporary password (12–128), force a change at next login, unlock the account and sign the admin out everywhere.

**Permission:** `admin_users.manage`. **Request Body:** `{ "temporaryPassword": "…" }`. **Success Response:** `204`. **Possible Errors:** `404 ADMIN_NOT_FOUND`.

### `POST /v1/admin/admin-users/{id}/reset-mfa`

**Purpose:** Remove the authenticator of an admin who lost it (they enrol again at next login); signs them out everywhere.

**Permission:** `admin_users.manage`. **Success Response:** `204`. **Possible Errors:** `404 ADMIN_NOT_FOUND`.

**Nobody gives out more than they hold.** Creating an admin, changing an admin's role or status, `reset-password` and `reset-mfa` answer `403 ADMIN_PERMISSION_DENIED` with `details: { missing: [...] }` when the role involved (the one handed out, or the one the target account has) contains permissions the acting admin does not hold. Creating or changing a role answers the same when a permission is added that the acting admin does not hold (removing permissions is always possible). A super admin (`*`) is never refused. The panel can hide roles the signed-in admin cannot assign by comparing with `me.permissions`.

**A sole owner who lost the authenticator** has nobody left to call this route. On the server: `npm run reset:mfa -- owner@radhefoods.de` removes the authenticator of that admin and ends every session; the owner signs in with the password and enrols again. The panel shows this as the way out when the only admin with `admin_users.manage` is locked out.

---

## 3. Roles and permissions (RBAC)

**Role object:**

```json
{
  "id": "66f1a2b3c4d5e6f7a8b9c0a1",
  "key": "order_manager",
  "name": "Order manager",
  "description": null,
  "permissions": ["orders.read", "orders.manage"],
  "isSystem": false,
  "createdAt": "2026-09-01T10:00:00.000Z",
  "updatedAt": "2026-09-01T10:00:00.000Z"
}
```

### `GET /v1/admin/roles`

**Permission:** `roles.read`. **Success Response (200):** `{ "items": [ …roles sorted by key… ] }`

### `GET /v1/admin/roles/permissions`

**Purpose:** Every permission a role can contain (for the role editor).

**Permission:** `roles.read`.

**Success Response (200):**

```json
{ "items": ["admin_users.read", "admin_users.manage", "roles.read", "roles.manage", "customers.read", "customers.manage", "catalog.read", "catalog.manage", "orders.read", "orders.manage", "settings.read", "settings.manage", "legal.read", "legal.manage", "payments.read", "payments.manage", "notifications.read", "notifications.manage"] }
```

A role may also contain `*` or `<resource>.*` (e.g. `orders.*`); these are accepted by create/update although not listed here.

### `POST /v1/admin/roles`

**Permission:** `roles.manage`.

**Request Body:**

```json
{ "key": "order_manager", "name": "Order manager", "description": "Handles orders and returns", "permissions": ["orders.read", "orders.manage"] }
```

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `key` | string | yes | `^[a-z][a-z0-9_]{2,40}$`, unique |
| `name` | string | yes | 1–80 |
| `description` | string | no | ≤300 |
| `permissions` | string[] | yes | ≤200 entries; known permissions, `*`, or `<resource>.*` |

**Success Response (201):** `{ "role": { … } }`

**Possible Errors:** `400 ROLE_PERMISSION_UNKNOWN` (`details: { unknown: [...] }`), `409 ROLE_KEY_TAKEN`.

### `PATCH /v1/admin/roles/{id}`

**Permission:** `roles.manage`. **Request Body:** `{ "name"?, "description"?: string | null, "permissions"? }`. `description: null` removes the description. **Success Response (200):** `{ "role": { … } }`.

A change of `permissions` applies to the very next request of every admin with the role: the guard reads the session and the role on each request, nobody is signed out and nobody has to sign in again. (Giving an admin another role, or disabling the account, does end their sessions: `PATCH /v1/admin/admin-users/{id}`.)

**Possible Errors:** `404 ROLE_NOT_FOUND`, `403 ROLE_IS_SYSTEM` (`super_admin` cannot be edited), `400 ROLE_PERMISSION_UNKNOWN`.

### `DELETE /v1/admin/roles/{id}`

**Permission:** `roles.manage`. **Success Response:** `204`. **Possible Errors:** `404 ROLE_NOT_FOUND`, `403 ROLE_IS_SYSTEM`, `409 ROLE_IN_USE` (still assigned to an admin).

---

## 4. Customers

Read customer accounts and block or unblock them. A blocked customer cannot sign in and cannot check out (`403 CUSTOMER_BLOCKED`).

### 4.1 The admin customer object

```json
{
  "id": "66f1a2b3c4d5e6f7a8b9c0d1",
  "email": "anna@example.com",
  "firstName": "Anna",
  "lastName": "Schmidt",
  "phone": "+4915112345678",
  "locale": "de",
  "communication": {
    "whatsappNumber": "+4915112345678",
    "whatsappOptIn": true,
    "whatsappOptInAt": "2026-09-30T12:00:00.000Z",
    "marketingOptIn": false,
    "marketingOptInAt": null,
    "marketingOptOutAt": null
  },
  "createdAt": "2026-09-01T10:00:00.000Z",
  "status": "active",
  "blockedReason": null,
  "blockedAt": null,
  "lastLoginAt": "2026-09-20T08:00:00.000Z",
  "updatedAt": "2026-09-20T08:00:00.000Z",
  "addresses": [
    { "id": "66f1…", "firstName": "Anna", "lastName": "Schmidt", "company": null, "street": "Hauptstraße", "houseNumber": "12a", "additionalLine": null, "postalCode": "60311", "city": "Frankfurt am Main", "countryCode": "DE", "phone": null, "isDefault": true }
  ]
}
```

`status` ∈ `active`, `blocked`, `deleted`. Customers sign up with email and password, proven with an emailed code; the admin never sees or sets a password. `communication.whatsappNumber` falls back to `phone` when no separate number was given; `whatsappOptIn` allows messages about own orders by WhatsApp, `marketingOptIn` the news of section 14.

Since 2026-11-01 the object also carries `kind` (`registered`: signs in with a password; `guest`: ordered without an account, see section 20 of the customer documentation), `emailVerifiedAt`, `deletedAt`, `referralCode` and `referredBy`. A customer who closed the account has `status: "deleted"`, `email: "deleted:<id>"` and no personal fields: show "Deleted account". Wherever a record names its customer (`customer` on orders, returns, refunds, reports, notifications), the reference carries `deleted: true`, `name: "Deleted account"` and `email: null` for such an account.

### `GET /v1/admin/customers`

**Purpose:** Customers, newest first.

**Permission:** `customers.read`.

**Parameters (query):**

| Field | Type | Required | Description |
| ----- | ---- | -------- | ----------- |
| `status` | `active` \| `blocked` \| `deleted` | no | |
| `kind` | `registered` \| `guest` | no | |
| `email` | string, 2–254 | no | Beginning of the email address. |
| `q` | string 1–100 | no | Words of the name, the email or the phone; every word must begin a word of the customer (`schmi`, `anna@`, `4915`). |
| `sort` | `createdAt` \| `email` \| `status`, with `:asc` or `:desc` | no | Default `createdAt:desc`. |
| `limit` | int 1–100 | no | Default 25. |
| `cursor` | string | no | `nextCursor` of the previous page. |

**Success Response (200):** `{ "items": [ …admin customer objects… ], "nextCursor": "66f0…" }`

### `GET /v1/admin/customers/count`

**Permission:** `customers.read`. **Parameters:** `status`, `email`, `q` as above. **Success Response (200):** `{ "total": 148 }`.

### `GET /v1/admin/customers/{id}`

**Permission:** `customers.read`. **Success Response (200):** `{ "customer": { … } }`. **Possible Errors:** `404 CUSTOMER_NOT_FOUND`.

### `PATCH /v1/admin/customers/{id}/status`

**Purpose:** Block or unblock the account. Blocking signs the customer out everywhere and refuses sign-in and checkout.

**Permission:** `customers.manage`.

**Request Body:** `{ "status": "active" | "blocked", "reason"?: string (≤500, stored when blocking) }`

**Success Response (200):** `{ "customer": { … } }`. **Possible Errors:** `404 CUSTOMER_NOT_FOUND`, `409 CUSTOMER_DELETED` (a closed account cannot be changed).

---

## 5. Settings

The business rules the admin can change. `GET` returns all of them; each `PUT` replaces one group and answers with that group.

### `GET /v1/admin/settings`

**Permission:** `settings.read`.

**Success Response (200):** the settings below plus `"integrations": { "stripeConnected": boolean, "whatsappConfigured": boolean }` (whether the server has both Stripe keys and the WhatsApp credentials; `payments.stripeConnected` repeats the Stripe flag). The shop cannot sell while `stripeConnected` is `false` (checkout answers `503 PAYMENTS_NOT_CONFIGURED`) or while `company.missingForInvoices` is not empty (checkout answers `409 COMPANY_DETAILS_MISSING`): show both as warnings on the settings page and the start page.

```json
{
  "deliveryFee": { "tiers": [ { "minOrderValue": 0, "fee": 499 }, { "minOrderValue": 5000, "fee": 0 } ] },
  "shipping": { "enabled": false, "freeThresholdPerBox": 3900, "maxBoxWeight": 25000, "boxTareWeight": 0, "feeTiers": [ { "upTo": 2000, "fee": 699 }, { "upTo": null, "fee": 499 } ], "countries": ["DE"], "estimate": { "packagingPercent": 0, "defaultWeight": 500 }, "overweight": "own_parcel" },
  "orderPolicy": { "customerCancellation": "until_dispatched" },
  "delivery": { "defaultMethod": "radhe_delivery", "estimate": { "en": "2 to 4 working days", "de": "2 bis 4 Werktage" } },
  "returnPolicy": { "windowDays": 14 },
  "company": {
    "name": "Radhe Foods GmbH",
    "addressLines": ["Hauptstraße 1", "60311 Frankfurt am Main"],
    "email": "billing@radhefoods.de",
    "phone": "+49 69 1234567",
    "website": "https://www.radhefoods.de",
    "vatId": "DE123456789",
    "registration": "Amtsgericht Frankfurt am Main, HRB 12345",
    "logoUrl": "https://www.radhefoods.de/brand/logo-600.png",
    "invoiceFooter": "Thank you for shopping with Radhe Foods.",
    "missingForInvoices": []
  },
  "payments": { "checkoutMinutes": 60, "stripeConnected": true },
  "footer": {
    "socialLinks": [
      { "network": "instagram", "url": "https://www.instagram.com/radhefoods.de/", "isActive": true },
      { "network": "x", "url": "https://x.com/radhefoods_de", "isActive": false }
    ],
    "openingDays": { "en": "Monday to Friday", "de": "Montag bis Freitag" },
    "openingHours": { "en": "9:00 to 17:00", "de": null }
  },
  "integrations": { "stripeConnected": true, "whatsappConfigured": false }
}
```

- `company`: optional keys (`phone`, `website`, `vatId`, `taxNumber`, `registration`, `logoUrl`, `invoiceFooter`) are **absent** when unset. `missingForInvoices` lists what still blocks invoicing (`name`, `addressLines`, `email`, `vatId or taxNumber`); show a warning while it is not empty.
- Defaults on a fresh installation: fee `[{0, 0}]` (free), `until_dispatched`, `radhe_delivery` with the estimate "2 to 4 working days" / "2 bis 4 Werktage", `14` days, company `{ name: "Radhe Foods", addressLines: [], email: "" }`, `checkoutMinutes` 60.
- The shop reads the tiers, `freeFrom`, `delivery.estimate` and `returns.windowDays` from `GET /v1/store/settings` (customer API).
- `footer` (since 2026-12-20) is what the footer of the shop shows besides the company details: every social media link in display order, switched on or not, and the opening days and hours (`null`, or `{ en, de }` with `de: null` while no German text was typed). The name, email address, phone number and address of the footer are `company.name`, `company.email`, `company.phone` and `company.addressLines`. Until it is saved, `footer` holds what the website showed before: the four profiles, switched on, and "Monday to Friday" / "9:00 to 17:00" in both languages.
- `shipping` is delivery by the box (`PUT /v1/admin/settings/shipping`, section 34). Its default is the example above: the owner's first rules, switched off. While `shipping.enabled` is `false`, `deliveryFee` is what customers are charged.

### `PUT /v1/admin/settings/delivery-fee`

**Purpose:** Delivery fee tiers by value of the goods (cents, VAT included). The highest tier an order reaches applies. Placed orders keep their fee.

**Permission:** `settings.manage`.

**Request Body:** `{ "tiers": [ { "minOrderValue": 0, "fee": 499 }, { "minOrderValue": 5000, "fee": 0 } ] }` — 1–10 tiers, `minOrderValue` 0–10 000 000, `fee` 0–10 000 000; one tier must start at 0; no two tiers at the same value.

**Success Response (200):** `{ "deliveryFee": { "tiers": [ …sorted ascending… ] } }`

### `PUT /v1/admin/settings/shipping`

**Purpose:** The rules of delivery by the box (section 34, [shipping](../features/shipping/README.md)). While `enabled` is `true`, the delivery fee of a new order follows the boxes it needs: every time the goods (after a discount code and coins, VAT included) reach `freeThresholdPerBox` again, one more box is delivered free, and every other box costs the fee of the tier the value of the goods falls in. While it is `false`, the flat tiers of `delivery-fee` are charged. Placed orders keep the fee, the boxes and the rules they were placed with.

**Permission:** `settings.manage`.

**Request Body:** the whole document. Amounts in cents with VAT included, weights in grams.

```json
{ "enabled": true, "freeThresholdPerBox": 3900, "maxBoxWeight": 25000, "feeTiers": [ { "upTo": 2000, "fee": 699 }, { "upTo": null, "fee": 499 } ], "countries": ["DE"], "estimate": { "defaultWeight": 500 }, "overweight": "own_parcel" }
```

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `enabled` | boolean | yes | |
| `freeThresholdPerBox` | int or `null` | yes | 1–10 000 000 cents of goods per free box; `null`: no box is free by value |
| `maxBoxWeight` | int | yes | 100–1 000 000 grams of goods one box may hold |
| `feeTiers` | array | yes | 1–10 tiers `{ upTo, fee }`: the fee of one paid box for goods up to `upTo` cents, that value included; exactly one tier has `upTo: null` (every value above the others); no two tiers end at the same value; `fee` 0–10 000 000 |
| `boxTareWeight` | int | no | out of use since 2026-12-08: accepted (0–1 000 000), not used, answered as `0` |
| `countries` | string[] | no | at least one of `DE` |
| `estimate` | object | no | `defaultWeight` (1–1 000 000 grams, required in the object): what one pack sold by the piece weighs. `packagingPercent` is out of use since 2026-12-08: accepted (0–100), not used, answered as `0` |
| `overweight` | string | no | a pack heavier than a box may be: `own_parcel` (sent as a parcel of its own, counts as one box) or `not_orderable` |

What is optional and left out keeps its value. The weight of a pack is its pack size (section 34): grams and kilograms as stated, a millilitre as a gram; nothing is added for packaging and the box itself is not weighed.

**Success Response (200):** `{ "shipping": { …the rules, tiers in rising order… } }`

**Errors:** `400 VALIDATION_FAILED` (a field out of range; tiers that leave a gap or overlap; an empty box as heavy as a full one; a country the shop cannot deliver to).

### `PUT /v1/admin/settings/order-policy`

**Purpose:** Until when a customer can cancel an order (section 9.1). **Permission:** `settings.manage`. **Request Body:** `{ "customerCancellation": "while_confirmed" | "until_dispatched" | "never" }`. **Success Response (200):** `{ "orderPolicy": { … } }`.

### `PUT /v1/admin/settings/delivery`

**Purpose:** The delivery method every new order gets (customers never choose; the admin changes it per order), and the delivery estimate shown at checkout and in the emails about an order.

**Permission:** `settings.manage`.

**Request Body:** `{ "defaultMethod": "radhe_delivery" | "dhl" | "hermes", "estimate": { "en": "2 to 4 working days", "de": "2 bis 4 Werktage" } }` (`estimate.en` and `estimate.de` both required, 1–120 characters).

**Success Response (200):** `{ "delivery": { "defaultMethod", "estimate": { "en", "de" } } }`.

### `PUT /v1/admin/settings/return-policy`

**Permission:** `settings.manage`. **Request Body:** `{ "windowDays": 14, "issueWindowDays"?: 14, "returnAddress"?: "Radhe Foods, Andreaestraße 4, 30159 Hannover, Deutschland" }` (the days each 0–365; 0 switches return requests, or problem reports, off; `issueWindowDays` defaults to `windowDays`). `returnAddress` (since 2026-12-31) is where returned goods are sent to, on one line of 5 to 200 characters: the email that accepts a withdrawal names it. Left out, the address stays as it is; never set, it is the address of the withdrawal instruction, "Radhe Foods, Andreaestraße 4, 30159 Hannover, Deutschland". **Success Response (200):** `{ "returnPolicy": { "windowDays", "issueWindowDays", "returnAddress" } }`; `GET /v1/admin/settings` carries the same three.

### `PUT /v1/admin/settings/company`

**Purpose:** The seller printed on every invoice and shown in every email. Invoices cannot be issued — and therefore nothing can be sold — until name, address, email and a VAT id or tax number are set.

**Permission:** `settings.manage`.

**Request Body:**

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `name` | string | yes | 1–120 |
| `addressLines` | string[] | yes | 1–5 lines, ≤120 each (street; postcode and city) |
| `email` | string | yes | email |
| `phone` | string | no | ≤40 |
| `website` | string | no | URL with protocol |
| `vatId` | string | no | `^[A-Z]{2}[A-Z0-9]{2,13}$` (USt-IdNr.) |
| `taxNumber` | string | no | ≤40 (Steuernummer) |
| `registration` | string | no | ≤160 |
| `logoUrl` | string | no | absolute URL of the logo (emails, invoices) |
| `invoiceFooter` | string | no | ≤1000 |

**Success Response (200):** `{ "company": { …, "missingForInvoices": [] } }`

### `PUT /v1/admin/settings/footer`

Added on 2026-12-20 ([footer.md](../features/footer.md) has the long version, with the rules, the defaults and the screen).

**Purpose:** What the footer of the shop shows: the social media links, the opening times, and the name, email address, phone number and address of the company. The shop reads it from `GET /v1/store/settings`, so a save shows on the website without a release.

**Permission:** `settings.manage`.

**Request Body:** every part is optional, and a part that is left out stays as it is. A part that is sent replaces that part as a whole.

```json
{
  "socialLinks": [
    { "network": "reddit", "url": "https://www.reddit.com/user/radhefoods/", "isActive": true },
    { "network": "instagram", "url": "https://www.instagram.com/radhefoods.de/", "isActive": false }
  ],
  "openingDays": { "en": "Monday to Saturday", "de": "Montag bis Samstag" },
  "openingHours": null,
  "company": {
    "name": "Radhe Foods",
    "email": "info@radhefoods.de",
    "phone": "+49 155 12345678",
    "addressLines": ["Hauptstraße 1", "67655 Kaiserslautern"]
  }
}
```

| Field | Type | Validation |
| ----- | ---- | ---------- |
| `socialLinks` | array | The whole list in display order, 0–5 entries, no `network` twice. A link that is left out is removed. Adding, editing, removing, reordering, switching on and off are all this call |
| `socialLinks[].network` | string | `instagram`, `facebook`, `x`, `reddit`, `youtube` (since 2026-12-24) |
| `socialLinks[].url` | string | required; an `https://` address, ≤2000 |
| `socialLinks[].isActive` | boolean | default `true`. The shop is answered only the links that are switched on |
| `openingDays`, `openingHours` | object or `null` | `{ en, de? }`: `en` 1–120, `de` optional ≤120 (German falls back to English in the shop). `null`: none stated |
| `company` | object | When sent, with all of its fields: `name` (1–120), `email`, `addressLines` (1–5 lines, ≤120 each, without the country), `phone` (≤40; `null`, empty or left out removes the number) |

**`company` is not a copy.** Its four fields are written into the company details, the record `PUT /v1/admin/settings/company` writes: new invoices, emails and quotations name the seller with the same values. The other fields of the company details (`website`, `vatId`, `taxNumber`, `registration`, `logoUrl`, `invoiceFooter`) stay as they are.

**Success Response (200):** `{ "footer": { "socialLinks", "openingDays", "openingHours" }, "company": { …, "missingForInvoices": [] } }`: `footer` as in `GET /v1/admin/settings`, `company` the whole record of the company details after the save.

**Errors:** `400 VALIDATION_FAILED` (an unknown site, a site twice, an address that is not `https://`, an empty or too long text, a `company` without name, email or an address line, an unknown field).

### `PUT /v1/admin/settings/payments`

**Purpose:** How long a Stripe payment page stays open. **Permission:** `settings.manage`. **Request Body:** `{ "checkoutMinutes": 60 }` (30–1440). **Success Response (200):** `{ "payments": { "checkoutMinutes": 60 } }`.

---

## 6. Legal texts

The seven legal pages of the shop, each in versions. Extended on 2026-11-11 from the two there were (`terms`, `privacy`), on 2026-12-24 by `guarantee` and `accessibility`, and on 2026-12-31 by `cookies` (the cookie policy): the versions and the history of the others are untouched. **On 2027-01-01 the types `shipping` and `refund` were removed** (section 50): there were nine until then. [legal-pages.md](../features/legal-pages.md) has the long version, with the workflows and the public endpoints.

| `type` | Page |
| ------ | ---- |
| `imprint` | Imprint (Impressum) |
| `terms` | Terms and conditions (AGB) |
| `privacy` | Privacy policy (Datenschutzerklärung) |
| `withdrawal` | Right of withdrawal (Widerrufsbelehrung) |
| `guarantee` | Guarantee (Garantie) |
| `accessibility` | Accessibility statement (Erklärung zur Barrierefreiheit) |
| `cookies` | Cookie policy (Cookie-Richtlinie), since 2026-12-31 |

- A version is a **draft** until it is published. A **published** version can never change or be deleted: a correction is a new version. The published version with the highest number is the one that applies.
- **Only `terms` and `privacy` are accepted at checkout** (`requiredTypes`): the order records their versions, and **orders are refused until both are published**. The other six inform. Nobody is asked to accept them, and they never hold an order up, published or not.
- Each type has one **page** in the shop, with an address per language (`slug`) and texts for search engines (`seo`). These belong to the page, not to a version: a change applies at once and is no new version.
- The API holds no legal text of its own. Every word is the admin's.

**Document object** (one version):

```json
{
  "id": "66f1a2b3c4d5e6f7a8b9c0b4",
  "type": "terms",
  "version": 3,
  "status": "draft",
  "title": { "en": "Terms and Conditions", "de": "AGB" },
  "content": { "en": "…markdown…", "de": "…" },
  "note": "Clarified delivery times",
  "publishedAt": null,
  "publishedByAdmin": null,
  "createdByAdmin": { "id": "66f1…", "name": "Asha Patel" },
  "createdAt": "2026-09-01T10:00:00.000Z",
  "updatedAt": "2026-09-01T10:00:00.000Z"
}
```

`status` ∈ `draft`, `published`. `content` is plain text or Markdown, stored and answered exactly as typed; lists leave it out. `publishedByAdmin` and `createdByAdmin` follow section 0.9.

**Version history (2026-12-26).** Publishing a new version archives the one before without changing it. Every document also has:

| Field | Content |
| --- | --- |
| `state` | `draft`, `active` (the published version that applies now) or `archived` (published once, replaced by a later version). `status` is unchanged beside it |
| `validFrom` | From when the version applies: the moment it was published. `null` on a draft |
| `validUntil` | Until when it applied: the moment the next version was published. `null` on a draft and on the active version |
| `supersededBy` | `{ id, version }` of the version that replaced it, or `null` |
| `modifiedByAdmin` | `{ id, name }`: who changed the version last before it was published, or `null` |
| `languages` | Where `content` is answered: the languages the version has a text in, for example `["en", "de"]` |
| `note` | The summary of changes against the version before |

A page object also has `archivedVersions`. An archived version can be read, compared and downloaded for good; it is never changed or deleted. Orders point to the exact versions: `consent.documents` (accepted: `terms`, `privacy`) and `consent.applicable` (the other pages in force at that moment), each `{ type, version, documentId }` (section 9).

**Page object** (one per type):

```json
{
  "type": "shipping",
  "requiresConsent": false,
  "slug": { "en": "shipping", "de": "versandinformationen" },
  "defaultSlug": { "en": "shipping", "de": "versand" },
  "seo": { "title": { "de": "Versand | Radhe Foods" }, "description": null },
  "current": { "…document without content…": "" },
  "draft": null,
  "versions": 4,
  "updatedAt": "2026-11-11T10:00:00.000Z"
}
```

`slug` is the address that applies now (what the admin set, else `defaultSlug`). `current` is the published version that applies, `draft` the newest draft, both without `content`, `null` when there is none. `versions` counts all versions. `updatedAt` is `null` until the page was changed once.

Default addresses (English / German): `imprint` / `impressum`, `terms` / `agb`, `privacy` / `datenschutz`, `withdrawal` / `widerruf`, `guarantee` / `garantie`, `accessibility` / `barrierefreiheit`, `cookies` / `cookies`.

### `GET /v1/admin/legal-documents`

**Purpose:** All versions, newest first per type, **without** `content`: the version history.

**Permission:** `legal.read`. **Parameters:** `type` (query, optional, one of the seven), `status` (query, optional, `draft` or `published`), `state` (query, optional, `draft`, `active` or `archived`; since 2026-12-26).

**Success Response (200):**

```json
{
  "items": [ { "…document without content…": "", "isCurrent": true } ],
  "types": ["imprint", "shipping", "refund", "terms", "privacy", "withdrawal", "guarantee", "accessibility", "cookies"],
  "requiredTypes": ["terms", "privacy"]
}
```

`isCurrent` marks the published version that applies now. `types` is every type in the order to show them.

### `GET /v1/admin/legal-documents/pages`

**Purpose:** The overview: one page object per type, in the order of `types`, also for a type that has no version yet.

**Permission:** `legal.read`.

**Success Response (200):** `{ "items": [ { …page… } × 6 ], "requiredTypes": ["terms", "privacy"] }`

### `PUT /v1/admin/legal-documents/pages/{type}`

**Purpose:** Set the address and the search-engine texts of one page, **as a whole**: what is left out or `null` goes back to the default. Applies at once, to every version, and creates no version.

**Permission:** `legal.manage`.

**Request Body:**

```json
{
  "slug": { "en": "shipping", "de": "versandinformationen" },
  "seo": {
    "title": { "en": "Shipping | Radhe Foods", "de": "Versand | Radhe Foods" },
    "description": { "en": "How we deliver.", "de": "So liefern wir." }
  }
}
```

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `slug` | `{ en?, de? }` \| null | no | lower-case letters, digits and hyphens, ≤120; a language left out has the default |
| `seo.title` | `{ en?, de? }` | no | ≤300 each; without it the shop takes the title of the text |
| `seo.description` | `{ en?, de? }` | no | ≤300 each |

**Success Response (200):** `{ "page": { …page… } }`

**Possible Errors:** `400 VALIDATION_FAILED`, `400 BAD_REQUEST` (unknown `type`), `409 LEGAL_SLUG_TAKEN` (the address is the type or the address of another legal page; `details: { slug, type }` names it).

### `POST /v1/admin/legal-documents`

**Purpose:** Create the next version of a type as a draft.

**Permission:** `legal.manage`.

**Request Body:**

```json
{ "type": "imprint", "title": { "en": "Imprint", "de": "Impressum" }, "content": { "en": "…", "de": "…" }, "note": "What changed" }
```

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `type` | one of the six types | yes | |
| `title` | `{ en (1–160), de? (≤160) }` | yes | |
| `content` | `{ en? (≤300000), de? (≤300000) }` | yes | one language is required to publish |
| `note` | string | no | ≤1000, internal |

**Success Response (201):** `{ "document": { … } }`. The version number is the next of its type.

### `GET /v1/admin/legal-documents/compare`

Added on 2026-12-26.

**Purpose:** Compare two versions of one legal text, line by line. **Permission:** `legal.read`. **Parameters:** `from`, `to` (query, both required): the ids of two versions of the same type; `from` is read as the earlier one.

**Success Response (200):**

```json
{
  "type": "terms",
  "changed": true,
  "from": { "…document without content…": "" },
  "to": { "…document without content…": "" },
  "title": {
    "en": { "from": "Terms", "to": "Terms and Conditions", "changed": true },
    "de": { "from": "AGB", "to": "AGB", "changed": false }
  },
  "content": {
    "en": {
      "changed": true, "added": 1, "removed": 1, "unchanged": 40,
      "lines": [
        { "op": "equal", "text": "## 1. Scope", "fromLine": 1, "toLine": 1 },
        { "op": "removed", "text": "Delivery within 5 days.", "fromLine": 2, "toLine": null },
        { "op": "added", "text": "Delivery within 3 days.", "fromLine": null, "toLine": 2 }
      ]
    },
    "de": { "changed": false, "added": 0, "removed": 0, "unchanged": 38, "lines": [ "…" ] }
  }
}
```

`lines` holds every line of both texts in reading order: `equal`, `removed` (only in `from`) or `added` (only in `to`). Spaces at the end of a line and the kind of line ending are no change. **Possible Errors:** `400 LEGAL_COMPARE_MISMATCH` (versions of two different types), `404 LEGAL_DOCUMENT_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `GET /v1/admin/legal-documents/{id}/download`

Added on 2026-12-26.

**Purpose:** One version as a file for the records: a Markdown file (`Content-Disposition: attachment`, `<type>-v<version>-<language>.md`) that begins with the record of the version (document, version, status, language, created, valid from, valid until, replaced by, modified by, published by, summary of changes, id) and carries the text exactly as stored. Works for a draft, the active and every archived version. **Permission:** `legal.read`. **Parameters:** `locale` (query, optional, `en` or `de`): one language; left out, every language the version has. **Possible Errors:** `404 LEGAL_DOCUMENT_NOT_FOUND` (no such version, or no text in the language asked for).

### `GET /v1/admin/legal-documents/{id}`

**Purpose:** One version with its `content`: a draft to edit or preview, the current version, or any earlier one.

**Permission:** `legal.read`. **Success Response (200):** `{ "document": { …with content… } }`. **Possible Errors:** `404 LEGAL_DOCUMENT_NOT_FOUND`.

### `PATCH /v1/admin/legal-documents/{id}`

**Purpose:** Change a draft. **Permission:** `legal.manage`. **Request Body:** `{ "title"?, "content"?, "note"?: string | null }`; `title` and `content` replace the whole object, `note: null` removes the note. **Success Response (200):** `{ "document": { … } }`. **Possible Errors:** `404 LEGAL_DOCUMENT_NOT_FOUND`, `409 LEGAL_DOCUMENT_PUBLISHED`.

### `POST /v1/admin/legal-documents/{id}/publish`

**Purpose:** Publish the version: the shop shows it from now on, and for `terms` and `privacy` customers accept it with their next order. The version that applied until now becomes `archived` with `validUntil` = this moment. Idempotent. A draft whose number is lower than the published version of its type is refused with `409 LEGAL_VERSION_SUPERSEDED` (`details: { current, version }`): start a new draft from its text. **Permission:** `legal.manage`. **Success Response (200):** `{ "document": { …status published… } }`. **Possible Errors:** `404 LEGAL_DOCUMENT_NOT_FOUND`, `400 VALIDATION_FAILED` ("A legal text needs its content, in English or in German, before it is published."). Until 2026-11-11 the English text was required; now one language is enough, and the shop shows it to readers of the other.

### `DELETE /v1/admin/legal-documents/{id}`

**Purpose:** Delete a draft. **Permission:** `legal.manage`. **Success Response:** `204`. **Possible Errors:** `404 LEGAL_DOCUMENT_NOT_FOUND`, `409 LEGAL_DOCUMENT_PUBLISHED`.

---

## 7. Categories

A tree of at most three levels. Products belong to one category; store listings include sub-categories.

### 7.1 The admin category object

```json
{
  "id": "66f0…",
  "name": { "en": "Rice", "de": "Reis" },
  "slug": { "en": "rice", "de": "reis" },
  "tagline": { "en": "Long grain and more" },
  "description": null,
  "hasRichDescription": { "en": true, "de": false },
  "richDescription": { "en": "<h2>Rice</h2><p>Long grain, <strong>aged</strong>.</p>", "de": null },
  "parentId": null,
  "ancestorIds": [],
  "level": 1,
  "sortOrder": 0,
  "isVisible": true,
  "listingView": "variants_by_size",
  "image": {
    "id": "66f2…", "alt": { "en": "Rice", "de": null }, "isPrimary": true,
    "url": "https://cdn…/large.webp",
    "sizes": { "small": { "url": "…", "width": 320, "height": 240 }, "medium": { "url": "…", "width": 800, "height": 600 }, "large": { "url": "…", "width": 1600, "height": 1200 } },
    "bytes": 184320, "uploadedAt": "2026-09-01T10:00:00.000Z"
  },
  "productCount": 15,
  "seo": { "title": { "en": "…" }, "description": null },
  "createdAt": "…", "updatedAt": "…"
}
```

`productCount` counts every product (all statuses; a product with several pack sizes counts once) in the category and below. `tagline`, `description`, `seo`, `image` are `null` when unset.

**The long description (since 2026-12-24).** `richDescription` is the long, formatted text the shop shows on the page of the category below the product list: HTML, one text per language, `null` for a language without one and `null` as a whole when the category has none. It is apart from `description`, which stays the short plain text. **It is answered for one category only**: by `GET /v1/admin/categories/{id}` and by the answers of create, change and the picture calls. The items of `GET /v1/admin/categories` (and a category inside another answer, such as a homepage section) carry no `richDescription` field; `hasRichDescription` is in every answer and says per language whether a text is there.

The API stores the HTML cleaned. What stays: `h2`, `h3`, `h4`, `p`, `br`, `hr`, `blockquote`, `strong`, `em`, `u`, `s`, `sub`, `sup`, `ul`, `ol` (`start`), `li`, `a` (`href`, `target="_blank"`), `table`, `caption`, `thead`, `tbody`, `tfoot`, `tr`, `th` (`colspan`, `rowspan`, `scope`), `td` (`colspan`, `rowspan`), and `style="text-align:left|center|right|justify"` on `p`, `h2` to `h4`, `th`, `td`. `h1` becomes `h2`, `h5` and `h6` become `h4`, `b`, `i`, `strike` and `del` become `strong`, `em` and `s`. A link may go to `http`, `https`, `mailto`, `tel`, a path (`/en/category/rice`) or `#…`; `rel` is written by the API (`noopener noreferrer` with `target="_blank"`). Everything else is removed without an error: other elements (their text stays, except that of `script`, `style`, `iframe`), classes, ids, event handlers, other styles, pictures. **Show the answer of the request in the editor after saving**: it is what was stored. [category-descriptions.md](../features/category-descriptions.md) has the rules and the table.

`listingView` is how the shop lists the products of the category (and of its sub-categories) on its page: `product` (one card per product, with a size chooser), `variants_by_product` (one card per pack size, the sizes of a product together, smallest first) or `variants_by_size` (one card per pack size in rounds: the smallest size of every product first, then the second size of every product that has one). Default `variants_by_size`. The home page always shows rounds and the search always groups by product, whatever this setting. [product-display-order.md](../features/product-display-order.md) has examples.

### `GET /v1/admin/categories`

**Purpose:** All categories in display order as a flat list (each parent followed by its children; `level` and `parentId` give the tree).

**Permission:** `catalog.read`. **Success Response (200):** `{ "items": [ … ] }`

### `POST /v1/admin/categories`

**Permission:** `catalog.manage`.

**Request Body:**

```json
{
  "name": { "en": "Basmati Rice", "de": "Basmati Reis" },
  "slug": { "en": "basmati-rice", "de": "basmati-reis" },
  "tagline": { "en": "…", "de": "…" },
  "description": { "en": "…", "de": "…" },
  "richDescription": { "en": "<h2>Basmati rice</h2><p>…</p>", "de": "<h2>Basmati Reis</h2><p>…</p>" },
  "parentId": "66f0…",
  "sortOrder": 3,
  "isVisible": true,
  "listingView": "variants_by_size",
  "seo": { "title": { "en": "…", "de": "…" }, "description": { "en": "…", "de": "…" } }
}
```

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `name` | `{ en (1–160), de? }` | yes | |
| `slug` | `{ en?, de? }` | no | lower-case letters, digits, single hyphens, ≤120; generated from the name when left out |
| `tagline` | `{ en?, de? }` (≤300) | no | |
| `description` | `{ en?, de? }` (≤20000) | no | the short plain text |
| `richDescription` | `{ en?, de? }` or `null`, each HTML ≤50000 characters or `null` | no | since 2026-12-24; the long description, see 7.1. Stored cleaned. A language that is left out stays as it is; `null`, `""` or HTML without visible text (`<p></p>`) removes that language; `richDescription: null` removes both |
| `parentId` | ObjectId or `null` | no | `null`/absent = main category |
| `sortOrder` | int 0–100000 | no | defaults to the last position |
| `isVisible` | boolean | no | hidden categories (and their products) disappear from the shop |
| `listingView` | `product` \| `variants_by_product` \| `variants_by_size` | no | default `variants_by_size`; see 7.1 |
| `seo.title`, `seo.description` | `{ en?, de? }` (≤300) | no | |

**Success Response (201):** `{ "category": { … } }`

**Possible Errors:** `400 CATEGORY_PARENT_INVALID`, `400 CATEGORY_TOO_DEEP` (max 3 levels), `409 CATEGORY_SLUG_TAKEN`, `400 VALIDATION_FAILED`.

### `GET /v1/admin/categories/{id}`

**Permission:** `catalog.read`. **Success Response (200):** `{ "category": { … } }`. **Possible Errors:** `404 CATEGORY_NOT_FOUND`.

### `PATCH /v1/admin/categories/{id}`

**Purpose:** Change a category; send only what changes. Translated objects are replaced as a whole. `parentId` moves the category with everything below it (it goes to the last position there).

**The long description is the exception to "replaced as a whole"** (since 2026-12-24): `richDescription` changes only the languages it names. `{ "richDescription": { "de": "<p>…</p>" } }` writes German and leaves English; `{ "richDescription": { "en": null } }` removes English and leaves German; `{ "richDescription": null }` removes the description. A request without `richDescription` leaves it untouched, whatever else it changes. The answer carries the text as stored (`400 VALIDATION_FAILED` for a text over 50,000 characters or a value that is no string).

**Permission:** `catalog.manage`. **Request Body:** same fields as create, all optional. **Success Response (200):** `{ "category": { … } }`.

**Possible Errors:** `404 CATEGORY_NOT_FOUND`, `400 CATEGORY_PARENT_INVALID` (parent missing, or moving into itself/a descendant), `400 CATEGORY_TOO_DEEP`, `409 CATEGORY_SLUG_TAKEN`.

### `PUT /v1/admin/categories/order`

**Purpose:** Set the order of the categories of one parent (drag and drop). The order is kept per parent: the list must contain exactly the children of `parentId`, and nothing moves between parents here. To put a category under another parent, `PATCH /v1/admin/categories/{id}` with `parentId`, then order the new siblings.

**Permission:** `catalog.manage`.

**Request Body:** `{ "parentId": null | ObjectId, "orderedIds": [ …every category of that parent, in the new order… ] }` (1–500 ids, unique).

**Success Response:** `204`. **Possible Errors:** `400 CATEGORY_ORDER_INVALID` (`details: { expected: [ids] }` – the list must contain exactly the children of that parent).

### `GET /v1/admin/categories/{id}/products`

**Purpose:** The products directly in a category (not those of its sub-categories; each sub-category has an order of its own), every status, in the order the shop shows them. For the "product order" page of a category: drafts and archived products are listed too, so a product can be placed before it goes live.

**Permission:** `catalog.read`.

**Success Response (200):** `{ "items": [ …admin product summaries (8.1)… ] }`. `sortOrder` is the position, `0` first; show it as position 1, 2, 3. The list is sorted by it, so its index is the position as well.

**Possible Errors:** `404 CATEGORY_NOT_FOUND`.

### `PUT /v1/admin/categories/{id}/products/order`

**Purpose:** Set the display order of the products of a category (drag and drop, or typed positions). The list may be partial: the products named come first, in the given order; every other product of the category follows in the order it had. Every product of the category ends up with a position of its own, `0` to `n-1`, no gaps and no duplicates. The shop shows the new order at once (its answers are cached by the shop for up to five minutes).

**Permission:** `catalog.manage`.

**Request Body:** `{ "orderedIds": [ "66f3…", "66f4…", … ] }` (1–1000 ids, unique, each a product of this category).

**Success Response (200):** `{ "items": [ … ] }`, the complete list in its new order, as `GET …/products` answers it.

**Possible Errors:** `404 CATEGORY_NOT_FOUND`, `400 CATEGORY_PRODUCT_ORDER_INVALID` (`details: { unknown: [ids not in this category], expected: [ids of this category] }`), `400 VALIDATION_FAILED`.

To move one product to position 3 of a category, send the ids of the products that should be at positions 1 to 3 in that order; the rest keeps its order behind them. To move a product into another category, `PATCH /v1/admin/products/{id}` with `categoryId`: it takes the last position there.

### `DELETE /v1/admin/categories/{id}`

**Purpose:** Delete an empty category (use `isVisible: false` to take one out of the shop). **Permission:** `catalog.manage`. **Success Response:** `204`. **Possible Errors:** `404 CATEGORY_NOT_FOUND`, `409 CATEGORY_HAS_CHILDREN`, `409 CATEGORY_HAS_PRODUCTS`.

### `PUT /v1/admin/categories/{id}/image`

**Purpose:** Upload or replace the category image. **Permission:** `catalog.manage`.

**Request:** `multipart/form-data` with one field `file` (JPEG, PNG or WebP; ≤10 MB; at least 200 px on each side; the image is converted to WebP in three sizes).

**Success Response (200):** `{ "category": { … } }`. **Possible Errors:** `400 IMAGE_REQUIRED`, `400 IMAGE_FORMAT_NOT_ALLOWED` (`details: { accepted: ["jpeg","png","webp"] }`), `400 IMAGE_DIMENSIONS_INVALID` (`details: { width, height, minimum: 200 }`), `400 IMAGE_INVALID`, `413 FILE_TOO_LARGE`, `503 STORAGE_UNAVAILABLE`, `404 CATEGORY_NOT_FOUND`.

### `PATCH /v1/admin/categories/{id}/image`

**Purpose:** Change the image description. **Permission:** `catalog.manage`. **Request Body:** `{ "alt": { "en"?: string, "de"?: string } }` (≤300). **Success Response (200):** `{ "category": { … } }`. **Possible Errors:** `404 IMAGE_NOT_FOUND` ("The category has no image.").

### `DELETE /v1/admin/categories/{id}/image`

**Permission:** `catalog.manage`. **Success Response (200):** `{ "category": { …, "image": null } }`. **Possible Errors:** `404 CATEGORY_NOT_FOUND`, `404 IMAGE_NOT_FOUND`.

---

## 8. Products, stock and images

One product holds everything customers read about it once (name, texts, category, food information, SEO, VAT rate, the order quantities) and its **pack sizes** as `variants`: each pack size has its own article number, barcode, pack, prices, enabled switch, stock, URL and **images**. "Basmati Rice 1 kg" and "Basmati Rice 5 kg" are two pack sizes of the product "Basmati Rice". Prices are cents including VAT.

Rules for the pack sizes: at least one and at most 20 per product; all of one unit family (weight `g`/`kg`, volume `ml`/`l`, or pieces `pcs`); no pack twice; article numbers are unique across the shop. The URL of a pack size is the base `slug` of the product plus its pack: `basmati-rice-200g`, `basmati-rice-1kg`, `basmati-rice-1-5kg`, `basmati-rice-250ml`, `basmati-rice-6pcs` (German `-6stk`). A new base slug renames every URL; a changed pack renames its own. `isEnabled: false` takes one pack size out of the shop (not listed, not orderable, its URL answers 404) while the product stays; `isAvailable: false` on the product does that for every pack size.

The **default pack size** (`defaultVariant` on the product, `isDefault` on the pack size) stands for the product in the lists of the shop and opens first on its page: the smallest enabled one whose stock covers `minOrderQuantity`, else the smallest enabled one, else the smallest of all. Never the cheapest. The API computes it after every change of the pack sizes and of their stock; nothing is set by hand. `priceFrom` on the product is the selling price of the default pack size; the price sorts and filters of both APIs use it. The shop shows a product as `displayName`: the name with the pack label, "Basmati Rice (1 kg)".

Every pack size has a stock: `stock.quantity` is the number of packs on the shelf, `stock.lowStockThreshold` the count at or below which the admin is warned. A pack size with quantity 0 is sold out in the shop; the other pack sizes of the product are not affected. The stock changes through its own endpoint (`POST …/variants/{variantId}/stock`), through paid orders, cancellations, returns and corrections, and through the CSV import; every change is kept in the stock history of the pack size. Nothing is reserved before a payment; the units are taken the moment the payment is approved. Customers never see the stock.

### 8.1 Objects

**PriceView** (as `pricing`):

```json
{ "currency": "EUR", "price": 1999, "regularPrice": 2499, "salePrice": 1999, "onSale": true, "discountPercent": 20, "discountAmount": 500, "vatIncluded": true, "vatRate": 700, "vatPercent": 7, "vatAmount": 131, "basePrice": { "amount": 400, "per": "kg" } }
```

Since 2026-12-14 the `pricing` of a pack size in the admin answers also carries `lowestPriorPrice` and `automaticDiscount`, and two fields mean something more exact: `salePrice` is the sale price **typed on the pack size** (or `null`), never the price of an automatic discount, so a form that saves it back saves what the admin entered; `price` is what the customer pays, which an automatic discount may have lowered; `onSale`, `discountPercent` and `discountAmount` compare `price` with `regularPrice`. `automaticDiscount` is `{ ruleId, percent, since }` while a rule gives the price, else `null` (section 39). The entries of the price history carry `automaticDiscountId`.

**Admin image:**

```json
{
  "id": "66f2…", "alt": { "en": "Basmati Rice", "de": null }, "isPrimary": true,
  "url": "https://cdn…/large.webp",
  "sizes": { "small": { "url": "…", "width": 320, "height": 240 }, "medium": { "url": "…", "width": 800, "height": 600 }, "large": { "url": "…", "width": 1600, "height": 1200 } },
  "bytes": 184320, "uploadedAt": "2026-09-01T10:00:00.000Z"
}
```

Images are stored as WebP in three sizes (320 / 800 / 1600 px longest side, never enlarged) under immutable URLs. The original file is not kept.

An image of a **pack size** has one field more, `framing`: `"normalised"` (the margin of the packshot was cut off and the product stands on a white square, see section 8, "Images"), `"unchanged"` (no plain white ground to cut off: stored as it came), `"kept"` (the admin kept it as uploaded) or `null` (stored before 2026-12-20). The images of categories, banners, the blog, problem reports and the wholesale catalogue do not have it.

**Pack size** (an entry of `variants`, and `defaultVariant`):

```json
{
  "id": "66f2…",
  "sku": "RF-00041",
  "gtin": "8901234567890",
  "supplierSku": "ID7547",
  "packSize": { "value": 1, "unit": "kg", "label": "1 kg" },
  "slug": { "en": "basmati-rice-1kg", "de": "basmati-reis-1kg" },
  "displayName": { "en": "Basmati Rice (1 kg)", "de": "Basmati Reis (1 kg)" },
  "pricing": { "…PriceView…": "" },
  "isEnabled": true,
  "isDefault": true,
  "stock": { "quantity": 40, "lowStockThreshold": null, "isLow": false },
  "shipsSeparately": false,
  "images": [ { "…admin image…": "", "isPrimary": true } ],
  "createdAt": "2026-09-01T08:00:00.000Z"
}
```

`supplierSku` is the article number of the supplier for this pack size, or `null`: written by the supplier import only (section 51), read-only here, and never in a store answer. `slug` is the URL of this pack size in each language; `displayName` the name customers see for it. `images` are the pictures of this pack size, in the admin's order, at most 8; a pack size without any is shown in the shop with the placeholder, never with the picture of another pack size (see [product-images.md](../features/product-images.md)). `isDefault` marks the pack size that stands for the product. `stock.isLow` is true when a threshold is set and the quantity is at or below it; `lowStockThreshold` is `null` when none is set, and a pack size without a threshold is never low. `shipsSeparately` says that every pack travels as a parcel of its own; the weight of a pack is its pack size, and no weight is kept per pack size (`shippingWeight` is no longer answered). Both matter for delivery by the box (section 34).

**Product summary** (list entries):

```json
{
  "id": "66f3…",
  "name": { "en": "Basmati Rice", "de": "Basmati Reis" },
  "slug": { "en": "basmati-rice", "de": "basmati-reis" },
  "brand": "India Gate",
  "category": { "id": "66f0…", "name": { "en": "Rice", "de": "Reis" } },
  "status": "active",
  "isAvailable": true,
  "isFeatured": false,
  "sortOrder": 0,
  "vatRate": 700,
  "priceFrom": 549,
  "defaultVariant": { "…pack size RF-00041, 1 kg…": "" },
  "variants": [ { "…pack size RF-00041, 1 kg…": "" }, { "…pack size RF-00042, 5 kg…": "" } ],
  "variantCount": 2,
  "stock": { "quantity": 160, "lowVariants": 0, "isLow": false },
  "imageCount": 3,
  "image": { "id": "…", "alt": "Basmati Rice", "isPrimary": true, "url": "…", "sizes": { "…": "" } },
  "createdAt": "…", "updatedAt": "…"
}
```

(`slug` is the base of the URLs; the URL of each pack size is in `variants[].slug`. `variants` lists every pack size, smallest first, disabled ones included; `defaultVariant` repeats the one that stands for the product; `variantCount` counts them all. `stock.quantity` is the sum over the pack sizes, `stock.lowVariants` the number of pack sizes at or below their threshold, `stock.isLow` true when there is at least one. `imageCount` counts the pictures of all pack sizes together. `image` in the summary is the store-style image with a plain `alt` string, for lists in the panel: the main picture of the pack size that stands for the product, else of the smallest pack size that has one, else `null`.)

**Product detail** = summary plus:

```json
{
  "subtitle": null,
  "shortDescription": { "en": "…" },
  "description": { "en": "…", "de": "…" },
  "highlights": { "en": ["Aged 2 years"], "de": [] },
  "uses": { "en": [], "de": [] },
  "categoryId": "66f0…",
  "minOrderQuantity": 1,
  "maxOrderQuantity": null,
  "storageType": "ambient",
  "food": { "ingredients": { "en": "Basmati rice" }, "allergens": null, "nutrition": null, "storageInstructions": null, "origin": "India", "manufacturer": null },
  "tags": ["new"],
  "searchKeywords": ["Reis"],
  "seo": null,
  "publishedAt": "2026-09-01T08:00:00.000Z"
}
```

The product itself has no images: they belong to the pack sizes (`variants[].images`). `GET …/{id}` adds `deletable` and `notDeletableReason`.

**Stock movement** (the stock history of a pack size):

```json
{ "id": "66f9…", "variantId": "66f3…", "sku": "RF-00042", "reason": "adjustment", "delta": -4, "quantityAfter": 116, "orderId": null, "orderNumber": null, "adminId": "66f1…", "admin": { "id": "66f1…", "name": "Priya" }, "note": "Broken bags", "createdAt": "…" }
```

`reason` ∈ `restock` (units added by the admin, or the opening stock of a new pack size), `adjustment` (count corrected by the admin), `import` (CSV import), `order` (taken by a paid order; `orderId`/`orderNumber` set, `admin` null), `cancel` (given back by a cancellation), `return` (given back by a completed return with `restock: true`), `release` (given back when a payment could not be completed after the units were taken, or when a correction lowered the delivered quantity). `delta` is positive for units that came in, negative for units that went out.

### `GET /v1/admin/products`

**Purpose:** Products with filters, search and pages: one entry per product, with every pack size in `variants`.

**Permission:** `catalog.read`.

**Parameters (query, all optional):**

| Field | Type | Description |
| ----- | ---- | ----------- |
| `status` | `draft` \| `active` \| `archived` | |
| `categoryId` | ObjectId | Sub-categories included. |
| `q` | string 2–80 | Search words (name, subtitle, brand, keywords, tags and every article number of the product; prefix match per word), or the beginning of an article number, or the whole SKU of the supplier of one of its pack sizes (`ID7547`, upper and lower case aside). |
| `isAvailable` | boolean | |
| `onSale` | boolean | `true`: products with a reduced enabled pack size; `false`: products without one. |
| `lowStock` | boolean | `true`: only products with a pack size at or below its low-stock threshold. |
| `sort` | `newest` (default) \| `updated` \| `name` \| `sku` \| `price_asc` \| `price_desc` | `sku` sorts by the smallest article number of the product, `price_asc`/`price_desc` by `priceFrom`. |
| `page`, `limit` | int | 1–500 / 1–100 (default 24) |

**Success Response (200):** `{ "items": [ …summaries… ], "page": 1, "limit": 24, "total": 57, "totalPages": 3 }`

### `POST /v1/admin/products`

**Purpose:** Create a product with its pack sizes (a draft unless `status` says otherwise). Images are uploaded afterwards. A further pack size of an existing product is added with `POST …/{id}/variants`.

**Permission:** `catalog.manage`.

**Request Body:**

```json
{
  "name": { "en": "Basmati Rice", "de": "Basmati Reis" },
  "slug": { "en": "basmati-rice", "de": "basmati-reis" },
  "subtitle": { "en": "Aged", "de": "Gereift" },
  "shortDescription": { "en": "…", "de": "…" },
  "description": { "en": "…", "de": "…" },
  "highlights": { "en": ["Aged 2 years"], "de": ["2 Jahre gereift"] },
  "uses": { "en": ["Biryani"], "de": ["Biryani"] },
  "brand": "India Gate",
  "categoryId": "66f0…",
  "variants": [
    { "sku": "RF-00041", "gtin": "8901234567890", "packSize": { "value": 1, "unit": "kg" }, "regularPrice": 549, "stockQuantity": 40 },
    { "sku": "RF-00042", "packSize": { "value": 5, "unit": "kg" }, "regularPrice": 2499, "salePrice": 1999, "isEnabled": true, "stockQuantity": 120, "lowStockThreshold": 10 }
  ],
  "vatRate": 700,
  "status": "active",
  "isAvailable": true,
  "isFeatured": false,
  "sortOrder": 0,
  "minOrderQuantity": 1,
  "maxOrderQuantity": 10,
  "storageType": "ambient",
  "food": {
    "ingredients": { "en": "Basmati rice" },
    "allergens": { "en": "NA" },
    "nutrition": { "en": "Fat (0.6g), …" },
    "storageInstructions": { "en": "Store cool and dry" },
    "origin": "India",
    "manufacturer": "…name and address…"
  },
  "tags": ["vegan", "new"],
  "searchKeywords": ["Reis"],
  "seo": { "title": { "en": "…" }, "description": { "en": "…" } }
}
```

| Field | Type | Required | Validation / meaning |
| ----- | ---- | -------- | -------------------- |
| `name` | `{ en (1–160), de? }` | yes | |
| `slug` | `{ en?, de? }` | no | ≤120, slug pattern; the base of the URLs of the product, generated from the name when left out; every pack size adds its pack to it (`basmati-rice-1kg`) |
| `subtitle`, `shortDescription` | `{ en?, de? }` ≤300 | no | |
| `description` | `{ en?, de? }` ≤20000 | no | |
| `highlights`, `uses` | `{ en?: string[], de?: string[] }` ≤20 each | no | |
| `brand` | string or `null` | no | ≤80 |
| `categoryId` | ObjectId | yes | |
| `variants` | pack size[] | yes | 1–20 entries, the fields below; all of one unit family, no pack twice, no article number twice |
| `vatRate` | int | yes | 0–10000 (700 = 7 %, 1900 = 19 %); the same for every pack size |
| `status` | `draft` \| `active` \| `archived` | no | default `draft`; `active` sets `publishedAt` once |
| `isAvailable`, `isFeatured` | boolean | no | `isAvailable: false` keeps an active product in the shop but marks every pack size as not orderable (shown as "sold out"; nothing of it can be put in a cart). A pack size with `stock.quantity` 0 is sold out as well. `isFeatured` marks the product for the featured block of the shop (`GET /v1/store/products?featured=true`); it changes nothing else. |
| `sortOrder` | int 0–1 000 000 | no | the position among the products of its category, `0` first; defaults to the last position. Set it for a whole category with `PUT /v1/admin/categories/{id}/products/order` (section 7) rather than here |
| `minOrderQuantity`, `maxOrderQuantity` | int 1–10000 (`max` nullable) | no | packs per order, the same for every pack size; max ≥ min |
| `storageType` | `ambient` \| `chilled` \| `frozen` | no | |
| `food` | object | no | free-text fields per language (≤20000); `origin` ≤120; `manufacturer` ≤500 |
| `tags` | string[] | no | ≤20, each `^[a-z0-9]+(?:-[a-z0-9]+)*$` ≤40, unique |
| `searchKeywords` | string[] | no | ≤30, 2–60 chars each |
| `seo` | `{ title?: {en?,de?}, description?: {en?,de?} }` ≤300 | no | |

A pack size (an entry of `variants`; the same fields for `POST …/{id}/variants`):

| Field | Type | Required | Validation / meaning |
| ----- | ---- | -------- | -------------------- |
| `sku` | string | no | `^[A-Z0-9][A-Z0-9._-]{1,39}$` (upper-cased); generated `RF-00001…` when left out |
| `gtin` | string or `null` | no | 8, 12, 13 or 14 digits |
| `packSize` | `{ value: 0.001–1000000 (≤3 decimals), unit: g\|kg\|ml\|l\|pcs }` | yes | decides the URL and the order of the pack sizes |
| `regularPrice` | int cents | yes | 1–10 000 000 |
| `salePrice` | int cents or `null` | no | 1–10 000 000, must be below `regularPrice`; `null` ends a sale |
| `discountPercent` | int or `null` | no | 1–99; alternative to `salePrice` (not both) |
| `isEnabled` | boolean | no | default `true`; `false` takes the pack size out of the shop |
| `stockQuantity` | int 0–1 000 000 | no | the opening stock (default 0); recorded as a `restock` movement. **Only when the pack size is created**: `PATCH …/variants/{variantId}` rejects it (`400 VALIDATION_FAILED`); later changes go through `POST …/variants/{variantId}/stock` |
| `lowStockThreshold` | int 0–1 000 000 or `null` | no | the admin is warned at or below this count; `null` removes it |
| `shippingWeight` | int 1–1 000 000 or `null` | no | out of use since 2026-12-08: a pack weighs what its pack size says. Accepted, so that a panel from before keeps saving; not stored and not answered |
| `shipsSeparately` | boolean | no | `true`: every pack travels as a parcel of its own and shares no box with other goods; default `false` |

**Success Response (201):** `{ "product": { …detail… } }`

**Possible Errors:** `404 CATEGORY_NOT_FOUND`, `400 PRODUCT_PRICE_INVALID` (`details: { regularPrice, salePrice }`; both `salePrice` and `discountPercent` sent, or sale price not below regular), `400 PRODUCT_QUANTITY_INVALID`, `400 PRODUCT_VARIANT_INVALID` (pack sizes of different unit families, the same pack twice, or the same article number twice; `details` names the `families`, the `baseQuantity` or the `sku`), `409 PRODUCT_SKU_TAKEN` (an article number of another product), `409 PRODUCT_SLUG_TAKEN` (the base slug or a pack-size URL is in use by another product), `400 VALIDATION_FAILED` (also for an empty `variants` or more than 20).

### `GET /v1/admin/products/{id}`

**Permission:** `catalog.read`. **Success Response (200):** `{ "product": { …detail…, "deletable": boolean, "notDeletableReason": null | { "code": "PRODUCT_IS_ACTIVE" | "PRODUCT_IN_USE", "message" } } }`. `deletable` says whether `DELETE` would succeed now; show the delete button accordingly. **Possible Errors:** `404 PRODUCT_NOT_FOUND`.

### `PATCH /v1/admin/products/{id}`

**Purpose:** Change the product; send only what changes. Translated fields, lists and `food` are replaced as a whole. A new `slug` renames the URLs of every pack size; a new `vatRate` writes a price-history entry for every pack size; a changed `minOrderQuantity` can change the default pack size. A new `categoryId` moves the product to the last position of that category unless `sortOrder` is sent along. The pack sizes themselves (article number, barcode, pack, prices, enabled switch, threshold, stock) have endpoints of their own: `variants` is refused here (`400 VALIDATION_FAILED`).

**Permission:** `catalog.manage`. **Request Body:** the product fields of create (everything except `variants`), all optional. **Success Response (200):** `{ "product": { … } }`.

**Possible Errors:** `404 PRODUCT_NOT_FOUND`, `404 CATEGORY_NOT_FOUND`, `400 PRODUCT_QUANTITY_INVALID`, `409 PRODUCT_SLUG_TAKEN` (the new base slug, or a pack-size URL derived from it, is in use by another product), `400 VALIDATION_FAILED`.

### `DELETE /v1/admin/products/{id}`

**Purpose:** Delete a product with its pack sizes and their images for good. Only for drafts/archived products no pack size of which is part of an order (cancelled orders do not count). **Permission:** `catalog.manage`. **Success Response:** `204`.

**Possible Errors:** `404 PRODUCT_NOT_FOUND`, `409 PRODUCT_IS_ACTIVE` ("Archive the product before deleting it."), `409 PRODUCT_IN_USE` ("The product cannot be deleted. It is part of 3 order(s). Archive it instead.").

### `POST /v1/admin/products/{id}/duplicate`

**Purpose:** Copy a product: a draft with the same texts, category and food information, with its own URL and its own pack sizes. By default each pack size of the copy gets the images of the pack size with the same pack, as files of its own. The copy starts with a stock of 0 on every pack size and an empty history.

**Permission:** `catalog.manage`.

**Request Body:** `{ "slug"?: { "en"?, "de"? }, "variants"?: [ …pack sizes as in create, 1–20… ], "copyImages"?: boolean (default true) }`. Without `slug` the base slug is generated from the name. Without `variants` the copy gets the pack sizes of the original with generated article numbers, the same packs, prices, enabled switches and thresholds, and no stock.

**Success Response (201):** `{ "product": { …the new draft… } }`. **Possible Errors:** as for create, plus `404 PRODUCT_NOT_FOUND`, `503 STORAGE_UNAVAILABLE`.

### `POST /v1/admin/products/{id}/variants`

**Purpose:** Add a pack size to a product. Its unit must be of the product's unit family and its pack must not exist yet. It gets its URL from the base slug and its pack, the first entry of its price history and, with `stockQuantity`, the opening entry of its stock history. The default pack size is computed again.

**Permission:** `catalog.manage`.

**Request Body:** one pack size as in create: `{ "sku"?, "gtin"?, "packSize": { "value", "unit" }, "regularPrice", "salePrice"? | "discountPercent"?, "isEnabled"?, "stockQuantity"?, "lowStockThreshold"?, "shipsSeparately"? }`. Also `cost`, `priceMode` and `priceRule` (buying price, price mode and the price rule of the pack size itself: section 31).

**Success Response (201):** `{ "product": { …detail with the new pack size… } }`

**Possible Errors:** `400 PRODUCT_VARIANT_INVALID` (another unit family, the same pack again, or the product has 20 pack sizes already), `400 PRODUCT_PRICE_INVALID`, `409 PRODUCT_SKU_TAKEN`, `409 PRODUCT_SLUG_TAKEN` (the URL of the pack size is in use by another product), `404 PRODUCT_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `PATCH /v1/admin/products/{id}/variants/{variantId}`

**Purpose:** Change a pack size; send only what changes. `salePrice: null` ends a sale; sending neither `salePrice` nor `discountPercent` keeps the current sale. `gtin: null` and `lowStockThreshold: null` remove them. A changed `packSize` renames the URL of the pack size. `isEnabled: false` takes it out of the shop (and `true` brings it back). A changed price writes a price-history entry; the default pack size is computed again. The stock itself changes through the stock endpoint only: `stockQuantity` is refused (`400 VALIDATION_FAILED`). A `regularPrice` sent without `priceMode` makes the price the admin's (`manual`); sent together with `priceMode: "auto"` (since 2026-12-28) the price keeps following the buying price, and the margin of the pack size becomes the one that gives the price (section 31, "Regular price and margin").

**Permission:** `catalog.manage`.

**Request Body:** `{ "sku"?: string, "gtin"?: string | null, "packSize"?: { "value", "unit" }, "regularPrice"?: int, "salePrice"?: int | null, "discountPercent"?: int | null, "isEnabled"?: boolean, "lowStockThreshold"?: int | null, "shipsSeparately"?: boolean }`. Also `cost`, `priceMode` and `priceRule` (buying price, price mode and the price rule of the pack size itself: section 31).

**Success Response (200):** `{ "product": { …detail… } }`

**Possible Errors:** `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`, `400 PRODUCT_VARIANT_INVALID` (the new unit is of another family, or the new pack or article number exists on the product already), `400 PRODUCT_PRICE_INVALID` (also for a regular price below what the pack costs, sent with `priceMode: "auto"`: `details { regularPrice, lowestPrice }`), `409 PRODUCT_SKU_TAKEN`, `409 PRODUCT_SLUG_TAKEN`, `400 VALIDATION_FAILED`.

### `POST /v1/admin/products/{id}/variants/{variantId}/price-calculation`

**Purpose:** What a regular price or a margin would make of a pack size whose price follows the buying price. Saves nothing: the form of a pack size calls it while the admin types (section 31, "Regular price and margin").

**Permission:** `catalog.manage`.

**Request Body:** `{ "regularPrice"?: int, "priceRule"?: { "fulfilmentPercent"?: number | null, "marginPercent"?: number | null } | null, "cost"?: number | null, "costVatRate"?: int | null }`, each as in `PATCH …/variants/{variantId}`; a field that is left out is as stored. Send `regularPrice` to get the margin that gives it, or `priceRule` with a `marginPercent` to get the price that margin gives. `cost` and `costVatRate` only when the form holds values that are not saved yet.

**Success Response (200):** the answer to `{ "regularPrice": 1613 }` for a pack with a buying price of 9.00, 10 % fulfilment and 7 % VAT:

```json
{
  "productId": "665f1c2e9b1d4a0012ab34cd",
  "variantId": "665f1c2e9b1d4a0012ab34ce",
  "vatRate": 700,
  "cost": 900,
  "rule": { "fulfilmentPercent": 10, "marginPercent": 33.64 },
  "sources": { "fulfilmentPercent": "shop", "marginPercent": "variant" },
  "priceRule": { "marginPercent": 33.64 },
  "regularPrice": 1612,
  "requestedPrice": 1613,
  "exact": false,
  "calculated": {
    "cost": 900,
    "fulfilment": 100,
    "buyingTotal": 1000,
    "supplierVat": 70,
    "supplierPayment": 1070,
    "margin": 507,
    "net": 1507,
    "vat": 105,
    "price": 1612,
    "netVat": 35
  }
}
```

`rule` is the rule the pack size would be calculated by and `sources` where each value comes from (`shop`, `category`, `product`, `variant`). `priceRule` holds the values the pack size would set itself: what a save stores. `regularPrice` is the price the calculation gives, in cents with VAT. `requestedPrice` is the price the margin was worked out from, or null when the margin was not worked out from a price. `exact: false` says that no margin gives the price asked for and `regularPrice` is the nearest one. `calculated` holds the steps, as in `GET /v1/admin/supply/products/{id}/pricing`. Without a buying price `cost`, `rule`, `sources`, `regularPrice` and `calculated` are null and `exact` is true.

**Possible Errors:** `400 PRODUCT_PRICE_INVALID` (the regular price is below what the pack costs; `details { regularPrice, lowestPrice }`), `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `DELETE /v1/admin/products/{id}/variants/{variantId}`

**Purpose:** Remove a pack size for good, with its price history (its stock history is kept). Not the last pack size of a product, and not one that an order holds (cancelled orders do not count): disable those instead (`isEnabled: false`).

**Permission:** `catalog.manage`. **Success Response (200):** `{ "product": { …detail without the pack size… } }`.

**Possible Errors:** `409 PRODUCT_VARIANT_LAST` ("A product needs at least one pack size. Disable it, or delete the product."), `409 PRODUCT_VARIANT_IN_USE` ("The pack size cannot be removed. It is part of 3 order(s). Disable it instead."), `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`.

### `GET /v1/admin/products/{id}/variants/{variantId}/price-history`

**Purpose:** Every price the pack size had, newest first (max 200): one entry when the pack size was created, one for every price change, one for every change of the product's VAT rate.

**Permission:** `catalog.read`.

**Success Response (200):**

```json
{ "items": [ { "regularPrice": 2499, "salePrice": 1999, "price": 1999, "vatRate": 700, "changedBy": "66f1…", "changedAt": "2026-09-20T09:30:00.000Z" } ] }
```

**Possible Errors:** `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`.

### `POST /v1/admin/products/{id}/variants/{variantId}/stock`

**Purpose:** Set or adjust the stock of one pack size. `quantity` sets the exact count (after counting the shelf); `delta` adds (positive) or removes (negative) units. Send one of the two. The other pack sizes of the product are not touched; the default pack size is computed again.

**Permission:** `catalog.manage`.

**Request Body:** `{ "delta": -4, "note": "Broken bags" }` or `{ "quantity": 120, "note": "Counted" }`. `quantity` 0–1 000 000, `delta` −1 000 000 to 1 000 000, `note` ≤500 characters (optional).

**Success Response (200):**

```json
{
  "product": { "…product detail…": "" },
  "movement": { "id": "66f9…", "variantId": "66f3…", "sku": "RF-00042", "reason": "adjustment", "delta": -4, "quantityAfter": 116, "orderId": null, "orderNumber": null, "adminId": "66f1…", "admin": { "id": "66f1…", "name": "Priya" }, "note": "Broken bags", "createdAt": "…" }
}
```

`movement` is `null` when nothing changed (the same count again). A positive `delta` is recorded as `restock`, a negative `delta` and every `quantity` as `adjustment`.

**Possible Errors:** `400 STOCK_CHANGE_INVALID` (both or neither of `quantity` and `delta`), `409 STOCK_INSUFFICIENT` (removing more than there is; `details: { productId, variantId, sku, available, wanted }`), `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `GET /v1/admin/products/{id}/variants/{variantId}/stock/movements`

**Purpose:** The stock history of one pack size, newest first.

**Permission:** `catalog.read`.

**Parameters (query):** `limit` 1–100 (default 25), `cursor`, `sort` (`createdAt:asc|desc`; default newest first).

**Success Response (200):** `{ "items": [ { "…stock movement (8.1)…": "" } ], "nextCursor": "…" | null }`. **Possible Errors:** `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`.

### Images of a pack size

Images belong to **one pack size**; the product itself has none. The 5 kg bag and the 10 kg bag of a product each have their own gallery of at most 8 images with one main image. Images are optional: a product can be activated without any, and a pack size without images is shown in the shop with the placeholder, never with the image of another pack size. [product-images.md](../features/product-images.md) has the rules, the changes to the shop API and what the panel and the website have to build. The endpoints `…/products/{id}/images…` of before 2026-11-11 are gone and answer `404`.

All of these need `catalog.manage` and answer `{ "product": { … } }`, the whole admin product.

**One size for every product (2026-12-20).** An uploaded picture of a product on a plain, nearly white or transparent ground is brought to one size: its margin is cut off, the product is put in the middle of a square of pure white with its longer side taking 90 % of it, and what was left of the old ground becomes white. The three sizes are then squares (`width` equal to `height`); the product is never enlarged, so `large` can be smaller than 1600. A picture without such a ground (a photo, a coloured ground, a pack that fills the picture into its corners) is stored as it came, in its own proportions. The image says which happened as `framing`. With `?keepAsUploaded=true` on the upload or the replacement nothing is cut off. The upload is not kept, so there is no switch for a stored picture: replace it with its file. The pictures stored before are brought to one size by a command on the server ([product-images.md](../features/product-images.md#one-size-for-every-product)).

**Old files stay for a day.** Replacing or deleting an image changes the answers of the API at once. The files of the old image stay reachable for 24 hours and are deleted then: the shop keeps a page for some minutes before it builds it again, and such a page shows the old picture until then, never a broken one. The same holds for the pictures of categories, banners, the blog and the wholesale catalogue. Uploading again does not make the shop show the new picture sooner.

### `POST /v1/admin/products/{id}/variants/{variantId}/images`

**Purpose:** Upload one or more images (JPEG, PNG, WebP) to a pack size. The first image of a pack size becomes its main image. All-or-nothing: if one file is refused, nothing is stored, and the error names every refused file.

**Request:** `multipart/form-data`, field `files` (1–10 files, ≤10 MB each, ≥200 px each side, ≤40 megapixels). At most 8 images per pack size. Query `keepAsUploaded` (`true` | `false`, default `false`): store every file of the request as it came, without cutting its margin off (`framing: "kept"`).

**Success Response (201):** `{ "product": { … } }`

**Possible Errors:** `400 IMAGE_REQUIRED`, `400 IMAGE_LIMIT_REACHED` (`details: { maximum: 8, remaining }`), `400 IMAGE_FORMAT_NOT_ALLOWED`, `400 IMAGE_DIMENSIONS_INVALID`, `400 IMAGE_INVALID` — on these three the code and `details` are those of the first refused file, and `details.files` lists every refused file: `[ { "name": "photo-2.gif", "code": "IMAGE_FORMAT_NOT_ALLOWED", "bytes": 48213 }, { "name": "photo-3.jpg", "code": "IMAGE_DIMENSIONS_INVALID", "bytes": 9120, "width": 150, "height": 900 } ]` (`name` as the browser sent it) — `413 FILE_TOO_LARGE`, `400 BAD_REQUEST` (more than 10 files or wrong field name), `503 STORAGE_UNAVAILABLE`, `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`.

### `POST /v1/admin/products/{id}/variants/{variantId}/images/copy`

**Purpose:** Show images of another pack size of the same product on this one too, without storing a file twice. **Request Body:** `{ "fromVariantId": "…", "imageIds"?: [ "…" ] }`; without `imageIds`, all images of that pack size. The copies go to the end of the gallery. Each is an image of its own (own `id`, order, main-image setting, description) that points to the same files, so the two have the same `url`. An image this pack size shows already is left out, which makes the call repeatable. Deleting or replacing the image on one pack size leaves the other as it is; the files are deleted when no pack size of the product shows them any more, a day later.

**Success Response (200):** `{ "product": { … } }`. **Possible Errors:** `400 IMAGE_LIMIT_REACHED` (the pack size would have more than 8), `400 VALIDATION_FAILED` (`fromVariantId` is the pack size itself), `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND` (either pack size), `404 IMAGE_NOT_FOUND` (an id of `imageIds` is not an image of `fromVariantId`), `409 IMAGE_ORDER_INVALID` (the images changed in the meantime).

### `PUT /v1/admin/products/{id}/variants/{variantId}/images/order`

**Purpose:** Set the order of the images of a pack size. **Request Body:** `{ "orderedIds": [ …every image id of the pack size, new order… ] }`. **Success Response (200):** `{ "product": { … } }`.

**Possible Errors:** `400 IMAGE_ORDER_INVALID` (`details: { expected: [ids] }`), `409 IMAGE_ORDER_INVALID` ("The images changed in the meantime. Load the product again."), `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`.

### `PUT /v1/admin/products/{id}/variants/{variantId}/images/{imageId}`

**Purpose:** Replace the file of an image (position, description and main-image setting are kept). Only this pack size shows the new file: a pack size the image was copied to keeps the old one. **Request:** multipart field `file`; query `keepAsUploaded` as for the upload. The new file is brought to one size like an upload, whatever the old one was. **Success Response (200):** `{ "product": { … } }`. **Possible Errors:** as upload, plus `404 IMAGE_NOT_FOUND`.

### `PATCH /v1/admin/products/{id}/variants/{variantId}/images/{imageId}`

**Purpose:** Change the description or make it the main image of the pack size. **Request Body:** `{ "alt"?: { "en"?, "de"? }, "isPrimary"?: true }` (`isPrimary` may only be `true`). **Success Response (200):** `{ "product": { … } }`. **Possible Errors:** `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`, `404 IMAGE_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `DELETE /v1/admin/products/{id}/variants/{variantId}/images/{imageId}`

**Purpose:** Take an image off a pack size (the first remaining one becomes main). **Success Response (200):** `{ "product": { … } }`. **Possible Errors:** `404 PRODUCT_NOT_FOUND`, `404 PRODUCT_VARIANT_NOT_FOUND`, `404 IMAGE_NOT_FOUND`.

### 8.2 Import and export of the catalogue (CSV, Excel)

The panel reads a spreadsheet and sends its rows; the API checks them, previews what would happen, and writes them once the admin confirms. The export gives the same columns back, so a file can be edited and imported again. The columns, the rules and the flow for the panel are in [catalogue-import-export.md](../features/catalogue-import-export.md); [categories-example.csv](../examples/categories-example.csv) and [products-example.csv](../examples/products-example.csv) hold every column with sample rows.

The product sheet has **one row per pack size**. Rows with the same `slug_en` (or, without a slug, the same `name_en`) belong to one product; the columns of the product (name, slug, texts, brand, category, VAT rate, status, switches, sort order, order quantities, storage type, food information, tags, keywords, SEO) are read from its first row in the file, and the later rows contribute only the columns of their pack size: `sku`, `gtin`, `pack_value`, `pack_unit`, `variant_enabled` (yes/no, default yes), `regular_price`, `sale_price`, `discount_percent`, `stock_quantity`, `low_stock_threshold`, `ships_separately`. The first row of a new product creates it with that pack size; the other rows add theirs (a further pack size needs an article number). A row whose article number exists updates that pack size, and the product columns too when it is the first row of its product in the file. A row without an article number on a product that exists names its pack size by the pack (or the only pack size there is). A sheet of single-size products imports unchanged.

The stock columns: `stock_quantity` (the exact count of the pack size) and `low_stock_threshold` (empty or `0` removes the threshold). A changed count is recorded as an `import` movement with the note "CSV import"; a new pack size with a count starts its history with a `restock` movement.

The shipping column: `ships_separately` (`yes` / `no`: every pack travels as a parcel of its own); a change is reported as `shipsSeparately`. The column `shipping_weight_kg` is gone since 2026-12-08 (a pack weighs what its pack size says): the export does not write it, and a file that still has it imports with the column ignored and named in `unknownColumns`.

### `POST /v1/admin/catalog/import/preview`

**Purpose:** What an import would do, row by row. Nothing is written.

**Permission:** `catalog.manage`.

**Request Body:** `{ "categories"?: Row[], "products"?: Row[], "existing"?: "skip" | "update" }`. A `Row` is one object per row of the file, the column names as keys, the cells as text (numbers and booleans are accepted too). At most 2,000 rows per type. `existing` says what happens to a row that matches a record: `skip` (default) leaves it alone, `update` changes the fields the row provides. Categories are matched by `slug_en` (or the slug the name would get); products by `slug_en` (or the slug the name would get) and their pack sizes by `sku` (or by the pack). With `existing: skip`, an existing pack size is skipped, but a new pack size of an existing product is still added.

**Success Response (200):**

```json
{
  "categories": {
    "summary": { "total": 3, "create": 2, "update": 0, "skip": 1, "unchanged": 0, "error": 0 },
    "rows": [
      { "row": 1, "key": "basmati", "name": "Basmati", "action": "create", "id": null, "changes": [], "problems": [] },
      { "row": 2, "key": "rice-and-grains", "name": "Rice & Grains", "action": "skip", "id": "66f0…", "changes": [], "problems": [] },
      { "row": 3, "key": "snacks", "name": "Snacks", "action": "error", "id": null, "changes": [], "problems": ["parent_slug: \"nowhere\" is neither an existing category nor a row of this file"] }
    ],
    "unknownColumns": []
  },
  "products": { "summary": { "…": "" }, "rows": [ { "row": 1, "key": "RF-00042", "name": "Basmati Rice", "action": "update", "id": "66f3…", "variantId": "66f2…", "changes": ["stock", "lowStockThreshold"], "problems": [] } ], "unknownColumns": ["colour"] },
  "applied": false,
  "stoppedAt": null
}
```

`row` counts from 1 for the first data row. `action` ∈ `create`, `update` (`changes` names the fields; `variant` for a pack size that is added to a product), `skip`, `unchanged`, `error` (`problems` says what; the row is never written). Product rows carry `id` (the product) and `variantId` (the pack size the row matched or created); in the preview each is `null` when the row would create it. `unknownColumns` lists headers the import ignores. Images, article numbers of existing pack sizes and the price history are never changed by an import.

**Possible Errors:** `400 VALIDATION_FAILED` (more than 2,000 rows, or a body that is not rows).

### `POST /v1/admin/catalog/import`

**Purpose:** Write the rows of the same body. Categories first, parents before children; then products, the row that creates a product before the rows that add its pack sizes, whatever the order of the file. A row may refer to a category or product another row creates.

**Permission:** `catalog.manage`.

**Success Response (200):** the preview shape with `"applied": true`, the ids of created records in `id`, and `"stoppedAt": null` or `{ "type": "categories" | "products", "row": 7 }`: the import stops at the first row that fails while writing; that row is `error` with the reason, the rows before it are written, the rows after it are `skip` with "Not written: the import stopped earlier." Importing the same file again is safe: what exists is matched and skipped or updated.

### `GET /v1/admin/catalog/export?type=categories|products`

**Purpose:** Every category or product as flat rows in the columns of the import.

**Permission:** `catalog.read`.

**Success Response (200):** `{ "type": "products", "columns": ["sku", "gtin", …, "pack_value", "pack_unit", "variant_enabled", …, "stock_quantity", "low_stock_threshold", …], "rows": [ { "sku": "RF-00001", "slug_en": "basmati-rice", "pack_value": "1", "pack_unit": "kg", "variant_enabled": "yes", "regular_price": "5.49", "vat_rate": "7", "is_available": "yes", "stock_quantity": "40", "low_stock_threshold": "", "tags": "vegan|new", … } ] }`. Every cell is a string in the writing of the import; categories in display order; one row per pack size, products by base slug and their pack sizes smallest first, the product columns repeated on every row. The panel writes the `.xlsx` or `.csv` file. The rows import again as `unchanged`.

---

## 9. Orders

An order is created by the customer at checkout and confirmed by the payment. The admin moves it through processing, dispatch and delivery, sets the delivery method and the tracking number, corrects delivered quantities, or cancels it. Everything the customer saw when paying is copied into the order (names, prices, VAT, the fee, the address): what changes in the catalogue afterwards does not change the order.

**How an order comes about.** `POST /v1/store/checkout` prices the cart again, checks that every line is in stock (without reserving anything), creates the order as `pending_payment` and opens a Stripe payment page on which the bank approves the amount. When Stripe reports the approval (webhook, or the customer's return to the shop), the API takes the stock of every item, captures the money, issues the invoice, sets the order to `confirmed` with the payment `paid`, empties the cart and sends the confirmation with the invoice PDF. If an item sold out in the meantime, nothing is charged: the approval is let go of and the order is cancelled with the reason `sold_out`. An order whose payment page expired is cancelled by the cleanup job with the reason `payment_not_completed` (section 16); the customer can open a new page for a pending order whose page expired or whose payment failed, and can give up a pending order at any time.

### 9.1 Statuses and transitions

`status`: `pending_payment`, `confirmed`, `processing`, `dispatched`, `delivered`, `cancelled`, `returned`.

```
pending_payment → confirmed (by the payment, never by hand), cancelled
confirmed       → processing, dispatched
processing      → confirmed, dispatched
dispatched      → processing, delivered
delivered       → dispatched
returned, cancelled → (none)
```

Forward steps are `processing`, `dispatched`, `delivered`; one step back corrects a mistake and tells the customer nothing. `allowedStatuses` in the order detail is authoritative (`[]` for a pending order: the payment confirms it). `cancelled` has its own endpoint: the admin can cancel in `pending_payment`, `confirmed`, `processing` and `dispatched` (`canCancel`); after delivery the way back is a return. `returned` is set when a completed return brought everything of a delivered order back. Delivery method/tracking and quantity corrections are possible in `confirmed`, `processing`, `dispatched` and `delivered`.

Customers can cancel by the rule in `settings.orderPolicy.customerCancellation`: `never` = only while `pending_payment`, `while_confirmed` = also while `confirmed`, `until_dispatched` (default) = also while `processing`.

`paymentStatus`: `pending` (the customer has not paid yet), `authorized` (the bank approved the amount; the stock is being taken and the money captured), `paid` (captured), `failed` (the last attempt did not go through, or the page expired; the customer can pay again), `refunded` (everything that was paid went back). Section 11 has the details.

### 9.2 Order objects

**Summary** (lists, attention):

```json
{
  "id": "66f0…",
  "orderNumber": "RF-1084",
  "status": "dispatched",
  "paymentStatus": "paid",
  "placedAt": "2026-09-28T10:15:00.000Z",
  "customer": { "id": "66e1…", "email": "priya@example.com", "firstName": "Priya", "lastName": "Shah", "phone": "+49…", "name": "Priya Shah" },
  "discountCode": null,
  "total": 3097,
  "finalTotal": 3097,
  "paidAmount": 3097,
  "currency": "EUR",
  "lineCount": 2,
  "itemCount": 3,
  "city": "Frankfurt am Main",
  "postalCode": "60311",
  "delivery": {
    "method": "dhl", "trackingNumber": "00340434161094015902",
    "trackingUrl": "https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html?piececode=00340434161094015902&lang=en",
    "dispatchedAt": "2026-10-21T08:00:00.000Z", "deliveredAt": null
  }
}
```

`customer.firstName/lastName/phone` may be absent; `name` is `null` when both names are missing. `total` = agreed bill, `finalTotal` = after corrections and returns (the invoiced amount minus credit notes), `paidAmount` = what was captured. `trackingUrl` is the carrier's page for DHL and Hermes, `null` for delivery by Radhe Foods and while there is no tracking number.

**Detail** = summary plus:

```json
{
  "language": "de",
  "items": [
    {
      "productId": "66e9…", "variantId": "66ea…", "sku": "ATTA-5KG",
      "name": { "en": "Chakki Atta", "de": "Chakki Atta" },
      "displayName": "Chakki Atta (5 kg)",
      "packSize": { "value": 5, "unit": "kg", "label": "5 kg" },
      "imageUrl": "https://cdn…/small.webp",
      "quantity": 2, "unitPrice": 1299, "regularUnitPrice": 1499, "lineTotal": 2598,
      "vatRate": 700, "vatPercent": 7, "vatAmount": 170,
      "deliveredQuantity": 2, "returnedQuantity": 0, "finalLineTotal": 2598
    }
  ],
  "totals": { "currency": "EUR", "subtotal": 2598, "deliveryFee": 499, "total": 3097, "netTotal": 2894, "vatTotal": 203, "vat": [ { "vatRate": 700, "gross": 3097, "net": 2894, "vat": 203 } ] },
  "finalTotals": { "…same shape…": "" },
  "adjustments": [ { "productId": "66e9…", "variantId": "66ea…", "sku": "ATTA-5KG", "from": 2, "to": 1, "reason": "damaged", "note": "box crushed", "adminId": "66d0…", "admin": { "id": "66d0…", "name": "Vrushabh" }, "at": "…" } ],
  "deliveryAddress": { "firstName": "Priya", "lastName": "Shah", "street": "Hauptstraße", "houseNumber": "12", "postalCode": "60311", "city": "Frankfurt am Main", "countryCode": "DE" },
  "billingAddress": { "firstName": "Priya", "lastName": "Shah", "street": "Hauptstraße", "houseNumber": "12", "postalCode": "60311", "city": "Frankfurt am Main", "countryCode": "DE" },
  "billingSameAsDelivery": true,
  "note": null,
  "payment": { "…admin payment block (11.1)…": "" },
  "canCancel": true,
  "allowedStatuses": ["processing", "delivered"],
  "cancellation": null,
  "consent": { "acceptedAt": "…", "documents": [ { "type": "terms", "version": 3, "documentId": "66c0…" }, { "type": "privacy", "version": 2, "documentId": "66c1…" } ], "applicable": [ { "type": "withdrawal", "version": 1, "documentId": "66c2…" } ], "ip": "203.0.113.5", "userAgent": "Mozilla/5.0 …" },
  "statusHistory": [
    { "field": "order", "from": null, "to": "pending_payment", "at": "…", "by": "customer", "adminId": null, "admin": null, "note": null },
    { "field": "payment", "from": "pending", "to": "authorized", "at": "…", "by": "system", "adminId": null, "admin": null, "note": "Stripe pi_…" },
    { "field": "order", "from": "pending_payment", "to": "confirmed", "at": "…", "by": "system", "adminId": null, "admin": null, "note": "Payment received" },
    { "field": "payment", "from": "authorized", "to": "paid", "at": "…", "by": "system", "adminId": null, "admin": null, "note": "Stripe card pi_…" },
    { "field": "order", "from": "confirmed", "to": "processing", "at": "…", "by": "admin", "adminId": "66d0…", "admin": { "id": "66d0…", "name": "Vrushabh" }, "note": "Packing now" },
    { "field": "delivery", "from": "radhe_delivery", "to": "dhl", "at": "…", "by": "admin", "adminId": "66d0…", "admin": { "id": "66d0…", "name": "Vrushabh" }, "note": null },
    { "field": "order", "from": "processing", "to": "dispatched", "at": "…", "by": "admin", "adminId": "66d0…", "admin": { "id": "66d0…", "name": "Vrushabh" }, "note": null }
  ],
  "updatedAt": "…"
}
```

- `items[]`: one line per pack size that was bought; `variantId` names the pack size (the key of the correction endpoint and of return decisions), `productId` its product. `name`, `displayName` ("Chakki Atta (5 kg)", English), `packSize` and the prices are the snapshot of the order, not the catalogue of today. `regularUnitPrice` is the crossed-out price when the unit price was a reduced one, else `null`. `finalLineTotal` is the price of the units that were delivered and kept.
- `deliveryAddress` keys `company`, `additionalLine`, `phone` are absent when unset.
- `totals` and `finalTotals` carry `regularSubtotal` and `productDiscount` (since 2026-12-26): the goods at their regular prices and what reduced prices took off, in cents, with `regularSubtotal − productDiscount = subtotal`. Worked out from the prices the order keeps, for older orders too; nothing stored changed. The bill of the order page reads, like the invoice: Subtotal (`regularSubtotal`), Product discount (`−productDiscount`, only when above 0), Discount with its code, coins, delivery, total.
- `billingAddress` (since 2026-12-25) is who the invoice is made out to, and always an address: the one the customer typed at the checkout (the keys of `deliveryAddress` without `phone`), or the delivery address itself where the customer gave no other. `billingSameAsDelivery` is `true` when the order has one address, as every order from before has. The panel cannot change either address. Section 45.
- `note` is the customer's note at checkout. `adjustments[].note` is internal; the customer sees the reason only.
- `cancellation`: `null` or `{ reason, text, by: "customer" | "admin" | "system", adminId, admin, at }`. Reasons: section 17.2.
- `statusHistory[].field` ∈ `order`, `payment`, `delivery` (the method changed: `from`/`to` are methods); `by` ∈ `customer`, `admin`, `system`. Payment entries use `to` values `authorized`, `paid`, `failed`, `credited` (a credit note was issued; `note` names it), `refunded` (a refund completed; `note` names it).

### `GET /v1/admin/orders`

**Purpose:** Orders, newest first, with filters.

**Permission:** `orders.read`.

**Parameters (query, all optional):**

| Field | Type | Description |
| ----- | ---- | ----------- |
| `status` | order status | e.g. `confirmed` = paid, waiting to be prepared |
| `paymentStatus` | payment status | e.g. `failed` |
| `customerId` | ObjectId | |
| `email` | email | the customer's email (unknown email → empty list) |
| `orderNumber` | `RF-1084` | exactly one order (any case) |
| `deliveryMethod` | `radhe_delivery` \| `dhl` \| `hermes` | |
| `needsRefund` | boolean | `true`: paid orders whose money waits for the admin: cancelled and not refunded in full, or credited by a correction or a return beyond what was refunded (section 11) |
| `q` | string 1–100 | words of the order number, the customer's name, email or phone; every word must begin a word of the order (`RF-10`, `schmidt`, `anna@exam`, `49151`) |
| `sort` | `createdAt` \| `total` \| `status` \| `paymentStatus`, with `:asc` or `:desc` | default `createdAt:desc`; `total` is the final bill |
| `limit`, `cursor` | | cursor pagination |

**Success Response (200):** `{ "items": [ …summaries… ], "nextCursor": "66f0…" | null }`.

### `GET /v1/admin/orders/count`

**Permission:** `orders.read`. **Parameters:** the filters of the list (`status`, `paymentStatus`, `customerId`, `email`, `orderNumber`, `deliveryMethod`, `needsRefund`, `q`). **Success Response (200):** `{ "total": 312 }` (`0` for an unknown email).

### `POST /v1/admin/orders/bulk/status`

**Purpose:** Chosen orders on to a status, along the normal way only: `processing` from `confirmed`, `dispatched` from `confirmed` or `processing`, `delivered` from `dispatched`. Orders in any other status are left where they are. Each customer whose order was dispatched or delivered is notified. Every order is answered.

**Permission:** `orders.manage`. **Request Body:** `{ "orderIds": ObjectId[] (1–500), "status": "processing" | "dispatched" | "delivered", "note"?: string (≤500) }`.

**Success Response (200):**

```json
{
  "status": "dispatched",
  "changed": 2,
  "results": [
    { "orderId": "66f0…", "orderNumber": "RF-1084", "changed": true, "reason": null },
    { "orderId": "66f1…", "orderNumber": "RF-1085", "changed": false, "reason": "An order that is \"cancelled\" cannot be set to \"dispatched\"." },
    { "orderId": "66f2…", "orderNumber": null, "changed": false, "reason": "Order not found." }
  ]
}
```

`changed` counts the orders that moved; `results` has one entry per id sent (duplicates are answered once), in the order sent. Each changed order gets a `statusHistory` entry with the note. **Possible Errors:** `400 VALIDATION_FAILED` (empty list, a status outside the three, a malformed id).

### `POST /v1/admin/orders/bulk/delivery-method`

**Purpose:** The delivery method of chosen orders that are `confirmed`, `processing`, `dispatched` or `delivered`. Tracking numbers of orders whose method changes are removed. Every order is answered as above; `reason` is "The delivery of an order that is \"cancelled\" cannot be changed." or "The order is delivered by \"dhl\" already.".

**Permission:** `orders.manage`. **Request Body:** `{ "orderIds": ObjectId[] (1–500), "method": "radhe_delivery" | "dhl" | "hermes", "note"?: string (≤500) }`. **Success Response (200):** `{ "method": "dhl", "changed": 3, "results": [ … ] }`.

### `GET /v1/admin/orders/{id}`

**Permission:** `orders.read`. **Success Response (200):** `{ "order": { …detail… } }`. **Possible Errors:** `404 ORDER_NOT_FOUND`.

### `GET /v1/admin/orders/{id}/packing-list`

**Purpose:** The packing list of an order as a PDF, for the warehouse and for fulfilment partners: the logo of the shop, the order number and date, the name and the email address of the customer, the delivery address, one row per pack size with its picture, its name with the pack size, brand and article number, and the number of packs, and at the end the number of products and packs and the **total weight** (pack size times packs, without packaging; "Incomplete: …" when a pack size sold by the piece states no weight, "Not available" when none does). **No price, discount, VAT, delivery fee, payment or total of money, and no phone number of the customer.** Drawn from the order as it was placed, in the look of the shop; the panel shows the file and styles nothing. [orders](../features/orders.md), section 3.1.

**Permission:** `orders.read`.

| Query | Values | Meaning |
| --- | --- | --- |
| `download` | `true` \| `false` (default) | `true`: the browser saves the file (`Content-Disposition: attachment`); otherwise it shows it (`inline`) |
| `locale` | `en` (default) \| `de` | the language of the labels, the product names, the date and the country |

**Success Response (200):** the file itself, not JSON. Headers: `Content-Type: application/pdf`, `Content-Disposition: inline; filename="packing-list-RF-1042.pdf"` (or `attachment; …`), `Cache-Control: private, no-store`. A4, one or more pages. A row whose picture is not there shows an empty frame. The number of packs is `deliveredQuantity`: what was ordered, or what the shop corrected it to (the ordered number is then printed beside it).

**Possible Errors** (JSON, as everywhere): `401` without a session, `403 ADMIN_PERMISSION_DENIED` without `orders.read`, `400 VALIDATION_FAILED` (an id that is none, an unknown `locale`, a `download` that is not a boolean), `404 ORDER_NOT_FOUND`, `409 ORDER_NOT_PACKABLE` with `details.status` for an order that waits for its payment (`pending_payment`) or was cancelled.

**In the panel:** the request needs the admin session, like the PDF of an invoice (section 12) or of a quotation: fetch it with the session and `Accept: application/pdf`, show the file in the panel's PDF viewer for "Packing list", and save the same file for "Download" (or ask for it with `download=true`). Show the action only for orders in `confirmed`, `processing`, `dispatched`, `delivered` or `returned`.

### `POST /v1/admin/orders/{id}/status`

**Purpose:** Give an order another status (see 9.1). Asking for the status the order has changes nothing. Forward steps tell the customer: `dispatched` sends the "on its way" email with the tracking number and link (WhatsApp too, when opted in), `delivered` the delivery email; `processing` and every step back send nothing. `dispatched` sets `delivery.dispatchedAt` (and clears `deliveredAt`), `delivered` sets `deliveredAt`; a step back to `processing` or `confirmed` clears both times.

**Permission:** `orders.manage`.

**Request Body:** `{ "status": "confirmed" | "processing" | "dispatched" | "delivered", "trackingNumber"?: string (`^[A-Za-z0-9-]{4,60}$`), "note"?: string (≤500) }` (`confirmed` only as the step back from `processing`; `trackingNumber` is handy when dispatching).

**Success Response (200):** `{ "order": { …detail… } }`

**Possible Errors:** `409 ORDER_TRANSITION_NOT_ALLOWED` (`details: { from, to, allowed }`; `allowed` is `[]` for a pending order, which only its payment confirms), `409 ORDER_CHANGED_MEANWHILE`, `404 ORDER_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `PATCH /v1/admin/orders/{id}/delivery`

**Purpose:** Set the delivery method and/or tracking number. Changing the method removes the tracking number (it belongs to one carrier). A changed method is recorded in `statusHistory` (`field: "delivery"`, with the note); a tracking number alone is not.

**Permission:** `orders.manage`. **Request Body:** `{ "method"?: delivery method, "trackingNumber"?: string | null (`null` removes it), "note"?: string (≤500) }`. **Success Response (200):** `{ "order": { … } }`.

**Possible Errors:** `409 ORDER_CANNOT_BE_CHANGED` (`details: { status, allowedIn }` – e.g. a pending or cancelled order), `409 ORDER_CHANGED_MEANWHILE`, `404 ORDER_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `PATCH /v1/admin/orders/{id}/items/{variantId}`

**Purpose:** Correct how many units of a pack size were delivered (missing/damaged). `{variantId}` is `items[].variantId` of the order. The final bill follows; the agreed bill and the delivery fee stay. A credit note is issued in the same transaction (every confirmed order has an invoice), the units that were not delivered go back to the stock (movement `release`), and the order waits for a refund of the credited amount (`payment.needsRefund`, section 11). The delivered quantity cannot go below what was returned already.

**Permission:** `orders.manage`.

**Request Body:** `{ "deliveredQuantity": 1, "reason": "missing" | "damaged" | "wrong_item" | "customer_complaint" | "other", "note"?: string (≤1000, internal) }`

**Success Response (200):** `{ "order": { … } }` (unchanged when `deliveredQuantity` is the current one).

**Possible Errors:** `404 ORDER_ITEM_NOT_FOUND` ("The order has no such pack size."), `400 ORDER_QUANTITY_INVALID` (`details: { min: returnedQuantity, max: quantity }`), `409 ORDER_CANNOT_BE_CHANGED` (`details: { status, allowedIn }`), `409 ORDER_CHANGED_MEANWHILE`, `404 ORDER_NOT_FOUND`.

### `POST /v1/admin/orders/{id}/cancel`

**Purpose:** Cancel an order that is not delivered yet. The units go back to the stock (movement `cancel`) when they were taken; an open payment page is expired and an approval that was not captured is let go of; the customer gets the cancellation email. What was paid waits for a refund that the admin decides (`payment.needsRefund`, `GET /v1/admin/orders?needsRefund=true`). Cancelling a cancelled order changes nothing.

**Permission:** `orders.manage`.

**Request Body:** `{ "reason": "customer_request" | "product_unavailable" | "duplicate_order" | "suspected_misuse" | "other", "text"?: string (≤1000) }`

**Success Response (200):** `{ "order": { … } }`. **Possible Errors:** `409 ORDER_CANNOT_BE_CANCELLED` (`details: { status }` – delivered or returned), `409 ORDER_CHANGED_MEANWHILE` with `details: { settling: true }` (the bank approved the payment and the money is being captured at this moment; try again a few seconds later, the order is then confirmed and can be cancelled), `404 ORDER_NOT_FOUND`, `400 VALIDATION_FAILED` (a reason of the customer's list).

---

## 10. Returns

Customers ask to send single products back after delivery, within `settings.returnPolicy.windowDays` of the delivery; the admin approves (possibly fewer units), rejects, and completes the return once the goods are back, which lowers the final bill (credit note) and makes the order wait for a refund.

### 10.1 Statuses and reasons

```
requested → approved, rejected, cancelled (by the customer)
approved  → completed, rejected
rejected / completed / cancelled → (none)
```

Reasons: `damaged`, `wrong_item`, `quality`, `not_as_described`, `changed_mind`, `other`.

### 10.2 The return object

```json
{
  "id": "66fa…",
  "returnNumber": "RF-1084-R1",
  "orderId": "66f0…",
  "orderNumber": "RF-1084",
  "customerId": "66e1…",
  "customer": { "id": "66e1…", "name": "Priya Shah", "email": "priya@example.com" },
  "status": "approved",
  "requestedAt": "…", "decidedAt": "…", "completedAt": null,
  "items": [
    { "productId": "66e9…", "variantId": "66ea…", "sku": "ATTA-5KG", "name": { "en": "Chakki Atta", "de": "Chakki Atta" }, "packSize": { "value": 5, "unit": "kg", "label": "5 kg" }, "quantity": 1, "approvedQuantity": 1, "unitPrice": 1299, "vatRate": 700, "reason": "damaged", "comment": "Bag was torn" }
  ],
  "requestedAmount": 1299,
  "customerComment": "Please pick up on Monday.",
  "decisionNote": "We will collect it with the next delivery.",
  "internalNote": null,
  "creditAmount": null,
  "restockedAt": null,
  "statusHistory": [ { "from": null, "to": "requested", "at": "…", "by": "customer", "adminId": null, "admin": null, "note": null } ],
  "updatedAt": "…"
}
```

`withdrawalId` (string or `null`, since 2026-12-26; not shown above): the declaration of withdrawal that opened this return (section 43.1). Such a return is `approved` from the start, carries the reason `changed_mind` on every line and is not bound to the return window; show "From a withdrawal" with a link.

`items[]` are per pack size of the order: `variantId` is the `variantId` of the order item (the key of the approve body), `productId` its product; name and pack size are the snapshot of the order. `decisionNote` is what the customer reads; `internalNote` is not shown to the customer. `approvedQuantity` is `null` until approved. `creditAmount` is set on completion (the cents the final bill went down by, delivery fee included when everything came back). `restockedAt` is set when the admin completed the return with `restock: true`, else `null`.

### `GET /v1/admin/returns`

**Permission:** `orders.read`. **Parameters (query):** `status`, `orderNumber` (any case), `customerId`, `sort` (`createdAt` | `status`, with `:asc`/`:desc`), `limit`, `cursor`. **Success Response (200):** `{ "items": [ … ], "nextCursor" }` (`status=requested` = waiting for a decision).

### `GET /v1/admin/returns/count`

**Permission:** `orders.read`. **Parameters:** `status`, `orderNumber`, `customerId`. **Success Response (200):** `{ "total": 4 }`.

### `GET /v1/admin/returns/{id}`

**Permission:** `orders.read`. **Success Response (200):** `{ "return": { … } }`. **Possible Errors:** `404 RETURN_NOT_FOUND`.

### `POST /v1/admin/returns/{id}/approve`

**Purpose:** Accept the return, as asked or with other quantities (`0` declines a product). The order does not change yet. The customer is notified (`return_approved`).

**Permission:** `orders.manage`.

**Request Body:** `{ "items"?: [ { "variantId": "…", "quantity": 0–10000 } ], "note"?: string (≤1000, to the customer), "internalNote"?: string (≤2000) }` — `variantId` is that of an item of the return; leave `items` out to accept the requested quantities.

**Success Response (200):** `{ "return": { … } }` (unchanged when approved already)

**Possible Errors:** `409 RETURN_TRANSITION_NOT_ALLOWED` (`details: { from, to }`), `400 RETURN_QUANTITY_INVALID` (more than requested: `details: { variantId, max }`; or everything 0: "Nothing is accepted. Reject the return instead."), `400 ORDER_ITEM_NOT_FOUND` ("The return has no such pack size."; `details: { variantIds }`), `409 ORDER_CHANGED_MEANWHILE`, `404 RETURN_NOT_FOUND`.

### `POST /v1/admin/returns/{id}/reject`

**Purpose:** Decline (while requested or approved). The customer is notified (`return_rejected`); the units can be asked for again. **Permission:** `orders.manage`. **Request Body:** `{ "note"?, "internalNote"? }`. **Success Response (200):** `{ "return": { … } }`. **Possible Errors:** `409 RETURN_TRANSITION_NOT_ALLOWED`, `409 ORDER_CHANGED_MEANWHILE`, `404 RETURN_NOT_FOUND`.

### `POST /v1/admin/returns/{id}/complete`

**Purpose:** The goods are back: the accepted units are booked on the order (`returnedQuantity`), its final bill goes down by `creditAmount`, a credit note is issued in the same transaction, and the customer is notified (`return_completed`). When everything of a delivered order came back, the order becomes `returned` and the delivery fee is credited as well. With `restock: true` the accepted units go back on the shelf (stock movement `return`, `restockedAt` set); leave it out for food that cannot be sold again. The refund of the credited amount is a separate decision of the admin (section 11): the order shows `payment.needsRefund` and `refundable.suggested`. Completing a completed return changes nothing.

**Permission:** `orders.manage`. **Request Body:** `{ "note"?: string (≤1000), "internalNote"?: string (≤2000), "restock"?: boolean }`. **Success Response (200):** `{ "return": { …, "status": "completed", "creditAmount": 1299, "restockedAt": "…" | null } }`.

**Possible Errors:** `409 RETURN_TRANSITION_NOT_ALLOWED` (must be `approved`; `details: { from, to }`), `409 RETURN_QUANTITY_INVALID` (`details: { productId, variantId, sku }` – more than delivered), `409 ORDER_CHANGED_MEANWHILE`, `404 RETURN_NOT_FOUND`, `404 ORDER_NOT_FOUND`.

---

## 11. Payments and refunds

Every order is paid at checkout, through Stripe (cards, Apple Pay, Google Pay, PayPal or Klarna, as far as they are switched on at Stripe; `GET /v1/admin/payment-methods` below), before anything is taken from the stock: the bank approves the amount on Stripe's page, the webhook brings the approval, the API takes the stock and only then captures the money (section 9). The admin never records a payment. What the admin decides are **refunds**: through Stripe (the money goes back to the card or PayPal account) or by hand (bank transfer, cash, or another way the admin records).

**How a refund comes about.** Money waits for a refund in two cases: a paid order was cancelled (by the customer or the admin; `refundable.suggested` is then everything that was paid), or a correction (`PATCH /v1/admin/orders/{id}/items/{variantId}`) or a completed return lowered the final bill and a credit note was issued (`suggested` is what the credit notes took off the bill and has not gone back yet). Both show as `payment.needsRefund: true` on the order, are listed by `GET /v1/admin/orders?needsRefund=true` and counted on the start page (section 15). The admin reads `refundable`, then decides with `POST /v1/admin/orders/{id}/payment/refunds`: `method: "stripe"` is asked of Stripe at once and completes when Stripe confirms; `method: "manual"` waits as `pending` until the admin has sent the money and completes it. When a refund completes, the order's `refundedAmount` rises, `paymentStatus` becomes `refunded` once everything paid went back, and the customer gets the `refund_completed` email.

### 11.1 The admin payment block (`order.payment`)

```json
{
  "status": "paid",
  "amount": 2896,
  "paidAmount": 2896,
  "creditedAmount": 0,
  "refundedAmount": 0,
  "method": "paypal",
  "wallet": null,
  "paidAt": "2026-09-28T10:15:00.000Z",
  "receiptUrl": "https://pay.stripe.com/receipts/…",
  "invoice": { "number": "INV-2026-000123", "issuedAt": "2026-09-28T10:15:00.000Z", "pdfPath": "/v1/store/invoices/INV-2026-000123/pdf" },
  "checkout": null,
  "canPayOnline": false,
  "lastFailure": null,
  "attempts": 1,
  "checkoutSessionId": null,
  "checkoutExpiresAt": null,
  "paymentIntentId": "pi_…",
  "chargeId": "ch_…",
  "authorizedAt": "2026-09-28T10:14:58.000Z",
  "invoiceId": "66f1…",
  "refundableAmount": 2896,
  "needsRefund": false
}
```

- `status` = the payment status (9.1). `amount` is the total agreed at checkout; `paidAmount` what was captured; `creditedAmount` the sum of credit notes issued after the invoice, the cancellation invoice of a cancelled order included (since 2026-12-17); `refundedAmount` the sum of completed refunds.
- `method` is the way of paying as Stripe names it once paid (`card`, `paypal`, `klarna`), else `null`. `wallet` (since 2026-12-25) is `apple_pay`, `google_pay` or `link` when a card payment came from a wallet, else `null`: show "Apple Pay" in place of "Card" then. `invoice` is `null` until the invoice is issued (`issuedAt` = `paidAt`; `pdfPath` is relative to the API and meant for the shop; the panel uses `GET /v1/admin/invoices/{id}/pdf` with `invoiceId`).
- `checkout` is `{ "url", "expiresAt" }` while a payment page is open (pending order, page not expired), else `null`. `canPayOnline` is true while the order is `pending_payment` with the payment `pending` or `failed` and Stripe is configured. `attempts` counts the payment pages opened. `lastFailure` says why the last attempt did not go through.
- `refundableAmount` = `paidAmount − refundedAmount`. `needsRefund` = `refundableAmount > 0` and (the order is cancelled, or `creditedAmount − refundedAmount > 0`). The `refundable` object with the suggested amount is answered by `GET /v1/admin/orders/{id}/payment`.

### `GET /v1/admin/payment-methods`

**Purpose:** The ways of paying the shop offers now, and where the list comes from. Read-only: a way of paying is switched on or off in the Stripe Dashboard (Settings > Payments > Payment methods), not in the panel.

**Permission:** `settings.read`.

**Success Response (200):**

```json
{
  "methods": [
    { "id": "card", "name": { "en": "Credit or debit card", "de": "Kredit- oder Debitkarte" }, "kind": "card", "brands": ["visa", "mastercard", "amex"] },
    { "id": "apple_pay", "name": { "en": "Apple Pay", "de": "Apple Pay" }, "kind": "wallet" },
    { "id": "paypal", "name": { "en": "PayPal", "de": "PayPal" }, "kind": "redirect" },
    { "id": "klarna", "name": { "en": "Klarna", "de": "Klarna" }, "kind": "redirect" },
    { "id": "google_pay", "name": { "en": "Google Pay", "de": "Google Pay" }, "kind": "wallet" }
  ],
  "source": "stripe",
  "excluded": ["amazon_pay"],
  "checkedAt": "2026-12-25T21:40:00.000Z"
}
```

- `methods`: what the shop names and the payment page offers, in the order of the shop: `id` (`card`, `apple_pay`, `klarna`, `google_pay`, `paypal`, `link`; this order and `link` since 2026-12-26), `name` in both languages, `kind` (`card`, `wallet`, `redirect`), and for cards `brands`.
- `source`: `stripe` when the list was read from the payment method settings of the Stripe account; `fallback` when Stripe could not be asked (no keys on the server, or a restricted key without the right to read payment method configurations). With `fallback` the shop names cards and PayPal, whatever is switched on: show a warning.
- `excluded`: ways of paying that are switched on at Stripe and kept off the payment page because the shop does not offer them, by Stripe's names.
- `checkedAt`: when Stripe was asked last. It is asked again after five minutes (after one minute while `source` is `fallback`).

### `GET /v1/admin/orders/{id}/payment`

**Purpose:** Everything about the payment of an order: the block, the documents, the refunds, and what can be refunded.

**Permission:** `payments.read`.

**Success Response (200):**

```json
{
  "orderNumber": "RF-1084",
  "status": "delivered",
  "payment": { "…admin payment block…": "" },
  "refundable": { "paidAmount": 2896, "refundedAmount": 0, "openAmount": 0, "maximum": 2896, "suggested": 399, "stripePossible": true },
  "documents": [ { "…invoice summary (12.1)…": "" } ],
  "refunds": [ { "…refund (11.2)…": "" } ]
}
```

`status` is the order status. `refundable.openAmount` = refunds that are `pending` or `processing`; `maximum` = paid − refunded − open; `suggested` = what the cancellation (everything paid) or the credit notes (`creditedAmount`) call for, minus what went back or is on its way, at most `maximum`; `stripePossible` = the order was paid through Stripe (a payment intent exists), so Stripe can refund. `documents` are oldest first (the invoice, then its credit notes), `refunds` newest first. **Possible Errors:** `404 ORDER_NOT_FOUND`.

### `POST /v1/admin/orders/{id}/payment/refunds`

**Purpose:** Decide a refund. Read `refundable` first.

**Permission:** `payments.manage`.

**Header (optional, recommended):** `Idempotency-Key`, one key per decision (for example a UUID; 8 to 64 letters, digits, hyphens or underscores). The same key sent again for the same order answers the first refund instead of deciding a second one, so a button pressed twice or a request repeated after a timeout refunds once. `400 IDEMPOTENCY_KEY_REQUIRED` when the header is there and malformed. What can still be refunded is checked and the refund recorded in one step: two decisions at the same moment never exceed what was paid together.

**Request Body:**

```json
{ "amount": 399, "reason": "adjustment", "method": "manual", "manual": { "way": "bank_transfer", "reference": "DE89…" }, "note": "Damaged bag" }
```

| Field | Type | Required | Validation |
| ----- | ---- | -------- | ---------- |
| `amount` | int cents | yes | 1–10 000 000, ≤ `refundable.maximum` |
| `reason` | `return` \| `adjustment` \| `goodwill` \| `duplicate_payment` \| `other` | yes | |
| `method` | `stripe` \| `manual` | yes | `stripe` only when `refundable.stripePossible` |
| `manual` | `{ way: bank_transfer \| cash \| other, reference?: string (≤200) }` | for `manual` | missing for `manual` → `400 VALIDATION_FAILED` |
| `note` | string | no | ≤1000, internal |

**Success Response (201):** `{ "refund": { … } }`. `status` is `pending` for a manual refund. For a Stripe refund the answer carries what Stripe said: `completed` (confirmed at once, `stripe.stripeStatus: "succeeded"`, `completedAt` set, the order already updated), `processing` (Stripe is still working; the webhook or `POST /v1/admin/refunds/{id}/sync` completes it) or `failed` (`stripe.failureReason`, e.g. `insufficient_funds`; withdraw it with `/cancel` and refund by hand).

**Possible Errors:** `409 REFUND_AMOUNT_INVALID` (nothing was paid), `400 REFUND_AMOUNT_INVALID` (more than `maximum`; `details` = the `refundable` object), `400 REFUND_METHOD_INVALID` (`stripe` for an order not paid through Stripe), `503 PAYMENTS_NOT_CONFIGURED` / `502 PAYMENT_PROVIDER_ERROR` (Stripe), `404 ORDER_NOT_FOUND`, `400 VALIDATION_FAILED`.

### 11.2 The refund object

```json
{
  "id": "66f1…",
  "refundNumber": "RF-1084-RF1",
  "orderId": "66f1…",
  "orderNumber": "RF-1084",
  "customerId": "66e1…",
  "customer": { "id": "66e1…", "name": "Priya Shah", "email": "priya@example.com" },
  "invoiceNumber": "INV-2026-000123",
  "amount": 399,
  "reason": "adjustment",
  "method": "stripe",
  "status": "completed",
  "manual": null,
  "stripe": { "refundId": "re_…", "paymentIntentId": "pi_…", "stripeStatus": "succeeded", "failureReason": null },
  "note": null,
  "createdBy": "66f1…",
  "createdByAdmin": { "id": "66f1…", "name": "Vrushabh" },
  "createdAt": "2026-09-29T09:00:00.000Z",
  "completedAt": "2026-09-29T09:00:01.000Z",
  "statusHistory": [
    { "from": null, "to": "pending", "at": "…", "by": "admin", "adminId": "66f1…", "admin": { "id": "66f1…", "name": "Vrushabh" }, "note": null },
    { "from": "pending", "to": "completed", "at": "…", "by": "stripe", "adminId": null, "admin": null, "note": "Stripe: succeeded" }
  ]
}
```

`status` ∈ `pending` (manual, waiting for the admin), `processing` (Stripe working), `completed`, `failed` (Stripe could not refund), `cancelled` (withdrawn by the admin). `manual`: `{ "way", "reference", "paidAt" }` or `null`. `statusHistory[].by` is `admin` or `stripe`.

### `GET /v1/admin/refunds`

**Permission:** `payments.read`. **Parameters (query):** `status` (`pending` = waiting for the admin), `orderNumber`, `sort` (`createdAt` | `amount` | `status`, with `:asc`/`:desc`), `limit`, `cursor`. **Success Response (200):** `{ "items": [ … ], "nextCursor" }`.

### `GET /v1/admin/refunds/count`

**Permission:** `payments.read`. **Parameters:** `status`, `orderNumber`. **Success Response (200):** `{ "total": 2 }`.

### `GET /v1/admin/refunds/{id}`

**Permission:** `payments.read`. **Success Response (200):** `{ "refund": { … } }`. **Possible Errors:** `404 REFUND_NOT_FOUND`.

### `POST /v1/admin/refunds/{id}/complete`

**Purpose:** The money was sent by hand: complete a `pending` manual refund. The order's `refundedAmount` rises and the customer is notified. Completing a completed refund changes nothing. **Permission:** `payments.manage`. **Request Body:** `{ "paidAt"?: ISO (default now), "reference"?: string (≤200), "note"?: string (≤1000) }`. **Success Response (200):** `{ "refund": { … } }`.

**Possible Errors:** `409 REFUND_TRANSITION_NOT_ALLOWED` (`details: { status, method }` – a Stripe refund is completed by Stripe, or the refund is not `pending`), `409 ORDER_CHANGED_MEANWHILE`, `404 REFUND_NOT_FOUND`.

### `POST /v1/admin/refunds/{id}/cancel`

**Purpose:** Withdraw a `pending` or `failed` refund. **Permission:** `payments.manage`. **Request Body:** `{ "note"?: string (≤1000) }`. **Success Response (200):** `{ "refund": { … } }`. **Possible Errors:** `409 REFUND_TRANSITION_NOT_ALLOWED` (`details: { status }`), `404 REFUND_NOT_FOUND`.

### `POST /v1/admin/refunds/{id}/sync`

**Purpose:** Ask Stripe how a `processing` or `failed` Stripe refund stands (normally the webhook does this); a completed or cancelled refund, or a manual one, is answered unchanged. **Permission:** `payments.manage`. **Success Response (200):** `{ "refund": { … } }`. **Possible Errors:** `503 PAYMENTS_NOT_CONFIGURED`, `502 PAYMENT_PROVIDER_ERROR`, `404 REFUND_NOT_FOUND`.

---

## 12. Invoices and credit notes

The invoice is issued the moment the payment is captured (the order becomes `confirmed`): it is attached to the confirmation email and available to the customer at `GET /v1/store/invoices/{number}/pdf`. A credit note is issued for every correction and every completed return of the order. Numbered without gaps per type and year; never changed. PDFs are rendered on request.

### 12.1 Objects

**Summary:**

```json
{
  "id": "66f1…",
  "number": "INV-2026-000123",
  "type": "invoice",
  "orderNumber": "RF-1084",
  "issuedAt": "2026-09-28T10:15:00.000Z",
  "paidAt": "2026-09-28T10:15:00.000Z",
  "total": 3097,
  "currency": "EUR",
  "language": "de",
  "invoiceNumber": null,
  "creditReason": null
}
```

`type` ∈ `invoice`, `credit_note`. An invoice carries `paidAt` (it is issued paid). A credit note has `paidAt` `null`, `invoiceNumber` = the invoice it corrects, `creditReason` ∈ `return`, `adjustment`, `cancellation`, and `total` = what is credited. `cancellation` (since 2026-12-17) is the cancellation invoice (Stornorechnung) a paid order gets when it is cancelled: it takes back all that is left of the invoice, once per invoice (section 40).

**Detail** = summary plus `orderId`, `customerId`, `creditReference` (the return number, `<sku>: <reason>` of a correction, or the order number of a cancellation; `null` on an invoice), `seller { name, addressLines[], email, phone, website, vatId, taxNumber, registration }`, `customer { name, company, addressLines[], email }` (who the document is made out to: the billing address of the order), `deliveryAddress { name, company, addressLines[] }` (since 2026-12-25: where the goods went, when the order had a billing address of its own; `null` when they went to the address of `customer`), `lines[] { description, sku, quantity, unitPrice, vatRate, vatPercent, lineTotal }`, `totals { currency, subtotal, deliveryFee, total, netTotal, vatTotal, vat[] { vatRate, gross, net, vat } }`, `footer`. Unset optional values are `null`.

### `GET /v1/admin/invoices`

**Permission:** `payments.read`. **Parameters (query):** `type` (`invoice` \| `credit_note`), `orderNumber`, `customerId`, `number` (one document exactly, `INV-2026-000123` or `CN-2026-000007`, any case), `q` (the beginning of a number, `INV-2026-0001`; ignored when `number` is given), `limit`, `cursor`. **Success Response (200):** `{ "items": [ …summaries, newest first… ], "nextCursor" }`. **Possible Errors:** `400 VALIDATION_FAILED` (`number` not of that form).

### `GET /v1/admin/invoices/{id}`

**Permission:** `payments.read`. **Success Response (200):** `{ "invoice": { …detail… } }`. **Possible Errors:** `404 INVOICE_NOT_FOUND`.

### `GET /v1/admin/invoices/{id}/pdf`

**Permission:** `payments.read`. **Success Response (200):** binary PDF, `Content-Type: application/pdf`, `Content-Disposition: inline; filename="INV-2026-000123.pdf"`, `Cache-Control: private, no-store`. Open it with `fetch` + `credentials: 'include'` and a Blob URL (or a same-site link). **Possible Errors:** `404 INVOICE_NOT_FOUND`.

The PDF shows the stored document in the look of the shop: the logo, a picture of every product, the VAT in a summary of its own (a row names its rate only when the document has several rates), and as many pages as it needs. Every amount is a field of the document; the PDF works nothing out. [invoices](../features/invoices.md#2-the-pdf).

---

## 13. Notifications

Every message to a customer (email, and WhatsApp when configured and opted in) is a record: what was sent, to whom, about which order/return/refund/announcement, its status, attempts and errors. Messages are queued by the events (order confirmed, dispatched, delivered, …) and sent by the API itself with retries; the admin sees them all, retries failed ones and cancels queued ones. There is no separate admin channel: what needs attention is in section 15.

### 13.1 Types, channels, statuses

| `type` | Sent when | WhatsApp too? |
| --- | --- | --- |
| `order_confirmed` | the payment was captured: the order is confirmed (invoice PDF attached) | – |
| `order_cancelled` | cancelled by the customer or the admin, or by the shop because an item sold out while the customer was paying (nothing was charged). Not sent for an order that was given up without a payment | – |
| `order_dispatched` | dispatched (single or chosen orders), with the tracking number and link | yes |
| `order_delivered` | delivered | – |
| `return_requested` / `return_approved` / `return_rejected` / `return_completed` | return events | – |
| `payment_failed` | Stripe reported a failed attempt on a pending order; the customer can pay again | – |
| `refund_completed` | refund complete | – |
| `announcement` | admin news (section 14) | yes (marketing consent) |
| `composed_email` | an email written in the email composer (section 44). `emailId` is set; `customerId` when the message went to one customer; `from`, `cc` and `bcc` as it left | – |
| `withdrawal_received` / `withdrawal_received_admin` | withdrawal declarations (section 43): the confirmation of receipt to the address of the declaration, the heads-up to the company email. `orderId` is set when the declaration has an order; `customerId` is `null` | – |
| `withdrawal_accepted` / `withdrawal_rejected` | the admin decided a withdrawal (section 43.1, since 2026-12-26): what happens next and by when, or the reason of the rejection; both with the link to the status page. `orderId` is set when the declaration has an order | – |
| `newsletter_subscribed` | since 2026-12-28: an address was subscribed to the marketing emails without a sign-in to its account (section 41): the notice that says so, with an unsubscribe link. `customerId` is `null` | – |
| `newsletter_confirm` | not sent any more since 2026-12-28; in the records of 2026-12-26 to 2026-12-28: the link that confirmed the address of somebody who was not signed in (section 41). `customerId` is `null` | – |
| `back_in_stock_confirm` / `back_in_stock` | back-in-stock emails (section 35): a visitor confirms the address; the pack size can be ordered again. `productId` is set; `customerId` is `null` for a visitor | – |
| `quotation_received` / `quotation_request_admin` / `quotation_sent` | wholesale quotations (section 24): the confirmation to the requester, the heads-up to the company email, the quotation with the PDF. To addresses outside the customer base; `customerId` is `null`, `quotationId` is set | – |

`channel` ∈ `email`, `whatsapp`. `status` ∈ `queued` (waiting or due for a retry), `sending`, `sent`, `failed` (given up: 4xx from the provider, or 6 attempts), `skipped` (not sent on purpose, e.g. WhatsApp not configured), `cancelled`. Retries after a retryable failure: 1 min, 5 min, 30 min, 2 h, 12 h.

### 13.2 The notification object

```json
{
  "id": "66f1…",
  "type": "order_confirmed",
  "channel": "email",
  "to": "anna@example.com",
  "customerId": "66f1…",
  "customer": { "id": "66f1…", "name": "Anna Schmidt", "email": "anna@example.com" },
  "orderId": "66f1…",
  "orderNumber": "RF-1084",
  "productId": null,
  "returnId": null,
  "refundId": null,
  "announcementId": null,
  "quotationId": null,
  "emailId": null,
  "from": null,
  "cc": [],
  "bcc": [],
  "locale": "de",
  "subject": "Radhe Bestellung RF-1084 ist bestätigt",
  "attachments": [ { "kind": "invoice_pdf", "id": "66f1…" } ],
  "status": "sent",
  "attempts": 1,
  "maxAttempts": 6,
  "nextAttemptAt": null,
  "sentAt": "2026-09-28T10:15:03.000Z",
  "providerMessageId": "0100018…@email.amazonses.com",
  "delivery": { "status": "delivered", "at": "2026-09-28T10:15:05.000Z", "detail": "250 2.0.0 OK" },
  "lastError": null,
  "reason": null,
  "history": [ { "at": "2026-09-28T10:15:03.000Z", "ok": true } ],
  "scrubbedAt": null,
  "createdAt": "…", "updatedAt": "…"
}
```

`to` is the email address or the WhatsApp number. `status: "sent"` means that the provider has taken the message (`providerMessageId` is its id), not that it arrived. **`delivery`** says what became of an email afterwards, and is `null` until the provider reported something (always `null` where the server has no delivery reports set up, section 18): `status` ∈ `delivered` (the mail server of the recipient took it), `delayed` (SES keeps trying), `bounced` (refused by the mail server of the recipient), `complained` (marked as spam), `rejected` (SES did not send it); `at`; `detail` (what the provider said, or `null`). A bounced email stays `sent`, with `delivery.status: "bounced"`. `subject` is set for emails only. `attachments[].kind` is `invoice_pdf` (the id of the invoice). `reason` explains a `skipped`/`cancelled` record. `history[]` entries are `{ at, ok, error? }`. The detail adds `data`: the values the message was rendered from (e.g. `orderNumber`, `trackingNumber`, `trackingUrl`).

### `GET /v1/admin/notifications`

**Permission:** `notifications.read`.

**Parameters (query, all optional):** `status`, `type`, `channel`, `customerId`, `orderId`, `orderNumber`, `announcementId`, `quotationId`, `emailId` (the messages of one email of the composer, section 44), `sort` (`createdAt` | `status` | `type` | `channel`, with `:asc`/`:desc`), `limit`, `cursor`. `status=failed` is what needs attention.

**Success Response (200):** `{ "items": [ … ], "nextCursor" }`.

### `GET /v1/admin/notifications/count`

**Permission:** `notifications.read`. **Parameters:** the filters of the list. **Success Response (200):** `{ "total": 120 }`.

### `GET /v1/admin/notifications/summary`

**Permission:** `notifications.read`.

**Success Response (200):**

```json
{ "counts": { "queued": 0, "sending": 0, "sent": 120, "failed": 2, "skipped": 5, "cancelled": 1 }, "whatsappEnabled": false }
```

### `GET /v1/admin/notifications/{id}`

**Permission:** `notifications.read`. **Success Response (200):** `{ "notification": { …object plus "data": { … }… } }`. **Possible Errors:** `404 NOTIFICATION_NOT_FOUND`.

### `POST /v1/admin/notifications/{id}/retry`

**Purpose:** Send a `failed`, `skipped` or `cancelled` message again (a full round of attempts). **Permission:** `notifications.manage`. **Success Response (200):** `{ "notification": { … } }`.

**Possible Errors:** `409 NOTIFICATION_TRANSITION_NOT_ALLOWED` (already sent/queued; a WhatsApp message while WhatsApp is not configured; a type that has no WhatsApp template), `404 NOTIFICATION_NOT_FOUND`.

### `POST /v1/admin/notifications/{id}/cancel`

**Purpose:** Withdraw a `queued` message. **Permission:** `notifications.manage`. **Request Body:** `{ "reason"?: string (≤500) }`. **Success Response (200):** `{ "notification": { …, "status": "cancelled" } }`. **Possible Errors:** `409 NOTIFICATION_TRANSITION_NOT_ALLOWED`, `404 NOTIFICATION_NOT_FOUND`.

### `POST /v1/admin/notifications/run`

**Purpose:** Work the queue now (it runs by itself every five minutes; this is for a look at it). **Permission:** `notifications.manage`. **Success Response (200):** `{ "sent": 3, "retried": 1, "failed": 0, "skipped": 0, "recovered": 0 }`.

---

## 14. Announcements ("Notify customers")

News about a product or an offer, written by the admin, sent to the customers who opted in to news (`marketingOptIn`), by email and — when chosen and configured — by WhatsApp to those who also opted in to WhatsApp. Since 2026-12-18 the addresses that signed up for the newsletter without an account get it too, by email only (section 41); the preview and `recipients` count them. **Never automatic:** creating a product sends nothing. Every message lands in the notifications list with the `announcementId`.

### 14.1 Objects

**Announcement:**

```json
{
  "id": "66f1…",
  "subject": { "en": "Fresh mangoes are in", "de": "Frische Mangos sind da" },
  "message": { "en": "…", "de": "…" },
  "link": "https://radhefoods.de/products/alphonso-mango",
  "linkLabel": null,
  "productId": "66f1…",
  "productName": "Alphonso mango",
  "channels": ["email", "whatsapp"],
  "recipients": 148,
  "queued": 171,
  "createdBy": "66f1…",
  "createdByAdmin": { "id": "66f1…", "name": "Vrushabh" },
  "cancelledAt": null,
  "cancelledBy": null,
  "cancelledByAdmin": null,
  "createdAt": "2026-09-30T09:00:00.000Z"
}
```

`recipients` = customers and newsletter addresses addressed; `queued` = messages queued by any channel. `productName` is the English name at the time of sending.

**Progress** (counts per channel and status, always all keys):

```json
{ "email": { "queued": 0, "sending": 0, "sent": 148, "failed": 0, "skipped": 0, "cancelled": 0 }, "whatsapp": { "queued": 0, "sending": 0, "sent": 20, "failed": 1, "skipped": 2, "cancelled": 0 } }
```

### 14.2 Request body (preview and send)

```json
{
  "subject": { "en": "Fresh mangoes are in", "de": "Frische Mangos sind da" },
  "message": { "en": "The first Alphonso mangoes of the season are in stock now.", "de": "…" },
  "link": "https://radhefoods.de/products/alphonso-mango",
  "linkLabel": { "en": "See the product", "de": "Zum Produkt" },
  "productId": "66f1…",
  "channels": ["email", "whatsapp"]
}
```

| Field | Type | Required | Validation / meaning |
| ----- | ---- | -------- | -------------------- |
| `subject` | `{ en (1–160), de? }` | yes | |
| `message` | `{ en (1–2000), de? (≤2000) }` | yes | line breaks are kept in the email |
| `link` | absolute URL ≤500 | no | the button; defaults to the product page (`<SHOP_URL>/products/<slug.en>`, the base URL of the product, which opens its default pack size) or the shop |
| `linkLabel` | `{ en (1–160), de? (≤160) }` | no | button label; default "Visit the shop"/"Zum Shop" |
| `productId` | ObjectId | no | the product the news is about (for the record and the lists) |
| `channels` | `["email"]` and/or `["whatsapp"]` | no | default `["email"]` |

### `POST /v1/admin/announcements/preview`

**Purpose:** Who would get it and how it reads. Nothing is sent. Show `recipients` and the rendered HTML before the admin confirms.

**Permission:** `notifications.manage`.

**Success Response (200):**

```json
{
  "recipients": { "email": 148, "whatsapp": 23 },
  "whatsappEnabled": false,
  "link": "https://radhefoods.de/products/alphonso-mango",
  "channels": ["email", "whatsapp"],
  "email": { "en": { "subject": "…", "html": "<!doctype html>…" }, "de": { "subject": "…", "html": "…" } },
  "whatsapp": { "en": { "name": "radhe_announcement", "languageCode": "en", "bodyParameters": ["Anna", "…", "https://…"] }, "de": { "…": "" } }
}
```

`recipients.whatsapp` is `0` unless `whatsapp` is in `channels`. **Possible Errors:** `404 PRODUCT_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `POST /v1/admin/announcements`

**Purpose:** Send: one message per opted-in customer is queued (in their language). **Permission:** `notifications.manage`. **Success Response (201):** `{ "announcement": { … }, "progress": { … } }`.

**Possible Errors:** `409 ANNOUNCEMENT_NO_RECIPIENTS` ("No customer has asked for news yet."), `404 PRODUCT_NOT_FOUND`, `400 VALIDATION_FAILED`.

### `GET /v1/admin/announcements`

**Permission:** `notifications.read`. **Parameters (query):** `productId`, `limit`, `cursor`. **Success Response (200):** `{ "items": [ { …announcement…, "progress": { "email": { "queued", "sending", "sent", "failed", "skipped", "cancelled" }, "whatsapp": { … } } } ], "nextCursor" }` — the same `progress` object as the detail, counted for the whole page in one query.

### `GET /v1/admin/announcements/{id}`

**Permission:** `notifications.read`. **Success Response (200):** `{ "announcement": { … }, "progress": { … } }`. **Possible Errors:** `404 ANNOUNCEMENT_NOT_FOUND`.

### `POST /v1/admin/announcements/{id}/cancel`

**Purpose:** Withdraw the messages that have not gone out yet. **Permission:** `notifications.manage`. **Success Response (200):** `{ "announcement": { …, "cancelledAt": "…" }, "progress": { … } }`. **Possible Errors:** `404 ANNOUNCEMENT_NOT_FOUND`.

---

## 15. Attention overview (start page)

The start page has two tabs: **Decisions**, this endpoint, and **Analytics**, section 21.

### `GET /v1/admin/attention`

**Purpose:** What waits for the admin, in one call: paid orders to prepare, refunds to decide, return requests, problem reports, reviews to read, quotation requests, products that run low, failed messages. Each group has a count and the newest five; the module lists give the rest (`orders?status=confirmed`, `orders?needsRefund=true`, `refunds?status=pending` / `failed`, `returns?status=requested`, `issues?status=open`, `reviews?status=pending`, `products?lowStock=true`, `notifications?status=failed`). Since 2026-11-01 the answer also carries `issues: { open, items }` (section 29) and `reviews: { pending }` (section 28).

**Permission:** `orders.read`.

**Success Response (200):**

```json
{
  "orders": { "toProcess": 4, "items": [ { "…order summary (9.2)…": "" } ] },
  "refunds": {
    "needed": 1,
    "orders": [ { "…order summary…": "" } ],
    "pending": 1,
    "failed": 0,
    "items": [ { "…refund (11.2)…": "" } ]
  },
  "returns": { "requested": 3, "items": [ { "…return (10.2)…": "" } ] },
  "quotations": { "new": 1, "items": [ { "…quotation summary (24)…": "" } ] },
  "stock": { "low": 2, "items": [ { "…product summary (8.1)…": "" } ] },
  "notifications": { "failed": 2, "queued": 0, "items": [ { "…notification (13.2)…": "" } ] }
}
```

- `orders.toProcess` = orders in `confirmed` (paid, not yet in processing); `items` the newest five.
- `refunds.needed` = paid orders whose money waits for the admin, exactly what `GET /v1/admin/orders?needsRefund=true` lists: cancelled and not refunded in full, or credited by a correction or a completed return beyond what was refunded (section 11); `orders` the newest five of them (with `paidAmount`); `pending` / `failed` = refunds in those statuses, `items` the newest five `pending` refunds.
- `stock.low` = products with a pack size at or below its low-stock threshold (the `lowStock=true` filter), `items` the five most recently updated, as product summaries with `variants`: `variants[].stock.isLow` marks the pack sizes that run low, `stock.lowVariants` counts them.
- `notifications.items` are the newest five `failed` messages, in the shape of the notifications list.
- `quotations.new` = wholesale quotation requests nobody has priced yet (`GET /v1/admin/quotations?status=new`); `items` the newest five summaries (section 24).

---

## 16. Server-side endpoints (not called by the panel UI)

Documented so the whole surface is known.

### `POST /v1/jobs/run`

**Purpose:** Runs every scheduled job in one call, for an external timer (a cron job every few minutes on the hosting, which also keeps a sleeping process awake): first the prices of the automatic discounts (section 39; the answer carries `automaticDiscounts { products, variants }`, the prices this run changed), then the checkout cleanup, then the back-in-stock emails (section 35), the notification queue, the expiry of coins, the deletion of picture files that were replaced or removed a day ago, and the reminders of the advance VAT return (section 40; `billing { vatReminders }` is the number of reminder emails this run sent). The API runs them by itself while the process is up: the cleanup 15 seconds after the start and then at every full `PAYMENT_JOB_INTERVAL_MINUTES` on the clock (default 60), the queue every five minutes, the expiry of coins once a day, the deletion of picture files every hour. **Authentication:** header `X-Jobs-Token: <JOBS_TOKEN>` (server secret; the endpoint is off when no token is configured). Not rate limited.

The checkout cleanup gives up orders whose payment page expired and whose grace time passed (`cancelled`, reason `payment_not_completed`, no email; an open Stripe page is expired) and finishes orders whose payment was approved but never settled (a crash in between): they are settled late or, when sold out meanwhile, cancelled with `sold_out`.

The files of a picture that was replaced or removed stay in the storage for 24 hours (a cached page of the shop may still show them) and are deleted by this job; `storage.deleted` is the number of files deleted in this run.

`shoppingCarts` (section 47): `deleted` is the number of cart records that were older than the shop keeps them; `reminders` is the automatic reminder of abandoned carts: `automatic` (whether it is switched on and carts are recorded), `afterHours` (the hours of the panel, as read at this run), `due` carts, `queued` emails, `refused`, the due carts that got none, counted by the reason (the reasons of `reminder.reason`, and `not_queued`), and since 2026-12-30 `waiting`: the other carts of a known person with something in them, counted by why their reminder is not due: `not_yet` (changed within `afterHours`), `reminded` (one went since the last change, by itself or by hand), `too_late` (left longer ago than a reminder still goes). `automatic: false` and the rest zero and empty while the automatic reminder is switched off.

**Success Response (200):**

```json
{ "startedAt": "…", "finishedAt": "…", "checkout": { "expired": 1, "settled": 0, "purged": 0, "released": 0 }, "notifications": { "sent": 5, "retried": 0, "failed": 0, "skipped": 0, "recovered": 0 }, "rewards": { "expired": 0, "released": 2 }, "storage": { "deleted": 3 }, "stockAlerts": { "checked": 4, "back": 1, "queued": 12, "expired": 0, "removed": 0 }, "billing": { "vatReminders": 0 }, "shoppingCarts": { "deleted": 0, "reminders": { "automatic": true, "afterHours": 1, "due": 3, "queued": 1, "refused": { "no_marketing_consent": 2 }, "waiting": { "not_yet": 4, "reminded": 1 } } } }
```

**Possible Errors:** `403 JOBS_TOKEN_INVALID`.

### `POST /v1/webhooks/stripe`

Stripe's webhook (header `stripe-signature`, verified with the webhook secret; the raw body is needed). Handles `checkout.session.completed` and `checkout.session.async_payment_succeeded` (settle the order: stock, capture, invoice, confirmation), `checkout.session.async_payment_failed` and `payment_intent.payment_failed` (payment `failed`, `payment_failed` email), `checkout.session.expired` (the page is forgotten), `refund.created`, `refund.updated`, `refund.failed`, `charge.refund.updated` and `charge.refunded` (the refund records follow Stripe). Every event is processed once (`paymentEvents`). Answers `{ "received": true, "handled": true | false }` (`false` for an event seen before); `400 WEBHOOK_SIGNATURE_INVALID`, `503 PAYMENTS_NOT_CONFIGURED`. Not for the panel.

### `POST /v1/webhooks/ses`

Called by Amazon SNS with what Amazon SES reports about sent emails (delivered, bounced, marked as spam, rejected, delayed); written to `delivery` of the notification (section 13.2). Taken only from the SNS topic named in `SES_EVENTS_TOPIC_ARN`, signed by Amazon and not older than an hour; also confirms the subscription of that topic. **Success Response (200):** `{ "result": "recorded" | "ignored" | "confirmed" }`. **Possible Errors:** `404 NOT_FOUND` while the variable is not set, `400 WEBHOOK_SIGNATURE_INVALID`. [notifications](../features/notifications.md#delivery-what-became-of-an-email).

### `GET /health`, `GET /health/live`

`{ "status": "ok", "database": "up", "uptimeSeconds": 1234 }` / `{ "status": "ok" }`; `503 SERVICE_UNAVAILABLE` when the database is unreachable.

---

## 17. Reference

### 17.1 Permission matrix

| Area | Read | Manage |
| ---- | ---- | ------ |
| Admin users | `admin_users.read` | `admin_users.manage` |
| Roles | `roles.read` | `roles.manage` |
| Customers | `customers.read` | `customers.manage` |
| Categories, products, stock, images, import/export | `catalog.read` | `catalog.manage` |
| Orders, bulk actions, returns, attention overview | `orders.read` | `orders.manage` |
| Settings | `settings.read` | `settings.manage` |
| Legal texts | `legal.read` | `legal.manage` |
| Payment of an order, refunds, invoices | `payments.read` | `payments.manage` |
| Notifications, announcements, back-in-stock emails (section 35) | `notifications.read` | `notifications.manage` |
| Analytics (dashboard tab) | `analytics.read` | – |
| FAQ, blog | `content.read` | `content.manage` |
| Wholesale quotations | `quotations.read` | `quotations.manage` |
| Wholesale catalogue (categories, products, SKUs, stock, import/export) | `wholesale.read` | `wholesale.manage` |
| Discount codes of the retail shop | `discounts.read` | `discounts.manage` |
| Order reviews | `reviews.read` | `reviews.manage` |
| Problem reports | `orders.read` | `orders.manage` |
| Referrals | `customers.read` | |
| Costs and profit of orders (section 32) | `finance.read` | `finance.manage` |
| Billing and accounting (section 40) | `billing.read` | `billing.manage` |
| Email composer (section 44) | `notifications.read` | `notifications.manage`; the senders and the signature: `settings.manage` |

Auth endpoints (`me`, `change-password`, `logout-all`) need any signed-in admin.

### 17.2 Enums

| Enum | Values |
| ---- | ------ |
| Admin status | `active`, `disabled` |
| Customer status | `active`, `blocked` |
| Product status | `draft`, `active`, `archived` |
| Pack units | `g`, `kg`, `ml`, `l`, `pcs`; `basePrice.per` `kg`, `l`, `pcs` |
| Storage type | `ambient`, `chilled`, `frozen` |
| Product sort (admin) | `newest`, `updated`, `name`, `sku`, `price_asc`, `price_desc` |
| Image sizes | `small` (320 px), `medium` (800 px), `large` (1600 px) |
| Stock movement reason | `restock`, `adjustment`, `import`, `order`, `cancel`, `return`, `release` |
| Order status | `pending_payment`, `confirmed`, `processing`, `dispatched`, `delivered`, `cancelled`, `returned` |
| Status an admin can set | `confirmed`, `processing`, `dispatched`, `delivered`; in bulk `processing`, `dispatched`, `delivered` |
| Payment status | `pending`, `authorized`, `paid`, `failed`, `refunded`; Stripe payment type `card`, `paypal` |
| Delivery method | `radhe_delivery`, `dhl`, `hermes` |
| Cancellation reason | admin: `customer_request`, `product_unavailable`, `duplicate_order`, `suspected_misuse`, `other`; customer: `changed_mind`, `ordered_by_mistake`, `wrong_items`, `delivery_too_late`, `other`; system: `payment_not_completed`, `sold_out` |
| Adjustment reason | `missing`, `damaged`, `wrong_item`, `customer_complaint`, `other` |
| Customer cancellation rule | `while_confirmed`, `until_dispatched`, `never` |
| Order history | `field` `order`, `payment`, `delivery`; `by` `customer`, `admin`, `system` |
| Return status | `requested`, `approved`, `rejected`, `completed`, `cancelled`; reasons `damaged`, `wrong_item`, `quality`, `not_as_described`, `changed_mind`, `other` |
| Refund status | `pending`, `processing`, `completed`, `failed`, `cancelled`; reason `return`, `adjustment`, `goodwill`, `duplicate_payment`, `other`; method `stripe`, `manual`; manual way `bank_transfer`, `cash`, `other` |
| Invoice type | `invoice`, `credit_note`; credit reason `return`, `adjustment` |
| Legal type | `imprint`, `terms`, `privacy`, `withdrawal`, `guarantee`, `accessibility`, `cookies` (accepted at checkout: `terms`, `privacy`); status `draft`, `published` |
| Notification type / channel / status | see 13.1 |
| Locale | `en`, `de` |

### 17.3 Error codes by HTTP status (all modules)

- **400**: `VALIDATION_FAILED`, `BAD_REQUEST`, `IDEMPOTENCY_KEY_REQUIRED`, `ADMIN_MFA_SETUP_REQUIRED`, `ROLE_PERMISSION_UNKNOWN`, `ADDRESS_LIMIT_REACHED`, `CATEGORY_PARENT_INVALID`, `CATEGORY_TOO_DEEP`, `CATEGORY_ORDER_INVALID`, `CATEGORY_PRODUCT_ORDER_INVALID`, `PRODUCT_PRICE_INVALID`, `PRODUCT_QUANTITY_INVALID`, `PRODUCT_VARIANT_INVALID`, `STOCK_CHANGE_INVALID`, `CART_FULL`, `ORDER_QUANTITY_INVALID`, `ORDER_ITEM_NOT_FOUND` (returns), `RETURN_QUANTITY_INVALID` (approve), `REFUND_AMOUNT_INVALID` (more than can be refunded), `REFUND_METHOD_INVALID`, `IMAGE_REQUIRED`, `IMAGE_INVALID`, `IMAGE_FORMAT_NOT_ALLOWED`, `IMAGE_DIMENSIONS_INVALID`, `IMAGE_LIMIT_REACHED`, `IMAGE_ORDER_INVALID`, `BANNER_LIMIT_REACHED`, `BANNER_ORDER_INVALID`, `BANNER_SCHEDULE_INVALID`, `WISHLIST_FULL` (store), `WEBHOOK_SIGNATURE_INVALID`, `ANALYTICS_RANGE_INVALID`, `FAQ_ORDER_INVALID`, `FAQ_GROUP_ORDER_INVALID`, `BLOG_CATEGORY_ORDER_INVALID`, `BLOG_POST_INCOMPLETE`, `QUOTATION_ITEMS_INVALID` (B2B), `QUOTATION_NOT_PRICED`, `WHOLESALE_SKU_INVALID`, `WHOLESALE_CATEGORY_ORDER_INVALID`, `WHOLESALE_PRODUCT_ORDER_INVALID`, `DISCOUNT_VALUE_INVALID`, `DISCOUNT_SCHEDULE_INVALID`, `DISCOUNT_NOT_APPLICABLE` (store, on apply).
- **401**: `UNAUTHENTICATED` (generic), `AUTH_TOKEN_INVALID`, `AUTH_REFRESH_INVALID`, `AUTH_SESSION_REVOKED`, `ADMIN_CREDENTIALS_INVALID`, `ADMIN_MFA_TOKEN_INVALID`, `ADMIN_MFA_CODE_INVALID`, `CUSTOMER_CREDENTIALS_INVALID` (store).
- **403**: `FORBIDDEN` (generic), `ADMIN_PERMISSION_DENIED`, `ADMIN_PASSWORD_CHANGE_REQUIRED`, `ADMIN_ACCOUNT_DISABLED`, `ADMIN_SELF_MODIFICATION`, `ROLE_IS_SYSTEM`, `ORIGIN_NOT_ALLOWED`, `CUSTOMER_BLOCKED`, `JOBS_TOKEN_INVALID`.
- **404**: `NOT_FOUND`, `ADMIN_NOT_FOUND`, `ROLE_NOT_FOUND`, `CUSTOMER_NOT_FOUND`, `ADDRESS_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `PRODUCT_NOT_FOUND`, `PRODUCT_VARIANT_NOT_FOUND`, `IMAGE_NOT_FOUND`, `BANNER_NOT_FOUND`, `CART_PRODUCT_NOT_FOUND`, `ORDER_NOT_FOUND`, `ORDER_ITEM_NOT_FOUND` (orders), `RETURN_NOT_FOUND`, `INVOICE_NOT_FOUND`, `REFUND_NOT_FOUND`, `LEGAL_DOCUMENT_NOT_FOUND`, `NOTIFICATION_NOT_FOUND`, `ANNOUNCEMENT_NOT_FOUND`, `FAQ_NOT_FOUND`, `FAQ_GROUP_NOT_FOUND`, `BLOG_POST_NOT_FOUND`, `BLOG_CATEGORY_NOT_FOUND`, `QUOTATION_NOT_FOUND`, `QUOTATION_ITEM_NOT_FOUND`, `WHOLESALE_CATEGORY_NOT_FOUND`, `WHOLESALE_PRODUCT_NOT_FOUND`, `WHOLESALE_SKU_NOT_FOUND`, `DISCOUNT_NOT_FOUND`.
- **409**: `CONFLICT`, `FULFILMENT_ADJUSTMENT_INVALID`, `ADMIN_EMAIL_TAKEN`, `ADMIN_SELF_MODIFICATION` (last super admin), `ROLE_KEY_TAKEN`, `ROLE_IN_USE`, `LEGAL_SLUG_TAKEN`, `CATEGORY_SLUG_TAKEN`, `CATEGORY_HAS_CHILDREN`, `CATEGORY_HAS_PRODUCTS`, `PRODUCT_SKU_TAKEN`, `PRODUCT_SLUG_TAKEN`, `PRODUCT_IS_ACTIVE`, `PRODUCT_IN_USE`, `PRODUCT_VARIANT_LAST`, `PRODUCT_VARIANT_IN_USE`, `STOCK_INSUFFICIENT`, `IMAGE_ORDER_INVALID` (changed meanwhile), `CART_EMPTY`, `ORDER_ITEMS_NOT_ORDERABLE`, `ORDER_TOTAL_CHANGED`, `DELIVERY_COUNTRY_NOT_SERVED` (store, at checkout), `ORDER_NOT_PAYABLE`, `ORDER_CANNOT_BE_CANCELLED`, `ORDER_TRANSITION_NOT_ALLOWED`, `ORDER_CANNOT_BE_CHANGED`, `ORDER_CHANGED_MEANWHILE`, `ORDER_NOT_PACKABLE`, `RETURN_NOT_POSSIBLE`, `RETURN_WINDOW_CLOSED`, `RETURN_QUANTITY_INVALID` (request/complete), `RETURN_TRANSITION_NOT_ALLOWED`, `LEGAL_DOCUMENT_PUBLISHED`, `LEGAL_DOCUMENTS_MISSING`, `LEGAL_VERSION_CHANGED`, `COMPANY_DETAILS_MISSING`, `REFUND_AMOUNT_INVALID` (nothing paid), `REFUND_TRANSITION_NOT_ALLOWED`, `NOTIFICATION_TRANSITION_NOT_ALLOWED`, `ANNOUNCEMENT_NO_RECIPIENTS`, `FAQ_GROUP_HAS_FAQS`, `BLOG_POST_SLUG_TAKEN`, `BLOG_CATEGORY_SLUG_TAKEN`, `BLOG_CATEGORY_HAS_POSTS`, `QUOTATION_STATUS_INVALID`, `WHOLESALE_CATEGORY_SLUG_TAKEN`, `WHOLESALE_PRODUCT_SLUG_TAKEN`, `WHOLESALE_SKU_TAKEN`, `WHOLESALE_CATEGORY_HAS_PRODUCTS`, `WHOLESALE_SKU_LAST`, `DISCOUNT_CODE_TAKEN`, `DISCOUNT_IN_USE`, `DISCOUNT_NOT_APPLICABLE` (store, at checkout).
- **413**: `FILE_TOO_LARGE`. **429**: `RATE_LIMITED`, `ADMIN_ACCOUNT_LOCKED`. **502**: `PAYMENT_PROVIDER_ERROR`. **503**: `SERVICE_UNAVAILABLE`, `PAYMENTS_NOT_CONFIGURED`, `STORAGE_UNAVAILABLE`. **500**: `INTERNAL_ERROR`.

---

## 18. What depends on the server configuration

Everything in this reference is built. These parts are switched on by the configuration of the server ([configuration](../architecture/configuration.md)), and the panel can see whether they are on.

| Part | Depends on | How the panel sees it |
| ---- | ---------- | --------------------- |
| Online payment, Stripe refunds, the webhook | `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` ([setup/stripe.md](../setup/stripe.md)). Without them the checkout answers `503 PAYMENTS_NOT_CONFIGURED` (the shop cannot sell), and Stripe refunds and `sync` answer the same. Manual refunds work. | `integrations.stripeConnected` in `GET /settings`. Warn while it is false; hide "refund through Stripe" when `refundable.stripePossible` is false. |
| Email delivery | `MAIL_PROVIDER`: `ses` or `smtp` in production; `console` (emails go to the log of the API) in development only ([setup/aws-ses.md](../setup/aws-ses.md)). | A message that could not be sent is a `failed` notification with the provider's answer in `lastError`. |
| Delivery reports of emails | `SES_CONFIGURATION_SET` and `SES_EVENTS_TOPIC_ARN`, with a configuration set and an SNS topic in AWS ([setup/aws-ses.md](../setup/aws-ses.md#delivery-reports)). Without them nothing reports what became of an email after SES took it. | `delivery` of a notification stays `null`. Show a delivery only where there is one; never read `null` as "not delivered". |
| WhatsApp | `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`, and approved templates ([setup/whatsapp.md](../setup/whatsapp.md)). Without them, WhatsApp messages for customers who opted in are stored as `skipped` ("WhatsApp is not configured.") and can be retried once it is on. | `whatsappEnabled` in the notification summary and the announcement preview. Explain `skipped` records; disable the WhatsApp channel in announcements while it is off (the API accepts it and skips). |
| Image storage | `STORAGE_PROVIDER`: `s3` with a CDN in production ([setup/aws-s3.md](../setup/aws-s3.md)); `local`, a folder served by the API (`/media/...`), in development only. | Nothing: always use the URLs the API returns. |
| Links in emails | `SHOP_URL` and `ADMIN_URL`. | The invitation of a new admin and the heads-up about a quotation request link to the panel. |

Not built: reports and exports of orders, and an audit log of what admins did beyond the histories the records keep (orders, returns, refunds, problem reports, stock, prices).

---

## 19. Notes for the panel

- **Cursors are opaque strings.** The panel must not parse them.
- **Sorting and counting.** `sort=<field>:<asc|desc>` on the cursor lists, with the fields listed per endpoint; `GET …/count` with the same filters answers the total (section 0.8). A page carries no `total`.
- **Names on records.** `admin` and `customer` objects stand next to every id (section 0.9).
- **A change of a role** applies on the next request of its admins; nobody is signed out (section 3).
- **The order of categories** is set within one parent; a category is moved to another parent with `PATCH /categories/{id}` first (section 7).
- **Two-factor of a sole super admin** is removed on the server with `npm run reset:mfa -- <email>` (section 2). There are no recovery codes.
- **Search words of old records.** Orders and customers created before the search words existed are found by `q` once `npm run db:indexes` has run on the server (it fills the search words in, once).

The table of what the panel asked for in October 2026, with the answer to each request, is kept in [the archive](../archive/2026-10-admin-panel-requests.md).

---

## 20. Homepage banners (hero carousel)

One finished picture per slide, an optional link, a switch, an order and an optional period. The API adds no text to the picture. [banners.md](../features/banners.md) has the full description, the upload rules and the panel workflow. **Permissions:** `catalog.read` to see, `catalog.manage` to change.

### 20.1 The banner object

```json
{
  "id": "66f3…",
  "name": "Diwali offer",
  "image": { "id": "66f4…", "alt": { "en": "Diwali offer", "de": "Diwali-Angebot" }, "isPrimary": false, "url": "…/large.webp", "sizes": { "small": { "url": "…", "width": 768, "height": 320 }, "medium": { "url": "…", "width": 1536, "height": 640 }, "large": { "url": "…", "width": 2400, "height": 1000 } }, "bytes": 412000, "uploadedAt": "2026-10-19T09:00:00.000Z" },
  "linkUrl": "/products/basmati-rice-1kg",
  "isActive": true,
  "status": "live",
  "sortOrder": 0,
  "startsAt": null,
  "endsAt": "2026-11-05T23:00:00.000Z",
  "createdAt": "2026-10-19T09:00:00.000Z",
  "updatedAt": "2026-10-19T09:05:00.000Z"
}
```

`status` ∈ `live`, `inactive`, `scheduled` (start in the future), `expired` (end in the past). The shop shows the `live` banners in `sortOrder`. At most 20 banners.

### `GET /v1/admin/banners`

All banners in display order: `{ "items": [ … ] }`.

### `POST /v1/admin/banners`

**Request:** `multipart/form-data` with one field `file` (JPEG, PNG or WebP; ≤10 MB; wider than tall; at least 1200 × 300 px; recommended 2400 × 1000). Stored as WebP in widths 768, 1536 and 2560 (never enlarged). The banner starts switched off and last in the order.

**Success Response (201):** `{ "banner": { … } }`. **Possible Errors:** `400 IMAGE_REQUIRED`, `400 IMAGE_FORMAT_NOT_ALLOWED`, `400 IMAGE_DIMENSIONS_INVALID` (`details: { width, height, minimum: 1200, minimumHeight: 300 }` or `{ width, height, landscape: true }`), `400 IMAGE_INVALID`, `400 BANNER_LIMIT_REACHED` (`details: { maximum: 20 }`), `413 FILE_TOO_LARGE`, `503 STORAGE_UNAVAILABLE`.

### `GET /v1/admin/banners/{id}`

`{ "banner": { … } }`. **Possible Errors:** `404 BANNER_NOT_FOUND`.

### `PATCH /v1/admin/banners/{id}`

**Request Body** (any of): `{ "name": "Diwali offer", "linkUrl": "/products/basmati-rice-1kg", "isActive": true, "startsAt": "2026-10-20T00:00:00.000Z", "endsAt": "2026-11-05T23:00:00.000Z", "alt": { "en": "…", "de": "…" } }`

| Field | Validation |
| ----- | ---------- |
| `name` | ≤80 chars; `""` removes it |
| `linkUrl` | a path starting with one `/`, or an `https://` address; no spaces; ≤2000; `null` removes it (`http://`, `javascript:`, `//host` refused) |
| `isActive` | boolean |
| `startsAt`, `endsAt` | ISO 8601 instants; `null` removes one; the end must come after the start |
| `alt` | `{ en?, de? }` ≤300 each |

**Success Response (200):** `{ "banner": { … } }`. **Possible Errors:** `400 VALIDATION_FAILED`, `400 BANNER_SCHEDULE_INVALID`, `404 BANNER_NOT_FOUND`.

### `PUT /v1/admin/banners/{id}/image`

Replace the picture (same request and rules as the creation). The old files are deleted a day later; the description stays. **Success Response (200):** `{ "banner": { … } }`.

### `PUT /v1/admin/banners/order`

**Request Body:** `{ "orderedIds": [ … every banner exactly once, in the new order … ] }`. **Success Response:** `204`. **Possible Errors:** `400 BANNER_ORDER_INVALID` (`details: { expected: [ids] }`).

### `DELETE /v1/admin/banners/{id}`

Deletes the banner and its files. **Success Response:** `204`. **Possible Errors:** `404 BANNER_NOT_FOUND`.

The shop reads `GET /v1/store/banners` (section 17 of the customer documentation): only `live` banners, cached for 60 seconds, so a change shows within a minute.

---

## 21. Analytics (the second tab of the start page)

The start page has two tabs: **Decisions** (section 15, unchanged) and **Analytics**: the figures of the shop over a period, compared with the period before. [dashboard.md](../features/dashboard.md) has the definitions, the full answers and the panel workflow. **Permission:** `analytics.read` (a permission of its own; the super admin has it through the wildcard).

Every endpoint is a `GET` under `/v1/admin/analytics` with the same query: `range` = `today` | `yesterday` | `last_7_days` | `this_month` (default: the first of the month up to today) | `last_month` | `custom` with `from` and `to` (`YYYY-MM-DD`, both included, at most 731 days); `granularity` = `day` | `week` | `month` (default by the length of the range). Days are calendar days in `Europe/Berlin`. Every answer repeats the resolved `range` with its `previous` period; every compared figure is `{ value, previous, change }` (`change` in percent, `null` when `previous` is 0). Amounts are cents, VAT included.

| Endpoint | Answers |
| --- | --- |
| `GET /v1/admin/analytics/summary` | KPIs: `revenue` (gross, net, goods, deliveryFees, vat, netOfVat, credits, refunded), `orders` (paid, averageOrderValue, units, cancelled, abandoned, dispatched, delivered), `customers` (buyers, firstTime, returning, new), `returns` (requested, completed, credited), `refunds` (completed, amount) |
| `GET /v1/admin/analytics/sales` | `current` and `previous`: one point per bucket, zero-filled: `{ period, revenue, orders, units, averageOrderValue, refunded }` |
| `GET /v1/admin/analytics/products?limit=10&sortBy=units\|revenue` | `totals`, `bestSellers` (product with image, units and revenue with change, orders, pack sizes), `categories` (by the product's current category, with share) |
| `GET /v1/admin/analytics/customers?limit=10` | new, buyers, firstTime, returning, repeatRate; `newCustomers` per bucket; `topCustomers`; `byLanguage` |
| `GET /v1/admin/analytics/payments` | `byType` (card, paypal), `checkouts` funnel (started, paid, pending, failed, abandoned, conversion), `refunds` (created, completed, by status, reason, method), `returns` (requested, completed, by status, reason) |
| `GET /v1/admin/analytics/discounts?limit=10` | Discount codes (since 2026-12-26): `summary` (orders, orderShare, discountGiven, revenue, averageOrderValue, averageOrderValueWithoutCode, averageDiscount, discountRate, customers, firstTimeBuyers, codesUsed, cancelled, each `{ value, previous, change }`, and `abandonedCheckouts`), `series.current` and `.previous` (`{ period, orders, discountGiven, revenue }` per bucket), `codes` (the ranking, each code with its figures, `share` and `current`: the code today, or null), `totalCodes`. Counted from the paid orders a code took something off |
| `GET /v1/admin/analytics/regions?limit=10` | Where the orders go (since 2026-12-27), from the delivery addresses of the orders paid in the period: `orders`, `revenue`, `customers`, `areaCount`; `areas` by the first two digits of the postcode, the highest revenue first, `limit` of them; `zones` by the first digit, all of them. A row: `country`, `postcode`, `orders`, `revenue` (cents, refunds not taken off), `share` (percent of the revenue), `customers`, `averageOrderValue`, `cities` (`[{ name, orders }]`, the three towns with the most orders). Nothing is looked up from an IP address |
| `GET /v1/admin/analytics/inventory?limit=10` | `stock` now (variants, unitsOnHand, stockValue, out of stock, low), `movements` in the period (sold, restocked, returned, released, adjusted), `lowStock`, `outOfStock`, `slowMovers` |

What counts when: an order on the day its money was captured, a cancellation on the day it was cancelled, a refund on the day it was completed, a return on the day it was requested or completed, stock now. **Errors:** `400 ANALYTICS_RANGE_INVALID`, `400 VALIDATION_FAILED`.

---

## 22. FAQ

Questions and answers in both languages under optional headings (groups), in the admin's order; the shop shows the published ones. [faq.md](../features/faq.md) has the objects, the rules and the panel workflow. **Permissions:** `content.read` to see, `content.manage` to change (shared with the blog).

| Endpoint | Body | Answer |
| --- | --- | --- |
| `GET /v1/admin/faq-groups` | | `{ items, ungrouped: { total, published } }` in display order, with `faqCount`, `publishedCount` |
| `POST /v1/admin/faq-groups` | `{ name: { en, de? }, isVisible? }` | `201 { group }`, last in the order |
| `GET /v1/admin/faq-groups/{id}`, `PATCH …/{id}` | `{ name?, isVisible? }` | `{ group }` |
| `PUT /v1/admin/faq-groups/order` | `{ orderedIds }` (every group once) | `{ items }` |
| `DELETE /v1/admin/faq-groups/{id}` | | `204`; `409 FAQ_GROUP_HAS_FAQS` while it has questions |
| `GET /v1/admin/faqs` | query `groupId`, `ungrouped=true`, `isPublished` | `{ items }`: by group in display order, then without a group; within a group by position |
| `POST /v1/admin/faqs` | `{ question: { en, de? }, answer: { en, de? }, groupId?: id \| null, isPublished? }` | `201 { faq }`, last in its group |
| `GET /v1/admin/faqs/{id}`, `PATCH …/{id}` | any field; `isPublished` is the publish switch; `groupId: null` removes the group | `{ faq }`; a moved question goes last in the new group |
| `PUT /v1/admin/faqs/order` | `{ groupId?: id \| null, orderedIds }` (partial allowed: named first, the rest keeps its order) | `{ items }` of that group |
| `DELETE /v1/admin/faqs/{id}` | | `204` |

The FAQ object: `id`, `question { en, de }`, `answer { en, de }` (Markdown), `groupId`, `group { id, name }`, `sortOrder`, `isPublished`, `publishedAt`, `createdAt`, `updatedAt`. **Errors:** `404 FAQ_NOT_FOUND`, `404 FAQ_GROUP_NOT_FOUND`, `400 FAQ_ORDER_INVALID` (`details.unknown`, `details.expected`), `400 FAQ_GROUP_ORDER_INVALID` (`details.expected`), `409 FAQ_GROUP_HAS_FAQS` (`details.faqs`).

---

## 23. Blog

Articles in both languages with a featured picture, pictures in the text, a category, tags, a date and SEO fields; drafts, scheduled and published. [blog.md](../features/blog.md) has the objects, the rules and the panel workflow. **Permissions:** `content.read` to see, `content.manage` to change.

| Endpoint | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/blog-posts` | `page`, `limit`, `status`, `categoryId`, `tag`, `q`, `sort` = `updated` \| `newest` \| `published` \| `title` | page of post summaries (no text) |
| `GET /v1/admin/blog-posts/tags` | | `{ items: [{ tag, count }] }` |
| `POST /v1/admin/blog-posts` | `{ title: { en, de? }, slug?, summary?, content? (Markdown), authorName?, categoryId?, tags?, status?, publishedAt?, seo? }` | `201 { post }` |
| `GET /v1/admin/blog-posts/{id}`, `PATCH …/{id}` | any field of the creation | `{ post }` with `content`, `seo`, `images` |
| `POST /v1/admin/blog-posts/{id}/publish` | `{ publishedAt? }` (a future date schedules) | `{ post }` |
| `POST /v1/admin/blog-posts/{id}/unpublish` | | `{ post }` (a draft again, date kept) |
| `DELETE /v1/admin/blog-posts/{id}` | | `204`, pictures deleted |
| `PUT /v1/admin/blog-posts/{id}/featured-image` | multipart `file`, ≥ 800 × 400 px, stored in widths 480 / 1024 / 1920 | `{ post }` |
| `PATCH …/{id}/featured-image` | `{ alt: { en?, de? } }` | `{ post }` |
| `DELETE …/{id}/featured-image` | | `{ post }` |
| `POST /v1/admin/blog-posts/{id}/images` | multipart `files` (≤10; ≤20 per post) | `200 { post }`; paste `images[].url` into the Markdown |
| `DELETE …/{id}/images/{imageId}` | | `{ post }` |
| `GET /v1/admin/blog-categories` | | `{ items, uncategorized }` with `postCount`, `publishedCount` |
| `POST /v1/admin/blog-categories` | `{ name: { en, de? }, slug?, description?, seo? }` | `201 { category }` |
| `GET …/{id}`, `PATCH …/{id}`, `PUT /v1/admin/blog-categories/order`, `DELETE …/{id}` | as the FAQ groups | `409 BLOG_CATEGORY_HAS_POSTS` while it has posts |

The post object (admin): `id`, `title`, `slug { en, de }`, `summary`, `status` (`draft` | `published`), `visibility` (`draft` | `scheduled` | `published`), `publishedAt`, `authorName`, `authorId`, `categoryId`, `category`, `tags`, `featuredImage`, `imageCount`, `readingMinutes`, `createdAt`, `updatedAt`; the detail adds `content { en, de }`, `seo { title, description }`, `images`. **Errors:** `404 BLOG_POST_NOT_FOUND`, `404 BLOG_CATEGORY_NOT_FOUND`, `409 BLOG_POST_SLUG_TAKEN`, `409 BLOG_CATEGORY_SLUG_TAKEN`, `409 BLOG_CATEGORY_HAS_POSTS`, `400 BLOG_POST_INCOMPLETE` (publishing without the English text), `400 BLOG_CATEGORY_ORDER_INVALID`, the image errors of section 8.

---

## 24. Wholesale quotations (B2B)

Business customers ask for prices by the carton on the wholesale site (`radhefoods.de`), from the wholesale catalogue (section 25); the admin prices the request here and sends the quotation by email with a PDF. [quotations.md](../features/quotations.md) has the workflow, the full objects, the emails and the rules. **Permissions:** `quotations.read` to see and download, `quotations.manage` to price, send and close.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /v1/admin/quotations?status=&q=&sort=&page=&limit=` | | page of quotation summaries (`status` `new` \| `draft` \| `sent` \| `accepted` \| `declined` \| `cancelled`; `q` searches number, company, contact, email; `sort` `newest` \| `updated` \| `company`) |
| `GET /v1/admin/quotations/{id}` | | `{ quotation, notifications }`: the lines with `unitPrice` and `lineTotal`, the `totals`, the emails about it |
| `GET /v1/admin/quotations/{id}/pdf` | | the PDF (`application/pdf`, `Content-Disposition: inline; filename="radhe_foods_catalogue_RFQ-2026-1051.pdf"`) |
| `PATCH /v1/admin/quotations/{id}` | `{ items: [{ id, unitPrice?, cartons? }] }` | prices per carton (net cents) and corrected cartons for the lines sent; the quotation becomes `draft`; `totals` once every line is priced |
| `POST /v1/admin/quotations/{id}/send` | | from `new`/`draft` with every line priced: `sent`, revision +1, the email with the PDF |
| `POST /v1/admin/quotations/{id}/resend` | | from `sent`: the same revision once more |
| `POST /v1/admin/quotations/{id}/accept`, `…/decline` | | from `sent`: the outcome. Accepting takes the cartons of every line from the wholesale stock, once (below zero allowed), and answers `stock { deductedAt, short, missing, lines[] }` |
| `POST /v1/admin/quotations/{id}/cancel` | | from `new`, `draft`, `sent` |

The summary: `id`, `number` (`RFQ-2026-1051`: per year from 1051; older records keep `Q-2026-0001`), `status`, `contact { name, company, email, phone, city }`, `itemCount`, `cartons`, `pricedLines`, `totals` (`null` until priced; else `{ cartons, net, vat: [{ vatRate, net, vat, gross }], vatTotal, gross }`), `revision`, `sentAt`, `firstSentAt`, `sentCount`, `pricedAt`, `closedAt`, `updatedBy`, `sentBy`, `closedBy`, `createdAt`, `updatedAt`. The summary also carries `stock`: `null` until accepted, then `{ deductedAt, short, missing }`. The detail adds `message`, `consent { acceptedAt, ip, userAgent }`, `locale`, `items[]` (`id`, `productId` and `skuId` of the wholesale catalogue, `sku`, `name`, `brand`, `packSize`, `carton { units, label, content }`, `cartons`, `vatRate`, `unitPrice`, `lineTotal`, `stock { quantity, short }` of the SKU right now or `null`), `stock` with its `lines[]` (`skuId`, `sku`, `cartons`, `applied`, `quantityBefore`, `quantityAfter`) and `notifications[]` (section 13.2, with `quotationId`). The start page (section 15) counts requests in `new` under `quotations`. **Errors:** `404 QUOTATION_NOT_FOUND`, `404 QUOTATION_ITEM_NOT_FOUND`, `400 QUOTATION_NOT_PRICED` (`details.unpriced`), `409 QUOTATION_STATUS_INVALID` (`details.status`, `details.allowed`).

The products and SKUs a request can name come from the wholesale catalogue (section 25, [wholesale-catalogue.md](../features/wholesale-catalogue.md)), not from the retail products.

---

## 25. Wholesale catalogue (B2B)

The products the wholesale site (`radhefoods.de`) shows, apart from the retail catalogue: **wholesale categories** (a flat ordered list) and **wholesale products with SKUs**, each SKU a pack size with its carton (1 kg × 20) and its stock in cartons with a ledger. [wholesale-catalogue.md](../features/wholesale-catalogue.md) has the data model, every endpoint with examples, the validation rules and the CSV columns. **Permissions:** `wholesale.read` to see and export, `wholesale.manage` to change and import.

| Endpoint | Meaning |
|---|---|
| `GET /v1/admin/wholesale/categories`, `POST`, `GET /{id}`, `PATCH /{id}`, `DELETE /{id}` | Categories: `name { en, de? }`, `slug`, `description`, `sortOrder`, `isVisible`, `image`, `productCount` |
| `PUT /v1/admin/wholesale/categories/order` | `{ orderedIds }`, may be partial |
| `PUT` \| `PATCH` \| `DELETE /v1/admin/wholesale/categories/{id}/image` | One picture per category |
| `GET /v1/admin/wholesale/categories/{id}/products`, `PUT …/products/order` | The products of a category in display order, and their order |
| `GET /v1/admin/wholesale/products?status=&categoryId=&q=&isAvailable=&sort=&page=&limit=` | Page of product summaries, each with `skus[]` (`id`, `sku`, `packSize`, `unitsPerCarton`, `carton { units, label, content }`, `isEnabled`, `stock`) and `stock { quantity, shortSkus }` |
| `POST /v1/admin/wholesale/products`, `GET /{id}`, `PATCH /{id}`, `DELETE /{id}` | Products: name, slug, texts, `highlights`, `brand`, `categoryId`, `skus` (1–20), `vatRate`, `status`, `isAvailable`, `sortOrder`, `storageType`, `food`, `searchKeywords` |
| `POST /v1/admin/wholesale/products/from-retail` | `{ productId, categoryId, skus?, status?, copyImages? }`: a one-time copy of a retail product with the cartons given |
| `POST /v1/admin/wholesale/products/{id}/skus`, `PATCH` \| `DELETE …/skus/{skuId}` | SKUs: `sku?` (generated `RFW-00001…`), `packSize { value, unit }`, `unitsPerCarton` 1–1000, `isEnabled`, `stock` (opening count, on create only) |
| `PUT /v1/admin/wholesale/products/{id}/skus/{skuId}/stock` | `{ quantity }` or `{ delta }`, `note?`: sets or adjusts the cartons on hand through the ledger; below zero allowed. Answer `{ product, sku, movement }` |
| `GET /v1/admin/wholesale/products/{id}/stock-movements?skuId=&page=&limit=` | The stock ledger of the product, newest first: `reason` (`adjustment` \| `import` \| `quotation_accepted`), `delta`, `quantityBefore`, `quantityAfter`, `quotationNumber`, `admin`, `note` |
| `POST /v1/admin/wholesale/products/{id}/images`, `PUT …/images/order`, `PUT` \| `PATCH` \| `DELETE …/images/{imageId}` | As the retail product images (section 8), but stored as uploaded: no margin is cut off, and there is no `keepAsUploaded` and no `framing` |
| `POST /v1/admin/wholesale/import/preview`, `POST …/import`, `GET …/export?type=categories\|products` | The CSV flow of section 9 with the wholesale columns; the report has `skuId` where the retail one has `variantId` |

**Errors:** `400 WHOLESALE_SKU_INVALID`, `400 WHOLESALE_CATEGORY_ORDER_INVALID`, `400 WHOLESALE_PRODUCT_ORDER_INVALID`, `400 STOCK_CHANGE_INVALID`, `404 WHOLESALE_CATEGORY_NOT_FOUND`, `404 WHOLESALE_PRODUCT_NOT_FOUND`, `404 WHOLESALE_SKU_NOT_FOUND`, `409 WHOLESALE_CATEGORY_SLUG_TAKEN`, `409 WHOLESALE_PRODUCT_SLUG_TAKEN`, `409 WHOLESALE_SKU_TAKEN`, `409 WHOLESALE_CATEGORY_HAS_PRODUCTS`, `409 WHOLESALE_SKU_LAST`.

---

## 26. Discount codes (retail shop)

Promotional codes for the retail shop: percentage, fixed-amount or free delivery, with an optional minimum, period, usage limit and once-per-customer rule, for all customers, for those with an account or for some email addresses (since 2026-12-24); the customer applies one on the checkout page, the order holds a use while its payment page is open, and only the payment counts it (since 2026-12-08 an unpaid, abandoned, cancelled or expired checkout leaves the code free for the same customer). [discount-codes.md](../features/discount-codes.md) has the rules, the arithmetic and the full objects. The wholesale site is not involved.

| Endpoint | Body / query | Answer |
|---|---|---|
| `GET /v1/admin/discounts?q=&status=&page=&limit=` | `q` searches code and note; `status` one of `active` \| `inactive` \| `scheduled` \| `expired` \| `exhausted` | page of codes, newest first |
| `POST /v1/admin/discounts` | `{ code?, note?, type: "percent" \| "fixed" \| "free_delivery", value, appliesToSaleItems?, categoryIds?, brands?, customerEligibility?, eligibleEmails?, minOrderValue?, startsAt?, expiresAt?, maxUses?, oncePerCustomer?, isActive? }`; without `code` one of 8 characters is generated | `201 { discount }` |
| `GET /v1/admin/discounts/{id}` | | `{ discount }` |
| `PATCH /v1/admin/discounts/{id}` | any field; a field that is left out stays as it is; `null` removes `note`, `minOrderValue`, `startsAt`, `expiresAt`, `maxUses` (an empty `note` removes it too); `isActive` switches the code; `categoryIds` and `brands` replace the list that was there, `null` or `[]` opens the code to every category or brand; `eligibleEmails` replaces the list of addresses | `{ discount }` |
| `DELETE /v1/admin/discounts/{id}` | | `204`; `409 DISCOUNT_IN_USE` once an order used or reserved it |
| `GET /v1/admin/discounts/{id}/uses?page=&limit=` | | page of `{ id, orderId, orderNumber, customer { id, email }, amount, state: "reserved" \| "used" \| "released" \| "returned", at, settledAt, returnedAt }` (`returned` and `returnedAt` since 2026-12-31: the paid order was cancelled or refunded in full and the code was given back, section 49) |

The code: `id`, `code` (upper case), `note`, `type`, `value` (whole percent, or cents), `appliesToSaleItems`, `scope` (below), `customerEligibility` and `eligibleEmails` (below), `minOrderValue`, `startsAt`, `expiresAt`, `maxUses` (`null` = unlimited), `oncePerCustomer`, `isActive`, `usedCount` (paid orders: the only thing that uses a code), `reservedCount` (uses held right now by orders at the payment page; a hold is released when the page closes unpaid, the order is cancelled or the customer checks out again, and is never a redemption), `remainingUses` (`null` when unlimited), `state`, `createdBy`, `createdAt`, `updatedAt`.

**Codes for categories and brands (since 2026-12-14).** `categoryIds` (ids of categories, up to 200) and `brands` (brand names as the products carry them, up to 200) limit a code to those products; left out or empty, the code is for all products, as every code made before. A category includes its sub-categories. With both lists, a product must be in one of the categories **and** of one of the brands. The discount is then taken off the lines of those products only: a percentage of them, or a fixed amount that is never more than they cost. `appliesToSaleItems: false` leaves out their reduced products; `minOrderValue` still counts the whole cart. Not for `free_delivery`. The code answers `scope { kind: "all" | "categories" | "brands" | "categories_and_brands", categories: [{ id, name { en, de } }], brands: [] }`; `name` is `null` for a category deleted since. The choices for a form: the category tree (section 7) and `GET /v1/admin/automatic-discounts/brands` (section 39). In full: [discount-codes.md](../features/discount-codes.md), section 2.1.

**Customer eligibility (since 2026-12-24).** `customerEligibility` says who may use a code:

| Value | Label | Who |
|---|---|---|
| `all` (default) | All customers | customers who are signed in, and guests |
| `registered` | Registered customers only | customers who have an account and are signed in |
| `emails` | Specific email addresses | the people behind `eligibleEmails`, with or without an account |

- Every code answers `customerEligibility` and `eligibleEmails`, in the list and in the detail. A code made before answers `"all"` and `[]`; nothing was migrated.
- `eligibleEmails` is a list of 1 to 500 email addresses, needed for `emails` and kept for `emails` only: sent with `all` or `registered` it is not stored, and a code that changes away from `emails` loses its list. The API stores each address trimmed and in lower case and answers it so; `Anna@Example.com` and `anna@example.com` are one address.
- On `PATCH`, `eligibleEmails` **replaces** the list: to add, change or remove an address, send the whole new list. A `PATCH` that names neither field leaves both as they are.
- `400 VALIDATION_FAILED`: a value that is no address, an address longer than 254 characters, the same address twice (in any capitals), more than 500, or an unknown `customerEligibility`. `400 DISCOUNT_ELIGIBILITY_INVALID`: `emails` without an address (on create; on a change that empties the list; or `customerEligibility: "emails"` on a code that has none).
- At the checkout a customer with an account uses the address of the account, and a guest confirms the address with a code sent to it; the API checks who the customer is when the code is applied and again when the order is made. The addresses of a code are answered by these admin routes only. In full: [discount-codes.md](../features/discount-codes.md), section 2.2.

**The code at Stripe (since 2026-12-28).** With the [checkout on Stripe's page](../features/stripe-checkout.md#4-discount-codes) a customer can type a code on Stripe's page, where Stripe checks it by itself. Stripe knows only a percentage or an amount, an end, a number of uses and a minimum; a code with any other rule works in the cart of the shop only. Every code answers, in the list and in the detail:

```json
"stripe": { "eligible": false, "blockers": ["once_per_customer"], "active": false, "syncedAt": null, "error": null }
```

| Field | Meaning |
|---|---|
| `eligible` | `true`: Stripe can check every rule of the code |
| `blockers[]` | The rules that keep the code to the cart: `free_delivery` (the code makes the delivery free), `scope` (categories or brands), `sale_items` (it leaves out products on sale), `customers` (registered customers or email addresses), `once_per_customer` |
| `active` | `true`: Stripe knows the code as it stands and accepts it on its page. `false` for a code that is not eligible, switched off, not begun, over or used up, or that Stripe could not be told |
| `syncedAt` | When Stripe was last told (`null`: never) |
| `error` | Stripe's reason when it could not be told (`null`: none). The API tries again by itself; saving a code never fails over it |

Nothing is sent for it: the API tells Stripe when a code is created, changed, switched or deleted. A use made on Stripe's page shows in `usedCount` and in the uses of the code like any other.

Orders carry the code: `discountCode` in the summary (section 9.2), and in the detail `discount { code, type, value, amount, state }`, `items[].discountAmount`, `totals.discount` and `finalTotals.discount` (0 on orders from before discount codes). The bill of an order names the code in one row, "Discount" and the code ("Discount DIWALI10", not "Discount code DIWALI10"), and no row of a product shows the code or its share (since 2026-12-30, [discount codes](../features/discount-codes.md#10-admin-panel-and-retail-website)). Invoices and credit notes list the discount as negative lines per VAT rate (`Discount DIWALI10`) and carry `totals.discount`. Guest orders take a code too (`discountCode` of the guest checkout).

**Errors:** `400 DISCOUNT_VALUE_INVALID` (a percentage above 100), `400 DISCOUNT_SCHEDULE_INVALID`, `400 DISCOUNT_SCOPE_INVALID` (a category that does not exist, `details.categoryIds`; or a scope on a `free_delivery` code), `400 DISCOUNT_ELIGIBILITY_INVALID` (a code for specific email addresses without an address), `404 DISCOUNT_NOT_FOUND`, `409 DISCOUNT_CODE_TAKEN`, `409 DISCOUNT_IN_USE`. On the store side: `400`/`409 DISCOUNT_NOT_APPLICABLE` with `details { code, reason, messages { en, de } }`.

**Permissions:** `discounts.read` to see codes and uses, `discounts.manage` to create, change, switch and delete.

---

## 27. Referrals

Customers invite others with a code (8 characters, made on first use, `referralCode` on the customer) and the link `<shop>/?ref=<code>`. A referral is made at the sign-up of the invited person (`registered`), counts once their first delivered order stands with nothing to refund (`qualified`, with `orderNumber`), and is `void` (`voidReason: "refunded"`) when all the goods of that order are credited later, or `already_customer` is answered at the sign-up when the person paid for an order as a guest before. Rewards are not built; the records are what a reward will rest on.

| Endpoint | Query | Answer |
|---|---|---|
| `GET /v1/admin/referrals` | `status` (`registered` \| `qualified` \| `void`), `referrerId`, `referredId`, `limit`, `cursor`, `sort` (`createdAt`, `status`) | `{ items: [ { id, status, code, referrerId, referrer, referredId, referred, registeredAt, orderId, orderNumber, qualifiedAt, voidReason, voidAt } ], nextCursor }` |
| `GET /v1/admin/referrals/count` | the same filters | `{ total }` |

**Permission:** `customers.read`.

## 28. Order reviews

Changed on 2026-11-02. A customer reviews a delivered order as a whole, once (rating 1 to 5 and a text, both required); it waits (`pending`) until the admin publishes it (`published`, shown in the shop among what customers say) or rejects it with a note to the customer (`rejected`). The admin may answer (the author sees the answer in the account; since 2026-12-28 the public list of the shop shows no answer and no date) and may delete. Reviews are not about products, and no product carries a rating. [order-reviews.md](../features/order-reviews.md) has the long version.

| Endpoint | Body / query | Answer |
|---|---|---|
| `GET /v1/admin/reviews` | `status`, `customerId`, `orderNumber`, `rating`, `limit`, `cursor`, `sort` (`createdAt`, `status`, `rating`) | `{ items, nextCursor }` |
| `GET /v1/admin/reviews/count` | the same filters | `{ total }` |
| `GET /v1/admin/reviews/{id}` | | `{ review }` |
| `POST /v1/admin/reviews/{id}/approve` | | `{ review }`, published |
| `POST /v1/admin/reviews/{id}/reject` | `{ note }` (shown to the customer) | `{ review }`; a published review is taken off the shop |
| `POST /v1/admin/reviews/{id}/reply` | `{ text }` | `{ review }`, the answer the author sees in the account, not shown in the public list; answering again replaces it |
| `DELETE /v1/admin/reviews/{id}/reply` | | `{ review }` |
| `DELETE /v1/admin/reviews/{id}` | | `204`; the customer may review the order again |

The review: `id`, `orderId`, `orderNumber`, `customerId`, `customer`, `rating`, `text`, `locale`, `authorName` ("Priya S."), `status`, `publishedAt`, `moderation { adminId, admin, at, note }`, `reply { text, adminId, admin, at }`, `writtenAt`, `updatedAt`.

**Permissions:** `reviews.read` to look, `reviews.manage` to decide, answer and delete. **Errors:** `404 REVIEW_NOT_FOUND`. The order detail no longer carries a `feedback` block.

## 29. Problem reports

After a delivery, within `returnPolicy.issueWindowDays`, a customer reports what went wrong with an order: the products concerned with the units affected, the problems (`damaged`, `missing`, `wrong_item`, `not_fresh`, `late`, `other`), a description, up to five photos, and what they would like (`preferredResolution`: `refund`, `replacement`, `none`). Numbers are `RF-1084-P1`. Statuses: `open` → `in_review` → `resolved` | `rejected`; `cancelled` when the customer takes it back while `open`. The customer is emailed when the report is received, resolved or rejected.

| Endpoint | Body / query | Answer |
|---|---|---|
| `GET /v1/admin/issues` | `status`, `orderNumber`, `customerId`, `limit`, `cursor`, `sort` (`createdAt`, `status`) | `{ items, nextCursor }` |
| `GET /v1/admin/issues/count` | the same filters | `{ total }` |
| `GET /v1/admin/issues/{id}` | | `{ issue }` |
| `POST /v1/admin/issues/{id}/review` | `{ note?, internalNote? }` | `{ issue }`, `in_review`; the customer can no longer take it back; no email |
| `POST /v1/admin/issues/{id}/resolve` | `{ resolution: "refund" \| "replacement" \| "none", items?: [ { variantId, quantity } ], note?, internalNote? }` | `{ issue }`, `resolved`. `refund`: the units in `items` (default: as reported) come off the delivered quantity of the order, as a correction with the reason from the problems (`missing`, `wrong_item`, `damaged`, else `customer_complaint`) and the note "Problem report RF-1084-P1"; the credit note is issued and the refund waits in the refund queue of section 11. `replacement`: noted, sent again by hand. `none`: settled with the note |
| `POST /v1/admin/issues/{id}/reject` | `{ note, internalNote? }` | `{ issue }`, `rejected` |

The report: `id`, `issueNumber`, `orderId`, `orderNumber`, `customerId`, `customer`, `status`, `reportedAt`, `decidedAt`, `items[] { productId, variantId, sku, name, packSize, quantity, refundedQuantity, unitPrice, vatRate }`, `reportedAmount` (cents of the reported units), `problems`, `description`, `images[]` (as product images), `preferredResolution`, `resolution { type, amount (cents credited), note, adminId, admin, at }`, `internalNote`, `statusHistory[]`, `updatedAt`.

**Permissions:** `orders.read` to look, `orders.manage` to decide. **Errors:** `404 ISSUE_NOT_FOUND`, `409 ISSUE_TRANSITION_NOT_ALLOWED`, `400 ISSUE_QUANTITY_INVALID` (more than reported, or nothing to refund), `400 ORDER_ITEM_NOT_FOUND`.

## 30. Points and rewards (loyalty coins)

Added on 2026-11-02; **the rules changed on 2026-12-30** ([rewards.md](../features/rewards.md) has the long version, with what the panel changes). Customers collect **coins** for paid orders (a percentage of what was paid, delivery included; credited with the payment, pending for 15 days, then redeemable), the verified sign-up, referrals that qualify and published reviews, and redeem them in the cart at a fixed value: 100 coins are 1.00 euro. Coins expire after a validity period, counted from the day they are credited and fixed for an order when it is placed. The admin sets the reward percentage, the validity and the other rules; the program is off until switched on. Every movement is a ledger row with a key, written once; the balance is the sum.

| Endpoint | Body / query | Answer |
|---|---|---|
| `GET /v1/admin/rewards/settings` | | `{ settings }`: `enabled`; `earning { order { enabled, coinsPerEuro, percent }, welcome { enabled, coins }, referral { inviter, invitee }, review, campaign { enabled, multiplier, startsAt, endsAt, name } }`; `redemption { enabled, percentPerCoin, minCoins, minRedeemValue, minOrderValue, maxCoinsPerOrder, maxDiscount, combinableWithDiscountCodes }` (cents; `null` = off); `expiry { enabled, inactivityMonths, validityDays }`. `earning.order.percent` is the reward in percent of what is paid (100: a coin per euro; 50: 50 coins for a payment of 100 euros) and `coinsPerEuro` the same as coins per euro (`percent / 100`); `expiry.validityDays` the days coins are valid from the day they are credited. `redemption.percentPerCoin` and `expiry.inactivityMonths` are not read any more (since 2026-12-30) |
| `PUT /v1/admin/rewards/settings` | the whole document. `earning.order.percent` (0–100,000, two decimals) or `coinsPerEuro` (`percent` counts when both are sent); `expiry.validityDays` (1–3650), `expiry.inactivityMonths` and `redemption.percentPerCoin` are optional, and what is stored stays when they are left out | `{ settings }`; `400 REWARDS_SETTINGS_INVALID` when the campaign ends before it starts. A change reaches orders placed afterwards and coins credited afterwards: placed orders and credited coins keep their reward and their dates |
| `GET /v1/admin/rewards/summary` | | `{ accounts, accountsWithBalance, coinsOutstanding, coinsPending, coinsReserved, last30Days { earned, redeemed, returned, reversed, adjusted, expired, ordersWithCoins } }` (`coinsOutstanding`: coins that can be redeemed; `coinsPending`: credited and not redeemable yet) |
| `GET /v1/admin/rewards/accounts` | `customerId`, `withBalance`, `limit`, `cursor`, `sort` (`available`, `lastActivityAt`, `createdAt`) | `{ items, nextCursor }` |
| `GET /v1/admin/rewards/accounts/{customerId}` | | `{ account, transactions }` (the latest 50); `404 CUSTOMER_NOT_FOUND` |
| `POST /v1/admin/rewards/accounts/{customerId}/adjust` | `{ coins (signed), reason: goodwill \| correction \| misuse \| other, note? }` | `201 { account, transaction }`; `400 REWARDS_AMOUNT_INVALID` for 0. Coins given can be redeemed at once and expire by the validity of today; coins taken come from the credits that expire first |
| `GET /v1/admin/rewards/transactions` | `customerId`, `type`, `orderNumber`, `limit`, `cursor`, `sort` (`createdAt`, `type`) | `{ items, nextCursor }` |
| `GET /v1/admin/rewards/transactions/count` | the same filters | `{ total }` |

**Account:** `id`, `customerId`, `customer`, `available` (can be redeemed now, never below 0), `availableAmount` (its value in cents), `balance` (exact, below 0 after coins were taken back), `pending` (credited, not redeemable yet), `pendingAmount`, `reserved` (held by unpaid orders), `earnedTotal`, `redeemedTotal`, `lastActivityAt`, `nextAvailableAt` (the day the next pending coins can be redeemed), `expiresAt` and `expiringCoins` (the next day on which coins expire and how many; before 2026-12-30 the day the whole balance expired), `coins[] { id, type, orderNumber, coins, amount, creditedAt, availableAt, expiresAt, state: pending | available }` (the coins by credit; coins from before 2026-12-30 are one entry without `id`, `type` and dates), `createdAt`, `updatedAt`. In the list, `available` and `pending` are as of the last time the account was read or the daily job ran. **Transaction:** `id`, `type` (`order`, `welcome`, `referral_inviter`, `referral_invitee`, `review`, `redeem`, `redeem_return`, `reversal`, `adjustment`, `expiry`), signed `coins`, `state` (`done`; `reserved`, `spent`, `released` for `redeem`), `orderId`, `orderNumber`, `reference`, `rate`, `reason`, `note`, `availableAt`, `expiresAt`, `pending`, `remaining` (the four on a row that gave coins: from when they can be redeemed, until when, whether they still wait, and how many of them are still the customer's), `customerId`, `customer`, `adminId`, `admin`, `key`, `at`.

**Orders** carry `rewards { coins, amount, centsPerCoin, percentPerCoin, state: reserved | used | released }` when coins were redeemed (`centsPerCoin` 1 since 2026-12-30 and `percentPerCoin` `null`; the other way round on an order from before), `items[].rewardAmount`, `totals.rewards` and `finalTotals.rewards`; invoices and credit notes a negative line "Coins redeemed (59)" per VAT rate and `totals.rewards`. An amount refunded gives the coins spent on it back and takes back its share of the coins the order earned, at the reward the order was placed with; a cancelled paid order gives all coins back and loses all it earned.

**Permissions:** `rewards.read` to look, `rewards.manage` to set the rules and adjust by hand. `POST /v1/jobs/run` also answers `rewards { expired, released }`: the credits whose coins expired and the credits whose pending coins became redeemable.

---

## 31. Supplier file: import, stock and calculated prices

Added on 2026-11-10; the file format and the key of a line changed on 2027-01-01 (section 51); what is listed, how a pack size is read and the lists of an upload on 2027-01-02 (section 52). [supplier-import-and-pricing.md](../features/supplier-import-and-pricing.md) has the long version, with the bodies and answers of every endpoint and the screens the panel needs. The buying centre's daily CSV is the source of the retail catalogue. Its columns `sku`, `product` and `on_hand` are required; `unit`, `cost_eur`, `vat_rate_pct` and `barcode` are read; every other column (`category`, `next_expiry`, `unit_price_eur`, `product_id`, `vat_on_cost_eur`, `cost_incl_vat_eur`) is ignored and not stored. A line is recognised by the supplier's SKU, never by its name. An upload sets stock (quantity rounded down, never below 0, less the safety buffer) and buying price of the pack sizes the shop has, **never their selling price or sale price** (whatever the price mode; where the supplier's price differs from the file before, the pack size is added to the list of supplier price changes), fills an empty barcode, creates complete new lines as **draft** products in the hidden category `unsorted`, and keeps incomplete lines in a review list. A pack size whose SKU is not in the file gets the stock the admin types for it; none is set to zero or left as it is unasked. It never publishes a product and never changes names, texts, images, categories or URLs.

| Endpoint | Body / query | Answer |
|---|---|---|
| `POST /v1/admin/supply/import/preview` | `{ rows: [{ sku, product, on_hand, unit?, cost_eur?, vat_rate_pct?, barcode?, … }], fileName?, missingStock?: [{ itemId, quantity }], buyingPrices?: [{ supplierSku, cost }], includeOutOfStock? }`, at most 20,000 rows; `quantity` a whole number from 0 to 1,000,000; `cost` in cents without VAT, above 0, up to four decimals | `{ summary, rows, duplicates, applied: false, importId: null }`; nothing is written. `400 SUPPLY_FILE_FORMAT` (`details: { missingColumns, requiredColumns }`) for a file without the column `sku`, `product` or `on_hand` |
| `POST /v1/admin/supply/import` | the same | the same report with `applied: true` and `importId`; `409 SUPPLY_MISSING_STOCK_REQUIRED` (`details: { missing, unanswered, itemIds }`) while a pack size the file lacks has no entry in `missingStock`, and nothing is written then; `400 SUPPLY_FILE_FORMAT` |
| `GET /v1/admin/supply/imports` | | `{ items }`: the last 60 uploads, each with `revertedAt`, `revertible` and `tasks { pending, completed }` |
| `POST /v1/admin/supply/imports/{id}/revert` | none | `{ importId, stock, costs, sizes, priceChangesRemoved, tasksRemoved, lines, linesKept, linesRemoved }`: the newest upload is taken back, once; `404 SUPPLY_IMPORT_NOT_FOUND`, `409 SUPPLY_IMPORT_NOT_REVERTIBLE` |
| `GET /v1/admin/supply/price-changes` | `status` (`pending`, `completed`), `q`, `importId`, `limit`, `cursor` | `{ items, nextCursor, counts: { pending, completed } }`; an item: `id`, `detectedAt`, `importId`, `fileName`, `supplierSku`, `supplierName`, `productId`, `variantId`, `productExists`, `productName`, `productStatus`, `sku`, `packSize`, `oldCost`, `newCost`, `difference` (cents, without VAT), `status`, `statusChangedAt`, `statusChangedBy` |
| `PATCH /v1/admin/supply/price-changes/{id}` | `{ status: "pending" \| "completed" }` | the item; only the status changes, no price; `404 SUPPLY_PRICE_CHANGE_NOT_FOUND` |
| `GET /v1/admin/supply/tasks` | `kind` (`new_product`, `back_in_stock`, `missing_product`, `missing_buying_price`), `status` (`pending`, `completed`), `importId`, `q`, `limit`, `cursor` | `{ items, nextCursor, counts: { pending, completed }, byKind: { new_product, missing_product, missing_buying_price, back_in_stock } }`; an item: `id`, `kind`, `detectedAt`, `importId`, `fileName`, `itemId`, `supplierSku`, `supplierName`, `lineState` (`linked`, `review`, null), `productId`, `variantId`, `productExists`, `productName`, `productStatus`, `sku`, `packSize`, `supplierStock`, `previousSupplierStock` (only `back_in_stock`), `cost` (cents, without VAT), `shopStock`, `enteredStock`, `currentStock`, `currentCost`, `status`, `statusChangedAt`, `statusChangedBy` |
| `PATCH /v1/admin/supply/tasks/{id}` | `{ status: "pending" \| "completed" }` | the item; only the status changes, no stock and no price; `404 SUPPLY_TASK_NOT_FOUND` |
| `GET /v1/admin/supply/items/counts` | | `{ review, reviewInStock, linked, missing, problems: { … }, hints: { … } }` |
| `GET /v1/admin/supply/items` | `state` (`review`, `linked`, `missing`), `problem`, `q` (name or supplier SKU), `inStock` (`true`: only lines the supplier had in stock), `limit`, `cursor` | `{ items, nextCursor }`; a line has `supplierSku`, `barcode`, `statedSize`, `soldByPiece` and `inStock` |
| `PATCH /v1/admin/supply/items/{id}` | `{ packSize?, brand?, title?, cost?, vatRate? }`, null removes | the line |
| `POST /v1/admin/supply/items/{id}/resolve` | `{ as: "new" }` or `{ as: "same", variantId? }` | the line; `409 SUPPLIER_ITEM_INCOMPLETE` (`details.problems`), `409 SUPPLIER_ITEM_LINKED`, `404 SUPPLIER_ITEM_NOT_FOUND` |
| `GET /v1/admin/supply/settings` | | `{ settings: { safetyUnits, pricing: { fulfilmentPercent, marginPercent }, brands: [{ prefix, name }], publishCheck, purchaseCheck } }` |
| `PUT /v1/admin/supply/settings` | the same document (`brands` optional) | `{ settings, repriced }`; the calculated prices are calculated again only when a value of `pricing` changed (`repriced` is 0 otherwise) |
| `GET /v1/admin/supply/products/{id}/pricing` | | the rule of the product with the source of each value, and per pack size its own rule (`rule`, `sources`, `override`), buying price, the VAT rate of the supplier (`costVatRate`), calculation step by step, current price and profit |
| `POST /v1/admin/supply/products/{id}/merge` | `{ fromProductId }` | `{ productId, removedProductId, moved: [{ variantId, sku, packSize }], duplicates: [{ packSize, variantId, sku, removedSku }], waiting: [{ itemId, name, sku }] }`; `409 PRODUCT_IS_ACTIVE`, `409 PRODUCT_IN_USE`, `400 PRODUCT_VARIANT_INVALID`, `404 PRODUCT_NOT_FOUND` |

**Report rows:** `row` (null for `missing`), `supplierSku`, `name`, `action` (`create`, `update`, `unchanged`, `review`, `missing`, `skipped`, `error`; an unchanged row is listed only when it has a note, and a row of an article the supplier has no stock of only with `includeOutOfStock: true`), `itemId`, `productId`, `variantId`, `sku` (the article number of the shop), `supplierStock` (the quantity as stated), `inStock`, `cost` (the buying price of the row in cents), `statedSize` (the size as the supplier wrote it, null for none), `isNew: true` (an article in stock the shop meets for the first time), `backInStock: true` with `previousSupplierStock` (an article the shop knows that the supplier had none of in the file before and has again; never with `isNew`; listed also when `unchanged`), `missingCost: true` with `enteredCost` and `currentCost` (a row in stock without a buying price), `changes { stock?, cost?, costVatRate?, gtin?, packSize?, price? }` as `[before, after]` (`packSize` as two labels, `["50 g", "45 g"]`, where the pack size takes the new size of the supplier's article; `price` only on a `create` row: the selling price of a pack size the shop has is never written), `supplierPriceChange` as `[before, after]` in whole cents where the supplier's price differs from the file before, `problems` (`duplicate_sku` for a skipped row, with `duplicateRows`; a sentence for an error), `notes` (`vat_differs`, `no_cost`, `cost_entered`, `sold_by_piece`, `multipack_total`, `size_converted`, `sku_assigned`, `name_changed`, `size_replaced`, `size_differs`, `barcode_differs`, `barcode_invalid`, `barcode_shared`, `barcode_taken`), `hints` (`alcohol`, `tobacco`, `deposit`, `frozen`, `per_kilogram`), `renameOf { id, name }`, and for `missing` rows `currentStock`, `enteredStock` and `previousSupplierStock` (the supplier's quantity in the last file that had the line). `duplicates` of the report: `[{ supplierSku, rows }]`. **Summary:** `rows`, `inStock`, `hidden`, `soldOut`, `newArticles`, `backInStock`, `missingCost`, `missingCostUnanswered`, `create`, `newProducts`, `update`, `unchanged`, `review`, `missing`, `missingUnanswered`, `skipped`, `duplicateSkus`, `error`, `adopted`, `stockChanges`, `costChanges`, `supplierPriceChanges`, `barcodeChanges`, `sizeChanges`, `manyMissing`.

**Problems of a waiting line:** `multipack`, `size_ambiguous`, `weight_mismatch`, `uom_unknown`, `no_cost`, `no_vat`, `duplicate_name`, `possible_rename`, `product_removed`, `conflict`, `duplicate_listing`.

**The same article twice.** The supplier sometimes writes one article in two ways, and the upload makes two products of it. `POST /v1/admin/supply/products/{id}/merge` merges `fromProductId` into the product of the URL: its pack sizes move with their article numbers, stock, buying prices, histories and lines of the supplier's file, their URLs follow the product of the URL, and their prices are calculated again by its rule and VAT rate. Their images move with them. Then the other product is removed with its texts. A pack size both have (`duplicates`) stays as the product of the URL has it, with its own images, or with those of the other one if it had none; the line of the supplier's file of the other one waits in the review list as `duplicate_listing` (`waiting`), with `renameOf` naming the line the shop follows, so that the next upload does not create the product again. `resolve` with `as: "same"` on such a line makes the shop follow it instead. Cannot be undone; the product that goes must not be shown in the shop and must be in no order.

**Calculated prices (margin formula since 2026-12-07).** Two margins, each a share of the result and below 100: buying price ÷ (1 − `fulfilmentPercent` / 100) is what the pack costs; that ÷ (1 − `marginPercent` / 100) is the price without VAT; plus the VAT of the product. Every step is rounded to the cent: 100.00 at 10 and 40 is 111.11, then 185.18, then 198.14 with 7 % VAT. The rule of the shop is in the supply settings; a category and a product can set single values differently with `pricing { fulfilmentPercent?, marginPercent? }` on `POST`/`PATCH` of categories and products (null removes it; both answers include `pricing`). Values go from 0 to 99.99 with two decimals; 100 and more, and the fields of before (`markupPercent`, `extraPercent`, `extraAmount`), answer `400 VALIDATION_FAILED`. Pack sizes accept and answer `cost` (cents, decimals allowed), `costVatRate` (the VAT rate of the supplier in hundredths of a percent, null removes it; without it the rate of the product counts; an upload sets it from the supplier's file) and `priceMode` (`auto`: the regular price follows the calculation; `manual`: only the admin changes it). Sending a `regularPrice` without `priceMode` makes a pack size `manual`. Every change of a rule, of the category or VAT rate of a product, or of the parent of a category calculates the `auto` prices under it again in the same request. A rule stored before 2026-12-07 is answered as the margins that give the same price until `npm run db:price-rules` has rewritten it ([supplier import and pricing](../features/supplier-import-and-pricing.md#from-markup-to-margin)).

**A rule per pack size (added 2026-11-11).** A pack size (SKU) can set values of the rule itself, below its product: `priceRule { fulfilmentPercent?, marginPercent? }` on a pack size, in `POST /v1/admin/products` (inside `variants[]`), `POST /v1/admin/products/{id}/variants` and `PATCH /v1/admin/products/{id}/variants/{variantId}`. Both from 0 to 99.99 with two decimals; `400 VALIDATION_FAILED` otherwise. Each value is taken from the nearest level that sets it: pack size, product, category, shop. A value left out or sent as `null` follows the level above; what is sent replaces what the pack size had, and `priceRule: null` (or `{}`) removes it. Every pack size in the admin answers carries `priceRule`: the object, or `null` when it follows its product, which is the case for every pack size until the admin sets something. A pack size in mode `auto` is calculated again in the same request; one in mode `manual` keeps its price, and its rule then only says what that price earns. An upload of the supplier's file calculates each `auto` pack size by its own rule. In `GET /v1/admin/supply/products/{id}/pricing` the top-level `rule`, `sources` and `override` are those of the product, and every entry of `variants` has its own `rule` (what it is calculated by), `sources` (`shop`, `category`, `product` or `variant` per value) and `override` (what the pack size sets itself, or `null`); `calculated` and `profit` use the rule of the pack size. The order snapshot (`costing`, section 32) holds the rule of the pack size that was ordered. Example: Rice 5 kg without `priceRule` follows the shop (10 % and 40 %); Rice 10 kg with `priceRule: { "fulfilmentPercent": 12, "marginPercent": 30 }` is calculated with 12 % and 30 %.

**Regular price and margin (added 2026-12-28).** On a pack size in mode `auto` the admin can set the margin or the regular price, and the other follows. `PATCH /v1/admin/products/{id}/variants/{variantId}` with `priceRule.marginPercent` calculates the price, as before. The same call with `{ "priceMode": "auto", "regularPrice": 1605 }` keeps the mode and sets the margin of the pack size to the one that gives the price (`priceRule.marginPercent`, two decimals); the answer carries both. Only the margin changes: buying price, fulfilment charge, the VAT rate of the supplier, the VAT of the product, the rules above the pack size and the other pack sizes stay. The price stored is the one the calculation gives for that margin. It is the price sent, except where no margin gives it: the VAT is rounded on its own, so at 7 % there is 16.12 and 16.14 and no 16.13, and then the nearest price is stored (the lower of two equally near). A price below the buying cost plus VAT is refused with `400 PRODUCT_PRICE_INVALID` and `details { regularPrice, lowestPrice }`: no margin is negative. Without a buying price the price is stored as sent and the rule stays. Sent in one request, a `priceRule.marginPercent` that differs from the margin in force counts and the price follows from it; a margin that is as it was leaves the word to `regularPrice`. A `regularPrice` without `priceMode` makes the pack size `manual` as before, and on creation the price of an `auto` pack size is still a placeholder. `POST /v1/admin/products/{id}/variants/{variantId}/price-calculation` answers the same figures without saving (section 8). Example: buying price 9.00, fulfilment 10 %, VAT 7 %; a regular price of 16.05 gives `priceRule { "marginPercent": 33.33 }`, and a buying price of 12.00 then gives 21.39.

**Before a product is sold (changed 2026-12-07).** A product is saved and activated whatever it lacks: `POST /v1/admin/products` and `PATCH /v1/admin/products/{id}` with `status: "active"` are never refused for it, and `409 PRODUCT_NOT_READY` no longer exists. Every product answer of the admin API (list, detail, `POST`, `PATCH`) has `readiness: { ready, missing, waived, warnings, held }`. `missing`: `category` (still in "Unsorted"), for food `name_de`, `ingredients_de`, `allergens_de`, `responsible_business` (`food.manufacturer`), and for goods the supplier's file marks `alcohol`, `tobacco`, `deposit`, `fireworks`, `hair_dye`, `health_product`. `warnings` hold nothing up. Food is every product outside a category with `nonFood: true` (categories accept and answer `nonFood`; it counts for the categories below). A check that does not apply is waived per product with `publishWaivers: [...]` on the product. The supply settings carry `purchaseCheck` (default false; `PUT` takes it, left out: unchanged): while it is on, customers cannot order an active product with something in `missing` (`held: true`; the shop answers `canOrder: false` with `product_unavailable`, the checkout `409 ORDER_ITEMS_NOT_ORDERABLE`). `GET /v1/admin/products?incomplete=true|false` filters by it, and `GET /v1/admin/products/{id}/readiness` answers `{ readiness, enforced }`. A product row of a spreadsheet import that left its product active and incomplete has `missing: [...]` in the report. `publishCheck` is still taken and answered and has no effect. A brand with an empty `name` marks a prefix that is not a brand. Details: [supplier import and pricing](../features/supplier-import-and-pricing.md#before-a-product-is-sold).

**Permissions:** `catalog.read` to look, `catalog.manage` to upload, resolve and set the rule. Nothing of this is in any customer endpoint.

---

## 32. Costs and profit of an order

Added on 2026-11-11 ([order-profit.md](../features/order-profit.md) has the long version, with every field, the rules and the screens of the panel). What an order earned: the price of each product as it came about from its buying price (the price rule of section 31), and the costs of the order itself. Internal; a permission of its own, because buying prices and profit are not for everyone who works on orders.

| Endpoint | Body | Answers |
| -------- | ---- | ------- |
| `GET /v1/admin/finance/settings` | | `{ settings: { deliveryCost, deliveryCostVatRate, packagingCost, otherCost, paymentFee: { percent, fixed } } }` |
| `PUT /v1/admin/finance/settings` | the same document, whole | `{ settings }`; `400 VALIDATION_FAILED` |
| `GET /v1/admin/finance/orders/{id}/profit` | | the breakdown of the order; `404 ORDER_NOT_FOUND` |

**Settings.** Cents per order: `deliveryCost`, `packagingCost`, `otherCost` (whole, 0 to 1,000,000). `deliveryCost` is what the delivery service is paid, as it is invoiced: **VAT included**. `packagingCost` and `otherCost` are without VAT. For an order placed while delivery is priced by the box (section 34), `deliveryCost` and `packagingCost` count once per box of the order: two boxes are two parcels to send and two cartons to fill. `otherCost` stays per order. `deliveryCostVatRate` (added 2026-12-17) is the VAT rate of the delivery service, which `deliveryCost` holds, in hundredths of a percent (`1900` is 19 %, `0` an invoice without VAT; whole, 0 to 10,000) or `null` when it is not stated: the VAT of the delivery service is then not on record for the orders placed, none is assumed, and their whole delivery cost counts against the profit. Where a rate is stated, the VAT is taken out of the delivery cost at that rate (`699` at `1900` holds `112`) and the profit counts the rest. It is the one field that may be left out of the `PUT`: the stored rate then stays. `paymentFee` is the estimate of what the payment provider takes: `percent` of what the customer pays (0 to 100, two decimals) plus `fixed` cents per payment (0 to 10,000); the default is Stripe's price for a standard European card in Germany, 1.5 % + 25 cents. A change counts for orders placed from then on: every order keeps the costs that were valid when it was placed.

**The breakdown.** Cents; everything without VAT unless a field says otherwise; buying prices and what follows from them with up to four decimals.

- `state`: `paid`, `not_paid` (the figures are what is expected) or `cancelled`. `complete` is false when a line has no buying price (`linesWithoutCost`): the profit is then too high.
- `lines[]`: `productId`, `variantId`, `sku`, `name`, `packSize`, `vatRate`, `vatPercent`; `unit { cost, basis, rule, supplierVatRate, supplierVatPercent, priceMode, calculation { cost, fulfilment, buyingTotal, supplierVat, supplierPayment, margin, net, vat, price, netVat }, price, regularPrice }` (one pack: its buying price, the rule of its pack size, the VAT rate of the supplier, the steps to the calculated price, the price charged; `basis` is `margin`, or `markup` for an order placed before 2026-12-07, whose `rule` is `{ fulfilmentPercent, extraPercent, extraAmount, markupPercent }` and whose figures are worked out as they were then); `quantity { ordered, delivered, returned, restocked, kept }`; and `ordered` and `final`, each `{ units, gross, discount, vat, netRevenue, costUnits, handledUnits, buyingCost, fulfilmentCost, buyingTotal, supplierVat, supplierPayment, profit, marginPercent, netVat }`: buying price, fulfilment, their sum (the buying cost without VAT), the VAT of the supplier (Vorsteuer) and what the supplier is paid, the price without VAT (`netRevenue`), the VAT of the customer (`vat`, Umsatzsteuer), the price paid (`gross`), the gross profit, the margin really made and the VAT left to pay (`netVat`, Zahllast). `supplierVat`, `supplierPayment` and `netVat` of a line carry a tenth of a cent, three decimals of a euro: `16.4` is 0.164 €.
- `ordered` and `final` for the whole order: `revenue { products, deliveryFees, deliveryFeesVat, vatRounding, total }` (`deliveryFees`: what the customer is charged for the delivery, **VAT included**, as in the bill: `499` for 4.99 €, `0` for a free delivery; `deliveryFeesVat`: the VAT in them, which is no revenue; `total = products + deliveryFees − deliveryFeesVat + vatRounding`), `costs { buying, fulfilment, delivery, deliveryVat, packaging, paymentFee, other, goodwill, total }` (**changed on 2026-12-18:** `delivery` is what the delivery service is paid, **VAT included**: `699` for 6.99 €. `deliveryVat` is the VAT in it, `delivery × rate ÷ (100 % + rate)` at the rate kept with the order: `112`. It comes back from the tax office and is no cost, so `total` is every cost with the delivery cost without it, and `netProfit` counts 5.87 for a delivery cost of 6.99. `deliveryVat` is `null` where the order has no rate on record: nothing is taken out and the whole delivery cost counts), `goods { buyingTotal, supplierPayment, grossProfit, marginPercent }` (the goods alone: what they cost, what the supplier is paid, what they earn before the costs of the order), `vat { customer, supplier, net, goods { customer, supplier, net }, delivery { customer, supplier, net, supplierVatRate, supplierVatPercent } }` (since 2026-12-17 in two parts that share nothing. `goods`: the VAT of the bill without the VAT in the delivery fees, the VAT of the supplier on the goods, and the difference; the VAT of the supplier of every line is added up unrounded and rounded once, so it can differ from the sum of the lines' `supplierVat` by less than a cent, and `goods.supplierPayment` is `goods.buyingTotal` plus it. `delivery`: the VAT in the delivery fees (`0` for a free delivery), the VAT of the delivery service, which is the VAT in `costs.delivery`, taken out of it at the rate kept with the order (the same figure as `costs.deliveryVat`; until 2026-12-18 the rate was wrongly put on top of the cost: 1.33 where 6.99 holds 1.12), or `null` where the order has no rate on record, and the difference, where a `null` takes nothing off. At the top the order as a whole: `customer` is the VAT of the bill, `supplier` the Vorsteuer on record, `net` the total Zahllast, `goods.net + delivery.net`. Whole cents; a net figure can be negative), `netProfit`, `marginPercent`. `ordered` is the order as the customer agreed to it, `final` as it ended after corrections, returns and a cancellation.
- `summary`: the table for the screen. `productRevenue`, `buyingCosts`, `fulfilmentCosts`, `deliveryFees`, `deliveryFeesVat`, `deliveryCost`, `deliveryCostVat`, `packagingCost`, `paymentFee`, `otherCosts`, `profitAsOrdered`, `refundAdjustment`, `netProfit`, `marginPercent`. `profitAsOrdered + refundAdjustment = netProfit`. **`deliveryFees` is what the customer was charged for the delivery, VAT included** (`499` for 4.99 €, `699` for 6.99 €, `0` for a free delivery), and `deliveryFeesVat` the VAT in it; the profit holds it without that VAT. `deliveryCost` is what the delivery service is paid, **VAT included** too, and does not depend on the fees; `deliveryCostVat` (added 2026-12-18) is the VAT in it, or `null` where the order has no VAT rate of the delivery service on record. `profitAsOrdered` and `netProfit` count the delivery cost without that VAT: for 6.99 € with 1.12 € of VAT, 5.87 €. Show it as a small line under the delivery cost, as under the delivery fees. These two are the amounts of the table that include VAT. **Changed on 2026-12-12:** `deliveryRevenue` (the fee without its VAT) and `revenue.delivery` no longer exist.
- `refunds { revenue, costsRecovered, goodwill, profit }`: how refunds changed the result.
- `paymentFee { amount, source, estimate, actual, percent, fixed, reportedAt }`: `source` is `actual` once Stripe reported the fee, `estimate` until then, `none` without a payment. The fee is read when the money is captured, and by `POST /v1/jobs/run` for up to 14 days if Stripe had not booked the payment yet. Stripe keeps it when a payment is refunded.
- `customer { agreed, paid, refunded, kept, bill, vat, pendingRefund }`: what the customer paid and got back, VAT included.
- `costs`: the costs of an order as they were when it was placed, or `null` on orders from before they were kept.

**Rules.** The costs come from the order itself: the buying price of every pack, the price rule of its pack size (its own values, and those of its product, its category and the shop where it has none) and the costs of an order are copied into the order when it is placed, and nothing that changes afterwards changes its profit. A unit that went back on the shelf (corrected away, returned and put back, or part of a cancelled order) was not spent; a unit that came back and was not put back stays a cost. Delivery, packaging and other costs count unless the order was cancelled before it left. Money given back beyond the bill is `goodwill`.

**Permissions:** `finance.read` for the settings and the breakdown, `finance.manage` to change the settings. Nothing of this is in any customer endpoint, nor in the order answers of section 9.

---

## 33. Fulfilment & Returns tracker

Added on 2026-11-17 ([fulfilment-tracker.md](../features/fulfilment-tracker.md) has the long version, with an example of every answer and the screens of the panel). Per pack size: the units that were dispatched, that were returned, and that stay sold. Computed from the orders and the returns when asked; only adjustments by hand are stored.

| Endpoint | Query or body | Answers |
| -------- | ------------- | ------- |
| `GET /v1/admin/fulfilment-tracker` | the filters, `page`, `limit` (default 25, ≤100) | `{ range, totals, items, page, limit, total, totalPages }` |
| `GET /v1/admin/fulfilment-tracker/brands` | the filters (`brand` is ignored) | `{ range, items: [{ brand, packSizes, dispatched, returned, net }] }`, by name, `brand: null` last |
| `GET /v1/admin/fulfilment-tracker/variants/{variantId}` | `from`, `to`, `page`, `limit` | `{ range, row, fromOrders, orders: { items, page, limit, total, totalPages }, adjustments }`; `404 PRODUCT_VARIANT_NOT_FOUND` |
| `GET /v1/admin/fulfilment-tracker/export` | the filters, `columns` | `{ range, fileName, columns: [{ key, label }], rows, totals }`: every row, the chosen columns |
| `GET /v1/admin/fulfilment-tracker/adjustments` | `variantId?`, `page`, `limit` | a page of adjustments, newest first |
| `POST /v1/admin/fulfilment-tracker/adjustments` | `{ variantId, dispatched?, returned?, reason, date? }` | `201 { adjustment, totals }`; `409 FULFILMENT_ADJUSTMENT_INVALID`, `404 PRODUCT_VARIANT_NOT_FOUND`, `400 VALIDATION_FAILED` |

**The filters** (all optional): `from`, `to` (`YYYY-MM-DD`, calendar days of the business time zone, both included; without them all dates), `q` (2 to 80 characters: every word in the product name of either language, the brand or the SKU), `brand` (repeatable, any of them), `productId`, `variantId`, `sort` (`name`, `brand`, `sku`, `dispatched`, `returned`, `net`, with `:asc` or `:desc`; default `dispatched:desc`).

**A row:** `productId`, `variantId`, `sku`, `name { en, de? }`, `brand` (or `null`), `packSize { value, unit, label }`, `dispatched`, `returned`, `net`, `orders`, `returns`, `adjusted { dispatched, returned }`, `inCatalogue`. `totals { packSizes, products, dispatched, returned, net, adjusted }` are those of every row under the filters, not of the page.

**What counts.** `dispatched`: the delivered units (the ordered ones after the admin's corrections) of orders whose status is `dispatched`, `delivered` or `returned`, for the day of `delivery.dispatchedAt`. `returned`: the accepted units of returns whose status is `completed`, for the day of `completedAt`, as long as their order still counts. `net`: `dispatched − returned`. Cancelled orders and orders that wait count nothing; a return never lowers `dispatched`. With a date range a row can have a negative `net` (a unit came back from an order that left before the range).

**The orders of a pack size.** Every order that adds to `dispatched` in the period and every order with a return that adds to `returned`: `orderId`, `orderNumber`, `placedAt`, `orderStatus`, `paymentStatus`, `customerName`, `delivery { method, trackingNumber, dispatchedAt, deliveredAt }`, `orderedQuantity`, `deliveredQuantity`, `dispatched` and `returned` (what the order adds in the period), `corrections [{ from, to, reason, at }]`, and `returns [{ id, returnNumber, status, reason, requestedQuantity, acceptedQuantity, countedQuantity, requestedAt, completedAt, restocked }]` with every return of the order for this pack size, whatever its status. `fromOrders` is the sum of the entries; the rest of `row` is `adjustments`.

**The export.** `columns`: keys, comma separated or repeated, in the order wanted: `product_name`, `product_name_de`, `brand`, `sku`, `pack_size`, `dispatched`, `returned`, `net`, `orders`, `completed_returns`, `adjusted_dispatched`, `adjusted_returned`, `product_id`, `variant_id`. Left out: `product_name`, `brand`, `sku`, `pack_size`, `dispatched`, `returned`, `net`. The panel writes the file from `rows` under `columns[].label`, named `fileName`.

**Adjustments.** `dispatched` and `returned` are whole units to add; negative takes units off. `reason` is required (5 to 500 characters); `date` is the day the adjustment counts for, today or earlier, default today. `net` cannot be set. Refused with `409 FULFILMENT_ADJUSTMENT_INVALID` (`details.current { dispatched, returned, net }`, over all dates) when both numbers are 0, a figure would fall below 0, or more units would be returned than dispatched. An adjustment answers `id`, `productId`, `variantId`, `sku`, `name`, `packSize`, `date`, `dispatched`, `returned`, `net`, `reason`, `before` and `after` (the figures over all dates), `admin { id, name }`, `createdAt`. It changes the report only, never an order, a return or the stock, and is never changed or deleted: a second adjustment takes a wrong one back.

**Permissions:** `orders.read` to read, `orders.manage` to adjust.

---

## 34. Box-based shipping

Delivery priced by the boxes an order needs: every time the goods reach a threshold again, the delivery of one more box is free; every other box costs a fee. [shipping](../features/shipping/README.md) has the rule, the formulas and the limits; [shipping/admin-panel.md](../features/shipping/admin-panel.md) every call with a full answer and a suggested page structure. Off until the admin sets `shipping.enabled`. Amounts are cents with VAT included, weights whole grams.

| Call | Body / query | Answers |
| --- | --- | --- |
| `GET /v1/admin/settings` | | `shipping`: the rules (section 5) |
| `PUT /v1/admin/settings/shipping` | the rules (section 5) | `{ shipping }` |
| `POST /v1/admin/shipping/preview` | `{ orderValue, packs: [{ weight, quantity, separate? }], freeByCode?, rules? }` | `{ rules, shipping }` |

**Permissions:** `settings.read` / `settings.manage` for the rules, `settings.read` for the calculator. No new permission.

**The weight of a pack is its pack size** (since 2026-12-08). Grams and kilograms count as stated (500 g → 500, 5 kg → 5000), a millilitre counts as a gram (250 ml → 250), and a pack sold by the piece counts with `estimate.defaultWeight` of the rules (flagged `estimated`). A line weighs that times its quantity. Nothing is added for packaging and the box itself is not weighed. Example: 4 × 500 g + 3 × 5 kg + 3 × 1 kg = 20 kg, one box of 25 kg with 5 kg of room.

**Gone with it:** the list and the bulk update of shipping weights (the two routes under `/v1/admin/shipping/weights` answer `404`), `shippingWeight` of a pack size (accepted, not stored, not answered), `boxTareWeight` and `estimate.packagingPercent` of the rules (accepted, not used, answered as `0`) and the spreadsheet column `shipping_weight_kg` (ignored, named in `unknownColumns`). What a pack size still has for shipping is `shipsSeparately`, set through the product calls (section 8) and the catalogue spreadsheet (section 8.2).

**The calculation.** `orderValue` is what is paid for the goods after a discount code and redeemed coins. `requiredBoxes`: the packs are put into boxes of `maxBoxWeight` grams, heaviest first, never divided; a pack marked `shipsSeparately`, or heavier than a box holds, is a parcel of its own and counts as one box (or cannot be ordered, with `overweight: "not_orderable"`). `unlockedFreeBoxes = floor(orderValue / freeThresholdPerBox)`, `freeBoxes = min(requiredBoxes, unlockedFreeBoxes)`, `paidBoxes = requiredBoxes − freeBoxes`, `fee = paidBoxes × feePerPaidBox`, where `feePerPaidBox` is the fee of the first tier with `orderValue <= upTo`.

**The calculator.** `orderValue` in cents; `packs`: 1 to 100 entries with `weight` (grams of one pack: its pack size) and `quantity` (1 to 10,000); `rules`: the document of `PUT /v1/admin/settings/shipping`, to try rules that are not saved. `shipping` in the answer is what a cart gets: `orderValue`, `weight { goods, packaging, total, estimated }`, `box { maxWeight, tareWeight, capacity }`, `boxes[] { number, weight, remaining, utilization, separate, overweight, free, fee }` (the first 50), `requiredBoxes`, `unlockedFreeBoxes`, `freeBoxes`, `paidBoxes`, `freeThresholdPerBox`, `missingForNextFreeBox`, `missingForFreeDelivery`, `feePerPaidBox`, `regularFee`, `fee`, `freeByCode`, `currentBox`. `weight.packaging` and `box.tareWeight` are always `0`; `weight.total` equals `weight.goods` and `box.capacity` equals `box.maxWeight`.

**Orders.** The detail of an order placed under the box rules has `shipping`: `orderValue`, `weight { goods, packaging, total, estimated }`, `requiredBoxes`, `unlockedFreeBoxes`, `freeBoxes`, `paidBoxes`, `feePerPaidBox`, `regularFee`, `fee`, `freeByCode`, `boxes[] { number, weight, separate, overweight, free, fee }` and `rules` (the rules it was placed with); its lines have `unitWeight` and `weightEstimated` (true for a pack sold by the piece). `shipping` is `null` and `unitWeight` is `null` on every other order. Nothing of it changes when the rules change later. An order placed before 2026-12-08 keeps what it was placed with: a packaging weight, a tare weight and a packaging percent can be above 0 there.

**Free-delivery codes.** The discount type `free_delivery` (section 26) takes nothing off the goods (`value` 0, `amount` 0) and makes the delivery of the order free: every box under the box rules (`freeByCode: true`, `regularFee` says what it saved), the flat fee otherwise. `percent` and `fixed` need a value of at least 1 (`400 DISCOUNT_VALUE_INVALID`).

**Costs.** For an order placed under the box rules, `deliveryCost` and `packagingCost` of the cost settings (section 32) are recorded once per box.

---

## 35. Back-in-stock emails

Added on 2026-11-25 ([stock-alerts.md](../features/stock-alerts.md) has the long version, with the rules and the screens of the panel). A customer who finds a pack size sold out asks to be told when it can be ordered again and gets one email when it can; a visitor confirms the address first. Off until the admin sets `enabled`.

| Call | Body / query | Answers |
| --- | --- | --- |
| `GET /v1/admin/stock-alerts/settings` | | `{ settings }` |
| `PUT /v1/admin/stock-alerts/settings` | `{ enabled, automatic, guestConfirmation, minStock, perUnit, expireAfterDays }`, all six | `{ settings }`; `400 VALIDATION_FAILED`. Since 2026-12-26 `guestConfirmation` is answered `true` whatever is sent, and `expireAfterDays` is 1 to 365 |
| `GET /v1/admin/stock-alerts/summary` | | `{ enabled, automatic, waiting, alerts, emails, confirmations }` |
| `GET /v1/admin/stock-alerts/demand` | `productId?`, `waitingOnly?` (default `true`), `page?`, `limit?` | `{ items, page, limit, total, totalPages }` |
| `GET /v1/admin/stock-alerts` | `status?`, `variantId?`, `productId?`, `customerId?`, `source?`, `q?`, `limit?`, `cursor?`, `sort?` | `{ items, nextCursor }` |
| `GET /v1/admin/stock-alerts/count` | the same filters | `{ total }` |
| `GET /v1/admin/stock-alerts/{id}` | | `{ alert }`; `404 STOCK_ALERT_NOT_FOUND` |
| `POST /v1/admin/stock-alerts/{id}/cancel` | `{ reason? }` (up to 200 characters) | `{ alert }` with `status: "cancelled"`: the request as it was, which is deleted (2026-12-26). A second call answers `404 STOCK_ALERT_NOT_FOUND` |
| `POST /v1/admin/stock-alerts/run` | | `{ run: { checked, back, queued, expired, removed, purged, skipped? } }` |
| `POST /v1/admin/stock-alerts/variants/{variantId}/notify` | | `{ waiting, queued, retried, pending }`; `409 STOCK_ALERT_NOT_IN_STOCK`, `404 PRODUCT_VARIANT_NOT_FOUND` |

**Permissions:** `notifications.read` to look, `notifications.manage` for the rules, the run, "notify now" and cancelling. No new permission.

**Deletion rules (2026-12-26).** A request is kept only while it waits. It is **deleted**: at once when its email was sent (the provider took it); at once when the customer unsubscribes or takes it back, or the admin cancels it; and when it is older than `expireAfterDays` (365 at most) without an email. For a visitor the email address goes with the request; for a customer only the request, the account stays. The list therefore shows `unconfirmed` and `active` requests only; **how many customers were told is `summary.emails.sent`**, and the emails themselves stay in the notifications (section 13). Requests that had ended before the release are deleted by the first run (`run.purged`).

**The rules.** `enabled`: whether customers can ask and anything is sent. `automatic`: whether the emails go out by themselves (a few seconds after units of a pack size come in, and with a run over the whole catalogue every 15 minutes) or only by "notify now". `guestConfirmation`: always `true` since 2026-12-26 (a visitor confirms the address by a link first); the panel shows it as a fixed fact, not as a switch. `minStock` (1 to 10,000): units a pack size must have before anybody is told. `perUnit` (0 to 1000): emails per unit in stock and run, 0 for everybody at once. `expireAfterDays` (1 to 365 since 2026-12-26; a stored `0` or more than 365 is read as 365): days after which a request that got no email is deleted.

**The summary.** `alerts { unconfirmed, active, notified, cancelled, expired }`: the requests by status; `waiting` repeats `alerts.active`. `emails` and `confirmations`: `{ queued, sending, sent, failed, skipped, cancelled }` for the two kinds of email.

**A row of the demand:** `productId`, `variantId`, `sku`, `name { en, de? }`, `displayName`, `packSize { value, unit, label }`, `brand`, `inCatalogue`, `waiting`, `unconfirmed`, `notified`, `total`, `firstRequestedAt`, `lastRequestedAt`, `stock`, `productStatus`, `isAvailable`, `isEnabled`, `canOrder`, `isBack`. The most wanted first. `waitingOnly=false` adds the pack sizes nobody waits for any more.

**A request:** `id`, `status` (`unconfirmed`, `active`, `notified`, `cancelled`, `expired`), `email`, `source` (`account`, `guest`), `customerId`, `customer`, `locale`, `product` (the first eight fields of a demand row), `requestedAt`, `requests`, `consent { at, confirmedAt, ip }`, `notifiedAt`, `trigger` (`automatic`, `manual`), `notifiedBy`, `notification { id, status, sentAt, delivery { status, at, detail } | null, attempts, lastError } | null`, `closedAt`, `closedBy` (`customer`, `admin`, `system`), `closedByAdmin`, `closeReason`, `expiresAt`, `createdAt`. List filters: `q` is the beginning of the address or of the SKU (2 to 100 characters); `sort` is `createdAt`, `requestedAt` or `status`.

**When a request counts as told.** A request stays `active` while its email is in the queue; when the email provider has taken the email, the request is deleted (until 2026-12-26 it became `notified`). An email that failed for good leaves the request `active`, with `notification.status: "failed"` and `lastError`: nobody is shown as told who was not. `notification.delivery` (section 13.2) says what became of the email after the provider took it, where the server gets delivery reports.

**"Notify now"** tells the customers who wait for one pack size at once, also while `automatic` is off; one unit that can be ordered is enough. `waiting`: how many requests waited. `queued`: emails this call queued. `retried`: emails that had failed before and were queued again by this call. `pending`: emails of an earlier call that are still on their way. Calling it twice queues nothing the second time (`queued: 0`, and `pending` counts the ones not sent yet).

**"Check now"** (`run`): `checked` pack sizes somebody waits for, `back` of those that can be ordered, `queued` emails, `expired` (waited too long) and `removed` (the pack size left the catalogue) requests deleted, `purged` old ended requests deleted. `skipped` is present only when no pack size was looked at: `"disabled"` (`enabled` is off) or `"automatic_off"` (`automatic` is off: nothing goes out by itself, use "notify now").

**The emails** are notifications (section 13) of the types `back_in_stock` and `back_in_stock_confirm`; the list there also takes `productId`. A failed one is retried there.

---

## 36. Trustpilot (removed)

The Trustpilot integration was removed on 2026-12-28 by the owner's decision. Every route under `/v1/admin/trustpilot`, the setting `trustpilot`, the field `trustpilot` in the answer of the jobs call (section 16) and the error codes `TRUSTPILOT_NOT_CONFIGURED`, `TRUSTPILOT_ERROR`, `TRUSTPILOT_SETTINGS_INVALID`, `TRUSTPILOT_INVITATION_NOT_FOUND` and `TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED` are gone: a call answers `404`. The reviews of the shop are the order reviews of section 28. The panel removes its Trustpilot page, the menu entry and the texts of these codes.

---

## 37. Email testing (temporary)

Added on 2026-12-09 ([email-testing.md](../features/email-testing.md) has the long version). For choosing the design of the emails: an admin previews any email of the shop, or sends it to an address of their own, in the design in use (`current`) or in one of twenty others (`01` to `20`). Written by the real templates from sample data of a customer who does not exist, and sent with the mail service every email is sent with. **Nothing is stored and nothing of the shop is touched**: no order, payment, stock movement or message of a customer. **Temporary**: removed once a design is chosen.

| Call | Body | Answers |
| --- | --- | --- |
| `GET /v1/admin/email-testing/options` | | `{ types[], designs[], locales[], provider }` |
| `POST /v1/admin/email-testing/preview` | `{ type, design, locale }` | `200 { type, design, locale, subject, html, text }`; 60 per minute |
| `POST /v1/admin/email-testing/send` | `{ type, design, locale, to }` | `200 { status: "sent" \| "failed", … }`; 10 per minute |

**Permission:** `settings.manage` for all three. No new permission.

**The options.** `types[] { type, group, label, locales[] }`: every email the shop sends, in the groups Account, Orders, Payments, Returns, Problem reports, Back in stock, News, Wholesale; `locales` are the languages that type exists in (four types are `["en"]` only). `designs[] { id, name, summary }`: `current` first, then `01` to `20`. `locales`: `["en", "de"]`. `provider`: `ses`, `smtp` or `console`; with `console` the server prints emails to its log and delivers none.

**The body.** `type`: one of `types[].type`. `design`: `current` or `01` to `20`. `locale`: `en` or `de`; a type that does not exist in the language asked for is written in English, and the answer's `locale` says so. `to`: an email address (up to 254 characters).

**The preview.** `html` is the whole document of the email with its pictures written into it: show it in a sandboxed `iframe` (`srcdoc`). `text` is the plain-text twin.

**The send.** Always `200` when the request was valid; `status` says how the mail service answered:

- `sent`: `{ status, type, design, locale, to, subject, provider, messageId, pictures }`. `subject` starts with `[Test <design>]`. `messageId` is the id the mail service gave the email, or `null`. `pictures` is the number of pictures inside the email (the logo and the products). `sent` is the acceptance by the mail service, not the arrival in the mailbox.
- `failed`: `{ status, type, design, locale, to, subject, provider, error { message, retryable } }`. `message` is what the mail service answered; `retryable` whether sending again can help.

**Possible Errors:** `400 VALIDATION_FAILED` (an unknown `type` or `design`, a `locale` that is none, a `to` that is no address, an unknown field), `401`, `403 ADMIN_PERMISSION_DENIED`, `429 RATE_LIMITED`.

**In the panel:** a section "Email testing" in the Shop Settings for admins with `settings.manage`: the four choices, "Preview" and "Send test email", and the answer of the send. The panel styles nothing of an email.

---

## 38. Search synonyms

Added on 2026-12-14. The search of the shop understands slips, spellings that sound the same and other names of a thing; the names it treats as one are groups. 127 groups come with the API; the admin adds own ones here. [search.md](../features/search.md) has the rules (section 7), the objects and the panel workflow (sections 9 and 11). **Permissions:** `catalog.read` to see, `catalog.manage` to change. Nothing else changed for the panel: `GET /v1/admin/products?q=` finds by the beginning of words, as before.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /v1/admin/search/synonyms` | | `{ items, builtIn }`: `items` are the groups of the admin, the newest first; `builtIn` are the groups of the API, `[{ terms }]`, for reading only |
| `POST /v1/admin/search/synonyms` | `{ terms: string[], note?, isActive? }` | `201 { synonym }` |
| `PATCH /v1/admin/search/synonyms/{id}` | any of `terms`, `note` (an empty text removes it), `isActive` | `{ synonym }` |
| `DELETE /v1/admin/search/synonyms/{id}` | | `204` |

The synonym object: `id`, `terms` (the names), `note` (text or `null`), `isActive`, `createdAt`, `updatedAt`.

- `terms`: 2 to 20 names, each 2 to 60 characters; a name may be several words ("lady finger"). They are kept trimmed, in lower case, with single spaces and each once: show what the API answers.
- `note`: up to 200 characters, for the admin. `isActive: false` keeps the group and switches it off for the search.
- A search for one name of a group also finds the products that carry another name of it, after the products that carry the typed word itself. A change counts in the shop within about ten seconds (`SEARCH_INDEX_REFRESH_SECONDS`).
- For one product, the field "Search keywords" of the product is the right place, not a group.

**Errors:** `400 VALIDATION_FAILED` (fewer than 2 or more than 20 names, a name too short or too long), `400 SEARCH_SYNONYM_INVALID` (a name without a letter or digit, `details.term`; or fewer than two different names are left), `404 SEARCH_SYNONYM_NOT_FOUND`.

**In the panel:** a page "Search synonyms" in the catalogue part of the menu: the groups of the admin (add, edit, switch on or off, delete) and the built-in groups to read.
---

## 39. Automatic discounts

Added on 2026-12-14. Rules that reduce the prices of brands and categories for a period, **without a code**: every pack size in the scope of a rule is shown and sold at the reduced price everywhere (lists, search, product page, cart, checkout, Stripe, orders, invoices, emails), with the regular price crossed out. A feature of its own next to the discount codes (section 26). In full: [automatic-discounts.md](../features/automatic-discounts.md).

| Route | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/automatic-discounts?q=&status=&page=&limit=` | `q` searches the name; `status` one of `active` \| `inactive` \| `scheduled` \| `expired` | page of rules, newest first |
| `POST /v1/admin/automatic-discounts` | `{ name, percent, categoryIds?, brands?, excludedProductIds?, excludedVariantIds?, startsAt?, endsAt?, isActive? }` | `201 { automaticDiscount, prices }` |
| `GET /v1/admin/automatic-discounts/{id}` | | `{ automaticDiscount }` |
| `PATCH /v1/admin/automatic-discounts/{id}` | any field of the create body; a field left out stays as it is; a list that is sent replaces the list that was there; `endsAt: null` removes the end; `isActive` switches the rule | `{ automaticDiscount, prices }` |
| `DELETE /v1/admin/automatic-discounts/{id}` | | `204`; always possible, the prices go back |
| `GET /v1/admin/automatic-discounts/brands` | | `{ items: [{ name, productCount }] }`, by name |
| `POST /v1/admin/automatic-discounts/preview?page=&limit=&outcome=` | `{ percent, categoryIds?, brands?, excludedProductIds?, excludedVariantIds?, ruleId? }` | the preview; nothing is saved |
| `GET /v1/admin/automatic-discounts/{id}/preview?page=&limit=&outcome=` | | the preview of the rule as saved |

**The fields of a rule:**

| Field | Type | Rules |
| --- | --- | --- |
| `name` | string | 1–120 characters; for the admin only |
| `percent` | int | 1–95, off the regular price |
| `categoryIds` | string[] | ids of categories, up to 200; a category includes its sub-categories |
| `brands` | string[] | brand names as the products carry them (`…/brands`), up to 200 |
| `excludedProductIds` | string[] | ids of products left out with every pack size, up to 2,000 |
| `excludedVariantIds` | string[] | ids of single pack sizes (variants) left out, up to 2,000 |
| `startsAt` | ISO 8601 | left out: now |
| `endsAt` | ISO 8601 or `null` | after `startsAt`; left out or `null`: until ended by hand |
| `isActive` | boolean | default `true` |

At least one category or one brand is needed. With both, a product must be in one of the categories **and** of one of the brands.

**The rule object:** `id`, `name`, `percent`, `scope { kind: "categories" | "brands" | "categories_and_brands", categories: [{ id, name { en, de } }], brands: [] }`, `exclusions { products: [{ id, name { en, de }, brand }], variants: [{ id, productId, name { en, de }, sku, packSize { value, unit, label } }] }`, `startsAt`, `endsAt`, `isActive`, `state` (`active`, `inactive`, `scheduled`, `expired`), `applied { products, variants }` (what the rule gives the price of at this moment), `createdBy`, `createdAt`, `updatedAt`. A name is `null` for a category, product or pack size deleted since. `prices { products, variants }` in the answers of create and change: how many prices of the shop changed with the request.

**How a price comes about:**

- An exclusion always wins over the brand and category of a rule. It belongs to its rule: another rule that reaches the pack size still applies.
- Of several rules that reach a pack size, the highest percentage counts (of two equal ones, the older rule). Discounts are never added up.
- A sale price typed on the pack size stays: the customer pays the lower of the sale price and the price of the rule. Never both.
- The percentage is taken off the regular price and rounded down to the cent. No rule ever changes `regularPrice` or `salePrice`.
- New products and pack sizes of the scope get the price at once; a changed regular price is followed at once; when the rule ends, is switched off or deleted, the prices are the admin's again. Orders keep what was paid.
- A discount code with `appliesToSaleItems: false` leaves automatically reduced products out, as it leaves out products with a sale price.

**The preview:** `{ summary { products, variants, discounted, excluded, salePriceLower, otherRule }, items, page, limit, total, totalPages }`. `summary` counts the whole scope, whatever the page. An item is a product in the scope: `id`, `name { en, de }`, `brand`, `category { id, name }`, `status`, `variants[]`; a variant: `id`, `sku`, `packSize { value, unit, label }`, `isEnabled`, `regularPrice`, `salePrice` (typed on the pack size, or `null`), `currentPrice` (in the shop now), `price` (with the rule), `discountPercent`, `outcome`, `otherRuleId`. Amounts are cents, VAT included.

| `outcome` | Meaning |
| --- | --- |
| `discounted` | the rule gives the price |
| `excluded_product` | the product is left out by the rule |
| `excluded_variant` | this pack size is left out by the rule |
| `sale_price_lower` | the sale price typed on the pack size is as low or lower, and stays |
| `other_rule` | another automatic discount takes more off; `otherRuleId` names it |

`?outcome=` keeps the products with a pack size of that outcome. `ruleId` in the body of `POST …/preview` names the rule that is being edited: its saved form is left out of the comparison.

**Errors:** `400 VALIDATION_FAILED`, `400 AUTOMATIC_DISCOUNT_INVALID` with `details { field, ids? }` (`field`: `scope` when neither a category nor a brand is named; `categoryIds`, `excludedProductIds` or `excludedVariantIds` with the `ids` that do not exist; `endsAt` when it is not after `startsAt`), `404 AUTOMATIC_DISCOUNT_NOT_FOUND`.

**Permissions:** `discounts.read` to look and preview, `discounts.manage` to create, change, switch and delete: the permissions of the discount codes.

**In the panel:** a page "Automatic discounts", separate from "Discount codes": the list of rules with state and switch, a form with brands, categories, excluded products and pack sizes, period and percentage, and the preview of the products and prices before saving.

---

## 40. Billing and accounting

Added on 2026-12-17. Quotations, delivery notes and invoices written by hand for consumers, their payments and reminders, expenses with receipts, and the reports for the tax office: the advance VAT return, the profit on the cash basis (EÜR), the One-Stop-Shop, DATEV and CSV exports. It reads the customers, products, orders and invoices of the webshop where they are and copies nothing; invoices of both sides share one gapless numbering. **[billing.md](../features/billing.md) is the contract**: every field, rule, error and the screens of the panel (its section 17). This section lists the calls.

**Consumers only.** The business sells to consumers, so every price of a document includes VAT and there is no kind of customer. What a sale to a business needs was taken out on 2026-12-17: `customerType`, net prices (`pricesIncludeVat`), the VAT id of a buyer with its check, the tax treatment `intra_community`, the electronic forms of an invoice (XRechnung, ZUGFeRD), documents from a wholesale request and the dashboard filter `segment`. A request that still sends one of these fields is refused with `400 VALIDATION_FAILED`; the three routes that went with them answer `404`. Section 1 of [billing.md](../features/billing.md) has the list.

Base: `/v1/admin/billing`. Amounts are cents, VAT rates hundredths of a percent (`700` = 7 %), days `YYYY-MM-DD`. **The panel computes nothing**: totals come from `…/documents/preview`.

**The fee of the payment provider as a reverse-charge service (2026-12-26).** Only here, never on an order, in Cost & Profit or in the fee itself. The settings carry `paymentFees { treatment, vatRate }`: `treatment` ∈ `reverse_charge` (the default: the fee is a service of a provider abroad, the shop owes the VAT on it under § 13b UStG and deducts the same amount as input VAT) or `no_vat`; `vatRate` 1900 by default. With `reverse_charge`: the VAT return has `figures.paymentFees { treatment, vatRate, base, vatOwed, inputVat }` and counts the base and the tax under Kennzahl 46 and the same amount as input VAT under Kennzahl 67, so the amount payable does not change; the dashboard and the EÜR carry `expenses.paymentFeesVat`; each row of `shop/orders` has `feeVat` and the `summary` `feesVat`; the expenses CSV shows the VAT of the fee rows. With `no_vat` these are 0. Every field: [billing.md](../features/billing.md).

| Route | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/billing/settings` | | `{ settings, archiveEnabled, companyMissing[] }` |
| `PUT /v1/admin/billing/settings` | the whole `settings` object | the same |
| `GET /v1/admin/billing/contacts?q=&role=&archived=&page=&limit=` | | page of contacts, by name |
| `GET /v1/admin/billing/contacts/lookup?q=` | | rows of contacts (`source: "contact"`) and customers of the webshop (`source: "customer"`) |
| `POST /v1/admin/billing/contacts` (`201`), `PUT /v1/admin/billing/contacts/{id}` | `{ roles[], name, address { street?, additionalLine?, postalCode?, city?, countryCode }, contactPerson?, email?, phone?, vatId?, taxNumber?, language?, cashAccounting?, notes? }` (`vatId`, `taxNumber`: of a supplier) | the contact |
| `GET /v1/admin/billing/contacts/{id}` | | the contact |
| `POST /v1/admin/billing/contacts/{id}/archive`, `POST /v1/admin/billing/contacts/{id}/restore` | | the contact |
| `GET /v1/admin/billing/documents?kind=&status=&payment=&contactId=&customerId=&from=&to=&q=&page=&limit=` | | page of document rows, newest first |
| `GET /v1/admin/billing/documents/products?q=&language=` | | the pack sizes of the webshop to pick a line from: `productId`, `variantId`, `sku`, `description`, `unit`, `vatRate`, `unitPrice` (VAT included) |
| `POST /v1/admin/billing/documents/preview` | `{ taxTreatment?, lines[], shipping? }`, prices with VAT | `{ lines: [{ line, vatRate, lineTotal }], totals }`; nothing is stored |
| `POST /v1/admin/billing/documents` | `{ kind, taxTreatment?, contactId? \| customerId? \| buyer?, lines: [{ description, quantity, unitPrice, vatRate, unit?, discountPercent?, sku?, productId?, variantId? }], shipping?, language?, serviceDate?, serviceTo?, paymentTermDays?, validUntil?, reference?, intro?, closing?, notes?, issue?, idempotencyKey? }`; `unitPrice` and `shipping` include VAT | `201` the document object |
| `GET /v1/admin/billing/documents/{id}` | | the document object: `{ document, payments[], corrections[], followUps[], correctable, files[] }` |
| `PUT /v1/admin/billing/documents/{id}` | the body of the create call | the document object; a draft only |
| `DELETE /v1/admin/billing/documents/{id}` | | `204`; a draft only |
| `POST /v1/admin/billing/documents/{id}/issue` | | the document object, numbered and locked |
| `POST /v1/admin/billing/documents/{id}/convert` | `{ to: "delivery_note" \| "invoice" }` | `201` the new draft |
| `POST /v1/admin/billing/documents/{id}/status` | `{ status: "accepted" \| "declined" }` | the document object (a quotation) |
| `POST /v1/admin/billing/documents/{id}/cancel` | `{ reason }` | `201` the cancellation invoice (Stornorechnung) |
| `POST /v1/admin/billing/documents/{id}/correct` | `{ reason, lines: [{ line, quantity }], shipping? }` | `201` the invoice correction (Rechnungskorrektur) |
| `POST /v1/admin/billing/documents/{id}/payments` | `{ amount, date, method, reference?, note? }` | `201` the document object |
| `POST /v1/admin/billing/documents/payments/{paymentId}/void` | `{ reason }` | the document object |
| `POST /v1/admin/billing/documents/{id}/reminders` | `{ send? }` | `201` the document object |
| `GET /v1/admin/billing/documents/{id}/reminders/{level}/pdf` | | the PDF |
| `POST /v1/admin/billing/documents/{id}/send` | `{ to?, message? }` | the document object |
| `GET /v1/admin/billing/documents/{id}/pdf` | | the PDF |
| `GET /v1/admin/billing/entries?type=&category=&state=&contactId=&from=&to=&q=&page=&limit=` | | page of entries |
| `POST /v1/admin/billing/entries` (`201`), `PUT /v1/admin/billing/entries/{id}` | `{ type, date, contactId? \| partyName?, partyCountry?, partyVatId?, number?, description, category, taxTreatment?, amountsIncludeVat?, lines: [{ vatRate, amount, vat? }], importVat?, goodsReceivedOn?, invoiceReceivedOn?, validInvoice?, supplierCashAccounting?, notes?, fileIds?, paid? }` | `{ entry, files[] }` |
| `GET /v1/admin/billing/entries/{id}` | | `{ entry, files[] }` |
| `POST /v1/admin/billing/entries/e-invoice` | multipart `file` | `{ file, uncertain[], missing[], duplicateOf, supplier, dueDate, paymentReference, currency, totals, entry }` |
| `POST /v1/admin/billing/entries/{id}/void` | `{ reason }` | `{ entry, files[] }` |
| `POST /v1/admin/billing/entries/{id}/payments` | `{ amount, date, method, reference? }` | `201 { entry, files[] }` |
| `POST /v1/admin/billing/entries/{id}/payments/{paymentId}/void` | `{ reason }` | `{ entry, files[] }` |
| `POST /v1/admin/billing/files` | multipart `file` | `201 { id, name, contentType, size, sha256, purpose, retainUntil, createdAt }` |
| `GET /v1/admin/billing/files/{id}` | | the file |
| `DELETE /v1/admin/billing/files/{id}` | | `204` |
| `GET /v1/admin/billing/dashboard?from=&to=` | | `{ from, to, income, expenses, profit, vat { current, due }, unpaid, thresholds, warnings[], series[] }` |
| `GET /v1/admin/billing/vat-returns?year=` | | `{ year, interval, periods[] }` |
| `GET /v1/admin/billing/vat-returns/{period}` | `period`: `2026-Q4`, `2026-11` | `{ period, from, to, dueDate, complete, overdue, figures, filedAt, filedFigures, differs, cashAccounting }` |
| `POST /v1/admin/billing/vat-returns/{period}/file` | | the same, filed |
| `POST /v1/admin/billing/vat-returns/{period}/reopen` | `{ reason }` | the same, open |
| `GET /v1/admin/billing/reports/eur?from=&to=` | | `{ income, expenses, profit }` |
| `GET /v1/admin/billing/reports/oss?year=&quarter=` | | `{ year, active, since, rates, tracking, report }` |
| `GET /v1/admin/billing/reports/thresholds?year=` | | `{ year, turnover, oss }` |
| `GET /v1/admin/billing/exports/csv?type=&from=&to=` | `type`: `invoices`, `income`, `expenses`, `vat` | a CSV file |
| `GET /v1/admin/billing/exports/datev/preview?from=&to=` | | what the file would hold, and what is missing |
| `GET /v1/admin/billing/exports/datev?from=&to=` | one calendar year | a DATEV booking batch |
| `GET /v1/admin/billing/register?source=&type=&from=&to=&q=&page=&limit=` | | page of every invoice of the webshop and of billing, with `sums` |
| `GET /v1/admin/billing/register/numbering?year=` | | `{ year, series[] }` with `gapless`, `missing[]`, `duplicates[]` |
| `GET /v1/admin/billing/shop/orders?from=&to=&state=&orderNumber=&page=&limit=` | | page of paid orders with `issues[]`, and `summary` |
| `POST /v1/admin/billing/shop/orders/{orderId}/cancellation-invoice` | | `201 { orderId, orderNumber, id, number, invoiceNumber, total, issuedAt }`: the cancellation invoice of an order cancelled before 2026-12-17 |
| `GET /v1/admin/billing/shop/invoice-check?from=&to=` | | `{ checked, complete, incomplete, missing[], documents[], remarks[] }` |
| `GET /v1/admin/billing/audit?entityType=&entityId=&action=&page=&limit=` | | page of audit entries, newest first |

**What the webshop does differently since this section:** a paid order that is cancelled gets a cancellation invoice, a credit note with `creditReason: "cancellation"` (section 12) that raises `payment.creditedAmount` of the order (section 9); the German PDF of a credit note reads "Rechnungskorrektur", that of a cancellation "Stornorechnung".

**Errors:** `400 VALIDATION_FAILED`, and the codes that begin with `BILLING_` ([billing.md](../features/billing.md#13-errors) has the table with the `details` of each): `BILLING_DOCUMENT_LOCKED`, `BILLING_DOCUMENT_INCOMPLETE` (`details.missing[]`), `BILLING_DOCUMENT_STATE`, `BILLING_CORRECTION_INVALID` (`details.problem`), `BILLING_PAYMENT_INVALID`, `BILLING_VAT_ID_INVALID`, `BILLING_OSS_RATE_MISSING`, `BILLING_ENTRY_INVALID`, `BILLING_FILE_INVALID`, `BILLING_ARCHIVE_NOT_CONFIGURED`, `BILLING_RETENTION_ACTIVE` (`details.retainUntil`), `BILLING_PERIOD_LOCKED`, `BILLING_PERIOD_INVALID`, `BILLING_E_INVOICE_UNREADABLE`, `BILLING_EMAIL_FAILED`, and the five `…_NOT_FOUND`.

**Permissions:** `billing.read` to look, download and preview; `billing.manage` for everything that writes. Two new permissions; the role of the owner has them, other roles get them in the role form.

**In the panel:** the area "Billing & Accounting" (dashboard, documents, contacts, expenses, webshop, register, VAT return, reports, settings, audit log), in German and English, usable on a phone. It is built, and still has to take out the parts for business customers ([prompt](../integration/prompts/admin-panel-billing-consumers-only.md)).

---

## 41. Newsletter

Added on 2026-12-18 ([newsletter.md](../features/newsletter.md) has the long version, with the rules and the screen of the panel). A visitor of the shop signs up for the newsletter in the footer with an email address. Such an address gets the announcements (section 14) by email.

**Changed on 2026-12-26: confirmation by link, and consent records.** A yes counts at once only for a customer who is signed in to the account of the address. Everybody else gets one email with a link (`newsletter_confirm`) and is `pending` until the link is used; a pending address gets nothing and deletes itself after 7 days. The yes can also be given with the box at sign-up and at checkout (`source`: `registration`, `checkout`). Every yes leaves a proof record (`…/consents`), kept while it is in force and three years after it ended, counted from the end of that calendar year. A no (the link of an email, the switch of the account, the admin, closing the account) also cancels the news that wait in the queue.

**Changed on 2026-12-28: no confirmation link any more.** By the owner's decision a yes counts at once in every place. An address that is signed up without a sign-in to its account is `subscribed` from that moment, its consent record says `proof: "single_opt_in"`, and it gets one notice by email (`newsletter_subscribed`: that it is subscribed, when, to which words, with an unsubscribe link). `pending` can only be a request of 2026-12-26 to 2026-12-28 that still waits; the live shop had none on 2026-12-28. The words beside the box are the owner's (version 3; version 4 since 2027-01-02, which adds the recipes), with a heading `label` above them, and **every yes in force allows a reminder of a cart** (section 47).

Since 2026-12-20 the list holds **everybody who said yes**: the addresses without an account and the customers whose news are on (or were switched off again), each once, read from where it is kept. Every entry says how its yes was given (`subscriptionSource`).

| Call | Body / query | Answers |
| --- | --- | --- |
| `GET /v1/admin/newsletter/settings` | | `{ settings: { enabled } }` |
| `PUT /v1/admin/newsletter/settings` | `{ enabled }` | `{ settings }`. Off: the shop hides the field and refuses sign-ups; subscribers stay subscribed |
| `GET /v1/admin/newsletter/consents` | `status?` (`active`, `withdrawn`), `q?` (the beginning of the address), `customerId?`, `page`, `limit` | `{ items, page, limit, total, totalPages }`, newest first: the consent records (below). Read only. Since 2026-12-26 |
| `GET /v1/admin/newsletter/consents/{id}` | | `{ consent }`; `404 NEWSLETTER_SUBSCRIBER_NOT_FOUND` |
| `GET /v1/admin/newsletter/summary` | | `{ enabled, subscribers: { pending, subscribed, unsubscribed }, customers, recipients, sources: { signed_in, guest, unknown }, consents: { active, withdrawn } }` (`subscribers.pending` and `consents` since 2026-12-26; pending addresses are not in `recipients`). `subscribers`: the addresses without an account; `customers`: customers with the news switched on; `recipients`: how many an announcement by email reaches; `sources`: the same recipients by subscription source |
| `GET /v1/admin/newsletter/subscribers` | `status?` (`pending` since 2026-12-26, `subscribed`, `unsubscribed`), `subscriptionSource?` (`signed_in`, `guest`, `unknown`), `locale?` (`en`, `de`), `q?` (the beginning of the address, at least 2 characters), `limit`, `cursor`, `sort` (`subscribedAt`, `createdAt`, `email`, `status`) | `{ items, nextCursor }`, the latest yes first (`subscribedAt:desc`) unless sorted |
| `GET /v1/admin/newsletter/subscribers/count` | the same filters | `{ total }` |
| `GET /v1/admin/newsletter/subscribers/{id}` | | `{ subscriber }` |
| `POST /v1/admin/newsletter/subscribers/{id}/unsubscribe` | | `{ subscriber }`. For a customer the news of the account are switched off. Who is unsubscribed already stays as it is |
| `DELETE /v1/admin/newsletter/subscribers/{id}` | | `204`. The address record is gone for good; since 2026-12-26 its consent record is withdrawn (`admin`) and kept for its three years as the proof that news were sent with consent. `409 NEWSLETTER_SUBSCRIBER_IS_CUSTOMER` for an entry with `customer`: the entry is the account |

**A subscriber:**

```json
{
  "id": "6761…",
  "email": "gita@example.com",
  "locale": "de",
  "status": "subscribed",
  "subscriptionSource": "guest",
  "customer": null,
  "source": "footer",
  "subscribedAt": "2026-12-18T17:02:11.000Z",
  "consent": {
    "source": "footer",
    "at": "2026-12-18T17:02:11.000Z",
    "ip": "203.0.113.7",
    "userAgent": "Mozilla/5.0 …"
  },
  "unsubscribedAt": null,
  "unsubscribedBy": null,
  "unsubscribedByAdmin": null,
  "createdAt": "2026-12-18T17:02:11.000Z",
  "updatedAt": "2026-12-18T17:02:11.000Z"
}
```

| Field | Content |
| --- | --- |
| `id` | Of the address record; for a customer, the id of the customer. Works in every call above |
| `subscriptionSource` | `signed_in`: the customer was signed in to the account of the address. `guest`: without a sign-in. `unknown`: a yes from before 2026-12-20 where it cannot be told any more. Show "Signed in", "Guest", "Unknown" |
| `customer` | `{ id, name }` when the entry is a customer account (`name` can be `null`), for a link to the customer; `null` for an address without an account |
| `status` | `subscribed`, `unsubscribed`, and `pending` (only a request of 2026-12-26 to 2026-12-28 that still waits for its confirmation link; no sign-up makes one any more) |
| `source` | Where the yes was given: `footer`, `profile`, and since 2026-12-26 `checkout`, `registration` |
| `subscribedAt` | The yes in force, or the last one |
| `consent` | What was recorded with the yes: `source`, `at`, `ip`, `userAgent` (`null` where they were not kept) and `confirmedAt`: when the link of a confirmation email was used (only a yes of 2026-12-26 to 2026-12-28 given without a sign-in); `null` for every other yes |

**A consent record** (`GET …/consents`, since 2026-12-26):

```json
{
  "id": "676e…",
  "email": "gita@example.com",
  "customerId": null,
  "status": "withdrawn",
  "place": "footer",
  "proof": "double_opt_in",
  "signedIn": false,
  "locale": "de",
  "wording": { "version": 1, "text": "Ich möchte Neuigkeiten und Angebote von Radhe Foods per E-Mail erhalten. Die Abmeldung ist jederzeit möglich." },
  "givenAt": "2026-12-27T09:00:00.000Z",
  "ip": "203.0.113.7",
  "userAgent": "Mozilla/5.0 …",
  "confirmedAt": "2026-12-27T09:02:10.000Z",
  "confirmedIp": "203.0.113.7",
  "confirmedUserAgent": "Mozilla/5.0 …",
  "withdrawnAt": "2027-03-01T08:00:00.000Z",
  "withdrawnBy": "link",
  "withdrawnByAdmin": null,
  "deleteAfter": "2031-01-01T00:00:00.000Z",
  "createdAt": "2026-12-27T09:02:10.000Z"
}
```

| Field | Content |
| --- | --- |
| `status` | `active`: the yes is in force. `withdrawn`: it was taken back |
| `place` | Where the box was ticked: `footer`, `checkout`, `registration`, `profile` |
| `proof` | How the yes was given: `account` (signed in to the account of the address), `single_opt_in` (since 2026-12-28: without a sign-in and without a confirmation link; the address got the notice. Show "Subscribed without a confirmation link"), `double_opt_in` (the link of a confirmation email, 2026-12-26 to 2026-12-28), `recorded_earlier` (a yes of before 2026-12-26, taken over as it was recorded then) |
| `wording` | `{ version, label, text }`: the words beside the box in the language shown, their version, and the heading above the box (`label`, since version 3 of 2026-12-28; `null` before). `null` on a yes of before 2026-12-26 |
| `coversCartReminders` | Since 2026-12-28: `true` for every record that is in force, whichever words it was given to. (From 2026-12-27 until then only a yes to version 2.) A column for it says nothing new |
| `earlier` | Since 2026-12-27: what the yes said before the person agreed to newer words, the oldest first: `[{ wording, place, proof, givenAt }]`. Empty on a yes that was never renewed |
| `withdrawnBy` | `link`, `profile`, `admin` (then `withdrawnByAdmin { id, name }`), `account_closed`; `null` while active |
| `deleteAfter` | When a withdrawn record deletes itself: 1 January, three years after the end of the year of the withdrawal. `null` while active |

Nothing here can be changed: the records are the proof.
| `unsubscribedBy` | `link` (the unsubscribe link of an email), `profile` (the customer, in the profile), `admin` (then with `unsubscribedByAdmin { id, name }`); `null` while subscribed, and for a customer who said no before 2026-12-20 |
| `createdAt` | For an address its first sign-up; for a customer the account |

**Errors:** `404 NEWSLETTER_SUBSCRIBER_NOT_FOUND`, `409 NEWSLETTER_SUBSCRIBER_IS_CUSTOMER`, `400 VALIDATION_FAILED`.

**Permissions:** `notifications.read` to look; `notifications.manage` for the switch, "Unsubscribe" and "Delete". No new permission.

**In the panel:** a page "Newsletter" under Communication ([prompt](../integration/prompts/admin-panel-newsletter-subscribers.md)); the column "Subscription source" and its filter in a [prompt of their own](../integration/prompts/admin-panel-newsletter-subscription-source.md). The emails to an address are in the list of notifications with the address in `to` and `customer: null`.

---

## 42. Homepage management

Added on 2026-12-19 ([homepage.md](../features/homepage.md) has the long version: the rules of what the shop shows, every field, every error and the screens of the panel). The admin arranges the homepage of the shop as sections of products, categories or brands. A section is filled by hand (`source: "manual"`, the `items` in the admin's order) or follows the catalogue by itself. Nothing of the catalogue is copied into a section. One switch decides whether the shop shows the sections or its built-in homepage; it starts off.

| Call | Body / query | Answers |
| --- | --- | --- |
| `GET /v1/admin/homepage` | | `{ enabled, sections }`: the switch and every section in display order |
| `PUT /v1/admin/homepage/status` | `{ enabled }` | `{ enabled }`. Off: the shop shows its built-in homepage, whatever the sections say |
| `GET /v1/admin/homepage/preview` | `locale?` (`en`, `de`), `scope?` (`all`, `live`) | `{ enabled, sections }` as the shop is answered (section 30 of the customer documentation), each section with `status`; `scope=all` (default) also shows what is switched off, scheduled, over or empty |
| `GET /v1/admin/homepage/brands` | | `{ items: [{ name, productCount }] }`: the brands to pick from |
| `POST /v1/admin/homepage/sections` | `title { en, de? }`, `type`, and optionally `source`, `items`, `categoryId`, `salesPeriodDays`, `maxItems`, `displayLayout`, `bestsellerTag`, `hideSoldOut`, `showSeeAll`, `seeAllUrl`, `isActive`, `startsAt`, `endsAt` | `201 { section }`, last in the order, switched off unless `isActive` is sent |
| `PUT /v1/admin/homepage/sections/order` | `{ orderedIds }`: every section exactly once | `204` |
| `GET /v1/admin/homepage/sections/{id}` | | `{ section }` with `entries` |
| `PATCH /v1/admin/homepage/sections/{id}` | any field of the creation but `type` and `items`; `null` removes `categoryId`, `seeAllUrl`, `startsAt`, `endsAt` | `{ section }` |
| `PUT /v1/admin/homepage/sections/{id}/items` | `{ items }`: every entry, in display order | `{ section }`. Adding, removing and moving an entry are all this call |
| `DELETE /v1/admin/homepage/sections/{id}` | | `204` |

**The section object**

```json
{
  "id": "6764…",
  "title": { "en": "Trending now", "de": "Jetzt im Trend" },
  "type": "products",
  "source": "manual",
  "items": [
    { "productId": "66f1…", "variantId": "66f2…" },
    { "productId": "66f5…", "variantId": null }
  ],
  "itemCount": 2,
  "categoryId": null,
  "salesPeriodDays": 30,
  "maxItems": 8,
  "displayLayout": "horizontal_scroll",
  "bestsellerTag": false,
  "hideSoldOut": false,
  "showSeeAll": true,
  "seeAllUrl": null,
  "isActive": true,
  "status": "live",
  "sortOrder": 0,
  "startsAt": null,
  "endsAt": null,
  "createdAt": "2026-12-19T09:00:00.000Z",
  "updatedAt": "2026-12-19T09:05:00.000Z"
}
```

| `type` | `source` | An entry of `items` |
| --- | --- | --- |
| `products` | `manual`, `bestsellers`, `deals`, `new_arrivals`, `featured`, `category` (needs `categoryId`) | `{ productId, variantId? }`: with `variantId` exactly that pack size, without it the pack size that stands for the product |
| `categories` | `manual`, `main`, `all` | `{ categoryId }` |
| `brands` | `manual` | `{ brand }`: the name as the products carry it |

`status` ∈ `live`, `inactive`, `scheduled`, `expired`. `maxItems` 1 to 100 (default 8), `salesPeriodDays` 1 to 365 (default 30), at most 100 entries per section and 100 sections. `seeAllUrl` is a path of the shop starting with `/` or an `https://` address.

`displayLayout` (since 2026-12-20) ∈ `horizontal_scroll` (default: one row that moves sideways, with arrows; "Horizontal Scroll" in the panel) and `full_grid` (every entry the section shows at once, in rows, without arrows; "Full Grid"). It is chosen per section, every `type` takes both, and it is sent with `POST` and `PATCH` like the other fields. It changes only how the shop lays the section out: the entries, their order and `maxItems` work the same in both. A section created before the field existed answers `horizontal_scroll`. Another value answers `400 VALIDATION_FAILED`.

`bestsellerTag` (since 2026-12-27) is a boolean, default `false`, sent with `POST` and `PATCH` like the other fields: with it the shop marks the products of the section as bestsellers. Only a section of `type: "products"` can switch it on; `true` on a `categories` or `brands` section answers `400 HOMEPAGE_SECTION_INVALID` (`details: { type, bestsellerTag: true }`), `false` is accepted there. The section object carries the switch as it is stored, `false` for a section created before the field existed. The shop is answered `true` for every section with `source: "bestsellers"` whatever the switch says, which the preview shows. It changes nothing else of a section: items, order, `maxItems` and "See all" stay.

**`entries`** (on every answer with one section) are the `items` in their order, each with what it names, `shown` (whether the shop shows it at the moment) and `issue`:

| Type | An entry |
| --- | --- |
| `products` | `{ productId, variantId, product, shown, issue }`; `product` as in the product list of section 8, `null` when deleted |
| `categories` | `{ categoryId, category, shown, issue }`; `category` as in the category list of section 7, `null` when deleted |
| `brands` | `{ brand, productCount, shown, issue }` |

`issue` ∈ `null`, `sold_out`, `product_unavailable` (both shown unless the section has `hideSoldOut`), `deleted`, `inactive`, `category_hidden`, `not_offered`, `pack_size_deleted`, `pack_size_disabled`, `duplicate`, `no_products`, `over_limit` (none of these is shown).

**Errors:** `400 VALIDATION_FAILED` (also for `type` in a `PATCH`), `400 HOMEPAGE_SECTION_INVALID` (the source does not fit the type, or `category` without a category of the catalogue), `400 HOMEPAGE_ITEMS_INVALID` (`details.reason`: `wrong_kind` or `duplicate` with `index`, `unknown` with `items`), `400 HOMEPAGE_SCHEDULE_INVALID`, `400 HOMEPAGE_ORDER_INVALID` (`details: { expected: [ids] }`), `400 HOMEPAGE_SECTION_LIMIT_REACHED`, `404 HOMEPAGE_SECTION_NOT_FOUND`.

**Permissions:** `catalog.read` to look; `catalog.manage` for every change. No new permission.

**In the panel:** a page "Homepage" under the catalogue ([prompt](../integration/prompts/admin-panel-homepage-management.md)). The shop follows a change with its next read; the answer the API keeps for the shop ends by itself with every change of a section or of the catalogue.

---

## 43. Withdrawal declarations

Added on 2026-12-24 ([withdrawals.md](../features/withdrawals.md) has the long version, with the rules, the emails and the workflow of the panel). A customer declares in the shop, without signing in, to withdraw from a contract. The declaration is kept as written, with the time of the server, and linked to its order when the order number and the email address are those of one order. The customer gets a confirmation of receipt, the company email a heads-up. **Nothing about the order changes**: what follows is done with the order, as before.

**A declaration**, as every call answers it:

```json
{
  "id": "676ab0c1d2e3f4a5b6c7d8e9",
  "name": "Anna Schmidt",
  "orderNumber": "rf 1084",
  "email": "anna@example.com",
  "items": "1 x Basmati Rice 5 kg",
  "locale": "de",
  "receivedAt": "2026-12-24T13:05:09.412Z",
  "order": {
    "id": "6751c0ffee0123456789abcd",
    "orderNumber": "RF-1084",
    "how": "automatic",
    "linkedByAdmin": null,
    "linkedAt": "2026-12-24T13:05:09.412Z"
  }
}
```

`name`, `orderNumber`, `email` and `items` (`null`: not said) are as the customer wrote them. `order` is `null` when no order was found and none was linked; `order.how` ∈ `automatic` (by the number and the email address), `manual` (by an admin, named in `order.linkedByAdmin` as `{ id, name }`).

| Call | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/withdrawals` | `orderId` (the declarations of one order), `linked` (`false`: without an order; `true`: the others; ignored with `orderId`), `email`, `limit` (1–100, default 25), `cursor` | `{ items, nextCursor }`, newest first |
| `GET /v1/admin/withdrawals/count` | The same filters | `{ total }` |
| `GET /v1/admin/withdrawals/{id}` | | `{ withdrawal }`; `404 WITHDRAWAL_NOT_FOUND` |
| `PUT /v1/admin/withdrawals/{id}/order` | `{ orderId }`: the id of the order, or `null` to take a link made by hand away | `{ withdrawal }`; `400 VALIDATION_FAILED`, `404 WITHDRAWAL_NOT_FOUND`, `404 ORDER_NOT_FOUND`, `409 WITHDRAWAL_LINK_FIXED` (the declaration found its order by what the customer wrote) |

**Permissions:** `orders.read` to look; `orders.manage` to link. No new permission.

**In the panel:** a card "Withdrawal declared" in the order view (`GET …?orderId=`), and a list of the declarations with the filter "Without an order" and its count ([prompt](../integration/prompts/admin-panel-youtube-withdrawals-legal-pages.md)). Both new error codes need a text in the panel.


### 43.1 Deciding a withdrawal (2026-12-26)

Since 2026-12-26 the shop records what it does with a declaration. The declaration itself (name, order number, goods, email, time of receipt) is never changed; the decision stands beside it. Every single answer (`GET …/{id}`, `PUT …/{id}/order`, and the three calls below) is now the **detail**: the declaration, plus:

```json
{
  "status": "accepted",
  "decision": {
    "outcome": "accepted",
    "at": "2026-12-25T09:00:00.000Z",
    "byAdmin": { "id": "66a0…", "name": "Priya" },
    "reason": null,
    "note": "Please use the enclosed return label.",
    "settlement": "return",
    "return": { "id": "676c…", "returnNumber": "RF-1084-R1" }
  },
  "completedAt": null,
  "completedByAdmin": null,
  "internalNote": null,
  "orderState": { "orderStatus": "delivered", "paymentStatus": "paid", "deliveredAt": "2026-12-20T15:00:00.000Z" },
  "returnState": { "id": "676c…", "returnNumber": "RF-1084-R1", "status": "approved", "completedAt": null },
  "assessment": {
    "deliveredOn": "2026-12-20",
    "periodEndsOn": "2027-01-04",
    "longStopOn": null,
    "inTime": true,
    "receivedOn": "2026-12-24",
    "returnDueOn": "2027-01-07",
    "refundDueOn": "2027-01-07"
  },
  "possible": { "cancelOrder": false, "openReturn": true }
}
```

| Field | Meaning |
| --- | --- |
| `status` | `received` (not decided), `accepted`, `rejected`, `completed` (settled). Records of before 2026-12-26 are `received`. Also in every entry of the list |
| `decision` | `null` while `received`. `outcome` ∈ `accepted`, `rejected`; `reason` only for a rejection; `note` is what the customer reads; `settlement` only for an acceptance; `return` when a return was opened |
| `orderState`, `returnState` | The order and the return as they are now, `null` without one. Exact fields: [withdrawals.md](../features/withdrawals.md) |
| `assessment` | The dates of the law for this declaration, as a help for the decision: `deliveredOn`; `periodEndsOn` (14 days from delivery, moved to the next working day from a Saturday or Sunday; `null` before delivery); `inTime` (`true`, `false`, or `null` without an order); `receivedOn`; `returnDueOn` and `refundDueOn` (14 days from the declaration). **The API never decides by itself**: public holidays, a missing instruction (`longStopOn`: 12 months and 14 days) and excluded goods are for the admin to judge |
| `possible.cancelOrder` | The order can still be cancelled by the admin (not dispatched): "Accept and cancel the order" |
| `possible.openReturn` | The order is delivered and has units that can come back: "Accept and open a return" |

| Call | Body | Answer |
| --- | --- | --- |
| `GET /v1/admin/withdrawals`, `…/count` | new filter `status` (`received`, `accepted`, `rejected`, `completed`) | as before; each entry with `status`, `decision`, `completedAt`, `completedByAdmin`, `internalNote` |
| `POST /v1/admin/withdrawals/{id}/accept` | `{ settlement, items?, note?, internalNote? }`. `settlement` ∈ `order_cancelled` (the order is cancelled as by the admin, reason "customer request"; a paid order becomes refundable in full as with every cancellation), `return` (a return is opened for the order, approved at once, not bound to the return window; `items: [{ variantId, quantity }]` limits it to some goods, left out: everything that can come back), `manual` (nothing is done to the order: the admin settles it and completes the withdrawal by hand). `note` ≤ 2000: for the customer. `internalNote` ≤ 2000: for admins | `{ withdrawal }`. The customer gets the email `withdrawal_accepted`. `409 WITHDRAWAL_ALREADY_DECIDED`; `409 WITHDRAWAL_ORDER_MISSING` (`order_cancelled` or `return` without a linked order: link it first, or use `manual`); the errors of cancelling an order (section 9) or of a return (section 10) when the order does not allow the settlement, and then nothing is decided |
| `POST /v1/admin/withdrawals/{id}/reject` | `{ reason, note?, internalNote? }`. `reason` ∈ `period_expired`, `excluded_goods`, `order_not_found`, `not_a_consumer_contract`, `other`; `note` is required for `other` | `{ withdrawal }`. The customer gets the email `withdrawal_rejected` with the reason and the note. `409 WITHDRAWAL_ALREADY_DECIDED`, `400 VALIDATION_FAILED` |
| `POST /v1/admin/withdrawals/{id}/complete` | `{ internalNote? }` | `{ withdrawal }`, `completed`. For a `manual` settlement, or to close one by hand. Already completed: answered as it is. `409 WITHDRAWAL_NOT_ACCEPTED` for one that is `received` or `rejected` |
| `PUT /v1/admin/withdrawals/{id}/order` | as before | also `409 WITHDRAWAL_ALREADY_DECIDED`: the link of a decided declaration is fixed |

**A withdrawal completes itself:** settled by a return, when the return is completed (the goods are back, the credit note and the refund follow as for every return); settled by a cancellation, when the order is cancelled and nothing of it is paid or authorised any more (the refund is through, or nothing was charged). The API looks before every list, count and detail. Accepting a withdrawal refunds nothing by itself: the refund is the one of the cancellation or of the return, done where it always is.

**Permissions:** `orders.read` to look; `orders.manage` to accept, reject and complete.

**A return opened by a withdrawal** has `withdrawalId` (section 10.2) and the reason `changed_mind` on every line.

**In the panel** ([prompt](../integration/prompts/admin-panel-compliance-2026-12-26.md)): the status as a badge and filter in the list; in the detail the dates of `assessment`, the buttons "Accept" (with the settlement offered by `possible`), "Reject" (reason and note) and "Mark as completed", and links to the order and the return.
---

## 44. Email composer

Added on 2026-12-25 ([email-composer.md](../features/email-composer.md) has the long version, with every rule and the workflow of the panel). An admin writes an email to customers or to any address; the API adds the look of the shop's emails, the signature and the foot. An email is a `draft` until it is sent; then it is the history. Every message that leaves is a notification of the type `composed_email` (section 13).

**An email**, as `GET /v1/admin/emails/{id}` and every call that changes a draft answer it (`{ "email": … }`):

```json
{
  "id": "676bd0c1d2e3f4a5b6c7d8e9",
  "status": "sent",
  "category": "customer_service",
  "locale": "en",
  "senderId": "3f9a1c0b7d2e",
  "from": { "name": "Radhe Foods Support", "address": "support@radhefoods.de", "replyTo": null },
  "to": [
    { "email": "anna@example.com", "customer": { "id": "66f1…", "name": "Anna Schmidt", "email": "anna@example.com" }, "marketingConsent": null }
  ],
  "cc": [ { "email": "office@example.org", "customer": null } ],
  "bcc": [],
  "individual": false,
  "subject": "Your question about the delivery",
  "body": "<p>Thank you for your message.</p>",
  "signature": { "enabled": true, "text": "Warm regards, Team Radhe\nwww.radhefoods.de", "custom": false },
  "attachments": [ { "id": "676b…", "name": "Rückgabe-Formular.pdf", "contentType": "application/pdf", "size": 48211 } ],
  "images": [ { "id": "676b…", "url": "https://cdn.radhefoods.de/emails/pictures/5b1c….jpg", "width": 1024, "height": 512 } ],
  "problems": [],
  "delivery": { "status": "delivered", "messages": 1, "counts": { "queued": 0, "sent": 0, "delivered": 1, "delayed": 0, "bounced": 0, "complained": 0, "failed": 0, "cancelled": 0 } },
  "messages": [
    { "id": "676b…", "to": "anna@example.com", "cc": ["office@example.org"], "bcc": [], "status": "delivered", "attempts": 1, "sentAt": "2026-12-25T10:04:11.000Z", "delivery": { "status": "delivered", "at": "2026-12-25T10:04:13.000Z", "detail": "250 2.0.0 OK" }, "error": null }
  ],
  "createdBy": { "id": "66a0…", "name": "Priya" },
  "updatedBy": null,
  "sentBy": { "id": "66a0…", "name": "Priya" },
  "sentAt": "2026-12-25T10:04:10.512Z",
  "createdAt": "2026-12-25T09:58:40.100Z",
  "updatedAt": "2026-12-25T10:04:10.512Z"
}
```

- `status` ∈ `draft`, `sent`. `category` ∈ `customer_service`, `transactional`, `marketing`. `locale` ∈ `en`, `de`.
- `from`: fixed for a sent email. For a draft: the sender `senderId` as the settings have it now, `null` when it was removed or switched off.
- `to[].marketingConsent`: for a marketing draft `true` or `false` (whether the address asked for news), otherwise `null`. `to`, `cc`, `bcc`: `customer` is `{ id, name, email }` or `null`.
- `individual`: `true` = one email per address of `to`; always `true` for `marketing`.
- `body`: cleaned HTML. `signature.text`: the lines the email ends with (`null`: none are set); `custom`: written for this email only.
- `problems[]` (drafts): `{ code, message, addresses? }`, `code` ∈ `sender`, `recipient`, `subject`, `body`, `copies`, `consent`. Empty: it can be sent.
- `delivery` (`null` for a draft) and `messages[].status` ∈ `queued`, `sent`, `delivered`, `delayed`, `bounced`, `complained`, `failed`, `cancelled`. `messages[].id` is the id of the notification. `messages[].delivery` is `{ status, at, detail }` as in section 13, or `null`.
- A list entry (`GET /v1/admin/emails`) is the same without `body`, `signature`, `images`, `problems`, `messages` and `to[].marketingConsent`.

| Call | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/emails/settings` | | `{ settings }` (below) |
| `PUT /v1/admin/emails/settings` | `{ senders: [{ id?, name, address, replyTo?, isActive? }], defaultSender?, signature: { enabled, logo?, text: { en, de } } }`. The whole setting. `signature.logo` (since 2026-12-25): whether the small logo of the shop stands above the lines of the signature; left out, it stays as it is (on from the start). `senders`: the list beside the sender of the server, at most 20; with `id` an existing sender is changed, without it is new, left out it is removed. `name` 1–80 characters without `< > " \`. `defaultSender`: an `id`, the `address` of a sender of this request, `"default"` or `null` (the sender of the server); left out, it stays | `{ settings }`; `400 VALIDATION_FAILED`, `400 EMAIL_SENDER_INVALID` |
| `GET /v1/admin/emails` | `status`, `category`, `customerId` (the emails to one customer), `email` (to one address), `q` (words of the subject, or an address), `sort` (`createdAt`, `updatedAt`, `sentAt` with `:asc`/`:desc`), `limit` (1–100, default 25), `cursor` | `{ items, nextCursor }`, newest first |
| `GET /v1/admin/emails/count` | The same filters | `{ total }` |
| `POST /v1/admin/emails` | `{ senderId?, category?, locale?, to?, cc?, bcc?, individual?, subject?, body?, signature?: { enabled?, text? } }`; all optional. `to` (≤ 50), `cc`, `bcc` (≤ 10 each): `[{ customerId }` or `{ email }]`. `subject` ≤ 200, `body` ≤ 100,000, `signature.text` ≤ 1000 characters | `201 { email }`; `400 VALIDATION_FAILED`, `400 EMAIL_RECIPIENT_INVALID`, `400 EMAIL_SENDER_INVALID` |
| `GET /v1/admin/emails/{id}` | | `{ email }`; `404 EMAIL_NOT_FOUND` |
| `PATCH /v1/admin/emails/{id}` | As `POST`; only what is sent changes, a list that is sent replaces the list. `signature.text: null`: back to the signature of the settings | `{ email }`; as `POST`, and `409 EMAIL_NOT_DRAFT` |
| `DELETE /v1/admin/emails/{id}` | Discards a draft with its files | `204`; `409 EMAIL_NOT_DRAFT` |
| `GET /v1/admin/emails/{id}/preview` | | `{ preview: { subject, html, text } }`: the finished email; the pictures are in `html` by address |
| `POST /v1/admin/emails/{id}/attachments` | `multipart/form-data`, field `files` (up to 10). An email carries 10 files and 5 MB together | `201 { email }`; `400 EMAIL_FILE_INVALID` (`details.files`, `details.allowed`, `details.maxFiles` or `details.maxBytes`), `409 EMAIL_NOT_DRAFT`, `413` for one file above the upload limit of the server |
| `GET /v1/admin/emails/{id}/attachments/{attachmentId}` | | The file, `Content-Disposition: attachment`, `Cache-Control: private, no-store`; `404 EMAIL_FILE_NOT_FOUND` |
| `DELETE /v1/admin/emails/{id}/attachments/{attachmentId}` | | `{ email }`; `404 EMAIL_FILE_NOT_FOUND`, `409 EMAIL_NOT_DRAFT` |
| `POST /v1/admin/emails/{id}/images` | `multipart/form-data`, field `file`: JPEG, PNG or WebP. 8 pictures and 2 MB together per email | `201 { image: { id, url, width, height } }`: write `url` as the `src` of an `<img>` in the body; `400 EMAIL_FILE_INVALID`, `409 EMAIL_NOT_DRAFT` |
| `POST /v1/admin/emails/{id}/test` | `{ to? }`: an address; left out, the address of the admin who asks | `{ test: { to, messageId } }`; `409 EMAIL_NOT_READY` (no subject or text), `400 EMAIL_SENDER_INVALID` (the sender of the draft is gone), `503 EMAIL_TEST_FAILED` (the provider refused; the message says why). 10 per minute |
| `POST /v1/admin/emails/{id}/send` | | `{ email }`, now `sent`; `409 EMAIL_NOT_READY` (`details.problems`), `409 EMAIL_MARKETING_CONSENT_MISSING` (`details.addresses`), `409 EMAIL_NOT_DRAFT`, `409 CONFLICT` (changed in the same moment), `503 SERVICE_UNAVAILABLE` (not queued; still a draft). 20 per minute |

**The settings:**

```json
{
  "senders": [
    { "id": "default", "name": "Radhe Foods", "address": "info@radhefoods.de", "replyTo": null, "isActive": true, "isDefault": false, "builtIn": true, "verification": "verified" },
    { "id": "3f9a1c0b7d2e", "name": "Radhe Foods Support", "address": "support@radhefoods.de", "replyTo": null, "isActive": true, "isDefault": true, "builtIn": false, "verification": "verified" }
  ],
  "senderDomain": "radhefoods.de",
  "signature": { "enabled": true, "logo": true, "text": { "en": "Warm regards, Team Radhe\nwww.radhefoods.de", "de": "Herzliche Grüße, Ihr Team Radhe\nwww.radhefoods.de" } },
  "deliveryReports": false,
  "limits": { "attachments": 10, "attachmentBytes": 5242880, "attachmentEndings": ["pdf", "jpg", "jpeg", "png", "webp", "gif", "txt", "csv", "docx", "xlsx", "pptx", "odt", "ods", "doc", "xls", "ppt"], "images": 8, "imageBytes": 2097152 }
}
```

`verification` ∈ `verified`, `not_verified`, `unknown` (the provider cannot be asked). `builtIn: true` is the sender of the server: always in the list, never in the `senders` of a `PUT`. `deliveryReports: false`: an email stays `sent` and never becomes `delivered` or `bounced`. `signature.logo`: the API draws the logo of the shop above the lines of the signature, as a link to the shop; the preview shows it, and it is no part of `signature.text`.

**Permissions:** `notifications.read` to look; `notifications.manage` to write, attach, test, send and discard; `settings.manage` for `PUT /v1/admin/emails/settings`. No new permission.

**In the panel:** the box "Email Settings" in the Email section with the senders and the signature (moved there from the Shop Settings on 2026-12-25; the same two calls, [prompt](../integration/prompts/admin-panel-email-settings.md)), the composer, the history with the status of every message, and the emails of a customer in the profile (`GET /v1/admin/emails?customerId=…&status=sent`) ([prompt](../integration/prompts/admin-panel-email-composer.md)). The nine new error codes need a text in the panel.

## 45. Billing address of an order

Since 2026-12-25 a customer can give a billing address at the checkout that is not the shipping address. No new route and nothing to send: the panel shows what the answers carry.

- **An order** (`GET /v1/admin/orders/{id}` and every call that answers an order, section 9): `deliveryAddress` is where the goods go; `billingAddress` is who the invoice is made out to, always an address; `billingSameAsDelivery` is `true` when the two are one address. The list of orders is unchanged: `city` and `postalCode` are those of the delivery address.
- **An invoice or credit note** (`GET /v1/admin/invoices/{id}`, section 12): `customer` is the billing address; `deliveryAddress` is the shipping address when it is another one, else `null`.
- **The PDF of an invoice** shows "Billing address" and "Shipping address" side by side, as before; they now differ where the order has two addresses. The packing list shows the shipping address only.
- **Billing** (section 40): `buyerName` of the register and `customerName` of the shop orders are the name on the invoice, so the name of the billing address.

**In the panel:** two blocks in the order view, "Shipping address" and "Billing address"; with `billingSameAsDelivery: true` the second says "Same as shipping address". [billing-address.md](../features/billing-address.md), section 4.

---

## 46. Cookie consent

Added on 2026-12-26 ([cookie-consent.md](../features/cookie-consent.md) has the long version, with the rules and the full answers). The shop asks every visitor which kinds of cookies they allow: `required` (always on), `personalization`, `marketing`, `analytics`. The API holds what the banner asks, keeps every decision as its proof, and counts them.

| Call | Body / query | Answers |
| --- | --- | --- |
| `GET /v1/admin/cookie-consent` | | `{ cookieConsent: { enabled, version, renewAfterDays, keepRecordsDays, required: { title, description }, categories: { personalization, marketing, analytics: { enabled, title, description } } } }`; a text is `{ en, de? }` |
| `PUT /v1/admin/cookie-consent` | Any part of the above (not `version`), and `askAgain?: true` | The same, as stored. `renewAfterDays` 1 to 730, `keepRecordsDays` 30 to 3650, `en` of a text 1 to 600 characters; an empty `de` removes the German text |
| `GET /v1/admin/cookie-consent/stats?range=…` | The ranges of section 21 | `{ range, visitors, decisions, actions: { acceptAll, declineAll, custom }, categories: { personalization, marketing, analytics } }`, each figure `{ count, share }` in percent of the visitors |
| `GET /v1/admin/cookie-consent/records?consentId=<uuid>` | | `{ items }`: every decision under the id, the newest first: `consentId`, `version`, `action`, `choices`, `decidedAt`, `expiresAt`, `valid`, `source`, `locale`, `latest`. `404 COOKIE_CONSENT_NOT_FOUND` when there is none |

- `version` is raised by one, so that every visitor is asked again, when a kind that was off is switched on and when `askAgain` is true. A change of a text or a period asks nobody again.
- A kind that is switched off is not offered by the banner and counts as refused. `enabled: false` switches the banner off: required cookies only.
- A record holds no account, no email address, no IP address and no browser: only the random id the browser keeps.

**Permissions:** `settings.read` to look and to read the records of an id, `settings.manage` to change, `analytics.read` for `stats`.

**In the panel:** a box "Cookie consent" in the Shop Settings (the switch, the three kinds with switch and texts in both languages, the text of the required cookies, the two periods, "Ask all visitors again" behind a confirmation), a small panel with the figures, and a field to look up a consent ID.

## 47. Shopping Carts

Added on 2026-12-26 ([shopping-carts.md](../features/shopping-carts.md) has the long version, with the rules, every field and the screens). Every cart of the shop is recorded once, from its first product to its paid order: of signed-in customers always, of visitors when they allow analytics. All, Active, Abandoned and Converted are **one list** with a `status`.

| Call | Query / body | Answers |
| --- | --- | --- |
| `GET /v1/admin/shopping-carts` | `status` (`active`, `inactive`, `abandoned`, `converted`, `recovered`), `customerType` (`registered`, `guest`), `from` + `to` (days of creation), `productId`, `categoryId`, `brand`, `minValue`, `maxValue` (cents), `search` (Cart ID, order number, name, email), and since 2026-12-27 `device`, `os`, `browser`, `source`, `language`, `step`; `sort` (`lastActivityAt` default, `createdAt`, `value`; `:asc`/`:desc`), `limit`, `cursor` | `{ items, nextCursor, counts }`. An item: `id`, `cartId` (`CRT-7K3M9QX2`), `status`, `recovered`, `customerType`, `customer { id, name, email }` or null, `marketingConsent`, `lines`, `units`, `totals { subtotal, discount, deliveryFee, total }`, `createdAt`, `lastActivityAt`, `abandonedAt`, `convertedAt`, `convertedTotal`, `checkout { viewedAt, status, startedAt, orderId, orderNumber, orderStatus, paymentStatus }`, and what is known of the visit: `step`, `client { device, os, browser }`, `language`, `source`, `campaign { source, medium, name }`, `customerKind`, `discount { code, outcome, reason }`, `freeDelivery`, `stockIssueAt` (each null where not known). `counts { total, active, inactive, abandoned, converted, recovered }` on the first page: the numbers of the tabs |
| `GET /v1/admin/shopping-carts/{id}` | | `{ cart }`: the item above, plus `items[]` (`productId`, `name`, `brand`, `image`, `variantId`, `sku`, `packSize`, `quantity`, `unitPrice`, `lineTotal`), `history[]` (`at`, `type`, and for a product `product`, `quantity`, `previousQuantity`; `orderNumber` at the checkout and the conversion; `code` and `reason` for a discount code) and `reminder { allowed, reason }`. `404 SHOPPING_CART_NOT_FOUND` |
| `GET /v1/admin/shopping-carts/analytics` | The ranges of section 21, `customerType`, `limit` | `{ range, periods, counts, value, conversionRate, abandonmentRate, averageCartValue, recoveredRevenue, customerTypes: { registered, guest }, products: { added, removed, abandoned, purchased }, insights }`. `insights` (since 2026-12-27): `funnel[] { step, carts, share, fromPrevious }`; rows `{ key, carts, converted, abandoned, value, conversionRate, abandonmentRate }` in `devices`, `operatingSystems`, `browsers`, `languages`, `sources`, `campaigns`, `customers`, `valueBands` (with `from`, `to`), `freeDelivery`, `stockIssue`, `discounts`; `discountCodes[] { code, carts, accepted, refused, converted }`; `weekdays[] { weekday, carts, converted }`; `hours[] { hour, carts, converted }`; `timeToBuy { carts, averageMinutes, bands[] { key, from, to, carts } }` |
| `GET /v1/admin/shopping-carts/settings` | | `{ shoppingCarts: { enabled, inactiveAfterMinutes, abandonedAfterHours, retentionDays } }` |
| `PUT /v1/admin/shopping-carts/settings` | Any part of it | The same, as stored. 5 to 1440 minutes, 1 to 720 hours, 7 to 730 days; inactive must come before abandoned, and a record be kept longer than that |
| `GET /v1/admin/shopping-carts/reminders/settings` | | `{ reminders: { automatic, afterHours, subject { en, de }, message { en, de }, lastRun, rules { automaticWindowHours, manualGapHours, linkDays, attributionDays }, consent { version, coversFromVersion, label { en, de }, text { en, de } } } }`. `lastRun` (since 2026-12-30) is the last look for carts that are due: `{ at, automatic, afterHours, due, queued, refused }`, or null before the first look after a start of the process. Since 2026-12-28 `version` is 3 and `coversFromVersion` is 1: a yes to any version allows a reminder |
| `PUT /v1/admin/shopping-carts/reminders/settings` | Any part of `automatic`, `afterHours` (1 to 720, shorter than the retention), `subject { en?, de? }` (1 to 150 characters), `message { en?, de? }` (1 to 2000, plain text, line breaks kept) | The same, as stored. `rules` and `consent` are fixed |
| `POST /v1/admin/shopping-carts/reminders/preview` | `locale` (`en`, `de`), and optionally the unsaved `subject` and `message` of the form | `200 { preview: { subject, html, text } }`: the email with products of the shop in the place of a cart, the pictures inside the HTML |
| `POST /v1/admin/shopping-carts/reminders/test` | The same, and `to` (left out: the address of the admin) | `200 { test: { to, messageId } }`; `503 EMAIL_TEST_FAILED` |
| `POST /v1/admin/shopping-carts/{id}/reminder` | | `201 { reminder: { id, at, kind, status, sentAt, reason, language } }`; `409 CART_REMINDER_NOT_ALLOWED` with `details.reason`; `404 SHOPPING_CART_NOT_FOUND` |

- **The status is worked out when asked:** `active` within the inactivity period (30 minutes), then `inactive`, `abandoned` after the abandonment period (24 hours) with something in it and never paid, `converted` once the order is paid; `recovered` marks a converted cart that had been abandoned. Ask again to refresh a list; there is no push channel.
- `history[].type`: `created`, `added`, `removed`, `quantity_changed`, `reactivated`, `linked`, `merged`, `checkout_started`, `converted`; since 2026-12-27 also `checkout_viewed`, `discount_accepted`, `discount_refused`, `discount_removed`, `out_of_stock`, `reminder_sent`. Show a type the panel does not know as its name, never as an error.
- **The visit (since 2026-12-27).** `client.device`: `mobile`, `tablet`, `desktop`, `other`. `client.os`: `android`, `ios`, `windows`, `macos`, `linux`, `chromeos`, `other`. `client.browser`: `chrome`, `safari`, `firefox`, `edge`, `samsung`, `opera`, `other`. `language`: `en`, `de`. `source`: `direct`, `search`, `social`, `email`, `ads`, `referral` (null without a yes to analytics). `customerKind`: `new`, `returning` (null for a visitor). `step`: `cart`, `checkout`, `payment`, `paid`. `discount.outcome`: `accepted`, `refused`. Only these kinds are kept: no `User-Agent` text, no IP address, no address of a page. In `insights` the key `unknown` stands for carts whose record does not say; `valueBands` keys are `under_25`, `25_to_50`, `50_to_75`, `75_to_100`, `over_100` (euros; `from` and `to` in cents); `freeDelivery` keys `reached`, `not_reached`, `unknown`; `stockIssue` keys `yes`, `no`; `discounts` keys `accepted`, `refused`, `none`; `customers` keys `new`, `returning`, `guest`; `weekdays` 1 (Monday) to 7; `timeToBuy.bands` keys `within_1_hour`, `within_1_day`, `within_3_days`, `longer` (minutes).
- `checkout.status`: `not_started`, `started`, `paid`, `given_up`.
- `customer` is null for a visitor who has not reached the checkout. `marketingConsent` is the switch of the account, the newsletter for a guest, null while nobody is known.
- **Reminder emails (since 2026-12-27,** [shopping-carts.md](../features/shopping-carts.md), section 8**).** Every row and the cart in full carry `reminders { count, last { at, kind, status, sentAt } | null, recovered }` and `reminder { allowed, reason }`; the cart in full also `reminders.items[]` (`id`, `at`, `kind` `automatic` or `manual`, `status` `queued`, `sent`, `failed` or `skipped`, `sentAt`, `reason`, `language`, `adminId`).
- `reminder.allowed` says whether the button "Send reminder" works: only for an abandoned cart of a known address with a yes to marketing emails in force. Else `reason`: `recording_off`, `not_abandoned`, `no_email`, `email_not_verified`, `no_marketing_consent`, `reminded_recently` (within 24 hours). Sending can also answer `nothing_to_order`. **Changed on 2026-12-28:** the reason `consent_without_reminders` is gone: every yes in force allows a reminder, also one given to older words. **Changed:** until 2026-12-27 `allowed` was true for any abandoned cart whose owner had the news on, and the API sent nothing.
- A reminder is marketing and is checked twice: when it is queued and at the moment it leaves. One that was held back then is `skipped` with its `reason` (the cart was paid for or changed, the yes was withdrawn).
- **Since 2026-12-30** a `failed` reminder says in `reason` what happened: "The mail provider did not take the email: …" with the words of the provider, or "The email could not be queued.". After the second the cart is not counted as reminded: `reminder.allowed` stays true and the button works again at once. `POST …/{id}/reminder` answers `201` in both cases, with `status: "failed"`; on the server the usual answer is `status: "queued"`, because the email leaves a moment after the answer: read the cart again to see `sent`, `failed` or `skipped`.
- The cart of a visitor who left on Stripe's payment page has no address (`customer: null`, `reminder.reason: "no_email"`): the shop learns the address with the payment.
- The automatic reminder is **off** until `automatic` is switched on. It goes once per stretch without a change of the cart, `afterHours` after the last change, and never to a cart that became due more than `rules.automaticWindowHours` (48) hours ago.
- `analytics.reminders`: `sent`, `queued`, `failed`, `skipped`, `cartsReminded`, `recoveredCarts`, `recoveredRevenue` (cents), `recoveryRate` (percent of the carts reminded), `byKind { automatic, manual }` each with `sent`, `recoveredCarts`, `recoveredRevenue`, and `attributionDays`. It counts the reminders queued in the period. A payment counts once, after it was confirmed, for the last reminder sent within 7 days before it.
- `GET …/settings` answers `reminders` inside `shoppingCarts` too; its `PUT` leaves them alone.
- A record is deleted `retentionDays` after its last change.

**Permissions:** `carts.read` (new: give it to the roles that may see carts) for everything but `PUT …/settings`, which needs `settings.manage`. Since 2026-12-27: `PUT …/reminders/settings` and `POST …/reminders/test` need `settings.manage`, and `POST …/{id}/reminder` needs **`carts.manage`** (new: give it to the roles that may send a reminder; `GET /v1/admin/roles/permissions` lists it).

**In the panel:** a menu "Shopping Carts" with All Carts, Active Carts, Abandoned Carts, Converted Carts and Cart Analytics, the cart details page, and a box with the periods in the Shop Settings. The analysis of the visit adds the funnel and the breakdowns to Cart Analytics, four filters and a "Visit" box to the list and the details ([shopping-carts.md](../features/shopping-carts.md), section 5, point 6).

## 48. AI chatbot

Added on 2026-12-28 ([chatbot.md](../features/chatbot.md) has the long version, with the rules, every field and the screens; [setup/aws-bedrock.md](../setup/aws-bedrock.md) sets up AWS). An AI assistant answers customers in a chat window of the shop, with a language model at Amazon Bedrock (Amazon Nova Micro by default). It is **off** until switched on, and off while the server has no AWS keys.

| Call | Query / body | Answers |
| --- | --- | --- |
| `GET /v1/admin/chatbot/settings` | | `{ chatbot: { settings, status, rules } }`. `settings`: `enabled`, `name { en, de }`, `welcome { en, de }`, `suggestions [{ en, de }]`, `instructions`, `model { id, temperature, maxOutputTokens, inputPricePerMillion, outputPricePerMillion }`, `limits { messageLength, messagesPerConversation, historyMessages, dailyBudgetUsd, monthlyBudgetUsd }`, `retentionDays`. `status`: `configured` (the server has AWS keys), `region`, `active` (customers are answered now), `spend { todayUsd, monthUsd, dailyBudgetUsd, monthlyBudgetUsd, exhausted }`, `lastFailure { at, reason, message }` or null. `rules`: the fixed rules of the assistant as text, read-only |
| `PUT /v1/admin/chatbot/settings` | Any part of `settings`; a part that is left out stays, also inside `name`, `welcome`, `model`, `limits`. `suggestions` is replaced as a whole | The same as the `GET`. `400 VALIDATION_FAILED` with the fields |
| `GET /v1/admin/chatbot/prompt` | `locale` (`en` default, `de`) | `{ prompt: { locale, model, system, tools: [{ name, description }] } }`: the whole text the model is given now (rules, shop facts from the settings, instructions) and what it can look up |
| `POST /v1/admin/chatbot/test` | `{ message, locale?, history?: [{ role: "customer" \| "assistant", text }] }` (history at most 20) | `{ reply: { kind, text, products[], support }, debug: { model, region, language, requests, tools[], inputTokens, outputTokens, costUsd, latencyMs } }`. Works while the assistant is off. `409 CHATBOT_NOT_CONFIGURED`; `503 CHATBOT_TEST_FAILED` with `details { reason, message }` |
| `GET /v1/admin/chatbot/conversations` | `customer` (`account`, `guest`), `customerId`, `handover`, `unhelpful` (`true`, `false`), `locale` (`en`, `de`), `limit`, `cursor` | `{ items, nextCursor }`, newest first. An item: `id`, `startedAt`, `lastMessageAt`, `locale`, `customer { id, name, email, deleted }` or null (a visitor), `messageCount`, `firstMessage`, `handover`, `unhelpful`, `costUsd` |
| `GET /v1/admin/chatbot/conversations/{id}` | | `{ conversation }`: the item above, `usage { requests, inputTokens, outputTokens }`, and `messages[]`: `id`, `role` (`customer`, `assistant`), `text`, `at`; an answer in addition `kind` (`answer`, `fallback`), `reason` (`ai_unavailable`, `budget_reached`, `no_answer`, or null), `handover`, `products [{ productId, variantId, displayName, slug }]`, `tools[]`, `inputTokens`, `outputTokens`, `costUsd`, `latencyMs`, `helpful` (true, false, null). `404 CHAT_CONVERSATION_NOT_FOUND` |
| `DELETE /v1/admin/chatbot/conversations/{id}` | | `204`. `404 CHAT_CONVERSATION_NOT_FOUND` |
| `GET /v1/admin/chatbot/analytics` | The ranges of section 21 (`range`, `from`, `to`, `granularity`) | `{ range, conversations, messages, customerConversations, guestConversations, messagesPerConversation, answers, fallbacks, handovers, handoverRate, failures, feedback { helpful, unhelpful, helpfulRate }, usage { requests, inputTokens, outputTokens, tests, costUsd, costPerConversationUsd }, languages [{ name, count }], tools [{ name, count }], series [{ date, conversations, messages, handovers, costUsd }], spend }`. `conversations`, `messages`, `handovers` and `usage.costUsd` are `{ value, previous, change }` |

**The settings**

| Field | Range | Default | Meaning |
| --- | --- | --- | --- |
| `enabled` | boolean | `false` | Whether the shop shows the chat. Without AWS keys on the server it stays off whatever this says (`status.configured`) |
| `name.en`, `name.de` | 1 to 40 characters | Radhe AI in both languages (until 2027-01-01: Radhe Assistant / Radhe Assistent; a name that was saved stays as it is) | The name in the header of the chat window |
| `welcome.en`, `welcome.de` | 1 to 600 characters | "Hello! I am the AI assistant of Radhe. …" | The first message. Keep the words "AI assistant" / "KI-Assistent" in it: customers must be told that an AI answers |
| `suggestions[]` | at most 6, `en` and `de` 1 to 120 characters each | four questions | The question buttons of the window, in order |
| `instructions` | up to 4000 characters | empty | Added to the fixed rules: tone, what to stress. It cannot override a rule |
| `model.id` | a model id or inference profile id of Amazon Bedrock | `eu.amazon.nova-micro-v1:0` | The model. Another one needs its own IAM rights ([setup](../setup/aws-bedrock.md#another-model)) |
| `model.temperature` | 0 to 1 | 0 | 0 gives the most reliable answers and tool use |
| `model.maxOutputTokens` | 100 to 2000 | 500 | The longest answer the model may write |
| `model.inputPricePerMillion`, `model.outputPricePerMillion` | 0 to 1000 | 0.046, 0.184 | US dollars per million tokens, as AWS bills the model: what the cost figures and the budgets are worked out with |
| `limits.messageLength` | 50 to 2000 | 500 | Characters of one message of a customer |
| `limits.messagesPerConversation` | 1 to 100 | 30 | Messages of a customer in one conversation |
| `limits.historyMessages` | 0 to 40 | 10 | Earlier messages the model is given with a new one |
| `limits.dailyBudgetUsd` | 0.01 to 1000 | 1 | What the model may cost in a day. Reached: customers are pointed to customer support until the next day |
| `limits.monthlyBudgetUsd` | 0.01 to 10000, not below the day | 10 | The same for the calendar month |
| `retentionDays` | 1 to 365 | 30 | Days after its last message until a conversation is deleted |

`lastFailure.reason` and `details.reason` of a failed test: `access_denied` (the IAM rights or a service control policy), `model_not_found` (`model.id`), `throttled`, `timeout`, `invalid_request`, `unavailable`. `message` is what AWS said.

Amounts with `Usd` are US dollars with up to six decimals, not cents: the bill of AWS is in dollars. They are the shop's own count; the bill of AWS is what is owed.

**Permissions:** `chatbot.read` for every `GET`; `chatbot.manage` for `PUT …/settings`, `POST …/test` and `DELETE …/conversations/{id}`. Both are new: give them to the roles that may see and manage the chatbot (`GET /v1/admin/roles/permissions` lists them). A conversation can hold the name of a customer and what they typed: give `chatbot.read` only to those who may read customer messages.

**In the panel:** a section "AI Chatbot" with Settings, Try it, Conversations and Figures ([chatbot.md](../features/chatbot.md), section 3).

## 49. Legal changes of 2026-12-31

What changed for the panel with the legal work of 2026-12-31.

| Change | What the panel does |
| --- | --- |
| **Return address** (section on the return policy): `PUT /v1/admin/settings/return-policy` takes `returnAddress` (5 to 200 characters, optional; left out, the stored one is kept), and `GET /v1/admin/settings` answers `returnPolicy.returnAddress`. It is printed in the email that accepts a withdrawal with a return ("Ware zurücksenden an") | A text field "Return address" in the settings of the return policy |
| **Uses of a discount code**: `state` can be `returned`, with `returnedAt` (section 26). The paid order was cancelled or refunded in full, and the code was given back | A label "Given back" (German "Zurückgegeben") for the state, with the day |
| **Emails**: every message carries `scrubbedAt` (ISO date or `null`). A message with a date has lost its recipient and its content because its time was over ([data-retention.md](../features/data-retention.md)): `to` is `""`, `data` is `{}`, `history` is `[]`. `POST …/retry` answers `409 NOTIFICATION_TRANSITION_NOT_ALLOWED` for it | Show "Recipient and content removed on <date> (retention period over)" in place of the recipient and the content, and no "Send again" |
| **Emails**: the attachments of an `order_confirmed` queued between 2026-12-31 and 2027-01-02 include `{ kind: "legal_text_pdf", id: "<documentId>:<language>" }` next to the invoice. **Since 2027-01-02 the confirmation carries the invoice only** ([legal-pages.md](../features/legal-pages.md#the-texts-of-an-order-as-pdfs)) | A label for the kind, for the emails that have it: "Legal text (PDF)" |
| **Photos of a problem report**: `images[].url` and `images[].sizes.*.url` are signed addresses of the API that work for about an hour ([problem-reports.md](../features/problem-reports.md)) | Use them as they come; allow the host of the API as a source of images; a page open for more than an hour reads the report again |
| **Prices**: `pricing.lowestPriorPrice` is now also set for a sale price typed on a pack size (section 8; section 39 of the store API) | Nothing to build |
| **`POST /v1/jobs/run`** answers one more key: `retention { emails, proofs, photos, orders, invoices, records, guests }`, or `null` when the retention rules ran within the last day | Nothing |
| **An order or invoice older than ten years** has an empty customer name and address, and `anonymisedAt` in the database (not in the answers) | Nothing to build: empty values are shown as empty |
| **The prepared legal texts, published from the panel**: `GET /v1/admin/legal-documents/prepared` (`legal.read`; `ready`, `problems`, `toPublish`, `pages[]` with `type`, `title`, `note`, `outcome` `would_publish` or `unchanged`, `currentVersion`, `characters`), `GET /v1/admin/legal-documents/prepared/{type}` (`legal.read`; the page with `content { de, en }`) and `POST /v1/admin/legal-documents/prepared/publish` (`legal.manage`; no body; `published` and `pages[]` with `outcome` `published` or `unchanged`, `version`, `replaced`; `409 LEGAL_TEXTS_NOT_READY` with `details.problems`). Full description: [legal-pages.md](../features/legal-pages.md#the-same-from-the-admin-panel-since-2026-12-31) | A block "Prepared legal texts" on the legal texts screen: the seven pages with their status, "Read", and "Publish all" behind a confirmation ([brief](../integration/prompts/admin-panel-publish-prepared-legal-texts-2026-12-31.md)) |


## 50. Two legal pages removed (2027-01-01)

The shop has seven legal pages: `shipping` (shipping information) and `refund` (refund policy) are gone, by the owner's decision of 2027-01-01 ([legal-pages.md](../features/legal-pages.md#the-two-pages-that-were-removed-on-2027-01-01) has the reasons).

| Change | What the panel does |
| --- | --- |
| `GET /v1/admin/legal-documents` answers `types` with seven names: `imprint`, `terms`, `privacy`, `withdrawal`, `guarantee`, `accessibility`, `cookies` | Follow the answer; remove the two types from the panel's own list |
| `GET /v1/admin/legal-documents/pages` answers seven entries | Seven cards |
| `POST /v1/admin/legal-documents`, the `type` filter of the list, `PUT /v1/admin/legal-documents/pages/{type}` and `GET /v1/admin/legal-documents/prepared/{type}` answer `400` for `shipping` and `refund` | Do not offer them |
| A version of one of the two pages that was stored before is kept in the database, untouched, and is in no answer; by id it answers `404 LEGAL_DOCUMENT_NOT_FOUND` | Nothing to build |
| An order that was placed while one of the two was in force still names it in `consent.applicable` (`type: "shipping"` or `"refund"`) | Show a neutral label for a type the panel does not know; never fail |

Brief: [admin-panel-legal-pages-removed-2027-01-01.md](../integration/prompts/admin-panel-legal-pages-removed-2027-01-01.md).

## 51. Supplier CSV import by SKU (2027-01-01)

The supplier's file has a SKU per article now, and the import follows it ([supplier-import-and-pricing.md](../features/supplier-import-and-pricing.md)). The article numbers of the shop (`RF-00001`) are unchanged.

| Change | What the panel does |
| --- | --- |
| `POST /v1/admin/supply/import/preview` and `POST /v1/admin/supply/import` take the rows of the new file: `sku`, `product`, `on_hand` required, `unit`, `cost_eur`, `vat_rate_pct`, `barcode` read, all other columns ignored. A file without the three required columns answers `400 SUPPLY_FILE_FORMAT` with `details: { missingColumns, requiredColumns }` | A section "Supplier CSV Import": choose the file, send its rows as they are; show the message for a file of the old format |
| Rows with the same SKU are not read: `action: "skipped"`, `problems: ["duplicate_sku"]`, `duplicateRows`; the report has `duplicates: [{ supplierSku, rows }]`. The other rows are imported | List them with their row numbers and the reason |
| A row without a SKU is an error (`sku: is required`) | List it with its row number |
| Every pack size whose SKU is not in the file is a row with `action: "missing"`, `currentStock` and `enteredStock`. The body takes `missingStock: [{ itemId, quantity }]`; `POST /v1/admin/supply/import` answers `409 SUPPLY_MISSING_STOCK_REQUIRED` while one is unanswered. `allowMissing` and `SUPPLY_FILE_INCOMPLETE` are gone | The step "Missing SKUs – Action Required": one required number per row, nothing prefilled, import only when all are filled |
| A barcode of the file fills a pack size without one, and never replaces one: `changes.gtin`, notes `barcode_differs`, `barcode_invalid`, `barcode_shared`, `barcode_taken` | Show the change and the notes |
| Notes `sku_assigned` (a line of the files of before took its SKU; `summary.adopted`) and `size_differs` | Show the notes |
| **An article that changes (2027-01-01).** Where the supplier changes the size of an article under its SKU, the pack size of the shop takes it: `changes.packSize` as `["50 g", "45 g"]`, note `size_replaced`, `summary.sizeChanges`; its id, article number and prices stay, its URL follows the size. `size_differs` now means: the name states another size and the pack size did **not** follow. A row the owner decided to be a pack size the shop has takes its line over: note `name_changed`. A row of another brand is never a `possible_rename`. The revert answers `sizes` | Show the pack-size change in the Updates tab with before → after, a tile or counter for `sizeChanges`, and the two new notes |
| `GET /v1/admin/supply/imports` answers `revertedAt` and `revertible`; `POST /v1/admin/supply/imports/{id}/revert` takes the newest upload back | A button on the newest upload, with a confirmation |
| **An upload changes no selling price.** The buying price of a pack size is written; its regular price, sale price and discounts are not, also in price mode `auto`. `changes.price` is only on `create` rows, and `summary.priceChanges` is gone | Do not show a selling price change for an update; say in the preview that selling prices stay |
| **Supplier price changes.** A pack size whose supplier's price differs from the file before, in whole cents, matched by the supplier SKU, is kept as an entry with `status: "pending"`: `GET /v1/admin/supply/price-changes`, `PATCH /v1/admin/supply/price-changes/{id}` with `{ status }`. A row of the report has `supplierPriceChange`, the summary `supplierPriceChanges`. Every change is an entry of its own and stays; taking an upload back removes the entries it added (`priceChangesRemoved`) | The page "Supplier Price Changes": product name linked to the product page, old and new supplier price, status Pending / Completed, changeable by hand |
| `PUT /v1/admin/supply/settings` calculates the `auto` prices again only when the rule changed | Nothing to build; `repriced` may be 0 |
| A pack size answers `supplierSku` (admin only); `GET /v1/admin/products` finds a product by the whole supplier SKU in `q`; a line of `GET /v1/admin/supply/items` has `supplierSku` and `barcode`, and `q` matches the SKU; `supplier.supplierSku` in `GET /v1/admin/supply/products/{id}/pricing` | Show the supplier SKU beside the article number, read-only |
| A line with `duplicate_name` can be resolved (`new`, or `same` with `variantId`) | Offer both buttons for it |

Brief: [admin-panel-supplier-csv-import-2027-01-01.md](../integration/prompts/admin-panel-supplier-csv-import-2027-01-01.md). Nothing changes for the retail website: no store answer has a supplier SKU.

---

## 52. Supplier CSV import: what is listed, pack sizes, and the lists of an upload (2027-01-02)

The long version is in [supplier-import-and-pricing.md](../features/supplier-import-and-pricing.md), sections "What an upload does", "What an upload lists", "Rows without a buying price" and "The lists of an upload". Nothing that was sent before is refused, and no stock, buying price or selling price is written that was not written before, except a buying price the admin types.

| Change | What the panel does |
| --- | --- |
| **Only articles in stock are listed.** `rows` of the report of `POST /v1/admin/supply/import/preview` and `POST /v1/admin/supply/import` leaves out the rows of articles the supplier has no stock of (`on_hand` of 0 or below). They are read and written as before. `summary.inStock`, `summary.hidden`, `summary.soldOut` count them; `includeOutOfStock: true` lists them. `missing`, `skipped` and `error` rows are always listed. Every row has `supplierStock`, `inStock`, `cost`, `statedSize` | Show what is listed, and one line "N rows of articles the supplier has no stock of are not shown" with the number of pack sizes that sell out; a switch "Show all rows" if wanted |
| **New articles.** `isNew: true` on a row in stock whose article the shop meets for the first time; `summary.newArticles`. A renamed article, a possible rename and an article that comes into stock are not new | The tab "New Products": name, supplier SKU, available stock, buying price |
| **Back in stock.** `backInStock: true` with `previousSupplierStock` on a row whose article, by its supplier SKU, had a quantity of 0 (or below) in the file before and has more than 0 now; `summary.backInStock`. Never together with `isNew`; listed also when nothing of the pack size changes | The tab "Back in Stock": name, supplier SKU, previous stock, new stock, buying price |
| **Missing products.** A `missing` row has `previousSupplierStock` beside `currentStock` and `enteredStock`. An article in the file with no stock is not missing | The tab "Missing Products": name, supplier SKU, previous supplier stock, stock of the shop, the required number field |
| **Missing buying prices.** `missingCost: true` with `enteredCost` and `currentCost` on a row in stock without a buying price; `summary.missingCost`, `summary.missingCostUnanswered`. The body takes `buyingPrices: [{ supplierSku, cost }]`; the price is used for the row and kept with its line; note `cost_entered`. Nothing is refused for a price that is not typed | The tab "Missing Buying Price": one price field per row, sent with the preview and the import |
| **Articles without a pack size** become products sold by the piece (`1 pcs`), note `sold_by_piece`; the problem `no_size` is gone | Show the note; say "No pack size stated" for `statedSize: null` |
| **Multipacks** keep the words of the supplier in the name; the pack size is the content of all packs (`5x70ml` is 350 ml), note `multipack_total`. `multipack` as a problem now means only: the name does not say what is in the packs | Show `statedSize` as written beside the pack size |
| **A size anywhere in the name** is read; `size_guessed` is gone; several sizes and none first: the problem `size_ambiguous` | Labels for the new problem; remove the old ones |
| **Ounces, pounds and fluid ounces** are converted (1 oz = 28.3495 g, 1 lb = 453.592 g, 1 fl oz = 29.5735 ml, whole grams and millilitres), note `size_converted`; `size_unit_unsupported` is gone | Show the note with `statedSize` |
| **The lists of an upload.** `GET /v1/admin/supply/tasks` (`kind`, `importId`, `status`, `q`) and `PATCH /v1/admin/supply/tasks/{id}` with `{ status }`: the new products, the products back in stock (`kind=back_in_stock`), the missing products and the missing buying prices of each upload, `pending` until the admin marks them `completed`; `counts` and `byKind`. `GET /v1/admin/supply/imports` answers `tasks { pending, completed }` per upload; taking an upload back removes its entries (`tasksRemoved`). `404 SUPPLY_TASK_NOT_FOUND` | The Pending / Completed control of "Supplier Price Changes" on these four lists, per upload, with the counts; the price changes of the upload (`GET /v1/admin/supply/price-changes?importId=`) as the fifth |
| `GET /v1/admin/supply/items` takes `inStock=true`, a line has `statedSize`, `soldByPiece`, `inStock`; `GET /v1/admin/supply/items/counts` answers `reviewInStock` | The review list shows the lines in stock first, or only them |

Brief: [admin-panel-supplier-import-tabs-2027-01-02.md](../integration/prompts/admin-panel-supplier-import-tabs-2027-01-02.md). Nothing changes for the retail website: no store answer has anything of this.
