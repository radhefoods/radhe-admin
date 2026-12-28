# Customers

**Status:** Implemented
**API reference:** section 4 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/customer-accounts.md`](../reference/backend/customer-accounts.md) (sections 2, 3 and 10)

Everyone who has an account in the retail shop or ordered as a guest. An admin looks a customer up, reads the profile, the opt-ins, the addresses, the orders, the referrals, the reviews and the coins, and blocks or unblocks the account. Customers keep their own details in the shop: nothing else about a customer can be edited here. The reasons are in [`DECISIONS.md`](../../DECISIONS.md) ("Guests, closed accounts, referrals, reviews and problem reports (1 November 2026)").

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/customers` | `src/app/(panel)/customers/page.tsx` | `CustomersView` | The customers, newest first, with search, status and kind filters, sort and "load more". |
| `/customers/[id]` | `src/app/(panel)/customers/[id]/page.tsx` | `CustomerView` | One customer: tabs with records on the left, profile, communication and addresses on the right, block or unblock. |

The addresses are `routes.customers` and `routes.customer(id)` in `src/lib/routes.ts`. "Customers" is the first entry of the "Customers" group in `src/components/shell/nav.ts`.

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `customers.read` | The list, the customer page, the Referrals tab. |
| `customers.manage` | "Block the account" and "Unblock the account". |
| `orders.read` | The Orders tab; the links to the orders, returns and problem reports of the customer. |
| `payments.read` | The link to the invoices of the customer. |
| `reviews.read` | The Reviews tab. |
| `rewards.read` | The Coins tab. |
| `rewards.manage` | "Adjust coins" on the Coins tab. |
| `notifications.read` | The link to the messages of the customer. |

Both pages are wrapped in `RequirePermission permission="customers.read"`. Without `customers.manage` the block button stays visible, disabled, with a hint. A tab or a link the role does not include is not rendered; the query of the Orders tab is not sent without `orders.read`. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Find a customer

The search looks at the name, the email and the phone: every word typed must begin a word of the customer (the API's `q`). The list filters by status (Active, Blocked, Deleted account) and by kind (registered, guest) and sorts by date, email or status. The filters live in the address. The API pages customers by cursor and gives no total with the page, so the list grows with "Load more" (50 per request) and the total comes from a second request (`GET /customers/count`).

An older link may still carry `?email=` (the beginning of an email address, at least two characters); it is used only while the search field is empty.

Columns: customer (name, or the email when no name was given), status, kind, language, what the customer opted in to (News, WhatsApp), customer since, last sign-in.

### Read a customer

The header shows the name, the status and the kind. Below it, "Everything of this customer" links to the lists of orders, invoices, returns, problem reports and messages filtered by this customer, each only with its permission. Since 2026-12-28 "Chatbot conversations" leads to the customer's conversations with the AI assistant (`chatbot.read`, [AI chatbot](ai-chatbot.md)).

| Tab | Needs | Shows |
| --- | ----- | ----- |
| Orders | `orders.read` | The newest five orders (`NEWEST_ORDERS`) with a link to all of them. |
| Referrals | `customers.read` | Whom this customer invited, with "load more" and a link to the referral list. See [referrals](referrals.md). |
| Reviews | `reviews.read` | The reviews this customer wrote, with a link to the review list. See [reviews](reviews.md). |
| Coins | `rewards.read` | The balance and the latest 50 movements, with "Adjust coins". See [rewards](rewards.md). |

The tab is kept in the address (`?tab=`). The right column shows its cards:

- **Profile:** name, phone, email (with a copy button), kind, language, when the email was verified, customer since, last sign-in, the referral code, and who referred this customer (a link to that customer).
- **Communication:** the news opt-in and the WhatsApp opt-in with the time they were given, the time of a news opt-out, the WhatsApp number.
- **Newsletter consent records** (since 2026-12-26, `CustomerConsentRecords` in `src/features/newsletter/consent-records.tsx`): the proof of every yes the customer gave to news, each with its status, where, the proof, when it was given, and when and how it was withdrawn; pressing one opens the whole record. Read only. The card is asked and drawn only with `notifications.read`, and stays on the page of a closed account. See [newsletter](newsletter.md).
- **Emails:** the five newest emails an admin wrote to the customer with the [email composer](email-composer.md), each with its date and delivery badge, a link to all of them, and "Write email", which starts a draft to the customer (`notifications.manage`; not for a closed account). The card is not drawn without `notifications.read`.
- **Addresses:** every saved address, the default one marked.

### Block and unblock

"Block the account" opens a confirmation that says what blocking does: the customer is signed out everywhere and can neither sign in nor check out until the account is unblocked. An optional reason (at most 500 characters) is stored with the block and shown to the team on this page; the customer does not see it. The panel sends `PATCH /customers/{id}/status` with `status: "blocked"` and the reason only when one was typed (`toStatusInput`).

A blocked account shows a red notice with the time and the reason, and the button reads "Unblock the account". Unblocking confirms with the account and the time of the block and sends `status: "active"`.

### Guests

A guest ordered with an email and an address, without an account (`kind: "guest"`). Guests appear in the same list with a "Guest" badge and can be filtered by kind. The profile says that signing up with the same email turns the record into the account. For a guest the page reads "Guests do not sign in", "Not needed for a guest" (email verification) and "Guests cannot refer". A guest can be blocked like any account.

### Closed accounts

A customer who closed the account has `status: "deleted"` and no personal fields. The helpers `personName` and `isDeletedAccount` (`src/lib/format/names.ts`) make every place in the panel read "Deleted account". On the customer page:

- a notice says when the account was closed and that nothing can be changed any more;
- the three cards are replaced by one card "Account" with the kind, the language, customer since, the closing date and who referred the customer;
- there is no block button and no status dialog (the API would answer `409 CUSTOMER_DELETED`);
- the tabs stay, because orders and documents still point at the record. The empty states of Referrals and Reviews say that these records of a closed account are deleted.

## Rules and calculations

- The block reason is optional, trimmed, at most 500 characters (`BLOCK_REASON_MAX`); it is sent only when blocking.
- The panel computes nothing about a customer. Status, kind, opt-ins and dates are shown as the API returns them. Times are German time (Europe/Berlin).
- What blocking and closing do in the shop is decided by the API (backend specification, sections 3 and 10).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/customers` | The list, by cursor | `api.customers.list` |
| `GET /v1/admin/customers/count` | The total under the list | `api.customers.count` |
| `GET /v1/admin/customers/{id}` | The customer page | `api.customers.get` |
| `PATCH /v1/admin/customers/{id}/status` | Block, unblock | `api.customers.setStatus` |
| `GET /v1/admin/orders?customerId=&limit=5` | The Orders tab | `api.orders.list` |
| `GET /v1/admin/referrals?referrerId=` | The Referrals tab | `api.referrals.list` |
| `GET /v1/admin/reviews?customerId=` | The Reviews tab | `api.reviews.list` |
| `GET /v1/admin/rewards/accounts/{customerId}` | The Coins tab | `api.rewards.account` |
| `GET /v1/admin/emails?customerId=&status=sent&limit=5` | The card "Emails" | `api.emails.list` |
| `GET /v1/admin/newsletter/consents?customerId=` | The card "Newsletter consent records" | `api.newsletter.consents` |
| `POST /v1/admin/emails` | "Write email" (`to: [{ customerId }]`) | `api.emails.create` |

The customer functions are in `src/lib/api/endpoints/shop.ts` (`customersApi`). Query keys: `queryKeys.customers.list`, `count` and `detail`. Blocking and unblocking invalidate everything under `customers` (`useSetCustomerStatus`). A refusal of the status change is shown in the dialog with the sentence of `src/lib/api/error-text.ts`; `CUSTOMER_NOT_FOUND` on the page reads "This customer does not exist".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/customers/customers-view.tsx` | The list; `OptIn`. |
| `src/features/customers/customer-view.tsx` | The customer page with its tabs and cards. |
| `src/features/customers/customer-status-dialog.tsx` | The block and unblock confirmations. |
| `src/features/emails/customer-emails.tsx` | The card "Emails" ([email composer](email-composer.md)). |
| `src/features/customers/schemas.ts` | `BLOCK_REASON_MAX`, `toStatusInput`. |
| `src/features/customers/queries.ts` | Reads and the status change. |
| `src/components/domain/customer.tsx` | `KindBadge`, `CustomerCell`, `CustomerName`, `customerOf`: how a customer is named everywhere. |
| `src/lib/api/endpoints/shop.ts`, `src/lib/api/types/customers.ts` | Endpoint functions and types. |
| `src/features/customers/customer-flows.test.tsx`, `customer-accounts.test.tsx`, `schemas.test.ts` | Component and unit tests. |
| `e2e/accounts.spec.ts` | Browser tests (the closed account). |
| `mocks/modules/shop.ts` | The mock API for customers. |

## Not built, limits and known gaps

- Customer details (name, email, phone, addresses, opt-ins, password) cannot be edited, and a customer cannot be created, deleted or merged in the panel. The API offers only the status change.
- The wishlists of a customer are not shown. The backend specification describes several wishlists per customer (section 6), but only for the shop: the admin API has no wishlist endpoint, and the panel has no code for them.
- Back-in-stock notifications do not exist in the panel or in the admin API reference.
- A closed account cannot be restored; the API has no undo.
- The panel sends `kind` to `GET /customers/count`, which the API reference does not list among its parameters. It is an open question for the backend, recorded under "Open items" in [`DECISIONS.md`](../../DECISIONS.md).
- `CustomerFilters` in `src/features/customers/queries.ts` does not name `kind`, although the list passes it and it reaches the API.
- `blockReasonSchema` in `src/features/customers/schemas.ts` is used only by its test; the dialog limits the reason with the `maxLength` of the field.
