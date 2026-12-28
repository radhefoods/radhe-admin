// The words and the small rules of the section "AI Chatbot" (48). The API
// asks the language model and holds the AWS keys: nothing here calls AWS,
// and no figure is worked out here.

import type {
  Chatbot,
  ChatbotFailureReason,
  ChatFallbackReason,
  Locale,
} from "@/lib/api/types";
import { LOCALE_LABEL } from "@/lib/format/names";
import type { Tone } from "@/lib/status";

export const CHATBOT_TABS = [
  "settings",
  "try",
  "conversations",
  "figures",
] as const;
export type ChatbotTab = (typeof CHATBOT_TABS)[number];

export const CHATBOT_TAB_LABEL: Record<ChatbotTab, string> = {
  settings: "Settings",
  try: "Try it",
  conversations: "Conversations",
  figures: "Figures",
};

/** Said wherever the server has no AWS keys for Bedrock. */
export const NOT_CONNECTED =
  "Not connected to AWS. The assistant cannot answer until the server has access to Amazon Bedrock.";

/** Where the steps at AWS are written down: a document of the repository, not a page of the panel. */
export const SETUP_GUIDE = "docs/reference/backend/aws-bedrock-setup.md";

const FAILURE_TEXT: Record<ChatbotFailureReason, string> = {
  access_denied:
    "AWS refused: the access rights of the server are missing or blocked",
  model_not_found: "The model id is not known in this region",
  throttled: "AWS limited the number of requests",
  timeout: "The model answered too slowly",
  invalid_request: "AWS refused the request",
  unavailable: "The model could not be reached",
};

/** Why the model did not answer. A reason the panel does not know is shown as its plain name. */
export function failureText(reason: string | null | undefined): string {
  if (!reason) return "The API gave no reason";
  return FAILURE_TEXT[reason as ChatbotFailureReason] ?? reason;
}

const FALLBACK_TEXT: Record<ChatFallbackReason, string> = {
  ai_unavailable: "The model did not answer",
  budget_reached: "Budget used up",
  no_answer: "No answer found",
};

/** Why an answer is a fallback; an unknown reason as its plain name. */
export function fallbackText(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return FALLBACK_TEXT[reason as ChatFallbackReason] ?? reason;
}

/** "English", "German", or the code of a language that came later. */
export function chatLanguage(locale: string): string {
  return LOCALE_LABEL[locale as Locale] ?? locale;
}

/**
 * US dollars, as the bill of AWS is in dollars: a dollar sign and up to
 * four decimals ("$0.0123", "$1.00"). Not cents and not euros.
 */
export function formatUsd(value: number): string {
  return `$${value.toLocaleString("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })}`;
}

/** The cost of one test answer: six decimals, always ("$0.000152"). */
export function formatUsdExact(value: number): string {
  return `$${value.toLocaleString("en", {
    minimumFractionDigits: 6,
    maximumFractionDigits: 6,
  })}`;
}

/** "1,840 ms" */
export const formatMs = (value: number) => `${value.toLocaleString("en")} ms`;

export type ChatbotStateKey = "not_connected" | "off" | "exhausted" | "active";

export interface ChatbotState {
  key: ChatbotStateKey;
  label: string;
  tone: Tone;
  text: string;
}

/** The state of the assistant in words, from `status` and the main switch. */
export function chatbotState({
  settings,
  status,
}: Pick<Chatbot, "settings" | "status">): ChatbotState {
  if (!status.configured) {
    return {
      key: "not_connected",
      label: "Not connected",
      tone: "danger",
      text: NOT_CONNECTED,
    };
  }
  if (!settings.enabled) {
    return {
      key: "off",
      label: "Switched off",
      tone: "neutral",
      text: "The shop shows no chat. The assistant can still be tried on the tab “Try it”.",
    };
  }
  if (status.spend.exhausted) {
    return {
      key: "exhausted",
      label: "Budget used up",
      tone: "attention",
      text: "Budget used up: customers are pointed to customer support until the next day or month.",
    };
  }
  return {
    key: "active",
    label: "Active",
    tone: "success",
    text: status.region
      ? `Customers are answered now. The model is called in the AWS region ${status.region}.`
      : "Customers are answered now.",
  };
}
