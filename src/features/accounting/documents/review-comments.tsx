"use client";

import { useId, useState, type FormEvent } from "react";
import { Field } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Select, Textarea } from "@/components/ui/input";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import {
  ACCOUNTING_DOCUMENT_COMMENT_KINDS,
  ACCOUNTING_DOCUMENT_RULES,
  type AccountingDocumentCommentInput,
  type AccountingDocumentCommentKind,
  type AccountingDocumentDetail,
  type AccountingDocumentPerson,
  type Id,
} from "@/lib/api/types";
import { AccountingAction, AccountingCan } from "../shared/access";
import { moment } from "../shared/format";
import { ChangeError } from "../shared/parts";
import { useDocumentStep } from "./review-data";

const RULES = ACCOUNTING_DOCUMENT_RULES;

const KIND_LABEL: Record<AccountingDocumentCommentKind, string> = {
  comment: "Comment",
  request: "Request: stays open until someone resolves it",
};

/** Who wrote or did something; `null` is the system, a missing name an account that is gone. */
export function personName(person: AccountingDocumentPerson | null): string {
  if (!person) return "The system";
  return person.name ?? "An admin who is no longer here";
}

/** `POST documents/{id}/comments`: a note, or a request that stays open. */
function CommentForm({ document }: { document: AccountingDocumentDetail }) {
  const id = useId();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<AccountingDocumentCommentKind>("comment");
  const add = useDocumentStep(
    document.id,
    (input: AccountingDocumentCommentInput) =>
      api.accounting.documents.comment(document.id, input),
  );
  const typed = text.trim();
  const tooLong = typed.length > RULES.commentMax;
  const ready = typed.length >= RULES.commentMin && !tooLong;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || add.isPending) return;
    add.mutate(
      { text: typed, kind },
      {
        onSuccess: () => {
          setText("");
          setKind("comment");
          notify.success(
            kind === "request" ? "Request added" : "Comment added",
          );
        },
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-3 border-t border-line pt-4"
    >
      <Field
        label="Write a comment or a request"
        htmlFor={`${id}-text`}
        error={tooLong ? `At most ${RULES.commentMax} characters.` : null}
      >
        <Textarea
          id={`${id}-text`}
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-invalid={tooLong ? true : undefined}
        />
      </Field>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="What it is" htmlFor={`${id}-kind`} className="sm:w-80">
          <Select
            id={`${id}-kind`}
            value={kind}
            onChange={(event) =>
              setKind(
                ACCOUNTING_DOCUMENT_COMMENT_KINDS.find(
                  (entry) => entry === event.target.value,
                ) ?? "comment",
              )
            }
          >
            {ACCOUNTING_DOCUMENT_COMMENT_KINDS.map((entry) => (
              <option key={entry} value={entry}>
                {KIND_LABEL[entry]}
              </option>
            ))}
          </Select>
        </Field>
        <AccountingAction
          permission="accounting.comment"
          type="submit"
          loading={add.isPending}
          disabled={!ready}
        >
          {kind === "request" ? "Add the request" : "Add the comment"}
        </AccountingAction>
      </div>
      <ChangeError error={add.error} />
    </form>
  );
}

/**
 * The comments on a document and the requests of the tax adviser: the
 * thread as the API lists it, a form to add to it, and "Resolve" on a
 * request that is still open.
 */
export function ReviewComments({
  document,
}: {
  document: AccountingDocumentDetail;
}) {
  const resolve = useDocumentStep(document.id, (commentId: Id) =>
    api.accounting.documents.resolveComment(document.id, commentId),
  );

  return (
    <Card>
      <CardHeader
        title="Comments and requests"
        description="A request asks for a paper or a correction and stays open until someone resolves it."
      />
      <CardBody className="flex flex-col gap-4">
        {document.comments.length === 0 ? (
          <p className="text-13 text-ink-muted">
            Nobody has commented on this document yet.
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {document.comments.map((comment) => {
              const request = comment.kind === "request";
              const open = request && comment.resolvedAt === null;
              return (
                <li
                  key={comment.id}
                  className="glass-inset flex flex-col gap-1.5 rounded-lg px-3.5 py-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-13 text-ink-muted">
                      <span className="font-medium text-ink">
                        {personName(comment.by)}
                      </span>{" "}
                      · {moment(comment.at)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {request ? (
                        open ? (
                          <Badge tone="attention">Open request</Badge>
                        ) : (
                          <Badge tone="success">
                            Resolved {moment(comment.resolvedAt)}
                          </Badge>
                        )
                      ) : null}
                      {open ? (
                        <AccountingAction
                          permission="accounting.comment"
                          quiet
                          size="sm"
                          loading={
                            resolve.isPending &&
                            resolve.variables === comment.id
                          }
                          disabled={resolve.isPending}
                          onClick={() =>
                            resolve.mutate(comment.id, {
                              onSuccess: () =>
                                notify.success("Request resolved"),
                            })
                          }
                        >
                          Resolve
                        </AccountingAction>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-sm break-words whitespace-pre-line text-ink">
                    {comment.text}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
        <ChangeError error={resolve.error} />
        <AccountingCan
          permission="accounting.comment"
          fallback={
            <AccountingAction permission="accounting.comment">
              Add a comment
            </AccountingAction>
          }
        >
          <CommentForm document={document} />
        </AccountingCan>
      </CardBody>
    </Card>
  );
}
