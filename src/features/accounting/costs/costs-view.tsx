"use client";

import { PageBody, PageHeader } from "@/components/shell/page";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { DocumentList } from "@/features/accounting/documents/document-list";
import { ManualDocumentButton } from "@/features/accounting/documents/manual-dialog";
import { UploadDocumentsButton } from "@/features/accounting/documents/upload-dialog";
import {
  AccountingCan,
  AccountingPage,
} from "@/features/accounting/shared/access";
import { Drill } from "@/features/accounting/shared/entries";
import { cents, count } from "@/features/accounting/shared/format";
import { Statement } from "@/features/accounting/shared/parts";
import { SpanFilter, useSpan } from "@/features/accounting/shared/span";
import { api } from "@/lib/api/client";
import type {
  AccountingDeliveryCosts,
  AccountingSpanQuery,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { CostSummary, SectionCost, SupplierFigures } from "./summary-parts";

// The three tabs are three sections of the documents and three summaries;
// the one in use stands in the address (`?tab=supplier`).
const TABS = ["delivery", "supplier", "packaging"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABEL: Record<Tab, string> = {
  delivery: "Delivery",
  supplier: "Supplier",
  packaging: "Packaging",
};

/**
 * Delivery and Supplier Costs (38): delivery revenue against what the
 * carriers charged, goods bought against goods sold with the suppliers'
 * service charges, and packaging; each tab with the documents of its
 * section. Every figure is the API's (`GET costs/delivery`, `costs/supplier`,
 * `costs/packaging`); the panel adds nothing up.
 */
export function CostsView() {
  return (
    <AccountingPage>
      <Costs />
    </AccountingPage>
  );
}

/** What `costs/delivery` adds: what customers paid for delivery against the carriers. */
function DeliveryFigures({
  data,
  spanQuery,
}: {
  data: AccountingDeliveryCosts;
  spanQuery: AccountingSpanQuery | null;
}) {
  return (
    <Card>
      <CardHeader
        title="Delivery revenue against carrier costs"
        description="What customers paid for delivery, by invoice date, against what the carriers charged."
      />
      <CardBody>
        <Statement
          rows={[
            {
              label: "Delivery revenue, net",
              hint: `The span before: ${cents(data.previousRevenue.net)}`,
              value: (
                <Drill
                  amount={data.revenue.net}
                  title="Delivery revenue"
                  span={spanQuery}
                  filter={{ side: "income", kind: "delivery_revenue" }}
                />
              ),
            },
            {
              label: "Umsatzsteuer on delivery charges",
              hint: `The span before: ${cents(data.previousRevenue.vat)}`,
              value: cents(data.revenue.vat),
              indent: true,
            },
            {
              label: "Delivery revenue, gross",
              hint: `The span before: ${cents(data.previousRevenue.gross)}`,
              value: cents(data.revenue.gross),
              indent: true,
            },
            {
              label: "Delivery costs",
              hint: `Net plus the VAT that cannot be deducted. The span before: ${cents(data.previousTotals.amount)}`,
              value: (
                <SectionCost
                  data={data}
                  title="Delivery costs"
                  spanQuery={spanQuery}
                />
              ),
            },
            {
              label: "Profit on delivery",
              hint: "Net delivery revenue less the delivery costs",
              value: cents(data.profit),
              strong: true,
            },
            {
              label: "VAT balance of delivery",
              hint: "Umsatzsteuer on delivery charges less the deductible Vorsteuer of the carriers",
              value: cents(data.vatBalance),
            },
            {
              label: "Invoices of the shop without a delivery charge",
              value: count(data.freeDeliveryOrders),
            },
          ]}
        />
      </CardBody>
    </Card>
  );
}

function Costs() {
  const span = useSpan({ periods: true });
  const [state, setState] = useUrlState({
    tab: param.oneOfOr(TABS, "delivery"),
  });
  return (
    <>
      <PageHeader
        title="Delivery and Supplier Costs"
        description="Delivery revenue against what the carriers charged, the goods and service charges of suppliers, and packaging, by invoice date. Only an approved document counts."
        actions={
          <>
            {/* "Request permission" is offered once, on the upload. */}
            <AccountingCan permission="accounting.records">
              <ManualDocumentButton section={state.tab} />
            </AccountingCan>
            <UploadDocumentsButton section={state.tab} />
          </>
        }
      />
      <PageBody>
        <Tabs
          value={state.tab}
          onValueChange={(value) => setState({ tab: value as Tab })}
          className="flex flex-col gap-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList aria-label="Delivery and supplier costs">
              {TABS.map((tab) => (
                <TabsTrigger key={tab} value={tab}>
                  {TAB_LABEL[tab]}
                </TabsTrigger>
              ))}
            </TabsList>
            <SpanFilter span={span} />
          </div>
          <TabsContent value="delivery" className="flex flex-col gap-6">
            <CostSummary
              name="costs-delivery"
              span={span}
              load={api.accounting.summaries.delivery}
              label="Loading the delivery costs"
              what="Delivery costs"
              lead={(data) => (
                <DeliveryFigures data={data} spanQuery={span.query} />
              )}
            />
            <DocumentList section="delivery" title="Delivery documents" />
          </TabsContent>
          <TabsContent value="supplier" className="flex flex-col gap-6">
            <CostSummary
              name="costs-supplier"
              span={span}
              load={api.accounting.summaries.supplier}
              label="Loading the supplier costs"
              what="Supplier costs"
              lead={(data) => (
                <SupplierFigures data={data} spanQuery={span.query} />
              )}
            />
            <DocumentList section="supplier" title="Supplier documents" />
          </TabsContent>
          <TabsContent value="packaging" className="flex flex-col gap-6">
            <CostSummary
              name="costs-packaging"
              span={span}
              load={api.accounting.summaries.packaging}
              label="Loading the packaging costs"
              what="Packaging costs"
            />
            <DocumentList section="packaging" title="Packaging documents" />
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}
