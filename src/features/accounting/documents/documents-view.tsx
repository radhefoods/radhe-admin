"use client";

import { useQuery } from "@tanstack/react-query";
import { chipClass } from "@/components/data/filter-bar";
import { gutter, PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { tabClass, tabListClass } from "@/components/ui/controls";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-text";
import { queryKeys } from "@/lib/api/query-keys";
import {
  ACCOUNTING_DOCUMENT_DIRECTIONS,
  ACCOUNTING_DOCUMENT_STATUSES,
  type AccountingDocumentCounts,
  type AccountingDocumentStatus,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { statusMeta } from "@/lib/status";
import { AccountingPage } from "../shared/access";
import { count } from "../shared/format";
import { DocumentList } from "./document-list";
import { ManualDocumentButton } from "./manual-dialog";
import { UploadDocumentsButton } from "./upload-dialog";

// Invoices & Documents (38, section 5): every invoice, receipt and paper
// of the books. The statuses are tabs with the counts of
// `GET documents/counts`, which cover all documents whatever the list is
// filtered by; the list below reads the same address.

/** The count of `GET documents/counts` that belongs to a status. */
const COUNT_OF: Record<
  AccountingDocumentStatus,
  keyof AccountingDocumentCounts
> = {
  uploaded: "uploaded",
  processing: "processing",
  pending_review: "pendingReview",
  needs_correction: "needsCorrection",
  approved: "approved",
};

/** The filters the tabs and marks write; the list reads them under the same names. */
const VIEW_PARAMS = {
  status: param.oneOf(ACCOUNTING_DOCUMENT_STATUSES),
  direction: param.oneOf(ACCOUNTING_DOCUMENT_DIRECTIONS),
  hasFile: param.flag(),
  openRequests: param.flag(),
};

export function DocumentsView() {
  return (
    <AccountingPage>
      <Documents />
    </AccountingPage>
  );
}

function Documents() {
  const [state, setState] = useUrlState(VIEW_PARAMS);
  const counts = useQuery({
    queryKey: queryKeys.accounting.part("document-counts"),
    queryFn: ({ signal }) => api.accounting.documents.counts(signal),
  });
  const figures = counts.data;
  const requestsOnly = state.openRequests === true;
  const withoutFile = state.hasFile === false;

  return (
    <>
      <PageHeader
        title="Invoices & Documents"
        description="Every invoice, receipt and paper comes in here once: uploaded under its category, read as far as the file allows, checked and approved. Only an approved document is in the books."
        className="pb-3"
        actions={
          <>
            <ManualDocumentButton quiet />
            <UploadDocumentsButton />
          </>
        }
      />
      <div className={gutter}>
        <nav aria-label="Documents by status" className={tabListClass}>
          <button
            type="button"
            aria-current={state.status === undefined ? "page" : undefined}
            onClick={() => setState({ status: undefined })}
            className={tabClass}
          >
            All
          </button>
          {ACCOUNTING_DOCUMENT_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              aria-current={state.status === status ? "page" : undefined}
              onClick={() => setState({ status })}
              className={tabClass}
            >
              {statusMeta("accountingDocument", status).label}
              {figures ? (
                <span className="font-medium tabular">
                  {count(figures[COUNT_OF[status]])}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </div>
      <PageBody className="pt-5">
        {figures ? (
          <div
            role="group"
            aria-label="What needs a look, of all documents"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={requestsOnly}
              onClick={() =>
                setState({ openRequests: requestsOnly ? undefined : true })
              }
              className={chipClass(requestsOnly, "gap-1.5 px-3")}
            >
              Open requests of the tax adviser
              <span className="tabular">{count(figures.openRequests)}</span>
            </button>
            <button
              type="button"
              aria-pressed={withoutFile}
              onClick={() =>
                // The count is of incoming records that wait for their paper.
                setState(
                  withoutFile
                    ? { hasFile: undefined, direction: undefined }
                    : { hasFile: false, direction: "incoming" },
                )
              }
              className={chipClass(withoutFile, "gap-1.5 px-3")}
            >
              Incoming records without a file
              <span className="tabular">{count(figures.withoutFile)}</span>
            </button>
            <p className="px-1 text-13 text-ink-muted">
              Likely duplicates, not approved:{" "}
              <span className="font-semibold text-ink tabular">
                {count(figures.duplicates)}
              </span>
            </p>
          </div>
        ) : counts.error ? (
          <p className="flex flex-wrap items-center gap-2 text-13 text-ink-muted">
            The counts could not be loaded: {errorMessage(counts.error)}
            <Button variant="link" onClick={() => void counts.refetch()}>
              Try again
            </Button>
          </p>
        ) : null}
        <DocumentList hideStatus />
      </PageBody>
    </>
  );
}
