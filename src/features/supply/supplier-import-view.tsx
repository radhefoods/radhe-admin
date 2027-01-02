"use client";

import { RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Alert } from "@/components/ui/surface";
import { useCan } from "@/lib/auth/auth-provider";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { ImportHistory } from "./import-history";
import { useSupplierItemCounts } from "./import-queries";
import { ImportWizard } from "./import-wizard";
import { REVIEW_SEARCH_MAX, ReviewList } from "./review-list";

const TABS = ["import", "review"] as const;
/** The review list shows what the supplier has in stock, or every line. */
const STOCK = ["in", "all"] as const;

/**
 * Supplier CSV Import (51, 52): the upload of the supplier's daily stock
 * file as a stepper, the history of the uploads with their lists under it,
 * and the review list beside it. Reading needs `catalog.read`; the upload, "take back" and
 * every decision of the review list need `catalog.manage`.
 */
export function SupplierImportView() {
  // Nothing is asked of the API for a role the page is closed to.
  return (
    <RequirePermission permission="catalog.read">
      <ImportPage />
    </RequirePermission>
  );
}

function ImportPage() {
  const [state, setState] = useUrlState({
    tab: param.oneOfOr(TABS, "import"),
    list: param.text(60),
    q: param.text(REVIEW_SEARCH_MAX),
    stock: param.oneOfOr(STOCK, "in"),
    // The upload whose lists are open: a refresh shows them again.
    lists: param.id(),
  });
  const can = useCan();
  const counts = useSupplierItemCounts();

  return (
    <>
      <PageHeader
        title="Supplier CSV Import"
        description="Upload the supplier's daily stock file. It updates stock, buying prices and empty barcodes of the pack sizes the shop has, and never a selling price."
      />
      <PageBody>
        <Tabs
          value={state.tab}
          onValueChange={(tab) =>
            setState({
              tab: tab === "review" ? "review" : "import",
              list: "",
              q: "",
            })
          }
          className="flex flex-col gap-4"
        >
          <TabsList aria-label="Supplier CSV Import">
            <TabsTrigger value="import">Import</TabsTrigger>
            <TabsTrigger value="review">
              Review list
              {counts.data ? (
                <span className="text-ink-subtle tabular">
                  {counts.data.review.toLocaleString("en")}
                  {counts.data.reviewInStock !== undefined
                    ? ` · ${counts.data.reviewInStock.toLocaleString("en")} in stock`
                    : ""}
                </span>
              ) : null}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="import" className="flex flex-col gap-6">
            {can("catalog.manage") ? (
              <ImportWizard onReviewList={() => setState({ tab: "review" })} />
            ) : (
              <Alert tone="info" title="You can look, not upload">
                Uploading the supplier&apos;s file needs the permission to
                manage the catalogue. The history and the review list are shown
                to you as they are.
              </Alert>
            )}
            <ImportHistory
              openId={state.lists}
              onOpen={(lists) => setState({ lists })}
            />
          </TabsContent>
          <TabsContent value="review">
            <ReviewList
              filter={state.list || "all"}
              q={state.q}
              inStock={state.stock === "in"}
              onInStock={(inStock) =>
                setState({ stock: inStock ? "in" : "all" })
              }
              onFilter={(list) =>
                setState({ list: list === "all" ? "" : list })
              }
              onSearch={(q) => setState({ q })}
            />
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}
