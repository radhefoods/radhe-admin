"use client";

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  ChatbotAnalyticsQuery,
  ChatbotSettingsInput,
  ChatbotTestInput,
  ChatConversationFilters,
  ChatConversationQuery,
  Id,
  Locale,
} from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/** How many conversations one request brings. */
const PAGE_SIZE = 25;

const ANALYTICS = ["chatbot", "analytics"] as const;
const PROMPT = ["chatbot", "prompt"] as const;
const LISTS = ["chatbot", "conversations", "list"] as const;

/** The settings of the assistant with whether it can answer and the fixed rules. */
export function useChatbot() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.chatbot.settings,
    queryFn: async ({ signal }) => (await api.chatbot.settings(signal)).chatbot,
    enabled: can("chatbot.read"),
  });
}

/** Saves a part of the settings; the API answers the whole, with the status as it is then. */
export function useSaveChatbot() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: ChatbotSettingsInput) =>
      (await api.chatbot.putSettings(input)).chatbot,
    onSuccess: (chatbot) => {
      client.setQueryData(queryKeys.chatbot.settings, chatbot);
      // The budgets of the figures and the text the model is given follow the settings.
      void client.invalidateQueries({ queryKey: ANALYTICS });
      void client.invalidateQueries({ queryKey: PROMPT });
    },
  });
}

/** The whole text the model is given now, read when the dialog opens. */
export function useChatbotPrompt(locale: Locale, enabled: boolean) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.chatbot.prompt(locale),
    queryFn: async ({ signal }) =>
      (await api.chatbot.prompt(locale, signal)).prompt,
    enabled: enabled && can("chatbot.read"),
    // The shop facts in it follow the settings of the shop: read it fresh.
    staleTime: 0,
  });
}

/**
 * A test question. Its cost counts towards the budget, and a failure is
 * the "last failure" of the status: both are read again afterwards.
 */
export function useTestChatbot() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ChatbotTestInput) => api.chatbot.test(input),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.chatbot.settings });
      void client.invalidateQueries({ queryKey: ANALYTICS });
    },
  });
}

/** The conversations by cursor: "load more". */
export function useChatConversations(filters: ChatConversationFilters) {
  const can = useCan();
  const query: ChatConversationQuery = { ...filters, limit: PAGE_SIZE };
  return useInfiniteQuery({
    queryKey: queryKeys.chatbot.conversationList(query),
    queryFn: ({ pageParam, signal }) =>
      api.chatbot.conversations({ ...query, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled: can("chatbot.read"),
  });
}

/** One conversation with every message. */
export function useChatConversation(id: Id) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.chatbot.conversation(id),
    queryFn: async ({ signal }) =>
      (await api.chatbot.conversation(id, signal)).conversation,
    enabled: can("chatbot.read"),
    // A deleted conversation stays deleted: do not ask for it again and again.
    retry: false,
  });
}

/** Deletes a conversation; the lists are read again. */
export function useDeleteChatConversation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: Id) => api.chatbot.removeConversation(id),
    onSuccess: () => client.invalidateQueries({ queryKey: LISTS }),
  });
}

/** The figures of a period. */
export function useChatbotAnalytics(
  query: ChatbotAnalyticsQuery,
  enabled = true,
) {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.chatbot.analytics(query),
    queryFn: ({ signal }) => api.chatbot.analytics(query, signal),
    placeholderData: keepPreviousData,
    enabled: enabled && can("chatbot.read"),
  });
}
