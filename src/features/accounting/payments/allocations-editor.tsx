"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { SearchField } from "@/components/data/filter-bar";
import { StatusBadge } from "@/components/domain/status-badge";
import { Field } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_ALLOCATIONS_MAX,
  ACCOUNTING_DOCUMENT_RULES,
  type AccountingDocument,
  type AccountingDocumentPaymentStatus,
  type AccountingDocumentQuery,
  type AccountingTaxObligation,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { statusMeta } from "@/lib/status";
import { cents } from "../shared/format";
import { Loaded } from "../shared/parts";
import {
  allocationAmount,
  documentDetail,
  documentTitle,
  draftOfDocument,
  draftOfObligation,
  obligationDetail,
  type AllocationDraft,
} from "./payments";

// What a movement pays: documents and tax obligations, each with the part
// of the movement that settles it. The person types every amount; a field
// may start with what the API states as open on the record. The panel does
// not check that the amounts fit the movement: the API does, and its answer
// is shown by the form around this.

type Kind = AllocationDraft["kind"];

/** How many candidates one list of the picker asks for; a search narrows it. */
const PICK_LIMIT = 20;

function AmountField({
  draft,
  showProblems,
  disabled,
  onChange,
}: {
  draft: AllocationDraft;
  showProblems: boolean;
  disabled: boolean;
  onChange: (amount: string) => void;
}) {
  const id = useId();
  const empty = draft.amount.trim() === "";
  const invalid = allocationAmount(draft.amount) === null;
  const problem =
    invalid && (!empty || showProblems)
      ? empty
        ? "Enter an amount."
        : "An amount other than 0. Example: 19.99"
      : null;
  return (
    <Field
      htmlFor={id}
      label={
        <>
          Amount<span className="sr-only"> for {draft.title}</span>
        </>
      }
      error={problem}
      className="w-full sm:w-44"
    >
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-subtle"
        >
          €
        </span>
        <Input
          id={id}
          autoComplete="off"
          placeholder="0.00"
          value={draft.amount}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={problem ? true : undefined}
          className="pl-7 tabular"
        />
      </div>
    </Field>
  );
}

function DocumentGroup({
  paymentStatus,
  search,
  taken,
  onPick,
}: {
  paymentStatus: AccountingDocumentPaymentStatus;
  search: string;
  taken: ReadonlySet<string>;
  onPick: (document: AccountingDocument) => void;
}) {
  const query: AccountingDocumentQuery = {
    status: "approved",
    paymentStatus,
    limit: PICK_LIMIT,
    ...(search === "" ? {} : { search }),
  };
  const list = useQuery({
    queryKey: queryKeys.accounting.part("documents-to-pay", query),
    queryFn: ({ signal }) => api.accounting.documents.list(query, signal),
    placeholderData: keepPreviousData,
  });
  const title = statusMeta("accountingPayment", paymentStatus).label;
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h4 className="text-xs font-semibold text-ink-subtle">{title}</h4>
      <Loaded query={list} label="Loading the documents">
        {(data) =>
          data.items.length === 0 ? (
            <p className="text-13 text-ink-muted">
              {search === ""
                ? "No approved document here."
                : "No approved document matches the search."}
            </p>
          ) : (
            <>
              <ul className="glass-inset divide-y divide-line overflow-hidden rounded-lg">
                {data.items.map((document) => {
                  const added = taken.has(`document:${document.id}`);
                  return (
                    <li
                      key={document.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="truncate text-sm font-medium text-ink">
                          {documentTitle(document)}
                        </p>
                        <p className="text-xs text-ink-subtle">
                          {documentDetail(document)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-13 text-ink tabular">
                          <span className="text-ink-subtle">Open </span>
                          {cents(document.payment.outstanding)}
                        </span>
                        <Button
                          size="sm"
                          disabled={added}
                          onClick={() => onPick(document)}
                          aria-label={
                            added
                              ? `${document.reference} is in the list`
                              : `Add ${document.reference}`
                          }
                        >
                          {added ? "Added" : "Add"}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {data.nextCursor !== null ? (
                <p className="text-xs text-ink-subtle">
                  There are more. Search to narrow the list.
                </p>
              ) : null}
            </>
          )
        }
      </Loaded>
    </section>
  );
}

/** Approved documents that are not paid in full, to choose from; with a search. */
function DocumentPicker({
  taken,
  onPick,
}: {
  taken: ReadonlySet<string>;
  onPick: (document: AccountingDocument) => void;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().slice(0, ACCOUNTING_DOCUMENT_RULES.searchMax);
  return (
    <div className="flex flex-col gap-3">
      <SearchField
        value={search}
        onChange={setSearch}
        label="Search the approved documents that are not paid"
        placeholder="Reference, party, invoice number"
        className="sm:w-full"
      />
      <DocumentGroup
        paymentStatus="unpaid"
        search={term}
        taken={taken}
        onPick={onPick}
      />
      <DocumentGroup
        paymentStatus="partial"
        search={term}
        taken={taken}
        onPick={onPick}
      />
    </div>
  );
}

/** The tax obligations of one year of the tax calendar, to choose from. */
function ObligationPicker({
  taken,
  onPick,
}: {
  taken: ReadonlySet<string>;
  onPick: (obligation: AccountingTaxObligation) => void;
}) {
  const id = useId();
  const thisYear = Number(berlinDay().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  // The books are kept for ten years; next year's prepayments can be due already.
  const years = Array.from({ length: 12 }, (_, index) => thisYear + 1 - index);
  const calendar = useQuery({
    queryKey: queryKeys.accounting.part("obligations-to-pay", { year }),
    queryFn: ({ signal }) => api.accounting.taxCalendar.list({ year }, signal),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-13 font-medium text-ink">
          Year of the tax calendar
        </label>
        <Select
          id={id}
          value={String(year)}
          onChange={(event) => setYear(Number(event.target.value))}
          className="h-8 w-24 text-13 tabular"
        >
          {years.map((entry) => (
            <option key={entry} value={String(entry)}>
              {entry}
            </option>
          ))}
        </Select>
      </div>
      <Loaded query={calendar} label="Loading the tax calendar">
        {(data) =>
          data.items.length === 0 ? (
            <p className="text-13 text-ink-muted">
              The tax calendar of {data.year} has no obligation.
            </p>
          ) : (
            <ul className="glass-inset divide-y divide-line overflow-hidden rounded-lg">
              {data.items.map((obligation) => {
                const added = taken.has(`obligation:${obligation.id}`);
                return (
                  <li
                    key={obligation.id}
                    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate text-sm font-medium text-ink">
                        {obligation.title}
                      </p>
                      <p className="text-xs text-ink-subtle">
                        {obligationDetail(obligation)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <StatusBadge
                        kind="accountingObligation"
                        value={obligation.state}
                      />
                      <span className="text-13 text-ink tabular">
                        <span className="text-ink-subtle">Open </span>
                        {cents(obligation.outstanding)}
                      </span>
                      <Button
                        size="sm"
                        disabled={added}
                        onClick={() => onPick(obligation)}
                        aria-label={
                          added
                            ? `${obligation.title} is in the list`
                            : `Add ${obligation.title}`
                        }
                      >
                        {added ? "Added" : "Add"}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

const ADD_LABEL: Record<Kind, string> = {
  document: "Add a document",
  obligation: "Add a tax obligation",
};

/**
 * The rows of "what the movement pays" with their amounts, and the lists
 * to add a row from.
 */
export function AllocationsEditor({
  kinds,
  drafts,
  onChange,
  showProblems = false,
  disabled = false,
}: {
  /** What can be added here: documents, tax obligations, or both. */
  kinds: readonly Kind[];
  drafts: readonly AllocationDraft[];
  onChange: (drafts: AllocationDraft[]) => void;
  /** After a try to save: an empty amount is marked too. */
  showProblems?: boolean;
  disabled?: boolean;
}) {
  const [picking, setPicking] = useState<Kind | null>(null);
  const taken = new Set(drafts.map((draft) => draft.key));
  const full = drafts.length >= ACCOUNTING_ALLOCATIONS_MAX;
  const add = (draft: AllocationDraft) => {
    if (taken.has(draft.key) || full) return;
    onChange([...drafts, draft]);
  };
  // A picker stays open only for a kind this form offers.
  const open = picking !== null && kinds.includes(picking) ? picking : null;

  return (
    <div className="flex flex-col gap-3">
      {drafts.length === 0 ? (
        <p className="text-13 text-ink-muted">
          Nothing is chosen yet: the movement pays no record.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {drafts.map((draft) => (
            <li
              key={draft.key}
              className="glass-inset flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-lg p-3"
            >
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-sm font-medium break-words text-ink">
                  {draft.title}
                </p>
                {draft.detail ? (
                  <p className="text-xs text-ink-subtle">{draft.detail}</p>
                ) : null}
                <p className="mt-1 text-13 text-ink-muted tabular">
                  Open on it, as the books state: {cents(draft.outstanding)}
                </p>
              </div>
              <div className="flex w-full items-start gap-2 sm:w-auto">
                <AmountField
                  draft={draft}
                  showProblems={showProblems}
                  disabled={disabled}
                  onChange={(amount) =>
                    onChange(
                      drafts.map((entry) =>
                        entry.key === draft.key ? { ...entry, amount } : entry,
                      ),
                    )
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="mt-6.5"
                  disabled={disabled}
                  aria-label={`Take ${draft.title} out of the list`}
                  onClick={() =>
                    onChange(drafts.filter((entry) => entry.key !== draft.key))
                  }
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-13 text-ink-subtle">
        An amount has the sign of what is to pay of the record: positive for a
        bill or a sale, negative for a credit note. Whether the amounts fit the
        movement is checked when you save.
      </p>

      {full ? (
        <p className="text-13 text-ink-muted">
          A movement takes at most {ACCOUNTING_ALLOCATIONS_MAX} records.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {kinds.map((kind) => (
            <Button
              key={kind}
              size="sm"
              icon={<Plus aria-hidden="true" />}
              disabled={disabled}
              aria-expanded={open === kind}
              onClick={() => setPicking(open === kind ? null : kind)}
            >
              {ADD_LABEL[kind]}
            </Button>
          ))}
        </div>
      )}

      {open !== null && !full && !disabled ? (
        <div className="glass-inset flex flex-col gap-3 rounded-lg p-3">
          {open === "document" ? (
            <DocumentPicker
              taken={taken}
              onPick={(document) => add(draftOfDocument(document))}
            />
          ) : (
            <ObligationPicker
              taken={taken}
              onPick={(obligation) => add(draftOfObligation(obligation))}
            />
          )}
          <div>
            <Button variant="ghost" size="sm" onClick={() => setPicking(null)}>
              Close the list
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
