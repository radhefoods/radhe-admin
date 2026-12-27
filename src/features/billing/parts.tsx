"use client";

import { useMutation, type UseQueryResult } from "@tanstack/react-query";
import { Download, ExternalLink, FileText, History } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ConfirmDialog,
  type ConfirmDialogProps,
} from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert } from "@/components/ui/surface";
import { saveFile, type ApiFile } from "@/lib/api/files";
import type {
  BillingDocumentStatus,
  BillingEntryState,
  BillingFile,
  BillingPaymentFeesVat,
  BillingPaymentState,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import type { Tone } from "@/lib/status";
import { auditHref } from "./audit/links";
import { useBilling } from "./use-billing";

// The small parts every page of Billing & Accounting shares. Each takes its
// words and its formats from `useBilling()`, so it reads German or English
// with the rest of the area.

// --- Amounts ------------------------------------------------------------------

/** Whole cents of the API, written as the language writes money. Nothing is worked out. */
export function Amount({
  value,
  className,
  strong = false,
  signed = false,
}: {
  value: number | null | undefined;
  className?: string;
  strong?: boolean;
  /** A negative amount (a correction, a repayment) in the tone of a warning. */
  signed?: boolean;
}) {
  const { f } = useBilling();
  return (
    <span
      className={cn(
        "whitespace-nowrap tabular",
        strong && "font-semibold text-ink",
        signed && typeof value === "number" && value < 0 && "text-danger-fg",
        className,
      )}
    >
      {f.money(value)}
    </span>
  );
}

/**
 * The VAT on the fees of the payment provider under § 13b (rule 11, since
 * 2026-12-26): what is owed and what is deducted, as the API answered
 * them, with the note that the two cancel out. Nothing is worked out
 * here. Nothing shows while the fee is treated without VAT, or where the
 * answer has no such figures (a return that was filed before).
 */
export function PaymentFeesVat({
  figures,
  className,
}: {
  figures: BillingPaymentFeesVat | null | undefined;
  className?: string;
}) {
  const { t, f } = useBilling();
  const c = t.common.feesVat;
  if (!figures || figures.treatment !== "reverse_charge") return null;
  return (
    <div
      className={cn(
        "glass-inset flex flex-col gap-0.5 rounded-lg px-3 py-2",
        className,
      )}
    >
      <p className="text-13 text-ink">
        <span className="font-semibold">
          {c.line(f.money(figures.vatOwed), f.money(figures.inputVat))}
        </span>{" "}
        <span className="text-ink-muted">
          ({c.base(f.money(figures.base), f.rate(figures.vatRate))})
        </span>
      </p>
      <p className="text-13 text-ink-subtle">{c.note}</p>
    </div>
  );
}

// --- States -------------------------------------------------------------------

const DOCUMENT_STATUS_TONE: Record<BillingDocumentStatus, Tone> = {
  draft: "neutral",
  issued: "planned",
  accepted: "success",
  declined: "danger",
};

const PAYMENT_TONE: Record<BillingPaymentState, Tone> = {
  open: "attention",
  partial: "moving",
  paid: "success",
  refund_due: "danger",
  cancelled: "neutral",
};

const ENTRY_STATE_TONE: Record<BillingEntryState, Tone> = {
  open: "attention",
  paid: "success",
  void: "neutral",
};

export function DocumentStatusBadge({
  status,
}: {
  status: BillingDocumentStatus;
}) {
  const { t } = useBilling();
  return (
    <Badge tone={DOCUMENT_STATUS_TONE[status] ?? "neutral"}>
      {t.common.documentStatus[status] ?? status}
    </Badge>
  );
}

/** `payment` of an issued invoice, and `overdue` next to it. Nothing for other documents. */
export function PaymentBadges({
  payment,
  overdue,
}: {
  payment: BillingPaymentState | null;
  overdue: boolean;
}) {
  const { t } = useBilling();
  if (payment === null && !overdue) return null;
  return (
    <>
      {payment !== null ? (
        <Badge tone={PAYMENT_TONE[payment] ?? "neutral"}>
          {t.common.payment[payment] ?? payment}
        </Badge>
      ) : null}
      {overdue ? <Badge tone="danger">{t.common.overdue}</Badge> : null}
    </>
  );
}

export function EntryStateBadge({ state }: { state: BillingEntryState }) {
  const { t } = useBilling();
  return (
    <Badge tone={ENTRY_STATE_TONE[state] ?? "neutral"}>
      {t.common.entryState[state] ?? state}
    </Badge>
  );
}

// --- Loading one record ---------------------------------------------------------

/**
 * What a page shows while its record loads or after the load failed; `null`
 * once the record is there.
 */
export function RecordState({
  query,
}: {
  query: Pick<
    UseQueryResult<unknown>,
    "isPending" | "isError" | "error" | "refetch"
  >;
}) {
  const { t, describe } = useBilling();
  if (query.isPending) {
    return <LoadingBlock label={t.common.loading} />;
  }
  if (query.isError) {
    const notice = describe(query.error);
    return (
      <Alert
        tone="danger"
        title={t.common.loadFailed}
        actions={
          <Button size="sm" variant="secondary" onClick={() => query.refetch()}>
            {t.common.tryAgain}
          </Button>
        }
      >
        <p>{notice.message}</p>
        {notice.technical ? (
          <p className="mt-1 text-xs break-words">{notice.technical}</p>
        ) : null}
      </Alert>
    );
  }
  return null;
}

/** Said once on a page to a role that may read and not change. */
export function ReadOnlyNote() {
  const { t, manage } = useBilling();
  if (manage) return null;
  return <Alert tone="info">{t.common.readOnly}</Alert>;
}

/** The way from a record to what the audit log holds about it. */
export function HistoryLink({
  entityType,
  id,
}: {
  /** As the API writes it into the log: `document`, `entry`, `contact`. */
  entityType: string;
  id: string;
}) {
  const { t } = useBilling();
  return (
    <Link
      href={auditHref(entityType, id)}
      className="inline-flex items-center gap-1.5 self-start text-13 font-semibold text-link hover:underline"
    >
      <History aria-hidden="true" className="size-4" />
      {t.common.history}
    </Link>
  );
}

// --- A confirmation that asks for a reason ----------------------------------------

export interface ReasonDialogProps extends Omit<
  ConfirmDialogProps,
  "onConfirm" | "children" | "canConfirm"
> {
  /** The label of the field; "Reason" when left out. */
  reasonLabel?: string;
  reasonHint?: string;
  /** The API's limit: 500 characters for every reason of billing. */
  maxLength?: number;
  /** More fields above the reason. */
  children?: ReactNode;
  /** `false` while those fields are not valid. */
  canConfirm?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
}

/**
 * A void, a cancellation, a period opened again: the API keeps the reason
 * with the change, so the dialog does not go on without one.
 */
export function ReasonDialog({
  reasonLabel,
  reasonHint,
  maxLength = 500,
  children,
  canConfirm = true,
  onConfirm,
  open,
  onOpenChange,
  ...dialog
}: ReasonDialogProps) {
  const { t } = useBilling();
  const [reason, setReason] = useState("");
  const id = useId();
  const trimmed = reason.trim();

  return (
    <ConfirmDialog
      {...dialog}
      open={open}
      onOpenChange={(next) => {
        if (!next) setReason("");
        onOpenChange(next);
      }}
      cancelLabel={dialog.cancelLabel ?? t.common.notNow}
      canConfirm={canConfirm && trimmed !== "" && trimmed.length <= maxLength}
      onConfirm={async () => {
        await onConfirm(trimmed);
        setReason("");
      }}
    >
      {children}
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-13 font-medium text-ink">
          {reasonLabel ?? t.common.reason}
        </label>
        <Textarea
          id={id}
          rows={2}
          value={reason}
          maxLength={maxLength}
          aria-describedby={`${id}-hint`}
          onChange={(event) => setReason(event.target.value)}
        />
        <p id={`${id}-hint`} className="text-xs text-ink-subtle">
          {reasonHint ?? t.common.reasonHint}
        </p>
      </div>
    </ConfirmDialog>
  );
}

// --- Files -------------------------------------------------------------------------

/**
 * Fetches a file of the API with the session and hands it to the browser
 * under the name the API gave it. A failure is said in the language of the
 * area.
 */
export function useBillingDownload() {
  const { fail } = useBilling();
  const download = useMutation({
    mutationFn: async (input: {
      load: () => Promise<ApiFile>;
      fallbackName: string;
    }) => {
      saveFile(await input.load(), input.fallbackName);
    },
    onError: (error) => fail(error),
    meta: { silent: true },
  });
  return {
    save: (load: () => Promise<ApiFile>, fallbackName: string) =>
      download.mutate({ load, fallbackName }),
    pending: download.isPending,
  };
}

export interface BillingPdf {
  /** The PDF as a local address while the viewer is open. */
  url: string | null;
  title: string;
  open: (title: string, load: () => Promise<Blob>) => void;
  close: () => void;
  loading: boolean;
}

/** A PDF of the API in a viewer inside the page (a document, a reminder). */
export function useBillingPdf(): BillingPdf {
  const { fail } = useBilling();
  const [shown, setShown] = useState<{ url: string; title: string } | null>(
    null,
  );
  // Whether the page that asked for the file is still there when it arrives.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const fetchPdf = useMutation({
    mutationFn: async (input: {
      title: string;
      load: () => Promise<Blob>;
    }) => ({
      title: input.title,
      url: URL.createObjectURL(await input.load()),
    }),
    onSuccess: (created) => {
      if (mounted.current) setShown(created);
      else URL.revokeObjectURL(created.url);
    },
    onError: (error) => fail(error),
    meta: { silent: true },
  });
  const url = shown?.url ?? null;
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return {
    url,
    title: shown?.title ?? "",
    open: (title, load) => fetchPdf.mutate({ title, load }),
    close: () => setShown(null),
    loading: fetchPdf.isPending,
  };
}

/** The viewer of `useBillingPdf`: the PDF in the page, a way out to a tab, a download. */
export function BillingPdfDialog({ pdf }: { pdf: BillingPdf }) {
  const { t } = useBilling();
  return (
    <Dialog
      open={pdf.url !== null}
      onOpenChange={(open) => !open && pdf.close()}
    >
      <DialogContent
        size="xl"
        className="h-[calc(100dvh-2rem)] sm:h-[calc(100dvh-4rem)]"
      >
        <DialogHeader title={pdf.title} />
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pt-3 pb-5 sm:px-6">
          {pdf.url ? (
            <iframe
              title={t.common.pdfOf(pdf.title)}
              src={pdf.url}
              className="min-h-0 flex-1 rounded-md border border-line bg-sunken"
            />
          ) : null}
          {pdf.url ? (
            <div className="flex flex-wrap justify-end gap-2">
              {/* Phones and some browsers show no PDF inside a page. */}
              <Button asChild variant="ghost">
                <a href={pdf.url} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  {t.common.openInNewTab}
                </a>
              </Button>
              <Button asChild>
                <a href={pdf.url} download={`${pdf.title}.pdf`}>
                  <Download />
                  {t.common.download}
                </a>
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The files of the archive that belong to a record, each with its download. */
export function FileList({
  files,
  load,
  onRemove,
  className,
}: {
  files: BillingFile[];
  /** `api.billing.file`. */
  load: (id: string) => Promise<ApiFile>;
  /** Shown as "Remove" next to a file (a receipt not yet saved with an entry). */
  onRemove?: (file: BillingFile) => void;
  className?: string;
}) {
  const { t, f } = useBilling();
  const download = useBillingDownload();
  if (files.length === 0) {
    return <p className="text-13 text-ink-muted">{t.common.noFiles}</p>;
  }
  return (
    <ul className={cn("flex flex-col divide-y divide-line", className)}>
      {files.map((file) => (
        <li
          key={file.id}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
        >
          <FileText
            aria-hidden="true"
            className="size-4 shrink-0 text-ink-subtle"
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-13 font-medium text-ink">
              {file.name}
            </span>
            <span className="text-xs text-ink-subtle">
              {f.fileSize(file.size)}
              {", "}
              {t.common.retainUntil(f.day(file.retainUntil))}
            </span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            icon={<Download />}
            disabled={download.pending}
            onClick={() => download.save(() => load(file.id), file.name)}
          >
            {t.common.download}
          </Button>
          {onRemove ? (
            <Button size="sm" variant="ghost" onClick={() => onRemove(file)}>
              {t.common.remove}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
