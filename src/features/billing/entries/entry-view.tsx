"use client";

import { Ban, Banknote, Pencil, ReceiptText } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ActionButton } from "@/components/domain/permission";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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
  BILLING_LIMITS,
  BILLING_PAYMENT_METHODS,
  type BillingEntry,
  type BillingEntryPayment,
  type BillingFile,
  type BillingPaymentMethod,
} from "@/lib/api/types";
import { berlinDay } from "@/lib/format/dates";
import { routes } from "@/lib/routes";
import {
  DayControl,
  NumberControl,
  SelectControl,
  TextControl,
} from "../fields";
import {
  Amount,
  EntryStateBadge,
  FileList,
  HistoryLink,
  ReadOnlyNote,
  ReasonDialog,
  RecordState,
} from "../parts";
import { parseBillingCents } from "../rules";
import { useBilling } from "../use-billing";
import { useEntryCategories } from "./category";
import {
  useBillingEntry,
  useRecordEntryPayment,
  useVoidBillingEntry,
  useVoidEntryPayment,
} from "./queries";

// The page of one expense or income (billing.md, sections 5 and 6). Every
// figure is the API's answer: the lines, the totals, what is paid and
// open, and when the input VAT counts. Nothing is worked out here.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// --- What the entry says --------------------------------------------------------------

function EntryFacts({ entry }: { entry: BillingEntry }) {
  const { t, f } = useBilling();
  const e = t.entries;
  const categories = useEntryCategories();
  return (
    <Card aria-label={e.factsTitle}>
      <CardHeader title={e.factsTitle} />
      <CardBody className="flex flex-col gap-5">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label={e.party} className="sm:col-span-2 lg:col-span-1">
            {entry.partyName}
            {entry.contactId ? (
              <Link
                href={routes.billingContact(entry.contactId)}
                className="block text-13 font-medium text-link underline-offset-2 hover:underline"
              >
                {e.openContact}
              </Link>
            ) : null}
          </Fact>
          <Fact label={t.common.country}>{entry.partyCountry}</Fact>
          <Fact label={e.partyVatId}>
            {entry.partyVatId ? (
              <span className="tabular">{entry.partyVatId}</span>
            ) : (
              "—"
            )}
          </Fact>
          <Fact label={e.date}>{f.day(entry.date)}</Fact>
          <Fact label={e.number}>
            {entry.number ? (
              <span className="tabular">{entry.number}</span>
            ) : (
              "—"
            )}
          </Fact>
          <Fact label={t.common.type}>
            {t.common.entryType[entry.type] ?? entry.type}
          </Fact>
          <Fact label={e.category}>{categories.name(entry.category)}</Fact>
          <Fact label={e.taxTreatment}>
            {t.common.entryTaxTreatment[entry.taxTreatment] ??
              entry.taxTreatment}
          </Fact>
          <Fact
            label={e.descriptionLabel}
            className="sm:col-span-2 lg:col-span-3"
          >
            {entry.description}
          </Fact>
          {entry.notes ? (
            <Fact label={e.notes} className="sm:col-span-2 lg:col-span-3">
              <span className="whitespace-pre-line">{entry.notes}</span>
            </Fact>
          ) : null}
        </dl>

        <div className="overflow-x-auto">
          <table className="w-full min-w-80 text-13">
            <caption className="sr-only">{e.linesCaption}</caption>
            <thead>
              <tr className="border-b border-line text-xs text-ink-subtle">
                <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                  {t.common.rate}
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  {t.common.net}
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">
                  {t.common.vat}
                </th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">
                  {t.common.gross}
                </th>
              </tr>
            </thead>
            <tbody>
              {entry.lines.map((line, index) => (
                <tr key={index} className="border-b border-line">
                  <td className="py-1.5 pr-3 tabular">
                    {f.rate(line.vatRate)}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={line.net} signed />
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <Amount value={line.vat} signed />
                  </td>
                  <td className="py-1.5 pl-3 text-right">
                    <Amount value={line.gross} signed />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className="py-2 pr-3 text-left font-semibold">
                  {t.common.total}
                </th>
                <td className="px-3 py-2 text-right">
                  <Amount value={entry.net} strong signed />
                </td>
                <td className="px-3 py-2 text-right">
                  <Amount value={entry.vat} strong signed />
                </td>
                <td className="py-2 pl-3 text-right">
                  <Amount value={entry.gross} strong signed />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <dl className="grid gap-x-6 gap-y-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-3">
          {entry.taxTreatment === "import" ? (
            <Fact label={e.importVat}>
              <Amount value={entry.importVat} />
            </Fact>
          ) : null}
          <Fact label={e.createdAt}>{f.dateTime(entry.createdAt)}</Fact>
          <Fact label={e.updatedAt}>{f.dateTime(entry.updatedAt)}</Fact>
        </dl>
      </CardBody>
    </Card>
  );
}

/** When the input VAT counts, in the words of `inputVat.basis`. */
function InputVatCard({ entry }: { entry: BillingEntry }) {
  const { t, f } = useBilling();
  const e = t.entries;
  const { basis, countsOn, amount } = entry.inputVat;
  const sentence = e.inputVat[basis];
  return (
    <Card aria-label={e.inputVatTitle}>
      <CardHeader title={e.inputVatTitle} />
      <CardBody className="flex flex-col gap-4">
        <p className="text-sm text-ink">
          {sentence
            ? sentence(f.money(amount), countsOn ? f.day(countsOn) : null)
            : t.common.unknown}
        </p>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label={e.goodsReceivedOn}>{f.day(entry.goodsReceivedOn)}</Fact>
          <Fact label={e.invoiceReceivedOn}>
            {f.day(entry.invoiceReceivedOn)}
          </Fact>
          <Fact label={e.validInvoice}>
            {entry.validInvoice ? t.common.yes : t.common.no}
          </Fact>
          <Fact label={e.supplierCashAccounting}>
            {entry.supplierCashAccounting ? t.common.yes : t.common.no}
          </Fact>
        </dl>
      </CardBody>
    </Card>
  );
}

// --- Payments -------------------------------------------------------------------------

interface PaymentDraft {
  amount: string;
  date: string;
  method: BillingPaymentMethod;
  reference: string;
}

function PaymentsCard({ entry }: { entry: BillingEntry }) {
  const { t, f } = useBilling();
  const e = t.entries;
  const record = useRecordEntryPayment();
  const voidPayment = useVoidEntryPayment();
  const [draft, setDraft] = useState<PaymentDraft | null>(null);
  const [voiding, setVoiding] = useState<BillingEntryPayment | null>(null);
  const live = entry.state !== "void";

  const cents = draft
    ? parseBillingCents(draft.amount, { negative: true })
    : null;
  const amountValid =
    cents !== null &&
    cents !== 0 &&
    Math.abs(cents) <= BILLING_LIMITS.amountMax;
  const change = (patch: Partial<PaymentDraft>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));

  return (
    <Card aria-label={e.paymentsTitle}>
      <CardHeader
        title={e.paymentsTitle}
        actions={
          live ? (
            <ActionButton
              permission="billing.manage"
              size="sm"
              icon={<Banknote />}
              onClick={() =>
                // The open amount and today, as the API answered and the
                // calendar says: the admin changes what differs.
                setDraft({
                  amount: f.moneyInput(entry.outstanding),
                  date: berlinDay(),
                  method: "bank_transfer",
                  reference: "",
                })
              }
            >
              {e.recordPayment}
            </ActionButton>
          ) : null
        }
      />
      <CardBody className="flex flex-col gap-4">
        <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
          <Fact label={t.common.gross}>
            <Amount value={entry.gross} signed />
          </Fact>
          <Fact label={e.paidAmount}>
            <Amount value={entry.paidAmount} signed />
          </Fact>
          <Fact label={e.outstanding}>
            <Amount value={entry.outstanding} strong signed />
          </Fact>
        </dl>
        {entry.payments.length === 0 ? (
          <p className="text-13 text-ink-muted">{e.noPayments}</p>
        ) : (
          <ul
            aria-label={e.paymentsCaption}
            className="flex flex-col divide-y divide-line border-t border-line"
          >
            {entry.payments.map((payment) => {
              const voided = payment.voidedAt !== null;
              return (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-13 text-ink">
                      <span className="tabular">{f.day(payment.date)}</span>
                      <span className="text-ink-muted">
                        {t.common.paymentMethod[payment.method] ??
                          payment.method}
                      </span>
                      {voided ? <Badge>{t.common.voided}</Badge> : null}
                    </span>
                    {payment.reference ? (
                      <span className="truncate text-xs text-ink-subtle">
                        {payment.reference}
                      </span>
                    ) : null}
                    {voided && payment.voidReason ? (
                      <span className="text-xs text-ink-subtle">
                        {e.voidedBecause(payment.voidReason)}
                      </span>
                    ) : null}
                  </div>
                  <Amount
                    value={payment.amount}
                    signed={!voided}
                    className={
                      voided ? "text-ink-subtle line-through" : undefined
                    }
                  />
                  {live && !voided ? (
                    <ActionButton
                      permission="billing.manage"
                      size="sm"
                      variant="ghost"
                      aria-label={e.voidPaymentLabel(
                        f.money(payment.amount),
                        f.day(payment.date),
                      )}
                      onClick={() => setVoiding(payment)}
                    >
                      {e.voidPayment}
                    </ActionButton>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>

      <ConfirmDialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) setDraft(null);
        }}
        title={e.recordTitle}
        description={e.recordDescription[entry.type]}
        confirmLabel={e.recordPayment}
        cancelLabel={t.common.notNow}
        canConfirm={amountValid && draft !== null && DAY.test(draft.date)}
        onConfirm={async () => {
          if (!draft || cents === null) return;
          await record.mutateAsync({
            id: entry.id,
            input: {
              amount: cents,
              date: draft.date,
              method: draft.method,
              reference: draft.reference.trim() || undefined,
            },
          });
          notify.success(e.recorded);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberControl
            label={e.recordAmount}
            value={draft?.amount ?? ""}
            onValue={(amount) => change({ amount })}
            error={
              draft && draft.amount.trim() !== "" && !amountValid
                ? e.recordAmountInvalid
                : null
            }
            required
          />
          <DayControl
            label={e.recordDate}
            value={draft?.date ?? ""}
            onValue={(date) => change({ date })}
            required
          />
          <SelectControl
            label={e.recordMethod}
            value={draft?.method ?? "bank_transfer"}
            onValue={(method) => change({ method })}
            options={BILLING_PAYMENT_METHODS.map((method) => ({
              value: method,
              label: t.common.paymentMethod[method],
            }))}
          />
          <TextControl
            label={e.recordReference}
            value={draft?.reference ?? ""}
            onValue={(reference) => change({ reference })}
            maxLength={BILLING_LIMITS.entry.paymentReferenceMaxLength}
            optional
          />
        </div>
      </ConfirmDialog>

      <ReasonDialog
        open={voiding !== null}
        onOpenChange={(open) => {
          if (!open) setVoiding(null);
        }}
        title={
          voiding
            ? e.voidPaymentTitle(f.money(voiding.amount), f.day(voiding.date))
            : e.voidPayment
        }
        description={e.voidPaymentDescription}
        confirmLabel={e.voidPaymentConfirm}
        tone="danger"
        onConfirm={async (reason) => {
          if (!voiding) return;
          await voidPayment.mutateAsync({
            id: entry.id,
            paymentId: voiding.id,
            reason,
          });
          notify.success(e.paymentVoided);
        }}
      />
    </Card>
  );
}

// --- The page ---------------------------------------------------------------------------

function EntryPage({
  entry,
  files,
}: {
  entry: BillingEntry;
  files: BillingFile[];
}) {
  const { t, f, manage } = useBilling();
  const e = t.entries;
  const voidEntry = useVoidBillingEntry();
  const [voiding, setVoiding] = useState(false);
  const live = entry.state !== "void";

  return (
    <>
      <PageHeader
        back={{ href: routes.billingEntries, label: e.backToList }}
        title={entry.partyName}
        badges={
          <>
            <EntryStateBadge state={entry.state} />
            <span className="text-13 text-ink-muted">
              {t.common.entryType[entry.type] ?? entry.type}
            </span>
          </>
        }
        actions={
          live ? (
            <>
              <ActionButton
                permission="billing.manage"
                variant="danger-outline"
                icon={<Ban />}
                onClick={() => setVoiding(true)}
              >
                {e.voidEntry}
              </ActionButton>
              {manage ? (
                <Button asChild>
                  <Link href={routes.billingEntryEdit(entry.id)}>
                    <Pencil />
                    {e.edit}
                  </Link>
                </Button>
              ) : (
                <ActionButton permission="billing.manage" icon={<Pencil />}>
                  {e.edit}
                </ActionButton>
              )}
            </>
          ) : null
        }
      />
      <PageBody>
        <ReadOnlyNote />
        {!live ? (
          <Alert tone="warning" title={e.voidSince(f.dateTime(entry.voidedAt))}>
            {entry.voidReason ? e.voidedBecause(entry.voidReason) : null}
          </Alert>
        ) : null}
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <EntryFacts entry={entry} />
            <PaymentsCard entry={entry} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {entry.type === "expense" ? <InputVatCard entry={entry} /> : null}
            <Card aria-label={e.filesTitle}>
              <CardHeader title={e.filesTitle} />
              <CardBody>
                <FileList files={files} load={(id) => api.billing.file(id)} />
              </CardBody>
            </Card>
            <HistoryLink entityType="entry" id={entry.id} />
          </div>
        </div>
      </PageBody>

      <ReasonDialog
        open={voiding}
        onOpenChange={setVoiding}
        title={e.voidTitle}
        description={e.voidDescription}
        facts={[
          { label: e.party, value: entry.partyName },
          { label: e.date, value: f.day(entry.date) },
          { label: t.common.gross, value: f.money(entry.gross), strong: true },
        ]}
        confirmLabel={e.voidConfirm}
        tone="danger"
        onConfirm={async (reason) => {
          await voidEntry.mutateAsync({ id: entry.id, reason });
          notify.success(e.voided);
        }}
      />
    </>
  );
}

/** One expense or income: its figures, its payments, its receipts. */
export function BillingEntryView() {
  const { id } = useParams<{ id: string }>();
  const { t } = useBilling();
  const e = t.entries;
  const query = useBillingEntry(id);

  if (!query.data) {
    return (
      <>
        <PageHeader
          title={e.factsTitle}
          back={{ href: routes.billingEntries, label: e.backToList }}
        />
        <div className={gutter}>
          {hasErrorCode(query.error, "BILLING_ENTRY_NOT_FOUND") ? (
            <EmptyState icon={<ReceiptText />} title={e.notFoundTitle}>
              {e.notFoundText}
            </EmptyState>
          ) : (
            <RecordState query={query} />
          )}
        </div>
      </>
    );
  }
  return <EntryPage entry={query.data.entry} files={query.data.files} />;
}
