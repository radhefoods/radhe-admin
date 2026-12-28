// Section 48: the AI chatbot. An assistant answers customers in a chat
// window of the shop, with a language model at Amazon Bedrock. The API asks
// the model and holds the AWS keys; the panel configures the assistant,
// tries it, reads conversations and shows figures.
//
// Amounts that end in `Usd` are US dollars with up to six decimals: not
// cents and not euros. They are the shop's own count of what the model
// cost; the bill of AWS is what is owed.

import type { AnalyticsQuery, AnalyticsRange, Kpi } from "./analytics";
import type { CustomerRef, Id, IsoDateTime, Locale } from "./common";

/** One question button of the chat window. */
export type ChatbotSuggestion = Record<Locale, string>;

export interface ChatbotModelSettings {
  /** A model id or inference profile id of Amazon Bedrock. */
  id: string;
  /** 0 to 1. */
  temperature: number;
  /** 100 to 2000: the longest answer the model may write. */
  maxOutputTokens: number;
  /** US dollars per million tokens read, 0 to 1000. */
  inputPricePerMillion: number;
  /** US dollars per million tokens written, 0 to 1000. */
  outputPricePerMillion: number;
}

export interface ChatbotLimits {
  /** 50 to 2000 characters of one message of a customer. */
  messageLength: number;
  /** 1 to 100 messages of a customer in one conversation. */
  messagesPerConversation: number;
  /** 0 to 40 earlier messages the model is given with a new one. */
  historyMessages: number;
  /** 0.01 to 1000 US dollars. */
  dailyBudgetUsd: number;
  /** 0.01 to 10000 US dollars, not below the day. */
  monthlyBudgetUsd: number;
}

/** What the panel edits (`settings` of `GET /chatbot/settings`). */
export interface ChatbotSettings {
  /** Whether the shop shows the chat. Without AWS keys it stays off whatever this says. */
  enabled: boolean;
  /** 1 to 40 characters. */
  name: Record<Locale, string>;
  /** 1 to 600 characters. */
  welcome: Record<Locale, string>;
  /** At most 6, each language 1 to 120 characters; in the order to show. */
  suggestions: ChatbotSuggestion[];
  /** Up to 4000 characters, added to the fixed rules. */
  instructions: string;
  model: ChatbotModelSettings;
  limits: ChatbotLimits;
  /** 1 to 365 days after its last message until a conversation is deleted. */
  retentionDays: number;
}

/** The limits of the settings (48), for the forms. */
export const CHATBOT_RULES = {
  nameMax: 40,
  welcomeMax: 600,
  suggestionsMax: 6,
  suggestionMax: 120,
  instructionsMax: 4000,
  modelIdMax: 200,
  temperature: { min: 0, max: 1, decimals: 2 },
  maxOutputTokens: { min: 100, max: 2000 },
  price: { min: 0, max: 1000, decimals: 4 },
  messageLength: { min: 50, max: 2000 },
  messagesPerConversation: { min: 1, max: 100 },
  historyMessages: { min: 0, max: 40 },
  dailyBudgetUsd: { min: 0.01, max: 1000, decimals: 2 },
  monthlyBudgetUsd: { min: 0.01, max: 10_000, decimals: 2 },
  retentionDays: { min: 1, max: 365 },
  /** `history` of a test question. */
  testHistoryMax: 20,
  /** A test question. */
  testMessageMax: 2000,
} as const;

/** What the model has cost beside the budgets, as it stands now. */
export interface ChatbotSpend {
  todayUsd: number;
  monthUsd: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  /** True: a budget is used up and the model is not asked. */
  exhausted: boolean;
}

/** Why the model did not answer (`lastFailure.reason`, `details.reason` of a failed test). */
export const CHATBOT_FAILURE_REASONS = [
  "access_denied",
  "model_not_found",
  "throttled",
  "timeout",
  "invalid_request",
  "unavailable",
] as const;
export type ChatbotFailureReason = (typeof CHATBOT_FAILURE_REASONS)[number];

export interface ChatbotFailure {
  at: IsoDateTime;
  reason: ChatbotFailureReason | (string & {});
  /** What AWS said. */
  message: string;
}

export interface ChatbotStatus {
  /** The server has AWS keys for Bedrock. False: the assistant stays off. */
  configured: boolean;
  /** The AWS region the model is called in; `null` without keys. */
  region: string | null;
  /** Customers are answered now. */
  active: boolean;
  spend: ChatbotSpend;
  /** The last time the model did not answer since the server started. */
  lastFailure: ChatbotFailure | null;
}

/** `chatbot` of `GET` and `PUT /chatbot/settings`. */
export interface Chatbot {
  settings: ChatbotSettings;
  status: ChatbotStatus;
  /** The fixed rules of the assistant as text, read-only. */
  rules: string;
}

/**
 * `PUT /chatbot/settings`: any part. A part that is left out stays, also
 * inside `name`, `welcome`, `model` and `limits`; `suggestions` is replaced
 * as a whole.
 */
export interface ChatbotSettingsInput {
  enabled?: boolean;
  name?: Partial<Record<Locale, string>>;
  welcome?: Partial<Record<Locale, string>>;
  suggestions?: ChatbotSuggestion[];
  instructions?: string;
  model?: Partial<ChatbotModelSettings>;
  limits?: Partial<ChatbotLimits>;
  retentionDays?: number;
}

/** `prompt` of `GET /chatbot/prompt`: the whole text the model is given now, for a visitor. */
export interface ChatbotPrompt {
  locale: Locale;
  model: string;
  system: string;
  tools: { name: string; description: string }[];
}

export const CHAT_ROLES = ["customer", "assistant"] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

export const CHAT_REPLY_KINDS = ["answer", "fallback"] as const;
export type ChatReplyKind = (typeof CHAT_REPLY_KINDS)[number];

/** Why a fallback was given, as kept with a message. */
export const CHAT_FALLBACK_REASONS = [
  "ai_unavailable",
  "budget_reached",
  "no_answer",
] as const;
export type ChatFallbackReason = (typeof CHAT_FALLBACK_REASONS)[number];

/** A product card under an answer, as a customer sees it. Prices are cents with VAT. */
export interface ChatProductCard {
  productId: Id;
  variantId: Id;
  /** The address of the product page of the shop in the language of the answer. */
  slug: string;
  name: string;
  /** The name with the pack size. */
  displayName: string;
  brand: string | null;
  packSize: { value: number; unit: string; label: string };
  pricing: {
    currency: string;
    price: number;
    regularPrice: number;
    onSale: boolean;
    discountPercent: number;
  };
  canOrder: boolean;
  /** The picture as every product list of the shop gives it, or `null`. Not shown by the panel. */
  image: unknown;
}

/** How to reach customer support; each `null` when the shop does not state it. */
export interface ChatSupport {
  name: string | null;
  email: string | null;
  phone: string | null;
  openingDays: string | null;
  openingHours: string | null;
}

/** One earlier turn of a test (`history`). */
export interface ChatbotTestTurn {
  role: ChatRole;
  text: string;
}

/** `POST /chatbot/test`. `history` holds at most 20 entries. */
export interface ChatbotTestInput {
  message: string;
  locale?: Locale;
  history?: ChatbotTestTurn[];
}

export interface ChatbotTestReply {
  kind: ChatReplyKind | (string & {});
  text: string;
  products: ChatProductCard[];
  support: ChatSupport | null;
}

/** What a test answer took. */
export interface ChatbotTestDebug {
  model: string;
  region: string | null;
  language: Locale | (string & {});
  /** Calls of the model, tool rounds included. */
  requests: number;
  tools: string[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface ChatbotTestResult {
  reply: ChatbotTestReply;
  debug: ChatbotTestDebug;
}

export const CHAT_CUSTOMER_FILTERS = ["account", "guest"] as const;
export type ChatCustomerFilter = (typeof CHAT_CUSTOMER_FILTERS)[number];

export interface ChatConversationFilters {
  /** `account`: of signed-in customers. `guest`: of visitors. */
  customer?: ChatCustomerFilter;
  customerId?: Id;
  handover?: boolean;
  unhelpful?: boolean;
  locale?: Locale;
}

export interface ChatConversationQuery extends ChatConversationFilters {
  limit?: number;
  cursor?: string;
}

/** A row of `GET /chatbot/conversations`. */
export interface ChatConversation {
  id: Id;
  startedAt: IsoDateTime;
  lastMessageAt: IsoDateTime;
  locale: Locale | (string & {});
  /** The account of the customer; `null` for a visitor. */
  customer: CustomerRef | null;
  /** Messages of the customer. */
  messageCount: number;
  /** The beginning of the first question. */
  firstMessage: string | null;
  /** An answer pointed to customer support. */
  handover: boolean;
  /** An answer was rated as not helpful. */
  unhelpful: boolean;
  costUsd: number;
}

export interface ChatConversationList {
  items: ChatConversation[];
  nextCursor: string | null;
}

/** A product card as a conversation keeps it for the panel. */
export interface ChatMessageProduct {
  productId: Id;
  variantId: Id;
  displayName: string;
  slug: string;
}

export interface ChatCustomerMessage {
  id: string;
  role: "customer";
  text: string;
  at: IsoDateTime;
}

export interface ChatAssistantMessage {
  id: string;
  role: "assistant";
  text: string;
  at: IsoDateTime;
  kind: ChatReplyKind | (string & {});
  /** Of a fallback, else `null`. */
  reason: ChatFallbackReason | (string & {}) | null;
  handover: boolean;
  products: ChatMessageProduct[];
  tools: string[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  /** The rating of the customer; `null`: not rated. */
  helpful: boolean | null;
}

export type ChatMessage = ChatCustomerMessage | ChatAssistantMessage;

/** `conversation` of `GET /chatbot/conversations/{id}`. */
export interface ChatConversationDetail extends ChatConversation {
  usage: { requests: number; inputTokens: number; outputTokens: number };
  messages: ChatMessage[];
}

/** The ranges of the dashboard (21). */
export type ChatbotAnalyticsQuery = AnalyticsQuery;

export interface ChatbotNamedCount {
  name: string;
  count: number;
}

export interface ChatbotSeriesPoint {
  /** The first day of the bucket. */
  date: string;
  conversations: number;
  messages: number;
  handovers: number;
  costUsd: number;
}

/** `GET /chatbot/analytics`. Numbers only: no text and no person. */
export interface ChatbotAnalytics {
  range: AnalyticsRange;
  conversations: Kpi;
  messages: Kpi;
  customerConversations: number;
  guestConversations: number;
  /** `null` for a period without a conversation. */
  messagesPerConversation: number | null;
  /** Answers of the model, and answers given without it. */
  answers: number;
  fallbacks: number;
  handovers: Kpi;
  /** Percent of all answers that pointed to customer support; `null` without an answer. */
  handoverRate: number | null;
  /** Times the model did not answer. */
  failures: number;
  feedback: {
    helpful: number;
    unhelpful: number;
    /** Percent of the rated answers that helped; `null` while none is rated. */
    helpfulRate: number | null;
  };
  usage: {
    requests: number;
    inputTokens: number;
    outputTokens: number;
    /** Questions sent from the panel. Their cost is in `costUsd`. */
    tests: number;
    costUsd: Kpi;
    /** `null` for a period without a conversation. */
    costPerConversationUsd: number | null;
  };
  languages: ChatbotNamedCount[];
  tools: ChatbotNamedCount[];
  series: ChatbotSeriesPoint[];
  /** The budget as it stands now, whatever the range. */
  spend: ChatbotSpend;
}
