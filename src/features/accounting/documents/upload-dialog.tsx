"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { FileText, FileUp, Upload, X } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { Field, useControlProps } from "@/components/form/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { Alert } from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode, isApiError } from "@/lib/api/errors";
import { invalidation, queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_DOCUMENT_KINDS,
  ACCOUNTING_DOCUMENT_UPLOAD,
  type AccountingDocument,
  type AccountingDocumentKind,
  type AccountingDocumentMimeType,
  type AccountingDocumentSection,
  type AccountingExtractionMethod,
} from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { AccountingAction } from "../shared/access";
import { fileSize } from "../shared/format";
import { ChangeError } from "../shared/parts";
import { DOCUMENT_KIND_LABEL } from "./document-list";

// Uploading documents (38, section 5). The person chooses the category
// first, then up to 20 files. What the API would refuse for its size or its
// type is said before anything is sent. An upload is taken whole or not at
// all; afterwards every file is listed as the API answered it, with the way
// to its review screen.

// --- Where a document is filed ------------------------------------------------

/** The category, subcategory and campaign of a new document; empty while not chosen. */
export interface Filing {
  categoryId: string;
  subcategoryId: string;
  campaignId: string;
}

export const EMPTY_FILING: Filing = {
  categoryId: "",
  subcategoryId: "",
  campaignId: "",
};

/** A select inside a `Field`, held by the screen and not by a form. */
export function Choice({
  value,
  onChange,
  disabled = false,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const control = useControlProps();
  return (
    <Select
      {...control}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </Select>
  );
}

/**
 * The fields that file a new document: the category (only the active ones
 * the API lists, and with a section only those that show there), its
 * subcategory where it has some, and a campaign for marketing spending.
 * The names are data; nothing here is fixed in the panel.
 */
export function FilingFields({
  section,
  value,
  onChange,
  disabled = false,
  error = null,
}: {
  section?: AccountingDocumentSection;
  value: Filing;
  onChange: (next: Filing) => void;
  disabled?: boolean;
  /** Said under the category: "Choose a category." */
  error?: string | null;
}) {
  const categories = useQuery({
    queryKey: queryKeys.accounting.part("document-categories", {
      activeOnly: true,
    }),
    queryFn: ({ signal }) =>
      api.accounting.categories.list({ activeOnly: true }, signal),
  });
  const choices = (categories.data?.items ?? []).filter(
    (category) =>
      category.active && (!section || category.sections.includes(section)),
  );
  const chosen = choices.find((category) => category.id === value.categoryId);
  const subcategories = (chosen?.subcategories ?? []).filter(
    (subcategory) => subcategory.active,
  );
  // Spending is assigned to a campaign on the document (section 8).
  const marketing = chosen?.classification === "marketing_expense";
  const campaigns = useQuery({
    queryKey: queryKeys.accounting.part("document-campaigns", {}),
    queryFn: ({ signal }) => api.accounting.marketing.campaigns({}, signal),
    enabled: marketing,
  });

  if (categories.data === undefined) {
    if (categories.error) {
      return (
        <Alert
          tone="danger"
          title="The categories could not be loaded"
          className="sm:col-span-2"
          actions={
            <Button onClick={() => void categories.refetch()}>Try again</Button>
          }
        >
          {describeError(categories.error).message}
        </Alert>
      );
    }
    return (
      <Field label="Category" required>
        <Choice value="" onChange={() => undefined} disabled>
          <option value="">Loading the categories…</option>
        </Choice>
      </Field>
    );
  }

  if (choices.length === 0) {
    return (
      <Alert
        tone="warning"
        title="There is no category to file it under"
        className="sm:col-span-2"
      >
        {section
          ? "No active category belongs to this section. "
          : "No category is active. "}
        Create or activate one in{" "}
        <Link href={routes.accountingSettings}>Accounting Settings</Link>.
      </Alert>
    );
  }

  return (
    <>
      <Field
        label="Category"
        required
        error={error}
        hint={chosen?.description ?? undefined}
      >
        <Choice
          value={value.categoryId}
          disabled={disabled}
          onChange={(categoryId) =>
            // A subcategory and a campaign belong to the category they were chosen under.
            onChange({ categoryId, subcategoryId: "", campaignId: "" })
          }
        >
          <option value="">Choose a category</option>
          {choices.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </Choice>
      </Field>
      {subcategories.length > 0 ? (
        <Field label="Subcategory" optional>
          <Choice
            value={value.subcategoryId}
            disabled={disabled}
            onChange={(subcategoryId) => onChange({ ...value, subcategoryId })}
          >
            <option value="">No subcategory</option>
            {subcategories.map((subcategory) => (
              <option key={subcategory.id} value={subcategory.id}>
                {subcategory.name}
              </option>
            ))}
          </Choice>
        </Field>
      ) : null}
      {marketing ? (
        <Field
          label="Campaign"
          optional
          hint={
            campaigns.error
              ? "The campaigns could not be loaded. The campaign can be set on the review screen."
              : "The spending counts for the campaign it is assigned to."
          }
        >
          <Choice
            value={value.campaignId}
            disabled={disabled || campaigns.data === undefined}
            onChange={(campaignId) => onChange({ ...value, campaignId })}
          >
            <option value="">
              {campaigns.isPending ? "Loading the campaigns…" : "No campaign"}
            </option>
            {(campaigns.data?.items ?? []).map((campaign) => (
              <option key={campaign.id} value={campaign.id}>
                {campaign.name}
              </option>
            ))}
          </Choice>
        </Field>
      ) : null}
    </>
  );
}

// --- What an upload takes -----------------------------------------------------

const UPLOAD = ACCOUNTING_DOCUMENT_UPLOAD;

const TYPE_NAME: Record<AccountingDocumentMimeType, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "application/xml": "XML (XRechnung)",
};

const TYPE_EXTENSIONS: Record<AccountingDocumentMimeType, readonly string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "application/xml": [".xml"],
};

const ACCEPTED_NAMES = UPLOAD.mimeTypes
  .map((type) => TYPE_NAME[type])
  .join(", ");

const ACCEPT = [
  ...UPLOAD.mimeTypes,
  "text/xml",
  ...UPLOAD.mimeTypes.flatMap((type) => TYPE_EXTENSIONS[type]),
].join(",");

/**
 * Whether a file can be one the API takes. The API tells by the first
 * bytes of the file; the browser only knows the type it claims and its
 * name, so only a file that is neither by type nor by name is turned away.
 */
function looksAccepted(file: File): boolean {
  const type = file.type.toLowerCase();
  if ((UPLOAD.mimeTypes as readonly string[]).includes(type)) return true;
  if (type === "text/xml") return true;
  const name = file.name.toLowerCase();
  return UPLOAD.mimeTypes.some((accepted) =>
    TYPE_EXTENSIONS[accepted].some((extension) => name.endsWith(extension)),
  );
}

/** Why a file is not sent, or `null` when nothing stands against it. */
function refusalOf(file: File): string | null {
  if (!looksAccepted(file)) return `Not one of ${ACCEPTED_NAMES}.`;
  if (file.size === 0) return "The file is empty.";
  if (file.size > UPLOAD.maxBytes) {
    return `${fileSize(file.size)}: a file may have ${fileSize(UPLOAD.maxBytes)} at most.`;
  }
  return null;
}

interface Refused {
  name: string;
  reason: string;
}

const sameFile = (one: File, other: File) =>
  one.name === other.name &&
  one.size === other.size &&
  one.lastModified === other.lastModified;

/** `400 ACCOUNTING_DOCUMENT_FILE_INVALID`: the file the API names, if it names one. */
function refusedFileOf(error: unknown): string | null {
  if (!hasErrorCode(error, "ACCOUNTING_DOCUMENT_FILE_INVALID")) return null;
  const details: unknown = error.details;
  if (typeof details !== "object" || details === null) return null;
  const file = (details as { file?: unknown }).file;
  return typeof file === "string" && file !== "" ? file : null;
}

function UploadError({ error }: { error: unknown }) {
  if (!error) return null;
  if (hasErrorCode(error, "FILE_TOO_LARGE")) {
    return (
      <Alert tone="danger" title="Nothing was uploaded">
        A file is larger than {fileSize(UPLOAD.maxBytes)}. Take it out of the
        list and upload again.
      </Alert>
    );
  }
  if (hasErrorCode(error, "ACCOUNTING_DOCUMENT_FILE_INVALID")) {
    const name = refusedFileOf(error);
    return (
      <Alert tone="danger" title="Nothing was uploaded">
        {name ? `“${name}” is` : "One of the files is"} none of {ACCEPTED_NAMES}{" "}
        by its content. Take it out of the list and upload again.
      </Alert>
    );
  }
  // Refused by the API: an upload is taken whole or not at all.
  const refusedWhole =
    isApiError(error) && error.status >= 400 && error.status < 500;
  return (
    <div className="flex flex-col gap-1.5">
      <ChangeError error={error} />
      {refusedWhole ? (
        <p className="text-13 text-ink-muted">
          An upload is taken whole or not at all: no file was stored.
        </p>
      ) : null}
    </div>
  );
}

function FilePicker({
  disabled,
  full,
  onFiles,
}: {
  disabled: boolean;
  /** The upload holds as many files as one upload takes. */
  full: boolean;
  onFiles: (files: File[]) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const closed = disabled || full;

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    if (!closed) onFiles(Array.from(event.dataTransfer.files));
  }

  return (
    <div
      onDragEnter={(event) => {
        event.preventDefault();
        if (!closed) setOver(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = closed ? "none" : "copy";
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn(
        "flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors",
        over ? "border-accent bg-accent-soft" : "border-line-strong",
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-full bg-accent-soft text-accent-text"
      >
        <FileUp className="size-5" />
      </span>
      {disabled ? (
        <p className="text-sm text-ink-muted">
          Choose the category first. The files are filed under it.
        </p>
      ) : full ? (
        <p className="text-sm text-ink-muted">
          One upload takes {UPLOAD.maxFiles} files. Upload the rest afterwards.
        </p>
      ) : (
        <p className="text-sm text-ink">
          Drop the files here, or{" "}
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="rounded-xs font-semibold text-link underline-offset-2 hover:underline"
          >
            choose files
          </button>
        </p>
      )}
      <p className="text-13 text-ink-muted">
        {ACCEPTED_NAMES}. Up to {UPLOAD.maxFiles} files, each up to{" "}
        {fileSize(UPLOAD.maxBytes)}.
      </p>
      <input
        ref={input}
        id={id}
        type="file"
        multiple
        accept={ACCEPT}
        disabled={closed}
        aria-label="Choose the files to upload"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          const chosen = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (chosen.length > 0) onFiles(chosen);
        }}
      />
    </div>
  );
}

// --- What the API answered per file -------------------------------------------

const READ_BY: Record<AccountingExtractionMethod, string> = {
  xrechnung: "Read from the e-invoice (XRechnung).",
  zugferd: "Read from the invoice data inside the PDF (ZUGFeRD).",
  ocr: "Read from the text of the file: check every field.",
  text: "Read from the text of the file: check every field.",
  none: "Stored, not read: type the fields in.",
};

/**
 * How a new document was read. A row of the answer carries the status and
 * the method of the reading only: why a file was not read, and which
 * fields are uncertain or missing, stand on its review screen.
 */
function readingOf(document: AccountingDocument): string {
  const extraction = document.extraction;
  if (extraction === null) return "Stored. Nothing tried to read it.";
  if (extraction.status === "failed") {
    return "Stored, but it could not be read: type the fields in.";
  }
  if (extraction.status === "skipped") {
    return "Stored, not read: type the fields in.";
  }
  return READ_BY[extraction.method] ?? "Stored.";
}

function UploadResult({
  documents,
  onOpen,
}: {
  documents: AccountingDocument[];
  /** A review screen is opened: the dialog gives way. */
  onOpen: () => void;
}) {
  return (
    <ul
      aria-label="The uploaded documents"
      className="glass-inset divide-y divide-line overflow-hidden rounded-lg"
    >
      {documents.map((document) => (
        <li
          key={document.id}
          className="flex flex-wrap items-start justify-between gap-3 px-3.5 py-3"
        >
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5">
            <p className="truncate text-sm font-semibold text-ink">
              {document.file?.name ?? document.reference}
            </p>
            <p className="text-13 text-ink-muted">
              <span className="tabular">{document.reference}</span>
              {" · "}
              {readingOf(document)}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge kind="accountingDocument" value={document.status} />
              {document.duplicate ? (
                <Badge tone="attention">Likely duplicate</Badge>
              ) : null}
              {document.issues.errors > 0 ? (
                <Badge tone="danger">
                  {plural(document.issues.errors, "error")}
                </Badge>
              ) : null}
              {document.issues.warnings > 0 ? (
                <Badge tone="neutral">
                  {plural(document.issues.warnings, "warning")}
                </Badge>
              ) : null}
            </div>
          </div>
          <Button asChild size="sm">
            <Link
              href={routes.accountingDocument(document.id)}
              onClick={onOpen}
            >
              Review
              <span className="sr-only">: {document.reference}</span>
            </Link>
          </Button>
        </li>
      ))}
    </ul>
  );
}

// --- The dialog ---------------------------------------------------------------

function UploadDialog({
  section,
  onClose,
}: {
  section: AccountingDocumentSection | undefined;
  onClose: () => void;
}) {
  const [filing, setFiling] = useState<Filing>(EMPTY_FILING);
  const [kind, setKind] = useState<AccountingDocumentKind>("invoice");
  const [files, setFiles] = useState<File[]>([]);
  const [refused, setRefused] = useState<Refused[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<AccountingDocument[] | null>(null);

  const send = useMutation({
    mutationFn: () =>
      api.accounting.documents.upload(
        {
          files,
          categoryId: filing.categoryId,
          subcategoryId:
            filing.subcategoryId === "" ? undefined : filing.subcategoryId,
          campaignId: filing.campaignId === "" ? undefined : filing.campaignId,
          kind,
        },
        (fraction) => setProgress(fraction),
      ),
    meta: { invalidates: invalidation.accounting, silent: true },
    onSuccess: (answer) => setResult(answer.items),
    onSettled: () => setProgress(null),
  });

  function add(incoming: File[]) {
    const next = [...files];
    const turnedAway: Refused[] = [];
    for (const file of incoming) {
      if (next.some((held) => sameFile(held, file))) continue;
      const reason = refusalOf(file);
      if (reason) {
        turnedAway.push({ name: file.name, reason });
      } else if (next.length >= UPLOAD.maxFiles) {
        turnedAway.push({
          name: file.name,
          reason: `One upload takes ${UPLOAD.maxFiles} files. Upload this one afterwards.`,
        });
      } else {
        next.push(file);
      }
    }
    setFiles(next);
    setRefused(turnedAway);
    send.reset();
  }

  function remove(file: File) {
    setFiles(files.filter((held) => held !== file));
    send.reset();
  }

  function startAgain() {
    setFiles([]);
    setRefused([]);
    setResult(null);
    send.reset();
  }

  const ready = filing.categoryId !== "" && files.length > 0;
  const sending = send.isPending;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // An upload on its way is not left alone: it is whole or not at all.
        if (!open && !sending) onClose();
      }}
    >
      <DialogContent size="lg" hideClose={sending}>
        {result ? (
          <>
            <DialogHeader
              title={`${plural(result.length, "document")} uploaded`}
              description="Each file is a document now and waits for review. Why a file was not read, and which fields to check, stands on its review screen."
            />
            <DialogBody>
              <UploadResult documents={result} onOpen={onClose} />
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" onClick={startAgain}>
                Upload more
              </Button>
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader
              title="Upload documents"
              description="Choose the category first, then the files. Every file becomes a document of its own, is read as far as it allows, and waits for review."
            />
            <DialogBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <FilingFields
                  section={section}
                  value={filing}
                  onChange={setFiling}
                  disabled={sending}
                />
                <Field
                  label="Kind"
                  hint="For every file of this upload. An e-invoice that is a credit note is filed as one by itself."
                >
                  <Choice
                    value={kind}
                    disabled={sending}
                    onChange={(next) => {
                      const known = ACCOUNTING_DOCUMENT_KINDS.find(
                        (entry) => entry === next,
                      );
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
              </div>

              <FilePicker
                disabled={filing.categoryId === "" || sending}
                full={files.length >= UPLOAD.maxFiles}
                onFiles={add}
              />

              {files.length > 0 ? (
                <ul
                  aria-label="The files to upload"
                  className="glass-inset divide-y divide-line overflow-hidden rounded-lg"
                >
                  {files.map((file) => (
                    <li
                      key={`${file.name}-${file.size}-${file.lastModified}`}
                      className="flex items-center gap-3 px-3.5 py-2"
                    >
                      <FileText
                        aria-hidden="true"
                        className="size-4 shrink-0 text-ink-subtle"
                      />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">
                        {file.name}
                      </span>
                      <span className="shrink-0 text-13 text-ink-muted tabular">
                        {fileSize(file.size)}
                      </span>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={sending}
                        aria-label={`Take ${file.name} out of the upload`}
                        onClick={() => remove(file)}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}

              {refused.length > 0 ? (
                <Alert
                  tone="warning"
                  title={
                    refused.length === 1
                      ? "One file was not taken"
                      : `${refused.length} files were not taken`
                  }
                >
                  <ul className="flex flex-col gap-0.5">
                    {refused.map((entry, index) => (
                      <li key={`${entry.name}-${index}`}>
                        <span className="font-medium text-ink">
                          {entry.name}
                        </span>
                        : {entry.reason}
                      </li>
                    ))}
                  </ul>
                </Alert>
              ) : null}

              {sending ? (
                <p role="status" className="text-13 text-ink-muted tabular">
                  {progress === null
                    ? "Sending the files…"
                    : progress < 1
                      ? `Sending the files: ${Math.round(progress * 100)} %`
                      : "The files arrived and are being read…"}
                </p>
              ) : null}

              <UploadError error={send.error} />
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose} disabled={sending}>
                Cancel
              </Button>
              <AccountingAction
                permission="accounting.upload"
                quiet
                variant="primary"
                icon={<Upload aria-hidden="true" />}
                loading={sending}
                disabled={!ready}
                onClick={() => send.mutate()}
              >
                {files.length > 0
                  ? `Upload ${plural(files.length, "file")}`
                  : "Upload"}
              </AccountingAction>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The button that uploads documents, and its dialog. With a `section` only
 * the categories that show in that section are offered.
 */
export function UploadDocumentsButton({
  section,
  label = "Upload documents",
}: {
  section?: AccountingDocumentSection;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AccountingAction
        permission="accounting.upload"
        variant="primary"
        icon={<Upload aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        {label}
      </AccountingAction>
      {open ? (
        <UploadDialog section={section} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
