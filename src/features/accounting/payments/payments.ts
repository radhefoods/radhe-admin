// Payments & Transactions (38, section 7): the words for the fixed lists
// of the API and what the forms of this screen share. Nothing here works a
// figure out: an amount a person types becomes cents for the request, and
// every amount on the screen is printed as the API answered it.

import {
  ACCOUNTING_MONEY_MAX_CENTS,
  ACCOUNTING_TRANSACTION_TYPES,
  type AccountingAccountType,
  type AccountingAllocationDetail,
  type AccountingAllocationInput,
  type AccountingDocument,
  type AccountingSuggestionReason,
  type AccountingTransactionEntryType,
  type AccountingTransactionSort,
  type AccountingTransactionType,
  type Cents,
  type Id,
} from "@/lib/api/types";
import { centsToInput, parseEuros } from "@/lib/format/money";
import { day, readable } from "../shared/format";

export const TRANSACTION_TYPE_LABEL: Record<AccountingTransactionType, string> =
  {
    unassigned: "Unassigned",
    payment: "Payment",
    transfer: "Transfer",
    owner_contribution: "Owner contribution",
    owner_withdrawal: "Owner withdrawal",
    tax: "Tax",
    shop_refund: "Shop refund",
    other: "Other",
  };

export const ACCOUNT_TYPE_LABEL: Record<AccountingAccountType, string> = {
  bank: "Bank",
  cash: "Cash",
  stripe: "Stripe",
  paypal: "PayPal",
  private: "Private",
  other: "Other",
};

/** Why the API suggests a document for a movement. */
export const SUGGESTION_REASON_LABEL: Record<
  AccountingSuggestionReason,
  string
> = {
  amount: "The amount is what is open",
  invoice_number: "The invoice number is in it",
  payment_reference: "The payment reference is in it",
  party: "The party is in it",
};

/** The type of a movement in words; one a newer API adds reads as the API names it. */
export function typeLabel(type: string): string {
  return (
    (TRANSACTION_TYPE_LABEL as Record<string, string | undefined>)[type] ??
    readable(type)
  );
}

/** A reason of a suggestion in words. */
export function reasonLabel(reason: string): string {
  return (
    (SUGGESTION_REASON_LABEL as Record<string, string | undefined>)[reason] ??
    readable(reason)
  );
}

export function isEntryType(
  value: string,
): value is AccountingTransactionEntryType {
  return (
    value !== "transfer" &&
    (ACCOUNTING_TRANSACTION_TYPES as readonly string[]).includes(value)
  );
}

/** The types a person can give a movement: a transfer has its own form. */
export const ENTRY_TYPES: readonly AccountingTransactionEntryType[] =
  ACCOUNTING_TRANSACTION_TYPES.filter(
    (type): type is AccountingTransactionEntryType => type !== "transfer",
  );

/**
 * An owner contribution is money in, an owner withdrawal money out (the
 * guide, section 7); every other type leaves the direction to the person.
 */
export function directionOfType(type: string): "in" | "out" | null {
  if (type === "owner_contribution") return "in";
  if (type === "owner_withdrawal") return "out";
  return null;
}

export const SORT_OPTIONS: readonly {
  value: AccountingTransactionSort;
  label: string;
}[] = [
  { value: "date:desc", label: "Day, latest first" },
  { value: "date:asc", label: "Day, earliest first" },
  { value: "amount:desc", label: "Amount, highest first" },
  { value: "amount:asc", label: "Amount, lowest first" },
  { value: "createdAt:desc", label: "Recorded, latest first" },
  { value: "createdAt:asc", label: "Recorded, earliest first" },
];

export const SORT_VALUES: readonly AccountingTransactionSort[] =
  SORT_OPTIONS.map((option) => option.value);

/** `2026-11-30` */
export const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * What a person types into an amount that may be negative (an opening
 * balance below zero, the share of a credit note): integer cents, or `null`
 * when it is not an amount. A leading minus is read as typed.
 */
export function parseSignedEuros(input: string): Cents | null {
  const text = input.trim();
  const negative = /^[-−]/.test(text);
  const cents = parseEuros(negative ? text.slice(1) : text);
  if (cents === null) return null;
  return negative ? -cents : cents;
}

/** The amount of an allocation: cents, never 0, within what the API takes. */
export function allocationAmount(text: string): Cents | null {
  const cents = parseSignedEuros(text);
  if (cents === null || cents === 0) return null;
  if (
    cents > ACCOUNTING_MONEY_MAX_CENTS ||
    cents < -ACCOUNTING_MONEY_MAX_CENTS
  ) {
    return null;
  }
  return cents;
}

/** One row of "what the movement pays", as the person fills it in. */
export interface AllocationDraft {
  /** `document:<id>` or `obligation:<id>`: a record stands once in the list. */
  key: string;
  kind: "document" | "obligation";
  id: Id;
  title: string;
  detail: string;
  /** What is open on the record as the API states it; `null`: not stated. */
  outstanding: Cents | null;
  /** The amount as typed. */
  amount: string;
}

/** A stated amount as the start of a field; nothing for `null` and for 0. */
function offered(amount: Cents | null | undefined): string {
  return amount === null || amount === undefined || amount === 0
    ? ""
    : centsToInput(amount);
}

export type DocumentLike = Pick<
  AccountingDocument,
  | "id"
  | "reference"
  | "party"
  | "invoiceNumber"
  | "kind"
  | "direction"
  | "payment"
>;

export function documentTitle(document: DocumentLike): string {
  return document.party
    ? `${document.reference} · ${document.party}`
    : document.reference;
}

export function documentDetail(document: DocumentLike): string {
  return [
    document.direction === "outgoing" ? "Sale" : "Bill",
    readable(document.kind),
    document.invoiceNumber ? `No. ${document.invoiceNumber}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A document as a row. Without an amount, the field starts with what the
 * API states as open on the document: a figure of the API, for the person
 * to keep or to change.
 */
export function draftOfDocument(
  document: DocumentLike,
  amount?: Cents,
): AllocationDraft {
  return {
    key: `document:${document.id}`,
    kind: "document",
    id: document.id,
    title: documentTitle(document),
    detail: documentDetail(document),
    outstanding: document.payment.outstanding,
    amount: offered(amount ?? document.payment.outstanding),
  };
}

export interface ObligationLike {
  id: Id;
  title: string;
  period: string;
  dueDate: string;
  outstanding?: Cents | null;
}

export function obligationDetail(obligation: ObligationLike): string {
  return `${obligation.period} · due ${day(obligation.dueDate)}`;
}

/** A tax obligation as a row; the field starts with what the API states as open. */
export function draftOfObligation(
  obligation: ObligationLike,
  amount?: Cents,
): AllocationDraft {
  const outstanding = obligation.outstanding ?? null;
  return {
    key: `obligation:${obligation.id}`,
    kind: "obligation",
    id: obligation.id,
    title: obligation.title,
    detail: obligationDetail(obligation),
    outstanding,
    amount: offered(amount ?? outstanding),
  };
}

/**
 * What a movement pays now, as rows to change. A record that is gone keeps
 * its row under the id the allocation names.
 */
export function draftsOfAllocations(
  allocations: readonly AccountingAllocationDetail[],
): AllocationDraft[] {
  const drafts: AllocationDraft[] = [];
  for (const allocation of allocations) {
    if (allocation.kind === "document" && allocation.documentId) {
      drafts.push(
        allocation.document
          ? draftOfDocument(allocation.document, allocation.amount)
          : {
              key: `document:${allocation.documentId}`,
              kind: "document",
              id: allocation.documentId,
              title: "A document that no longer exists",
              detail: "",
              outstanding: null,
              amount: offered(allocation.amount),
            },
      );
    } else if (allocation.kind === "obligation" && allocation.obligationId) {
      drafts.push(
        allocation.obligation
          ? draftOfObligation(allocation.obligation, allocation.amount)
          : {
              key: `obligation:${allocation.obligationId}`,
              kind: "obligation",
              id: allocation.obligationId,
              title: "A tax obligation that no longer exists",
              detail: "",
              outstanding: null,
              amount: offered(allocation.amount),
            },
      );
    }
  }
  return drafts;
}

/**
 * The rows as the API takes them, or `null` while an amount is missing, 0
 * or not an amount. Whether they fit the movement is the API's to check.
 */
export function allocationInputs(
  drafts: readonly AllocationDraft[],
): AccountingAllocationInput[] | null {
  const inputs: AccountingAllocationInput[] = [];
  for (const draft of drafts) {
    const amount = allocationAmount(draft.amount);
    if (amount === null) return null;
    inputs.push(
      draft.kind === "document"
        ? { documentId: draft.id, amount }
        : { obligationId: draft.id, amount },
    );
  }
  return inputs;
}
