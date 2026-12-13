"use client";

import { PageBody, PageHeader } from "@/components/shell/page";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { AccountingPage } from "../shared/access";
import { CategoriesTab } from "./categories-tab";
import { ListsTab } from "./lists-tab";
import { SettingsTab } from "./settings-tab";

const TABS = ["settings", "categories", "lists"] as const;
type Tab = (typeof TABS)[number];

const LABELS: Record<Tab, string> = {
  settings: "Settings",
  categories: "Categories",
  lists: "Lists",
};

const TAB_PARAMS = { tab: param.oneOfOr(TABS, "settings") };

/**
 * Accounting Settings (38, section 18): how the business is taxed, the
 * cost categories with their subcategories, and the lists the forms choose
 * from. One page, three tabs in the address. Everyone who gets in reads;
 * every button follows the permission of its route.
 */
export function AccountingSettingsView() {
  return (
    <AccountingPage>
      <Settings />
    </AccountingPage>
  );
}

function Settings() {
  const [state, setState] = useUrlState(TAB_PARAMS);
  return (
    <>
      <PageHeader
        title="Accounting Settings"
        description="How the business is taxed, the categories every cost is filed under, and the lists the forms choose from."
      />
      <PageBody>
        <Tabs
          value={state.tab}
          onValueChange={(value) => setState({ tab: value as Tab })}
        >
          <TabsList aria-label="Accounting Settings" className="mb-4">
            {TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {LABELS[tab]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="settings">
            <SettingsTab />
          </TabsContent>
          <TabsContent value="categories">
            <CategoriesTab />
          </TabsContent>
          <TabsContent value="lists">
            <ListsTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </>
  );
}
