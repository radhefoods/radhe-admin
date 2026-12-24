"use client";

import { Plus, X } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
} from "react";
import {
  useController,
  type FieldValues,
  type UseFormReturn,
} from "react-hook-form";
import { Field, useControlProps } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioItem } from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import {
  CUSTOMER_ELIGIBILITIES,
  DISCOUNT_RULES,
  type CustomerEligibility,
} from "@/lib/api/types";
import { plural } from "@/lib/format/names";
import {
  EMAIL_REPEATED,
  emailProblem,
  normalizeEmail,
  splitEmails,
  type DiscountFormValues,
} from "./discount-schema";
import { ELIGIBILITY_HELP, ELIGIBILITY_LABEL } from "./rules";

// Who may use a discount code (26, section 2.2): all customers, the ones
// with an account, or the people behind some email addresses. The third
// choice has a list of addresses to add to, to edit and to take from.

type DiscountFormApi = UseFormReturn<DiscountFormValues, unknown, FieldValues>;

/** The message of a field error, or of one entry of a list of them. */
function messageAt(error: unknown, index?: number): string | null {
  const target =
    index === undefined
      ? error
      : (error as Record<number, unknown> | undefined)?.[index];
  const message = (target as { message?: unknown } | undefined)?.message;
  return typeof message === "string" ? message : null;
}

// --- One address of the list ---------------------------------------------------------

const EmailRow = memo(function EmailRow({
  index,
  value,
  problem,
  disabled,
  onEdit,
  onSettle,
  onRemove,
}: {
  index: number;
  value: string;
  problem: string | null;
  disabled: boolean;
  onEdit: (index: number, value: string) => void;
  /** The field was left: the address is put the way the API keeps it. */
  onSettle: (index: number) => void;
  onRemove: (index: number) => void;
}) {
  const errorId = useId();
  const position = index + 1;
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1.5">
        <Input
          value={value}
          disabled={disabled}
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-label={`Email address ${position}`}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? errorId : undefined}
          onChange={(event) => onEdit(index, event.target.value)}
          onBlur={() => onSettle(index)}
          onKeyDown={(event) => {
            // Enter ends the edit of an address; it does not save the code.
            if (event.key !== "Enter") return;
            event.preventDefault();
            onSettle(index);
          }}
        />
        <Button
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={`Remove ${value.trim() || `email address ${position}`}`}
          onClick={() => onRemove(index)}
        >
          <X />
        </Button>
      </div>
      {problem ? (
        <p id={errorId} className="text-13 text-danger-fg">
          {problem}
        </p>
      ) : null}
    </li>
  );
});

// --- The list of addresses -----------------------------------------------------------

/**
 * The email addresses of a code: one field that adds an address, or
 * several pasted at once, and a row per address to change or remove it.
 * What the form holds is what stands in the rows; the schema checks it
 * before a save (`emailProblems`).
 */
export function EligibleEmailsField({
  form,
  disabled = false,
}: {
  form: DiscountFormApi;
  disabled?: boolean;
}) {
  const max = DISCOUNT_RULES.eligibleEmailsMax;
  const list = useController({ control: form.control, name: "eligibleEmails" });
  const entry = useController({ control: form.control, name: "emailEntry" });
  const emails = list.field.value;
  const text = entry.field.value;
  /** Why the last "Add" left something in the field. */
  const [refused, setRefused] = useState<string | null>(null);
  const entryInput = useRef<HTMLInputElement | null>(null);
  const rows = useRef<HTMLUListElement | null>(null);

  // The handlers of a row stay the same from one render to the next, so
  // that a keystroke in one address does not draw the whole list again.
  const latest = useRef(emails);
  useEffect(() => {
    latest.current = emails;
  }, [emails]);
  const { onChange, onBlur, ref: focusTarget } = list.field;

  // A problem of the list takes the keyboard to the first address that is
  // wrong, or to the field that adds one.
  useEffect(() => {
    focusTarget({
      focus: () => {
        const wrong = rows.current?.querySelector<HTMLInputElement>(
          'input[aria-invalid="true"]',
        );
        (wrong ?? entryInput.current)?.focus();
      },
    });
  }, [focusTarget]);

  const edit = useCallback(
    (index: number, value: string) => {
      onChange(
        latest.current.map((email, at) => (at === index ? value : email)),
      );
    },
    [onChange],
  );
  const settle = useCallback(
    (index: number) => {
      const current = latest.current[index];
      if (current !== undefined && normalizeEmail(current) !== current) {
        onChange(
          latest.current.map((email, at) =>
            at === index ? normalizeEmail(email) : email,
          ),
        );
      }
      onBlur();
    },
    [onBlur, onChange],
  );
  const remove = useCallback(
    (index: number) => {
      onChange(latest.current.filter((_, at) => at !== index));
      // The row is gone, and the keyboard with it: back to the field above.
      entryInput.current?.focus();
    },
    [onChange],
  );

  /** Puts every address of a text on the list; what cannot go there stays in the field. */
  function add(typed: string): void {
    const entries = splitEmails(typed);
    if (entries.length === 0) {
      entry.field.onChange("");
      setRefused(null);
      return;
    }
    const next = [...emails];
    const have = new Set(emails.map(normalizeEmail));
    const wrong: string[] = [];
    const over: string[] = [];
    let repeated = 0;
    for (const email of entries) {
      if (emailProblem(email)) wrong.push(email);
      else if (have.has(email)) repeated += 1;
      else if (next.length >= max) over.push(email);
      else {
        next.push(email);
        have.add(email);
      }
    }
    if (next.length > emails.length) onChange(next);

    const single = entries.length === 1;
    const problems: string[] = [];
    if (repeated > 0) {
      problems.push(
        single
          ? EMAIL_REPEATED
          : `${plural(repeated, "address", "addresses")} ${repeated === 1 ? "was" : "were"} on the list already.`,
      );
    }
    if (wrong.length > 0) {
      problems.push(
        single
          ? (emailProblem(wrong[0] ?? "") ?? "This is not an email address.")
          : `${plural(wrong.length, "entry", "entries")} ${wrong.length === 1 ? "is" : "are"} not an email address and ${wrong.length === 1 ? "is" : "are"} left here to correct.`,
      );
    }
    if (over.length > 0) {
      problems.push(
        `A code takes at most ${max} addresses: ${plural(over.length, "address", "addresses")} did not fit.`,
      );
    }
    // One address that is on the list already stays in the field, so that
    // the admin sees which one was refused.
    entry.field.onChange(
      single && repeated > 0 ? entries[0] : [...wrong, ...over].join(", "),
    );
    setRefused(problems.length > 0 ? problems.join(" ") : null);
    entryInput.current?.focus();
  }

  function paste(event: ClipboardEvent<HTMLInputElement>): void {
    const pasted = event.clipboardData.getData("text");
    // One address goes into the field like any text. Several are added at
    // once: a field of one line would run the lines of a list together.
    if (splitEmails(pasted).length < 2) return;
    event.preventDefault();
    add(`${text} ${pasted}`);
  }

  const listProblem = messageAt(list.fieldState.error);
  const entryProblem = refused ?? messageAt(entry.fieldState.error);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Field
        label="Email addresses"
        required
        aside={
          <span className="text-xs text-ink-subtle tabular">
            {emails.length.toLocaleString("en")} of {max}
          </span>
        }
        error={entryProblem ?? listProblem}
        hint="Add one address, or paste several, separated by commas, spaces or line breaks. Capitals do not count."
      >
        <EntryRow
          value={text}
          disabled={disabled}
          full={emails.length >= max}
          inputRef={(element) => {
            entryInput.current = element;
            entry.field.ref(element);
          }}
          onChange={(value) => {
            entry.field.onChange(value);
            setRefused(null);
          }}
          onPaste={paste}
          onAdd={() => add(text)}
        />
      </Field>
      {emails.length > 0 ? (
        <ul
          ref={rows}
          aria-label="Email addresses of the code"
          className="glass-inset flex max-h-80 min-w-0 flex-col gap-1.5 overflow-y-auto rounded-lg p-2"
        >
          {emails.map((email, index) => (
            <EmailRow
              // The rows have no identity but their place in the list.
              key={index}
              index={index}
              value={email}
              problem={messageAt(list.fieldState.error, index)}
              disabled={disabled}
              onEdit={edit}
              onSettle={settle}
              onRemove={remove}
            />
          ))}
        </ul>
      ) : (
        <p className="glass-inset rounded-lg px-3 py-2 text-13 text-ink-muted">
          No address yet. Nobody can use the code until one is on the list.
        </p>
      )}
    </div>
  );
}

/** The field that adds addresses, with its button. Sits inside a `Field`. */
function EntryRow({
  value,
  disabled,
  full,
  inputRef,
  onChange,
  onPaste,
  onAdd,
}: {
  value: string;
  disabled: boolean;
  /** The list holds as many addresses as a code can have. */
  full: boolean;
  inputRef: (element: HTMLInputElement | null) => void;
  onChange: (value: string) => void;
  onPaste: (event: ClipboardEvent<HTMLInputElement>) => void;
  onAdd: () => void;
}) {
  const control = useControlProps();
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <Input
        {...control}
        ref={inputRef}
        value={value}
        disabled={disabled}
        inputMode="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="anna@example.com"
        onChange={(event) => onChange(event.target.value)}
        onPaste={onPaste}
        onKeyDown={(event) => {
          // Enter adds the address; it does not save the code.
          if (event.key !== "Enter") return;
          event.preventDefault();
          onAdd();
        }}
      />
      <Button
        icon={<Plus />}
        disabled={disabled || full || value.trim() === ""}
        onClick={onAdd}
      >
        Add
      </Button>
    </div>
  );
}

// --- The three choices ---------------------------------------------------------------

/**
 * "Customer eligibility": three choices, each with what it means, and the
 * list of addresses under the third. `storedEmails` is the number of
 * addresses the saved code has: leaving the third choice removes them
 * with the save, and a line says so before.
 */
export function EligibilityField({
  form,
  storedEmails = 0,
  disabled = false,
}: {
  form: DiscountFormApi;
  storedEmails?: number;
  disabled?: boolean;
}) {
  const id = useId();
  const value = form.watch("customerEligibility");
  return (
    <div
      role="group"
      aria-labelledby={`${id}-title`}
      className="flex min-w-0 flex-col gap-3"
    >
      <span id={`${id}-title`} className="text-13 font-medium text-ink">
        Customer eligibility
      </span>
      <RadioGroup
        aria-labelledby={`${id}-title`}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          form.setValue("customerEligibility", next as CustomerEligibility, {
            shouldDirty: true,
          });
          form.clearErrors(["eligibleEmails", "emailEntry"]);
        }}
        className="gap-2.5"
      >
        {CUSTOMER_ELIGIBILITIES.map((kind) => (
          <div key={kind} className="flex items-start gap-2.5">
            <RadioItem
              id={`${id}-${kind}`}
              value={kind}
              aria-describedby={`${id}-${kind}-help`}
              className="mt-0.5"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <label
                htmlFor={`${id}-${kind}`}
                className="text-sm font-medium text-ink"
              >
                {ELIGIBILITY_LABEL[kind]}
              </label>
              <span
                id={`${id}-${kind}-help`}
                className="text-xs leading-snug text-ink-subtle"
              >
                {ELIGIBILITY_HELP[kind]}
              </span>
            </div>
          </div>
        ))}
      </RadioGroup>
      {value === "emails" ? (
        <EligibleEmailsField form={form} disabled={disabled} />
      ) : null}
      {storedEmails > 0 && value !== "emails" ? (
        <p className="text-13 text-ink-muted" aria-live="polite">
          Saving removes the{" "}
          {plural(storedEmails, "email address", "email addresses")} of this
          code: the API keeps addresses only for &quot;
          {ELIGIBILITY_LABEL.emails}&quot;.
        </p>
      ) : null}
    </div>
  );
}
