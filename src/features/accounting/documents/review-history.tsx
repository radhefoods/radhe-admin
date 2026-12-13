"use client";

import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import type {
  AccountingDocumentDetail,
  AccountingDocumentHistoryAction,
} from "@/lib/api/types";
import { moment, readable } from "../shared/format";
import { personName } from "./review-comments";
import { changeValue, fieldLabel } from "./review-model";

const ACTION_LABEL: Record<AccountingDocumentHistoryAction, string> = {
  uploaded: "Uploaded",
  created: "Entered by hand",
  file_attached: "File attached",
  extracted: "File read",
  extraction_failed: "Reading the file failed",
  extraction_skipped: "File not read",
  corrected: "Fields corrected",
  classified: "Filed elsewhere",
  needs_correction: "Sent back for correction",
  approved: "Approved",
  reopened: "Reopened",
};

/** On these steps the note is the method or the reason of the reader, not a person's words. */
const READER_STEPS: ReadonlySet<AccountingDocumentHistoryAction> = new Set([
  "extracted",
  "extraction_failed",
  "extraction_skipped",
]);

/**
 * The life of the document as the API recorded it, newest first: who did
 * what, the reason they gave, and every field a correction changed.
 */
export function ReviewHistory({
  document,
}: {
  document: AccountingDocumentDetail;
}) {
  // The API lists the oldest step first.
  const entries = [...document.history].reverse();

  return (
    <Card>
      <CardHeader title="History" />
      <CardBody>
        {entries.length === 0 ? (
          <p className="text-13 text-ink-muted">Nothing is recorded yet.</p>
        ) : (
          <ol className="flex flex-col divide-y divide-line">
            {entries.map((entry, index) => (
              <li
                key={`${entry.at}-${entry.action}-${index}`}
                className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0"
              >
                <p className="text-sm font-medium text-ink">
                  {ACTION_LABEL[entry.action] ?? readable(entry.action)}
                </p>
                <p className="text-13 text-ink-muted">
                  {moment(entry.at)} · {personName(entry.by)}
                </p>
                {entry.note ? (
                  <p className="text-13 break-words text-ink-muted">
                    {READER_STEPS.has(entry.action)
                      ? readable(entry.note)
                      : `“${entry.note}”`}
                  </p>
                ) : null}
                {entry.changes.length > 0 ? (
                  <ul className="mt-1 flex flex-col gap-0.5 text-13 text-ink-muted">
                    {entry.changes.map((change, position) => (
                      <li
                        key={`${change.field}-${position}`}
                        className="break-words"
                      >
                        <span className="text-ink">
                          {fieldLabel(change.field, 1)}
                        </span>
                        : {changeValue(change.field, change.from)} →{" "}
                        {changeValue(change.field, change.to)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}
