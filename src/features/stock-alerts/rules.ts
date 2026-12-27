import type {
  StockAlert,
  StockAlertCloser,
  StockAlertDemandRow,
  StockAlertProduct,
  StockAlertRun,
  StockAlertRunSkipped,
  StockAlertSource,
  StockAlertStatus,
  StockAlertSummary,
  StockAlertWaitingStatus,
} from "@/lib/api/types";
import type { Tone } from "@/lib/status";

// The words of the back-in-stock page (35) and the pure rules behind its
// badges and buttons. What the API decides (whether a pack size is back,
// who is told) is never worked out here: the panel reads `canOrder` and
// `isBack` and names them.

/** How a pack size somebody waits for stands in the shop right now. */
export type DemandState = "back" | "orderable" | "unavailable";

/**
 * "Back in stock" for `isBack`, "Can be ordered" for `canOrder` alone,
 * otherwise "Not available".
 */
export function demandState(
  row: Pick<StockAlertDemandRow, "isBack" | "canOrder">,
): DemandState {
  if (row.isBack) return "back";
  return row.canOrder ? "orderable" : "unavailable";
}

export const DEMAND_STATE: Record<
  DemandState,
  { label: string; tone: Tone; meaning: string }
> = {
  back: {
    label: "Back in stock",
    tone: "success",
    meaning:
      "It can be ordered and has the units the rules ask for: the emails go out a few seconds after stock comes in, and with the next run.",
  },
  orderable: {
    label: "Can be ordered",
    tone: "attention",
    meaning:
      "It can be ordered, but has fewer units than the rules ask for, so the run tells nobody. “Notify now” does.",
  },
  unavailable: {
    label: "Not available",
    tone: "neutral",
    meaning: "It cannot be ordered at the moment: nobody is told.",
  },
};

/**
 * What the badge of a pack size means. "Back" sends the emails by itself
 * only while the rule "automatic" is on (`automatic` of the summary;
 * `undefined` while it loads).
 */
export function demandMeaning(
  state: DemandState,
  automatic: boolean | undefined,
): string {
  if (state === "back" && automatic === false) {
    return "It can be ordered and has the units the rules ask for, but the emails do not go out by themselves: tell its customers with “Notify now”.";
  }
  return DEMAND_STATE[state].meaning;
}

/**
 * Why "Notify now" cannot work for a row, or `null`. The API has the last
 * word (`409 STOCK_ALERT_NOT_IN_STOCK`); this only spares a call whose
 * answer is known.
 */
export function notifyBlocked(
  row: Pick<StockAlertDemandRow, "canOrder" | "waiting">,
): string | null {
  if (row.waiting === 0) return "Nobody waits for this pack size.";
  if (!row.canOrder) {
    return "This pack size cannot be ordered, so nobody is told about it.";
  }
  return null;
}

/** What the pack size of a row or a request is called. */
export function packName(product: StockAlertProduct): string {
  return product.displayName ?? product.sku;
}

export const SOURCE_LABEL: Record<StockAlertSource, string> = {
  account: "Signed in",
  guest: "Visitor",
};

export const SOURCE_OPTIONS = (
  Object.keys(SOURCE_LABEL) as StockAlertSource[]
).map((value) => ({ value, label: SOURCE_LABEL[value] }));

/**
 * What each status means, for the filter and the detail (35). Since
 * 2026-12-26 only the first two are on record: a request is deleted when
 * its email was sent, when it is taken back and when it waited too long.
 * The last three are ends of requests of before, gone with the next run.
 */
export const STATUS_MEANING: Record<StockAlertStatus, string> = {
  unconfirmed:
    "A visitor asked and has not used the confirmation link yet. It deletes itself after 7 days.",
  active:
    "Waits for the pack size, also while its email is on its way, or after it failed. It is deleted as soon as its email was sent.",
  notified:
    "The email provider has taken the email. A request of before 26 Dec 2026: the next check deletes it.",
  cancelled:
    "Taken back by the customer or an admin, or closed because the pack size left the catalogue. A request of before 26 Dec 2026: the next check deletes it.",
  expired:
    "Waited longer than the rules allow. A request of before 26 Dec 2026: the next check deletes it.",
};

/** The choices of the status filter: the requests on record are the ones that wait. */
export const WAITING_STATUS_OPTIONS: {
  value: StockAlertWaitingStatus;
  label: string;
}[] = [
  { value: "active", label: "Waiting" },
  { value: "unconfirmed", label: "Not confirmed" },
];

/**
 * What cancelling does since 2026-12-26: the request is deleted, and for
 * a visitor the email address with it (the request is the only place it
 * is kept). A customer's address belongs to the account and stays.
 */
export function cancelText(alert: Pick<StockAlert, "source">): string {
  return alert.source === "guest"
    ? "The request is deleted, and the email address with it: it is kept nowhere else. The visitor is not told when the pack size is back, and can ask again in the shop at any time."
    : "The request is deleted. The account and its email address stay. The customer is not told when the pack size is back, and can ask again in the shop at any time.";
}

/**
 * A request that still waits although its email was tried: the email failed
 * for good, and nobody is recorded as told who was not (35).
 */
export function emailFailed(
  alert: Pick<StockAlert, "status"> & {
    notification: Pick<
      NonNullable<StockAlert["notification"]>,
      "status"
    > | null;
  },
): boolean {
  return alert.status === "active" && alert.notification?.status === "failed";
}

/** What to do about it. The message itself is retried in the list of messages. */
export const FAILED_EMAIL_HINT =
  "The email failed. “Notify now” on this pack size sends it again.";

/** Only a request that still waits can be taken back, which deletes it (35: cancel). */
export function canCancel(status: StockAlertStatus): boolean {
  return status === "unconfirmed" || status === "active";
}

const CLOSER: Record<StockAlertCloser, string> = {
  customer: "The customer",
  admin: "An admin",
  system: "The shop, by itself",
};

/** Who closed a request, with the admin's name where the API gives it. */
export function closedByText(
  alert: Pick<StockAlert, "closedBy" | "closedByAdmin">,
): string | null {
  if (!alert.closedBy) return null;
  if (alert.closedBy === "admin" && alert.closedByAdmin) {
    return alert.closedByAdmin.name;
  }
  return CLOSER[alert.closedBy];
}

/** How the customers were told: by the run, or by an admin's "Notify now". */
export function triggerText(
  alert: Pick<StockAlert, "trigger" | "notifiedBy">,
): string | null {
  if (!alert.trigger) return null;
  if (alert.trigger === "automatic") return "By itself, when it came back";
  return alert.notifiedBy
    ? `By hand, ${alert.notifiedBy.name}`
    : "By hand, with “Notify now”";
}

/** The numbers of a run, in the order the API names them. */
export const RUN_FIGURES: {
  key: Exclude<keyof StockAlertRun, "skipped">;
  label: string;
  meaning: string;
}[] = [
  {
    key: "checked",
    label: "Pack sizes checked",
    meaning: "Pack sizes somebody waits for.",
  },
  { key: "back", label: "Back", meaning: "Of those, the ones that are back." },
  {
    key: "queued",
    label: "Emails queued",
    meaning: "One per customer who was told.",
  },
  {
    key: "expired",
    label: "Deleted: waited too long",
    meaning: "Requests that waited longer than the rules allow.",
  },
  {
    key: "removed",
    label: "Deleted: pack size gone",
    meaning: "Requests whose pack size left the catalogue.",
  },
  {
    key: "purged",
    label: "Old finished requests deleted",
    meaning:
      "Requests that had ended before 26 Dec 2026 and were still on record.",
  },
];

/** How many requests a run deleted: too old, without a pack size, or ended long ago. */
export function runDeleted(run: StockAlertRun): number {
  return run.expired + run.removed + (run.purged ?? 0);
}

/**
 * `{ checked: 4, back: 1, … }` as a sentence: "4 checked, 1 back, 12
 * queued, 2 requests deleted". The three kinds of deleted requests stand
 * one by one under "The last check".
 */
export function runText(run: StockAlertRun): string {
  const deleted = runDeleted(run);
  return [
    `${run.checked.toLocaleString("en")} checked`,
    `${run.back.toLocaleString("en")} back`,
    `${run.queued.toLocaleString("en")} queued`,
    `${deleted.toLocaleString("en")} ${deleted === 1 ? "request" : "requests"} deleted`,
  ].join(", ");
}

/**
 * Why a run looked at no pack size (35: `run.skipped`), in place of its
 * five numbers. The switch is named as the Rules tab names it.
 */
export const RUN_SKIPPED: Record<StockAlertRunSkipped, string> = {
  disabled: "Back-in-stock emails are switched off.",
  automatic_off:
    "The emails are not sent automatically, so nothing was checked. Switch on “Send by themselves when a pack size is back” in the rules, or use “Notify now”.",
};

/** The rule that keeps a run from looking at anything, as the summary has it. */
function ruleOff(
  summary: Pick<StockAlertSummary, "enabled" | "automatic"> | undefined,
): StockAlertRunSkipped | null {
  if (!summary) return null;
  if (!summary.enabled) return "disabled";
  return summary.automatic ? null : "automatic_off";
}

/**
 * Why a run looked at nothing: what the run itself says, or, for an answer
 * without `skipped`, what the summary says while the run did nothing.
 */
export function runSkipped(
  run: StockAlertRun,
  summary: Pick<StockAlertSummary, "enabled" | "automatic"> | undefined,
): StockAlertRunSkipped | null {
  if (run.skipped) return run.skipped;
  if (run.checked > 0 || run.queued > 0) return null;
  return ruleOff(summary);
}

const emails = (count: number) =>
  `${count.toLocaleString("en")} ${count === 1 ? "email is" : "emails are"}`;

/**
 * What "Notify now" did, from its four numbers (35): "3 emails are being
 * sent, 1 failed email is being sent again, 2 are still on their way from
 * before." `retried` and `pending` are 0 for an answer without them.
 */
export function notifiedText(result: {
  waiting: number;
  queued: number;
  retried?: number;
  pending?: number;
}): string {
  const { waiting, queued, retried = 0, pending = 0 } = result;
  if (waiting === 0) return "Nobody was waiting for this pack size.";
  const parts: string[] = [];
  if (queued > 0) parts.push(`${emails(queued)} being sent`);
  if (retried > 0) {
    parts.push(
      `${retried.toLocaleString("en")} failed ${retried === 1 ? "email is" : "emails are"} being sent again`,
    );
  }
  if (pending > 0) {
    parts.push(
      `${pending.toLocaleString("en")} ${pending === 1 ? "is still on its way" : "are still on their way"} from before`,
    );
  }
  if (parts.length === 0) {
    return "Everybody who waits has an email on its way or was told already.";
  }
  return `${parts.join(", ")}.`;
}

/** Whether "Notify now" put an email on its way with this call. */
export function notifySentSomething(result: {
  queued: number;
  retried?: number;
}): boolean {
  return result.queued + (result.retried ?? 0) > 0;
}
