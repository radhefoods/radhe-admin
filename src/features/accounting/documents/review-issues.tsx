"use client";

import { Badge } from "@/components/ui/badge";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import type {
  AccountingDocumentDetail,
  AccountingDocumentIssueSeverity,
  AccountingExtractionMethod,
} from "@/lib/api/types";
import { cents, moment } from "../shared/format";
import { fieldLabel } from "./review-model";

/** An issue of the checks, as the document lists it or as an error carries it. */
export interface ShownIssue {
  code: string;
  severity: AccountingDocumentIssueSeverity;
  field?: string | null;
  message: string;
  expected?: number | null;
  actual?: number | null;
}

/** What should be and what is are whole cents wherever the checks name them. */
function figure(value: number): string {
  return Number.isSafeInteger(value) ? cents(value) : String(value);
}

/** The findings of the checks, one under the other, in the API's words. */
export function IssueRows({ issues }: { issues: readonly ShownIssue[] }) {
  return (
    <ul className="glass-inset flex flex-col divide-y divide-line overflow-hidden rounded-lg">
      {issues.map((issue, index) => (
        <li
          key={`${issue.code}-${issue.field ?? ""}-${index}`}
          className="flex flex-col gap-1 px-3.5 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={issue.severity === "error" ? "danger" : "attention"}>
              {issue.severity === "error" ? "Error" : "Warning"}
            </Badge>
            {issue.field ? (
              <span className="text-13 font-medium text-ink">
                {fieldLabel(issue.field, 0)}
              </span>
            ) : null}
          </div>
          <p className="text-sm text-ink">{issue.message}</p>
          {typeof issue.expected === "number" &&
          typeof issue.actual === "number" ? (
            <p className="text-13 text-ink-muted tabular">
              Should be {figure(issue.expected)}, is {figure(issue.actual)}.
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * What the checks of the API found on the document as it is saved: errors
 * and warnings apart. An error stands in the way of the approval; a
 * warning is for a person to look at.
 */
export function ReviewIssues({
  document,
}: {
  document: AccountingDocumentDetail;
}) {
  const errors = document.issues.filter((issue) => issue.severity === "error");
  const warnings = document.issues.filter(
    (issue) => issue.severity === "warning",
  );
  const approved = document.status === "approved";

  return (
    <Card>
      <CardHeader
        title="Checks"
        description="Found by the API on the document as it is saved. They are run again with every save."
      />
      <CardBody className="flex flex-col gap-4">
        {errors.length === 0 && warnings.length === 0 ? (
          <Alert tone="success" title="The checks find nothing">
            {approved
              ? "The document is approved."
              : "Nothing stands in the way of the approval."}
          </Alert>
        ) : null}
        {errors.length > 0 ? (
          <section className="flex flex-col gap-2">
            <h3 className="text-13 font-semibold text-ink">
              {errors.length === 1 ? "1 error" : `${errors.length} errors`}: the
              document cannot be approved until they are corrected
            </h3>
            <IssueRows issues={errors} />
          </section>
        ) : null}
        {warnings.length > 0 ? (
          <section className="flex flex-col gap-2">
            <h3 className="text-13 font-semibold text-ink">
              {warnings.length === 1
                ? "1 warning"
                : `${warnings.length} warnings`}
              : look at them, they do not block the approval
            </h3>
            <IssueRows issues={warnings} />
          </section>
        ) : null}
      </CardBody>
    </Card>
  );
}

const METHOD_TITLE: Record<AccountingExtractionMethod, string> = {
  xrechnung: "Read from the XML invoice (XRechnung)",
  zugferd: "Read from the invoice data inside the PDF (ZUGFeRD)",
  text: "Read from the text of the PDF",
  ocr: "Read by the reading service",
  none: "Not read",
};

function fields(count: number): string {
  return count === 1 ? "1 field" : `${count} fields`;
}

/**
 * How the fields came into the form: read from the file, or not. A file
 * that could not be read says so and why; nothing is filled in then.
 */
export function ReviewReading({
  document,
}: {
  document: AccountingDocumentDetail;
}) {
  const { extraction } = document;
  // Nothing tried to read it: a record entered by hand.
  if (!extraction) return null;
  // The fields are in the books: how they were read is in the history.
  if (document.status === "approved") return null;

  if (extraction.status !== "done" || extraction.method === "none") {
    return (
      <Alert tone="warning" title="Type the fields in">
        {extraction.status === "failed"
          ? "Reading the file failed."
          : "The file was not read."}
        {extraction.error ? ` The API says: ${extraction.error}` : ""}
        {document.readerAvailable
          ? ""
          : " No reading service is set up for scans and for PDFs without invoice data, so nothing could read this file."}{" "}
        Nothing is filled in for you: type every field from the file beside the
        form.
      </Alert>
    );
  }

  const uncertain = extraction.uncertain.length;
  const missing = extraction.missing.length;
  return (
    <Alert
      tone={uncertain > 0 || missing > 0 ? "warning" : "info"}
      title={METHOD_TITLE[extraction.method] ?? "Read from the file"}
    >
      Read on {moment(extraction.at)}.
      {uncertain > 0 ? ` The reader was not sure of ${fields(uncertain)}.` : ""}
      {missing > 0 ? ` It did not find ${fields(missing)}.` : ""}
      {uncertain > 0 || missing > 0
        ? " They are marked in the form until they are corrected. Nothing is guessed: a field that was not found stays empty."
        : " Compare the fields with the file before you approve."}
    </Alert>
  );
}
