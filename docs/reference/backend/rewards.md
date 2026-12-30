# Points and rewards (loyalty coins)

The loyalty program of the retail shop. Customers collect **coins** for paid orders, the sign-up, referrals and published reviews, and redeem them in the cart: **100 coins are one euro**. The coins of an order are credited with its payment, can be redeemed 15 days later and expire after a validity period. The admin sets the rules in the panel; nothing is in the code but the defaults, the value of a coin and the 15 days.

| | |
| --- | --- |
| **Status** | Implemented. The program is **off** until the admin switches it on |
| **Since** | 2026-11-02; the rules of 2026-12-30 (the owner's specification): a fixed value of a coin, coins with the payment on what was paid, 15 days pending, a validity per credit, the coins in the order confirmation |
| **Code** | `src/modules/rewards`; the arithmetic in `src/modules/rewards/reward-rules.ts` |
| **Collections** | `rewardAccounts`, `rewardTransactions`; the rules in the setting `rewards` |
| **Permissions** | `rewards.read`, `rewards.manage` |
| **Admin panel** | Built for the rules of 2026-11-02; the rules of 2026-12-30 open (section 9) |
| **Retail website** | Built for the rules of 2026-11-02; the rules of 2026-12-30 open (section 8) |
| **Tests** | `test/rewards.e2e-spec.ts`, `src/modules/rewards/reward-rules.spec.ts` |

## 1. How it works

```text
Shop                                       API                                              Admin panel
────                                       ───                                              ───────────
                                                                                            PUT /v1/admin/rewards/settings   the rules
sign-up verified ─────────────────────────► welcome coins (once per email)
GET /v1/store/me/rewards ─────────────────► available and pending coins, their value, the dates, the rules
GET /v1/store/cart ───────────────────────► the bill says rewards.available / maxCoins / maxAmount / earn
PUT /v1/store/checkout/rewards {coins?} ──► the coins are priced into the bill, kept with the cart
POST /v1/store/checkout ──────────────────► the order is made; the coins are RESERVED (balance − coins)
   payment succeeds (Stripe webhook) ─────► the coins are SPENT; the order EARNS coins on what was paid,
                                            PENDING for 15 days; the confirmation email says so
   payment never comes, order given up ───► the coins are RELEASED (balance + coins)
   15 days after the payment ─────────────► the pending coins can be REDEEMED
   an amount refunded (return, report,    ► the coins spent on it come back; the coins the order earned
   correction, cancellation)                shrink to what is still paid (a full refund takes all)
   referral qualifies / review published ─► coins for the inviter (and invitee) / the reviewer
   the validity of a credit runs out ─────► its coins EXPIRE (when the account is read, and the daily job)
```

- **Nothing is counted before the payment.** An order earns with its payment, never before, and never twice.
- **Every movement is one row of a ledger with a key**, written once. The account document is the sum, changed in the same database transaction. A webhook that arrives twice, an admin who clicks twice, a job that runs twice: the key is taken, nothing happens again.
- **A coin has a fixed value**: 1 cent, 100 coins for one euro, whatever the order it is redeemed on (since 2026-12-30; before, a percentage of the goods).
- **Coins are available or pending.** Pending coins were credited and cannot be redeemed yet: the coins of an order wait 15 days after its payment. Only available coins can be redeemed.
- **Every credit has its own dates.** A row of the ledger that gives coins says from when they can be redeemed, until when, and how many of them are left (a *lot*). Coins are spent from the lot that expires first.
- **Guests have no coins.** They earn nothing and cannot redeem; a guest who registers later starts at the welcome coins.
- **Old orders and old coins are untouched** (section 3, "Before 2026-12-30").
- **Switching the program off** (`enabled: false`) stops earning and redeeming at once; balances stay and are shown. The dates of coins that were credited run on.

## 2. The owner's decisions

| Question | Decision |
| --- | --- |
| What an order earns | A **percentage of what the customer paid** (`earning.order.percent`), configurable: 100 % gives 100 coins for a payment of 100 euros, 50 % gives 50, any other percentage its share. The total of the order counts, delivery included, after the discount code and the coins redeemed; rounded to the nearest coin. (2026-12-30; before: coins per euro of the goods, delivery excluded.) |
| When order coins arrive | **With the successful payment**, at once. (2026-12-30; before: at delivery.) |
| When they can be redeemed | **15 days after the payment.** Until then they are shown as pending. The 15 days are in the code (`PENDING_DAYS`), no setting. |
| What a coin is worth | **100 coins = 1.00 euro**, fixed (`CENTS_PER_COIN`), no setting. (2026-12-30; before: a percentage of the goods per coin.) |
| Expiry | The admin sets a **validity period** in days (`expiry.validityDays`) and whether coins expire at all (`expiry.enabled`). The expiry date of coins is the day they are credited plus the validity that was set **when their order was placed**. A change of the period reaches later orders only: orders that were placed and coins that were credited keep their dates. (2026-12-30; before: a whole balance expired after N months without a movement.) |
| Refunds | A full refund takes back all the coins the order earned, a partial one its share: the coins are counted again on what is still paid, **at the reward the order was placed with**, and the difference is taken back. |
| Welcome, referral and review coins | Unchanged: welcome coins with the verified sign-up, once per email address; referral coins when the invited person's first order is delivered (inviter, and the invitee when switched on); review coins when the admin publishes the review. They can be redeemed **at once**, and expire after the validity period that is set on the day they are credited (the owner's answer of 2026-12-30). The same holds for coins the admin gives by hand. |
| The email | The order confirmation says the coins the order earned, from when they can be redeemed, until when, and the coins the customer can redeem now with their value (the owner's answer of 2026-12-30: inside the confirmation, no email of its own). |
| Minimums and caps | Optional minimum coins, minimum reward value, minimum goods value; maximum coins per order, maximum euro discount; whether coins combine with discount codes. All from the panel, unchanged. |
| Defaults in the code | Program **off**; a reward of 100 % (one coin per euro paid); at most 5 € per order; inviter 100; coins do not expire, and 365 days when the expiry is switched on; everything else set by the admin. |

## 3. The arithmetic

All amounts are cents, VAT included; coins are whole numbers. The pure functions live in `src/modules/rewards/reward-rules.ts` and are unit-tested.

**Redeeming.** `discount = coins × 1 cent`: 250 coins take 2.50 euros off, on any order. The customer asks for a number of coins, or for "as many as allowed"; the backend then:

1. refuses when the program or redeeming is off, the customer has no coins to redeem (pending coins do not count), a code is applied and coins do not combine, the goods are below `minOrderValue`, or the balance is below `minCoins`;
2. finds the **most coins** the bill allows: the available balance, `maxCoinsPerOrder`, `maxDiscount`, and never more than the goods are worth after the discount code;
3. takes the requested count, capped at that most; refuses `too_small` when nothing can be taken off, `below_min_value` when it is below `minRedeemValue`, `insufficient` when more was asked than the customer can redeem.

The discount is **spread over the lines in proportion to their value** (same rule as the discount code: the cents that rounding leaves go to the lines with the largest remainders), so the VAT of every line is computed on what is really paid, as German VAT law requires for a reduction granted by the seller. The delivery fee is never reduced. Free delivery counts the goods after the code and the coins.

**Earning.** `coins = round(paid × rate / 100)`, where `paid` is the total of the order (the goods after the discount code and the coins redeemed, plus the delivery fee) and `rate` the coins per euro: the reward percentage divided by 100, times the campaign multiplier while a campaign is active. A payment of 100.00 euros at 50 % earns 50 coins; 22.37 euros at 100 % earn 22.

**The rules of an order are fixed when it is placed.** The order keeps `coinTerms { rate, pendingDays, validityDays }`: the reward, the days until its coins can be redeemed and the validity of its coins, as the settings said at that moment. The payment credits the coins by these terms, and every later correction counts by them. A change of the settings reaches orders placed afterwards.

**The dates of a credit.**

| Coins | Can be redeemed | Expire |
| --- | --- | --- |
| Of an order | 15 days after the payment (`availableAt`); pending until then | The day they are credited plus `coinTerms.validityDays`; never when the order was placed while coins did not expire |
| Welcome, referral, review, given by hand | At once | The day they are credited plus the validity of that day; never while coins do not expire |
| Coins that come back from an order they were spent on (`redeem_return`) | At once | The latest day the spent coins would have expired; for good when coins without an expiry were among them; the validity of today when that day has passed, so a refund never takes away coins that were spent in time |

**Which coins are spent.** Available coins only, and of those the ones that expire first; coins without an expiry last. The `redeem` row keeps which credits the coins came from (`lots`). An order that is given up unpaid puts them back where they were; when the day of that credit has passed meanwhile, they expire with the next look at the account.

**What is due.** Pending coins whose day has come become available, and coins whose validity ran out expire with an `expiry` row per credit. Both happen when the account is read (the cart, the account page, the checkout, the panel) and in the daily job, so a date takes effect at its moment and not a day later.

**Refunds** (a return completed, a correction, a resolved problem report): the final totals change and the hook fires inside the same transaction.

- Coins redeemed: the share of the coin discount that belonged to the credited units is not used any more; `coinsBack = round(coins × unusedCents / amount)`, capped at what is still out, comes back as a `redeem_return` row. The credit note shows the coin share as a negative line, so the customer gets back exactly what was paid.
- Coins earned: `target = round(paidNow × rate)` with the `rate` of the order's credit; when it is below what the order earned so far, a `reversal` row takes the difference. A whole order refunded leaves a target of 0: all its coins go. The coins are taken from the credit of that order first, pending or not; when the customer spent them already, from the other available coins, those that expire first; what is still missing leaves the balance below zero. Such a balance shows as 0 and must be earned off: coins that arrive pay the debt first.

**Cancellation.** An unpaid order releases the reserved coins. A paid order that is cancelled returns all coins that were spent on it and not returned yet, and loses all coins it earned (`reversal` with the reference `cancel`).

**Before 2026-12-30.**

- An order placed before that day has no `coinTerms`. It earns as it was promised then: at its delivery, on the goods after the code and the coins (delivery excluded), at the rate of that moment. Its coins can be redeemed at once and are corrected on the goods, the way they were counted (the credit has no `basis`).
- An order placed since then that missed its coins at the payment (the credit failed) gets them at its delivery, by its terms.
- Coins that were credited before that day are no lots: they are part of the available balance, can be redeemed, and do not expire. They are spent after the coins that have an expiry. The earlier rule, a whole balance expiring after months without a movement (`expiry.inactivityMonths`), is not applied any more.
- An order placed before that day keeps `rewards.percentPerCoin`, the percentage its coins took off; an order since then has `rewards.centsPerCoin`.

## 4. Data model

**`rewardAccounts`** (one per customer, made on first use): `customerId` (unique), `available` (can be redeemed now; below zero after reversals), `pending` (credited, not redeemable yet), `reserved` (held by unpaid orders), `earned` (lifetime), `redeemed` (lifetime spent), `lastActivityAt`, `nextChangeAt` (the next moment at which coins become redeemable or expire; absent when nothing is due). Indexes: unique `customerId`, `(available, _id)`, `(lastActivityAt, _id)`, sparse `nextChangeAt`.

**`rewardTransactions`** (the ledger): `customerId`, `type`, signed `coins`, `state`, `key` (unique), `orderId`, `orderNumber`, `reference`, `rate`, `basis`, `reason`, `note`, `adminId`, `at`; on a row that gives coins (since 2026-12-30) `availableAt`, `pending`, `expiresAt` and `remaining`; on a `redeem` row `lots[] { id, coins, expiresAt }`. A row is written once; `state` of a `redeem` row, and `pending` and `remaining` of a credit, follow what happens later, each with a row of its own.

| `type` | Means | Key |
| --- | --- | --- |
| `welcome` | the verified sign-up | `welcome:<keyed hash of the email>` |
| `order` | a paid order (`basis: "paid"`); before 2026-12-30 a delivered one | `order:<orderId>` |
| `referral_inviter`, `referral_invitee` | a referral that qualified | `referral_inviter:<referralId>` |
| `review` | a published review | `review:<reviewId>` |
| `redeem` | coins spent on an order (negative); `state` `reserved` → `spent` or `released` | `redeem:<orderId>` |
| `redeem_return` | coins back after a refund or a cancellation | `redeem_return:<orderId>:<reference>:<time>`, `…:cancel` |
| `reversal` | coins taken back (an amount refunded, an order cancelled, a referral void, a review gone) | `reversal:order:<orderId>:<reference>:<time>`, `reversal:order:<orderId>:cancel`, `reversal:review:<id>`, … |
| `adjustment` | by hand, by the admin, with `reason` and `note` | `adjustment:<new id>` |
| `expiry` | the coins of one credit whose validity ran out; `reference` is the type of that credit | `expiry:<id of the credit>:<time>` (before 2026-12-30: a whole balance, `expiry:<customerId>:<time>`) |

**Orders:** `rewards { coins, amount, centsPerCoin, state: reserved | used | released }` when coins were redeemed (`percentPerCoin` in place of `centsPerCoin` on an order from before 2026-12-30); `coinTerms { rate, pendingDays, validityDays? }` on every order of a customer with an account since 2026-12-30; `items[].rewardAmount` (cents of the coin discount on the line); `totals.rewards` and `finalTotals.rewards`. **Carts:** `rewardCoins` (a number, or `null` for "as many as allowed") while chosen in the cart. **Invoices and credit notes:** one negative line "Coins redeemed (59)" / "Eingelöste Coins (59)" per VAT rate; `totals.rewards`; the PDF shows a "Coins redeemed" row under the discount.

**Settings** (`rewards` in the settings store, `RewardsSettings` in `src/modules/settings/settings.ts`):

```json
{
  "enabled": false,
  "earning": {
    "order": { "enabled": true, "coinsPerEuro": 1, "percent": 100 },
    "welcome": { "enabled": false, "coins": 0 },
    "referral": {
      "inviter": { "enabled": true, "coins": 100 },
      "invitee": { "enabled": false, "coins": 50 }
    },
    "review": { "enabled": false, "coins": 0 },
    "campaign": {
      "enabled": false,
      "multiplier": 2,
      "startsAt": null,
      "endsAt": null,
      "name": null
    }
  },
  "redemption": {
    "enabled": true,
    "percentPerCoin": 0.01,
    "minCoins": null,
    "minRedeemValue": null,
    "minOrderValue": null,
    "maxCoinsPerOrder": null,
    "maxDiscount": 500,
    "combinableWithDiscountCodes": true
  },
  "expiry": { "enabled": false, "inactivityMonths": 12, "validityDays": 365 }
}
```

| Field | Rule |
| --- | --- |
| `earning.order.percent` | The reward of an order in percent of what is paid, 0 to 100,000, up to two decimals. Answered always; worked out from `coinsPerEuro` and not stored on its own |
| `earning.order.coinsPerEuro` | The same as coins per euro paid (`percent / 100`), up to four decimals, 0 to 1000. What is stored. `PUT` takes either; `percent` counts when both are sent |
| `expiry.enabled`, `expiry.validityDays` | Whether coins expire, and after how many days from the day they are credited, 1 to 3650. A document saved before 2026-12-30 reads as 365 |
| `redemption.percentPerCoin`, `expiry.inactivityMonths` | **Not read any more.** Kept in the document, optional in `PUT`, so a panel that still sends them is not refused |
| `multiplier` | 1 to 10 |
| The rest | Cents up to 10,000,000; coins up to 1,000,000. `null` switches a minimum or a cap off |

## 5. Store API

<!-- docs:routes /v1/store/rewards /v1/store/me/rewards /v1/store/checkout/rewards -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| PUT | `/v1/store/checkout/rewards` | Customer | Redeem coins on the cart |
| DELETE | `/v1/store/checkout/rewards` | Customer | Take the coins off the cart |
| GET | `/v1/store/rewards/program` | Public | How coins are earned and what they are worth |
| GET | `/v1/store/me/rewards` | Customer | The coins of the customer: balance, totals, the rules |
| GET | `/v1/store/me/rewards/transactions` | Customer | The history of the coins, newest first |

<!-- docs:end -->

| Endpoint | Auth | Answer |
| --- | --- | --- |
| `GET /v1/store/rewards/program` | none | `{ program }`: the rules as the shop explains them (below). 60 calls per minute per IP |
| `GET /v1/store/me/rewards` | customer | `{ account, canRedeem, reason, program }` (below). `canRedeem` says whether redeeming is offered for this balance (`reason` ∈ `disabled`, `no_coins`, `below_min_coins`) |
| `GET /v1/store/me/rewards/transactions?page=&limit=` | customer | `{ items: [ { id, type, coins, state, orderNumber, reference, reason, availableAt, expiresAt, pending, at } ], page, limit, total, totalPages }`, newest first; coins of given-up orders left out. `availableAt`, `expiresAt` and `pending` are set on rows that gave coins |
| `GET /v1/store/cart` and every cart answer | customer | the bill with `lines[].rewardAmount`, `totals.rewards`, and `rewards { requested, coins, amount, applied, reason, maxCoins, maxAmount, available, availableAmount, earn }` (`null` for visitors and guests) |
| `PUT /v1/store/checkout/rewards` | customer | Body `{ coins? }`; without `coins`, as many as allowed. Answers the full bill with the coins applied, or `400 REWARDS_NOT_APPLICABLE` with `details.reason`. The choice stays with the cart until the order is paid or removed. 30 calls per minute |
| `DELETE /v1/store/checkout/rewards` | customer | the bill without the coins |
| `POST /v1/store/checkout`, `POST /v1/store/checkout/sessions` | customer | The request carries no coins: the coins of the cart are priced in and reserved. `409 REWARDS_NOT_APPLICABLE` when they stopped applying (the choice is dropped from the cart) |
| `POST /v1/store/auth/signup/verify` | none | also `rewards: { welcomeCoins }` |
| `GET /v1/store/me/overview` | customer | also `rewards: { enabled, available }` |
| `GET /v1/store/orders/{orderNumber}` | customer | also `rewards { coins, amount, centsPerCoin, percentPerCoin, state } \| null` (one of `centsPerCoin` and `percentPerCoin` is `null`), `items[].rewardAmount`, `totals.rewards`, `finalTotals.rewards` |

**`account` of `GET /v1/store/me/rewards`:**

```json
{
  "available": 41,
  "availableAmount": 41,
  "balance": 41,
  "pending": 22,
  "pendingAmount": 22,
  "reserved": 0,
  "earnedTotal": 122,
  "redeemedTotal": 59,
  "lastActivityAt": "2026-12-30T10:15:00.000Z",
  "nextAvailableAt": "2027-01-14T10:15:00.000Z",
  "expiresAt": "2027-11-02T09:00:00.000Z",
  "expiringCoins": 41,
  "coins": [
    { "id": "6772…", "type": "order", "orderNumber": "RF-1084", "coins": 22, "amount": 22, "creditedAt": "2026-12-30T10:15:00.000Z", "availableAt": "2027-01-14T10:15:00.000Z", "expiresAt": "2027-12-30T10:15:00.000Z", "state": "pending" },
    { "id": "6741…", "type": "welcome", "orderNumber": null, "coins": 41, "amount": 41, "creditedAt": "2026-11-02T09:00:00.000Z", "availableAt": null, "expiresAt": "2027-11-02T09:00:00.000Z", "state": "available" }
  ]
}
```

| Field | Means |
| --- | --- |
| `available`, `availableAmount` | Coins that can be redeemed now, never below 0, and what they are worth in cents |
| `pending`, `pendingAmount` | Coins that were credited and cannot be redeemed yet, and what they will be worth |
| `balance` | The exact balance of redeemable coins; below zero after coins were taken back that the customer had spent |
| `reserved` | Coins held by an order that waits for its payment |
| `nextAvailableAt` | The day the next pending coins can be redeemed, or `null` |
| `expiresAt`, `expiringCoins` | The next day on which coins expire and how many do that day; `null` and `0` when none do. (Before 2026-12-30 `expiresAt` was the day the whole balance expired) |
| `coins[]` | The coins by credit: the pending ones first, by the day they become redeemable, then the available ones, by the day they expire. `coins` is what is left of the credit, `amount` its value in cents, `availableAt` `null` for coins that could be redeemed at once, `expiresAt` `null` for coins that do not expire, `state` `pending` or `available`. Coins from before 2026-12-30 are one entry without `id`, `type` and dates |

**`rewards` on a bill**, in words: `available` and `availableAmount` are the coins the customer can redeem now and their value; `maxCoins` and `maxAmount` the most this cart allows; `earn` the coins the order will bring with its payment as the rules stand now (0 when the program or order earning is off); `applied: false` with `reason: null` means nothing was chosen yet.

**`program`:** `{ enabled, earning { order { coinsPerEuro, percent, pendingDays } | null, welcome, referral { inviter, invitee }, review, campaign }, redemption { centsPerCoin, percentPerCoin: null, minCoins, minRedeemValue, minOrderValue, maxCoinsPerOrder, maxDiscount, combinableWithDiscountCodes } | null, expiry { validityDays } | null }`. A rule that is switched off is `null`. `redemption.centsPerCoin` is 1: 100 coins are one euro. `redemption.percentPerCoin` is always `null` since 2026-12-30, and `expiry` holds `validityDays` in place of `inactivityMonths`.

## 6. Admin API

<!-- docs:routes /v1/admin/rewards -->

| Method | Path | Access | What it does |
| --- | --- | --- | --- |
| GET | `/v1/admin/rewards/settings` | Admin: `rewards.read` | The rules of the program |
| PUT | `/v1/admin/rewards/settings` | Admin: `rewards.manage` | Set the rules of the program |
| GET | `/v1/admin/rewards/summary` | Admin: `rewards.read` | The program in numbers |
| GET | `/v1/admin/rewards/accounts` | Admin: `rewards.read` | The coin accounts of customers |
| GET | `/v1/admin/rewards/accounts/{customerId}` | Admin: `rewards.read` | The coins of one customer, with the recent history |
| POST | `/v1/admin/rewards/accounts/{customerId}/adjust` | Admin: `rewards.manage` | Give or take coins by hand |
| GET | `/v1/admin/rewards/transactions` | Admin: `rewards.read` | Every movement of coins, newest first |
| GET | `/v1/admin/rewards/transactions/count` | Admin: `rewards.read` | How many movements match the filters |

<!-- docs:end -->

| Endpoint | Body / query | Answer |
| --- | --- | --- |
| `GET /v1/admin/rewards/settings` | | `{ settings }` (section 4) |
| `PUT /v1/admin/rewards/settings` | the whole settings document; `earning.order.percent` or `coinsPerEuro`; `expiry.validityDays`, `expiry.inactivityMonths` and `redemption.percentPerCoin` optional (left out: what is stored stays) | `{ settings }`; `400 REWARDS_SETTINGS_INVALID` when a campaign ends before it starts |
| `GET /v1/admin/rewards/summary` | | `{ accounts, accountsWithBalance, coinsOutstanding, coinsPending, coinsReserved, last30Days: { earned, redeemed, returned, reversed, adjusted, expired, ordersWithCoins } }` |
| `GET /v1/admin/rewards/accounts` | `customerId`, `withBalance` (`true`/`false`), `limit`, `cursor`, `sort` (`available`, `lastActivityAt`, `createdAt`) | `{ items: [ account ], nextCursor }` |
| `GET /v1/admin/rewards/accounts/{customerId}` | | `{ account, transactions: [ the latest 50 ] }`; `404 CUSTOMER_NOT_FOUND` |
| `POST /v1/admin/rewards/accounts/{customerId}/adjust` | `{ coins (signed), reason: goodwill \| correction \| misuse \| other, note? }` | `201 { account, transaction }`; `400 REWARDS_AMOUNT_INVALID` for 0. Coins given can be redeemed at once and expire by the validity of today; coins taken are taken from the credits that expire first |
| `GET /v1/admin/rewards/transactions` | `customerId`, `type`, `orderNumber`, `limit`, `cursor`, `sort` (`createdAt`, `type`) | `{ items: [ transaction ], nextCursor }` |
| `GET /v1/admin/rewards/transactions/count` | the same filters | `{ total }` |

**Account:** `id`, `customerId`, `customer { id, name, email, deleted }`, and every field of the account of section 5 (`available`, `availableAmount`, `balance`, `pending`, `pendingAmount`, `reserved`, `earnedTotal`, `redeemedTotal`, `lastActivityAt`, `nextAvailableAt`, `expiresAt`, `expiringCoins`, `coins[]`), `createdAt`, `updatedAt`. In the list, `available` and `pending` are as of the last time the account was read or the daily job ran; one account is brought up to date when it is opened. **Transaction:** `id`, `type`, `coins`, `state`, `orderId`, `orderNumber`, `reference`, `rate`, `reason`, `note`, `availableAt`, `expiresAt`, `pending`, `remaining` (of a credit: coins of it that are still the customer's; `null` on other rows and on credits from before 2026-12-30), `customerId`, `customer`, `adminId`, `admin { id, name }`, `key`, `at`.

**Permissions:** `rewards.read` to look, `rewards.manage` to change the rules and adjust by hand. Super admins have everything; other roles need the permissions added in the roles page.

`POST /v1/jobs/run` answers `rewards: { expired, released }`: the credits whose coins expired, and the credits whose pending coins became redeemable, in that run.

## 7. Errors

| Code | Status | When |
| --- | --- | --- |
| `REWARDS_NOT_APPLICABLE` | 400 (the cart), 409 (`POST /checkout`) | `details.reason` ∈ `disabled`, `no_coins`, `below_min_coins`, `below_min_order`, `below_min_value`, `code_applied`, `too_small`, `insufficient` |
| `REWARDS_AMOUNT_INVALID` | 400 | an adjustment of 0 coins |
| `REWARDS_SETTINGS_INVALID` | 400 | the campaign ends before it starts |
| `VALIDATION_FAILED` | 400 | fields out of range (section 4) |

Messages the shop may show, per reason: "Coins cannot be redeemed at the moment." / "You have no coins to redeem." / "You do not have enough coins to redeem yet." / "The goods in the cart are worth less than coins require." / "Your coins are not worth enough yet to be redeemed." / "Coins cannot be combined with a discount code." / "These coins would take nothing off this order." / "You do not have that many coins." A customer whose coins are all pending gets `no_coins`; one who asks for more than can be redeemed now gets `insufficient`.

## 8. Retail website

Built for the rules of 2026-11-02. **Open, the rules of 2026-12-30** (brief: [retail-website-coin-rewards.md](../integration/prompts/retail-website-coin-rewards.md)); to be released together with the API, because the texts of the website that explain a coin as a percentage of the goods are wrong from that day:

- **The cart**, where the coins are redeemed: "You have 141 coins (€1.41)" from `rewards.available` and `rewards.availableAmount`, the field for a number of coins up to `rewards.maxCoins` with "Redeem all", sent with `PUT /v1/store/checkout/rewards`; once applied, "59 coins: − € 0.59" with "Remove". While `rewards.reason` is set and not `null`, the message of section 7 in place of the box (nothing for `no_coins`). Under the total: "You will earn 22 coins with this order" while `rewards.earn > 0`, with the note that they can be redeemed 15 days after the payment. The bill is the API's bill: nothing is computed in the browser.
- **Account, the page of the coins**, from `GET /v1/store/me/rewards`: the available coins and their value (`available`, `availableAmount`), the pending coins and their value (`pending`, `pendingAmount`), and the list `coins[]`: for every pending credit the day it can be redeemed (`availableAt`), for every credit the day it expires (`expiresAt`, nothing when `null`). "Your next coins expire on …" from `expiresAt` with `expiringCoins`. The rules in words from `program`: the reward of an order in percent of what is paid (`earning.order.percent`), "redeemable 15 days after the payment" (`pendingDays`), "100 coins = €1.00" (`redemption.centsPerCoin`), "valid for 365 days" (`expiry.validityDays`, nothing when `expiry` is `null`), caps and minimums. The history from `…/transactions` with a label per `type` (Order RF-1084 / Welcome / Friend invited / Friend's order / Review / Redeemed on RF-1085 / Returned from RF-1085 / Taken back / Adjusted by Radhe Foods / Expired) and, on a row that gave coins, "pending until …" while `pending` and "valid until …" from `expiresAt`.
- **Texts that are wrong now and go:** every sentence that says a coin is worth a percentage of the goods (`redemption.percentPerCoin` is `null`), that coins come with the delivery, and that the balance expires after months without activity (`expiry.inactivityMonths` is gone from `program`).
- **Order detail**: "Coins redeemed: 59 (− € 0.59)" while `rewards` is set; `totals.rewards` in the totals. Unchanged.
- **Sign-up**, the account overview and the "how it works" section from `GET /v1/store/rewards/program`: as built, with the texts above.
- **Suggested German:** "Verfügbare Coins", "Ausstehende Coins", "einlösbar ab dem …", "gültig bis zum …", "100 Coins = 1,00 €", "Mit dieser Bestellung erhalten Sie 22 Coins, einlösbar 15 Tage nach der Zahlung", "Ihre nächsten Coins verfallen am …".

## 9. Admin panel

Built for the rules of 2026-11-02. **Open, the rules of 2026-12-30** (brief: [admin-panel-coin-rewards.md](../integration/prompts/admin-panel-coin-rewards.md)); to be released together with the API:

- **Settings tab of Points & Rewards:** "Reward percentage" (`earning.order.percent`, with the example "50 %: 50 coins for a payment of €100") in place of coins per euro; "Validity period (days)" (`expiry.validityDays`) with the switch `expiry.enabled` in place of the months of inactivity, with the note that a change applies to future orders only; the field "percent per coin" goes, with a fixed line "100 coins = €1.00" and "Coins of an order can be redeemed 15 days after the payment" in its place. `redemption.percentPerCoin` and `expiry.inactivityMonths` are not sent any more.
- **Overview:** `coinsPending` beside the coins outstanding.
- **Accounts and the account of a customer:** available and pending coins with their values, the next expiry, and the list `coins[]` (credit, coins left, redeemable from, valid until). The history shows `availableAt`, `expiresAt`, `pending` and `remaining` of a credit.
- **Unchanged:** adjusting by hand, the ledger with its filters, the coins of an order in the order view (`rewards.centsPerCoin` in place of `percentPerCoin` where the panel shows what a coin was worth), the permissions.

## 10. Operations

- Balances are created on first use; there is nothing to set up besides the rules. No migration: accounts, ledger rows and orders from before 2026-12-30 are read as they are (section 3).
- The coins that are due (pending coins whose day has come, coins whose validity ran out) are settled whenever an account is read, and once a day inside the API and with every `POST /v1/jobs/run` for the accounts nobody reads ([deployment](../architecture/deployment.md#4-scheduled-jobs)).
- **Go-live:** the website and the panel of the rules of 2026-11-02 keep working against this API (nothing they send is refused), but explain a coin and the expiry with the old words. The owner sets the reward percentage, the validity period and whether coins expire in the panel before the program is announced.
- No environment variable belongs to the program. The coins of an order are part of its confirmation email ([notifications](notifications.md#how-an-email-looks)). The key of the welcome coins is signed with `LINK_HMAC_SECRET`.

## 11. Code map

<!-- docs:files src/modules/rewards -->

| File | Kind | What it holds |
| --- | --- | --- |
| `src/modules/rewards/admin-rewards.controller.ts` | Controller | 8 routes under `/v1/admin/rewards`. |
| `src/modules/rewards/reward-account.schema.ts` | Schema | The coins of one customer, as they stand. |
| `src/modules/rewards/reward-rules.spec.ts` | Unit tests | 17 tests |
| `src/modules/rewards/reward-rules.ts` | Rules and helpers | The arithmetic of the coins, with no database in sight. |
| `src/modules/rewards/reward-transaction.schema.ts` | Schema | Coins of one credit that an order was paid with, on its `redeem` row. |
| `src/modules/rewards/rewards-jobs.service.ts` | Service | Settles the coins that are due, once a day while the process is up, and whenever `POST /v1/jobs/run` is called. |
| `src/modules/rewards/rewards.module.ts` | Module | Loyalty coins. |
| `src/modules/rewards/rewards.service.ts` | Service | Loyalty coins of the retail shop. |
| `src/modules/rewards/store-rewards.controller.ts` | Controller | The rules of the program, for the page that explains the coins. |
| `src/modules/rewards/dto/rewards.dto.ts` | Requests | Request bodies and query parameters, with their validation. |

<!-- docs:end -->
