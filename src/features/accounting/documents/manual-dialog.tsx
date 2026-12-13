"use client";

import { useMutation } from "@tanstack/react-query";
import { PenLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import {
  CheckboxField,
  DayField,
  MoneyField,
  UnitField,
} from "@/components/form/fields";
import {
  Field,
  FormError,
  TextField,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { invalidation } from "@/lib/api/query-keys";
import {
  ACCOUNTING_DOCUMENT_CHANNELS,
  ACCOUNTING_DOCUMENT_DIRECTIONS,
  ACCOUNTING_DOCUMENT_KINDS,
  ACCOUNTING_DOCUMENT_RULES,
  type AccountingDocumentChannel,
  type AccountingDocumentDataInput,
  type AccountingDocumentDirection,
  type AccountingDocumentKind,
  type AccountingDocumentLineInput,
  type AccountingDocumentManualInput,
  type AccountingDocumentSection,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { heldByUnsavedChanges } from "@/lib/unsaved";
import {
  zEuros,
  zOptionalEuros,
  zOptionalText,
  zVatRate,
} from "@/lib/validation";
import { AccountingAction } from "../shared/access";
import { DOCUMENT_CHANNEL_LABEL, DOCUMENT_KIND_LABEL } from "./document-list";
import {
  Choice,
  EMPTY_FILING,
  FilingFields,
  type Filing,
} from "./upload-dialog";

// A record entered by hand (38, section 5): `POST documents/manual`, for a
// bill that has no file yet or a sale invoiced outside the shop. The person
// types the amounts; the panel works none of them out. What is left empty
// is left out of the request, and the API says on the review screen what
// the checks find.

const RULES = ACCOUNTING_DOCUMENT_RULES;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** A day of a date field; an empty field is left out of the request. */
const zOptionalDay = z.string().transform((value, context) => {
  if (value === "") return undefined;
  if (!DAY.test(value)) {
    context.addIssue({ code: "custom", message: "Choose a day." });
    return z.NEVER;
  }
  return value;
});

/** Order numbers of the shop, typed with commas or spaces between them. */
const zOrderNumbers = z.string().transform((value, context) => {
  const numbers = [
    ...new Set(
      value
        .split(/[\s,;]+/)
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
  if (numbers.length > RULES.orderNumbersMax) {
    context.addIssue({
      code: "custom",
      message: `At most ${RULES.orderNumbersMax} order numbers.`,
    });
    return z.NEVER;
  }
  if (numbers.some((entry) => entry.length > RULES.orderNumberMax)) {
    context.addIssue({
      code: "custom",
      message: `An order number has at most ${RULES.orderNumberMax} characters.`,
    });
    return z.NEVER;
  }
  return numbers;
});

const manualSchema = z.object({
  party: zOptionalText(RULES.partyNameMax),
  invoiceNumber: zOptionalText(RULES.invoiceNumberMax),
  invoiceDate: zOptionalDay,
  dueDate: zOptionalDay,
  description: zOptionalText(RULES.lineDescriptionMax),
  net: zEuros({ max: RULES.centsMax }),
  vatRate: zVatRate,
  vat: zOptionalEuros({ max: RULES.centsMax }),
  gross: zOptionalEuros({ max: RULES.centsMax }),
  paidPrivately: z.boolean(),
  recurring: z.boolean(),
  orderNumbers: zOrderNumbers,
});

type ManualValues = z.input<typeof manualSchema>;
type ManualOutput = z.output<typeof manualSchema>;

const DEFAULTS: ManualValues = {
  party: "",
  invoiceNumber: "",
  invoiceDate: "",
  dueDate: "",
  description: "",
  net: "",
  vatRate: "",
  vat: "",
  gross: "",
  paidPrivately: false,
  recurring: false,
  orderNumbers: "",
};

/** Where the API names a field of the request, and the field of the form that holds it. */
const ALIASES: Record<string, string> = {
  "data.party.name": "party",
  "data.invoiceNumber": "invoiceNumber",
  "data.invoiceDate": "invoiceDate",
  "data.dueDate": "dueDate",
  "data.lines.0.description": "description",
  "data.lines.0.net": "net",
  "data.lines.0.vatRate": "vatRate",
  "data.lines.0.vat": "vat",
  "data.lines.0.gross": "gross",
};

const DIRECTION_CHOICE: Record<AccountingDocumentDirection, string> = {
  incoming: "Incoming: a bill the business received",
  outgoing: "Outgoing: a sale invoiced outside the shop",
};

function oneOf<T extends string>(values: readonly T[], raw: string): T | null {
  return values.find((value) => value === raw) ?? null;
}

function ManualDialog({
  section,
  direction,
  onClose,
}: {
  section: AccountingDocumentSection | undefined;
  direction: AccountingDocumentDirection | undefined;
  onClose: () => void;
}) {
  const router = useRouter();
  // A section holds incoming documents only.
  const fixed = direction ?? (section ? "incoming" : undefined);
  const [way, setWay] = useState<AccountingDocumentDirection>(
    fixed ?? "incoming",
  );
  const [kind, setKind] = useState<AccountingDocumentKind>("invoice");
  const [channel, setChannel] = useState<AccountingDocumentChannel>("offline");
  const [filing, setFiling] = useState<Filing>(EMPTY_FILING);
  const [filingError, setFilingError] = useState<string | null>(null);
  const incoming = way === "incoming";

  const form = useZodForm(manualSchema, { defaultValues: DEFAULTS });
  const create = useMutation({
    mutationFn: (input: AccountingDocumentManualInput) =>
      api.accounting.documents.createManual(input),
    meta: { invalidates: invalidation.accounting, silent: true },
  });

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: ManualOutput) => {
      // An incoming record needs its category; an outgoing one takes none.
      if (incoming && filing.categoryId === "") {
        setFilingError("Choose a category.");
        return;
      }
      // The amounts as they were typed: what is left empty is left out.
      const line: AccountingDocumentLineInput = {
        net: values.net,
        vatRate: values.vatRate,
        ...(values.description ? { description: values.description } : {}),
        ...(values.vat !== null ? { vat: values.vat } : {}),
        ...(values.gross !== null ? { gross: values.gross } : {}),
      };
      const data: AccountingDocumentDataInput = {
        ...(values.party ? { party: { name: values.party } } : {}),
        ...(values.invoiceNumber
          ? { invoiceNumber: values.invoiceNumber }
          : {}),
        ...(values.invoiceDate ? { invoiceDate: values.invoiceDate } : {}),
        ...(values.dueDate ? { dueDate: values.dueDate } : {}),
        lines: [line],
      };
      const input: AccountingDocumentManualInput = {
        direction: way,
        kind,
        ...(incoming
          ? {
              categoryId: filing.categoryId,
              ...(filing.subcategoryId !== ""
                ? { subcategoryId: filing.subcategoryId }
                : {}),
              ...(filing.campaignId !== ""
                ? { campaignId: filing.campaignId }
                : {}),
              ...(values.paidPrivately ? { paidPrivately: true } : {}),
            }
          : { channel }),
        ...(values.recurring ? { recurring: true } : {}),
        ...(values.orderNumbers.length > 0
          ? { orderNumbers: values.orderNumbers }
          : {}),
        data,
      };
      const created = await create.mutateAsync(input);
      notify.success(
        `${created.reference} entered`,
        "It waits for review. Its file can be added there.",
      );
      onClose();
      const href = routes.accountingDocument(created.id);
      if (!heldByUnsavedChanges(href)) router.push(href);
    },
    { aliases: ALIASES },
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent size="lg">
        <form
          onSubmit={(event) => {
            event.stopPropagation();
            void onSubmit(event);
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader
            title="Enter a record by hand"
            description="A record without a file: a bill the business received, or a sale invoiced outside the shop. It waits for review, where the checks run and the file can be added."
          />
          <DialogBody>
            <div className="grid gap-4 sm:grid-cols-2">
              {fixed ? null : (
                <Field label="Direction" required>
                  <Choice
                    value={way}
                    disabled={pending}
                    onChange={(next) => {
                      const known = oneOf(ACCOUNTING_DOCUMENT_DIRECTIONS, next);
                      if (!known) return;
                      setWay(known);
                      setFilingError(null);
                    }}
                  >
                    {ACCOUNTING_DOCUMENT_DIRECTIONS.map((entry) => (
                      <option key={entry} value={entry}>
                        {DIRECTION_CHOICE[entry]}
                      </option>
                    ))}
                  </Choice>
                </Field>
              )}
              <Field
                label="Kind"
                hint={
                  kind === "credit_note"
                    ? "A credit note counts negative in the books. Type its amounts as it states them, without a minus."
                    : undefined
                }
              >
                <Choice
                  value={kind}
                  disabled={pending}
                  onChange={(next) => {
                    const known = oneOf(ACCOUNTING_DOCUMENT_KINDS, next);
                    if (known) setKind(known);
                  }}
                >
                  {ACCOUNTING_DOCUMENT_KINDS.map((entry) => (
                    <option key={entry} value={entry}>
                      {DOCUMENT_KIND_LABEL[entry]}
                    </option>
                  ))}
                </Choice>
              </Field>
              {incoming ? (
                <FilingFields
                  section={section}
                  value={filing}
                  disabled={pending}
                  error={filingError}
                  onChange={(next) => {
                    setFiling(next);
                    setFilingError(null);
                  }}
                />
              ) : (
                <Field
                  label="Sales channel"
                  hint="Where it was sold. A sale has no category of spending."
                >
                  <Choice
                    value={channel}
                    disabled={pending}
                    onChange={(next) => {
                      const known = oneOf(ACCOUNTING_DOCUMENT_CHANNELS, next);
                      if (known) setChannel(known);
                    }}
                  >
                    {ACCOUNTING_DOCUMENT_CHANNELS.map((entry) => (
                      <option key={entry} value={entry}>
                        {DOCUMENT_CHANNEL_LABEL[entry]}
                      </option>
                    ))}
                  </Choice>
                </Field>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                form={form}
                name="party"
                label={incoming ? "Supplier" : "Customer"}
                optional
                maxLength={RULES.partyNameMax}
                autoComplete="off"
              />
              <TextField
                form={form}
                name="invoiceNumber"
                label="Invoice number"
                optional
                maxLength={RULES.invoiceNumberMax}
                autoComplete="off"
              />
              <DayField
                form={form}
                name="invoiceDate"
                label="Invoice date"
                optional
              />
              <DayField form={form} name="dueDate" label="Due date" optional />
            </div>

            <TextField
              form={form}
              name="description"
              label="What it is for"
              optional
              maxLength={RULES.lineDescriptionMax}
              autoComplete="off"
            />

            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
              <MoneyField form={form} name="net" label="Net" required />
              <UnitField
                form={form}
                name="vatRate"
                label="VAT rate"
                unit="%"
                decimal
                required
              />
              <MoneyField form={form} name="vat" label="VAT" optional />
              <MoneyField form={form} name="gross" label="Gross" optional />
            </div>
            <p className="text-13 text-ink-muted">
              Type the amounts as the paper states them. The panel works none of
              them out. If VAT or gross stays empty, it is worked out from the
              net and the rate when the record is stored, and shown on the
              review screen.
            </p>

            <div className="flex flex-col gap-2.5">
              {incoming ? (
                <CheckboxField
                  form={form}
                  name="paidPrivately"
                  label="Paid privately"
                  hint="The owner paid it from private money."
                  disabled={pending}
                />
              ) : null}
              <CheckboxField
                form={form}
                name="recurring"
                label="Recurring"
                hint="It comes back regularly: rent, a subscription."
                disabled={pending}
              />
            </div>

            <TextField
              form={form}
              name="orderNumbers"
              label="Order numbers of the shop"
              optional
              hint="The orders it belongs to, with commas between them."
              autoComplete="off"
            />

            <FormError state={state} />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <AccountingAction
              type="submit"
              permission="accounting.records"
              quiet
              variant="primary"
              loading={pending}
              onClick={() => {
                if (incoming && filing.categoryId === "") {
                  setFilingError("Choose a category.");
                }
              }}
            >
              Create the record
            </AccountingAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The button that enters a record by hand, and its dialog. With a
 * `direction` the record is of that direction and none is offered; with a
 * `section` it is an incoming record under a category of that section.
 */
export function ManualDocumentButton({
  section,
  direction,
  label = "Enter by hand",
  quiet = false,
}: {
  section?: AccountingDocumentSection;
  direction?: AccountingDocumentDirection;
  label?: string;
  /**
   * Without the permission, show nothing instead of "Request permission":
   * for a screen whose main action already offers the request.
   */
  quiet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AccountingAction
        permission="accounting.records"
        quiet={quiet}
        icon={<PenLine aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        {label}
      </AccountingAction>
      {open ? (
        <ManualDialog
          section={section}
          direction={direction}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
