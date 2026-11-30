"use client";

import { RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { Alert } from "@/components/ui/surface";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { ConnectionTab } from "./connection-tab";
import { InvitationsTab } from "./invitations-tab";
import { useTrustpilotStatus } from "./queries";
import { SettingsTab } from "./settings-tab";
import { StatisticsTab } from "./statistics-tab";

const TABS = ["connection", "settings", "statistics", "invitations"] as const;
type Tab = (typeof TABS)[number];

const LABELS: Record<Tab, string> = {
  connection: "Connection",
  settings: "Settings",
  statistics: "Statistics",
  invitations: "Invitations",
};

/**
 * Trustpilot (36): one page, four tabs in the address. A page of its own
 * next to the order reviews, because the two are different things: order
 * reviews are written in the shop and moderated here; Trustpilot reviews
 * are about the company and live on Trustpilot. Reading needs
 * `reviews.read`, every action `reviews.manage`.
 *
 * The integration is off until the account is on the server, the
 * connection was tested and an admin switches it on. The page works in
 * every one of those states, so that everything can be prepared.
 */
export function TrustpilotView() {
  const [state, setState] = useUrlState({
    tab: param.oneOfOr(TABS, "connection"),
  });
  const status = useTrustpilotStatus().data;
  const notSetUp = status ? status.missing.display.length > 0 : false;

  return (
    <RequirePermission permission="reviews.read">
      <PageHeader
        title="Trustpilot"
        description="A few days after a delivery Trustpilot emails the customer an invitation to review Radhe Foods, and the shop shows the TrustScore and the newest reviews. Every customer is invited alike, and nothing is given for a review. This is separate from the order reviews of the shop."
      />
      <PageBody className="gap-4">
        {status && notSetUp ? (
          <Alert
            tone="warning"
            title="The Trustpilot account is not on the server yet"
            actions={
              state.tab === "connection" ? null : (
                <Button onClick={() => setState({ tab: "connection" })}>
                  Open the connection
                </Button>
              )
            }
          >
            Nothing can be switched on until it is. The settings can be prepared
            in the meantime.
          </Alert>
        ) : status && !status.enabled ? (
          <Alert tone="info" title="Switched off">
            The shop shows no Trustpilot figures and nobody is invited. Test the
            connection, check the settings, then switch it on.
          </Alert>
        ) : status && !status.invitationsEnabled ? (
          <Alert tone="info" title="Invitations are switched off">
            The shop shows the figures of the profile. Delivered orders get no
            invitation until invitations are switched on in the settings.
          </Alert>
        ) : null}

        <Tabs
          value={state.tab}
          onValueChange={(value) => setState({ tab: value as Tab })}
        >
          <TabsList aria-label="Trustpilot" className="mb-4">
            {TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {LABELS[tab]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="connection">
            <ConnectionTab />
          </TabsContent>
          <TabsContent value="settings">
            <SettingsTab />
          </TabsContent>
          <TabsContent value="statistics">
            <StatisticsTab />
          </TabsContent>
          <TabsContent value="invitations">
            <InvitationsTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </RequirePermission>
  );
}
