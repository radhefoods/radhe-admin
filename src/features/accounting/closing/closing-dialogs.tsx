"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import {
  FormError,
  TextareaField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { ReasonField } from "@/components/form/reason-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Alert, FactRows } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingPeriodCloseInput,
  AccountingPeriodDetail,
  AccountingPeriodItem,
} from "@/lib/api/types";
import { AccountingAction } from "../shared/access";
import { count, percent, span as spanText } from "../shared/format";
import { ChangeError } from "../shared/parts";
import {
  CLOSE_NOTE_MAX,
  POINT_NOTE_MAX,
  REOPEN_NOTE_MAX,
  REOPEN_NOTE_MIN,
  monthName,
  openPointsOf,
  pointLabel,
  useKeepPeriod,
} from "./closing-parts";

// The three changes of Monthly Accounting Closing (38, section 15): a
// point confirmed with a note, a month closed, a month opened again. Each
// dialog shows the error of its own request.

/** A note that was typed, or nothing: an empty note is not sent. */
function noteOf(value: string): { note?: string } {
  const note = value.trim();
  return note === "" ? {} : { note };
}

/**
 * A point confirmed by a person, with a note (`POST
 * periods/{month}/confirmations`). A point read from the books can be
 * accepted as it is the same way.
 */
export function ConfirmPointDialog({
  detail,
  item,
  onClose,
}: {
  detail: AccountingPeriodDetail;
  item: AccountingPeriodItem;
  onClose: () => void;
}) {
  const keep = useKeepPeriod();
  const [note, setNote] = useState("");
  const automatic = item.mode === "automatic";

  const confirm = useMutation({
    mutationFn: () =>
      api.accounting.periods.confirm(detail.month, {
        key: item.key,
        done: true,
        ...noteOf(note),
      }),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (data) => {
      keep(data);
      notify.success(
        automatic ? "Point accepted as it is" : "Point confirmed",
        item.label,
      );
      onClose();
    },
  });

  return (
    <Dialog
      open
      onOpenChange={(open) =>
        open || confirm.isPending ? undefined : onClose()
      }
    >
      <DialogContent size="md">
        <DialogHeader
          title={
            automatic ? "Accept this point as it is?" : "Confirm this point?"
          }
          description={`${monthName(detail.month)}: ${item.label}`}
        />
        <DialogBody>
          {automatic ? (
            <>
              <p className="text-13 text-ink-muted">
                This point is read from the books. Accepting it counts it as
                done although records stand in the way.
              </p>
              <FactRows
                rows={[
                  { label: "Records in the way", value: count(item.open) },
                ]}
              />
            </>
          ) : null}
          <ReasonField
            label="Note"
            value={note}
            onChange={setNote}
            maxLength={POINT_NOTE_MAX}
            hint="Shown with the point."
          />
          <ChangeError error={confirm.error} />
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={confirm.isPending}
          >
            Cancel
          </Button>
          <AccountingAction
            permission="accounting.close"
            quiet
            variant="primary"
            loading={confirm.isPending}
            onClick={() => confirm.mutate()}
          >
            {automatic ? "Accept as it is" : "Confirm"}
          </AccountingAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Close month" (`POST periods/{month}/close`). The first attempt asks the
 * API as it is. When it answers `409 ACCOUNTING_PERIOD_NOT_READY` with the
 * open points, they are listed and the dialog asks "Close anyway?"; only
 * then `acceptOpenPoints: true` is sent.
 */
export function CloseMonthDialog({
  detail,
  onClose,
}: {
  detail: AccountingPeriodDetail;
  onClose: () => void;
}) {
  const keep = useKeepPeriod();
  const [note, setNote] = useState("");
  /** The open points the API named; `null` until it refused for them. */
  const [openPoints, setOpenPoints] = useState<string[] | null>(null);
  const name = monthName(detail.month);

  const close = useMutation({
    mutationFn: (input: AccountingPeriodCloseInput) =>
      api.accounting.periods.close(detail.month, input),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (data) => {
      keep(data);
      notify.success(`${name} is closed`, "Its records are fixed now.");
      onClose();
    },
    onError: (error) => {
      const open = openPointsOf(error);
      if (open.length > 0) setOpenPoints(open);
    },
  });

  const asking = openPoints !== null;
  // The refusal that made the dialog ask is not an error to show again.
  const refusedForPoints = openPointsOf(close.error).length > 0;
  const notOver =
    hasErrorCode(close.error, "ACCOUNTING_PERIOD_NOT_READY") &&
    !refusedForPoints;

  function send() {
    close.mutate({
      ...(asking ? { acceptOpenPoints: true } : {}),
      ...noteOf(note),
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open || close.isPending ? undefined : onClose())}
    >
      <DialogContent size="md">
        <DialogHeader
          title={asking ? "Close anyway?" : `Close ${name}?`}
          description={
            asking
              ? `${name} has open points. If you close it anyway, they are written into the history of the month.`
              : "From then on its records are fixed: nothing dated in this month can be added, changed or taken back. The figures of the month are kept as they stand now."
          }
        />
        <DialogBody>
          {asking ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-13 font-medium text-ink">
                {openPoints.length === 1
                  ? "1 open point"
                  : `${count(openPoints.length)} open points`}
              </p>
              <ul className="glass-inset divide-y divide-line overflow-hidden rounded-lg text-13 text-ink">
                {openPoints.map((key) => (
                  <li key={key} className="px-3.5 py-2">
                    {pointLabel(detail.items, key)}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <FactRows
              rows={[
                { label: "Days", value: spanText(detail) },
                { label: "Checklist", value: percent(detail.completion) },
                { label: "Points done", value: count(detail.completed) },
                { label: "Points open", value: count(detail.outstanding) },
              ]}
            />
          )}
          <ReasonField
            label="Note"
            value={note}
            onChange={setNote}
            maxLength={CLOSE_NOTE_MAX}
            hint="Kept in the history of the month."
          />
          {notOver ? (
            <Alert tone="danger" title="This month is not over yet">
              A month is closed after its last day.
            </Alert>
          ) : refusedForPoints ? null : (
            <ChangeError error={close.error} />
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={close.isPending}>
            {asking ? "Not now" : "Cancel"}
          </Button>
          <AccountingAction
            permission="accounting.close"
            quiet
            variant="primary"
            loading={close.isPending}
            onClick={send}
          >
            {asking ? "Close anyway" : "Close month"}
          </AccountingAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const reopenSchema = z.object({
  note: z
    .string()
    .trim()
    .min(
      REOPEN_NOTE_MIN,
      `Say why the month is opened again, in at least ${REOPEN_NOTE_MIN} characters.`,
    )
    .max(
      REOPEN_NOTE_MAX,
      `At most ${REOPEN_NOTE_MAX.toLocaleString("en")} characters.`,
    ),
});

/**
 * "Reopen" (`POST periods/{month}/reopen`): a closed month takes changes
 * again. The reason is required and is kept in the history.
 */
export function ReopenMonthDialog({
  detail,
  onClose,
}: {
  detail: AccountingPeriodDetail;
  onClose: () => void;
}) {
  const keep = useKeepPeriod();
  const queryClient = useQueryClient();
  const name = monthName(detail.month);
  const form = useZodForm(reopenSchema, { defaultValues: { note: "" } });

  const reopen = useMutation({
    mutationFn: (note: string) =>
      api.accounting.periods.reopen(detail.month, { note }),
    meta: { invalidates: invalidation.accounting, silent: true },
    onError: (error) => {
      // The month is not what the screen shows: ask for it again.
      if (hasErrorCode(error, "ACCOUNTING_PERIOD_STATUS_INVALID")) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.accounting.all,
        });
      }
    },
  });

  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    keep(await reopen.mutateAsync(values.note));
    notify.success(`${name} is open again`, "Its records can be changed.");
    onClose();
  });

  const notClosed = hasErrorCode(
    state?.error,
    "ACCOUNTING_PERIOD_STATUS_INVALID",
  );
  const unplaced = state ? Object.keys(state.unplaced).length > 0 : false;

  return (
    <Dialog
      open
      onOpenChange={(open) => (open || pending ? undefined : onClose())}
    >
      <DialogContent size="md">
        <form
          onSubmit={(event) => {
            event.stopPropagation();
            void onSubmit(event);
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader
            title={`Reopen ${name}?`}
            description="Its records can be added, changed and taken back again, and its figures can move. The figures kept at the closing stay as they are until the month is closed again."
          />
          <DialogBody>
            <TextareaField
              form={form}
              name="note"
              label="Reason"
              required
              rows={3}
              maxLength={REOPEN_NOTE_MAX}
              hint={`Why the month is opened again: ${REOPEN_NOTE_MIN} to ${REOPEN_NOTE_MAX.toLocaleString("en")} characters. Kept in the history of the month.`}
            />
            {notClosed ? (
              <Alert tone="danger" title="This month is not closed">
                Only a closed month can be reopened. Somebody opened it in the
                meantime, or it was never closed. Nothing was changed; the month
                is loaded again.
              </Alert>
            ) : unplaced ? (
              <FormError state={state} />
            ) : (
              <ChangeError error={state?.error} />
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <AccountingAction
              permission="accounting.reopen"
              quiet
              type="submit"
              variant="primary"
              loading={pending}
            >
              Reopen month
            </AccountingAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
