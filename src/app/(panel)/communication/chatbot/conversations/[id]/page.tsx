import type { Metadata } from "next";
import { ConversationView } from "@/features/chatbot/conversation-view";

export const metadata: Metadata = { title: "Conversation" };

export default function Page() {
  return <ConversationView />;
}
