"use client";

import { PageBody, PageHeader } from "@/components/shell/page";
import { DocumentList } from "@/features/accounting/documents/document-list";
import { ManualDocumentButton } from "@/features/accounting/documents/manual-dialog";
import { UploadDocumentsButton } from "@/features/accounting/documents/upload-dialog";
import {
  AccountingCan,
  AccountingPage,
} from "@/features/accounting/shared/access";
import { SpanFilter, useSpan } from "@/features/accounting/shared/span";
import { api } from "@/lib/api/client";
import { CostSummary, SupplierFigures } from "./summary-parts";

/**
 * Purchase Invoices (38): what suppliers invoiced, as `GET
 * purchases/summary` answers it, and the documents of the section below.
 * The summary is the same answer as the Supplier tab of Delivery and
 * Supplier Costs; the panel adds nothing up.
 */
export function PurchasesView() {
  return (
    <AccountingPage>
      <Purchases />
    </AccountingPage>
  );
}

function Purchases() {
  const span = useSpan({ periods: true });
  return (
    <>
      <PageHeader
        title="Purchase Invoices"
        description="What suppliers invoiced for goods and for their services, by invoice date, and the invoices themselves. Only an approved document counts."
        actions={
          <>
            {/* "Request permission" is offered once, on the upload. */}
            <AccountingCan permission="accounting.records">
              <ManualDocumentButton section="purchases" />
            </AccountingCan>
            <UploadDocumentsButton section="purchases" />
          </>
        }
      />
      <PageBody>
        <SpanFilter span={span} />
        <CostSummary
          name="purchases-summary"
          span={span}
          load={api.accounting.summaries.purchases}
          label="Loading the purchases"
          what="Supplier costs"
          lead={(data) => (
            <SupplierFigures data={data} spanQuery={span.query} />
          )}
        />
        <DocumentList section="purchases" title="Purchase invoices" />
      </PageBody>
    </>
  );
}
