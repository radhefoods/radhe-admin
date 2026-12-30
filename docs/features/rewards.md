# Points & Rewards

**Status:** Implemented
**API reference:** section 30 of [`api/admin-api-reference.md`](../api/admin-api-reference.md) · backend rules: [`reference/backend/rewards.md`](../reference/backend/rewards.md)

The loyalty program of the retail shop, by the rules of 30 December 2026: customers collect coins for paid orders, the sign-up, referrals and published reviews, and redeem them at checkout, 100 coins for one euro. The coins of an order are a percentage of what the customer paid, are credited with the payment, can be redeemed 15 days later and expire after a validity period. The value of a coin and the 15 days are fixed in the API. An admin sets every rule of the program, sees how many coins are out, reads the accounts and the ledger, and adds or takes coins by hand. The arithmetic is the API's and is explained in [discounts and rewards](../business-logic/discounts-and-rewards.md). The reasons for the layout are in [`DECISIONS.md`](../../DECISIONS.md) ("Points and rewards (2 November 2026)").

## Pages

| Address | Page file | View | What it shows |
| ------- | --------- | ---- | ------------- |
| `/rewards` | `src/app/(panel)/rewards/page.tsx` | `RewardsView` | One page with four tabs kept in the address (`?tab=`): Overview, Settings, Accounts, Ledger. |
| `/rewards/accounts/[customerId]` | `src/app/(panel)/rewards/accounts/[customerId]/page.tsx` | `RewardAccountView` | The coins of one customer: available and pending coins, the coins by credit, latest movements, "Adjust coins". |

The addresses are `routes.rewards` and `routes.rewardAccount(customerId)` in `src/lib/routes.ts`. "Points & Rewards" is a group of its own in `src/components/shell/nav.ts`.

Coins also appear in two other places:

- the **customer page** has a Coins tab that renders the same `AccountDetail` (see [customers](customers.md));
- the **order page** shows the coins redeemed on the order (see below and [orders](orders.md)).

## Permissions

| Permission | Allows |
| ---------- | ------ |
| `rewards.read` | Both pages, the four tabs, the Coins tab of a customer. |
| `rewards.manage` | "Save the rules" on the Settings tab; "Adjust coins". |
| `customers.read` | The button "The customer" on the account page. |

Both pages are wrapped in `RequirePermission permission="rewards.read"`. Without `rewards.manage` the settings form cannot be saved and "Adjust coins" stays visible, disabled, with a hint. The coins on an order need no rewards permission: they are part of the order. See [`security/permissions.md`](../security/permissions.md).

## What an admin can do

### Overview

`OverviewTab` shows the numbers of `GET /rewards/summary`:

- **Accounts:** the number of accounts, how many have a balance (with the share in percent, computed in the panel), coins outstanding (spendable now), pending coins (`coinsPending`: credited, not redeemable yet), coins reserved (held by unpaid orders).
- **The last 30 days:** earned, redeemed, returned, taken back, adjusted by hand (net, signed), expired, and how many orders were paid partly with coins.

### Settings

`SettingsTab` is one form for the whole settings document. Saving sends the whole document (`PUT /rewards/settings`), because the API replaces it, with two exceptions: `redemption.percentPerCoin` and `expiry.inactivityMonths` are not read by the API any more and are not sent (`RewardsSettingsInput`); the API keeps what it has stored. The reward of an order is sent as `earning.order.percent`, never as `coinsPerEuro`. The fields of a rule are disabled while its switch is off. An empty minimum or cap is sent as `null` (off).

| Group | Fields |
| ----- | ------ |
| The program | On or off. Off: nothing is earned or redeemed; balances stay. |
| Earning | "Paid orders earn coins" (switch) with "Reward percentage" and a live example ("50 %: a payment of €100.00 earns 50 coins"); sign-up (switch, coins); referral inviter and invited person (each a switch and coins); published review (switch, coins); campaign (switch, multiplier, name, start, end). |
| Redemption | Switch; the fixed line "100 coins = €1.00" with "Coins of an order can be redeemed 15 days after the payment." (no field: the API fixes both); minimum coins, minimum reward value, minimum goods value; maximum coins per order, maximum discount per order; whether coins combine with discount codes. |
| Expiry | "Coins expire" (switch); "Validity period (days)", with the hint that a change applies to future orders only. |

The campaign row says whether the saved campaign runs now, is scheduled, is over or runs without an end (`campaignState`). When the API refuses the campaign period (`REWARDS_SETTINGS_INVALID`), the message lands on the end field.

### Accounts

`AccountsTab` lists the accounts (`GET /rewards/accounts`) with customer, available, pending, reserved, earned, redeemed and last activity. It filters by balance (with coins, without coins) and sorts by creation, by available coins or by last activity. A row opens the account page. The list is paged by cursor (50 per request) with "Load more"; the API has no count for accounts.

### An account and "Adjust coins"

`AccountDetail` (the account page and the Coins tab of a customer) shows five figures: available (with its value, `availableAmount`), pending (with its value, `pendingAmount`, and the day the next pending coins can be redeemed, `nextAvailableAt`), reserved, earned in all, redeemed in all. When the exact balance is below zero the "Available" tile turns red and says that coins were taken back and must be earned off. Below the figures stand the last movement and, when coins are going to expire, "{expiringCoins} coins expire on {date}" (`expiringCoins`, `expiresAt`: the next day on which coins expire and how many do that day).

The table **Coins by credit** lists `coins[]` as the API orders it (the pending credits first, then the available ones by the day they expire): the credit (its type, with the order number for the coins of an order, and the day it was credited), the coins left with their value, "Redeemable from" (the day for pending coins, "Now" otherwise) and "Valid until" (the day, or "No expiry"). Coins from before 30 December 2026 come as one entry without a type and dates and read "Earlier coins". The table is left out while the account has no coins.

The history lists the latest 50 movements; "In the ledger" opens the full ledger narrowed to this customer.

"Adjust coins" (`AdjustDialog`):

1. choose "Add coins" or "Take coins away";
2. type a whole number of coins (1 to 1,000,000);
3. choose the reason the API records (Goodwill, Correction, Misuse, Other);
4. optionally add a note (at most 500 characters).

The dialog restates the balance now and after. The panel sends the coins signed (negative when taking away). The answer carries the account as it is now; the new row is put at the top of the history at once.

### Ledger

`LedgerTab` lists every movement (`GET /rewards/transactions`): date, customer, type, signed coins (green when they arrive, red when they leave), coins left, state, order, reference, admin. "Coins left" is filled on a row that gave coins (`remaining` is not `null`): what is left of that credit, with "Pending until {date}" while `pending` is set and "Expires {date}" when it has an `expiresAt`. Other rows, and credits from before 30 December 2026, show a dash. The cards of the phone layout carry the same line. It filters by type, finds the movements of an order by its number (typed as `RF-1084`, `1084` or `#1084`) and accepts `?customerId=`, shown as "Movements of …". Sorts: newest first, oldest first, by type. Paged by cursor (50 per request) with a total from `GET /rewards/transactions/count`.

| Type (`REWARD_TYPE_LABEL`) | Label |
| -------------------------- | ----- |
| `order` | Order paid |
| `welcome` | Welcome |
| `referral_inviter` | Friend invited |
| `referral_invitee` | Invited by a friend |
| `review` | Review published |
| `redeem` | Redeemed |
| `redeem_return` | Returned |
| `reversal` | Taken back |
| `adjustment` | Adjusted by hand |
| `expiry` | Expired |

### Coins on an order

On the order page (`RewardsBlock` and `TotalsBlock` in `src/features/orders/order-items.tsx`), an order with `rewards` shows "Coins redeemed" with the number of coins, the amount taken off, what a coin was worth and a state badge ("Waiting for payment", "Spent", "Given back unpaid"). Each line shows its share under the line total ("−€0.30 coins"), and both totals blocks carry a row "Coins redeemed". An order without coins shows nothing about them. What a coin was worth reads "100 coins = €1.00" when the order has `rewards.centsPerCoin` (every order since 30 December 2026), "0.01 % per coin" from `rewards.percentPerCoin` on an older order, and nothing when both are `null`.

## Rules and calculations

Checked in the panel before sending (`settings-schema.ts`, `REWARDS_RULES`):

| Field | Limit |
| ----- | ----- |
| Reward percentage | 0 to 100,000, up to two decimals. |
| Coins of a rule, minimum coins, maximum coins per order | Whole numbers, 0 to 1,000,000. |
| Campaign multiplier | 1 to 10, up to two decimals. |
| Campaign name | At most 80 characters. |
| Campaign period | German date and time (Europe/Berlin), sent as instants; the end must be after the start. |
| Minimum reward value, minimum goods value, maximum discount | Euros, sent as whole cents, at most 10,000,000 cents. |
| Validity period (days) | Whole days, 1 to 3,650. |
| Adjustment | A whole number from 1 to 1,000,000, sent signed; note at most 500 characters (the panel's bound). |

Decimals may be typed with a point or a comma.

The only thing the panel calculates is the **live example** next to the reward percentage (`earningExample`): a payment of €100.00 earns `round(10000 × percent / 10000)` coins, the API's own formula (`coins = round(paid × percent / 100 / 100)` with `paid` in cents). While the field holds no number the example is shown for 50 %. It is an illustration: it ignores a running campaign, and the API decides what an order earns. The line "100 coins = €1.00" is not calculated from a setting: the value is fixed in the API (`coinValueText`; on an order it is built from `rewards.centsPerCoin`). Everything else (earning, redeeming, giving back, taking back, expiry, the balances) is decided by the API; see [discounts and rewards](../business-logic/discounts-and-rewards.md).

## API calls

| Call | Used for | Endpoint function |
| ---- | -------- | ----------------- |
| `GET /v1/admin/rewards/settings` | The Settings tab | `api.rewards.getSettings` |
| `PUT /v1/admin/rewards/settings` | Save the rules | `api.rewards.putSettings` |
| `GET /v1/admin/rewards/summary` | The Overview tab | `api.rewards.summary` |
| `GET /v1/admin/rewards/accounts` | The Accounts tab | `api.rewards.accounts` |
| `GET /v1/admin/rewards/accounts/{customerId}` | The account page, the Coins tab of a customer | `api.rewards.account` |
| `POST /v1/admin/rewards/accounts/{customerId}/adjust` | Adjust coins | `api.rewards.adjust` |
| `GET /v1/admin/rewards/transactions`, `…/count` | The Ledger tab | `api.rewards.transactions`, `transactionCount` |

The functions are in `src/lib/api/endpoints/rewards.ts`. Query keys: `queryKeys.rewards.settings`, `summary`, `accounts(query)`, `account(customerId)`, `transactions(query)`, `transactionCount(query)`.

- Saving the rules puts the answer in the cache and reloads the summary.
- An adjustment reloads everything under `rewards` (`invalidation.rewards`).
- Everything under `rewards` is also reloaded after a change to an order, a payment, a return, a problem report (`loyalty` in `invalidation`) or a review (`invalidation.review`), because those move coins.

Errors: `VALIDATION_FAILED` lands on the named field of the settings form, whose field names mirror the document; `REWARDS_SETTINGS_INVALID` on the campaign end; `REWARDS_AMOUNT_INVALID` in the adjust dialog; `CUSTOMER_NOT_FOUND` on the account page reads "This customer does not exist".

## Source files

| File | Role |
| ---- | ---- |
| `src/features/rewards/rewards-view.tsx` | The page with its four tabs. |
| `src/features/rewards/overview-tab.tsx` | The summary. |
| `src/features/rewards/settings-tab.tsx`, `settings-schema.ts` | The rules form, its validation, `toSettings`. |
| `src/features/rewards/accounts-tab.tsx`, `account-columns.tsx` | The account list. |
| `src/features/rewards/reward-account-view.tsx`, `account-detail.tsx` | The account page and the block shared with the customer page. |
| `src/features/rewards/adjust-dialog.tsx` | "Adjust coins". |
| `src/features/rewards/ledger-tab.tsx`, `transaction-columns.tsx` | The ledger. |
| `src/features/rewards/rules.ts`, `rules.test.ts` | Labels, how coins are written, `earningExample`, `coinValueText`, `campaignState`. |
| `src/features/rewards/queries.ts` | Reads and the two writes. |
| `src/features/orders/order-items.tsx` | The coins on an order. |
| `src/lib/api/endpoints/rewards.ts`, `src/lib/api/types/rewards.ts` | Endpoint functions, types, `REWARDS_RULES`. |
| `src/features/rewards/rewards-flows.test.tsx` | Component tests, including the customer and the order page. |
| `e2e/rewards.spec.ts` | Browser tests. |
| `mocks/modules/rewards.ts` | The mock API. |

## Not built, limits and known gaps

- No tiers or levels, no vouchers, no gift of coins between customers: the API has coins and one set of rules only.
- The account list cannot be searched by name or email and has no total; the API filters by `customerId` and `withBalance` and offers no count for accounts.
- The account page shows the latest 50 movements only; older ones are in the ledger.
- No export of the ledger or the accounts.
- The expiry and the end of the 15 pending days run in the API (when an account is read, and a daily job); the panel only sets the rule and shows the dates the API answers.
- In the account list, `available` and `pending` are as of the last time the API read the account or ran its daily job; opening an account brings it up to date.
- A credit of `coins[]` carries the order number, not the order id, so the table names the order without a link to it. The history below links it.
- The mock API (`mocks/modules/rewards.ts`) is simpler than the API in three points: it keeps no coins from before 30 December 2026, it takes the rules of an order at its payment and not when it was placed, and coins that come back from an order expire by the validity of that day.
