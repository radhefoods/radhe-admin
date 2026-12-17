"use client";

import { FileCode, Plus, Upload, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray, type UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { ActionButton } from "@/components/domain/permission";
import {
  CheckboxField,
  DayField,
  UnsavedGuard,
} from "@/components/form/fields";
import {
  Field,
  FormError,
  SelectField,
  TextField,
  TextareaField,
  fieldMessage,
  useControlProps,
  useSubmit,
  useZodForm,
} from "@/components/form/form";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Fact,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode } from "@/lib/api/errors";
import {
  BILLING_ENTRY_TAX_TREATMENTS,
  BILLING_LIMITS,
  BILLING_PAYMENT_METHODS,
  type BillingContact,
  type BillingEInvoiceEntry,
  type BillingEInvoiceResult,
  type BillingEntry,
  type BillingEntryInput,
  type BillingEntryResult,
  type BillingEntryType,
  type BillingFile,
  type BillingSettings,
} from "@/lib/api/types";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { routes } from "@/lib/routes";
import { useBillingSettings } from "../documents/queries";
import { billingErrorMessage } from "../error-text";
import type { BillingFormat } from "../format";
import { Amount, FileList, ReadOnlyNote, RecordState } from "../parts";
import type { BillingRules } from "../rules";
import { SuggestInput } from "../suggest";
import { useBilling } from "../use-billing";
import { useEntryCategories } from "./category";
import {
  useBillingEntry,
  useCreateBillingEntry,
  usePartySearch,
  useReadEInvoice,
  useRemoveBillingFile,
  useUpdateBillingEntry,
  useUploadBillingFile,
} from "./queries";

// The form of an expense or an income (billing.md, sections 5 and 17
// "Expenses with a receipt"). It holds what the receipt says; every figure
// of the entry (net, VAT, gross, when the input VAT counts) is worked out
// by the API when the entry is saved.

/** What the archive takes: PDF, pictures, XML. The API reads the first bytes. */
const RECEIPT_TYPES =
  "application/pdf,image/jpeg,image/png,image/webp,application/xml,text/xml,.pdf,.jpg,.jpeg,.png,.webp,.xml";

/** An XRechnung is XML; ZUGFeRD and Factur-X are a PDF with the XML inside. */
const E_INVOICE_TYPES = "application/pdf,application/xml,text/xml,.pdf,.xml";

// --- The rules --------------------------------------------------------------------

function entrySchema(
  rules: BillingRules,
  words: { required: string; invalidCountry: string },
) {
  const limit = BILLING_LIMITS.entry;
  return z.object({
    date: rules.day(),
    /** The contact the name was picked from; empty for a typed name. */
    contactId: z.string(),
    partyName: rules.text(limit.partyNameMaxLength),
    partyCountry: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .refine(
        (value) => value === "" || /^[A-Z]{2}$/.test(value),
        words.invalidCountry,
      )
      .transform((value) => (value === "" ? undefined : value)),
    partyVatId: rules.optionalText(BILLING_LIMITS.party.vatIdMaxLength),
    number: rules.optionalText(limit.numberMaxLength),
    description: rules.text(limit.descriptionMaxLength),
    category: z.string().min(1, words.required),
    taxTreatment: z.enum(BILLING_ENTRY_TAX_TREATMENTS),
    amountsIncludeVat: z.boolean(),
    lines: z
      .array(
        z.object({
          /** Hundredths of a percent, as the select holds it. */
          vatRate: z.string(),
          amount: rules.cents({
            negative: true,
            nonZero: true,
            max: BILLING_LIMITS.amountMax,
          }),
          vat: rules.optionalCents({
            negative: true,
            max: BILLING_LIMITS.amountMax,
          }),
        }),
      )
      .min(limit.linesMin)
      .max(limit.linesMax),
    importVat: rules.optionalCents({ max: BILLING_LIMITS.amountMax }),
    goodsReceivedOn: rules.optionalDay(),
    invoiceReceivedOn: rules.optionalDay(),
    validInvoice: z.boolean(),
    supplierCashAccounting: z.boolean(),
    notes: rules.optionalText(limit.notesMaxLength),
    paidOn: rules.optionalDay(),
    paidMethod: z.enum(BILLING_PAYMENT_METHODS),
    paidReference: rules.optionalText(limit.paymentReferenceMaxLength),
  });
}

type EntrySchema = ReturnType<typeof entrySchema>;
type EntryFields = z.input<EntrySchema>;
type EntryValues = z.output<EntrySchema>;
type EntryForm = UseFormReturn<EntryFields, unknown, EntryValues>;

/** The lines carry a VAT rate: every treatment but "none" and "import". */
function isRated(treatment: EntryFields["taxTreatment"]): boolean {
  return treatment !== "none" && treatment !== "import";
}

/** The buyer owes the VAT: the amounts are net and the rate is a German one. */
function isSelfAssessed(treatment: EntryFields["taxTreatment"]): boolean {
  return treatment === "eu_acquisition" || treatment === "reverse_charge";
}

function newEntryFields(
  type: BillingEntryType,
  settings: BillingSettings,
): EntryFields {
  return {
    date: "",
    contactId: "",
    partyName: "",
    partyCountry: "",
    partyVatId: "",
    number: "",
    description: "",
    category: "",
    taxTreatment: type === "expense" ? "domestic" : "none",
    amountsIncludeVat: true,
    lines: [{ vatRate: String(settings.defaultVatRate), amount: "", vat: "" }],
    importVat: "",
    goodsReceivedOn: "",
    invoiceReceivedOn: "",
    validInvoice: true,
    supplierCashAccounting: false,
    notes: "",
    paidOn: "",
    paidMethod: "bank_transfer",
    paidReference: "",
  };
}

/**
 * A stored entry in the fields of the form, without working anything out.
 * The answer has no `amountsIncludeVat`: a line with German VAT is shown
 * with its `gross` and the `vat` that is stored, which gives the same line
 * again; where the buyer owes the VAT the amount is the `net`.
 */
function entryFields(entry: BillingEntry, f: BillingFormat): EntryFields {
  const domestic = entry.taxTreatment === "domestic";
  const net = isSelfAssessed(entry.taxTreatment);
  return {
    date: entry.date,
    contactId: entry.contactId ?? "",
    partyName: entry.partyName,
    partyCountry: entry.partyCountry,
    partyVatId: entry.partyVatId ?? "",
    number: entry.number ?? "",
    description: entry.description,
    category: entry.category,
    taxTreatment: entry.taxTreatment,
    amountsIncludeVat: true,
    lines: entry.lines.map((line) => ({
      vatRate: String(line.vatRate),
      amount: f.moneyInput(net ? line.net : line.gross),
      vat: domestic ? f.moneyInput(line.vat) : "",
    })),
    importVat:
      entry.taxTreatment === "import" ? f.moneyInput(entry.importVat) : "",
    goodsReceivedOn: entry.goodsReceivedOn ?? "",
    invoiceReceivedOn: entry.invoiceReceivedOn ?? "",
    validInvoice: entry.validInvoice,
    supplierCashAccounting: entry.supplierCashAccounting,
    notes: entry.notes ?? "",
    paidOn: "",
    paidMethod: "bank_transfer",
    paidReference: "",
  };
}

/**
 * The body of `POST` and `PUT`: the whole entry. What does not belong to
 * the type or the tax treatment is left out, and the API takes its own
 * default. An income carries no VAT, so it sends none of the VAT fields.
 */
function toEntryInput(
  type: BillingEntryType,
  values: EntryValues,
  fileIds: string[],
  create: boolean,
): BillingEntryInput {
  const expense = type === "expense";
  const treatment = expense ? values.taxTreatment : "none";
  const rated = isRated(treatment);
  const domestic = treatment === "domestic";
  return {
    type,
    date: values.date,
    contactId: values.contactId || undefined,
    partyName: values.partyName,
    partyCountry: values.partyCountry,
    partyVatId: values.partyVatId,
    number: values.number,
    description: values.description,
    category: values.category,
    taxTreatment: expense ? values.taxTreatment : undefined,
    amountsIncludeVat: domestic ? values.amountsIncludeVat : undefined,
    lines: values.lines.map((line) => ({
      vatRate: rated ? Number(line.vatRate) : 0,
      amount: line.amount,
      ...(domestic && line.vat !== undefined ? { vat: line.vat } : {}),
    })),
    importVat: treatment === "import" ? values.importVat : undefined,
    goodsReceivedOn: expense ? values.goodsReceivedOn : undefined,
    invoiceReceivedOn: expense ? values.invoiceReceivedOn : undefined,
    validInvoice: expense ? values.validInvoice : undefined,
    supplierCashAccounting: expense ? values.supplierCashAccounting : undefined,
    notes: values.notes,
    fileIds: fileIds.length > 0 ? fileIds : undefined,
    paid:
      create && values.paidOn
        ? {
            date: values.paidOn,
            method: values.paidMethod,
            reference: values.paidReference,
          }
        : undefined,
  };
}

/** The fields of the form the API names in `details.field` of a refused entry. */
const PLAIN_FIELDS = [
  "date",
  "partyName",
  "partyCountry",
  "number",
  "category",
  "taxTreatment",
  "importVat",
] as const;

// --- The supplier or payer ------------------------------------------------------------

function PartySuggest({
  type,
  value,
  onText,
  onPick,
  disabled,
}: {
  type: BillingEntryType;
  value: string;
  onText: (text: string) => void;
  onPick: (contact: BillingContact) => void;
  disabled: boolean;
}) {
  const { t } = useBilling();
  const e = t.entries;
  const control = useControlProps();
  const typed = useDebounced(value, 250);
  // An expense is looked up among the suppliers; an income among all contacts.
  const found = usePartySearch(
    typed,
    type === "expense" ? "supplier" : undefined,
  );
  const asked = typed.trim().length >= 2;
  return (
    <SuggestInput<BillingContact>
      {...control}
      value={value}
      onChange={onText}
      rows={asked ? found.data?.items : undefined}
      rowKey={(contact) => contact.id}
      renderRow={(contact) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-ink">{contact.name}</span>
          <span className="truncate text-xs text-ink-subtle">
            {[contact.address.city, contact.address.countryCode, contact.vatId]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      )}
      onPick={onPick}
      loading={asked && found.isFetching}
      failed={asked && found.isError ? t.common.loadFailed : null}
      emptyText={e.partyEmpty}
      listLabel={e.partyListLabel}
      placeholder={e.partyPlaceholder}
      minLength={2}
      disabled={disabled}
      footer={
        type === "expense"
          ? () => (
              <a
                href={`${routes.billingContactNew}?role=supplier`}
                target="_blank"
                rel="noreferrer"
                className="block rounded-sm px-2.5 py-1.5 text-13 font-medium text-link hover:bg-ink/7"
              >
                {e.newSupplier}
              </a>
            )
          : undefined
      }
    />
  );
}

// --- The lines -------------------------------------------------------------------------

function LinesFields({
  form,
  manage,
  treatment,
  rates,
  fallbackRate,
  uncertain,
  problem,
}: {
  form: EntryForm;
  manage: boolean;
  treatment: EntryFields["taxTreatment"];
  /** The rates a line may carry, hundredths of a percent. */
  rates: number[];
  /** The rate a new line starts with. */
  fallbackRate: string;
  /** The e-invoice read the lines with doubt. */
  uncertain: boolean;
  /** What the API said about the lines as a whole. */
  problem: string | null;
}) {
  const { t, f } = useBilling();
  const e = t.entries;
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "lines",
  });
  const rated = isRated(treatment);
  const domestic = treatment === "domestic";
  const includeVat = form.watch("amountsIncludeVat");
  const amountLabel = domestic
    ? includeVat
      ? e.lineAmountGross
      : e.lineAmountNet
    : rated
      ? e.lineAmountNet
      : e.lineAmount;

  return (
    <div className="flex flex-col gap-4">
      {uncertain ? (
        <p className="text-13 font-medium text-attention-fg">
          {e.eInvoice.uncertain.lines}
        </p>
      ) : null}
      {domestic ? (
        <CheckboxField
          form={form}
          name="amountsIncludeVat"
          label={e.amountsIncludeVat}
          hint={e.amountsIncludeVatHint}
          disabled={!manage}
        />
      ) : null}
      <ol className="flex flex-col gap-3">
        {fields.map((field, index) => (
          <li key={field.id}>
            <fieldset className="glass-inset grid min-w-0 items-start gap-3 rounded-lg p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
              <legend className="sr-only">{e.lineLegend(index + 1)}</legend>
              {rated ? (
                <SelectField
                  form={form}
                  name={`lines.${index}.vatRate`}
                  label={e.lineRate}
                >
                  {rates.map((rate) => (
                    <option key={rate} value={String(rate)}>
                      {f.rate(rate)}
                    </option>
                  ))}
                </SelectField>
              ) : null}
              <TextField
                form={form}
                name={`lines.${index}.amount`}
                label={amountLabel}
                required
                inputMode="decimal"
                autoComplete="off"
                className="tabular"
              />
              {domestic ? (
                <TextField
                  form={form}
                  name={`lines.${index}.vat`}
                  label={e.lineVat}
                  hint={e.lineVatHint}
                  optional
                  inputMode="decimal"
                  autoComplete="off"
                  className="tabular"
                />
              ) : null}
              {fields.length > 1 && manage ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={e.removeLine(index + 1)}
                  className="sm:col-start-4 sm:mt-6"
                  onClick={() => remove(index)}
                >
                  <X />
                </Button>
              ) : null}
            </fieldset>
          </li>
        ))}
      </ol>
      {problem ? (
        <p role="alert" className="text-13 text-danger-fg">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {rated && fields.length < BILLING_LIMITS.entry.linesMax ? (
          <ActionButton
            type="button"
            permission="billing.manage"
            size="sm"
            icon={<Plus />}
            onClick={() =>
              append({ vatRate: fallbackRate, amount: "", vat: "" })
            }
          >
            {e.addLine}
          </ActionButton>
        ) : null}
        <p className="text-xs text-ink-subtle">{e.creditHint}</p>
      </div>
      {treatment === "import" ? (
        <TextField
          form={form}
          name="importVat"
          label={e.importVat}
          optional
          inputMode="decimal"
          autoComplete="off"
          className="tabular"
          fieldClassName="sm:max-w-xs"
        />
      ) : null}
    </div>
  );
}

// --- What an e-invoice said --------------------------------------------------------------

function EInvoiceNotes({ read }: { read: BillingEInvoiceResult }) {
  const { t, f } = useBilling();
  const w = t.entries.eInvoice;

  if (read.duplicateOf) {
    return (
      <Alert tone="danger" title={w.duplicateTitle}>
        <p>{w.duplicateText}</p>
        <p className="mt-1">
          <Link href={routes.billingEntry(read.duplicateOf)}>
            {w.duplicateOpen}
          </Link>
        </p>
      </Alert>
    );
  }

  const supplier = read.supplier;
  const uncertain = read.uncertain.map((path) =>
    path in w.uncertain
      ? w.uncertain[path as keyof typeof w.uncertain]
      : w.uncertainOther(path),
  );
  const missing = read.missing.map((path) =>
    path in w.missing ? w.missing[path as keyof typeof w.missing] : path,
  );

  return (
    <div className="flex flex-col gap-3">
      <Alert tone="success" title={w.done}>
        {w.doneHint}
      </Alert>
      {read.file === null ? <Alert tone="warning">{w.notKept}</Alert> : null}
      {missing.length > 0 ? (
        <Alert tone="warning" title={w.missingTitle}>
          <ul className="list-disc pl-4">
            {missing.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {uncertain.length > 0 ? (
        <Alert tone="warning" title={w.checkTitle}>
          <ul className="list-disc pl-4">
            {uncertain.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <section
        aria-label={w.statesTitle}
        className="glass-inset flex flex-col gap-3 rounded-lg p-3"
      >
        <h3 className="text-13 font-semibold text-ink">{w.statesTitle}</h3>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {supplier.name ? (
            <Fact label={w.supplier}>{supplier.name}</Fact>
          ) : null}
          {supplier.addressLines.length > 0 ? (
            <Fact label={w.address}>
              <span className="whitespace-pre-line">
                {supplier.addressLines.join("\n")}
              </span>
            </Fact>
          ) : null}
          {supplier.vatId ? (
            <Fact label={w.vatId}>
              <span className="tabular">{supplier.vatId}</span>
            </Fact>
          ) : null}
          {supplier.taxNumber ? (
            <Fact label={w.taxNumber}>
              <span className="tabular">{supplier.taxNumber}</span>
            </Fact>
          ) : null}
          {supplier.iban ? (
            <Fact label={w.iban}>
              <span className="break-all tabular">{supplier.iban}</span>
            </Fact>
          ) : null}
          {supplier.bic ? (
            <Fact label={w.bic}>
              <span className="tabular">{supplier.bic}</span>
            </Fact>
          ) : null}
          {read.dueDate ? (
            <Fact label={w.dueDate}>{f.day(read.dueDate)}</Fact>
          ) : null}
          {read.paymentReference ? (
            <Fact label={w.paymentReference}>{read.paymentReference}</Fact>
          ) : null}
          <Fact label={w.currency}>{read.currency}</Fact>
          <Fact label={w.net}>
            <Amount value={read.totals.net} />
          </Fact>
          <Fact label={w.vat}>
            <Amount value={read.totals.vat} />
          </Fact>
          <Fact label={w.gross}>
            <Amount value={read.totals.gross} strong />
          </Fact>
        </dl>
      </section>
    </div>
  );
}

// --- The form ---------------------------------------------------------------------------

function EntryFormCards({
  type,
  settings,
  record,
}: {
  type: BillingEntryType;
  settings: BillingSettings;
  /** Set when an existing entry is changed. */
  record?: BillingEntryResult;
}) {
  const { t, f, manage, rules, language, fail } = useBilling();
  const e = t.entries;
  const router = useRouter();
  const expense = type === "expense";
  const entry = record?.entry;
  const categories = useEntryCategories();
  const create = useCreateBillingEntry();
  const update = useUpdateBillingEntry();
  const upload = useUploadBillingFile();
  const removeFile = useRemoveBillingFile();
  const reader = useReadEInvoice();

  /** Receipts stored now; they belong to the entry once it is saved. */
  const [uploads, setUploads] = useState<BillingFile[]>([]);
  const [read, setRead] = useState<BillingEInvoiceResult | null>(null);
  /** Rates of the entry or of an e-invoice that the settings do not list. */
  const [knownRates, setKnownRates] = useState<number[]>(() =>
    entry ? entry.lines.map((line) => line.vatRate) : [],
  );
  const [linesProblem, setLinesProblem] = useState<string | null>(null);
  const [filesProblem, setFilesProblem] = useState<string | null>(null);
  const receiptInput = useRef<HTMLInputElement>(null);
  const invoiceInput = useRef<HTMLInputElement>(null);

  const schema = useMemo(
    () =>
      entrySchema(rules, {
        required: t.common.required,
        invalidCountry: t.common.invalidCountry,
      }),
    [rules, t],
  );
  const form = useZodForm(schema, {
    defaultValues: entry
      ? entryFields(entry, f)
      : newEntryFields(type, settings),
  });

  const treatment = expense ? form.watch("taxTreatment") : "none";
  const rated = isRated(treatment);
  const selfAssessed = isSelfAssessed(treatment);
  const submitted = form.formState.isSubmitted;
  const dirty = form.formState.isDirty;
  const contactId = form.watch("contactId");
  const partyName = form.watch("partyName");
  const paidOn = form.watch("paidOn");

  // The rates a line can take: those of the settings, and those the entry
  // or the e-invoice came with. Where the buyer owes the VAT, 0 is none.
  const rates = useMemo(() => {
    const all = [...settings.vatRates];
    for (const rate of knownRates) {
      if (!all.includes(rate)) all.push(rate);
    }
    return selfAssessed ? all.filter((rate) => rate !== 0) : all;
  }, [settings.vatRates, knownRates, selfAssessed]);
  const rateKey = rates.join(",");
  const fallbackRate = rates.includes(settings.defaultVatRate)
    ? String(settings.defaultVatRate)
    : String(rates[0] ?? settings.defaultVatRate);

  // Another tax treatment may not know the rate of a line: the line takes
  // the default one, so the select shows what will be sent.
  useEffect(() => {
    if (!rated || rateKey === "") return;
    const allowed = rateKey.split(",");
    form.getValues("lines").forEach((line, index) => {
      if (!allowed.includes(line.vatRate)) {
        form.setValue(`lines.${index}.vatRate`, fallbackRate, {
          shouldDirty: true,
        });
      }
    });
  }, [form, rated, rateKey, fallbackRate]);

  // A stated VAT belongs to the amount and the rate it was typed for: when
  // one of them changes, it is emptied, and the API works the VAT out.
  useEffect(() => {
    const subscription = form.watch((_values, { name, type: cause }) => {
      if (cause !== "change" || !name) return;
      const match = /^lines\.(\d+)\.(amount|vatRate)$/.exec(name);
      if (!match) return;
      const path = `lines.${Number(match[1])}.vat` as const;
      if (form.getValues(path) !== "") {
        form.setValue(path, "", { shouldDirty: true });
      }
    });
    return () => subscription.unsubscribe();
  }, [form]);

  const categoryOptions = useMemo(() => {
    const active = categories.activeOf(type);
    // The category of the entry stays in the list, even when it is switched off.
    if (entry && !active.some((category) => category.key === entry.category)) {
      const own = categories.categories?.find(
        (category) => category.key === entry.category,
      );
      return own ? [...active, own] : active;
    }
    return active;
  }, [categories, type, entry]);

  /** Puts what the API refused at the field it names. `false`: no field for it. */
  function place(error: unknown): boolean {
    const message = billingErrorMessage(error, language);
    const at = (name: Parameters<EntryForm["setError"]>[0]) => {
      form.setError(name, { type: "server", message }, { shouldFocus: true });
      return true;
    };
    if (hasErrorCode(error, "BILLING_ENTRY_INVALID")) {
      const details = error.details;
      if (details?.duplicate === true) return at("number");
      const field = details?.field;
      if (typeof field !== "string") return false;
      const plain = PLAIN_FIELDS.find((name) => name === field);
      if (plain) return at(plain);
      const rate = /^lines\.(\d+)\.vatRate$/.exec(field);
      if (rate) return at(`lines.${Number(rate[1])}.vatRate`);
      const line = /^lines\.(\d+)$/.exec(field);
      if (line) return at(`lines.${Number(line[1])}.amount`);
      if (field === "lines") {
        setLinesProblem(message);
        return true;
      }
      return false;
    }
    if (hasErrorCode(error, "BILLING_PERIOD_LOCKED")) {
      return error.details?.field === "date" ? at("date") : false;
    }
    if (
      hasErrorCode(error, "BILLING_FILE_NOT_FOUND") &&
      error.details?.field === "fileIds"
    ) {
      setFilesProblem(message);
      return true;
    }
    if (hasErrorCode(error, "BILLING_CONTACT_NOT_FOUND"))
      return at("partyName");
    return false;
  }

  const { onSubmit, state, pending } = useSubmit(
    form,
    async (values: EntryValues) => {
      setLinesProblem(null);
      setFilesProblem(null);
      const fileIds = uploads.map((file) => file.id);
      try {
        if (entry) {
          const saved = await update.mutateAsync({
            id: entry.id,
            input: toEntryInput(type, values, fileIds, false),
          });
          notify.success(e.saved);
          router.push(routes.billingEntry(saved.entry.id));
          return;
        }
        const created = await create.mutateAsync(
          toEntryInput(type, values, fileIds, true),
        );
        notify.success(e.created[type]);
        router.push(routes.billingEntry(created.entry.id));
      } catch (error) {
        if (!place(error)) throw error;
      }
    },
  );

  // --- The supplier or payer --------------------------------------------------

  function typeParty(text: string) {
    form.setValue("partyName", text, {
      shouldDirty: true,
      shouldValidate: submitted,
    });
    // A typed name is the admin's own: it is no longer the contact.
    if (form.getValues("contactId") !== "") {
      form.setValue("contactId", "", { shouldDirty: true });
    }
  }

  function pickParty(contact: BillingContact) {
    const set = { shouldDirty: true, shouldValidate: true } as const;
    form.setValue("contactId", contact.id, { shouldDirty: true });
    form.setValue("partyName", contact.name, set);
    form.setValue("partyCountry", contact.address.countryCode, set);
    form.setValue("partyVatId", contact.vatId ?? "", set);
    if (expense) {
      form.setValue("supplierCashAccounting", contact.cashAccounting, {
        shouldDirty: true,
      });
    }
  }

  // --- Receipts ---------------------------------------------------------------

  const room = BILLING_LIMITS.entry.fileIdsMax - uploads.length;

  async function addReceipts(picked: File[]) {
    setFilesProblem(null);
    for (const file of picked.slice(0, Math.max(room, 0))) {
      try {
        const stored = await upload.mutateAsync(file);
        setUploads((current) => [...current, stored]);
        notify.success(e.uploaded(stored.name));
      } catch (error) {
        fail(error);
        return;
      }
    }
  }

  function removeReceipt(file: BillingFile) {
    removeFile.mutate(file.id, {
      onSuccess: () => {
        setUploads((current) => current.filter((kept) => kept.id !== file.id));
        // The file of the e-invoice went: so does what was read from it.
        setRead((current) => (current?.file?.id === file.id ? null : current));
        notify.success(e.fileRemoved(file.name));
      },
      onError: (error) => fail(error),
    });
  }

  /** The form takes what the invoice states; the admin checks and saves. */
  function fill(invoice: BillingEInvoiceEntry) {
    const current = form.getValues();
    form.reset(
      {
        ...current,
        date: invoice.date ?? current.date,
        contactId: invoice.contactId ?? "",
        partyName: invoice.partyName ?? "",
        partyCountry: invoice.partyCountry ?? "",
        partyVatId: invoice.partyVatId ?? "",
        number: invoice.number ?? "",
        description: invoice.description,
        taxTreatment: invoice.taxTreatment,
        amountsIncludeVat: invoice.amountsIncludeVat,
        lines:
          invoice.lines.length > 0
            ? invoice.lines.map((line) => ({
                vatRate: String(line.vatRate),
                amount: f.moneyInput(line.amount),
                vat: line.vat === undefined ? "" : f.moneyInput(line.vat),
              }))
            : current.lines,
        goodsReceivedOn: invoice.goodsReceivedOn ?? "",
      },
      { keepDefaultValues: true },
    );
    setKnownRates(invoice.lines.map((line) => line.vatRate));
  }

  async function readInvoice(file: File) {
    setFilesProblem(null);
    try {
      const result = await reader.mutateAsync(file);
      setRead(result);
      const kept = result.file;
      if (kept) {
        setUploads((current) =>
          current.some((known) => known.id === kept.id)
            ? current
            : [...current, kept],
        );
      }
      // An invoice that is entered already fills nothing: its entry is linked.
      if (result.duplicateOf) return;
      fill(result.entry);
      notify.success(e.eInvoice.done, e.eInvoice.doneHint);
    } catch (error) {
      fail(error);
    }
  }

  const uncertain = read && !read.duplicateOf ? read.uncertain : [];
  const busy = upload.isPending || reader.isPending;
  const back = entry ? routes.billingEntry(entry.id) : routes.billingEntries;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex min-w-0 flex-col gap-4"
    >
      <UnsavedGuard
        when={manage && !pending && (dirty || uploads.length > 0)}
        text={t.common.leave}
      />
      <Card aria-label={e.filesTitle}>
        <CardHeader title={e.filesTitle} description={e.filesHint} />
        <CardBody className="flex flex-col gap-4">
          {record && record.files.length > 0 ? (
            <section aria-label={e.filesKept} className="flex flex-col gap-2">
              <h3 className="text-13 font-semibold text-ink">{e.filesKept}</h3>
              <FileList
                files={record.files}
                load={(id) => api.billing.file(id)}
              />
              <p className="text-xs text-ink-subtle">{e.filesKeptHint}</p>
            </section>
          ) : null}
          {record && record.files.length > 0 && uploads.length === 0 ? null : (
            <section aria-label={e.filesNew} className="flex flex-col gap-2">
              {record && record.files.length > 0 ? (
                <h3 className="text-13 font-semibold text-ink">{e.filesNew}</h3>
              ) : null}
              <FileList
                files={uploads}
                load={(id) => api.billing.file(id)}
                onRemove={manage ? removeReceipt : undefined}
              />
            </section>
          )}
          {filesProblem ? <Alert tone="danger" title={filesProblem} /> : null}
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              type="button"
              permission="billing.manage"
              icon={<Upload />}
              loading={upload.isPending}
              disabled={reader.isPending}
              blocked={
                room <= 0 ? e.filesMax(BILLING_LIMITS.entry.fileIdsMax) : null
              }
              onClick={() => receiptInput.current?.click()}
            >
              {e.upload}
            </ActionButton>
            {expense && !entry ? (
              <ActionButton
                type="button"
                permission="billing.manage"
                icon={<FileCode />}
                loading={reader.isPending}
                disabled={upload.isPending}
                blocked={
                  room <= 0 ? e.filesMax(BILLING_LIMITS.entry.fileIdsMax) : null
                }
                onClick={() => invoiceInput.current?.click()}
              >
                {e.eInvoice.read}
              </ActionButton>
            ) : null}
            <input
              ref={receiptInput}
              type="file"
              multiple
              accept={RECEIPT_TYPES}
              disabled={!manage}
              className="sr-only"
              tabIndex={-1}
              aria-label={e.uploadLabel}
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (picked.length > 0) void addReceipts(picked);
              }}
            />
            {expense && !entry ? (
              <input
                ref={invoiceInput}
                type="file"
                accept={E_INVOICE_TYPES}
                disabled={!manage}
                className="sr-only"
                tabIndex={-1}
                aria-label={e.eInvoice.readLabel}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void readInvoice(file);
                }}
              />
            ) : null}
          </div>
          {expense && !entry ? (
            <p className="text-xs text-ink-subtle">{e.eInvoice.readHint}</p>
          ) : null}
          {read ? <EInvoiceNotes read={read} /> : null}
        </CardBody>
      </Card>

      <Card aria-label={e.receiptTitle}>
        <CardHeader
          title={e.receiptTitle}
          description={e.formDescription[type]}
        />
        <CardBody>
          <fieldset disabled={!manage} className="flex min-w-0 flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <Field
                label={e.partyTitle[type]}
                hint={e.partyHint[type]}
                error={fieldMessage(form, "partyName")}
                required
              >
                <PartySuggest
                  type={type}
                  value={partyName}
                  onText={typeParty}
                  onPick={pickParty}
                  disabled={!manage}
                />
              </Field>
              <TextField
                form={form}
                name="partyCountry"
                label={e.partyCountry}
                hint={e.partyCountryHint}
                optional
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={2}
              />
              <TextField
                form={form}
                name="partyVatId"
                label={e.partyVatId}
                optional
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            {contactId ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13 text-ink-muted">
                <span>{e.partyLinked(partyName)}</span>
                <a
                  href={routes.billingContact(contactId)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-link underline-offset-2 hover:underline"
                >
                  {e.openContact}
                </a>
                {manage ? (
                  <button
                    type="button"
                    className="font-medium text-link underline-offset-2 hover:underline"
                    onClick={() =>
                      form.setValue("contactId", "", { shouldDirty: true })
                    }
                  >
                    {e.partyUnlink}
                  </button>
                ) : null}
              </p>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <DayField form={form} name="date" label={e.date} required />
              <TextField
                form={form}
                name="number"
                label={e.number}
                hint={expense ? e.numberHint : undefined}
                optional
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <TextField
              form={form}
              name="description"
              label={e.descriptionLabel}
              required
              autoComplete="off"
              maxLength={BILLING_LIMITS.entry.descriptionMaxLength}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                form={form}
                name="category"
                label={e.category}
                hint={
                  categories.categories && categoryOptions.length === 0
                    ? e.noCategories
                    : undefined
                }
                required
              >
                <option value="">{e.categoryChoose}</option>
                {categoryOptions.map((category) => (
                  <option key={category.key} value={category.key}>
                    {categories.name(category.key)}
                  </option>
                ))}
              </SelectField>
              {expense ? (
                <SelectField
                  form={form}
                  name="taxTreatment"
                  label={e.taxTreatment}
                  hint={e.taxTreatmentHint[treatment]}
                  aside={
                    uncertain.includes("taxTreatment") ? (
                      <span className="text-xs font-medium text-attention-fg">
                        {e.eInvoice.checkTitle}
                      </span>
                    ) : undefined
                  }
                >
                  {BILLING_ENTRY_TAX_TREATMENTS.map((value) => (
                    <option key={value} value={value}>
                      {t.common.entryTaxTreatment[value]}
                    </option>
                  ))}
                </SelectField>
              ) : null}
            </div>
          </fieldset>
        </CardBody>
      </Card>

      <Card aria-label={e.amountsTitle}>
        <CardHeader
          title={e.amountsTitle}
          description={rated ? e.amountsHint : undefined}
        />
        <CardBody>
          <fieldset disabled={!manage} className="min-w-0">
            <LinesFields
              form={form}
              manage={manage}
              treatment={treatment}
              rates={rates}
              fallbackRate={fallbackRate}
              uncertain={uncertain.includes("lines")}
              problem={linesProblem}
            />
          </fieldset>
        </CardBody>
      </Card>

      {expense ? (
        <Card aria-label={e.inputVatFormTitle}>
          <CardHeader
            title={e.inputVatFormTitle}
            description={e.inputVatFormHint}
          />
          <CardBody>
            <fieldset
              disabled={!manage}
              className="flex min-w-0 flex-col gap-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <DayField
                  form={form}
                  name="goodsReceivedOn"
                  label={e.goodsReceivedOn}
                  optional
                />
                <DayField
                  form={form}
                  name="invoiceReceivedOn"
                  label={e.invoiceReceivedOn}
                  optional
                />
              </div>
              <CheckboxField
                form={form}
                name="validInvoice"
                label={e.validInvoice}
                hint={e.validInvoiceHint}
                disabled={!manage}
              />
              <CheckboxField
                form={form}
                name="supplierCashAccounting"
                label={e.supplierCashAccounting}
                hint={e.supplierCashAccountingHint}
                disabled={!manage}
              />
            </fieldset>
          </CardBody>
        </Card>
      ) : null}

      <Card aria-label={entry ? e.notes : e.paidTitle}>
        <CardHeader title={entry ? e.notes : e.paidTitle} />
        <CardBody>
          <fieldset disabled={!manage} className="flex min-w-0 flex-col gap-4">
            {entry ? (
              <p className="text-13 text-ink-muted">{e.paidLater}</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-3">
                <DayField
                  form={form}
                  name="paidOn"
                  label={e.paidOn}
                  hint={e.paidOnHint}
                  optional
                />
                {paidOn ? (
                  <>
                    <SelectField
                      form={form}
                      name="paidMethod"
                      label={e.paidMethod}
                    >
                      {BILLING_PAYMENT_METHODS.map((method) => (
                        <option key={method} value={method}>
                          {t.common.paymentMethod[method]}
                        </option>
                      ))}
                    </SelectField>
                    <TextField
                      form={form}
                      name="paidReference"
                      label={e.paidReference}
                      optional
                      autoComplete="off"
                    />
                  </>
                ) : null}
              </div>
            )}
            <TextareaField
              form={form}
              name="notes"
              label={e.notes}
              hint={e.notesHint}
              optional
              rows={3}
            />
          </fieldset>
          <FormError state={state} className="mt-4" />
        </CardBody>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3 sm:px-5">
          <Button asChild variant="ghost" size="lg">
            <Link href={back}>{t.common.cancel}</Link>
          </Button>
          <ActionButton
            permission="billing.manage"
            type="submit"
            variant="primary"
            size="lg"
            loading={pending}
            disabled={busy}
            blocked={read?.duplicateOf ? e.eInvoice.duplicateTitle : null}
          >
            {entry ? t.common.saveChanges : e.create[type]}
          </ActionButton>
        </div>
      </Card>
    </form>
  );
}

// --- The pages --------------------------------------------------------------------------

/** A new expense or income; the type comes with the address (`?type=income`). */
export function BillingEntryNewView() {
  const { t } = useBilling();
  const e = t.entries;
  const search = useSearchParams();
  const type: BillingEntryType =
    search.get("type") === "income" ? "income" : "expense";
  const settings = useBillingSettings();
  return (
    <>
      <PageHeader
        back={{ href: routes.billingEntries, label: e.backToList }}
        title={e.newTitle[type]}
      />
      <PageBody>
        <ReadOnlyNote />
        <div className="max-w-4xl">
          {settings.data ? (
            <EntryFormCards
              key={type}
              type={type}
              settings={settings.data.settings}
            />
          ) : (
            <RecordState query={settings} />
          )}
        </div>
      </PageBody>
    </>
  );
}

/** The form of an existing entry. A void entry is not changed any more. */
export function BillingEntryEditView() {
  const { id } = useParams<{ id: string }>();
  const { t } = useBilling();
  const e = t.entries;
  const query = useBillingEntry(id);
  const settings = useBillingSettings();
  const record = query.data;

  if (!record) {
    return (
      <>
        <PageHeader
          title={e.factsTitle}
          back={{ href: routes.billingEntries, label: e.backToList }}
        />
        <div className={gutter}>
          {hasErrorCode(query.error, "BILLING_ENTRY_NOT_FOUND") ? (
            <EmptyState title={e.notFoundTitle}>{e.notFoundText}</EmptyState>
          ) : (
            <RecordState query={query} />
          )}
        </div>
      </>
    );
  }

  const entry = record.entry;
  return (
    <>
      <PageHeader
        back={{ href: routes.billingEntry(entry.id), label: entry.partyName }}
        title={e.editTitle[entry.type]}
      />
      <PageBody>
        <ReadOnlyNote />
        <div className="max-w-4xl">
          {entry.state === "void" ? (
            <Alert tone="warning" title={e.voidNoEdit} />
          ) : settings.data ? (
            <EntryFormCards
              key={entry.id}
              type={entry.type}
              settings={settings.data.settings}
              record={record}
            />
          ) : (
            <RecordState query={settings} />
          )}
        </div>
      </PageBody>
    </>
  );
}
