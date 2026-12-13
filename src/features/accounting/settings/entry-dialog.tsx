"use client";

import { useId, useState, type FormEvent } from "react";
import { Field } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { isSessionError } from "@/lib/api/errors";
import type { AccountingPermission } from "@/lib/api/types";
import { ChangeProblems } from "../access/change-problems";
import { AccountingAction } from "../shared/access";

// The small form of a subcategory and of an entry of a list: a name, and
// when it is changed also its account and its place. The caller sends the
// request and says what the API allows; this dialog checks what was typed
// against the limits of the API and shows what the API refused.

export interface EntryValues {
  name: string;
  /** `null`: left empty. Only with `withAccount`. */
  accountCode: string | null;
  /** `null`: left empty. Only with `withPlace`. */
  sortOrder: number | null;
}

export interface EntryDialogProps {
  title: string;
  description: string;
  /** What the form starts with; left out for a new entry. */
  initial?: { name: string; accountCode?: string | null; sortOrder?: number };
  rules: { nameMin: number; nameMax: number; sortOrderMax: number };
  /** An account of its own in the chart (a subcategory). */
  withAccount?: { pattern: RegExp; hint: string };
  /** The place in the list, as the API keeps it. */
  withPlace?: boolean;
  /** The permission the route needs. */
  permission: AccountingPermission;
  submitLabel: string;
  /** Sends the request; the dialog closes when it resolves and shows the error when it rejects. */
  onSubmit: (values: EntryValues) => Promise<unknown>;
  onClose: () => void;
}

export function EntryDialog({
  title,
  description,
  initial,
  rules,
  withAccount,
  withPlace = false,
  permission,
  submitLabel,
  onSubmit,
  onClose,
}: EntryDialogProps) {
  const id = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [account, setAccount] = useState(initial?.accountCode ?? "");
  const [place, setPlace] = useState(
    initial?.sortOrder === undefined ? "" : String(initial.sortOrder),
  );
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const trimmed = name.trim();
  const nameProblem =
    trimmed.length < rules.nameMin
      ? `At least ${rules.nameMin} characters.`
      : trimmed.length > rules.nameMax
        ? `At most ${rules.nameMax} characters.`
        : null;
  const accountText = account.trim();
  const accountProblem =
    withAccount && accountText !== "" && !withAccount.pattern.test(accountText)
      ? withAccount.hint
      : null;
  const placeText = place.trim();
  const placeProblem =
    withPlace &&
    placeText !== "" &&
    (!/^\d+$/.test(placeText) || Number(placeText) > rules.sortOrderMax)
      ? `A whole number from 0 to ${rules.sortOrderMax.toLocaleString("en")}.`
      : null;
  const valid =
    nameProblem === null && accountProblem === null && placeProblem === null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    setTouched(true);
    if (!valid || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit({
        name: trimmed,
        accountCode: withAccount && accountText !== "" ? accountText : null,
        sortOrder: withPlace && placeText !== "" ? Number(placeText) : null,
      });
      onClose();
    } catch (caught) {
      if (!isSessionError(caught)) setError(caught);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent size="sm">
        <form
          onSubmit={(event) => {
            void submit(event);
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader title={title} description={description} />
          <DialogBody>
            <Field
              label="Name"
              htmlFor={`${id}-name`}
              required
              error={touched ? nameProblem : null}
            >
              <Input
                id={`${id}-name`}
                value={name}
                maxLength={rules.nameMax}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
                aria-invalid={touched && nameProblem ? true : undefined}
              />
            </Field>
            {withAccount ? (
              <Field
                label="Account"
                htmlFor={`${id}-account`}
                optional
                error={accountProblem}
                hint="An account of its own in the chart. Empty: the account of the category."
              >
                <Input
                  id={`${id}-account`}
                  value={account}
                  inputMode="numeric"
                  autoComplete="off"
                  onChange={(event) => setAccount(event.target.value)}
                  aria-invalid={accountProblem ? true : undefined}
                  className="tabular"
                />
              </Field>
            ) : null}
            {withPlace ? (
              <Field
                label="Place in the list"
                htmlFor={`${id}-place`}
                optional
                error={placeProblem}
                hint="The number the list is ordered by."
              >
                <Input
                  id={`${id}-place`}
                  value={place}
                  inputMode="numeric"
                  autoComplete="off"
                  onChange={(event) => setPlace(event.target.value)}
                  aria-invalid={placeProblem ? true : undefined}
                  className="tabular"
                />
              </Field>
            ) : null}
            <ChangeProblems error={error} />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <AccountingAction
              permission={permission}
              type="submit"
              variant="primary"
              loading={pending}
            >
              {submitLabel}
            </AccountingAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
