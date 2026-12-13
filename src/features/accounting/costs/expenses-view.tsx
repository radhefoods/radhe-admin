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
import { CostSummary } from "./summary-parts";

/**
 * Business Expenses (38): every expense by category, supplier and payment
 * status, as `GET expenses/summary` answers it, and the documents of the
 * section below. The categories are the ones of the settings: a new one
 * shows here by itself. The panel adds nothing up.
 */
export function ExpensesView() {
  return (
    <AccountingPage>
      <Expenses />
    </AccountingPage>
  );
}

function Expenses() {
  const span = useSpan({ periods: true });
  return (
    <>
      <PageHeader
        title="Business Expenses"
        description="What the business spent, by category, supplier and payment status, by invoice date, and the documents themselves. Only an approved document counts."
        actions={
          <>
            {/* "Request permission" is offered once, on the upload. */}
            <AccountingCan permission="accounting.records">
              <ManualDocumentButton section="expenses" />
            </AccountingCan>
            <UploadDocumentsButton section="expenses" />
          </>
        }
      />
      <PageBody>
        <SpanFilter span={span} />
        <CostSummary
          name="expenses-summary"
          span={span}
          load={api.accounting.summaries.expenses}
          label="Loading the expenses"
          what="Expenses"
        />
        <DocumentList section="expenses" title="Expense documents" />
      </PageBody>
    </>
  );
}
