"use client";

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { PageBody, PageHeader } from "@/components/shell/page";
import { CountBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { useAccountingAccess } from "@/lib/auth/accounting-access";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { AccountingPage, RequestPermissionDialog } from "../shared/access";
import { AdvisersTab, useAccessOverview } from "./advisers";
import { AuditLog } from "./audit-log";
import { OwnAccess } from "./own-access";
import { RequestsTab } from "./requests";

const TABS = ["access", "requests", "audit"] as const;
type Tab = (typeof TABS)[number];

const TAB_PARAMS = { tab: param.oneOfOr(TABS, "access") };

/**
 * Steuerberater Access (38, section 17). Someone with `accounting.access`
 * (the owner) manages the tax advisers, answers their requests and reads
 * the history. A tax adviser sees what they may do, asks for more and
 * follows their own requests; nothing of the management is shown to them.
 */
export function AccessView() {
  return (
    <AccountingPage>
      <Access />
    </AccountingPage>
  );
}

function Access() {
  const { can } = useAccountingAccess();
  // What is shown follows the permission the API lists, never the role.
  const manages = can("accounting.access");
  const [state, setState] = useUrlState(TAB_PARAMS);
  const overview = useAccessOverview(manages);
  const [asking, setAsking] = useState(false);

  const labels: Record<Tab, string> = {
    access: manages ? "Tax advisers" : "Your permissions",
    requests: manages ? "Requests" : "Your requests",
    audit: "History of changes",
  };
  const waiting = manages ? (overview.data?.pendingRequests ?? 0) : 0;

  return (
    <>
      <PageHeader
        title="Steuerberater Access"
        description={
          manages
            ? "Who of your tax advisers may change what in the books, their requests for more, and every change that was made."
            : "What you may do in the books, what you asked the owner for, and every change that was made."
        }
        actions={
          manages ? null : (
            <Button icon={<KeyRound />} onClick={() => setAsking(true)}>
              Request permission
            </Button>
          )
        }
      />
      <PageBody>
        <Tabs
          value={state.tab}
          onValueChange={(value) => setState({ tab: value as Tab })}
        >
          <TabsList aria-label="Steuerberater Access" className="mb-4">
            {TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {labels[tab]}
                {tab === "requests" ? (
                  <>
                    <CountBadge count={waiting} tone="attention" />
                    {waiting > 0 ? (
                      <span className="sr-only">waiting for an answer</span>
                    ) : null}
                  </>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="access">
            {manages ? <AdvisersTab /> : <OwnAccess />}
          </TabsContent>
          <TabsContent value="requests">
            <RequestsTab manages={manages} />
          </TabsContent>
          <TabsContent value="audit">
            <AuditLog />
          </TabsContent>
        </Tabs>
      </PageBody>

      {asking ? (
        <RequestPermissionDialog wanted={[]} onClose={() => setAsking(false)} />
      ) : null}
    </>
  );
}
