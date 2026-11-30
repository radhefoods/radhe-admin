import type {
  StockAlert,
  StockAlertCloser,
  StockAlertDemandRow,
  StockAlertProduct,
  StockAlertRun,
  StockAlertSource,
  StockAlertStatus,
  StockAlertSummary,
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
      "It can be ordered and has the units the rules ask for: the emails go out with the next run.",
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

/** What each status means, for the filter and the detail (35). */
export const STATUS_MEANING: Record<StockAlertStatus, string> = {
  unconfirmed:
    "A visitor asked and has not used the confirmation link yet. It deletes itself after 7 days.",
  active: "Waits for the pack size.",
  notified: "The email is queued or sent.",
  cancelled:
    "Taken back by the customer or an admin, or closed because the pack size left the catalogue.",
  expired: "Waited longer than the rules allow.",
};

/** Only a request that still waits can be taken back (35: cancel). */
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

/** The five numbers of a run, in the order the API names them. */
export const RUN_FIGURES: {
  key: keyof StockAlertRun;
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
    label: "Requests lapsed",
    meaning: "They waited longer than the rules allow.",
  },
  {
    key: "removed",
    label: "Requests closed",
    meaning: "Their pack size left the catalogue.",
  },
];

/** `{ checked: 4, back: 1, … }` as a sentence: "4 checked, 1 back, …". */
export function runText(run: StockAlertRun): string {
  return [
    `${run.checked.toLocaleString("en")} checked`,
    `${run.back.toLocaleString("en")} back`,
    `${run.queued.toLocaleString("en")} queued`,
    `${run.expired.toLocaleString("en")} lapsed`,
    `${run.removed.toLocaleString("en")} closed`,
  ].join(", ");
}

/**
 * Why a run queues nothing although it runs: the feature is off, or the
 * emails only go out by hand. `null` when the run sends.
 */
export function runSendsNothing(
  summary: Pick<StockAlertSummary, "enabled" | "automatic"> | undefined,
): string | null {
  if (!summary) return null;
  if (!summary.enabled) {
    return "Back-in-stock emails are switched off, so a check queues nothing. It still closes requests that waited too long.";
  }
  if (!summary.automatic) {
    return "The emails do not go out by themselves, so a check queues nothing. Tell the customers of a pack size with “Notify now”.";
  }
  return null;
}

/** "3 of 5 customers are being told." */
export function notifiedText(result: { waiting: number; queued: number }) {
  const { waiting, queued } = result;
  if (waiting === 0) return "Nobody was waiting for this pack size.";
  return `${queued.toLocaleString("en")} of ${waiting.toLocaleString("en")} ${waiting === 1 ? "customer is" : "customers are"} being told.`;
}
