"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RadioGroup, RadioItem } from "@/components/ui/controls";
import { DialogBody, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert, Fact, Skeleton } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode, isSessionError } from "@/lib/api/errors";
import {
  WITHDRAWAL_REJECTION_REASONS,
  WITHDRAWAL_RULES,
  WITHDRAWAL_SETTLEMENTS,
  type OrderItem,
  type WithdrawalAcceptInput,
  type WithdrawalDetail,
  type WithdrawalRejectionReason,
  type WithdrawalSettlement,
} from "@/lib/api/types";
import { useDecideWithdrawal, useOrderLines } from "./queries";
import {
  REJECTION_REASON_LABEL,
  REJECTION_REASON_TEXT,
  SETTLEMENT_LABEL,
  SETTLEMENT_TEXT,
  declarationOf,
} from "./rules";

// The decision of the shop on a declaration of withdrawal (43.1): accept
// it with a way to settle, say why there is no right of withdrawal, or
// mark an accepted one as completed.

/** The refusals after which the details are read again and say why. */
const CHANGED = [
  "WITHDRAWAL_ALREADY_DECIDED",
  "WITHDRAWAL_NOT_FOUND",
  "WITHDRAWAL_ORDER_MISSING",
  "WITHDRAWAL_NOT_ACCEPTED",
] as const;

function Labelled({
  label,
  optional,
  hint,
  error,
  children,
}: {
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string | null;
  children: (props: {
    id: string;
    "aria-describedby"?: string;
    "aria-invalid"?: true;
  }) => ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-13 font-medium text-ink">
        {label}
        {optional ? (
          <span className="ml-1.5 font-normal text-ink-subtle">optional</span>
        ) : null}
      </label>
      {children({
        id,
        ...(note ? { "aria-describedby": noteId } : {}),
        ...(error ? { "aria-invalid": true as const } : {}),
      })}
      {note ? (
        <p
          id={noteId}
          className={
            error ? "text-13 text-danger-fg" : "text-13 text-ink-subtle"
          }
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** The two notes of a decision: one the customer reads, one for the team. */
function Notes({
  note,
  onNote,
  noteRequired,
  internalNote,
  onInternalNote,
}: {
  note: string;
  onNote: (value: string) => void;
  /** With the reason "Other" the customer must be told why. */
  noteRequired?: boolean;
  internalNote: string;
  onInternalNote: (value: string) => void;
}) {
  return (
    <>
      <Labelled
        label="Note to the customer"
        optional={!noteRequired}
        hint={
          noteRequired
            ? "Required with “Other”: it is the only reason the customer reads."
            : "Added to the email of the decision, in a box “A note from Radhe Foods”."
        }
      >
        {(props) => (
          <Textarea
            {...props}
            rows={3}
            maxLength={WITHDRAWAL_RULES.noteMax}
            required={noteRequired}
            value={note}
            onChange={(event) => onNote(event.target.value)}
            className="min-h-0"
          />
        )}
      </Labelled>
      <Labelled
        label="Internal note"
        optional
        hint="For the team only. It never reaches the customer."
      >
        {(props) => (
          <Textarea
            {...props}
            rows={2}
            maxLength={WITHDRAWAL_RULES.noteMax}
            value={internalNote}
            onChange={(event) => onInternalNote(event.target.value)}
            className="min-h-0"
          />
        )}
      </Labelled>
    </>
  );
}

const text = (value: string) => value.trim() || undefined;

/** The units of a line the customer still has: delivered and not returned. */
function keptOf(item: OrderItem): number {
  return Math.max(0, item.deliveredQuantity - item.returnedQuantity);
}

/**
 * The goods of the return: every line of the order with the units the
 * customer still has, all of them chosen from the start. Units that are
 * in an open return already are not known here: the API refuses more than
 * is left, and says so.
 */
function ReturnGoods({
  orderId,
  quantities,
  onChange,
}: {
  orderId: string;
  /** By `variantId`; a line without an entry takes everything. */
  quantities: Record<string, number>;
  onChange: (variantId: string, quantity: number) => void;
}) {
  const order = useOrderLines(orderId);
  const legend = useId();

  if (order.isError && !order.data) {
    return (
      <Alert
        tone="warning"
        title="The goods of the order could not be loaded"
        actions={
          <Button onClick={() => void order.refetch()}>Try again</Button>
        }
      >
        Without a choice the return is opened for every unit the customer still
        has.
      </Alert>
    );
  }
  if (!order.data) return <Skeleton className="h-24 rounded-lg" />;

  return (
    <fieldset
      aria-labelledby={legend}
      className="glass-inset flex flex-col gap-2 rounded-lg p-3"
    >
      <div className="flex flex-col gap-0.5">
        <p id={legend} className="text-13 font-medium text-ink">
          Goods to take back
        </p>
        <p className="text-13 text-ink-subtle">
          Every unit the customer still has is chosen. Lower a number to leave
          units with the customer.
        </p>
      </div>
      <ul className="divide-y divide-line">
        {order.data.items.map((item) => {
          const kept = keptOf(item);
          const chosen = quantities[item.variantId] ?? kept;
          return (
            <li
              key={item.variantId}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2"
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-sm break-words text-ink">
                  {item.displayName}
                </span>
                <span className="text-13 text-ink-subtle tabular">
                  {item.sku} ·{" "}
                  {kept === 0
                    ? "nothing left with the customer"
                    : `${kept} with the customer`}
                </span>
              </span>
              <span className="flex items-center gap-2 text-13 text-ink-muted">
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={kept}
                  step={1}
                  disabled={kept === 0}
                  aria-label={`Units of ${item.displayName} to take back`}
                  value={chosen}
                  onChange={(event) => {
                    const value = Math.trunc(Number(event.target.value));
                    onChange(
                      item.variantId,
                      Number.isFinite(value)
                        ? Math.min(kept, Math.max(0, value))
                        : 0,
                    );
                  }}
                  className="w-20 text-right tabular"
                />
                <span className="tabular">of {kept}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/**
 * "Accept" (`POST /withdrawals/{id}/accept`): the choice of how the
 * withdrawal is settled. "Cancel the order" and "Open a return" are
 * offered only where the API says they are possible; "Settle by hand"
 * always. The customer gets an email. When settling fails nothing is
 * decided, and the answer of the API stays here.
 */
export function AcceptWithdrawal({
  withdrawal,
  onDone,
  onChanged,
  onBack,
}: {
  withdrawal: WithdrawalDetail;
  /** Accepted: back to the details, which show the answer. */
  onDone: () => void;
  /** The declaration is not what the panel showed: back to the details, which say why. */
  onChanged: (error: unknown) => void;
  onBack: () => void;
}) {
  const decide = useDecideWithdrawal();
  const group = useId();
  const offered = WITHDRAWAL_SETTLEMENTS.filter(
    (settlement) =>
      settlement === "manual" ||
      (settlement === "order_cancelled"
        ? withdrawal.possible?.cancelOrder
        : withdrawal.possible?.openReturn),
  );
  const [settlement, setSettlement] = useState<WithdrawalSettlement | "">("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [internalNote, setInternalNote] = useState("");
  // Read only when a return is chosen: the lines of the order to pick from.
  const order = useOrderLines(withdrawal.order?.id, settlement === "return");

  // Only what was lowered is a choice: untouched, the API takes every unit.
  const lines = order.data?.items ?? [];
  const lowered = lines.some(
    (item) => (quantities[item.variantId] ?? keptOf(item)) < keptOf(item),
  );
  const items = lines
    .map((item) => ({
      variantId: item.variantId,
      quantity: quantities[item.variantId] ?? keptOf(item),
    }))
    .filter((item) => item.quantity > 0);
  const nothingChosen =
    settlement === "return" && lowered && items.length === 0;

  const submit = () => {
    if (settlement === "") return;
    const input: WithdrawalAcceptInput = {
      settlement,
      ...(settlement === "return" && lowered ? { items } : {}),
      note: text(note),
      internalNote: text(internalNote),
    };
    decide.mutate(
      { id: withdrawal.id, step: "accept", input },
      {
        onSuccess: (accepted) => {
          notify.success(
            "The withdrawal is accepted",
            accepted.decision?.return?.returnNumber
              ? `Return ${accepted.decision.return.returnNumber} is open. The customer was told by email.`
              : "The customer was told by email.",
          );
          onDone();
        },
        onError: (error) => {
          if (hasErrorCode(error, ...CHANGED)) onChanged(error);
        },
      },
    );
  };

  return (
    <>
      <DialogHeader
        title="Accept the withdrawal"
        description="The shop recognises the withdrawal. Choose how it is settled; the customer is told by email what happens next and by when."
      />
      <DialogBody className="gap-4">
        <dl className="glass-inset grid gap-x-6 gap-y-3 rounded-lg p-3 sm:grid-cols-3">
          <Fact label="Declared by">{withdrawal.name}</Fact>
          <Fact label="Order">
            {withdrawal.order?.orderNumber ?? (
              <span className="text-ink-subtle">No order</span>
            )}
          </Fact>
          <Fact label="Email address">
            <span className="break-all">{withdrawal.email}</span>
          </Fact>
        </dl>

        <div className="flex flex-col gap-2">
          <p id={group} className="text-13 font-medium text-ink">
            How it is settled
          </p>
          <RadioGroup
            aria-labelledby={group}
            value={settlement}
            onValueChange={(value) =>
              setSettlement(value as WithdrawalSettlement)
            }
          >
            {offered.map((option) => {
              const id = `${group}-${option}`;
              return (
                <div key={option} className="flex items-start gap-2.5">
                  <RadioItem
                    id={id}
                    value={option}
                    aria-describedby={`${id}-text`}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <label
                      htmlFor={id}
                      className="text-sm font-medium text-ink"
                    >
                      {SETTLEMENT_LABEL[option]}
                    </label>
                    <span id={`${id}-text`} className="text-13 text-ink-muted">
                      {SETTLEMENT_TEXT[option]}
                    </span>
                  </span>
                </div>
              );
            })}
          </RadioGroup>
          {offered.length === 1 ? (
            <p className="text-13 text-ink-subtle">
              As the order stands it can neither be cancelled nor returned here:
              only settling by hand is open.
            </p>
          ) : null}
        </div>

        {settlement === "return" && withdrawal.order ? (
          <>
            <ReturnGoods
              orderId={withdrawal.order.id}
              quantities={quantities}
              onChange={(variantId, quantity) =>
                setQuantities((current) => ({
                  ...current,
                  [variantId]: quantity,
                }))
              }
            />
            {nothingChosen ? (
              <p role="alert" className="text-13 text-danger-fg">
                Choose at least one unit to take back.
              </p>
            ) : null}
          </>
        ) : null}

        <Notes
          note={note}
          onNote={setNote}
          internalNote={internalNote}
          onInternalNote={setInternalNote}
        />

        {decide.isError && !isSessionError(decide.error) ? (
          <Alert tone="danger" title="The withdrawal was not accepted">
            {errorMessage(decide.error)} Nothing was decided and no email was
            sent.
          </Alert>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="lg" onClick={onBack}>
          Back to the declaration
        </Button>
        <Button
          variant="primary"
          size="lg"
          loading={decide.isPending}
          disabled={settlement === "" || nothingChosen}
          onClick={submit}
        >
          Accept the withdrawal
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * "Reject" (`POST /withdrawals/{id}/reject`): the reason, and a note to
 * the customer that "Other" requires. The customer gets an email; nothing
 * about an order changes.
 */
export function RejectWithdrawalDialog({
  withdrawal,
  onClose,
  onChanged,
}: {
  /** The declaration to reject; `null`: closed. */
  withdrawal: WithdrawalDetail | null;
  onClose: () => void;
  onChanged: (error: unknown) => void;
}) {
  const decide = useDecideWithdrawal();
  const [reason, setReason] = useState<WithdrawalRejectionReason | "">("");
  const [note, setNote] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const noteRequired = reason === "other";
  const reset = () => {
    setReason("");
    setNote("");
    setInternalNote("");
  };

  return (
    <ConfirmDialog
      open={withdrawal !== null}
      onOpenChange={(open) => {
        if (open) return;
        reset();
        onClose();
      }}
      title="Reject this withdrawal?"
      description="The shop says that there is no right of withdrawal here, and why. The customer is told by email, which ends by saying that the rights in case of defects are not affected. Nothing about an order changes. A decision cannot be taken back."
      facts={
        withdrawal
          ? [
              { label: "Declared by", value: withdrawal.name },
              {
                label: "Order",
                value: withdrawal.order?.orderNumber ?? "No order",
              },
            ]
          : []
      }
      tone="danger"
      confirmLabel="Reject the withdrawal"
      cancelLabel="Keep it undecided"
      canConfirm={reason !== "" && (!noteRequired || note.trim() !== "")}
      onConfirm={async () => {
        if (!withdrawal || reason === "") return;
        try {
          await decide.mutateAsync({
            id: withdrawal.id,
            step: "reject",
            input: {
              reason,
              note: text(note),
              internalNote: text(internalNote),
            },
          });
        } catch (error) {
          // The declaration changed meanwhile: its details say so.
          if (!hasErrorCode(error, ...CHANGED)) throw error;
          onChanged(error);
          reset();
          return;
        }
        reset();
        notify.success(
          "The withdrawal is rejected",
          `${declarationOf(withdrawal)}. The customer was told by email.`,
        );
      }}
    >
      <Labelled
        label="Reason"
        hint={reason ? REJECTION_REASON_TEXT[reason] : undefined}
      >
        {(props) => (
          <Select
            {...props}
            required
            value={reason}
            onChange={(event) =>
              setReason(event.target.value as WithdrawalRejectionReason | "")
            }
          >
            <option value="">Choose a reason</option>
            {WITHDRAWAL_REJECTION_REASONS.map((entry) => (
              <option key={entry} value={entry}>
                {REJECTION_REASON_LABEL[entry]}
              </option>
            ))}
          </Select>
        )}
      </Labelled>
      <Notes
        note={note}
        onNote={setNote}
        noteRequired={noteRequired}
        internalNote={internalNote}
        onInternalNote={setInternalNote}
      />
    </ConfirmDialog>
  );
}

/**
 * "Mark as completed" (`POST /withdrawals/{id}/complete`) on an accepted
 * withdrawal: the goods are back or never left, and the money went back.
 * No email is sent.
 */
export function CompleteWithdrawalDialog({
  withdrawal,
  onClose,
  onChanged,
}: {
  /** The declaration to complete; `null`: closed. */
  withdrawal: WithdrawalDetail | null;
  onClose: () => void;
  onChanged: (error: unknown) => void;
}) {
  const decide = useDecideWithdrawal();
  const [internalNote, setInternalNote] = useState("");

  return (
    <ConfirmDialog
      open={withdrawal !== null}
      onOpenChange={(open) => {
        if (open) return;
        setInternalNote("");
        onClose();
      }}
      title="Mark this withdrawal as completed?"
      description="Say so when the withdrawal is settled: the goods are back or never left, and the money went back. Your name is recorded with it. No email is sent, and nothing about an order changes."
      facts={
        withdrawal
          ? [
              { label: "Declared by", value: withdrawal.name },
              {
                label: "Order",
                value: withdrawal.order?.orderNumber ?? "No order",
              },
            ]
          : []
      }
      confirmLabel="Mark as completed"
      cancelLabel="Not yet"
      onConfirm={async () => {
        if (!withdrawal) return;
        try {
          await decide.mutateAsync({
            id: withdrawal.id,
            step: "complete",
            input: { internalNote: text(internalNote) },
          });
        } catch (error) {
          if (!hasErrorCode(error, ...CHANGED)) throw error;
          onChanged(error);
          setInternalNote("");
          return;
        }
        setInternalNote("");
        notify.success(
          "The withdrawal is completed",
          declarationOf(withdrawal),
        );
      }}
    >
      <Labelled
        label="Internal note"
        optional
        hint="For the team only. It replaces an internal note written with the decision."
      >
        {(props) => (
          <Textarea
            {...props}
            rows={2}
            maxLength={WITHDRAWAL_RULES.noteMax}
            value={internalNote}
            onChange={(event) => setInternalNote(event.target.value)}
            className="min-h-0"
          />
        )}
      </Labelled>
    </ConfirmDialog>
  );
}
