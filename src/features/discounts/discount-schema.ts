import { z } from "zod";
import { hasErrorCode } from "@/lib/api/errors";
import {
  CUSTOMER_ELIGIBILITIES,
  DISCOUNT_RULES,
  type DiscountCode,
  type DiscountInput,
  type DiscountPatch,
} from "@/lib/api/types";
import { berlinToIso, toLocalInput } from "@/lib/format/dates";
import { centsToInput, formatMoney, parseEuros } from "@/lib/format/money";

// The rules of the API for a discount code (26, sections 2 and 7): the
// text of the code, a whole percent or an amount, an optional minimum,
// period and limit. The form holds text; the schema says what is wrong in
// the admin's words and the converters make what the API wants.

const CODE = /^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max.toLocaleString("en")} characters.`);

/** A German date and time as typed, or nothing. */
const moment = z
  .string()
  .refine(
    (value) => value === "" || berlinToIso(value) !== null,
    "Enter a date and a time, or leave it empty.",
  );

const WHOLE = /^\d+$/;

// --- The email addresses of a code (section 2.2) -------------------------------------

const address = z.email();

/** An address as the API stores and compares it: trimmed, in lower case. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** What was typed or pasted, as single entries: commas, spaces and line breaks separate. */
export function splitEmails(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map(normalizeEmail)
    .filter(Boolean);
}

/** `null`, or what is wrong with one address by itself. */
export function emailProblem(value: string): string | null {
  const email = normalizeEmail(value);
  if (email === "") return "Enter the address, or remove it from the list.";
  if (email.length > DISCOUNT_RULES.emailMaxLength) {
    return `An address has at most ${DISCOUNT_RULES.emailMaxLength} characters.`;
  }
  return address.safeParse(email).success
    ? null
    : "This is not an email address.";
}

export const EMAIL_REPEATED = "This address is on the list already.";
export const EMAILS_MISSING = "Add at least one email address.";

/**
 * What is wrong with each address of a list, in its order: no address, or
 * one the list has further up already. Capitals and spaces around an
 * address do not count, as for the API.
 */
export function emailProblems(list: readonly string[]): (string | null)[] {
  const seen = new Set<string>();
  return list.map((value) => {
    const problem = emailProblem(value);
    if (problem) return problem;
    const email = normalizeEmail(value);
    if (seen.has(email)) return EMAIL_REPEATED;
    seen.add(email);
    return null;
  });
}

export const discountSchema = z
  .object({
    /** Upper case as typed; empty with `generate` on a new code. */
    code: z.string().trim().toUpperCase(),
    /** A new code only: the API makes the text. */
    generate: z.boolean(),
    note: text(DISCOUNT_RULES.noteMaxLength),
    type: z.enum(["percent", "fixed", "free_delivery"]),
    /** A whole percent, or euros. A free-delivery code has no value: 0 is sent (34). */
    value: z.string().trim(),
    appliesToSaleItems: z.boolean(),
    /** Every product, or the products of some categories and brands (section 2.1). */
    scopeMode: z.enum(["all", "selected"]),
    /** The ids of the categories; counted with `scopeMode: "selected"` only. */
    categoryIds: z.array(z.string()).max(DISCOUNT_RULES.scopeMax),
    /** The names of the brands; counted with `scopeMode: "selected"` only. */
    brands: z.array(z.string()).max(DISCOUNT_RULES.scopeMax),
    /** Who may use the code (section 2.2). */
    customerEligibility: z.enum(CUSTOMER_ELIGIBILITIES),
    /** The addresses as typed; counted with `customerEligibility: "emails"` only. */
    eligibleEmails: z.array(z.string()),
    /** What stands in the field that adds addresses; never sent. */
    emailEntry: z.string(),
    /** Euros, or nothing. */
    minOrderValue: z.string().trim(),
    startsAt: moment,
    expiresAt: moment,
    /** A whole number, or nothing. */
    maxUses: z.string().trim(),
    oncePerCustomer: z.boolean(),
    isActive: z.boolean(),
  })
  .superRefine((values, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });

    if (!values.generate) {
      if (values.code === "") {
        issue("code", "Enter the code, or let the API generate one.");
      } else if (
        values.code.length < DISCOUNT_RULES.codeMinLength ||
        values.code.length > DISCOUNT_RULES.codeMaxLength
      ) {
        issue(
          "code",
          `${DISCOUNT_RULES.codeMinLength} to ${DISCOUNT_RULES.codeMaxLength} characters.`,
        );
      } else if (!CODE.test(values.code)) {
        issue(
          "code",
          "Letters, digits and hyphens, starting and ending with a letter or digit. Example: DIWALI10",
        );
      }
    }

    if (values.type === "free_delivery") {
      // Nothing comes off the goods, so there is no value to check.
    } else if (values.type === "percent") {
      if (!WHOLE.test(values.value)) {
        issue(
          "value",
          values.value === ""
            ? "Enter the percentage."
            : "Enter a whole percentage. Example: 10",
        );
      } else {
        const percent = Number(values.value);
        if (
          percent < DISCOUNT_RULES.percentMin ||
          percent > DISCOUNT_RULES.percentMax
        ) {
          issue(
            "value",
            `Between ${DISCOUNT_RULES.percentMin} and ${DISCOUNT_RULES.percentMax} percent.`,
          );
        }
      }
    } else {
      const cents = parseEuros(values.value);
      if (cents === null) {
        issue(
          "value",
          values.value === ""
            ? "Enter the amount."
            : "This is not an amount. Example: 5.00",
        );
      } else if (cents < DISCOUNT_RULES.fixedMin) {
        issue("value", `At least ${formatMoney(DISCOUNT_RULES.fixedMin)}.`);
      } else if (cents > DISCOUNT_RULES.fixedMax) {
        issue("value", `At most ${formatMoney(DISCOUNT_RULES.fixedMax)}.`);
      }
    }

    if (
      values.type !== "free_delivery" &&
      values.scopeMode === "selected" &&
      values.categoryIds.length + values.brands.length === 0
    ) {
      issue(
        "categoryIds",
        "Choose at least one category or brand, or let the code apply to all products.",
      );
    }

    if (values.customerEligibility === "emails") {
      const count = values.eligibleEmails.length;
      if (values.emailEntry.trim() !== "") {
        // Typed, but not on the list: a save would drop it without a word.
        issue(
          "emailEntry",
          "Choose Add to put this on the list, or clear the field.",
        );
      } else if (count === 0) {
        issue("eligibleEmails", EMAILS_MISSING);
      }
      if (count > DISCOUNT_RULES.eligibleEmailsMax) {
        issue(
          "eligibleEmails",
          `At most ${DISCOUNT_RULES.eligibleEmailsMax} addresses: remove ${(count - DISCOUNT_RULES.eligibleEmailsMax).toLocaleString("en")}.`,
        );
      }
      emailProblems(values.eligibleEmails).forEach((problem, index) => {
        if (problem) {
          context.addIssue({
            code: "custom",
            path: ["eligibleEmails", index],
            message: problem,
          });
        }
      });
    }

    if (values.minOrderValue !== "") {
      const cents = parseEuros(values.minOrderValue);
      if (cents === null) {
        issue("minOrderValue", "This is not an amount. Example: 25.00");
      } else if (cents < 1) {
        issue("minOrderValue", "At least €0.01, or leave it empty.");
      } else if (cents > DISCOUNT_RULES.minOrderValueMax) {
        issue(
          "minOrderValue",
          `At most ${formatMoney(DISCOUNT_RULES.minOrderValueMax)}.`,
        );
      }
    }

    if (values.maxUses !== "") {
      if (!WHOLE.test(values.maxUses)) {
        issue("maxUses", "Enter a whole number, or leave it empty.");
      } else {
        const uses = Number(values.maxUses);
        if (
          uses < DISCOUNT_RULES.maxUsesMin ||
          uses > DISCOUNT_RULES.maxUsesMax
        ) {
          issue(
            "maxUses",
            `Between ${DISCOUNT_RULES.maxUsesMin} and ${DISCOUNT_RULES.maxUsesMax.toLocaleString("en")}.`,
          );
        }
      }
    }

    const start = values.startsAt && berlinToIso(values.startsAt);
    const end = values.expiresAt && berlinToIso(values.expiresAt);
    if (start && end && Date.parse(end) <= Date.parse(start)) {
      issue("expiresAt", "The end must come after the start.");
    }
  });

export type DiscountFormValues = z.input<typeof discountSchema>;

/** What a value is typed as: a percent as a whole number, cents as euros, nothing for free delivery. */
function valueInput(code: Pick<DiscountCode, "type" | "value">): string {
  if (code.type === "free_delivery") return "";
  return code.type === "percent"
    ? String(code.value)
    : centsToInput(code.value);
}

export function discountDefaults(code?: DiscountCode): DiscountFormValues {
  return {
    code: code?.code ?? "",
    generate: false,
    note: code?.note ?? "",
    type: code?.type ?? "percent",
    value: code ? valueInput(code) : "",
    appliesToSaleItems: code?.appliesToSaleItems ?? true,
    scopeMode: code && code.scope.kind !== "all" ? "selected" : "all",
    categoryIds: code?.scope.categories.map((category) => category.id) ?? [],
    brands: code?.scope.brands ?? [],
    // A code made before 2026-12-24 answers `all` and no address.
    customerEligibility: code?.customerEligibility ?? "all",
    eligibleEmails: [...(code?.eligibleEmails ?? [])],
    emailEntry: "",
    minOrderValue: centsToInput(code?.minOrderValue ?? null),
    startsAt: toLocalInput(code?.startsAt ?? null),
    expiresAt: toLocalInput(code?.expiresAt ?? null),
    maxUses:
      code?.maxUses === null || code === undefined ? "" : String(code.maxUses),
    oncePerCustomer: code?.oncePerCustomer ?? false,
    isActive: code?.isActive ?? true,
  };
}

/** The checked values as the API counts them: cents or a percent, instants, numbers. */
interface Complete {
  code: string;
  note: string;
  type: DiscountCode["type"];
  value: number;
  appliesToSaleItems: boolean;
  /** Both empty: the code is for all products. */
  categoryIds: string[];
  brands: string[];
  customerEligibility: DiscountCode["customerEligibility"];
  /** Empty unless the code is for some email addresses. */
  eligibleEmails: string[];
  minOrderValue: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  oncePerCustomer: boolean;
  isActive: boolean;
}

/** The same entries, in whatever order: a scope is a set. */
function sameEntries(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry) => b.includes(entry));
}

/** The same entries in the same order: the API keeps the addresses as they were sent. */
function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

function complete(values: DiscountFormValues): Complete {
  const scoped =
    values.type !== "free_delivery" && values.scopeMode === "selected";
  return {
    code: values.code.trim().toUpperCase(),
    note: values.note.trim(),
    type: values.type,
    // Free delivery takes nothing off the goods: its value is 0 (34).
    value:
      values.type === "free_delivery"
        ? 0
        : values.type === "percent"
          ? Number(values.value)
          : (parseEuros(values.value) ?? 0),
    appliesToSaleItems: values.appliesToSaleItems,
    // Free delivery is for the order: it cannot be limited to products.
    categoryIds: scoped ? values.categoryIds : [],
    brands: scoped ? values.brands : [],
    customerEligibility: values.customerEligibility,
    // The API keeps addresses for `emails` only: the other kinds send none.
    eligibleEmails:
      values.customerEligibility === "emails"
        ? values.eligibleEmails.map(normalizeEmail).filter(Boolean)
        : [],
    minOrderValue:
      values.minOrderValue.trim() === ""
        ? null
        : parseEuros(values.minOrderValue),
    startsAt: values.startsAt ? berlinToIso(values.startsAt) : null,
    expiresAt: values.expiresAt ? berlinToIso(values.expiresAt) : null,
    maxUses: values.maxUses.trim() === "" ? null : Number(values.maxUses),
    oncePerCustomer: values.oncePerCustomer,
    isActive: values.isActive,
  };
}

/** What `POST /discounts` gets: what is empty is left out; no `code` when generated. */
export function toDiscountInput(values: DiscountFormValues): DiscountInput {
  const all = complete(values);
  const input: DiscountInput = {
    type: all.type,
    value: all.value,
    customerEligibility: all.customerEligibility,
    oncePerCustomer: all.oncePerCustomer,
    isActive: all.isActive,
  };
  // "Products on sale" means nothing for a code that leaves the goods alone.
  if (all.type !== "free_delivery") {
    input.appliesToSaleItems = all.appliesToSaleItems;
  }
  // A code for some products names both lists; one of them may be empty.
  if (all.categoryIds.length + all.brands.length > 0) {
    input.categoryIds = all.categoryIds;
    input.brands = all.brands;
  }
  if (all.customerEligibility === "emails") {
    input.eligibleEmails = all.eligibleEmails;
  }
  if (!values.generate && all.code) input.code = all.code;
  if (all.note) input.note = all.note;
  if (all.minOrderValue !== null) input.minOrderValue = all.minOrderValue;
  if (all.startsAt) input.startsAt = all.startsAt;
  if (all.expiresAt) input.expiresAt = all.expiresAt;
  if (all.maxUses !== null) input.maxUses = all.maxUses;
  return input;
}

/** What `PATCH /discounts/{id}` gets: only what changed; an emptied optional field as `null`. */
export function toDiscountPatch(
  values: DiscountFormValues,
  code: DiscountCode,
): DiscountPatch {
  const next = complete(values);
  const before = complete(discountDefaults(code));
  const patch: DiscountPatch = {};
  if (next.code !== before.code) patch.code = next.code;
  if (next.note !== before.note) patch.note = next.note;
  if (next.type !== before.type || next.value !== before.value) {
    patch.type = next.type;
    patch.value = next.value;
  }
  if (
    next.type !== "free_delivery" &&
    next.appliesToSaleItems !== before.appliesToSaleItems
  ) {
    patch.appliesToSaleItems = next.appliesToSaleItems;
  }
  // A list that changed is sent whole and replaces the one that was
  // there; an emptied one is sent as `[]`.
  if (!sameEntries(next.categoryIds, before.categoryIds)) {
    patch.categoryIds = next.categoryIds;
  }
  if (!sameEntries(next.brands, before.brands)) patch.brands = next.brands;
  // Who the code is for. Another kind than `emails` is sent alone: the API
  // removes the addresses with it. The addresses are sent whole, when they
  // changed or when the code had none because it was of another kind.
  const kindChanged = next.customerEligibility !== before.customerEligibility;
  if (kindChanged) patch.customerEligibility = next.customerEligibility;
  if (
    next.customerEligibility === "emails" &&
    (kindChanged || !sameList(next.eligibleEmails, before.eligibleEmails))
  ) {
    patch.eligibleEmails = next.eligibleEmails;
  }
  if (next.minOrderValue !== before.minOrderValue) {
    patch.minOrderValue = next.minOrderValue;
  }
  if (next.startsAt !== before.startsAt) patch.startsAt = next.startsAt;
  if (next.expiresAt !== before.expiresAt) patch.expiresAt = next.expiresAt;
  if (next.maxUses !== before.maxUses) patch.maxUses = next.maxUses;
  if (next.oncePerCustomer !== before.oncePerCustomer) {
    patch.oncePerCustomer = next.oncePerCustomer;
  }
  if (next.isActive !== before.isActive) patch.isActive = next.isActive;
  return patch;
}

/**
 * True when saving these values takes the email addresses off a code: it
 * has some, and it is no longer for "Specific email addresses".
 */
export function losesEmails(patch: DiscountPatch, code: DiscountCode): boolean {
  return (
    code.customerEligibility === "emails" &&
    code.eligibleEmails.length > 0 &&
    patch.customerEligibility !== undefined &&
    patch.customerEligibility !== "emails"
  );
}

/** The field a documented refusal of the API belongs to. */
export function discountErrorField(
  error: unknown,
): "code" | "value" | "expiresAt" | "categoryIds" | "eligibleEmails" | null {
  if (hasErrorCode(error, "DISCOUNT_CODE_TAKEN")) return "code";
  if (hasErrorCode(error, "DISCOUNT_IN_USE")) return "code";
  if (hasErrorCode(error, "DISCOUNT_VALUE_INVALID")) return "value";
  if (hasErrorCode(error, "DISCOUNT_SCHEDULE_INVALID")) return "expiresAt";
  if (hasErrorCode(error, "DISCOUNT_SCOPE_INVALID")) return "categoryIds";
  if (hasErrorCode(error, "DISCOUNT_ELIGIBILITY_INVALID")) {
    return "eligibleEmails";
  }
  return null;
}
