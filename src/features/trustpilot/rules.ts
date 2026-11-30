import type {
  Locale,
  TrustpilotCheck,
  TrustpilotConfigured,
  TrustpilotInvitationReason,
  TrustpilotInvitationStatus,
  TrustpilotStatistics,
  TrustpilotStatus,
  TrustpilotTemplate,
} from "@/lib/api/types";
import { humanize } from "@/lib/status";

// The words of the Trustpilot page (36) and the pure rules behind its rows
// and buttons.
//
// Two things hold everywhere on that page. The account lives on the server:
// the panel shows whether each part is set and the names of the variables,
// never a value, and has no field for one. And every customer is invited
// alike: nothing here filters by rating, withdraws in bulk, or words an
// invitation as a favour for pleased customers.

/** The four parts of the account, with the variable of the server each one is. */
export const ACCOUNT_PARTS: {
  key: keyof TrustpilotConfigured;
  label: string;
  variable: string;
  neededFor: string;
}[] = [
  {
    key: "apiKey",
    label: "API key",
    variable: "TRUSTPILOT_API_KEY",
    neededFor: "The figures and the invitations",
  },
  {
    key: "apiSecret",
    label: "API secret",
    variable: "TRUSTPILOT_API_SECRET",
    neededFor: "The invitations",
  },
  {
    key: "businessUnitId",
    label: "Business unit",
    variable: "TRUSTPILOT_BUSINESS_UNIT_ID",
    neededFor: "The figures and the invitations",
  },
  {
    key: "businessUserId",
    label: "Business user",
    variable: "TRUSTPILOT_BUSINESS_USER_ID",
    neededFor: "The invitations",
  },
];

/** The three parts of the test of the connection. */
export const CHECK_PARTS: {
  key: keyof Pick<
    TrustpilotCheck,
    "publicData" | "authentication" | "invitations"
  >;
  label: string;
  meaning: string;
}[] = [
  {
    key: "publicData",
    label: "Public data",
    meaning:
      "The profile, read with the API key. Needed for the figures and reviews in the shop.",
  },
  {
    key: "authentication",
    label: "Access token",
    meaning: "Asked for with the key and the secret. Needed for invitations.",
  },
  {
    key: "invitations",
    label: "Invitation API",
    meaning:
      "The invitation templates, read with the token. Needed for invitations.",
  },
];

/**
 * Why a switch cannot be switched on, or `null`. A switch that is on can
 * always be switched off: only switching on needs the account.
 */
export function switchBlocked(
  part: "display" | "invitations",
  status: Pick<TrustpilotStatus, "missing"> | undefined,
): string | null {
  const missing = status?.missing[part] ?? [];
  if (missing.length === 0) return null;
  return `Set on the server first: ${missing.join(", ")}.`;
}

/** Whether the last test found the Invitation API working (36: needed before invitations go on). */
export function invitationsTested(
  status: Pick<TrustpilotStatus, "check"> | undefined,
): boolean {
  return status?.check?.invitations.ok === true;
}

export const STATUS_MEANING: Record<TrustpilotInvitationStatus, string> = {
  scheduled: "Waits until it is due.",
  sending: "Trustpilot is being asked right now.",
  sent: "Trustpilot accepted it and emails the customer.",
  failed: "Trustpilot refused it, or six attempts did not get through.",
  skipped: "Not due at all, by the rules that hold for every order.",
  cancelled: "Withdrawn before it went out.",
};

const REASON_LABEL: Record<TrustpilotInvitationReason, string> = {
  recently_invited: "The same address was invited recently",
  no_address: "The order has no email address",
  not_paid: "Nothing was paid for the order",
  order_cancelled: "The order was cancelled",
  order_not_delivered: "The delivery was taken back",
  order_gone: "The order no longer exists",
  too_late: "It was due for more than 30 days",
  account_closed: "The account was closed",
  by_admin: "Withdrawn by an admin",
};

/** Why an invitation was skipped or withdrawn, in words. */
export function reasonText(reason: string | null): string | null {
  if (!reason) return null;
  return REASON_LABEL[reason as TrustpilotInvitationReason] ?? humanize(reason);
}

/** Only a failed invitation can be sent again (36: retry). */
export function canRetry(status: TrustpilotInvitationStatus): boolean {
  return status === "failed";
}

/** Only an invitation that waits can be withdrawn (36: cancel). */
export function canWithdraw(status: TrustpilotInvitationStatus): boolean {
  return status === "scheduled";
}

/** What a template is called in a list: its name, its language, whether it is a default. */
export function templateLabel(template: TrustpilotTemplate): string {
  const notes = [
    template.locale ?? template.language,
    template.isDefaultTemplate ? "default of the account" : null,
  ].filter(Boolean);
  return notes.length > 0
    ? `${template.name} (${notes.join(", ")})`
    : template.name;
}

/**
 * The templates offered for a language: those of the language first, and
 * the one that is saved even when Trustpilot no longer lists it, so that
 * saving the form never drops a choice by accident.
 */
export function templateChoices(
  templates: readonly TrustpilotTemplate[] | undefined,
  locale: Locale,
  saved: string | null,
): { value: string; label: string }[] {
  const list = templates ?? [];
  const own = list.filter((item) => item.language === locale);
  const others = list.filter((item) => item.language !== locale);
  const choices = [...own, ...others].map((item) => ({
    value: item.id,
    label: templateLabel(item),
  }));
  if (saved && !choices.some((choice) => choice.value === saved)) {
    choices.push({ value: saved, label: `Template ${saved}` });
  }
  return choices;
}

/** The reviews by number of stars, five first, with the share of each. */
export function distributionRows(
  statistics: Pick<TrustpilotStatistics, "distribution">,
): { stars: number; count: number; share: number }[] {
  const distribution = statistics.distribution;
  if (!distribution) return [];
  const total = ([1, 2, 3, 4, 5] as const).reduce(
    (sum, stars) => sum + (distribution[String(stars) as "1"] ?? 0),
    0,
  );
  return ([5, 4, 3, 2, 1] as const).map((stars) => {
    const count = distribution[String(stars) as "1"] ?? 0;
    return { stars, count, share: total > 0 ? count / total : 0 };
  });
}

/** The TrustScore as Trustpilot writes it: one decimal. */
export function formatScore(score: number | null): string {
  return score === null ? "—" : score.toFixed(1);
}
