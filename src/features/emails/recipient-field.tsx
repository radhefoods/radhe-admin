"use client";

import { Plus, X } from "lucide-react";
import { useId, useRef, useState, type Ref } from "react";
import { Field, useControlProps } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SuggestInput } from "@/features/billing/suggest";
import { errorMessage } from "@/lib/api/error-text";
import type { Customer } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { personName, plural } from "@/lib/format/names";
import { useDebounced } from "@/lib/hooks/use-debounced";
import type { Recipient } from "./draft";
import { isEmailAddress, splitAddresses } from "./labels";
import { useCustomerSearch } from "./queries";

/** Where an address already stands, for the message that refuses it twice. */
export interface TakenAddresses {
  /** "To", "CC" or "BCC". */
  label: string;
  recipients: readonly Recipient[];
}

function RecipientChip({
  recipient,
  noConsent,
  refused,
  disabled,
  onRemove,
}: {
  recipient: Recipient;
  /** A marketing draft: the address did not ask for news. */
  noConsent: boolean;
  /** The API refused this recipient (a closed account). */
  refused: boolean;
  disabled: boolean;
  onRemove: () => void;
}) {
  const name = recipient.customer?.name?.trim();
  const marked = noConsent || refused;
  return (
    <li
      className={cn(
        "flex max-w-full min-w-0 items-center gap-1.5 rounded-md border py-0.5 pr-0.5 pl-2 text-13",
        marked
          ? "border-danger-fg/40 bg-danger-bg text-ink"
          : "border-line bg-paper text-ink",
      )}
    >
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        {name ? <span className="truncate font-medium">{name}</span> : null}
        <span className={cn("truncate", name && "text-ink-muted")}>
          {recipient.email}
        </span>
      </span>
      {noConsent ? <Badge tone="danger">Did not ask for news</Badge> : null}
      {refused ? <Badge tone="danger">Account closed</Badge> : null}
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={disabled}
        aria-label={`Remove ${recipient.email}`}
        onClick={onRemove}
      >
        <X />
      </Button>
    </li>
  );
}

/**
 * The recipients of one line of an email (To, CC or BCC): the ones chosen,
 * and a field that finds a customer while the admin types (`GET
 * /customers?q=`) or takes an address as typed. Several pasted addresses
 * are added at once. An address stands in an email once.
 */
export function RecipientField({
  label,
  recipients,
  onChange,
  max,
  taken,
  marketing = false,
  refusedCustomerId,
  error,
  hint,
  required,
  disabled = false,
}: {
  label: string;
  recipients: readonly Recipient[];
  onChange: (recipients: Recipient[]) => void;
  /** How many addresses the API takes in this line. */
  max: number;
  /** The other lines of the email: an address of theirs is not added here. */
  taken: readonly TakenAddresses[];
  /** Marks the recipients the saved draft has no consent for. */
  marketing?: boolean;
  /** The customer the API refused at the last save. */
  refusedCustomerId?: string | null;
  error?: string | null;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const searchable = useCan()("customers.read");
  const words = useDebounced(text.trim(), 200);
  const search = useCustomerSearch(searchable ? words : "");
  const full = recipients.length >= max;

  const here = new Set(recipients.map((recipient) => recipient.email));
  const whereTaken = (email: string): string | null => {
    if (here.has(email)) return label;
    return (
      taken.find((line) =>
        line.recipients.some((recipient) => recipient.email === email),
      )?.label ?? null
    );
  };

  // A closed account has no address; one that is in the email is not offered again.
  const rows =
    words.length >= 2 && search.data && words === text.trim()
      ? search.data.filter(
          (customer) =>
            customer.status !== "deleted" &&
            Boolean(customer.email) &&
            whereTaken(customer.email.toLowerCase()) === null,
        )
      : undefined;

  /** Adds what can be added; says what could not and leaves it in the field. */
  function add(entries: Recipient[]): void {
    const next = [...recipients];
    const seen = new Set(here);
    const problems: string[] = [];
    const left: string[] = [];
    let over = 0;
    for (const entry of entries) {
      if (!isEmailAddress(entry.email)) {
        problems.push(`“${entry.email}” is not an email address.`);
        left.push(entry.email);
        continue;
      }
      const place = seen.has(entry.email) ? label : whereTaken(entry.email);
      if (place) {
        problems.push(`${entry.email} is in ${place} already.`);
        continue;
      }
      if (next.length >= max) {
        over += 1;
        left.push(entry.email);
        continue;
      }
      next.push(entry);
      seen.add(entry.email);
    }
    if (over > 0) {
      problems.push(
        `${label} takes at most ${max} addresses: ${plural(over, "address", "addresses")} did not fit.`,
      );
    }
    if (next.length > recipients.length) onChange(next);
    setText(left.join(", "));
    setRefused(problems.length > 0 ? problems.join(" ") : null);
    input.current?.focus();
  }

  const typed = (value: string): Recipient[] =>
    splitAddresses(value).map((email) => ({
      email,
      customer: null,
      marketingConsent: null,
    }));

  function pick(customer: Customer): void {
    add([
      {
        email: customer.email.toLowerCase(),
        customer: {
          id: customer.id,
          name: personName(customer),
          email: customer.email,
        },
        marketingConsent: null,
      },
    ]);
  }

  const typedAddress = text.trim().toLowerCase();
  const canAddTyped = !disabled && !full && typedAddress !== "";

  return (
    <Field
      label={label}
      required={required}
      aside={
        <span className="text-xs text-ink-subtle tabular">
          {recipients.length} of {max}
        </span>
      }
      error={refused ?? error}
      hint={hint}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        {recipients.length > 0 ? (
          <ul
            id={listId}
            aria-label={`Recipients in ${label}`}
            className="flex min-w-0 flex-wrap gap-1.5"
          >
            {recipients.map((recipient) => (
              <RecipientChip
                key={recipient.email}
                recipient={recipient}
                noConsent={marketing && recipient.marketingConsent === false}
                refused={
                  Boolean(refusedCustomerId) &&
                  recipient.customer?.id === refusedCustomerId
                }
                disabled={disabled}
                onRemove={() => {
                  onChange(
                    recipients.filter(
                      (entry) => entry.email !== recipient.email,
                    ),
                  );
                  setRefused(null);
                  input.current?.focus();
                }}
              />
            ))}
          </ul>
        ) : null}
        <div
          className="flex min-w-0 items-center gap-1.5"
          // The suggestion list takes Enter for a customer it offers; what
          // is left over adds the address as typed.
          onKeyDown={(event) => {
            if (event.defaultPrevented) return;
            if (event.key !== "Enter" && event.key !== ",") return;
            if (!(event.target instanceof HTMLInputElement)) return;
            event.preventDefault();
            if (canAddTyped) add(typed(text));
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            // One address goes into the field like any text; several are added at once.
            if (splitAddresses(pasted).length < 2) return;
            event.preventDefault();
            add(typed(`${text} ${pasted}`));
          }}
        >
          <AddressInput
            inputRef={input}
            searchable={searchable}
            value={text}
            disabled={disabled || full}
            placeholder={
              full
                ? `${label} is full`
                : searchable
                  ? "Name or email address"
                  : "Email address"
            }
            rows={rows}
            loading={
              searchable &&
              text.trim().length >= 2 &&
              (search.isFetching || words !== text.trim())
            }
            failed={search.error ? errorMessage(search.error) : null}
            onChange={(value) => {
              setText(value);
              setRefused(null);
            }}
            onPick={pick}
            listLabel={`Customers for ${label}`}
            emptyText={
              isEmailAddress(typedAddress)
                ? "No customer has this address. Press Enter to add it as typed."
                : "No customer matches. Type a whole email address to add it."
            }
          />
          <Button
            icon={<Plus />}
            disabled={!canAddTyped}
            onClick={() => add(typed(text))}
          >
            Add
          </Button>
        </div>
      </div>
    </Field>
  );
}

/** The search field, tied to the label and the messages of its `Field`. */
function AddressInput({
  inputRef,
  searchable,
  value,
  disabled,
  placeholder,
  rows,
  loading,
  failed,
  onChange,
  onPick,
  listLabel,
  emptyText,
}: {
  inputRef: Ref<HTMLInputElement>;
  /** Without `customers.read` nothing is searched and no list opens. */
  searchable: boolean;
  value: string;
  disabled: boolean;
  placeholder: string;
  rows: readonly Customer[] | undefined;
  loading: boolean;
  failed: string | null;
  onChange: (value: string) => void;
  onPick: (customer: Customer) => void;
  listLabel: string;
  emptyText: string;
}) {
  const control = useControlProps();
  return (
    <SuggestInput<Customer>
      id={control.id}
      aria-describedby={control["aria-describedby"]}
      aria-invalid={control["aria-invalid"]}
      inputRef={inputRef}
      className="flex-1"
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      minLength={searchable ? 2 : Number.MAX_SAFE_INTEGER}
      rows={rows}
      rowKey={(customer) => customer.id}
      renderRow={(customer) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-ink">
            {personName(customer)}
            {customer.status === "blocked" ? (
              <span className="ml-1.5 font-normal text-danger-fg">Blocked</span>
            ) : null}
          </span>
          <span className="truncate text-xs text-ink-muted">
            {customer.email}
          </span>
        </span>
      )}
      onPick={onPick}
      loading={loading}
      failed={failed}
      emptyText={emptyText}
      listLabel={listLabel}
      onChange={onChange}
    />
  );
}
