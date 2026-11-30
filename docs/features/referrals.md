# Referrals

**Status:** Implemented
**API reference:** section 27 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/customer-accounts.md`](../reference/backend/customer-accounts.md) (section 7) and [`reference/backend/rewards.md`](../reference/backend/rewards.md) (referral coins)

Customers of the retail shop invite others with a code and a link. This page is a read-only list of the referrals the API recorded: who invited whom, when the invited person signed up, and whether the referral counts. An admin uses it to answer questions about an invitation and to see why a referral did or did not earn coins. Nothing can be changed here; the API offers a list and a count only. What a referral earns is set under [Points & Rewards](rewards.md).

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/referrals` | `src/app/(panel)/referrals/page.tsx` | `ReferralsView` | Every referral, newest first, with a status filter, sort and "load more". |

The address is `routes.referrals` in `src/lib/routes.ts`. "Referrals" is an entry of the "Customers" group in `src/components/shell/nav.ts`. The same columns appear on the Referrals tab of a customer (see [customers](customers.md)).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `customers.read` | The page and the tab on the customer page. |

There is no permission of its own for referrals, and no write. The page is wrapped in `RequirePermission permission="customers.read"`. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

1. **Read the list.** Columns: the inviter, the invited person (both link to their customer page; a closed account reads "Deleted account"), the code used, the status, when the invited person signed up, and the qualifying order with the time it qualified. A void referral shows its reason under the status.
2. **Filter and sort.** By status (registered, qualified, void), and sorted newest first, oldest first or by status. The filters live in the address.
3. **Narrow to one customer.** The address accepts `?referrerId=` and `?referredId=`. The customer page links here with `referrerId` set ("In the referral list"). The page has no control that shows or changes this narrowing; "Clear the filters" removes it.
4. **Open the qualifying order.** The order number links to the order.

The list is paged by cursor (50 per request) with "Load more"; the total comes from `GET /referrals/count`.

## Rules and calculations

The panel calculates nothing. The statuses are the API's:

| Status | Meaning |
| ------ | ------- |
| `registered` | The invited person signed up with the code. |
| `qualified` | Their first delivered order stands with nothing to refund. The referral names that order. |
| `void` | All the goods of that order were credited later (`voidReason: "refunded"`). |

The full rule, and how coins follow from it, is in [discounts and rewards](../business-logic/discounts-and-rewards.md#referral-qualification).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/referrals` | The list and the customer tab | `api.referrals.list` |
| `GET /v1/admin/referrals/count` | The total under the list | `api.referrals.count` |

The functions are in `src/lib/api/endpoints/accounts.ts` (`referralsApi`). Query keys: `queryKeys.referrals.list(query)` and `queryKeys.referrals.count(query)`. The feature has no write of its own. The referral lists are loaded again after anything that changes an order, a payment, a return or a problem report (`loyalty` in `invalidation` of `src/lib/api/query-keys.ts`), because a delivery makes a referral count and a credit may void it.

## Source files

| File | Role |
| ---- | ---- |
| `src/features/referrals/referrals-view.tsx` | The page. |
| `src/features/referrals/referral-columns.tsx` | `referralColumns` (shared with the customer page) and `ReferralCard` for phones. |
| `src/features/referrals/queries.ts` | `useReferrals`, `useReferralCount`. |
| `src/lib/api/endpoints/accounts.ts`, `src/lib/api/types/referrals.ts` | Endpoint functions and types. |
| `src/features/referrals/referral-flows.test.tsx` | Component tests. |
| `src/features/customers/customer-accounts.test.tsx` | Tests of the Referrals tab. |
| `mocks/modules/accounts.ts` | The mock API. |

## Not built, limits and known gaps

- No page per referral and no action: a referral cannot be created, voided or qualified by hand. The API offers none of it.
- No search by code, name or email; the API filters by status and by the two customer ids only.
- The coins of a referral are not shown on the referral row. They are rows of the coin ledger (types "Friend invited" and "Invited by a friend") under [Points & Rewards](rewards.md).
- The API reference (section 27) and the backend specification (section 7) still say that rewards for referrals are not built, while section 30 and `reference/backend/rewards.md` describe referral coins. The copies are not edited here; the code follows section 30.
