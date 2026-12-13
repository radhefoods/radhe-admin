"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useWatch } from "react-hook-form";
import { z } from "zod";
import { chipClass } from "@/components/data/filter-bar";
import { DayField, MoneyField } from "@/components/form/fields";
import {
  SelectField,
  TextField,
  TextareaField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Alert } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_MONEY_MAX_CENTS,
  type AccountingAccount,
  type AccountingDocumentDetail,
  type AccountingOption,
  type AccountingTaxObligation,
  type AccountingTransactionEntryType,
  type AccountingTransactionInput,
  type AccountingTransactionType,
  type AccountingTransferInput,
  type Id,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { zEuros, zOptionalText } from "@/lib/validation";
import { AccountingAction } from "../shared/access";
import { cents, day } from "../shared/format";
import { Loaded } from "../shared/parts";
import { AllocationsEditor } from "./allocations-editor";
import {
  ACCOUNT_TYPE_LABEL,
  DAY_PATTERN,
  ENTRY_TYPES,
  TRANSACTION_TYPE_LABEL,
  allocationInputs,
  directionOfType,
  draftOfDocument,
  draftOfObligation,
  isEntryType,
  type AllocationDraft,
} from "./payments";
import { SubmitError } from "./submit-error";

// Recording a movement of money (38, section 7): `POST transactions`, with
// what it pays, and `POST transactions/transfer` for money between two own
// accounts. The person types every amount. Whether the allocations fit the
// movement is the API's to check (`400 ACCOUNTING_ALLOCATION_INVALID`); a
// day in a closed month is refused (`409 ACCOUNTING_PERIOD_CLOSED`).

export interface MovementDialogProps {
  preset?: {
    type?: AccountingTransactionType;
    documentId?: Id;
    obligationId?: Id;
  };
  onClose: () => void;
}

type Mode = "movement" | "transfer";

const TYPE_HINT: Record<AccountingTransactionEntryType, string> = {
  unassigned: "Not yet known what it is. It stays to assign.",
  payment: "It pays one or several documents.",
  owner_contribution:
    "The owner puts private money in. It changes the balance, never the profit.",
  owner_withdrawal:
    "The owner takes money out. It changes the balance, never the profit.",
  tax: "A payment to the tax office, or from it, for one or several tax obligations.",
  shop_refund:
    "A refund of the shop paid from this account, with the number of the refund.",
  other: "Anything else. It needs no document.",
};

const accountLabel = (account: AccountingAccount) =>
  `${account.name} (${ACCOUNT_TYPE_LABEL[account.type]})`;

/** The accounts that take new movements. */
function useAccounts() {
  return useQuery({
    queryKey: queryKeys.accounting.part("accounts"),
    queryFn: ({ signal }) => api.accounting.accounts.list(signal),
  });
}

const NO_ACCOUNT =
  "No account is switched on. Add an account, or switch one on, under Accounts on Payments & Transactions.";

// --- A movement --------------------------------------------------------------

const movementSchema = z
  .object({
    accountId: z.string().min(1, "Choose an account."),
    date: z.string().regex(DAY_PATTERN, "Choose the day the money moved."),
    direction: z.string(),
    amount: zEuros({ min: 1, max: ACCOUNTING_MONEY_MAX_CENTS }),
    type: z.string().refine((value) => isEntryType(value), "Choose a type."),
    counterparty: zOptionalText(200),
    reference: zOptionalText(500),
    methodId: z.string(),
    refundNumber: zOptionalText(40),
    note: zOptionalText(1000),
  })
  .refine(
    (values) =>
      directionOfType(values.type) !== null ||
      values.direction === "in" ||
      values.direction === "out",
    { path: ["direction"], message: "Choose money in or money out." },
  );

type MovementValues = z.input<typeof movementSchema>;

/**
 * Where the choice of the direction starts when a record is given: by the
 * sign of what the API states as open on it. The person can change it.
 */
function startDirection(
  document: AccountingDocumentDetail | undefined,
  obligation: AccountingTaxObligation | undefined,
): "" | "in" | "out" {
  if (document) {
    const open = document.payment.outstanding;
    if (open === 0) return "";
    const positive = open > 0;
    if (document.direction === "outgoing") return positive ? "in" : "out";
    return positive ? "out" : "in";
  }
  if (obligation) {
    const open = obligation.outstanding ?? obligation.amount;
    if (open === null || open === 0) return "";
    return open > 0 ? "out" : "in";
  }
  return "";
}

function MovementForm({
  preset,
  accounts,
  methods,
  document,
  obligation,
  onClose,
}: {
  preset: MovementDialogProps["preset"];
  accounts: readonly AccountingAccount[];
  methods: readonly AccountingOption[];
  document: AccountingDocumentDetail | undefined;
  obligation: AccountingTaxObligation | undefined;
  onClose: () => void;
}) {
  const open = accounts.filter((account) => account.active);
  const presetType =
    preset?.type && isEntryType(preset.type) ? preset.type : undefined;
  const defaults: MovementValues = {
    accountId: open.length === 1 ? (open[0]?.id ?? "") : "",
    date: berlinDay(),
    direction: startDirection(document, obligation),
    amount: "",
    type: presetType ?? (document ? "payment" : obligation ? "tax" : "payment"),
    counterparty: "",
    reference: "",
    methodId: "",
    refundNumber: "",
    note: "",
  };
  const form = useZodForm(movementSchema, { defaultValues: defaults });
  const [drafts, setDrafts] = useState<AllocationDraft[]>(() => [
    ...(document ? [draftOfDocument(document)] : []),
    ...(obligation ? [draftOfObligation(obligation)] : []),
  ]);
  const [tried, setTried] = useState(false);

  const type = useWatch({ control: form.control, name: "type" });
  const forced = directionOfType(type);
  // A payment pays documents, a tax payment pays tax obligations; the other
  // types pay no record. The rows of the other kind wait, unseen and unsent.
  const pays: AllocationDraft["kind"] | null =
    type === "payment" ? "document" : type === "tax" ? "obligation" : null;
  const shown = pays === null ? [] : drafts.filter((d) => d.kind === pays);

  const create = useMutation({
    mutationFn: (input: AccountingTransactionInput) =>
      api.accounting.transactions.create(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    const entryType = ENTRY_TYPES.find((entry) => entry === values.type);
    if (!entryType) return;
    setTried(true);
    const allocations = allocationInputs(shown);
    // A row without a valid amount says so itself.
    if (allocations === null) return;
    const direction = directionOfType(entryType) ?? values.direction;
    const input: AccountingTransactionInput = {
      accountId: values.accountId,
      date: values.date,
      // Money out is a negative amount.
      amount: direction === "out" ? -values.amount : values.amount,
      type: entryType,
      ...(values.counterparty ? { counterparty: values.counterparty } : {}),
      ...(values.reference ? { reference: values.reference } : {}),
      ...(values.methodId ? { methodId: values.methodId } : {}),
      ...(entryType === "shop_refund" && values.refundNumber
        ? { refundNumber: values.refundNumber }
        : {}),
      ...(values.note ? { note: values.note } : {}),
      ...(allocations.length > 0 ? { allocations } : {}),
    };
    const result = await create.mutateAsync(input);
    notify.success(
      "The movement is recorded",
      `${day(result.date)}, ${cents(result.amount)}${
        result.account.name ? `, ${result.account.name}` : ""
      }`,
    );
    onClose();
  });

  if (open.length === 0) {
    return (
      <DialogBody className="pb-6">
        <Alert tone="info">{NO_ACCOUNT}</Alert>
      </DialogBody>
    );
  }

  const activeMethods = methods.filter((method) => method.active);

  return (
    <form
      onSubmit={onSubmit}
      className="flex min-h-0 flex-1 flex-col"
      noValidate
    >
      <DialogBody>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField form={form} name="accountId" label="Account" required>
            <option value="">Choose an account</option>
            {open.map((account) => (
              <option key={account.id} value={account.id}>
                {accountLabel(account)}
              </option>
            ))}
          </SelectField>
          <DayField
            form={form}
            name="date"
            label="Day"
            required
            hint="The day the money moved."
          />
          <SelectField
            form={form}
            name="type"
            label="What it is"
            required
            hint={isEntryType(type) ? TYPE_HINT[type] : undefined}
          >
            {ENTRY_TYPES.map((entry) => (
              <option key={entry} value={entry}>
                {TRANSACTION_TYPE_LABEL[entry]}
              </option>
            ))}
          </SelectField>
          {forced === null ? (
            <SelectField
              form={form}
              name="direction"
              label="Direction"
              required
            >
              <option value="">Choose</option>
              <option value="in">Money in</option>
              <option value="out">Money out</option>
            </SelectField>
          ) : (
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-13 font-medium text-ink">Direction</p>
              <p className="flex h-9 items-center text-sm text-ink">
                {forced === "in" ? "Money in" : "Money out"}
              </p>
            </div>
          )}
          <MoneyField
            form={form}
            name="amount"
            label="Amount"
            required
            hint="Without a sign: the direction says whether it came in or went out."
          />
          {activeMethods.length > 0 ? (
            <SelectField
              form={form}
              name="methodId"
              label="Payment method"
              optional
            >
              <option value="">None</option>
              {activeMethods.map((method) => (
                <option key={method.id} value={method.id}>
                  {method.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <TextField
            form={form}
            name="counterparty"
            label="Counterparty"
            optional
            maxLength={200}
            hint="Who paid, or who was paid."
          />
          {type === "shop_refund" ? (
            <TextField
              form={form}
              name="refundNumber"
              label="Refund number"
              optional
              maxLength={40}
              hint="The number of the refund of the shop, so that it is not counted twice."
            />
          ) : null}
        </div>
        <TextField
          form={form}
          name="reference"
          label="Purpose"
          optional
          maxLength={500}
          hint="The purpose line of the payment."
        />
        <TextareaField
          form={form}
          name="note"
          label="Note"
          optional
          rows={2}
          maxLength={1000}
        />

        {pays !== null ? (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">
              {pays === "document"
                ? "The documents it pays"
                : "The tax obligations it pays"}
            </h3>
            <AllocationsEditor
              kinds={[pays]}
              drafts={shown}
              showProblems={tried}
              disabled={pending}
              onChange={(next) =>
                setDrafts((current) => [
                  ...current.filter((draft) => draft.kind !== pays),
                  ...next,
                ])
              }
            />
          </section>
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
          onClick={() => setTried(true)}
        >
          Record the movement
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

/** Loads what the form starts from: the accounts, and the record it is opened for. */
function MovementLoader({
  preset,
  onClose,
}: {
  preset: MovementDialogProps["preset"];
  onClose: () => void;
}) {
  const documentId = preset?.documentId;
  const obligationId = preset?.obligationId;
  const accounts = useAccounts();
  const methods = useQuery({
    queryKey: queryKeys.accounting.part("options", "payment_method"),
    queryFn: ({ signal }) =>
      api.accounting.options.list("payment_method", signal),
  });
  const document = useQuery({
    queryKey: queryKeys.accounting.record("document-to-pay", documentId ?? ""),
    queryFn: ({ signal }) =>
      api.accounting.documents.get(documentId ?? "", signal),
    enabled: Boolean(documentId),
  });
  const obligation = useQuery({
    queryKey: queryKeys.accounting.record(
      "obligation-to-pay",
      obligationId ?? "",
    ),
    queryFn: ({ signal }) =>
      api.accounting.taxCalendar.get(obligationId ?? "", signal),
    enabled: Boolean(obligationId),
  });

  if (accounts.data === undefined) {
    return (
      <DialogBody className="pb-6">
        <Loaded query={accounts} label="Loading the accounts">
          {() => null}
        </Loaded>
      </DialogBody>
    );
  }
  if (documentId && document.data === undefined) {
    return (
      <DialogBody className="pb-6">
        <Loaded
          query={document}
          label="Loading the document"
          title="The document could not be loaded"
        >
          {() => null}
        </Loaded>
      </DialogBody>
    );
  }
  if (obligationId && obligation.data === undefined) {
    return (
      <DialogBody className="pb-6">
        <Loaded
          query={obligation}
          label="Loading the tax obligation"
          title="The tax obligation could not be loaded"
        >
          {() => null}
        </Loaded>
      </DialogBody>
    );
  }
  return (
    <MovementForm
      preset={preset}
      accounts={accounts.data.items}
      methods={methods.data?.items ?? []}
      document={documentId ? document.data : undefined}
      obligation={obligationId ? obligation.data : undefined}
      onClose={onClose}
    />
  );
}

// --- A transfer between two accounts -----------------------------------------

const transferSchema = z
  .object({
    fromAccountId: z.string().min(1, "Choose the account the money leaves."),
    toAccountId: z.string().min(1, "Choose the account the money arrives on."),
    amount: zEuros({ min: 1, max: ACCOUNTING_MONEY_MAX_CENTS }),
    date: z.string().regex(DAY_PATTERN, "Choose the day the money moved."),
    reference: zOptionalText(500),
    note: zOptionalText(1000),
  })
  .refine(
    (values) =>
      values.fromAccountId === "" ||
      values.fromAccountId !== values.toAccountId,
    { path: ["toAccountId"], message: "Choose two different accounts." },
  );

type TransferValues = z.input<typeof transferSchema>;

function TransferForm({
  accounts,
  onClose,
}: {
  accounts: readonly AccountingAccount[];
  onClose: () => void;
}) {
  const open = accounts.filter((account) => account.active);
  const defaults: TransferValues = {
    fromAccountId: "",
    toAccountId: "",
    amount: "",
    date: berlinDay(),
    reference: "",
    note: "",
  };
  const form = useZodForm(transferSchema, { defaultValues: defaults });
  const transfer = useMutation({
    mutationFn: (input: AccountingTransferInput) =>
      api.accounting.transactions.transfer(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    const result = await transfer.mutateAsync({
      fromAccountId: values.fromAccountId,
      toAccountId: values.toAccountId,
      amount: values.amount,
      date: values.date,
      ...(values.reference ? { reference: values.reference } : {}),
      ...(values.note ? { note: values.note } : {}),
    });
    notify.success(
      "The transfer is recorded",
      `${day(result.in.date)}, ${cents(result.in.amount)}${
        result.out.account.name && result.in.account.name
          ? `, from ${result.out.account.name} to ${result.in.account.name}`
          : ""
      }`,
    );
    onClose();
  });

  if (open.length < 2) {
    return (
      <DialogBody className="pb-6">
        <Alert tone="info">
          A transfer needs two accounts that are switched on.
        </Alert>
      </DialogBody>
    );
  }

  const options = open.map((account) => (
    <option key={account.id} value={account.id}>
      {accountLabel(account)}
    </option>
  ));

  return (
    <form
      onSubmit={onSubmit}
      className="flex min-h-0 flex-1 flex-col"
      noValidate
    >
      <DialogBody>
        <p className="text-13 text-ink-muted">
          Two movements are recorded, one out and one in: a Stripe payout to the
          bank, cash paid in. A transfer changes the balances and never the
          profit.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            form={form}
            name="fromAccountId"
            label="From account"
            required
          >
            <option value="">Choose an account</option>
            {options}
          </SelectField>
          <SelectField
            form={form}
            name="toAccountId"
            label="To account"
            required
          >
            <option value="">Choose an account</option>
            {options}
          </SelectField>
          <MoneyField form={form} name="amount" label="Amount" required />
          <DayField form={form} name="date" label="Day" required />
        </div>
        <TextField
          form={form}
          name="reference"
          label="Purpose"
          optional
          maxLength={500}
        />
        <TextareaField
          form={form}
          name="note"
          label="Note"
          optional
          rows={2}
          maxLength={1000}
        />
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
          Record the transfer
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

function TransferLoader({ onClose }: { onClose: () => void }) {
  const accounts = useAccounts();
  return (
    <Loaded query={accounts} label="Loading the accounts" className="m-5">
      {(data) => <TransferForm accounts={data.items} onClose={onClose} />}
    </Loaded>
  );
}

// --- The dialog --------------------------------------------------------------

/**
 * The form to record a movement of money. Mounted only while it is open.
 * With `preset.documentId` or `preset.obligationId` that record is in the
 * list of what the movement pays and the type is set; `preset.type:
 * "transfer"` opens the form of a transfer.
 */
export function MovementDialog({ preset, onClose }: MovementDialogProps) {
  // Opened for a record, it records its payment: no transfer to switch to.
  const forRecord = Boolean(preset?.documentId || preset?.obligationId);
  const [mode, setMode] = useState<Mode>(
    !forRecord && preset?.type === "transfer" ? "transfer" : "movement",
  );
  const title = forRecord
    ? preset?.obligationId && !preset.documentId
      ? "Record a tax payment"
      : "Record a payment"
    : mode === "transfer"
      ? "Record a transfer"
      : "Record a movement";

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="lg">
        <DialogHeader
          title={title}
          description={
            mode === "transfer"
              ? "Money between two of your own accounts."
              : "Money that came in or went out, and what it pays."
          }
        />
        {forRecord ? null : (
          <div
            role="group"
            aria-label="What to record"
            className="flex flex-wrap gap-2 px-5 pt-3 sm:px-6"
          >
            <button
              type="button"
              aria-pressed={mode === "movement"}
              onClick={() => setMode("movement")}
              className={chipClass(mode === "movement", "px-3")}
            >
              A movement
            </button>
            <button
              type="button"
              aria-pressed={mode === "transfer"}
              onClick={() => setMode("transfer")}
              className={chipClass(mode === "transfer", "px-3")}
            >
              A transfer between accounts
            </button>
          </div>
        )}
        {mode === "transfer" ? (
          <TransferLoader onClose={onClose} />
        ) : (
          <MovementLoader preset={preset} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
