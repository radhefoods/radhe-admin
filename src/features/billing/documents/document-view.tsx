"use client";

import {
  Ban,
  Download,
  FileCode2,
  FileText,
  Lock,
  Mail,
  Pencil,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ActionButton } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Checkbox } from "@/components/ui/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Fact,
} from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { hasErrorCode, isSessionError } from "@/lib/api/errors";
import {
  BILLING_LIMITS,
  BILLING_PAYMENT_METHODS,
  type BillingCorrectable,
  type BillingDocument,
  type BillingDocumentPayment,
  type BillingDocumentResult,
  type BillingDocumentRow,
  type BillingParty,
  type BillingPaymentMethod,
  type Id,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { berlinDay } from "@/lib/format/dates";
import { routes } from "@/lib/routes";
import { billingMissingText } from "../error-text";
import {
  DayControl,
  NumberControl,
  SelectControl,
  TextControl,
  TextareaControl,
} from "../fields";
import {
  Amount,
  BillingPdfDialog,
  CustomerTypeTag,
  DocumentStatusBadge,
  FileList,
  HistoryLink,
  PaymentBadges,
  ReadOnlyNote,
  ReasonDialog,
  RecordState,
  useBillingDownload,
  useBillingPdf,
} from "../parts";
import { parseBillingCents, parseBillingNumber } from "../rules";
import { useBilling } from "../use-billing";
import { BillTable } from "./document-form";
import {
  useBillingDocument,
  useCancelDocument,
  useConvertDocument,
  useCorrectDocument,
  useIssueDocument,
  useQuoteStatus,
  useRecordPayment,
  useRemoveDocument,
  useSendDocument,
  useVoidPayment,
  useWriteReminder,
} from "./queries";

const MANAGE = "billing.manage" as const;

// --- A dialog with fields ------------------------------------------------------------

/**
 * A dialog that holds a small form. It waits for the action, closes when it
 * went through and stays open with the API's sentence when it was refused.
 * A second click while it waits does nothing.
 */
function FormDialog({
  title,
  description,
  size = "md",
  confirmLabel,
  canSubmit = true,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  description?: string;
  size?: "md" | "lg";
  confirmLabel: string;
  canSubmit?: boolean;
  onClose: () => void;
  /** Runs the action. A sentence as the answer: what is still wrong in the fields; the dialog stays open. */
  onSubmit: () => Promise<string | void>;
  children: ReactNode;
}) {
  const { t, describe } = useBilling();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current || !canSubmit) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setProblem(null);
    try {
      const wrong = await onSubmit();
      if (typeof wrong === "string") setProblem(wrong);
      else onClose();
    } catch (caught) {
      if (!isSessionError(caught)) setError(caught);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent size={size}>
        <form
          noValidate
          onSubmit={(event) => void submit(event)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogHeader title={title} description={description} />
          <DialogBody>
            {children}
            {problem ? <Alert tone="danger">{problem}</Alert> : null}
            {error ? (
              <Alert tone="danger">{describe(error).message}</Alert>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button onClick={onClose} disabled={pending}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={pending}
              disabled={!canSubmit}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Payment --------------------------------------------------------------------------

/**
 * A payment that came in, or money that went back (`repayment`: the amount
 * is sent with a minus). The amount starts with what the API says is owed.
 */
function PaymentDialog({
  document,
  repayment,
  onClose,
}: {
  document: BillingDocument;
  repayment: boolean;
  onClose: () => void;
}) {
  const { t, f } = useBilling();
  const d = t.documents;
  const record = useRecordPayment(document.id);
  // What is owed is negative when money is to go back: shown without its sign.
  const owed = Math.abs(document.outstanding);
  const [amount, setAmount] = useState(() => f.moneyInput(owed));
  const [date, setDate] = useState(() => berlinDay());
  const [method, setMethod] = useState<BillingPaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);

  const cents = parseBillingCents(amount);
  const valid = cents !== null && cents > 0;
  const number = document.number ?? "";

  return (
    <FormDialog
      title={repayment ? d.repaymentTitle(number) : d.paymentTitle(number)}
      description={repayment ? d.repaymentText : d.paymentText}
      confirmLabel={d.paymentConfirm}
      onClose={onClose}
      onSubmit={async () => {
        setTouched(true);
        if (!valid || cents === null) return t.common.invalidAmount;
        if (date === "") return t.common.invalidDay;
        await record.mutateAsync({
          amount: repayment ? -cents : cents,
          date,
          method,
          ...(reference.trim() && { reference: reference.trim() }),
          ...(note.trim() && { note: note.trim() }),
        });
        notify.success(repayment ? d.repaymentRecorded : d.paymentRecorded);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <NumberControl
          label={d.paymentAmount}
          required
          hint={
            repayment
              ? d.repaymentAmountHint(f.money(owed))
              : d.paymentAmountHint(f.money(owed))
          }
          value={amount}
          onValue={setAmount}
          error={touched && !valid ? t.common.invalidAmount : null}
          autoFocus
          onFocus={(event) => event.target.select()}
        />
        <DayControl
          label={d.paymentDate}
          required
          value={date}
          onValue={setDate}
          max={berlinDay()}
          error={touched && date === "" ? t.common.invalidDay : null}
        />
        <SelectControl
          label={d.paymentMethod}
          value={method}
          onValue={setMethod}
          options={BILLING_PAYMENT_METHODS.map((value) => ({
            value,
            label: t.common.paymentMethod[value],
          }))}
        />
        <TextControl
          label={d.paymentReference}
          optional
          value={reference}
          onValue={setReference}
          maxLength={BILLING_LIMITS.document.paymentReferenceMaxLength}
        />
        <TextareaControl
          fieldClassName="sm:col-span-2"
          label={d.paymentNote}
          optional
          rows={2}
          value={note}
          onValue={setNote}
          maxLength={BILLING_LIMITS.document.paymentNoteMaxLength}
        />
      </div>
    </FormDialog>
  );
}

// --- Send -----------------------------------------------------------------------------

function SendDialog({
  document,
  onClose,
}: {
  document: BillingDocument;
  onClose: () => void;
}) {
  const { t } = useBilling();
  const d = t.documents;
  const send = useSendDocument(document.id);
  const known = document.buyer.email;
  const [to, setTo] = useState("");
  const [message, setMessage] = useState("");
  const address = to.trim();

  return (
    <FormDialog
      title={d.sendTitle(document.number ?? "")}
      description={d.sendText}
      confirmLabel={d.sendConfirm}
      canSubmit={address !== "" || known !== null}
      onClose={onClose}
      onSubmit={async () => {
        const result = await send.mutateAsync({
          ...(address && { to: address }),
          ...(message.trim() && { message: message.trim() }),
        });
        notify.success(
          d.sent(result.document.sentTo ?? (address || known || "")),
        );
      }}
    >
      <TextControl
        label={d.sendTo}
        type="email"
        required={known === null}
        hint={known ? d.sendToHint(known) : d.sendToRequired}
        placeholder={known ?? undefined}
        value={to}
        onValue={setTo}
        maxLength={BILLING_LIMITS.party.emailMaxLength}
        autoFocus={known === null}
      />
      <TextareaControl
        label={d.sendMessage}
        optional
        rows={4}
        value={message}
        onValue={setMessage}
        maxLength={BILLING_LIMITS.document.sendMessageMaxLength}
      />
    </FormDialog>
  );
}

// --- Correct --------------------------------------------------------------------------

/**
 * An invoice correction over part of an invoice. The quantities and the
 * shipping that can still be taken back are the API's (`correctable`); the
 * panel only refuses what is no number.
 */
function CorrectDialog({
  document,
  correctable,
  onClose,
}: {
  document: BillingDocument;
  correctable: BillingCorrectable;
  onClose: () => void;
}) {
  const { t, f, language } = useBilling();
  const d = t.documents;
  const correct = useCorrectDocument(document.id);
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [shipping, setShipping] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const id = useId();

  const lines: { line: number; quantity: number }[] = [];
  const wrong = new Set<number>();
  for (const line of correctable.lines) {
    const typed = (quantities[line.line] ?? "").trim();
    if (typed === "") continue;
    const quantity = parseBillingNumber(
      typed,
      language,
      BILLING_LIMITS.document.quantityDecimals,
    );
    if (quantity === null || quantity < 0) wrong.add(line.line);
    else if (quantity > 0) lines.push({ line: line.line, quantity });
  }
  const shippingCents =
    shipping.trim() === "" ? 0 : parseBillingCents(shipping);
  const shippingWrong = shippingCents === null;
  const nothing = lines.length === 0 && !shippingCents;
  const trimmed = reason.trim();

  return (
    <FormDialog
      size="lg"
      title={d.correctTitle(document.number ?? "")}
      description={d.correctText}
      confirmLabel={d.correctConfirm}
      onClose={onClose}
      onSubmit={async () => {
        setTouched(true);
        if (wrong.size > 0 || shippingWrong) return t.common.invalidNumber;
        if (nothing) return d.correctNothing;
        if (trimmed === "") return t.common.reasonHint;
        const result = await correct.mutateAsync({
          reason: trimmed,
          lines,
          ...(shippingCents ? { shipping: shippingCents } : {}),
        });
        notify.success(d.corrected(result.document.number ?? ""));
      }}
    >
      <ul className="flex flex-col divide-y divide-line">
        {correctable.lines.map((line) => (
          <li
            key={line.line}
            className="grid grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-x-3 gap-y-1 py-2"
          >
            <label
              htmlFor={`${id}-${line.line}`}
              className="flex min-w-0 flex-col text-13"
            >
              <span className="truncate font-medium text-ink">
                {line.line + 1}. {line.description}
              </span>
              <span className="text-xs text-ink-subtle">
                {d.correctLeft}: {f.number(line.quantity)} {line.unit},{" "}
                {f.rate(line.vatRate)}, {f.money(line.lineTotal)}
              </span>
            </label>
            <input
              id={`${id}-${line.line}`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              aria-label={d.correctQuantityOf(line.description)}
              aria-invalid={touched && wrong.has(line.line) ? true : undefined}
              value={quantities[line.line] ?? ""}
              onChange={(event) =>
                setQuantities((current) => ({
                  ...current,
                  [line.line]: event.target.value,
                }))
              }
              className="h-ctl w-full rounded-ctl border border-line-strong bg-field px-2 text-right text-sm text-ink tabular shadow-card focus-visible:border-accent focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-offset-0 aria-invalid:border-danger-dot pointer-coarse:text-base"
            />
          </li>
        ))}
      </ul>
      {correctable.shipping > 0 ? (
        <NumberControl
          fieldClassName="max-w-56"
          label={d.correctShipping}
          hint={d.correctShippingHint(f.money(correctable.shipping))}
          value={shipping}
          onValue={setShipping}
          error={touched && shippingWrong ? t.common.invalidAmount : null}
          placeholder={f.moneyInput(0)}
        />
      ) : null}
      <TextareaControl
        label={d.correctReason}
        required
        rows={2}
        value={reason}
        onValue={setReason}
        maxLength={BILLING_LIMITS.document.reasonMaxLength}
        error={touched && trimmed === "" ? t.common.required : null}
      />
    </FormDialog>
  );
}

// --- Parts of the page ------------------------------------------------------------

function Party({ party }: { party: BillingParty }) {
  const { t } = useBilling();
  const place = [party.postalCode, party.city].filter(Boolean).join(" ");
  return (
    <address className="text-13 leading-relaxed text-ink-muted not-italic">
      <span className="block text-sm font-semibold text-ink">{party.name}</span>
      {[party.contactPerson, party.street, party.additionalLine, place]
        .filter(Boolean)
        .map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      <span className="block">{party.countryCode}</span>
      {party.email ? <span className="block">{party.email}</span> : null}
      {party.phone ? <span className="block">{party.phone}</span> : null}
      {party.vatId ? (
        <span className="block">
          {t.documents.buyerVatId}: {party.vatId}
        </span>
      ) : null}
      {party.buyerReference ? (
        <span className="block">
          {t.documents.buyerReference}: {party.buyerReference}
        </span>
      ) : null}
    </address>
  );
}

/** Documents that hang on this one, each a link to its page. */
function LinkedDocuments({ rows }: { rows: BillingDocumentRow[] }) {
  const { t, f } = useBilling();
  return (
    <ul className="flex flex-col divide-y divide-line">
      {rows.map((row) => (
        <li
          key={row.id}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
        >
          <span className="flex min-w-0 flex-col">
            <Link
              href={routes.billingDocument(row.id)}
              className="text-sm font-semibold text-link hover:underline"
            >
              {row.number ?? t.documents.draftOf[row.kind]}
            </Link>
            <span className="text-xs text-ink-subtle">
              {t.common.kind[row.kind]}
              {row.issueDate ? `, ${f.day(row.issueDate)}` : ""}
            </span>
          </span>
          <span className="flex items-center gap-2">
            <DocumentStatusBadge status={row.status} />
            <Amount value={row.gross} signed />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Lines({ document }: { document: BillingDocument }) {
  const { t, f } = useBilling();
  const d = t.documents;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-13">
          <caption className="sr-only">{d.linesCaption}</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink-subtle">
              <th scope="col" className="py-1.5 pr-3 font-medium">
                {d.colLine}
              </th>
              <th scope="col" className="py-1.5 pr-3 font-medium">
                {d.colDescription}
              </th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                {d.colQuantity}
              </th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                {d.colUnitPrice}
              </th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                {d.colDiscount}
              </th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                {d.colRate}
              </th>
              <th scope="col" className="py-1.5 text-right font-medium">
                {d.colTotal}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {document.lines.map((line) => (
              <tr key={line.line}>
                <td className="py-2 pr-3 align-top text-ink-subtle tabular">
                  {line.line + 1}
                </td>
                <td className="py-2 pr-3 align-top text-ink">
                  {line.description}
                  {line.sku ? (
                    <span className="block text-xs text-ink-subtle">
                      {d.lineSku}: {line.sku}
                    </span>
                  ) : null}
                </td>
                <td className="py-2 pr-3 text-right align-top whitespace-nowrap tabular">
                  {f.number(line.quantity)} {line.unit}
                </td>
                <td className="py-2 pr-3 text-right align-top">
                  <Amount value={line.unitPrice} signed />
                </td>
                <td className="py-2 pr-3 text-right align-top tabular">
                  {line.discountPercent
                    ? `${f.number(line.discountPercent)} %`
                    : ""}
                </td>
                <td className="py-2 pr-3 text-right align-top tabular">
                  {f.rate(line.vatRate)}
                </td>
                <td className="py-2 text-right align-top">
                  <Amount value={line.lineTotal} strong signed />
                </td>
              </tr>
            ))}
            {document.shipping !== 0 ? (
              <tr>
                <td />
                <td className="py-2 pr-3 text-ink" colSpan={5}>
                  {d.shippingRow}
                </td>
                <td className="py-2 text-right">
                  <Amount value={document.shipping} strong signed />
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col divide-y divide-line md:hidden">
        {document.lines.map((line) => (
          <li key={line.line} className="flex flex-col gap-0.5 py-2">
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0 text-sm text-ink">
                {line.line + 1}. {line.description}
              </span>
              <Amount value={line.lineTotal} strong signed />
            </span>
            <span className="text-xs text-ink-subtle">
              {f.number(line.quantity)} {line.unit} × {f.money(line.unitPrice)}
              {line.discountPercent
                ? `, ${d.colDiscount} ${f.number(line.discountPercent)} %`
                : ""}
              , {d.colRate} {f.rate(line.vatRate)}
            </span>
          </li>
        ))}
        {document.shipping !== 0 ? (
          <li className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>{d.shippingRow}</span>
            <Amount value={document.shipping} strong signed />
          </li>
        ) : null}
      </ul>
    </>
  );
}

// --- The page -----------------------------------------------------------------------

type Open =
  | { kind: "issue" | "delete" | "send" | "reminder" | "correct" | "cancel" }
  | { kind: "payment"; repayment: boolean }
  | { kind: "convert"; to: "delivery_note" | "invoice" }
  | { kind: "status"; status: "accepted" | "declined" }
  | { kind: "void"; payment: BillingDocumentPayment };

function DocumentPage({ result }: { result: BillingDocumentResult }) {
  const { t, f, language, manage } = useBilling();
  const d = t.documents;
  const router = useRouter();
  const { document, payments, corrections, followUps, correctable, files } =
    result;
  const id = document.id;
  const [open, setOpen] = useState<Open | null>(null);
  const [reminderSend, setReminderSend] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const close = () => setOpen(null);
  const pdf = useBillingPdf();
  const download = useBillingDownload();

  const issue = useIssueDocument(id);
  const remove = useRemoveDocument(id);
  const convert = useConvertDocument(id);
  const quoteStatus = useQuoteStatus(id);
  const cancel = useCancelDocument(id);
  const voidPayment = useVoidPayment();
  const reminder = useWriteReminder(id);

  const draft = document.status === "draft";
  const title = document.number ?? d.draftOf[document.kind];
  const isInvoice = document.kind === "invoice";
  const live = isInvoice && !draft && document.cancelledAt === null;
  const canConvertFromQuote =
    document.kind === "quote" &&
    (document.status === "issued" || document.status === "accepted");
  const canMakeInvoice =
    canConvertFromQuote ||
    (document.kind === "delivery_note" && document.status === "issued");
  const writableKind =
    document.kind === "quote" || document.kind === "delivery_note"
      ? document.kind
      : "invoice";
  const pdfName = `${document.number ?? title}.pdf`;

  const missing = [
    ...new Set(
      document.missingDetails.map((detail) =>
        billingMissingText(detail, language),
      ),
    ),
  ];
  const xrechnungMissing = [
    ...new Set(
      document.eInvoice.xrechnungMissing.map((detail) =>
        billingMissingText(detail, language, true),
      ),
    ),
  ];

  return (
    <>
      <PageHeader
        title={title}
        back={{ href: routes.billingDocuments, label: d.backToDocuments }}
        badges={
          <>
            <Badge tone="neutral">{t.common.kind[document.kind]}</Badge>
            <DocumentStatusBadge status={document.status} />
            <PaymentBadges
              payment={document.payment}
              overdue={document.overdue}
            />
            {document.locked ? (
              <span
                title={d.lockedHint}
                className="inline-flex items-center gap-1 text-xs font-medium text-ink-subtle"
              >
                <Lock aria-hidden="true" className="size-3.5" />
                {d.lockedBadge}
              </span>
            ) : null}
          </>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            {document.buyer.name}
            <CustomerTypeTag type={document.customerType} />
          </span>
        }
        actions={
          draft ? (
            <>
              <ActionButton
                permission={MANAGE}
                variant="ghost"
                icon={<Trash2 />}
                onClick={() => setOpen({ kind: "delete" })}
              >
                {d.delete}
              </ActionButton>
              <Button
                icon={<FileText />}
                loading={pdf.loading}
                onClick={() =>
                  pdf.open(title, () => api.billing.documentPdf(id))
                }
              >
                {d.preview}
              </Button>
              {manage ? (
                <Button asChild>
                  <Link href={routes.billingDocumentEdit(id)}>
                    <Pencil />
                    {d.edit}
                  </Link>
                </Button>
              ) : null}
              <ActionButton
                permission={MANAGE}
                variant="primary"
                onClick={() => setOpen({ kind: "issue" })}
              >
                {d.issue}
              </ActionButton>
            </>
          ) : (
            <>
              <Button
                icon={<Download />}
                loading={download.pending}
                onClick={() =>
                  download.save(
                    async () => ({
                      blob: await api.billing.documentPdf(id),
                      filename: null,
                      type: "application/pdf",
                    }),
                    pdfName,
                  )
                }
              >
                {d.downloadPdf}
              </Button>
              {document.eInvoice.xrechnung ? (
                <Button
                  icon={<FileCode2 />}
                  onClick={() =>
                    download.save(
                      () => api.billing.documentXml(id),
                      `${document.number ?? title}.xml`,
                    )
                  }
                >
                  {d.xrechnung}
                </Button>
              ) : null}
              <ActionButton
                permission={MANAGE}
                icon={<Mail />}
                onClick={() => setOpen({ kind: "send" })}
              >
                {d.send}
              </ActionButton>
              {document.kind === "quote" ? (
                <>
                  {document.status !== "declined" ? (
                    <ActionButton
                      permission={MANAGE}
                      onClick={() =>
                        setOpen({ kind: "status", status: "declined" })
                      }
                    >
                      {d.decline}
                    </ActionButton>
                  ) : null}
                  {document.status !== "accepted" ? (
                    <ActionButton
                      permission={MANAGE}
                      onClick={() =>
                        setOpen({ kind: "status", status: "accepted" })
                      }
                    >
                      {d.accept}
                    </ActionButton>
                  ) : null}
                </>
              ) : null}
              {canConvertFromQuote ? (
                <ActionButton
                  permission={MANAGE}
                  onClick={() =>
                    setOpen({ kind: "convert", to: "delivery_note" })
                  }
                >
                  {d.makeDeliveryNote}
                </ActionButton>
              ) : null}
              {canMakeInvoice ? (
                <ActionButton
                  permission={MANAGE}
                  variant="primary"
                  onClick={() => setOpen({ kind: "convert", to: "invoice" })}
                >
                  {d.makeInvoice}
                </ActionButton>
              ) : null}
              {live && document.overdue ? (
                <ActionButton
                  permission={MANAGE}
                  onClick={() => {
                    setReminderSend(false);
                    setOpen({ kind: "reminder" });
                  }}
                >
                  {d.reminder}
                </ActionButton>
              ) : null}
              {live && correctable && correctable.lines.length > 0 ? (
                <ActionButton
                  permission={MANAGE}
                  onClick={() => setOpen({ kind: "correct" })}
                >
                  {d.correct}
                </ActionButton>
              ) : null}
              {live ? (
                <ActionButton
                  permission={MANAGE}
                  icon={<Ban />}
                  onClick={() => setOpen({ kind: "cancel" })}
                >
                  {d.cancelInvoice}
                </ActionButton>
              ) : null}
              {live && document.outstanding > 0 ? (
                <ActionButton
                  permission={MANAGE}
                  variant="primary"
                  onClick={() => setOpen({ kind: "payment", repayment: false })}
                >
                  {d.recordPayment}
                </ActionButton>
              ) : null}
            </>
          )
        }
      />
      <PageBody>
        <ReadOnlyNote />

        {document.intact === false ? (
          <Alert tone="danger" title={d.notIntactTitle}>
            {d.notIntactText}
          </Alert>
        ) : null}

        {draft && missing.length > 0 ? (
          <Alert
            tone="warning"
            title={d.missingTitle}
            actions={
              manage ? (
                <Button asChild size="sm">
                  <Link href={routes.billingDocumentEdit(id)}>{d.edit}</Link>
                </Button>
              ) : null
            }
          >
            <ul className="list-disc pl-4">
              {missing.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
            <p className="mt-1">{d.missingText}</p>
          </Alert>
        ) : null}

        {document.payment === "refund_due" ? (
          <Alert
            tone="warning"
            title={d.refundDue(f.money(Math.abs(document.outstanding)))}
            actions={
              <ActionButton
                permission={MANAGE}
                size="sm"
                onClick={() => setOpen({ kind: "payment", repayment: true })}
              >
                {d.recordRepayment}
              </ActionButton>
            }
          >
            {d.refundDueText}
          </Alert>
        ) : null}

        {document.original &&
        (document.kind === "cancellation" || document.kind === "correction") ? (
          <Alert tone="info">
            <p>
              {d.originalOf[document.kind]}{" "}
              <Link
                href={routes.billingDocument(document.original.id)}
                className="font-semibold text-link hover:underline"
              >
                {document.original.number}
              </Link>
              , {d.originalIssued(f.day(document.original.issueDate))}.
            </p>
            {document.correctionReason ? (
              <p className="mt-1">
                {d.correctionReason}: {document.correctionReason}
              </p>
            ) : null}
          </Alert>
        ) : null}

        {isInvoice && !draft ? (
          <Card>
            <CardBody>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
                <Fact label={t.common.gross}>
                  <Amount value={document.gross} strong />
                </Fact>
                <Fact label={d.paidSoFar}>
                  <Amount value={document.paidAmount} />
                </Fact>
                <Fact label={d.credited}>
                  <Amount value={document.creditedAmount} />
                </Fact>
                <Fact label={d.owed}>
                  <Amount
                    value={document.outstanding}
                    strong
                    signed
                    className="text-base"
                  />
                </Fact>
                <Fact label={d.dueDate}>
                  <span className={cn(document.overdue && "text-danger-fg")}>
                    {document.dueDate ? f.day(document.dueDate) : ""}
                  </span>
                </Fact>
              </dl>
            </CardBody>
          </Card>
        ) : null}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-4">
            <Card>
              <CardHeader title={d.lines} />
              <CardBody className="flex flex-col gap-4">
                <Lines document={document} />
                <BillTable totals={document.totals} />
                {document.kind === "delivery_note" ? (
                  <p className="text-xs text-ink-subtle">
                    {d.deliveryNoteNoPrices}
                  </p>
                ) : null}
              </CardBody>
            </Card>

            {isInvoice && !draft ? (
              <Card>
                <CardHeader title={d.payments} />
                <CardBody>
                  {payments.length === 0 ? (
                    <p className="text-13 text-ink-muted">{d.noPayments}</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-line">
                      {payments.map((payment) => (
                        <li
                          key={payment.id}
                          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
                        >
                          <span className="flex min-w-0 flex-col">
                            <span
                              className={cn(
                                "text-sm text-ink",
                                payment.voidedAt && "line-through opacity-60",
                              )}
                            >
                              {f.day(payment.date)},{" "}
                              {t.common.paymentMethod[payment.method]}
                              {payment.amount < 0 ? `, ${d.repayment}` : ""}
                            </span>
                            <span className="text-xs text-ink-subtle">
                              {[payment.reference, payment.note]
                                .filter(Boolean)
                                .join(", ")}
                            </span>
                            {payment.voidedAt ? (
                              <span className="text-xs text-ink-subtle">
                                {t.common.voidedOn(
                                  f.dateTime(payment.voidedAt),
                                )}
                                {payment.voidReason
                                  ? `. ${d.voidReason(payment.voidReason)}`
                                  : ""}
                              </span>
                            ) : null}
                          </span>
                          <span className="flex items-center gap-2">
                            <span
                              className={cn(
                                payment.voidedAt && "line-through opacity-60",
                              )}
                            >
                              <Amount value={payment.amount} strong signed />
                            </span>
                            {payment.voidedAt === null ? (
                              <ActionButton
                                permission={MANAGE}
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setOpen({ kind: "void", payment })
                                }
                              >
                                {d.voidPayment}
                              </ActionButton>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
              </Card>
            ) : null}

            {document.reminders.length > 0 ? (
              <Card>
                <CardHeader title={d.reminders} />
                <CardBody>
                  <ul className="flex flex-col divide-y divide-line">
                    {document.reminders.map((entry) => (
                      <li
                        key={entry.level}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
                      >
                        <span className="flex min-w-0 flex-col">
                          <span className="text-sm font-medium text-ink">
                            {entry.title || d.reminderLevel(entry.level)},{" "}
                            {f.day(entry.date)}
                          </span>
                          <span className="text-xs text-ink-subtle">
                            {d.reminderOpen}: {f.money(entry.outstanding)},{" "}
                            {d.reminderFee}: {f.money(entry.fee)},{" "}
                            {d.reminderPayBy}: {f.day(entry.dueDate)}
                          </span>
                          <span className="text-xs text-ink-subtle">
                            {entry.sentAt
                              ? d.reminderSent(f.dateTime(entry.sentAt))
                              : d.reminderNotSent}
                          </span>
                        </span>
                        <Button
                          size="sm"
                          icon={<FileText />}
                          onClick={() =>
                            pdf.open(
                              `${title} ${d.reminderLevel(entry.level)}`,
                              () => api.billing.reminderPdf(id, entry.level),
                            )
                          }
                        >
                          {d.pdf}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            ) : null}

            {corrections.length > 0 ? (
              <Card>
                <CardHeader title={d.corrections} />
                <CardBody>
                  <LinkedDocuments rows={corrections} />
                </CardBody>
              </Card>
            ) : null}

            {followUps.length > 0 ? (
              <Card>
                <CardHeader title={d.followUps} />
                <CardBody>
                  <LinkedDocuments rows={followUps} />
                </CardBody>
              </Card>
            ) : null}

            {document.intro ||
            document.closing ||
            document.legalNotes.length > 0 ||
            document.paymentTermsText ||
            document.notes ? (
              <Card>
                <CardHeader title={d.texts} />
                <CardBody>
                  <dl className="flex flex-col gap-3">
                    {document.intro ? (
                      <Fact label={d.intro}>
                        <span className="whitespace-pre-line">
                          {document.intro}
                        </span>
                      </Fact>
                    ) : null}
                    {document.closing ? (
                      <Fact label={d.closing}>
                        <span className="whitespace-pre-line">
                          {document.closing}
                        </span>
                      </Fact>
                    ) : null}
                    {document.paymentTermsText ? (
                      <Fact label={d.paymentTerms}>
                        {document.paymentTermsText}
                      </Fact>
                    ) : null}
                    {document.legalNotes.length > 0 ? (
                      <Fact label={d.legalNotes}>
                        <ul className="flex flex-col gap-1">
                          {document.legalNotes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      </Fact>
                    ) : null}
                    {document.notes ? (
                      <Fact label={d.internalNote}>
                        <span className="whitespace-pre-line">
                          {document.notes}
                        </span>
                      </Fact>
                    ) : null}
                  </dl>
                </CardBody>
              </Card>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <Card>
              <CardHeader title={d.sectionParties} />
              <CardBody className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <h3 className="text-xs font-medium text-ink-subtle">
                    {d.buyer}
                  </h3>
                  <Party party={document.buyer} />
                  {document.contactId ? (
                    <Link
                      href={routes.billingContact(document.contactId)}
                      className="text-13 font-semibold text-link hover:underline"
                    >
                      {d.openContact}
                    </Link>
                  ) : null}
                  {document.customerId ? (
                    <Link
                      href={routes.customer(document.customerId)}
                      className="text-13 font-semibold text-link hover:underline"
                    >
                      {d.openCustomer}
                    </Link>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1 border-t border-line pt-3">
                  <h3 className="text-xs font-medium text-ink-subtle">
                    {d.seller}
                  </h3>
                  {document.seller ? (
                    <Party party={document.seller} />
                  ) : (
                    <p className="text-13 text-ink-muted">{d.sellerAtIssue}</p>
                  )}
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title={d.facts} />
              <CardBody>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 xl:grid-cols-1">
                  {document.issueDate ? (
                    <Fact label={d.issueDate}>{f.day(document.issueDate)}</Fact>
                  ) : null}
                  {document.serviceDate ? (
                    <Fact label={d.serviceDate}>
                      {f.day(document.serviceDate)}
                      {document.serviceTo
                        ? ` – ${f.day(document.serviceTo)}`
                        : ""}
                    </Fact>
                  ) : null}
                  {document.validUntil ? (
                    <Fact label={d.validUntil}>
                      {f.day(document.validUntil)}
                    </Fact>
                  ) : null}
                  {document.paymentTermDays !== null ? (
                    <Fact label={d.paymentTermDays}>
                      {document.paymentTermDays}
                    </Fact>
                  ) : null}
                  {document.reference ? (
                    <Fact label={d.reference}>{document.reference}</Fact>
                  ) : null}
                  <Fact label={d.taxTreatment}>
                    {t.common.taxTreatment[document.taxTreatment]}
                  </Fact>
                  <Fact label={d.documentLanguage}>
                    {t.common.documentLanguage[document.language]}
                  </Fact>
                  {document.vatIdCheck ? (
                    <Fact label={d.vatIdCheck}>
                      {d.vatIdCheckLine(
                        document.vatIdCheck.vatId,
                        d.vatIdCheckStatus[document.vatIdCheck.status],
                        f.dateTime(document.vatIdCheck.checkedAt),
                      )}
                    </Fact>
                  ) : null}
                  {!draft ? (
                    <Fact label={d.sentShort}>
                      {document.sentAt
                        ? d.sentAt(
                            f.dateTime(document.sentAt),
                            document.sentTo ?? "",
                          )
                        : d.notSent}
                    </Fact>
                  ) : null}
                  {document.sourceId ? (
                    <Fact label={d.madeFrom}>
                      <Link
                        href={routes.billingDocument(document.sourceId)}
                        className="font-semibold text-link hover:underline"
                      >
                        {document.sourceNumber ?? t.common.open}
                      </Link>
                    </Fact>
                  ) : null}
                  {document.quotationId ? (
                    <Fact label={d.fromQuotation}>
                      <Link
                        href={routes.quotation(document.quotationId)}
                        className="font-semibold text-link hover:underline"
                      >
                        {d.openQuotation}
                      </Link>
                    </Fact>
                  ) : null}
                  {document.bank ? (
                    <Fact label={d.bank}>
                      {document.bank.accountHolder}
                      <span className="block tabular">
                        {document.bank.iban}
                      </span>
                      <span className="block">
                        {[document.bank.bic, document.bank.bankName]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </Fact>
                  ) : null}
                </dl>
              </CardBody>
            </Card>

            {isInvoice ||
            document.kind === "cancellation" ||
            document.kind === "correction" ? (
              !draft ? (
                <Card>
                  <CardHeader title={d.xrechnung} />
                  <CardBody className="flex flex-col gap-2 text-13 text-ink-muted">
                    {document.eInvoice.zugferd ? <p>{d.zugferd}</p> : null}
                    {!document.eInvoice.zugferd &&
                    !document.eInvoice.xrechnung &&
                    xrechnungMissing.length === 0 ? (
                      <p>{d.noEInvoice}</p>
                    ) : null}
                    {!document.eInvoice.xrechnung &&
                    xrechnungMissing.length > 0 ? (
                      <div>
                        <p>{d.xrechnungMissing}</p>
                        <ul className="list-disc pl-4">
                          {xrechnungMissing.map((text) => (
                            <li key={text}>{text}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </CardBody>
                </Card>
              ) : null
            ) : null}

            {files.length > 0 ? (
              <Card>
                <CardHeader title={d.archive} />
                <CardBody>
                  <FileList
                    files={files}
                    load={(fileId) => api.billing.file(fileId)}
                  />
                </CardBody>
              </Card>
            ) : null}

            <HistoryLink entityType="document" id={id} />
          </div>
        </div>
      </PageBody>

      <BillingPdfDialog pdf={pdf} />

      <ConfirmDialog
        open={open?.kind === "issue"}
        onOpenChange={(next) => !next && close()}
        title={d.issueTitle(t.common.kind[document.kind])}
        description={d.issueText[writableKind]}
        confirmLabel={d.issueNow[writableKind]}
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          const text = confirmation.trim();
          const issued = await issue.mutateAsync(
            text ? { vatIdConfirmation: text } : {},
          );
          notify.success(
            d.issued(issued.document.number ?? t.common.kind[document.kind]),
            d.issuedText,
          );
        }}
        errorHelp={(error) =>
          hasErrorCode(error, "BILLING_DOCUMENT_INCOMPLETE") ? (
            <span className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href={routes.billingDocumentEdit(id)}>{d.edit}</Link>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link href={routes.settingsCompany}>{d.companySettings}</Link>
              </Button>
            </span>
          ) : null
        }
      >
        {document.taxTreatment === "intra_community" ? (
          <TextareaControl
            label={d.vatIdConfirmation}
            hint={d.vatIdConfirmationHint}
            optional
            rows={2}
            value={confirmation}
            onValue={setConfirmation}
            maxLength={BILLING_LIMITS.document.vatIdConfirmationMaxLength}
          />
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={open?.kind === "delete"}
        onOpenChange={(next) => !next && close()}
        title={d.deleteTitle}
        description={d.deleteText}
        confirmLabel={d.deleteConfirm}
        cancelLabel={t.common.notNow}
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync();
          notify.success(d.deleted);
          router.push(routes.billingDocuments);
        }}
      />

      <ConfirmDialog
        open={open?.kind === "status"}
        onOpenChange={(next) => !next && close()}
        title={
          open?.kind === "status" && open.status === "declined"
            ? d.declineTitle
            : d.acceptTitle
        }
        description={d.quoteStatusText}
        confirmLabel={
          open?.kind === "status" && open.status === "declined"
            ? d.decline
            : d.accept
        }
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          if (open?.kind !== "status") return;
          await quoteStatus.mutateAsync({ status: open.status });
          notify.success(open.status === "accepted" ? d.accepted : d.declined);
        }}
      />

      <ConfirmDialog
        open={open?.kind === "convert"}
        onOpenChange={(next) => !next && close()}
        title={d.convertTitle[open?.kind === "convert" ? open.to : "invoice"]}
        description={d.convertText}
        confirmLabel={
          open?.kind === "convert" && open.to === "delivery_note"
            ? d.makeDeliveryNote
            : d.makeInvoice
        }
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          if (open?.kind !== "convert") return;
          const made = await convert.mutateAsync({ to: open.to });
          notify.success(d.converted);
          router.push(routes.billingDocument(made.document.id));
        }}
      />

      <ConfirmDialog
        open={open?.kind === "reminder"}
        onOpenChange={(next) => !next && close()}
        title={d.reminderTitle}
        description={d.reminderText}
        confirmLabel={d.reminderConfirm}
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          await reminder.mutateAsync({ send: reminderSend });
          notify.success(d.reminderWritten);
        }}
      >
        <label className="flex items-center gap-2 text-sm text-ink">
          <Checkbox
            checked={reminderSend}
            onCheckedChange={(checked) => setReminderSend(checked === true)}
          />
          {d.reminderSend}
        </label>
      </ConfirmDialog>

      <ReasonDialog
        open={open?.kind === "cancel"}
        onOpenChange={(next) => !next && close()}
        title={d.cancelTitle(document.number ?? "")}
        description={d.cancelText}
        reasonLabel={d.cancelReason}
        confirmLabel={d.cancelConfirm}
        tone="danger"
        facts={[
          { label: t.common.gross, value: f.money(document.gross) },
          { label: d.paidSoFar, value: f.money(document.paidAmount) },
        ]}
        onConfirm={async (reason) => {
          const made = await cancel.mutateAsync({ reason });
          notify.success(d.cancelled(made.document.number ?? ""));
        }}
      />

      <ReasonDialog
        open={open?.kind === "void"}
        onOpenChange={(next) => !next && close()}
        title={
          open?.kind === "void"
            ? d.voidPaymentTitle(
                f.money(open.payment.amount),
                f.day(open.payment.date),
              )
            : ""
        }
        description={d.voidPaymentText}
        confirmLabel={d.voidPaymentConfirm}
        tone="danger"
        onConfirm={async (reason) => {
          if (open?.kind !== "void") return;
          await voidPayment.mutateAsync({ paymentId: open.payment.id, reason });
          notify.success(d.paymentVoided);
        }}
      />

      {open?.kind === "payment" ? (
        <PaymentDialog
          document={document}
          repayment={open.repayment}
          onClose={close}
        />
      ) : null}
      {open?.kind === "send" ? (
        <SendDialog document={document} onClose={close} />
      ) : null}
      {open?.kind === "correct" && correctable ? (
        <CorrectDialog
          document={document}
          correctable={correctable}
          onClose={close}
        />
      ) : null}
    </>
  );
}

/** One document of billing (40): what it says, what hangs on it, and what can be done with it. */
export function BillingDocumentView() {
  const { t } = useBilling();
  const { id } = useParams<{ id: Id }>();
  const document = useBillingDocument(id);
  if (document.data) return <DocumentPage result={document.data} />;
  return (
    <>
      <PageHeader
        title={t.documents.title}
        back={{
          href: routes.billingDocuments,
          label: t.documents.backToDocuments,
        }}
      />
      <PageBody>
        <RecordState query={document} />
      </PageBody>
    </>
  );
}
