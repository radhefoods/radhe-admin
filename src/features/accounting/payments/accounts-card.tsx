"use client";

import { useMutation } from "@tanstack/react-query";
import { Landmark, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { DayField, MoneyField, SwitchField } from "@/components/form/fields";
import {
  SelectField,
  TextField,
  TextareaField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { ScrollX } from "@/components/ui/scroll-x";
import { Card, CardHeader, EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { invalidation } from "@/lib/api/query-keys";
import {
  ACCOUNTING_ACCOUNT_TYPES,
  ACCOUNTING_MONEY_MAX_CENTS,
  type AccountingAccount,
  type AccountingAccountInput,
  type AccountingAccountPatch,
  type Id,
} from "@/lib/api/types";
import { centsToInput } from "@/lib/format/money";
import { AccountingAction } from "../shared/access";
import { cents, count, day } from "../shared/format";
import { ACCOUNT_TYPE_LABEL, DAY_PATTERN, parseSignedEuros } from "./payments";
import { SubmitError } from "./submit-error";

// The accounts money lies on (38, section 7), with their balances as the
// API states them. Two belong to the system (Stripe, Owner) and cannot be
// deleted; an account with movements cannot be deleted either
// (`409 ACCOUNTING_ACCOUNT_IN_USE`), it is switched off instead.

const accountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "At least 2 characters.")
    .max(80, "At most 80 characters."),
  type: z
    .string()
    .refine(
      (value) =>
        (ACCOUNTING_ACCOUNT_TYPES as readonly string[]).includes(value),
      "Choose a type.",
    ),
  iban: z.string().trim().max(40, "At most 40 characters."),
  /** Cents with their sign; `null` when the field is empty. */
  openingBalance: z.string().transform((value, context) => {
    if (value.trim() === "") return null;
    const amount = parseSignedEuros(value);
    if (amount === null) {
      context.addIssue({
        code: "custom",
        message: "This is not an amount. Example: 1250.00",
      });
      return z.NEVER;
    }
    if (
      amount > ACCOUNTING_MONEY_MAX_CENTS ||
      amount < -ACCOUNTING_MONEY_MAX_CENTS
    ) {
      context.addIssue({
        code: "custom",
        message: "This amount is too large.",
      });
      return z.NEVER;
    }
    return amount;
  }),
  openingDate: z
    .string()
    .refine(
      (value) => value === "" || DAY_PATTERN.test(value),
      "Choose a day.",
    ),
  accountCode: z
    .string()
    .trim()
    .regex(/^(\d{3,10})?$/, "3 to 10 digits."),
  note: z.string().trim().max(500, "At most 500 characters."),
  active: z.boolean(),
});

type AccountValues = z.input<typeof accountSchema>;

function accountDefaults(account: AccountingAccount | null): AccountValues {
  return {
    name: account?.name ?? "",
    type: account?.type ?? "bank",
    iban: account?.iban ?? "",
    openingBalance: account ? centsToInput(account.openingBalance) : "",
    openingDate: account?.openingDate ?? "",
    accountCode: account?.accountCode ?? "",
    note: account?.note ?? "",
    active: account?.active ?? true,
  };
}

/** A text of the record against what the form holds: sent only when it differs; empty takes it away. */
function textChange(
  typed: string,
  saved: string | null,
): { changed: boolean; value: string | null } {
  return {
    changed: typed !== (saved ?? ""),
    value: typed === "" ? null : typed,
  };
}

function AccountForm({
  account,
  onClose,
}: {
  /** `null`: a new account. */
  account: AccountingAccount | null;
  onClose: () => void;
}) {
  const form = useZodForm(accountSchema, {
    defaultValues: accountDefaults(account),
  });
  const create = useMutation({
    mutationFn: (input: AccountingAccountInput) =>
      api.accounting.accounts.create(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const update = useMutation({
    mutationFn: (change: { id: Id; patch: AccountingAccountPatch }) =>
      api.accounting.accounts.update(change.id, change.patch),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    if (account === null) {
      const type = ACCOUNTING_ACCOUNT_TYPES.find(
        (entry) => entry === values.type,
      );
      if (!type) return;
      const result = await create.mutateAsync({
        name: values.name,
        type,
        ...(values.iban ? { iban: values.iban } : {}),
        ...(values.openingBalance !== null
          ? { openingBalance: values.openingBalance }
          : {}),
        ...(values.openingDate ? { openingDate: values.openingDate } : {}),
        ...(values.accountCode ? { accountCode: values.accountCode } : {}),
        ...(values.note ? { note: values.note } : {}),
      });
      notify.success("The account is added", result.name);
      onClose();
      return;
    }
    // What differs from the record, and nothing else.
    const iban = textChange(values.iban, account.iban);
    const openingDate = textChange(values.openingDate, account.openingDate);
    const accountCode = textChange(values.accountCode, account.accountCode);
    const note = textChange(values.note, account.note);
    const patch: AccountingAccountPatch = {
      ...(values.name !== account.name ? { name: values.name } : {}),
      ...(iban.changed ? { iban: iban.value } : {}),
      ...(values.openingBalance !== null &&
      values.openingBalance !== account.openingBalance
        ? { openingBalance: values.openingBalance }
        : {}),
      ...(openingDate.changed ? { openingDate: openingDate.value } : {}),
      ...(accountCode.changed ? { accountCode: accountCode.value } : {}),
      ...(note.changed ? { note: note.value } : {}),
      ...(values.active !== account.active ? { active: values.active } : {}),
    };
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    const result = await update.mutateAsync({ id: account.id, patch });
    notify.success("The account is saved", result.name);
    onClose();
  });

  return (
    <form
      onSubmit={onSubmit}
      className="flex min-h-0 flex-1 flex-col"
      noValidate
    >
      <DialogHeader
        title={account ? `Change ${account.name}` : "Add an account"}
        description={
          account
            ? "The type of an account cannot change."
            : "A bank account, a cash box, a PayPal account: wherever money of the business lies."
        }
      />
      <DialogBody>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            form={form}
            name="name"
            label="Name"
            required
            maxLength={80}
          />
          {account ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-13 font-medium text-ink">Type</p>
              <p className="flex h-9 items-center text-sm text-ink">
                {ACCOUNT_TYPE_LABEL[account.type]}
              </p>
            </div>
          ) : (
            <SelectField form={form} name="type" label="Type" required>
              {ACCOUNTING_ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ACCOUNT_TYPE_LABEL[type]}
                </option>
              ))}
            </SelectField>
          )}
          <TextField
            form={form}
            name="iban"
            label="IBAN"
            optional
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
          />
          <TextField
            form={form}
            name="accountCode"
            label="Account of the chart"
            optional
            inputMode="numeric"
            maxLength={10}
            hint="For DATEV, 3 to 10 digits. Empty: by the type, from the settings."
          />
          <MoneyField
            form={form}
            name="openingBalance"
            label="Opening balance"
            optional={account === null}
            inputMode="text"
            hint={
              account
                ? "What was on the account on the opening day. Empty: it stays as it is."
                : "What was on the account on the opening day; with a minus when it was overdrawn. Empty: 0."
            }
          />
          <DayField
            form={form}
            name="openingDate"
            label="Opening day"
            optional
          />
        </div>
        <TextareaField
          form={form}
          name="note"
          label="Note"
          optional
          rows={2}
          maxLength={500}
        />
        {account ? (
          <SwitchField
            form={form}
            name="active"
            label="Switched on"
            hint="Off: the account takes no new movements. Its movements and its balance stay."
          />
        ) : null}
        <SubmitError state={state} />
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost" size="lg" disabled={pending}>
            Not now
          </Button>
        </DialogClose>
        <AccountingAction
          permission="accounting.payments"
          type="submit"
          variant="primary"
          size="lg"
          loading={pending}
        >
          {account ? "Save the account" : "Add the account"}
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

function AccountRow({
  account,
  onShow,
  onEdit,
  onRemove,
}: {
  account: AccountingAccount;
  onShow: (accountId: Id, unassignedOnly: boolean) => void;
  onEdit: (account: AccountingAccount) => void;
  onRemove: (account: AccountingAccount) => void;
}) {
  const collected = account.collected;
  return (
    <tr className="align-top">
      <td className="py-2.5 pr-3 pl-4 sm:pl-5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={() => onShow(account.id, false)}
            aria-label={`Show the movements of ${account.name}`}
            className="text-left text-sm font-medium text-link hover:underline"
          >
            {account.name}
          </button>
          {account.system ? (
            <Badge tone="neutral" dot={false}>
              System
            </Badge>
          ) : null}
          {account.active ? null : <Badge tone="attention">Switched off</Badge>}
        </div>
        <p className="text-xs text-ink-subtle">
          {[
            ACCOUNT_TYPE_LABEL[account.type],
            account.iban,
            account.accountCode ? `Account ${account.accountCode}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {account.note ? (
          <p className="mt-0.5 max-w-md text-xs break-words text-ink-muted">
            {account.note}
          </p>
        ) : null}
        {collected ? (
          <p className="mt-1 max-w-md text-xs text-ink-muted tabular">
            With Stripe, in no movement yet: payments{" "}
            {cents(collected.payments)}, refunds {cents(collected.refunds)},
            fees {cents(collected.fees)}, balance {cents(collected.balance)}.
            The balance of the account includes it.
          </p>
        ) : null}
      </td>
      <td className="py-2.5 pr-3 text-right text-sm font-semibold whitespace-nowrap text-ink tabular">
        {cents(account.balance)}
      </td>
      <td className="py-2.5 pr-3 text-right whitespace-nowrap tabular">
        {cents(account.openingBalance)}
        <span className="block text-xs text-ink-subtle">
          {day(account.openingDate)}
        </span>
      </td>
      <td className="py-2.5 pr-3 text-right whitespace-nowrap tabular">
        {count(account.transactions)}
      </td>
      <td className="py-2.5 pr-3 text-right whitespace-nowrap tabular">
        {account.unreconciled > 0 ? (
          <button
            type="button"
            onClick={() => onShow(account.id, true)}
            aria-label={`Show the ${count(account.unreconciled)} movements of ${account.name} that are still to assign`}
            className="font-medium text-link hover:underline"
          >
            {count(account.unreconciled)}
          </button>
        ) : (
          count(account.unreconciled)
        )}
      </td>
      <td className="py-2.5 pr-4 sm:pr-5">
        <span className="inline-flex w-full items-center justify-end gap-1">
          <AccountingAction
            permission="accounting.payments"
            quiet
            variant="ghost"
            size="icon-sm"
            aria-label={`Change ${account.name}`}
            onClick={() => onEdit(account)}
          >
            <Pencil aria-hidden="true" />
          </AccountingAction>
          <AccountingAction
            permission="accounting.payments"
            quiet
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${account.name}`}
            blocked={
              account.system
                ? "An account of the system cannot be deleted."
                : account.transactions > 0
                  ? "An account with movements cannot be deleted. Switch it off instead."
                  : null
            }
            onClick={() => onRemove(account)}
          >
            <Trash2 aria-hidden="true" />
          </AccountingAction>
        </span>
      </td>
    </tr>
  );
}

/** The accounts with their balances, and the forms to add, change and delete one. */
export function AccountsCard({
  accounts,
  onShow,
}: {
  accounts: readonly AccountingAccount[];
  /** Filters the list of movements to one account. */
  onShow: (accountId: Id, unassignedOnly: boolean) => void;
}) {
  // `null`: a new account; `undefined`: the form is closed.
  const [editing, setEditing] = useState<AccountingAccount | null | undefined>(
    undefined,
  );
  const [removing, setRemoving] = useState<AccountingAccount | null>(null);
  const remove = useMutation({
    mutationFn: (id: Id) => api.accounting.accounts.remove(id),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  return (
    <Card>
      <CardHeader
        title="Accounts"
        description="Where the money of the business lies. Every balance is the opening balance and the movements, as the books state it."
        actions={
          <AccountingAction
            permission="accounting.payments"
            quiet
            size="sm"
            icon={<Plus aria-hidden="true" />}
            onClick={() => setEditing(null)}
          >
            Add an account
          </AccountingAction>
        }
      />
      {accounts.length === 0 ? (
        <EmptyState icon={<Landmark />} title="No account yet">
          Add the bank account of the business to record what comes in and what
          goes out.
        </EmptyState>
      ) : (
        <ScrollX label="The accounts with their balances">
          <table className="w-full min-w-[46rem] text-13">
            <caption className="sr-only">
              The accounts with their balances
            </caption>
            <thead>
              <tr className="border-b border-line text-left text-xs font-semibold text-ink-subtle">
                <th scope="col" className="py-2 pr-3 pl-4 sm:pl-5">
                  Account
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Balance
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Opening balance
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Movements
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  To assign
                </th>
                <th scope="col" className="py-2 pr-4 sm:pr-5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {accounts.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  onShow={onShow}
                  onEdit={setEditing}
                  onRemove={setRemoving}
                />
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}

      {editing !== undefined ? (
        <Dialog
          open
          onOpenChange={(open) => (open ? undefined : setEditing(undefined))}
        >
          <DialogContent size="lg">
            <AccountForm
              key={editing?.id ?? "new"}
              account={editing}
              onClose={() => setEditing(undefined)}
            />
          </DialogContent>
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={removing ? `Delete ${removing.name}?` : "Delete the account?"}
        description="Only an account without a movement can be deleted, and never one of the two accounts of the system. An account that was used is switched off instead."
        facts={
          removing
            ? [
                { label: "Balance", value: cents(removing.balance) },
                { label: "Movements", value: count(removing.transactions) },
              ]
            : []
        }
        confirmLabel="Delete the account"
        tone="danger"
        onConfirm={async () => {
          if (!removing) return;
          await remove.mutateAsync(removing.id);
          notify.success("The account is deleted", removing.name);
        }}
      />
    </Card>
  );
}
