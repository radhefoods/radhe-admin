"use client";

import { RequirePermission } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/controls";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { CHATBOT_TABS, CHATBOT_TAB_LABEL, type ChatbotTab } from "./chatbot";
import { ConversationsTab } from "./conversations-tab";
import { FiguresTab } from "./figures-tab";
import { SettingsTab } from "./settings-tab";
import { TryTab } from "./try-tab";

/**
 * The AI chatbot (48): one page, four tabs in the address. Reading needs
 * `chatbot.read`; saving the settings, trying a question and deleting a
 * conversation need `chatbot.manage`. The API asks the model and holds the
 * AWS keys: the panel has none and calls AWS nowhere.
 */
export function ChatbotView() {
  const [state, setState] = useUrlState({
    tab: param.oneOfOr(CHATBOT_TABS, "settings"),
  });
  return (
    <RequirePermission permission="chatbot.read">
      <PageHeader
        title="AI Chatbot"
        description="An AI assistant answers customers in a chat window of the shop: about products, delivery, payment and their orders. Here it is set up, tried, read and counted."
      />
      <PageBody>
        <Tabs
          value={state.tab}
          onValueChange={(value) => setState({ tab: value as ChatbotTab })}
        >
          <TabsList aria-label="AI chatbot" className="mb-4">
            {CHATBOT_TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {CHATBOT_TAB_LABEL[tab]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="settings">
            <SettingsTab />
          </TabsContent>
          <TabsContent value="try">
            <TryTab />
          </TabsContent>
          <TabsContent value="conversations">
            <ConversationsTab />
          </TabsContent>
          <TabsContent value="figures">
            <FiguresTab />
          </TabsContent>
        </Tabs>
      </PageBody>
    </RequirePermission>
  );
}
