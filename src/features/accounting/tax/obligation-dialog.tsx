"use client";

import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { DayField, MoneyField } from "@/components/form/fields";
import {
  FormError,
  SelectField,
  TextField,
  TextareaField,
  useSubmit,
  useZodForm,
  type SubmitState,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { FactRows } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { isCalendarDay } from "@/features/analytics/range";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation } from "@/lib/api/query-keys";
import {
  ACCOUNTING_OBLIGATION_STATUSES,
  ACCOUNTING_OBLIGATION_TYPES,
  type AccountingObligationInput,
  type AccountingObligationPatch,
  type AccountingTaxObligation,
  type Id,
} from "@/lib/api/types";
import { centsToInput } from "@/lib/format/money";
import { AccountingAction } from "../shared/access";
import { day } from "../shared/format";
import { ChangeError } from "../shared/parts";
import {
  PERIOD_KEY,
  SIGNED_AMOUNT_PROBLEM,
  obligationSourceLabel,
  obligationStatusLabel,
  obligationTypeLabel,
  parseSignedEuros,
  taxGroupLabel,
} from "./tax";

// Entering and changing an obligation of the tax calendar (`POST` and
// `PATCH tax-calendar`, both `accounting.tax`). What is paid is never set
// here: it comes from the money movements assigned to the obligation.

const TITLE_MIN = 2;
const TITLE_MAX = 160;
const NOTE_MAX = 1000;
const TITLE_PROBLEM = `${TITLE_MIN} to ${TITLE_MAX} characters.`;

/** A euro amount that may be negative, or `null` when the field is empty. */
const zSignedAmount = z.string().transform((value, context) => {
  if (value.trim() === "") return null;
  const amount = parseSignedEuros(value);
  if (amount === null) {
    context.addIssue({ code: "custom", message: SIGNED_AMOUNT_PROBLEM });
    return z.NEVER;
  }
  return amount;
});

const zDeadline = z.string().refine(isCalendarDay, "Choose the deadline.");
const zNote = z
  .string()
  .trim()
  .max(NOTE_MAX, `At most ${NOTE_MAX} characters.`);

const createSchema = z.object({
  type: z.enum(ACCOUNTING_OBLIGATION_TYPES),
  period: z
    .string()
    .trim()
    .regex(
      PERIOD_KEY,
      "A year, a quarter or a month: 2026, 2026-Q4 or 2026-11.",
    ),
  title: z
    .string()
    .trim()
    .min(TITLE_MIN, TITLE_PROBLEM)
    .max(TITLE_MAX, TITLE_PROBLEM),
  dueDate: zDeadline,
  amount: zSignedAmount,
  note: zNote,
});
type CreateValues = z.output<typeof createSchema>;

const editSchema = z.object({
  // Checked on saving: the title counts only for an obligation entered by hand.
  title: z.string().trim(),
  dueDate: zDeadline,
  amount: zSignedAmount,
  status: z.enum(ACCOUNTING_OBLIGATION_STATUSES),
  note: zNote,
});
type EditValues = z.output<typeof editSchema>;

/** What the dialog is opened for. */
export type ObligationEdit =
  { mode: "new" } | { mode: "edit"; obligation: AccountingTaxObligation };

const AMOUNT_HINT =
  "As the return or the notice states it. A minus in front when the tax office pays back: -300.00";

/** What the API refused: a closed month is named as what it is. */
function Refused({ state }: { state: SubmitState | null }) {
  if (state && hasErrorCode(state.error, "ACCOUNTING_PERIOD_CLOSED")) {
    return <ChangeError error={state.error} />;
  }
  return <FormError state={state} />;
}

function CreateForm({ onClose }: { onClose: () => void }) {
  const create = useMutation({
    mutationFn: (input: AccountingObligationInput) =>
      api.accounting.taxCalendar.create(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const form = useZodForm(createSchema, {
    defaultValues: {
      type: "other",
      period: "",
      title: "",
      dueDate: "",
      amount: "",
      note: "",
    },
  });
  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: CreateValues) => {
      const saved = await create.mutateAsync({
        type: values.type,
        period: values.period,
        title: values.title,
        dueDate: values.dueDate,
        ...(values.amount !== null ? { amount: values.amount } : {}),
        ...(values.note !== "" ? { note: values.note } : {}),
      });
      notify.success(
        "Obligation added",
        `${saved.title}, due ${day(saved.dueDate)}. It stands on the calendar of the year of its period (${saved.period}).`,
      );
      onClose();
    },
  );

  return (
    <form
      onSubmit={(event) => {
        event.stopPropagation();
        void onSubmit(event);
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogHeader
        title="New obligation"
        description="Something the tax office expects by a day: a prepayment from a notice, a return. The returns of the Umsatzsteuer, the Gewerbesteuererklärung and the EÜR are put on the calendar by the system."
      />
      <DialogBody>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField form={form} name="type" label="Type" required>
            {ACCOUNTING_OBLIGATION_TYPES.map((type) => (
              <option key={type} value={type}>
                {obligationTypeLabel(type)}
              </option>
            ))}
          </SelectField>
          <TextField
            form={form}
            name="period"
            label="Period"
            required
            autoComplete="off"
            placeholder="2026-Q4"
            hint="What it is for: 2026, 2026-Q4 or 2026-11."
            className="tabular"
          />
        </div>
        <TextField
          form={form}
          name="title"
          label="Title"
          required
          autoComplete="off"
          maxLength={TITLE_MAX}
          placeholder="Gewerbesteuer-Vorauszahlung Q4 2026"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <DayField form={form} name="dueDate" label="Deadline" required />
          <MoneyField
            form={form}
            name="amount"
            label="To pay"
            optional
            hint={AMOUNT_HINT}
          />
        </div>
        <TextareaField
          form={form}
          name="note"
          label="Note"
          optional
          rows={3}
          maxLength={NOTE_MAX}
        />
        <p className="text-13 text-ink-muted">
          Paid is never set here. Record the payment as a money movement on the
          obligation once the money has moved.
        </p>
        <Refused state={state} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="lg" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <AccountingAction
          permission="accounting.tax"
          quiet
          type="submit"
          variant="primary"
          size="lg"
          loading={pending}
        >
          Add the obligation
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

function EditForm({
  obligation,
  onClose,
}: {
  obligation: AccountingTaxObligation;
  onClose: () => void;
}) {
  const manual = obligation.source === "manual";
  const update = useMutation({
    mutationFn: (input: { id: Id; patch: AccountingObligationPatch }) =>
      api.accounting.taxCalendar.update(input.id, input.patch),
    meta: { invalidates: invalidation.accounting, silent: true },
  });
  const form = useZodForm(editSchema, {
    defaultValues: {
      title: obligation.title,
      dueDate: obligation.dueDate,
      amount: centsToInput(obligation.amount),
      status: obligation.status,
      note: obligation.note ?? "",
    },
  });
  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: EditValues) => {
      if (
        manual &&
        (values.title.length < TITLE_MIN || values.title.length > TITLE_MAX)
      ) {
        form.setError(
          "title",
          { type: "manual", message: TITLE_PROBLEM },
          { shouldFocus: true },
        );
        return;
      }
      // Only what differs from the record is sent.
      const patch: AccountingObligationPatch = {};
      if (manual && values.title !== obligation.title) {
        patch.title = values.title;
      }
      if (values.dueDate !== obligation.dueDate) patch.dueDate = values.dueDate;
      if (values.amount !== obligation.amount) patch.amount = values.amount;
      if (values.status !== obligation.status) patch.status = values.status;
      // An empty note counts as not sent: it cannot take a note away.
      if (values.note !== "" && values.note !== (obligation.note ?? "")) {
        patch.note = values.note;
      }
      if (Object.keys(patch).length === 0) {
        notify.info("Nothing changed");
        onClose();
        return;
      }
      const saved = await update.mutateAsync({ id: obligation.id, patch });
      notify.success(`${saved.title} saved`);
      onClose();
    },
  );

  return (
    <form
      onSubmit={(event) => {
        event.stopPropagation();
        void onSubmit(event);
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogHeader
        title={obligation.title}
        description="The amount of the return or the notice, a deadline the tax office extended, whether the return is handed in."
      />
      <DialogBody>
        <FactRows
          rows={[
            { label: "Type", value: obligationTypeLabel(obligation.type) },
            { label: "Tax", value: taxGroupLabel(obligation.tax) },
            { label: "Period", value: obligation.period },
            {
              label: "Source",
              value: obligationSourceLabel(obligation.source),
            },
          ]}
        />
        {manual ? (
          <TextField
            form={form}
            name="title"
            label="Title"
            required
            autoComplete="off"
            maxLength={TITLE_MAX}
          />
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <DayField
            form={form}
            name="dueDate"
            label="Deadline"
            required
            hint="Change it when the tax office extended the deadline."
          />
          <MoneyField
            form={form}
            name="amount"
            label="To pay"
            optional
            hint={`${AMOUNT_HINT}. Empty: not known yet.`}
          />
        </div>
        <SelectField
          form={form}
          name="status"
          label="Status"
          hint="Paid is never set here: it comes from the money movements recorded on the obligation."
        >
          {ACCOUNTING_OBLIGATION_STATUSES.map((status) => (
            <option key={status} value={status}>
              {obligationStatusLabel(status)}
            </option>
          ))}
        </SelectField>
        <TextareaField
          form={form}
          name="note"
          label="Note"
          optional
          rows={3}
          maxLength={NOTE_MAX}
          hint="An empty note changes nothing: a note can be replaced, not removed."
        />
        <Refused state={state} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="lg" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <AccountingAction
          permission="accounting.tax"
          quiet
          type="submit"
          variant="primary"
          size="lg"
          loading={pending}
        >
          Save changes
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

/** Entering an obligation by hand, or changing one. Mounted only while open. */
export function ObligationDialog({
  edit,
  onClose,
}: {
  edit: ObligationEdit;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="lg">
        {edit.mode === "edit" ? (
          <EditForm
            key={edit.obligation.id}
            obligation={edit.obligation}
            onClose={onClose}
          />
        ) : (
          <CreateForm onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
