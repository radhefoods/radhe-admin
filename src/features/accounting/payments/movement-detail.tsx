"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { StatusBadge } from "@/components/domain/status-badge";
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
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Fact } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { isSessionError } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingAllocationDetail,
  AccountingAllocationInput,
  AccountingSuggestion,
  AccountingTransactionDetail,
  AccountingTransactionPatch,
  Id,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { AccountingAction } from "../shared/access";
import { cents, count, day, text } from "../shared/format";
import { ChangeError, Loaded } from "../shared/parts";
import { AllocationsEditor } from "./allocations-editor";
import {
  ENTRY_TYPES,
  TRANSACTION_TYPE_LABEL,
  allocationInputs,
  documentDetail,
  documentTitle,
  draftOfDocument,
  draftsOfAllocations,
  isEntryType,
  obligationDetail,
  reasonLabel,
  typeLabel,
  type AllocationDraft,
} from "./payments";
import { SubmitError } from "./submit-error";

// One movement of money (38, section 7): what it is, what it pays
// (`GET transactions/{id}`), the documents it most likely pays
// (`GET …/suggestions`), and the changes: its allocations
// (`PUT …/allocations`), its type and texts (`PATCH`), and deleting it. A
// movement of a closed month takes no change: the API says so, and the
// answer is shown as that.

const recordKey = (id: Id) => queryKeys.accounting.record("transactions", id);

/** A movement that still has something to assign, or that pays what it should. */
function ReconciledBadge({
  movement,
}: {
  movement: AccountingTransactionDetail;
}) {
  return movement.reconciled ? (
    <Badge tone="success">Assigned</Badge>
  ) : (
    <Badge tone="attention">To assign</Badge>
  );
}

function AllocationRow({
  allocation,
}: {
  allocation: AccountingAllocationDetail;
}) {
  const { document, obligation } = allocation;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
      <div className="min-w-0 flex-1 basis-56">
        {document ? (
          <>
            <Link
              href={routes.accountingDocument(document.id)}
              className="text-sm font-medium break-words text-link hover:underline"
            >
              {documentTitle(document)}
            </Link>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-subtle">
              {documentDetail(document)}
              <StatusBadge
                kind="accountingPayment"
                value={document.payment.status}
              />
            </p>
          </>
        ) : obligation ? (
          <>
            <p className="text-sm font-medium break-words text-ink">
              {obligation.title}
            </p>
            <p className="text-xs text-ink-subtle">
              {obligationDetail(obligation)} · to pay {cents(obligation.amount)}
            </p>
          </>
        ) : (
          <p className="text-sm text-ink-muted">
            {allocation.kind === "document"
              ? "A document that no longer exists"
              : "A tax obligation that no longer exists"}
          </p>
        )}
      </div>
      <span className="text-sm font-semibold text-ink tabular">
        {cents(allocation.amount)}
      </span>
    </li>
  );
}

/** The documents the API suggests for a movement that is still to assign. */
function Suggestions({
  movementId,
  taken,
  onUse,
}: {
  movementId: Id;
  taken: ReadonlySet<string>;
  onUse: (suggestion: AccountingSuggestion) => void;
}) {
  const suggestions = useQuery({
    queryKey: queryKeys.accounting.record(
      "transaction-suggestions",
      movementId,
    ),
    queryFn: ({ signal }) =>
      api.accounting.transactions.suggestions(movementId, signal),
  });
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-ink">Suggestions</h3>
      <p className="text-13 text-ink-muted">
        The documents this movement most likely pays, best first, with the
        reasons the books name.
      </p>
      <Loaded
        query={suggestions}
        label="Looking for documents"
        title="The suggestions could not be loaded"
      >
        {(data) =>
          data.items.length === 0 ? (
            <p className="text-13 text-ink-muted">
              No document fits this movement.
            </p>
          ) : (
            <ul className="glass-inset divide-y divide-line overflow-hidden rounded-lg">
              {data.items.map((suggestion) => {
                const { document } = suggestion;
                const used = taken.has(`document:${document.id}`);
                return (
                  <li
                    key={document.id}
                    className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1 basis-64">
                      <Link
                        href={routes.accountingDocument(document.id)}
                        className="text-sm font-medium break-words text-link hover:underline"
                      >
                        {documentTitle(document)}
                      </Link>
                      <p className="text-xs text-ink-subtle tabular">
                        {documentDetail(document)} · open{" "}
                        {cents(document.payment.outstanding)} · score{" "}
                        {count(suggestion.score)}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {suggestion.reasons.map((reason) => (
                          <Badge key={reason} tone="moving" dot={false}>
                            {reasonLabel(reason)}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-semibold text-ink tabular">
                        {cents(suggestion.amount)}
                      </span>
                      <AccountingAction
                        permission="accounting.reconcile"
                        quiet
                        size="sm"
                        disabled={used}
                        aria-label={
                          used
                            ? `${document.reference} is in the list`
                            : `Use ${document.reference}`
                        }
                        onClick={() => onUse(suggestion)}
                      >
                        {used ? "In the list" : "Use"}
                      </AccountingAction>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </section>
  );
}

// --- The type and the texts ---------------------------------------------------

const editSchema = z.object({
  type: z.string(),
  counterparty: z.string().trim().max(200, "At most 200 characters."),
  reference: z.string().trim().max(500, "At most 500 characters."),
  methodId: z.string(),
  refundNumber: z.string().trim().max(40, "At most 40 characters."),
  note: z.string().trim().max(1000, "At most 1000 characters."),
});

type EditValues = z.input<typeof editSchema>;

function EditForm({
  movement,
  onDone,
}: {
  movement: AccountingTransactionDetail;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const isTransfer = movement.type === "transfer";
  const defaults: EditValues = {
    type: movement.type,
    counterparty: movement.counterparty ?? "",
    reference: movement.reference ?? "",
    methodId: movement.method?.id ?? "",
    refundNumber: movement.refundNumber ?? "",
    note: movement.note ?? "",
  };
  const form = useZodForm(editSchema, { defaultValues: defaults });
  const methods = useQuery({
    queryKey: queryKeys.accounting.part("options", "payment_method"),
    queryFn: ({ signal }) =>
      api.accounting.options.list("payment_method", signal),
  });
  const update = useMutation({
    mutationFn: (patch: AccountingTransactionPatch) =>
      api.accounting.transactions.update(movement.id, patch),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (result) =>
      queryClient.setQueryData(recordKey(movement.id), result),
  });

  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    // What differs from the record; `null` takes a text away.
    const changed = (typed: string, saved: string | null) =>
      typed !== (saved ?? "");
    const patch: AccountingTransactionPatch = {
      ...(!isTransfer &&
      values.type !== movement.type &&
      isEntryType(values.type)
        ? { type: values.type }
        : {}),
      ...(changed(values.counterparty, movement.counterparty)
        ? { counterparty: values.counterparty || null }
        : {}),
      ...(changed(values.reference, movement.reference)
        ? { reference: values.reference || null }
        : {}),
      ...(changed(values.methodId, movement.method?.id ?? null)
        ? { methodId: values.methodId || null }
        : {}),
      ...(changed(values.refundNumber, movement.refundNumber)
        ? { refundNumber: values.refundNumber || null }
        : {}),
      ...(changed(values.note, movement.note)
        ? { note: values.note || null }
        : {}),
    };
    if (Object.keys(patch).length > 0) {
      await update.mutateAsync(patch);
      notify.success("The movement is saved");
    }
    onDone();
  });

  const choices = (methods.data?.items ?? []).filter(
    (method) => method.active || method.id === movement.method?.id,
  );
  // A method that is gone from the list keeps its place while it is chosen.
  const orphan =
    movement.method &&
    !choices.some((method) => method.id === movement.method?.id)
      ? movement.method
      : null;

  return (
    <form
      onSubmit={onSubmit}
      className="flex min-h-0 flex-1 flex-col"
      noValidate
    >
      <DialogBody>
        <p className="text-13 text-ink-muted">
          The account, the day and the amount of a movement do not change. When
          one of them is wrong, delete the movement and record it again.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {isTransfer ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-13 font-medium text-ink">What it is</p>
              <p className="flex h-9 items-center text-sm text-ink">
                {TRANSACTION_TYPE_LABEL.transfer}: a transfer stays one
              </p>
            </div>
          ) : (
            <SelectField form={form} name="type" label="What it is" required>
              {ENTRY_TYPES.map((entry) => (
                <option key={entry} value={entry}>
                  {TRANSACTION_TYPE_LABEL[entry]}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField
            form={form}
            name="methodId"
            label="Payment method"
            optional
          >
            <option value="">None</option>
            {orphan ? (
              <option value={orphan.id}>
                {orphan.name ?? "A method that no longer exists"}
              </option>
            ) : null}
            {choices.map((method) => (
              <option key={method.id} value={method.id}>
                {method.name}
              </option>
            ))}
          </SelectField>
          <TextField
            form={form}
            name="counterparty"
            label="Counterparty"
            optional
            maxLength={200}
          />
          <TextField
            form={form}
            name="refundNumber"
            label="Refund number"
            optional
            maxLength={40}
            hint="Only for a refund of the shop."
          />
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
        <Button variant="ghost" size="lg" disabled={pending} onClick={onDone}>
          Back
        </Button>
        <AccountingAction
          permission="accounting.payments"
          type="submit"
          variant="primary"
          size="lg"
          loading={pending}
        >
          Save the movement
        </AccountingAction>
      </DialogFooter>
    </form>
  );
}

// --- The movement --------------------------------------------------------------

function View({
  movement,
  onEdit,
  onClose,
  onOpen,
}: {
  movement: AccountingTransactionDetail;
  onEdit: () => void;
  onClose: () => void;
  onOpen: (id: Id) => void;
}) {
  const queryClient = useQueryClient();
  // The rows while "what it pays" is being changed; `null`: as it is saved.
  const [drafts, setDrafts] = useState<AllocationDraft[] | null>(null);
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);

  const save = useMutation({
    mutationFn: (allocations: AccountingAllocationInput[]) =>
      api.accounting.transactions.setAllocations(movement.id, allocations),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (result) => {
      queryClient.setQueryData(recordKey(movement.id), result);
      setDrafts(null);
      setTried(false);
      notify.success(
        result.allocations.length === 0
          ? "The movement is free again"
          : "What the movement pays is saved",
      );
    },
  });
  const remove = useMutation({
    mutationFn: () => api.accounting.transactions.remove(movement.id),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const saved = draftsOfAllocations(movement.allocations);
  const taken = new Set((drafts ?? saved).map((draft) => draft.key));
  const transferId = movement.transferId;

  function takeSuggestion(suggestion: AccountingSuggestion) {
    const draft = draftOfDocument(suggestion.document, suggestion.amount);
    save.reset();
    setDrafts((current) => {
      const rows = current ?? saved;
      return rows.some((row) => row.key === draft.key)
        ? rows
        : [...rows, draft];
    });
  }

  function submit() {
    if (drafts === null) return;
    setTried(true);
    const allocations = allocationInputs(drafts);
    // A row without a valid amount says so itself.
    if (allocations === null) return;
    save.mutate(allocations);
  }

  return (
    <>
      <DialogBody>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
          <Fact label="Day">{day(movement.date)}</Fact>
          <Fact label="Account">
            {movement.account.name ?? "An account that no longer exists"}
          </Fact>
          <Fact label="Amount">
            <span className="font-semibold tabular">
              {cents(movement.amount)}
            </span>
          </Fact>
          <Fact label="What it is">{typeLabel(movement.type)}</Fact>
          <Fact label="Counterparty">{text(movement.counterparty)}</Fact>
          <Fact label="Payment method">
            {movement.method
              ? (movement.method.name ?? "A method that no longer exists")
              : text(null)}
          </Fact>
          <Fact label="Purpose" className="sm:col-span-3">
            {text(movement.reference)}
          </Fact>
          {movement.refundNumber ? (
            <Fact label="Refund number">{movement.refundNumber}</Fact>
          ) : null}
          {movement.note ? (
            <Fact label="Note" className="sm:col-span-3">
              {movement.note}
            </Fact>
          ) : null}
        </dl>

        <div className="flex flex-wrap items-center gap-2">
          <ReconciledBadge movement={movement} />
          {movement.imported ? (
            <Badge tone="neutral" dot={false}>
              From a bank statement
            </Badge>
          ) : null}
          {movement.automatic ? (
            <Badge tone="neutral" dot={false}>
              Made by the system: a document the owner paid privately
            </Badge>
          ) : null}
          {transferId ? (
            <Button variant="link" onClick={() => onOpen(transferId)}>
              Open the movement on the other account
            </Button>
          ) : null}
        </div>

        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">What it pays</h3>
              <p className="text-13 text-ink-muted tabular">
                Of the movement, still to assign: {cents(movement.unassigned)}
              </p>
            </div>
            {drafts === null ? (
              <AccountingAction
                permission="accounting.reconcile"
                quiet
                size="sm"
                onClick={() => {
                  save.reset();
                  setDrafts(saved);
                }}
              >
                Change what it pays
              </AccountingAction>
            ) : null}
          </div>

          {drafts === null ? (
            movement.allocations.length === 0 ? (
              <p className="text-13 text-ink-muted">
                It pays no document and no tax obligation.
              </p>
            ) : (
              <ul className="glass-inset divide-y divide-line overflow-hidden rounded-lg">
                {movement.allocations.map((allocation) => (
                  <AllocationRow key={allocation.id} allocation={allocation} />
                ))}
              </ul>
            )
          ) : (
            <>
              <AllocationsEditor
                kinds={["document", "obligation"]}
                drafts={drafts}
                showProblems={tried}
                disabled={save.isPending}
                onChange={setDrafts}
              />
              <p className="text-13 text-ink-muted">
                The list replaces what the movement paid before. Saved empty,
                the movement is free again and what it paid is open.
              </p>
              {save.isError && !isSessionError(save.error) ? (
                <ChangeError error={save.error} />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <AccountingAction
                  permission="accounting.reconcile"
                  quiet
                  variant="primary"
                  loading={save.isPending}
                  onClick={submit}
                >
                  {drafts.length === 0
                    ? "Free the movement"
                    : "Save what it pays"}
                </AccountingAction>
                <Button
                  variant="ghost"
                  disabled={save.isPending}
                  onClick={() => {
                    save.reset();
                    setDrafts(null);
                    setTried(false);
                  }}
                >
                  Leave it as it is
                </Button>
              </div>
            </>
          )}
        </section>

        {movement.reconciled ? null : (
          <Suggestions
            movementId={movement.id}
            taken={taken}
            onUse={takeSuggestion}
          />
        )}
      </DialogBody>
      <DialogFooter>
        <AccountingAction
          permission="accounting.payments"
          quiet
          variant="danger-outline"
          size="lg"
          className="sm:mr-auto"
          onClick={() => setRemoving(true)}
        >
          Delete
        </AccountingAction>
        <AccountingAction
          permission="accounting.payments"
          quiet
          size="lg"
          onClick={onEdit}
        >
          Change the details
        </AccountingAction>
        <Button variant="ghost" size="lg" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Delete this movement?"
        description={
          transferId
            ? "It is a transfer: the movement on the other account is deleted with it."
            : "What it paid is open again. A movement of a closed month cannot be deleted."
        }
        facts={[
          { label: "Day", value: day(movement.date) },
          {
            label: "Account",
            value: movement.account.name ?? "An account that no longer exists",
          },
          { label: "Amount", value: cents(movement.amount), strong: true },
        ]}
        confirmLabel="Delete the movement"
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync();
          notify.success("The movement is deleted");
          onClose();
        }}
      />
    </>
  );
}

/**
 * One movement in a dialog. Mounted only while it is open; `onOpen` shows
 * another movement in its place (the other half of a transfer).
 */
export function MovementDetailDialog({
  id,
  onClose,
  onOpen,
}: {
  id: Id;
  onClose: () => void;
  onOpen: (id: Id) => void;
}) {
  const [editing, setEditing] = useState(false);
  const movement = useQuery({
    queryKey: recordKey(id),
    queryFn: ({ signal }) => api.accounting.transactions.get(id, signal),
  });
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent size="xl">
        <DialogHeader
          title={editing ? "Change the movement" : "Movement"}
          description={
            movement.data
              ? `${day(movement.data.date)}, ${cents(movement.data.amount)}`
              : undefined
          }
        />
        {movement.data === undefined ? (
          <DialogBody className="pb-6">
            <Loaded
              query={movement}
              label="Loading the movement"
              title="The movement could not be loaded"
            >
              {() => null}
            </Loaded>
          </DialogBody>
        ) : editing ? (
          <EditForm
            key={movement.data.id}
            movement={movement.data}
            onDone={() => setEditing(false)}
          />
        ) : (
          <View
            key={movement.data.id}
            movement={movement.data}
            onEdit={() => setEditing(true)}
            onClose={onClose}
            onOpen={onOpen}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
