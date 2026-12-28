import type { Metadata } from "next";
import { ChatbotView } from "@/features/chatbot/chatbot-view";

export const metadata: Metadata = { title: "AI Chatbot" };

export default function Page() {
  return <ChatbotView />;
}
