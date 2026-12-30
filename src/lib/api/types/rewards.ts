// Section 30: points and rewards (loyalty coins). doc/REWARDS.md has the
// rules, as of 2026-12-30: customers collect coins for paid orders, the
// sign-up, referrals and published reviews, and redeem them at checkout,
// 100 coins for one euro. The coins of an order are credited with its
// payment, can be redeemed 15 days later and expire after a validity
// period. The admin sets every other rule here.

import type {
  AdminRef,
  Cents,
  CursorQuery,
  CustomerRef,
  Id,
  IsoDateTime,
  SortParam,
} from "./common";

/** The API's ranges for the settings (REWARDS.md, section 4). */
export const REWARDS_RULES = {
  /** `earning.order.percent`: 0 to 100,000, up to two decimals. */
  percentMax: 100_000,
  percentDecimals: 2,
  /** `expiry.validityDays`: 1 to 3650. */
  validityDaysMin: 1,
  validityDaysMax: 3650,
  multiplierMin: 1,
  multiplierMax: 10,
  /** Cents of a minimum or a cap. */
  centsMax: 10_000_000,
  /** Coins of a rule, a minimum or a cap. */
  coinsMax: 1_000_000,
} as const;

/** A rule that gives a fixed number of coins once, with its own switch. */
export interface RewardCoinsRule {
  enabled: boolean;
  coins: number;
}

export interface RewardsSettings {
  /** Off: nothing is earned or redeemed; balances stay and are shown. */
  enabled: boolean;
  earning: {
    /**
     * What a paid order earns, credited with the payment: `percent` of
     * what the customer paid (100 = one coin per euro). `coinsPerEuro`
     * is the same number as the API stores it (`percent / 100`).
     */
    order: { enabled: boolean; coinsPerEuro: number; percent: number };
    /** Once per email address, after the verified sign-up. */
    welcome: RewardCoinsRule;
    referral: {
      /** When the invited person's first order is delivered. */
      inviter: RewardCoinsRule;
      invitee: RewardCoinsRule;
    };
    /** When the admin publishes the review. */
    review: RewardCoinsRule;
    /** Multiplies the order coins while it runs. */
    campaign: {
      enabled: boolean;
      multiplier: number;
      startsAt: IsoDateTime | null;
      endsAt: IsoDateTime | null;
      name: string | null;
    };
  };
  redemption: {
    enabled: boolean;
    /** Not read since 2026-12-30: a coin is one cent, fixed in the API. */
    percentPerCoin: number;
    /** A balance below this cannot redeem; `null` = off. */
    minCoins: number | null;
    /** Cents a redemption must be worth at least; `null` = off. */
    minRedeemValue: Cents | null;
    /** Cents the goods must reach; `null` = off. */
    minOrderValue: Cents | null;
    maxCoinsPerOrder: number | null;
    /** Cents one order can take off at most; `null` = off. */
    maxDiscount: Cents | null;
    combinableWithDiscountCodes: boolean;
  };
  expiry: {
    enabled: boolean;
    /** Not read since 2026-12-30. */
    inactivityMonths: number;
    /** Days from the day coins are credited until they expire, 1 to 3650. */
    validityDays: number;
  };
}

/**
 * The document as the panel sends it (`PUT /rewards/settings`): the
 * reward as `percent`, and without the two fields the API does not read
 * any more. What is left out keeps what is stored.
 */
export type RewardsSettingsInput = Omit<
  RewardsSettings,
  "earning" | "redemption" | "expiry"
> & {
  earning: Omit<RewardsSettings["earning"], "order"> & {
    order: { enabled: boolean; percent: number };
  };
  redemption: Omit<RewardsSettings["redemption"], "percentPerCoin">;
  expiry: { enabled: boolean; validityDays: number };
};

export interface RewardsSummary {
  accounts: number;
  accountsWithBalance: number;
  coinsOutstanding: number;
  /** Credited and not redeemable yet, across every account. */
  coinsPending: number;
  coinsReserved: number;
  last30Days: {
    earned: number;
    redeemed: number;
    returned: number;
    reversed: number;
    adjusted: number;
    expired: number;
    ordersWithCoins: number;
  };
}

export type RewardCoinsState = "pending" | "available";

/**
 * The coins left of one credit. Coins from before 2026-12-30 are one
 * entry without `id`, `type` and dates.
 */
export interface RewardCoins {
  id?: Id | null;
  type?: RewardTransactionType | null;
  orderNumber?: string | null;
  /** What is left of the credit. */
  coins: number;
  /** Its value in cents. */
  amount: Cents;
  creditedAt?: IsoDateTime | null;
  /** `null`: could be redeemed at once. */
  availableAt?: IsoDateTime | null;
  /** `null`: these coins do not expire. */
  expiresAt?: IsoDateTime | null;
  state: RewardCoinsState;
}

/** One per customer, made on first use; the sum of the ledger. */
export interface RewardAccount {
  id: Id;
  customerId: Id;
  customer?: CustomerRef | null;
  /** Redeemable now; never below 0. */
  available: number;
  /** What the available coins are worth, in cents. */
  availableAmount: Cents;
  /** Exact; below 0 after coins were taken back. */
  balance: number;
  /** Credited and not redeemable yet. */
  pending: number;
  /** What the pending coins will be worth, in cents. */
  pendingAmount: Cents;
  /** Held by unpaid orders. */
  reserved: number;
  earnedTotal: number;
  redeemedTotal: number;
  lastActivityAt: IsoDateTime | null;
  /** The day the next pending coins can be redeemed. */
  nextAvailableAt: IsoDateTime | null;
  /** The next day on which coins expire; `expiringCoins` says how many. */
  expiresAt: IsoDateTime | null;
  expiringCoins: number;
  /** The coins by credit: pending first, then available by expiry. */
  coins: RewardCoins[];
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export type RewardTransactionType =
  | "order"
  | "welcome"
  | "referral_inviter"
  | "referral_invitee"
  | "review"
  | "redeem"
  | "redeem_return"
  | "reversal"
  | "adjustment"
  | "expiry";
export const REWARD_TRANSACTION_TYPES: readonly RewardTransactionType[] = [
  "order",
  "welcome",
  "referral_inviter",
  "referral_invitee",
  "review",
  "redeem",
  "redeem_return",
  "reversal",
  "adjustment",
  "expiry",
];

/** `done` for every row but a redemption, which is `reserved` until the payment, then `spent` or `released`. */
export type RewardTransactionState = "done" | "reserved" | "spent" | "released";
export const REWARD_TRANSACTION_STATES: readonly RewardTransactionState[] = [
  "done",
  "reserved",
  "spent",
  "released",
];

export type RewardAdjustmentReason =
  "goodwill" | "correction" | "misuse" | "other";
export const REWARD_ADJUSTMENT_REASONS: readonly RewardAdjustmentReason[] = [
  "goodwill",
  "correction",
  "misuse",
  "other",
];

/** One row of the append-only ledger, written once under its key. */
export interface RewardTransaction {
  id: Id;
  type: RewardTransactionType;
  /** Signed: negative when coins leave the account. */
  coins: number;
  state: RewardTransactionState;
  orderId: Id | null;
  orderNumber: string | null;
  /** A return number, a report number, a review: what the row goes back to. */
  reference: string | null;
  /** The coins per euro that applied to an order row. */
  rate: number | null;
  /** The reason of an adjustment. */
  reason: RewardAdjustmentReason | null;
  note: string | null;
  /** On a row that gave coins: from when they can be redeemed; `null` = at once. */
  availableAt: IsoDateTime | null;
  /** On a row that gave coins: until when; `null` = no expiry. */
  expiresAt: IsoDateTime | null;
  /** The coins of this credit cannot be redeemed yet. */
  pending: boolean;
  /**
   * Coins of this credit that are still the customer's; `null` on other
   * rows and on credits from before 2026-12-30.
   */
  remaining: number | null;
  customerId: Id;
  customer?: CustomerRef | null;
  adminId: Id | null;
  admin?: AdminRef | null;
  key: string;
  at: IsoDateTime;
}

export const REWARD_ACCOUNT_SORT_FIELDS = [
  "available",
  "lastActivityAt",
  "createdAt",
] as const;
export type RewardAccountSortField =
  (typeof REWARD_ACCOUNT_SORT_FIELDS)[number];

export interface RewardAccountQuery extends CursorQuery {
  customerId?: Id;
  /** `true`: accounts with coins to spend; `false`: the others. */
  withBalance?: boolean;
  /** Default `createdAt:desc`. */
  sort?: SortParam<RewardAccountSortField>;
}

/** `GET /rewards/accounts/{customerId}`: the account with its latest 50 rows. */
export interface RewardAccountDetail {
  account: RewardAccount;
  transactions: RewardTransaction[];
}

export const REWARD_TRANSACTION_SORT_FIELDS = ["createdAt", "type"] as const;
export type RewardTransactionSortField =
  (typeof REWARD_TRANSACTION_SORT_FIELDS)[number];

export interface RewardTransactionQuery extends CursorQuery {
  customerId?: Id;
  type?: RewardTransactionType;
  orderNumber?: string;
  /** Default `createdAt:desc`. */
  sort?: SortParam<RewardTransactionSortField>;
}

/** `POST /rewards/accounts/{customerId}/adjust`: by hand, with a reason. */
export interface RewardAdjustInput {
  /** Signed; never 0. */
  coins: number;
  reason: RewardAdjustmentReason;
  note?: string;
}

export interface RewardAdjustResult {
  account: RewardAccount;
  transaction: RewardTransaction;
}

/** The coins redeemed on an order (30): `reserved` until it is paid. */
export type OrderRewardsState = "reserved" | "used" | "released";

export interface OrderRewards {
  coins: number;
  /** Cents taken off the goods. */
  amount: Cents;
  /** Cents one coin took off: 1 since 2026-12-30, `null` on older orders. */
  centsPerCoin: number | null;
  /** Percent of the goods one coin took off, on orders before 2026-12-30. */
  percentPerCoin: number | null;
  state: OrderRewardsState;
}
