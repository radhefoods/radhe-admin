// Section 30: points and rewards (loyalty coins). doc/REWARDS.md has the
// long version, with the rules of 2026-12-30: an order earns a percentage
// of what was paid, with its payment; those coins wait 15 days; a coin is
// one cent; every credit expires by the validity of its day. Every
// movement is one row of a ledger with a key, written once; the account
// is rebuilt from its rows after every row.
//
// Where the mock is simpler than the API: it keeps no coins from before
// 2026-12-30 (every credit has its dates), it takes the rules of an order
// at its payment, not when it was placed, and coins that come back from
// an order expire by the validity of that day.

import { z } from "zod";
import type {
  Customer,
  OrderItem,
  RewardAccount,
  RewardAdjustmentReason,
  RewardCoins,
  RewardTransaction,
  RewardTransactionType,
  RewardsSettings,
  RewardsSummary,
} from "../../src/lib/api/types/index.ts";
import type { AdminRecord, Db, OrderRecord } from "../db.ts";
import { totalsOf, vatOf } from "../domain.ts";
import {
  boolParam,
  enumParam,
  fail,
  idParam,
  json,
  newId,
  sortedCursorPage,
} from "../http.ts";
import type { Router } from "../router.ts";
import { berlinDay, DAY, iso } from "../time.ts";

/** The account as stored: the customer is named on reading (0.9). */
export type RewardAccountRecord = Omit<RewardAccount, "customer">;
/** A ledger row as stored: the customer and the admin are named on reading. */
export type RewardTransactionRecord = Omit<
  RewardTransaction,
  "customer" | "admin"
>;

const TYPES = [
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
] as const;
const REASONS = ["goodwill", "correction", "misuse", "other"] as const;
const EARNING: readonly RewardTransactionType[] = [
  "order",
  "welcome",
  "referral_inviter",
  "referral_invitee",
  "review",
];
/** The coins of an order can be redeemed this many days after its payment. */
const PENDING_DAYS = 15;
/** What a coin is worth: 100 coins are one euro. */
const CENTS_PER_COIN = 1;

// --- The settings (4) --------------------------------------------------------

const coinsRule = z.strictObject({
  enabled: z.boolean(),
  coins: z.number().int().min(0).max(1_000_000),
});

const decimals = (places: number) => (value: number) =>
  Number.isInteger(Math.round(value * 10 ** places) / 1) &&
  Math.abs(value * 10 ** places - Math.round(value * 10 ** places)) < 1e-6;

export const rewardsSettingsBody = z.strictObject({
  enabled: z.boolean(),
  earning: z.strictObject({
    // Either is taken; `percent` counts when both are sent.
    order: z
      .strictObject({
        enabled: z.boolean(),
        coinsPerEuro: z
          .number()
          .min(0)
          .max(1000)
          .refine(decimals(4), "at most four decimals")
          .optional(),
        percent: z
          .number()
          .min(0)
          .max(100_000)
          .refine(decimals(2), "at most two decimals")
          .optional(),
      })
      .refine(
        (order) =>
          order.percent !== undefined || order.coinsPerEuro !== undefined,
        "percent or coinsPerEuro",
      ),
    welcome: coinsRule,
    referral: z.strictObject({ inviter: coinsRule, invitee: coinsRule }),
    review: coinsRule,
    campaign: z.strictObject({
      enabled: z.boolean(),
      multiplier: z.number().min(1).max(10),
      startsAt: z.string().datetime({ offset: true }).nullable(),
      endsAt: z.string().datetime({ offset: true }).nullable(),
      name: z.string().max(80).nullable(),
    }),
  }),
  redemption: z.strictObject({
    enabled: z.boolean(),
    // Not read any more; left out, what is stored stays.
    percentPerCoin: z
      .number()
      .min(0.000001)
      .max(10)
      .refine(decimals(6), "at most six decimals")
      .optional(),
    minCoins: z.number().int().min(0).max(1_000_000).nullable(),
    minRedeemValue: z.number().int().min(0).max(10_000_000).nullable(),
    minOrderValue: z.number().int().min(0).max(10_000_000).nullable(),
    maxCoinsPerOrder: z.number().int().min(0).max(1_000_000).nullable(),
    maxDiscount: z.number().int().min(0).max(10_000_000).nullable(),
    combinableWithDiscountCodes: z.boolean(),
  }),
  expiry: z.strictObject({
    enabled: z.boolean(),
    inactivityMonths: z.number().int().min(1).max(120).optional(),
    validityDays: z.number().int().min(1).max(3650).optional(),
  }),
});

/** The campaign multiplies the order coins while it runs (3). */
function campaignMultiplier(settings: RewardsSettings, at: number): number {
  const campaign = settings.earning.campaign;
  if (!campaign.enabled) return 1;
  if (campaign.startsAt && Date.parse(campaign.startsAt) > at) return 1;
  if (campaign.endsAt && Date.parse(campaign.endsAt) < at) return 1;
  return campaign.multiplier;
}

// --- The ledger and the account (4) ------------------------------------------

function accountOf(db: Db, customerId: string, now: number) {
  let account = db.rewardAccounts.find(
    (entry) => entry.customerId === customerId,
  );
  if (!account) {
    account = {
      id: newId(now),
      customerId,
      available: 0,
      availableAmount: 0,
      balance: 0,
      pending: 0,
      pendingAmount: 0,
      reserved: 0,
      earnedTotal: 0,
      redeemedTotal: 0,
      lastActivityAt: null,
      nextAvailableAt: null,
      expiresAt: null,
      expiringCoins: 0,
      coins: [],
      createdAt: iso(now),
      updatedAt: iso(now),
    };
    db.rewardAccounts.push(account);
  }
  return account;
}

/** Credits that expire first come first; coins without an expiry last. */
const byExpiry = (
  a: Pick<RewardTransactionRecord, "expiresAt">,
  b: Pick<RewardTransactionRecord, "expiresAt">,
): number =>
  a.expiresAt === b.expiresAt
    ? 0
    : a.expiresAt === null
      ? 1
      : b.expiresAt === null
        ? -1
        : a.expiresAt < b.expiresAt
          ? -1
          : 1;

/** Whether the coins of a credit could be redeemed at a moment. */
const redeemable = (lot: RewardTransactionRecord, moment: string): boolean =>
  lot.at <= moment &&
  (lot.availableAt === null || lot.availableAt <= moment) &&
  (lot.expiresAt === null || lot.expiresAt > moment);

const left = (lots: RewardTransactionRecord[]): number =>
  lots.reduce((total, lot) => total + (lot.remaining ?? 0), 0);

/**
 * The ledger of a customer read in the order of time: every credit with
 * what is left of it (`remaining`), and the coins that were taken and
 * that no credit could give (the balance below zero). Coins are taken
 * from the credits that expire first; a reversal and an expiry take from
 * their own credit.
 */
function replay(
  db: Db,
  customerId: string,
): {
  rows: RewardTransactionRecord[];
  lots: RewardTransactionRecord[];
  debt: number;
} {
  const rows = db.rewardTransactions
    .filter((row) => row.customerId === customerId)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const lots: RewardTransactionRecord[] = [];
  let debt = 0;
  for (const row of rows) {
    if (row.type === "redeem" && row.state === "released") continue;
    if (row.coins > 0) {
      // Coins that arrive pay the debt first.
      const paid = Math.min(debt, row.coins);
      debt -= paid;
      row.remaining = row.coins - paid;
      lots.push(row);
      continue;
    }
    const expiry = row.type === "expiry";
    const own = lots.filter((lot) =>
      expiry
        ? row.key.startsWith(`expiry:${lot.id}:`)
        : row.type === "reversal" && row.key.startsWith(`reversal:${lot.key}`),
    );
    const others = expiry
      ? []
      : lots
          .filter((lot) => !own.includes(lot) && redeemable(lot, row.at))
          .sort(byExpiry);
    let missing = -row.coins;
    for (const lot of [...own, ...others]) {
      const taken = Math.min(missing, lot.remaining ?? 0);
      lot.remaining = (lot.remaining ?? 0) - taken;
      missing -= taken;
      if (missing === 0) break;
    }
    if (!expiry) debt += missing;
  }
  return { rows, lots, debt };
}

/**
 * The account is what its rows say: rebuilt after every row, and whenever
 * it is read (1). What is due is settled first (3): coins whose validity
 * ran out expire with a row per credit, and pending coins whose day has
 * come can be redeemed.
 */
function syncAccount(db: Db, customerId: string, now: number): void {
  const account = accountOf(db, customerId, now);
  let state = replay(db, customerId);
  const due = state.lots.filter(
    (lot) =>
      (lot.remaining ?? 0) > 0 &&
      lot.expiresAt !== null &&
      Date.parse(lot.expiresAt) <= now,
  );
  if (due.length > 0) {
    for (const lot of due) {
      const at = Date.parse(lot.expiresAt ?? "");
      db.rewardTransactions.push({
        id: newId(at),
        ...plain(
          "expiry",
          customerId,
          -(lot.remaining ?? 0),
          `expiry:${lot.id}:${at}`,
          at,
          { reference: lot.type },
        ),
      });
    }
    state = replay(db, customerId);
  }

  let reserved = 0;
  let earned = 0;
  let redeemed = 0;
  let last: string | null = null;
  for (const row of state.rows) {
    if (row.type === "redeem" && row.state === "released") continue;
    if (row.type === "redeem" && row.state === "reserved")
      reserved += -row.coins;
    if (row.type === "redeem" && row.state === "spent") redeemed += -row.coins;
    if (EARNING.includes(row.type) && row.coins > 0) earned += row.coins;
    if (!last || row.at > last) last = row.at;
  }
  for (const lot of state.lots) {
    lot.pending =
      (lot.remaining ?? 0) > 0 &&
      lot.availableAt !== null &&
      Date.parse(lot.availableAt) > now;
  }
  const live = state.lots.filter((lot) => (lot.remaining ?? 0) > 0);
  const waiting = live
    .filter((lot) => lot.pending)
    .sort((a, b) => ((a.availableAt ?? "") < (b.availableAt ?? "") ? -1 : 1));
  const open = live.filter((lot) => !lot.pending).sort(byExpiry);
  const expiring = live.filter((lot) => lot.expiresAt !== null).sort(byExpiry);
  const next = expiring[0]?.expiresAt ?? null;

  account.balance = left(open) - state.debt;
  account.available = Math.max(0, account.balance);
  account.availableAmount = account.available * CENTS_PER_COIN;
  account.pending = left(waiting);
  account.pendingAmount = account.pending * CENTS_PER_COIN;
  account.reserved = reserved;
  account.earnedTotal = earned;
  account.redeemedTotal = redeemed;
  account.lastActivityAt = last;
  account.nextAvailableAt = waiting[0]?.availableAt ?? null;
  // The next day on which coins expire, and how many do that day.
  account.expiresAt = next;
  account.expiringCoins = next
    ? left(
        expiring.filter(
          (lot) =>
            berlinDay(Date.parse(lot.expiresAt ?? "")) ===
            berlinDay(Date.parse(next)),
        ),
      )
    : 0;
  account.coins = [...waiting, ...open].map((lot): RewardCoins => ({
    id: lot.id,
    type: lot.type,
    orderNumber: lot.orderNumber,
    coins: lot.remaining ?? 0,
    amount: (lot.remaining ?? 0) * CENTS_PER_COIN,
    creditedAt: lot.at,
    availableAt: lot.availableAt,
    expiresAt: lot.expiresAt,
    state: lot.pending ? "pending" : "available",
  }));
  account.updatedAt = iso(now);
}

/** Every account brought up to date, as the daily job of the API does. */
function syncAccounts(db: Db, now: number): void {
  for (const account of [...db.rewardAccounts])
    syncAccount(db, account.customerId, now);
}

/** The coins a customer could redeem at a moment: credited, not pending, not expired. */
function redeemableAt(db: Db, customerId: string, at: number): number {
  const { lots, debt } = replay(db, customerId);
  const moment = iso(at);
  return Math.max(
    0,
    left(lots.filter((lot) => redeemable(lot, moment))) - debt,
  );
}

/**
 * The dates of a credit (3): the coins of an order wait 15 days, the
 * others can be redeemed at once; all expire by the validity of the day
 * they are credited, or never while coins do not expire.
 */
function creditDates(
  db: Db,
  type: RewardTransactionType,
  at: number,
): Pick<RewardTransactionRecord, "availableAt" | "expiresAt"> {
  const expiry = db.rewardsSettings.expiry;
  return {
    availableAt: type === "order" ? iso(at + PENDING_DAYS * DAY) : null,
    expiresAt: expiry.enabled ? iso(at + expiry.validityDays * DAY) : null,
  };
}

/** Writes a row once under its key; a second write with the same key does nothing. */
function writeRow(
  db: Db,
  row: Omit<RewardTransactionRecord, "id"> & { id?: string },
  now: number,
): RewardTransactionRecord | null {
  if (db.rewardTransactions.some((entry) => entry.key === row.key)) return null;
  const stored: RewardTransactionRecord = {
    id: newId(now),
    ...row,
    ...(row.coins > 0 ? creditDates(db, row.type, Date.parse(row.at)) : {}),
  };
  db.rewardTransactions.push(stored);
  syncAccount(db, row.customerId, now);
  return stored;
}

const plain = (
  type: RewardTransactionType,
  customerId: string,
  coins: number,
  key: string,
  at: number,
  extra: Partial<RewardTransactionRecord> = {},
): Omit<RewardTransactionRecord, "id"> => ({
  type,
  coins,
  state: "done",
  orderId: null,
  orderNumber: null,
  reference: null,
  rate: null,
  reason: null,
  note: null,
  availableAt: null,
  expiresAt: null,
  pending: false,
  remaining: null,
  customerId,
  adminId: null,
  key,
  at: iso(at),
  ...extra,
});

// --- Earning (1, 3) ----------------------------------------------------------

/** The verified sign-up: once per email, spendable at once. */
export function earnWelcomeCoins(db: Db, customer: Customer, at: number): void {
  const rule = db.rewardsSettings.earning.welcome;
  if (!db.rewardsSettings.enabled || !rule.enabled || rule.coins <= 0) return;
  writeRow(
    db,
    plain(
      "welcome",
      customer.id,
      rule.coins,
      `welcome:${customer.email.toLowerCase()}`,
      at,
    ),
    at,
  );
}

/**
 * What is paid for the order now: its total, the delivery fee included,
 * after the code and the coins. What the order coins rest on (3).
 */
function paidOf(order: OrderRecord): number {
  return Math.max(0, order.finalTotals.total);
}

/**
 * A paid order earns coins on what was paid, with its payment; they can
 * be redeemed 15 days later. Guests earn nothing.
 */
export function earnOrderCoins(db: Db, order: OrderRecord, at: number): void {
  const settings = db.rewardsSettings;
  const rule = settings.earning.order;
  if (!settings.enabled || !rule.enabled || order.isGuest) return;
  const rate = rule.coinsPerEuro * campaignMultiplier(settings, at);
  const coins = Math.round((paidOf(order) / 100) * rate);
  if (coins <= 0) return;
  writeRow(
    db,
    plain("order", order.customer.id, coins, `order:${order.id}`, at, {
      orderId: order.id,
      orderNumber: order.orderNumber,
      rate,
    }),
    at,
  );
}

/** A published review earns once per review; a review gone again takes them back. */
export function earnReviewCoins(
  db: Db,
  review: { id: string; customerId: string },
  at: number,
): void {
  const rule = db.rewardsSettings.earning.review;
  if (!db.rewardsSettings.enabled || !rule.enabled || rule.coins <= 0) return;
  writeRow(
    db,
    plain("review", review.customerId, rule.coins, `review:${review.id}`, at, {
      reference: review.id,
    }),
    at,
  );
}

export function reverseReviewCoins(
  db: Db,
  review: { id: string; customerId: string },
  at: number,
): void {
  const earned = db.rewardTransactions.find(
    (row) => row.key === `review:${review.id}`,
  );
  if (!earned) return;
  writeRow(
    db,
    plain(
      "reversal",
      review.customerId,
      -earned.coins,
      `reversal:review:${review.id}`,
      at,
      { reference: review.id },
    ),
    at,
  );
}

/** A referral that qualified: the inviter, and the invitee when switched on. */
export function earnReferralCoins(
  db: Db,
  referral: { id: string; referrerId: string; referredId: string },
  at: number,
): void {
  const settings = db.rewardsSettings;
  if (!settings.enabled) return;
  const { inviter, invitee } = settings.earning.referral;
  if (inviter.enabled && inviter.coins > 0) {
    writeRow(
      db,
      plain(
        "referral_inviter",
        referral.referrerId,
        inviter.coins,
        `referral_inviter:${referral.id}`,
        at,
        { reference: referral.id },
      ),
      at,
    );
  }
  if (invitee.enabled && invitee.coins > 0) {
    writeRow(
      db,
      plain(
        "referral_invitee",
        referral.referredId,
        invitee.coins,
        `referral_invitee:${referral.id}`,
        at,
        { reference: referral.id },
      ),
      at,
    );
  }
}

// --- Redeeming (3) -----------------------------------------------------------

/**
 * The coin discount spread over the lines in proportion to their value,
 * as the discount code is: the cents rounding leaves go to the largest
 * remainders.
 */
function rewardShares(
  items: Pick<OrderItem, "lineTotal">[],
  amount: number,
): number[] {
  const goods = items.reduce((sum, item) => sum + item.lineTotal, 0);
  if (goods === 0 || amount === 0) return items.map(() => 0);
  const exact = items.map((item) => (amount * item.lineTotal) / goods);
  const shares = exact.map((value) => Math.floor(value));
  let left = amount - shares.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);
  for (const entry of order) {
    if (left <= 0) break;
    shares[entry.index] = (shares[entry.index] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

/**
 * Checkout with coins, each worth one cent: what was asked, capped at the
 * most the bill allows (the coins that can be redeemed, the caps, the
 * goods after the code), priced into the lines and reserved on the
 * account. Nothing happens when the rules refuse.
 */
export function redeemCoins(
  db: Db,
  order: OrderRecord,
  requested: number,
  customer: Customer,
  at: number,
): void {
  const settings = db.rewardsSettings;
  const rules = settings.redemption;
  if (!settings.enabled || !rules.enabled || order.isGuest) return;
  if (order.discount && !rules.combinableWithDiscountCodes) return;
  // Pending coins do not count.
  const available = redeemableAt(db, customer.id, at);
  const goods = order.items.reduce((sum, item) => sum + item.lineTotal, 0);
  if (rules.minOrderValue !== null && goods < rules.minOrderValue) return;
  if (rules.minCoins !== null && available < rules.minCoins) return;
  let most = Math.min(available, Math.floor(goods / CENTS_PER_COIN));
  if (rules.maxCoinsPerOrder !== null)
    most = Math.min(most, rules.maxCoinsPerOrder);
  if (rules.maxDiscount !== null)
    most = Math.min(most, Math.floor(rules.maxDiscount / CENTS_PER_COIN));
  const coins = Math.min(requested, most);
  const amount = coins * CENTS_PER_COIN;
  if (amount <= 0) return;
  if (rules.minRedeemValue !== null && amount < rules.minRedeemValue) return;

  const shares = rewardShares(order.items, amount);
  order.items.forEach((item, index) => {
    item.rewardAmount = shares[index] ?? 0;
    item.lineTotal -= item.rewardAmount;
    item.finalLineTotal = item.lineTotal;
    item.vatAmount = vatOf(item.lineTotal, item.vatRate);
  });
  order.totals = totalsOf(
    order.items.map((item) => ({
      gross: item.lineTotal,
      vatRate: item.vatRate,
    })),
    order.totals.deliveryFee,
    order.totals.discount,
    amount,
  );
  order.finalTotals = order.totals;
  order.payment.amount = order.totals.total;
  order.rewards = {
    coins,
    amount,
    centsPerCoin: CENTS_PER_COIN,
    percentPerCoin: null,
    state: "reserved",
  };
  writeRow(
    db,
    plain("redeem", customer.id, -coins, `redeem:${order.id}`, at, {
      state: "reserved",
      orderId: order.id,
      orderNumber: order.orderNumber,
    }),
    at,
  );
}

/** The payment spends the reserved coins; an order given up unpaid gives them back. */
export function settleRewards(
  db: Db,
  order: OrderRecord,
  outcome: "spent" | "released",
  at: number,
): void {
  if (!order.rewards || order.rewards.state !== "reserved") return;
  const row = db.rewardTransactions.find(
    (entry) => entry.key === `redeem:${order.id}`,
  );
  if (row) row.state = outcome;
  order.rewards.state = outcome === "spent" ? "used" : "released";
  syncAccount(db, order.customer.id, at);
}

/**
 * After an amount was credited (a return, a correction, a report): the
 * coins of the credited goods come back, and what the order earned
 * shrinks to what is still paid, at the reward of its credit. Written
 * once per reference; safe to call again.
 */
export function reconcileOrderRewards(
  db: Db,
  order: OrderRecord,
  reference: string,
  at: number,
): void {
  const customerId = order.customer.id;
  if (order.rewards && order.rewards.state === "used") {
    const unused = order.totals.rewards - order.finalTotals.rewards;
    const back = db.rewardTransactions
      .filter((row) => row.type === "redeem_return" && row.orderId === order.id)
      .reduce((sum, row) => sum + row.coins, 0);
    const owed =
      Math.min(
        order.rewards.coins,
        Math.round((order.rewards.coins * unused) / order.rewards.amount),
      ) - back;
    if (owed > 0) {
      writeRow(
        db,
        plain(
          "redeem_return",
          customerId,
          owed,
          `redeem_return:${order.id}:${reference}`,
          at,
          { orderId: order.id, orderNumber: order.orderNumber, reference },
        ),
        at,
      );
    }
  }
  const earnedRow = db.rewardTransactions.find(
    (row) => row.key === `order:${order.id}`,
  );
  if (earnedRow && earnedRow.rate !== null) {
    const earnedSoFar = db.rewardTransactions
      .filter(
        (row) =>
          (row.key === `order:${order.id}` ||
            row.key.startsWith(`reversal:order:${order.id}:`)) &&
          row.customerId === customerId,
      )
      .reduce((sum, row) => sum + row.coins, 0);
    const target = Math.round((paidOf(order) / 100) * earnedRow.rate);
    if (target < earnedSoFar) {
      writeRow(
        db,
        plain(
          "reversal",
          customerId,
          target - earnedSoFar,
          `reversal:order:${order.id}:${reference}`,
          at,
          { orderId: order.id, orderNumber: order.orderNumber, reference },
        ),
        at,
      );
    }
  }
}

/**
 * A paid order that is cancelled: every coin that was spent on it and is
 * not back yet comes back, and every coin it earned is taken back (3).
 */
export function cancelOrderRewards(
  db: Db,
  order: OrderRecord,
  at: number,
): void {
  const customerId = order.customer.id;
  const about = { orderId: order.id, orderNumber: order.orderNumber };
  if (order.rewards && order.rewards.state === "used") {
    const back = db.rewardTransactions
      .filter((row) => row.type === "redeem_return" && row.orderId === order.id)
      .reduce((sum, row) => sum + row.coins, 0);
    if (order.rewards.coins > back) {
      writeRow(
        db,
        plain(
          "redeem_return",
          customerId,
          order.rewards.coins - back,
          `redeem_return:${order.id}:cancel`,
          at,
          { ...about, reference: "cancel" },
        ),
        at,
      );
    }
  }
  const earned = db.rewardTransactions
    .filter(
      (row) =>
        row.key === `order:${order.id}` ||
        row.key.startsWith(`reversal:order:${order.id}:`),
    )
    .reduce((sum, row) => sum + row.coins, 0);
  if (earned > 0) {
    writeRow(
      db,
      plain(
        "reversal",
        customerId,
        -earned,
        `reversal:order:${order.id}:cancel`,
        at,
        { ...about, reference: "cancel" },
      ),
      at,
    );
  }
}

// --- The summary (6) ---------------------------------------------------------

function summaryOf(db: Db, now: number): RewardsSummary {
  const since = iso(now - 30 * DAY);
  const recent = db.rewardTransactions.filter((row) => row.at >= since);
  const sum = (rows: RewardTransactionRecord[]) =>
    rows.reduce((total, row) => total + row.coins, 0);
  return {
    accounts: db.rewardAccounts.length,
    accountsWithBalance: db.rewardAccounts.filter(
      (account) => account.available > 0,
    ).length,
    coinsOutstanding: db.rewardAccounts.reduce(
      (total, account) => total + account.available,
      0,
    ),
    coinsPending: db.rewardAccounts.reduce(
      (total, account) => total + account.pending,
      0,
    ),
    coinsReserved: db.rewardAccounts.reduce(
      (total, account) => total + account.reserved,
      0,
    ),
    last30Days: {
      earned: sum(
        recent.filter((row) => EARNING.includes(row.type) && row.coins > 0),
      ),
      redeemed: -sum(
        recent.filter((row) => row.type === "redeem" && row.state === "spent"),
      ),
      returned: sum(recent.filter((row) => row.type === "redeem_return")),
      reversed: -sum(recent.filter((row) => row.type === "reversal")),
      adjusted: sum(recent.filter((row) => row.type === "adjustment")),
      expired: -sum(recent.filter((row) => row.type === "expiry")),
      ordersWithCoins: recent.filter(
        (row) => row.type === "redeem" && row.state !== "released",
      ).length,
    },
  };
}

// --- Routes (6) ----------------------------------------------------------------

export function registerRewards(router: Router): void {
  const base = "/v1/admin/rewards";

  router.get(`${base}/settings`, { permission: "rewards.read" }, (ctx) =>
    json({ settings: ctx.db.rewardsSettings }),
  );
  router.put(
    `${base}/settings`,
    { permission: "rewards.manage" },
    async (ctx) => {
      const input = await ctx.body(rewardsSettingsBody);
      const { startsAt, endsAt } = input.earning.campaign;
      if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
        throw fail(
          400,
          "REWARDS_SETTINGS_INVALID",
          "The campaign ends before it starts.",
        );
      }
      // The reward is stored as coins per euro and answered as a percentage
      // too; the two fields that are not read any more keep what is stored.
      const stored = ctx.db.rewardsSettings;
      const { order } = input.earning;
      const coinsPerEuro =
        order.percent !== undefined
          ? Math.round(order.percent * 100) / 10_000
          : (order.coinsPerEuro ?? stored.earning.order.coinsPerEuro);
      ctx.db.rewardsSettings = {
        enabled: input.enabled,
        earning: {
          ...input.earning,
          order: {
            enabled: order.enabled,
            coinsPerEuro,
            percent: Math.round(coinsPerEuro * 10_000) / 100,
          },
        },
        redemption: {
          ...input.redemption,
          percentPerCoin:
            input.redemption.percentPerCoin ?? stored.redemption.percentPerCoin,
        },
        expiry: {
          enabled: input.expiry.enabled,
          inactivityMonths:
            input.expiry.inactivityMonths ?? stored.expiry.inactivityMonths,
          validityDays: input.expiry.validityDays ?? stored.expiry.validityDays,
        },
      };
      // The dates of coins that were credited stay as they are.
      return json({ settings: ctx.db.rewardsSettings });
    },
  );

  router.get(`${base}/summary`, { permission: "rewards.read" }, (ctx) => {
    syncAccounts(ctx.db, ctx.now);
    return json(summaryOf(ctx.db, ctx.now));
  });

  router.get(`${base}/accounts`, { permission: "rewards.read" }, (ctx) => {
    syncAccounts(ctx.db, ctx.now);
    const customerId = idParam(ctx.query, "customerId");
    const withBalance = boolParam(ctx.query, "withBalance");
    const rows = ctx.db.rewardAccounts.filter(
      (account) =>
        (!customerId || account.customerId === customerId) &&
        (withBalance === undefined ||
          (withBalance ? account.available > 0 : account.available === 0)),
    );
    return json(
      sortedCursorPage(rows, ctx.query, {
        available: (account) => account.available,
        lastActivityAt: (account) => account.lastActivityAt ?? "",
        createdAt: (account) => account.createdAt,
      }),
    );
  });

  const transactionsOf = (db: Db, customerId: string) =>
    db.rewardTransactions
      .filter((row) => row.customerId === customerId)
      .sort((a, b) =>
        a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1,
      );

  router.get(
    `${base}/accounts/:customerId`,
    { permission: "rewards.read" },
    (ctx) => {
      const customerId = ctx.params.customerId ?? "";
      if (!ctx.db.customers.some((customer) => customer.id === customerId)) {
        throw fail(404, "CUSTOMER_NOT_FOUND", "The customer was not found.");
      }
      // One account is brought up to date when it is opened.
      syncAccount(ctx.db, customerId, ctx.now);
      const account = accountOf(ctx.db, customerId, ctx.now);
      return json({
        account,
        transactions: transactionsOf(ctx.db, customerId).slice(0, 50),
      });
    },
  );

  router.post(
    `${base}/accounts/:customerId/adjust`,
    { permission: "rewards.manage" },
    async (ctx) => {
      const customerId = ctx.params.customerId ?? "";
      if (!ctx.db.customers.some((customer) => customer.id === customerId)) {
        throw fail(404, "CUSTOMER_NOT_FOUND", "The customer was not found.");
      }
      const input = await ctx.body(
        z.strictObject({
          coins: z.number().int().min(-1_000_000).max(1_000_000),
          reason: z.enum(REASONS),
          note: z.string().max(500).optional(),
        }),
      );
      if (input.coins === 0) {
        throw fail(
          400,
          "REWARDS_AMOUNT_INVALID",
          "An adjustment moves at least one coin.",
        );
      }
      const id = newId(ctx.now);
      const transaction = writeRow(
        ctx.db,
        plain(
          "adjustment",
          customerId,
          input.coins,
          `adjustment:${id}`,
          ctx.now,
          {
            id,
            reason: input.reason as RewardAdjustmentReason,
            note: input.note ?? null,
            adminId: ctx.admin.id,
          },
        ),
        ctx.now,
      );
      return json(
        { account: accountOf(ctx.db, customerId, ctx.now), transaction },
        201,
      );
    },
  );

  const filteredTransactions = (ctx: { db: Db; query: URLSearchParams }) => {
    const customerId = idParam(ctx.query, "customerId");
    const type = enumParam(ctx.query, "type", TYPES);
    const orderNumber = ctx.query.get("orderNumber");
    return ctx.db.rewardTransactions.filter(
      (row) =>
        (!customerId || row.customerId === customerId) &&
        (!type || row.type === type) &&
        (!orderNumber || row.orderNumber === orderNumber),
    );
  };
  router.get(
    `${base}/transactions/count`,
    { permission: "rewards.read" },
    (ctx) => json({ total: filteredTransactions(ctx).length }),
  );
  router.get(`${base}/transactions`, { permission: "rewards.read" }, (ctx) => {
    syncAccounts(ctx.db, ctx.now);
    return json(
      sortedCursorPage(filteredTransactions(ctx), ctx.query, {
        createdAt: (row) => row.at,
        type: (row) => row.type,
      }),
    );
  });
}

// --- Demo data -----------------------------------------------------------------

/**
 * The rules of the demo, set before the orders are placed so that the
 * payments earn coins as the seed walks them, and the welcome coins of
 * every registered customer, spendable on their orders.
 */
export function seedRewardsStart(
  db: Db,
  customers: Customer[],
  now: number,
): void {
  db.rewardsSettings = {
    enabled: true,
    earning: {
      order: { enabled: true, coinsPerEuro: 1, percent: 100 },
      welcome: { enabled: true, coins: 100 },
      referral: {
        inviter: { enabled: true, coins: 100 },
        invitee: { enabled: false, coins: 50 },
      },
      review: { enabled: true, coins: 25 },
      campaign: {
        enabled: false,
        multiplier: 2,
        startsAt: null,
        endsAt: null,
        name: null,
      },
    },
    redemption: {
      enabled: true,
      percentPerCoin: 0.01,
      minCoins: null,
      minRedeemValue: null,
      minOrderValue: null,
      maxCoinsPerOrder: null,
      maxDiscount: 500,
      combinableWithDiscountCodes: true,
    },
    expiry: { enabled: true, inactivityMonths: 12, validityDays: 365 },
  };
  for (const customer of customers) {
    earnWelcomeCoins(
      db,
      customer,
      Math.min(Date.parse(customer.createdAt), now - 60 * DAY),
    );
  }
}

/**
 * After the reviews and referrals exist: their coins, one adjustment by
 * hand, and the coins back for goods credited after a delivery.
 */
export function seedRewardsFinish(
  db: Db,
  owner: AdminRecord,
  now: number,
): void {
  for (const review of db.reviews) {
    if (review.status === "published" && review.publishedAt) {
      earnReviewCoins(db, review, Date.parse(review.publishedAt));
    }
  }
  for (const referral of db.referrals) {
    if (referral.status === "qualified" && referral.qualifiedAt) {
      earnReferralCoins(db, referral, Date.parse(referral.qualifiedAt));
    }
  }
  for (const order of db.orders) {
    if (order.payment.creditedAmount > 0) {
      reconcileOrderRewards(db, order, "seed", Date.parse(order.updatedAt));
    }
  }
  const generous = db.rewardAccounts
    .filter((account) => account.available > 0)
    .sort((a, b) => b.available - a.available)[0];
  if (generous) {
    const at = now - 6 * DAY;
    writeRow(
      db,
      plain(
        "adjustment",
        generous.customerId,
        50,
        `adjustment:${newId(at)}`,
        at,
        {
          reason: "goodwill",
          note: "A late delivery in October; the customer was very patient.",
          adminId: owner.id,
        },
      ),
      at,
    );
  }
  // As the daily job leaves them: what is due by now is settled.
  syncAccounts(db, now);
}
