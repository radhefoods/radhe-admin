"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, RefreshCw, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Field } from "@/components/form/form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Alert, FactRows } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode, isSessionError } from "@/lib/api/errors";
import { invalidation } from "@/lib/api/query-keys";
import {
  ACCOUNTING_DOCUMENT_RULES,
  type AccountingDocumentApproveInput,
  type AccountingDocumentDetail,
  type AccountingDocumentDuplicateDetails,
  type AccountingDocumentHasPaymentsDetails,
  type AccountingDocumentInvalidDetails,
  type Id,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { AccountingAction } from "../shared/access";
import { cents, day, text } from "../shared/format";
import { ChangeError } from "../shared/parts";
import { documentKey, useDocumentStep } from "./review-data";
import { IssueRows, type ShownIssue } from "./review-issues";

const RULES = ACCOUNTING_DOCUMENT_RULES;

// --- What the errors of the steps carry ----------------------------------------

/** `409 ACCOUNTING_DOCUMENT_DUPLICATE`: the other document, as far as the details name it. */
function duplicateDetails(
  error: unknown,
): AccountingDocumentDuplicateDetails | null {
  if (!hasErrorCode(error, "ACCOUNTING_DOCUMENT_DUPLICATE")) return null;
  const details = error.details as
    Partial<AccountingDocumentDuplicateDetails> | null | undefined;
  if (!details || typeof details.duplicateOf !== "string") return null;
  return {
    duplicateOf: details.duplicateOf,
    reference: typeof details.reference === "string" ? details.reference : null,
  };
}

/** `400 ACCOUNTING_DOCUMENT_INVALID`: the checks that fail; `null` for another error. */
function invalidIssues(error: unknown): ShownIssue[] | null {
  if (!hasErrorCode(error, "ACCOUNTING_DOCUMENT_INVALID")) return null;
  const issues = (
    error.details as
      Partial<AccountingDocumentInvalidDetails> | null | undefined
  )?.issues;
  if (!Array.isArray(issues)) return [];
  return issues
    .filter(
      (issue) =>
        typeof issue === "object" &&
        issue !== null &&
        typeof issue.message === "string",
    )
    .map((issue): ShownIssue => ({
      code: String(issue.code),
      severity: "error",
      field: issue.field ?? null,
      message: issue.message,
      expected: issue.expected ?? null,
      actual: issue.actual ?? null,
    }));
}

/** `409 ACCOUNTING_DOCUMENT_HAS_PAYMENTS`: how many movements the details list; `null` for another error. */
function recordedPayments(error: unknown): number | null {
  if (!hasErrorCode(error, "ACCOUNTING_DOCUMENT_HAS_PAYMENTS")) return null;
  const list = (
    error.details as
      Partial<AccountingDocumentHasPaymentsDetails> | null | undefined
  )?.transactions;
  return Array.isArray(list) ? list.length : 0;
}

/** The facts of the document a person confirms a step on, as the API states them. */
function factsOf(document: AccountingDocumentDetail) {
  return [
    {
      label: document.direction === "outgoing" ? "Customer" : "Supplier",
      value: text(document.party),
    },
    { label: "Invoice number", value: text(document.invoiceNumber) },
    { label: "Invoice date", value: day(document.invoiceDate) },
    { label: "Category", value: text(document.category?.name) },
    { label: "Gross", value: cents(document.totals.gross), strong: true },
  ];
}

// --- A step that asks why ------------------------------------------------------

/** A step with a reason of 3 to 1000 characters (`needs-correction`, `reopen`). */
function NoteDialog({
  title,
  description,
  label,
  confirmLabel,
  run,
  help,
  onClose,
}: {
  title: string;
  description: ReactNode;
  label: string;
  confirmLabel: string;
  run: (note: string) => Promise<unknown>;
  /** What helps with the error the step ended in. */
  help?: (error: unknown) => ReactNode;
  onClose: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const typed = note.trim();
  const problem =
    typed !== "" && typed.length < RULES.noteMin
      ? `At least ${RULES.noteMin} characters.`
      : typed.length > RULES.noteMax
        ? `At most ${RULES.noteMax} characters.`
        : null;
  const ready = typed.length >= RULES.noteMin && typed.length <= RULES.noteMax;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setError(null);
    try {
      await run(typed);
    } catch (caught) {
      if (!isSessionError(caught)) setError(caught);
      setPending(false);
      return;
    }
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open || pending ? undefined : onClose())}
    >
      <DialogContent size="md">
        <form
          onSubmit={submit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader title={title} description={description} />
          <DialogBody>
            <Field label={label} htmlFor={id} required error={problem}>
              <Textarea
                id={id}
                rows={4}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                aria-invalid={problem ? true : undefined}
              />
            </Field>
            <ChangeError error={error} />
            {error && help ? help(error) : null}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={pending}
              disabled={!ready}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Approve -------------------------------------------------------------------

/**
 * `POST documents/{id}/approve`. A document that looks like an older one
 * is approved only with `acceptDuplicate`: the person is shown the other
 * document and asked, either because the document already names it or
 * because the API answered `409 ACCOUNTING_DOCUMENT_DUPLICATE`.
 */
function ApproveDialog({
  document,
  onClose,
}: {
  document: AccountingDocumentDetail;
  onClose: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const approve = useDocumentStep(
    document.id,
    (input: AccountingDocumentApproveInput) =>
      api.accounting.documents.approve(document.id, input),
  );
  const error: unknown = approve.error;

  const refused = hasErrorCode(error, "ACCOUNTING_DOCUMENT_DUPLICATE");
  const named = duplicateDetails(error);
  const other: { id: Id; reference: string | null } | null = named
    ? { id: named.duplicateOf, reference: named.reference }
    : document.duplicateOf;
  const duplicate = refused || document.duplicateOf !== null;
  const invalid = invalidIssues(error);

  const typed = note.trim();
  const tooLong = typed.length > RULES.noteMax;

  function run() {
    approve.mutate(
      {
        ...(duplicate ? { acceptDuplicate: true } : {}),
        ...(typed !== "" ? { note: typed } : {}),
      },
      {
        onSuccess: () => {
          notify.success(
            `${document.reference} approved`,
            "Its lines are in the books.",
          );
          onClose();
        },
        // What the API refused may be newer than what the screen shows.
        onError: () =>
          void queryClient.invalidateQueries({
            queryKey: documentKey(document.id),
          }),
      },
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) =>
        open || approve.isPending ? undefined : onClose()
      }
    >
      <DialogContent size="md">
        <DialogHeader
          title={
            duplicate
              ? "This looks like a duplicate. Approve anyway?"
              : `Approve ${document.reference}?`
          }
          description="Approving writes its lines into the books. Only an approved document counts anywhere."
        />
        <DialogBody>
          <FactRows rows={factsOf(document)} />
          {duplicate ? (
            <Alert tone="warning" title="An older document looks the same">
              It has the same file, or the same supplier and invoice number:{" "}
              {other ? (
                other.reference ? (
                  <Link
                    href={routes.accountingDocument(other.id)}
                    target="_blank"
                  >
                    {other.reference}
                  </Link>
                ) : (
                  "a document that no longer exists"
                )
              ) : (
                "the API does not name it"
              )}
              . Approve this one only if both belong in the books.
            </Alert>
          ) : null}
          {invalid ? (
            <Alert tone="danger" title="The checks stand in the way">
              Correct these in the form and save, then approve again.
            </Alert>
          ) : null}
          {invalid && invalid.length > 0 ? (
            <IssueRows issues={invalid} />
          ) : null}
          {error && !refused && !invalid ? <ChangeError error={error} /> : null}
          <Field
            label="Note"
            htmlFor={id}
            optional
            hint="It goes into the history of the document."
            error={tooLong ? `At most ${RULES.noteMax} characters.` : null}
          >
            <Textarea
              id={id}
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              aria-invalid={tooLong ? true : undefined}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={approve.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={<Check />}
            loading={approve.isPending}
            disabled={tooLong || invalid !== null}
            onClick={run}
          >
            {duplicate ? "Approve anyway" : "Approve"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- The steps of the page -----------------------------------------------------

type Open = "approve" | "correction" | "reopen" | "extract" | "delete" | null;

/**
 * What can be done with the document as a whole, each behind the
 * permission of its route: read again and send back (`accounting.correct`),
 * approve (`accounting.approve`), reopen and delete (`accounting.edit`).
 */
export function ReviewActions({
  document,
  dirty,
  onDeleted,
}: {
  document: AccountingDocumentDetail;
  /** Something is typed in the form and not saved. */
  dirty: boolean;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const { id } = document;

  const sendBack = useDocumentStep(id, (note: string) =>
    api.accounting.documents.needsCorrection(id, { note }),
  );
  const reopen = useDocumentStep(id, (note: string) =>
    api.accounting.documents.reopen(id, { note }),
  );
  const extract = useDocumentStep<void>(id, () =>
    api.accounting.documents.extract(id),
  );
  const remove = useMutation({
    mutationFn: () => api.accounting.documents.remove(id),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const approved = document.status === "approved";
  const errors = document.issues.filter(
    (issue) => issue.severity === "error",
  ).length;
  const unsaved = "Save what you typed first, or reload the page to drop it.";

  return (
    <>
      {approved ? (
        <AccountingAction
          permission="accounting.edit"
          icon={<Undo2 />}
          onClick={() => setOpen("reopen")}
        >
          Reopen
        </AccountingAction>
      ) : (
        <>
          <AccountingAction
            permission="accounting.edit"
            quiet
            variant="ghost"
            icon={<Trash2 />}
            blocked={
              document.revision > 0
                ? "It was approved before: the API keeps such a document."
                : null
            }
            onClick={() => setOpen("delete")}
          >
            Delete
          </AccountingAction>
          <AccountingAction
            permission="accounting.correct"
            quiet
            variant="ghost"
            icon={<RefreshCw />}
            blocked={
              document.file === null
                ? "There is no file to read."
                : dirty
                  ? unsaved
                  : null
            }
            onClick={() => setOpen("extract")}
          >
            Read again
          </AccountingAction>
          <AccountingAction
            permission="accounting.correct"
            quiet
            onClick={() => setOpen("correction")}
          >
            Needs correction
          </AccountingAction>
          <AccountingAction
            permission="accounting.approve"
            variant={dirty ? "secondary" : "primary"}
            icon={<Check />}
            blocked={
              dirty
                ? "Save what you typed first: a document is approved as it is saved."
                : errors > 0
                  ? `${errors === 1 ? "1 error" : `${errors} errors`} of the checks ${errors === 1 ? "stands" : "stand"} in the way. Correct and save first.`
                  : null
            }
            onClick={() => setOpen("approve")}
          >
            Approve
          </AccountingAction>
        </>
      )}

      {open === "approve" ? (
        <ApproveDialog document={document} onClose={close} />
      ) : null}

      {open === "correction" ? (
        <NoteDialog
          title={`Send ${document.reference} back?`}
          description="It is marked as needing correction, with your note in its history. It can still be corrected and approved."
          label="What needs correcting"
          confirmLabel="Send back"
          run={async (note) => {
            await sendBack.mutateAsync(note);
            notify.success(`${document.reference} sent back for correction`);
          }}
          onClose={close}
        />
      ) : null}

      {open === "reopen" ? (
        <NoteDialog
          title={`Reopen ${document.reference}?`}
          description="It is taken out of the books: its entries are taken back and it waits for review again. The API refuses while payments are recorded on it, and when it lies in a closed month."
          label="Why it is reopened"
          confirmLabel="Reopen"
          run={async (note) => {
            await reopen.mutateAsync(note);
            notify.success(
              `${document.reference} reopened`,
              "It is out of the books and waits for review.",
            );
          }}
          help={(error) => {
            const payments = recordedPayments(error);
            if (payments === null) return null;
            return (
              <p className="text-13 text-ink-muted">
                {payments > 0
                  ? `${payments === 1 ? "1 money movement is" : `${payments} money movements are`} recorded on this document. `
                  : ""}
                Free them in{" "}
                <Link
                  href={routes.accountingPayments}
                  className="font-medium text-link underline underline-offset-2"
                >
                  Payments & Transactions
                </Link>{" "}
                first, then reopen.
              </p>
            );
          }}
          onClose={close}
        />
      ) : null}

      <ConfirmDialog
        open={open === "extract"}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        title="Read the file again?"
        description="The file is read once more. What is read goes into the fields only while nobody has corrected the document; after a correction the fields stay as they are."
        confirmLabel="Read again"
        onConfirm={async () => {
          const result = await extract.mutateAsync();
          const outcome = result.extraction;
          if (outcome && outcome.status === "done") {
            notify.success("The file was read again");
          } else {
            notify.info(
              "The file could not be read",
              "Type the fields in: see the note above the form.",
            );
          }
        }}
      />

      <ConfirmDialog
        open={open === "delete"}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        tone="danger"
        title={`Delete ${document.reference}?`}
        description="The document goes with its file and its comments, and cannot be brought back. The API deletes only a document that was never approved."
        facts={factsOf(document)}
        confirmLabel="Delete the document"
        onConfirm={async () => {
          await remove.mutateAsync();
          notify.success(`${document.reference} deleted`);
          onDeleted();
        }}
      />
    </>
  );
}
