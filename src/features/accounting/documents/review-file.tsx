"use client";

import { Download, ExternalLink, FileText, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import {
  ACCOUNTING_DOCUMENT_UPLOAD,
  type AccountingDocumentDetail,
  type AccountingDocumentMimeType,
  type Id,
} from "@/lib/api/types";
import { AccountingAction } from "../shared/access";
import { useDownload } from "../shared/download";
import { fileSize } from "../shared/format";
import { ChangeError } from "../shared/parts";
import { useDocumentStep } from "./review-data";

const TYPE_LABEL: Record<AccountingDocumentMimeType, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG picture",
  "image/png": "PNG picture",
  "application/xml": "XML invoice (XRechnung)",
};

/** What the browser can show inside the page. */
function viewable(type: AccountingDocumentMimeType): boolean {
  return type !== "application/xml";
}

type Shown = { key: string; url: string } | { key: string; error: unknown };

/**
 * The file of a document as a local address the page can show. It is
 * fetched with the session (a plain link would not carry it) and given
 * back to the browser when another file takes its place or the screen is
 * left. The bytes are shown as the type the document states, never as
 * what the answer claims to be.
 */
function useShownFile(
  id: Id,
  file: { key: string; type: AccountingDocumentMimeType } | null,
) {
  const [answer, setAnswer] = useState<Shown | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = file ? `${file.key}#${attempt}` : null;
  const type = file?.type ?? null;

  useEffect(() => {
    if (key === null || type === null) return;
    const controller = new AbortController();
    api.accounting.documents
      .file(id, false, controller.signal)
      .then((fetched) => {
        // The screen was left meanwhile: nobody would give the address back.
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(new Blob([fetched.blob], { type }));
        setAnswer({ key, url });
      })
      // Also when the browser cannot make the address: the pane says so.
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setAnswer({ key, error });
      });
    return () => controller.abort();
  }, [id, key, type]);

  const url = answer && "url" in answer ? answer.url : null;
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  const current = answer !== null && answer.key === key ? answer : null;
  return {
    url: current && "url" in current ? current.url : null,
    error: current && "error" in current ? current.error : null,
    loading: key !== null && current === null,
    retry: () => setAttempt((count) => count + 1),
  };
}

/** `POST documents/{id}/file`: the paper of a record that has none. */
function AttachFile({ document }: { document: AccountingDocumentDetail }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const attach = useDocumentStep(document.id, (file: File) =>
    api.accounting.documents.replaceFile(document.id, file),
  );
  const limit = fileSize(ACCOUNTING_DOCUMENT_UPLOAD.maxBytes);

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    // The same file can be chosen again after a refusal.
    event.target.value = "";
    if (!chosen) return;
    attach.reset();
    if (chosen.size > ACCOUNTING_DOCUMENT_UPLOAD.maxBytes) {
      setProblem(`${chosen.name} is larger than ${limit}.`);
      return;
    }
    setProblem(null);
    attach.mutate(chosen, {
      onSuccess: () =>
        notify.success(
          "File attached",
          "It is stored, not read. Use Read again to read its fields.",
        ),
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-muted">
        This record was entered by hand and still waits for its paper. A PDF, a
        JPEG, a PNG or the XML of an XRechnung, up to {limit}. The file is
        stored as it is; once it is there, the API never replaces it.
      </p>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        accept={[
          ...ACCOUNTING_DOCUMENT_UPLOAD.mimeTypes,
          "text/xml",
          ".xml",
        ].join(",")}
        onChange={choose}
      />
      <div>
        <AccountingAction
          permission="accounting.upload"
          icon={<Upload />}
          loading={attach.isPending}
          onClick={() => input.current?.click()}
        >
          Attach the file
        </AccountingAction>
      </div>
      {problem ? <Alert tone="danger">{problem}</Alert> : null}
      {hasErrorCode(attach.error, "FILE_TOO_LARGE") ? (
        <Alert tone="danger">The file is too large: at most {limit}.</Alert>
      ) : (
        <ChangeError error={attach.error} />
      )}
    </div>
  );
}

/**
 * The file beside the form: a PDF or a picture inside the page, with a
 * way out to a tab and a download. An XML invoice and a record without a
 * file say so instead.
 */
export function ReviewFile({
  document,
}: {
  document: AccountingDocumentDetail;
}) {
  const { file } = document;
  const download = useDownload();
  const shown = useShownFile(
    document.id,
    file && viewable(file.mimeType)
      ? {
          key: `${file.name}|${file.size}|${file.mimeType}`,
          type: file.mimeType,
        }
      : null,
  );

  if (!file) {
    return (
      <Card>
        <CardHeader title="File" description="No file yet." />
        <CardBody>
          <AttachFile document={document} />
        </CardBody>
      </Card>
    );
  }

  const picture = file.mimeType !== "application/pdf";

  return (
    <Card>
      <CardHeader
        title="File"
        description={
          <>
            <span className="break-all">{file.name}</span> ·{" "}
            {TYPE_LABEL[file.mimeType] ?? file.mimeType} · {fileSize(file.size)}
          </>
        }
        actions={
          <>
            {shown.url ? (
              <Button asChild variant="ghost" size="sm">
                <a href={shown.url} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden="true" />
                  Open in a new tab
                </a>
              </Button>
            ) : null}
            <Button
              size="sm"
              icon={<Download />}
              loading={download.pending === "file"}
              onClick={() =>
                void download.run(
                  "file",
                  () => api.accounting.documents.file(document.id, true),
                  file.name,
                )
              }
            >
              Download
            </Button>
          </>
        }
      />
      <CardBody className="flex flex-col gap-3">
        {!viewable(file.mimeType) ? (
          <div className="glass-inset flex items-start gap-3 rounded-lg px-3.5 py-3">
            <FileText
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-ink-subtle"
            />
            <p className="text-sm text-ink-muted">
              This is an XML invoice (XRechnung): data for a program, with
              nothing to look at. Its fields were read into the form. Download
              it to open it in a viewer for e-invoices.
            </p>
          </div>
        ) : shown.error ? (
          <Alert
            tone="danger"
            title="The file could not be shown"
            actions={<Button onClick={shown.retry}>Try again</Button>}
          >
            {describeError(shown.error).message}
          </Alert>
        ) : shown.url === null ? (
          <LoadingBlock label="Loading the file" className="min-h-80" />
        ) : picture ? (
          <div className="max-h-[70dvh] overflow-auto rounded-md border border-line bg-sunken">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local address of the file the API answered */}
            <img
              src={shown.url}
              alt={`The file ${file.name}`}
              className="block h-auto w-full"
            />
          </div>
        ) : (
          <iframe
            title={`The file ${file.name}`}
            src={shown.url}
            className="h-[70dvh] w-full rounded-md border border-line bg-sunken"
          />
        )}
        <p className="text-13 text-ink-subtle">
          The file stays as it was uploaded: the API never replaces it.
        </p>
      </CardBody>
    </Card>
  );
}
