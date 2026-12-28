// Section 48: the AI chatbot. The settings with whether it can answer,
// the whole text the model is given, a test question, the conversations
// of customers, and the figures of a period. No AWS key and no call to
// AWS is here: the API asks the model.

import type { Query } from "../http";
import type { SessionTransport } from "../session";
import type {
  Chatbot,
  ChatbotAnalytics,
  ChatbotAnalyticsQuery,
  ChatbotPrompt,
  ChatbotSettingsInput,
  ChatbotTestInput,
  ChatbotTestResult,
  ChatConversationDetail,
  ChatConversationList,
  ChatConversationQuery,
  Id,
  Locale,
} from "../types";

export function chatbotApi({ request }: SessionTransport) {
  const base = "/v1/admin/chatbot";
  return {
    /** `settings`, `status` (whether it can answer, the spend, the last failure) and the fixed `rules`. */
    settings: (signal?: AbortSignal) =>
      request<{ chatbot: Chatbot }>(`${base}/settings`, { signal }),

    /**
     * Any part of the settings; what is left out stays, also inside
     * `name`, `welcome`, `model` and `limits`. `suggestions` is replaced
     * as a whole. `400 VALIDATION_FAILED` with the fields.
     */
    putSettings: (input: ChatbotSettingsInput) =>
      request<{ chatbot: Chatbot }>(`${base}/settings`, {
        method: "PUT",
        body: input,
      }),

    /** The whole text the model is given now, for a visitor, and what it can look up. */
    prompt: (locale: Locale, signal?: AbortSignal) =>
      request<{ prompt: ChatbotPrompt }>(`${base}/prompt`, {
        query: { locale },
        signal,
      }),

    /**
     * A question from the panel, answered as a visitor is answered, also
     * while the assistant is off. Nothing is kept but the cost, which
     * counts towards the budget. `409 CHATBOT_NOT_CONFIGURED`;
     * `503 CHATBOT_TEST_FAILED` with `details { reason, message }`.
     */
    test: (input: ChatbotTestInput) =>
      request<ChatbotTestResult>(`${base}/test`, {
        method: "POST",
        body: input,
      }),

    /** The conversations, newest first, by cursor. */
    conversations: (query: ChatConversationQuery = {}, signal?: AbortSignal) =>
      request<ChatConversationList>(`${base}/conversations`, {
        query: query as Query,
        signal,
      }),

    /** One conversation with every message. `404 CHAT_CONVERSATION_NOT_FOUND`. */
    conversation: (id: Id, signal?: AbortSignal) =>
      request<{ conversation: ChatConversationDetail }>(
        `${base}/conversations/${id}`,
        { signal },
      ),

    /** `204`. The figures of the day stay: they name nobody. */
    removeConversation: (id: Id) =>
      request<void>(`${base}/conversations/${id}`, { method: "DELETE" }),

    /** The figures of a period, with the ranges of the dashboard (21). */
    analytics: (query: ChatbotAnalyticsQuery = {}, signal?: AbortSignal) =>
      request<ChatbotAnalytics>(`${base}/analytics`, {
        query: query as Query,
        signal,
      }),
  };
}
