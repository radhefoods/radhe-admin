import type {
  RewardAdjustmentReason,
  RewardTransactionType,
  RewardsSettings,
} from "@/lib/api/types";
import { formatMoney } from "@/lib/format/money";

/** What a row of the ledger is, in the admin's words (REWARDS.md, section 4). */
export const REWARD_TYPE_LABEL: Record<RewardTransactionType, string> = {
  order: "Order paid",
  welcome: "Welcome",
  referral_inviter: "Friend invited",
  referral_invitee: "Invited by a friend",
  review: "Review published",
  redeem: "Redeemed",
  redeem_return: "Returned",
  reversal: "Taken back",
  adjustment: "Adjusted by hand",
  expiry: "Expired",
};

export const REWARD_REASON_LABEL: Record<RewardAdjustmentReason, string> = {
  goodwill: "Goodwill",
  correction: "Correction",
  misuse: "Misuse",
  other: "Other",
};

/** `1,250 coins`, `1 coin`. */
export function coinsText(coins: number): string {
  const count = Math.abs(coins).toLocaleString("en");
  return `${count} ${Math.abs(coins) === 1 ? "coin" : "coins"}`;
}

/**
 * A balance, which may be below zero after coins were taken away:
 * `1,250 coins`, `−30 coins`. `coinsText` names an amount and has no sign.
 */
export function balanceText(coins: number): string {
  return `${coins < 0 ? "−" : ""}${coinsText(coins)}`;
}

/** `+120`, `−59`: a movement of the ledger with its sign. */
export function signedCoins(coins: number): string {
  const count = Math.abs(coins).toLocaleString("en");
  return coins < 0 ? `−${count}` : coins > 0 ? `+${count}` : "0";
}

/** A rate or a percentage as the API stores it, without trailing zeros. */
export function decimalText(value: number, maxDecimals: number): string {
  return value.toLocaleString("en", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

/**
 * The live example next to the reward percentage: "50 %: a payment of
 * €100.00 earns 50 coins". Counted as the API counts: the payment in
 * euros times the percentage, rounded to the nearest coin.
 */
export function earningExample(percent: number): string {
  const paid = 10_000;
  const coins = Math.round((paid * percent) / 10_000);
  return `${decimalText(percent, 2)} %: a payment of ${formatMoney(paid)} earns ${coinsText(coins)}`;
}

/**
 * What coins are worth, fixed in the API since 2026-12-30: "100 coins =
 * €1.00" at one cent per coin.
 */
export function coinValueText(centsPerCoin = 1): string {
  return `100 coins = ${formatMoney(100 * centsPerCoin)}`;
}

/** Whether a campaign runs now, in words for the settings tab. */
export function campaignState(
  campaign: RewardsSettings["earning"]["campaign"],
  now: number,
): "off" | "scheduled" | "running" | "over" | "open" {
  if (!campaign.enabled) return "off";
  const starts = campaign.startsAt ? Date.parse(campaign.startsAt) : null;
  const ends = campaign.endsAt ? Date.parse(campaign.endsAt) : null;
  if (starts !== null && starts > now) return "scheduled";
  if (ends !== null && ends < now) return "over";
  return starts === null && ends === null ? "open" : "running";
}
