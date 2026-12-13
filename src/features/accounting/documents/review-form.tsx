"use client";

import { useEffect } from "react";
import { CheckboxField, UnsavedGuard } from "@/components/form/fields";
import {
  FormError,
  useFollowRecord,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import {
  ACCOUNTING_DOCUMENT_CHANNELS,
  ACCOUNTING_DOCUMENT_KINDS,
  ACCOUNTING_DOCUMENT_RULES,
  type AccountingDocumentDetail,
  type AccountingDocumentUpdateInput,
} from "@/lib/api/types";
import { AccountingAction, useAccountingCan } from "../shared/access";
import { readable } from "../shared/format";
import { ChangeError } from "../shared/parts";
import { useDocumentStep } from "./review-data";
import {
  MarkedInput,
  MarkedMoney,
  MarkedSelect,
  MarkedTextarea,
} from "./review-fields";
import { ReviewLines } from "./review-lines";
import {
  asRead,
  marksOf,
  reviewDefaults,
  reviewSchema,
  updateInput,
} from "./review-model";

const RULES = ACCOUNTING_DOCUMENT_RULES;

const pair = "grid grid-cols-1 gap-3 sm:grid-cols-2";

/**
 * The fields of a document, beside its file. They hold what the API
 * states and nothing else: a field the reader did not find is empty and
 * marked, a field it was not sure of is marked. A save sends the fields as
 * they stand (`PATCH documents/{id}`) and the API answers its checks.
 */
export function ReviewForm({
  document,
  onDirtyChange,
}: {
  document: AccountingDocumentDetail;
  /** Tells the page whether something is typed and not saved. */
  onDirtyChange: (dirty: boolean) => void;
}) {
  const can = useAccountingCan();
  const approved = document.status === "approved";
  const readOnly = approved || !can("accounting.correct");

  const form = useZodForm(reviewSchema, {
    defaultValues: reviewDefaults(document),
  });
  // A step elsewhere on the page answers the document anew: every field
  // nobody touched follows it, what was typed stays.
  useFollowRecord(form, document, reviewDefaults);

  const save = useDocumentStep(
    document.id,
    (input: AccountingDocumentUpdateInput) =>
      api.accounting.documents.update(document.id, input),
  );
  const { onSubmit, state, pending } = useSubmit(form, async (values) => {
    const result = await save.mutateAsync(updateInput(values, document));
    form.reset(reviewDefaults(result));
    const errors = result.issues.filter(
      (issue) => issue.severity === "error",
    ).length;
    notify.success(
      "Document saved",
      errors === 0
        ? "The checks find no error."
        : `The checks find ${errors} ${errors === 1 ? "error" : "errors"}: see the top of the page.`,
    );
  });

  const dirty = form.formState.isDirty;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const mark = marksOf(document);
  const outgoing = document.direction === "outgoing";
  const settableChannel = ACCOUNTING_DOCUMENT_CHANNELS.some(
    (channel) => channel === document.channel,
  );

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex min-w-0 flex-col gap-4"
      aria-label="The fields of the document"
    >
      <UnsavedGuard when={dirty && !readOnly} />
      {approved ? (
        <Alert tone="info" title="Approved: the fields are in the books">
          An approved document takes no change. Reopen it to correct a field.
        </Alert>
      ) : readOnly ? (
        <Alert tone="info" title="You can read the fields, not change them">
          Changing them needs the permission to correct documents.
        </Alert>
      ) : null}

      <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
        <legend className="sr-only">The fields of the document</legend>

        <Card>
          <CardHeader
            title={outgoing ? "Customer" : "Supplier"}
            description={
              outgoing
                ? "Who the sale was invoiced to."
                : "Who sent the bill, as the file names them."
            }
          />
          <CardBody className="flex flex-col gap-3">
            <MarkedInput
              form={form}
              name="party.name"
              label="Name"
              mark={mark("party.name")}
              read={asRead(document, "party.name")}
              maxLength={RULES.partyNameMax}
            />
            <MarkedTextarea
              form={form}
              name="party.addressLines"
              label="Address"
              mark={mark("party.addressLines")}
              read={asRead(document, "party.addressLines")}
              rows={3}
              hint={`One line each, at most ${RULES.addressLinesMax} lines.`}
            />
            <div className={pair}>
              <MarkedInput
                form={form}
                name="party.vatId"
                label="VAT ID"
                mark={mark("party.vatId")}
                read={asRead(document, "party.vatId")}
                maxLength={RULES.vatIdMax}
              />
              <MarkedInput
                form={form}
                name="party.taxNumber"
                label="Tax number"
                mark={mark("party.taxNumber")}
                read={asRead(document, "party.taxNumber")}
                maxLength={RULES.taxNumberMax}
              />
              <MarkedInput
                form={form}
                name="party.iban"
                label="IBAN"
                mark={mark("party.iban")}
                read={asRead(document, "party.iban")}
                maxLength={RULES.ibanMax}
              />
              <MarkedInput
                form={form}
                name="party.bic"
                label="BIC"
                mark={mark("party.bic")}
                read={asRead(document, "party.bic")}
                maxLength={RULES.bicMax}
              />
            </div>
            <MarkedInput
              form={form}
              name="party.bankName"
              label="Bank"
              mark={mark("party.bankName")}
              read={asRead(document, "party.bankName")}
              maxLength={RULES.bankNameMax}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Invoice" />
          <CardBody className="flex flex-col gap-3">
            <div className={pair}>
              <MarkedSelect form={form} name="kind" label="Kind">
                {ACCOUNTING_DOCUMENT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {readable(kind)}
                  </option>
                ))}
              </MarkedSelect>
              <MarkedInput
                form={form}
                name="invoiceNumber"
                label="Invoice number"
                mark={mark("invoiceNumber")}
                read={asRead(document, "invoiceNumber")}
                maxLength={RULES.invoiceNumberMax}
              />
              <MarkedInput
                form={form}
                name="invoiceDate"
                label="Invoice date"
                type="date"
                mark={mark("invoiceDate")}
                read={asRead(document, "invoiceDate", "day")}
              />
              <MarkedInput
                form={form}
                name="dueDate"
                label="Due date"
                type="date"
                mark={mark("dueDate")}
                read={asRead(document, "dueDate", "day")}
              />
              <MarkedInput
                form={form}
                name="deliveryDate"
                label="Delivery date"
                type="date"
                mark={mark("deliveryDate")}
                read={asRead(document, "deliveryDate", "day")}
              />
              <MarkedInput
                form={form}
                name="currency"
                label="Currency"
                mark={mark("currency")}
                read={asRead(document, "currency")}
                maxLength={3}
                hint="The books take EUR only."
              />
              <MarkedInput
                form={form}
                name="serviceFrom"
                label="Service from"
                type="date"
                mark={mark("serviceFrom")}
                read={asRead(document, "serviceFrom", "day")}
              />
              <MarkedInput
                form={form}
                name="serviceTo"
                label="Service to"
                type="date"
                mark={mark("serviceTo")}
                read={asRead(document, "serviceTo", "day")}
              />
            </div>
            <MarkedInput
              form={form}
              name="paymentReference"
              label="Payment reference"
              mark={mark("paymentReference")}
              read={asRead(document, "paymentReference")}
              maxLength={RULES.paymentReferenceMax}
              hint="What the bank transfer carries; payments are matched by it."
            />
            {outgoing ? (
              settableChannel ? (
                <MarkedSelect
                  form={form}
                  name="channel"
                  label="Sold through"
                  fieldClassName="sm:max-w-xs"
                >
                  {ACCOUNTING_DOCUMENT_CHANNELS.map((channel) => (
                    <option key={channel} value={channel}>
                      {readable(channel)}
                    </option>
                  ))}
                </MarkedSelect>
              ) : (
                <p className="text-13 text-ink-muted">
                  Sold through: {readable(document.channel)}
                </p>
              )
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Lines" />
          <CardBody>
            <ReviewLines
              form={form}
              document={document}
              mark={mark}
              readOnly={readOnly}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Totals"
            description="As the invoice prints them. The checks compare them with the lines. All three left empty: the API takes the sums of the lines."
          />
          <CardBody>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <MarkedMoney
                form={form}
                name="totals.net"
                label="Net"
                mark={mark("totals.net")}
                read={asRead(document, "totals.net", "money")}
              />
              <MarkedMoney
                form={form}
                name="totals.vat"
                label="VAT"
                mark={mark("totals.vat")}
                read={asRead(document, "totals.vat", "money")}
              />
              <MarkedMoney
                form={form}
                name="totals.gross"
                label="Gross"
                mark={mark("totals.gross")}
                read={asRead(document, "totals.gross", "money")}
              />
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="More about it" />
          <CardBody className="flex flex-col gap-3">
            <CheckboxField
              form={form}
              name="paidPrivately"
              label="Paid privately"
              hint="The owner paid it from private money: it counts as paid on the invoice date and as money the owner put in."
              disabled={readOnly}
            />
            <CheckboxField
              form={form}
              name="recurring"
              label="Recurring"
              hint="It comes back regularly: rent, a subscription."
              disabled={readOnly}
            />
            <MarkedInput
              form={form}
              name="orderNumbers"
              label="Order numbers of the shop"
              hint="Separated by commas. The list replaces the one before."
            />
            <MarkedTextarea
              form={form}
              name="note"
              label="Why you change it"
              rows={2}
              maxLength={RULES.noteMax}
              hint="Optional. It goes into the history of the document."
            />
          </CardBody>
        </Card>
      </fieldset>

      {state ? (
        hasErrorCode(state.error, "ACCOUNTING_PERIOD_CLOSED") ? (
          <ChangeError error={state.error} />
        ) : (
          <FormError state={state} />
        )
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {dirty && !readOnly ? (
          <span className="text-13 text-ink-muted">Typed, not saved yet.</span>
        ) : null}
        <AccountingAction
          permission="accounting.correct"
          type="submit"
          variant={dirty ? "primary" : "secondary"}
          loading={pending}
          disabled={!dirty}
          blocked={
            approved
              ? "An approved document takes no change. Reopen it first."
              : null
          }
        >
          Save the fields
        </AccountingAction>
      </div>
    </form>
  );
}
