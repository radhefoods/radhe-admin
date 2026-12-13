import { z } from "zod";
import { hasErrorCode } from "@/lib/api/errors";
import {
  ACCOUNTING_CAMPAIGN_STATUSES,
  ACCOUNTING_MONEY_MAX_CENTS,
  type AccountingCampaign,
  type AccountingCampaignInput,
  type AccountingCampaignPatch,
  type AccountingCampaignStatus,
  type AccountingDay,
  type Cents,
  type Id,
} from "@/lib/api/types";
import { centsToInput, formatMoney, parseEuros } from "@/lib/format/money";

// The rules of the API for a campaign (38, section 12; the comments of
// `AccountingCampaignInput`). The form holds text; the schema says what is
// wrong in plain words and the converters make what the API takes. The
// budget is typed in euros and sent in cents: nothing else is worked out.

export const CAMPAIGN_RULES = {
  nameMin: 2,
  nameMax: 120,
  objectiveMax: 300,
  notesMax: 1000,
  /** Discount codes of one campaign. */
  codesMax: 50,
  /** Orders assigned by hand to one campaign. */
  ordersMax: 2000,
  /** One discount code or one order number. */
  entryMax: 40,
} as const;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * What a list field holds: one entry per line, or separated by commas,
 * semicolons or spaces; none twice.
 */
export function entriesOf(text: string, upperCase = false): string[] {
  const entries = text
    .split(/[\s,;]+/)
    .map((entry) => (upperCase ? entry.trim().toUpperCase() : entry.trim()))
    .filter((entry) => entry !== "");
  return [...new Set(entries)];
}

export const campaignSchema = z
  .object({
    name: z.string().trim(),
    /** A marketing channel of the option list. */
    channelId: z.string(),
    objective: z.string().trim(),
    startDate: z.string(),
    /** Empty: without end. */
    endDate: z.string(),
    /** Euros, or nothing: no budget. */
    budget: z.string().trim(),
    status: z.enum(ACCOUNTING_CAMPAIGN_STATUSES),
    /** One per line. */
    discountCodes: z.string(),
    /** One per line. */
    orderNumbers: z.string(),
    notes: z.string().trim(),
  })
  .superRefine((values, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });

    if (values.name.length < CAMPAIGN_RULES.nameMin) {
      issue(
        "name",
        values.name === ""
          ? "Enter the name of the campaign."
          : `At least ${CAMPAIGN_RULES.nameMin} characters.`,
      );
    } else if (values.name.length > CAMPAIGN_RULES.nameMax) {
      issue("name", `At most ${CAMPAIGN_RULES.nameMax} characters.`);
    }

    if (values.channelId === "") issue("channelId", "Choose the channel.");

    if (values.objective.length > CAMPAIGN_RULES.objectiveMax) {
      issue("objective", `At most ${CAMPAIGN_RULES.objectiveMax} characters.`);
    }

    const starts = DAY.test(values.startDate);
    if (!starts) issue("startDate", "Choose the day the campaign starts.");
    if (values.endDate !== "") {
      if (!DAY.test(values.endDate)) {
        issue("endDate", "Choose a day, or leave it empty.");
      } else if (starts && values.endDate < values.startDate) {
        issue("endDate", "The end must not come before the start.");
      }
    }

    if (values.budget !== "") {
      const cents = parseEuros(values.budget);
      if (cents === null) {
        issue("budget", "This is not an amount. Example: 250.00");
      } else if (cents > ACCOUNTING_MONEY_MAX_CENTS) {
        issue("budget", `At most ${formatMoney(ACCOUNTING_MONEY_MAX_CENTS)}.`);
      }
    }

    const codes = entriesOf(values.discountCodes, true);
    if (codes.length > CAMPAIGN_RULES.codesMax) {
      issue(
        "discountCodes",
        `At most ${CAMPAIGN_RULES.codesMax} discount codes.`,
      );
    } else if (codes.some((code) => code.length > CAMPAIGN_RULES.entryMax)) {
      issue(
        "discountCodes",
        `A discount code has at most ${CAMPAIGN_RULES.entryMax} characters.`,
      );
    }

    const orders = entriesOf(values.orderNumbers);
    if (orders.length > CAMPAIGN_RULES.ordersMax) {
      issue(
        "orderNumbers",
        `At most ${CAMPAIGN_RULES.ordersMax.toLocaleString("en")} orders.`,
      );
    } else if (orders.some((order) => order.length > CAMPAIGN_RULES.entryMax)) {
      issue(
        "orderNumbers",
        `An order number has at most ${CAMPAIGN_RULES.entryMax} characters.`,
      );
    }

    if (values.notes.length > CAMPAIGN_RULES.notesMax) {
      issue(
        "notes",
        `At most ${CAMPAIGN_RULES.notesMax.toLocaleString("en")} characters.`,
      );
    }
  });

export type CampaignFormValues = z.input<typeof campaignSchema>;

/** The form of a new campaign, or of one that exists. */
export function campaignDefaults(
  campaign?: AccountingCampaign,
): CampaignFormValues {
  return {
    name: campaign?.name ?? "",
    channelId: campaign?.channel.id ?? "",
    objective: campaign?.objective ?? "",
    startDate: campaign?.startDate ?? "",
    endDate: campaign?.endDate ?? "",
    budget: centsToInput(campaign?.budget ?? null),
    // The API's own start for a new campaign.
    status: campaign?.status ?? "planned",
    discountCodes: (campaign?.discountCodes ?? []).join("\n"),
    orderNumbers: (campaign?.orderNumbers ?? []).join("\n"),
    notes: campaign?.notes ?? "",
  };
}

/** The checked values as the API counts them. */
interface Complete {
  name: string;
  channelId: Id;
  objective: string;
  startDate: AccountingDay;
  endDate: AccountingDay | null;
  budget: Cents | null;
  status: AccountingCampaignStatus;
  discountCodes: string[];
  orderNumbers: string[];
  notes: string;
}

function complete(values: CampaignFormValues): Complete {
  return {
    name: values.name.trim(),
    channelId: values.channelId,
    objective: values.objective.trim(),
    startDate: values.startDate,
    endDate: values.endDate === "" ? null : values.endDate,
    budget: values.budget.trim() === "" ? null : parseEuros(values.budget),
    status: values.status,
    discountCodes: entriesOf(values.discountCodes, true),
    orderNumbers: entriesOf(values.orderNumbers),
    notes: values.notes.trim(),
  };
}

/** What `POST marketing/campaigns` gets: what is empty is left out. */
export function toCampaignInput(
  values: CampaignFormValues,
): AccountingCampaignInput {
  const all = complete(values);
  const input: AccountingCampaignInput = {
    name: all.name,
    channelId: all.channelId,
    startDate: all.startDate,
    status: all.status,
  };
  if (all.objective) input.objective = all.objective;
  if (all.endDate) input.endDate = all.endDate;
  if (all.budget !== null) input.budget = all.budget;
  if (all.discountCodes.length > 0) input.discountCodes = all.discountCodes;
  if (all.orderNumbers.length > 0) input.orderNumbers = all.orderNumbers;
  if (all.notes) input.notes = all.notes;
  return input;
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((entry, index) => entry === b[index]);

/**
 * What `PATCH marketing/campaigns/{id}` gets: only what changed. An
 * emptied end, budget, objective or note is sent as `null`, which takes it
 * away; a list is sent whole, because it replaces the one before.
 */
export function toCampaignPatch(
  values: CampaignFormValues,
  campaign: AccountingCampaign,
): AccountingCampaignPatch {
  const next = complete(values);
  const before = complete(campaignDefaults(campaign));
  const patch: AccountingCampaignPatch = {};
  if (next.name !== before.name) patch.name = next.name;
  if (next.channelId !== before.channelId) patch.channelId = next.channelId;
  if (next.objective !== before.objective) {
    patch.objective = next.objective === "" ? null : next.objective;
  }
  if (next.startDate !== before.startDate) patch.startDate = next.startDate;
  if (next.endDate !== before.endDate) patch.endDate = next.endDate;
  if (next.budget !== before.budget) patch.budget = next.budget;
  if (next.status !== before.status) patch.status = next.status;
  if (!sameList(next.discountCodes, before.discountCodes)) {
    patch.discountCodes = next.discountCodes;
  }
  if (!sameList(next.orderNumbers, before.orderNumbers)) {
    patch.orderNumbers = next.orderNumbers;
  }
  if (next.notes !== before.notes) {
    patch.notes = next.notes === "" ? null : next.notes;
  }
  return patch;
}

/** The field a documented refusal of the API belongs to. */
export function campaignErrorField(
  error: unknown,
): "channelId" | "endDate" | null {
  if (hasErrorCode(error, "ACCOUNTING_OPTION_NOT_FOUND")) return "channelId";
  if (hasErrorCode(error, "ACCOUNTING_RANGE_INVALID")) return "endDate";
  return null;
}

/**
 * `409 ACCOUNTING_CAMPAIGN_IN_USE` on saving: the discount codes and order
 * numbers another campaign has already, and that campaign
 * (`details { campaignId, taken }`). `null` for every other error.
 */
export function takenBy(
  error: unknown,
): { campaignId: Id | null; taken: string[] } | null {
  if (!hasErrorCode(error, "ACCOUNTING_CAMPAIGN_IN_USE")) return null;
  const details = error.details as
    { campaignId?: unknown; taken?: unknown } | null | undefined;
  const campaignId: unknown = details?.campaignId;
  const taken: unknown = details?.taken;
  return {
    campaignId: typeof campaignId === "string" ? campaignId : null,
    taken: Array.isArray(taken)
      ? taken.filter((entry): entry is string => typeof entry === "string")
      : [],
  };
}

/**
 * `409 ACCOUNTING_CAMPAIGN_IN_USE` on deleting: how many documents name the
 * campaign (`details { documents }`), when the API says so.
 */
export function documentsNaming(error: unknown): number | null {
  if (!hasErrorCode(error, "ACCOUNTING_CAMPAIGN_IN_USE")) return null;
  const details = error.details as { documents?: unknown } | null | undefined;
  const documents: unknown = details?.documents;
  return typeof documents === "number" ? documents : null;
}
