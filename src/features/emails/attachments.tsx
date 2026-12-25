"use client";

import { useMutation } from "@tanstack/react-query";
import { Download, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api/client";
import { isSessionError } from "@/lib/api/errors";
import { saveFile } from "@/lib/api/files";
import type { EmailAttachment, Id } from "@/lib/api/types";
import { fileSize } from "./labels";

function AttachmentRow({
  emailId,
  file,
  onRemove,
  disabled,
}: {
  emailId: Id;
  file: EmailAttachment;
  /** Without it the file cannot be taken off (a sent email). */
  onRemove?: (file: EmailAttachment) => void;
  disabled: boolean;
}) {
  // The API gives a file only to a signed-in admin: it has no address to link to.
  const download = useMutation({
    mutationFn: async () =>
      saveFile(await api.emails.attachment(emailId, file.id), file.name),
    onError: (error) => {
      if (!isSessionError(error)) {
        notify.error(error, `${file.name} could not be downloaded`);
      }
    },
    meta: { silent: true },
  });
  return (
    <li className="flex min-w-0 items-center gap-2 px-3 py-1.5">
      <Paperclip
        aria-hidden="true"
        className="size-4 shrink-0 text-ink-subtle"
      />
      <span
        className="min-w-0 flex-1 truncate text-13 text-ink"
        title={file.name}
      >
        {file.name}
      </span>
      <span className="shrink-0 text-xs text-ink-subtle tabular">
        {fileSize(file.size)}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Download ${file.name}`}
        loading={download.isPending}
        onClick={() => download.mutate()}
      >
        <Download />
      </Button>
      {onRemove ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Remove ${file.name}`}
          disabled={disabled}
          onClick={() => onRemove(file)}
        >
          <X />
        </Button>
      ) : null}
    </li>
  );
}

/** The files of an email: each can be downloaded, and taken off a draft. */
export function AttachmentList({
  emailId,
  attachments,
  onRemove,
  disabled = false,
}: {
  emailId: Id;
  attachments: readonly EmailAttachment[];
  onRemove?: (file: EmailAttachment) => void;
  disabled?: boolean;
}) {
  if (attachments.length === 0) return null;
  return (
    <ul
      aria-label="Attached files"
      className="glass-inset divide-y divide-line overflow-hidden rounded-lg"
    >
      {attachments.map((file) => (
        <AttachmentRow
          key={file.id}
          emailId={emailId}
          file={file}
          onRemove={onRemove}
          disabled={disabled}
        />
      ))}
    </ul>
  );
}
