import { z } from "zod";
import {
  CHATBOT_RULES as R,
  type ChatbotSettings,
  type ChatbotSettingsInput,
} from "@/lib/api/types";
import { zInt, zText } from "@/lib/validation";

// The rules of the API for the settings of the assistant (48). The form
// holds text; the schema says what is wrong in the admin's words and makes
// the numbers the API wants. The names of the fields are those of the
// document, so a `VALIDATION_FAILED` answer lands on its field.

const DECIMAL = /^\d+(?:[.,]\d+)?$/;

/** A number with decimals, typed with a point or a comma. */
function zDecimal({
  min,
  max,
  decimals,
}: {
  min: number;
  max: number;
  decimals: number;
}) {
  return z.string().transform((value, context) => {
    const text = value.trim().replace(",", ".");
    if (!DECIMAL.test(text)) {
      context.addIssue({
        code: "custom",
        message: text === "" ? "Enter a number." : "This is not a number.",
      });
      return z.NEVER;
    }
    if ((text.split(".")[1]?.length ?? 0) > decimals) {
      context.addIssue({
        code: "custom",
        message: `At most ${decimals} decimals.`,
      });
      return z.NEVER;
    }
    const number = Number(text);
    if (number < min || number > max) {
      context.addIssue({
        code: "custom",
        message: `Between ${min.toLocaleString("en")} and ${max.toLocaleString("en")}.`,
      });
      return z.NEVER;
    }
    return number;
  });
}

/** A model id or an inference profile id of Amazon Bedrock, as the API checks it. */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9.:/_-]{2,199}$/;

const both = (max: number, what: string) =>
  z.object({
    en: zText(max, `Write ${what} in English.`),
    de: zText(max, `Write ${what} in German.`),
  });

export const chatbotSettingsSchema = z
  .object({
    name: both(R.nameMax, "the name"),
    welcome: both(R.welcomeMax, "the welcome message"),
    suggestions: z
      .array(both(R.suggestionMax, "the question"))
      .max(R.suggestionsMax, `At most ${R.suggestionsMax} questions.`),
    instructions: z
      .string()
      .trim()
      .max(R.instructionsMax, `At most ${R.instructionsMax} characters.`),
    model: z.object({
      id: z
        .string()
        .trim()
        .regex(MODEL_ID, "This is not a model id of Amazon Bedrock."),
      temperature: zDecimal(R.temperature),
      maxOutputTokens: zInt(R.maxOutputTokens),
      inputPricePerMillion: zDecimal(R.price),
      outputPricePerMillion: zDecimal(R.price),
    }),
    limits: z.object({
      messageLength: zInt(R.messageLength),
      messagesPerConversation: zInt(R.messagesPerConversation),
      historyMessages: zInt(R.historyMessages),
      dailyBudgetUsd: zDecimal(R.dailyBudgetUsd),
      monthlyBudgetUsd: zDecimal(R.monthlyBudgetUsd),
    }),
    retentionDays: zInt(R.retentionDays),
  })
  .superRefine((value, context) => {
    // The API refuses it too; said at the field before the request.
    if (value.limits.monthlyBudgetUsd < value.limits.dailyBudgetUsd) {
      context.addIssue({
        code: "custom",
        path: ["limits", "monthlyBudgetUsd"],
        message:
          "The budget of a month cannot be smaller than the budget of a day.",
      });
    }
  });

export type ChatbotFormValues = z.output<typeof chatbotSettingsSchema>;

/** The settings as the form holds them: every number as text. `enabled` has its own switch. */
export function chatbotDefaults(saved: ChatbotSettings) {
  return {
    name: { en: saved.name.en, de: saved.name.de },
    welcome: { en: saved.welcome.en, de: saved.welcome.de },
    suggestions: saved.suggestions.map(({ en, de }) => ({ en, de })),
    instructions: saved.instructions,
    model: {
      id: saved.model.id,
      temperature: String(saved.model.temperature),
      maxOutputTokens: String(saved.model.maxOutputTokens),
      inputPricePerMillion: String(saved.model.inputPricePerMillion),
      outputPricePerMillion: String(saved.model.outputPricePerMillion),
    },
    limits: {
      messageLength: String(saved.limits.messageLength),
      messagesPerConversation: String(saved.limits.messagesPerConversation),
      historyMessages: String(saved.limits.historyMessages),
      dailyBudgetUsd: String(saved.limits.dailyBudgetUsd),
      monthlyBudgetUsd: String(saved.limits.monthlyBudgetUsd),
    },
    retentionDays: String(saved.retentionDays),
  };
}

/** The entries of `values` that differ from `saved`. */
function differing<T extends object>(values: T, saved: T): Partial<T> {
  const patch: Partial<T> = {};
  for (const key of Object.keys(values) as (keyof T)[]) {
    if (values[key] !== saved[key]) patch[key] = values[key];
  }
  return patch;
}

const some = (part: object) => Object.keys(part).length > 0;

/**
 * What differs from the saved settings: the API takes any part, also
 * inside `name`, `welcome`, `model` and `limits`. The list of questions is
 * sent as a whole when anything of it changed.
 */
export function chatbotPatch(
  values: ChatbotFormValues,
  saved: ChatbotSettings,
): ChatbotSettingsInput {
  const patch: ChatbotSettingsInput = {};

  const name = differing(values.name, saved.name);
  if (some(name)) patch.name = name;
  const welcome = differing(values.welcome, saved.welcome);
  if (some(welcome)) patch.welcome = welcome;
  const model = differing(values.model, saved.model);
  if (some(model)) patch.model = model;
  const limits = differing(values.limits, saved.limits);
  if (some(limits)) patch.limits = limits;

  const sameQuestions =
    values.suggestions.length === saved.suggestions.length &&
    values.suggestions.every(
      (row, index) =>
        row.en === saved.suggestions[index]?.en &&
        row.de === saved.suggestions[index]?.de,
    );
  if (!sameQuestions) {
    patch.suggestions = values.suggestions.map(({ en, de }) => ({ en, de }));
  }
  if (values.instructions !== saved.instructions) {
    patch.instructions = values.instructions;
  }
  if (values.retentionDays !== saved.retentionDays) {
    patch.retentionDays = values.retentionDays;
  }
  return patch;
}
