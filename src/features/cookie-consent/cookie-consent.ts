// The form of the cookie consent settings (46) and the words around it.
// The version is the API's: the panel never sets it.

import { z } from "zod";
import {
  COOKIE_CATEGORIES,
  type CookieCategory,
  type CookieConsentInput,
  type CookieConsentSettings,
  type CookieText,
} from "@/lib/api/types";
import { zInt } from "@/lib/validation";

/** The longest text the API takes. */
export const COOKIE_TEXT_MAX = 600;

export const COOKIE_CATEGORY_LABEL: Record<CookieCategory, string> = {
  personalization: "Personalization",
  marketing: "Marketing",
  analytics: "Analytics",
};

/** A text of the banner: English is needed, an empty German text falls back to it. */
const zCookieText = z.object({
  en: z
    .string()
    .trim()
    .min(1, "The English text is required.")
    .max(COOKIE_TEXT_MAX, `At most ${COOKIE_TEXT_MAX} characters.`),
  de: z
    .string()
    .trim()
    .max(COOKIE_TEXT_MAX, `At most ${COOKIE_TEXT_MAX} characters.`),
});

const zTexts = { title: zCookieText, description: zCookieText };
const zCategory = z.object({ enabled: z.boolean(), ...zTexts });

export const cookieConsentSchema = z.object({
  enabled: z.boolean(),
  renewAfterDays: zInt({ min: 1, max: 730 }),
  keepRecordsDays: zInt({ min: 30, max: 3650 }),
  required: z.object(zTexts),
  categories: z.object({
    personalization: zCategory,
    marketing: zCategory,
    analytics: zCategory,
  }),
});

export type CookieConsentValues = z.output<typeof cookieConsentSchema>;

const textDefaults = (text: CookieText) => ({
  en: text.en,
  de: text.de ?? "",
});

/** The settings as the form holds them. */
export function cookieConsentDefaults(saved: CookieConsentSettings) {
  const category = (key: CookieCategory) => ({
    enabled: saved.categories[key].enabled,
    title: textDefaults(saved.categories[key].title),
    description: textDefaults(saved.categories[key].description),
  });
  return {
    enabled: saved.enabled,
    renewAfterDays: String(saved.renewAfterDays),
    keepRecordsDays: String(saved.keepRecordsDays),
    required: {
      title: textDefaults(saved.required.title),
      description: textDefaults(saved.required.description),
    },
    categories: {
      personalization: category("personalization"),
      marketing: category("marketing"),
      analytics: category("analytics"),
    },
  };
}

/** The form as `PUT /cookie-consent` takes it: an empty `de` removes the German text. */
export function toCookieConsentInput(
  values: CookieConsentValues,
): CookieConsentInput {
  return {
    enabled: values.enabled,
    renewAfterDays: values.renewAfterDays,
    keepRecordsDays: values.keepRecordsDays,
    required: values.required,
    categories: values.categories,
  };
}

/**
 * The kinds the form switches on that are off as saved. Saving them makes
 * the API ask every visitor again: nobody decided about a kind that was
 * not offered.
 */
export function kindsSwitchedOn(
  saved: CookieConsentSettings,
  values: Pick<CookieConsentValues, "categories">,
): CookieCategory[] {
  return COOKIE_CATEGORIES.filter(
    (category) =>
      values.categories[category].enabled &&
      !saved.categories[category].enabled,
  );
}

export function listOf(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A consent ID is a UUID; the API refuses anything else. */
export function isConsentId(text: string): boolean {
  return UUID.test(text.trim());
}

export const COOKIE_ACTION_LABEL: Record<string, string> = {
  accept_all: "Accepted all",
  decline_all: "Declined all",
  custom: "Chose by kind",
};

export const COOKIE_SOURCE_LABEL: Record<string, string> = {
  banner: "The banner",
  preferences: "The preferences",
};
