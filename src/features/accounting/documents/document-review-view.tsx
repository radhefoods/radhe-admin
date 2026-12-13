"use client";

import { FileText } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { PageBody, PageHeader, gutter } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingBlock } from "@/components/ui/spinner";
import { Alert, EmptyState, Skeleton } from "@/components/ui/surface";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type { AccountingDocumentDetail } from "@/lib/api/types";
import { pageFailed } from "@/lib/query/page-state";
import { routes } from "@/lib/routes";
import { AccountingPage } from "../shared/access";
import { moment, readable } from "../shared/format";
import { ReviewActions } from "./review-actions";
import { ReviewClassification } from "./review-classify";
import { ReviewComments, personName } from "./review-comments";
import { useDocument } from "./review-data";
import { ReviewFile } from "./review-file";
import { ReviewForm } from "./review-form";
import { ReviewHistory } from "./review-history";
import { ReviewIssues, ReviewReading } from "./review-issues";
import { ReviewPayment } from "./review-payment";

// The review screen of one document (38, Invoices & Documents): the file
// on one side, its fields on the other, the checks of the API above them,
// and every step behind the permission of its route. The panel works no
// amount out and fills no field the API left empty.

const back = {
  href: routes.accountingDocuments,
  label: "Invoices & Documents",
};

/** What the page says about the status the document is in, where that needs words. */
function StatusNotice({
  document,
  onRefresh,
}: {
  document: AccountingDocumentDetail;
  onRefresh: () => void;
}) {
  if (document.status === "uploaded" || document.status === "processing") {
    return (
      <Alert
        tone="time"
        title={
          document.status === "processing"
            ? "The file is being read"
            : "Stored, not read yet"
        }
        actions={<Button onClick={onRefresh}>Refresh</Button>}
      >
        Its fields appear here once the reading is done.
      </Alert>
    );
  }
  if (document.status === "needs_correction") {
    // The newest step that sent it back carries the reason.
    const sent = [...document.history]
      .reverse()
      .find((entry) => entry.action === "needs_correction");
    return (
      <Alert tone="warning" title="Sent back for correction">
        {sent
          ? `${personName(sent.by)} on ${moment(sent.at)}${sent.note ? `: “${sent.note}”` : "."}`
          : "Correct the fields and save, then it can be approved."}
      </Alert>
    );
  }
  return null;
}

function Review() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const query = useDocument(id);
  const [dirty, setDirty] = useState(false);
  const [gone, setGone] = useState(false);

  if (gone) {
    return (
      <>
        <PageHeader title="Document" back={back} />
        <LoadingBlock label="Deleted. Going back to the documents" />
      </>
    );
  }

  if (pageFailed(query)) {
    return (
      <>
        <PageHeader title="Document" back={back} />
        <div className={gutter}>
          {hasErrorCode(
            query.error,
            "ACCOUNTING_DOCUMENT_NOT_FOUND",
            "VALIDATION_FAILED",
          ) ? (
            <EmptyState
              icon={<FileText />}
              title="This document does not exist"
            >
              Check the address, or find the document in the list of Invoices &
              Documents. A document that was deleted is gone for good.
            </EmptyState>
          ) : (
            <Alert
              tone="danger"
              title="The document could not be loaded"
              actions={
                <Button onClick={() => void query.refetch()}>Try again</Button>
              }
            >
              {errorMessage(query.error)}
            </Alert>
          )}
        </div>
      </>
    );
  }

  const document = query.data;
  if (!document) {
    return (
      <>
        <PageHeader title={<Skeleton className="h-9 w-48" />} back={back} />
        <PageBody>
          <Skeleton className="h-24 rounded-lg" />
          <div className="grid gap-4 xl:grid-cols-2">
            <Skeleton className="h-96 rounded-lg" />
            <Skeleton className="h-96 rounded-lg" />
          </div>
        </PageBody>
      </>
    );
  }

  const approved = document.status === "approved";

  return (
    <>
      <PageHeader
        back={back}
        title={document.reference}
        badges={
          <>
            <StatusBadge kind="accountingDocument" value={document.status} />
            {document.duplicate ? (
              <Badge tone="attention">Looks like a duplicate</Badge>
            ) : null}
            {document.openRequests > 0 ? (
              <Badge tone="attention">
                {document.openRequests === 1
                  ? "1 open request"
                  : `${document.openRequests} open requests`}
              </Badge>
            ) : null}
          </>
        }
        description={
          <>
            {document.direction === "outgoing" ? "Outgoing" : "Incoming"}{" "}
            {readable(document.kind).toLowerCase()}
            {document.party ? ` · ${document.party}` : ""} ·{" "}
            {document.file ? "uploaded" : "entered"}{" "}
            {moment(document.uploadedAt)}
            {document.uploadedBy
              ? ` by ${personName(document.uploadedBy)}`
              : ""}
            {approved && document.approvedAt
              ? ` · approved ${moment(document.approvedAt)}${document.approvedBy ? ` by ${personName(document.approvedBy)}` : ""}`
              : ""}
          </>
        }
        actions={
          <ReviewActions
            document={document}
            dirty={dirty}
            onDeleted={() => {
              setGone(true);
              router.replace(routes.accountingDocuments);
            }}
          />
        }
      />
      <PageBody className="gap-4">
        <StatusNotice
          document={document}
          onRefresh={() => void query.refetch()}
        />
        {document.duplicateOf && !approved ? (
          <Alert tone="warning" title="An older document looks the same">
            It has the same file, or the same supplier and invoice number:{" "}
            <Link href={routes.accountingDocument(document.duplicateOf.id)}>
              {document.duplicateOf.reference}
            </Link>
            . Approving this one asks you to confirm that both belong in the
            books.
          </Alert>
        ) : null}
        <ReviewReading document={document} />
        <ReviewIssues document={document} />

        {/* The file comes first: above the form on a narrow screen, beside it on a wide one. */}
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <div className="min-w-0 xl:sticky xl:top-20">
            <ReviewFile document={document} />
          </div>
          <ReviewForm
            key={document.id}
            document={document}
            onDirtyChange={setDirty}
          />
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
            <ReviewClassification document={document} />
            <ReviewPayment document={document} />
            <ReviewHistory document={document} />
          </div>
          <div className="min-w-0">
            <ReviewComments document={document} />
          </div>
        </div>
      </PageBody>
    </>
  );
}

export function DocumentReviewView() {
  return (
    <AccountingPage>
      <Review />
    </AccountingPage>
  );
}
