import { z } from "zod";
import { TRUSTPILOT_RULES, type TrustpilotSettings } from "@/lib/api/types";
import { zInt } from "@/lib/validation";

// The Trustpilot setting (36). The form holds text; the schema says what is
// wrong in the admin's words and makes the numbers the API wants. The names
// of the fields are those of the API, so a `VALIDATION_FAILED` answer lands
// on its field. There is no field for a key or a secret: the account is on
// the server.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const trustpilotSettingsSchema = z.object({
  enabled: z.boolean(),
  invitations: z.object({
    enabled: z.boolean(),
    delayDays: zInt({ min: 0, max: TRUSTPILOT_RULES.delayDaysMax }),
    repeatAfterDays: zInt({
      min: 0,
      max: TRUSTPILOT_RULES.repeatAfterDaysMax,
    }),
    // The id of a template, or "" for the default of the account.
    templates: z.object({
      en: z.string().max(TRUSTPILOT_RULES.templateIdMax),
      de: z.string().max(TRUSTPILOT_RULES.templateIdMax),
    }),
    senderName: z
      .string()
      .trim()
      .max(
        TRUSTPILOT_RULES.senderNameMax,
        `At most ${TRUSTPILOT_RULES.senderNameMax} characters.`,
      ),
    replyTo: z
      .string()
      .trim()
      .max(TRUSTPILOT_RULES.emailMax, "This address is too long.")
      .refine(
        (value) => value === "" || EMAIL.test(value),
        "Enter an email address, or leave it empty for the company's.",
      ),
  }),
  display: z.object({
    reviews: z.boolean(),
    reviewCount: zInt({
      min: TRUSTPILOT_RULES.reviewCountMin,
      max: TRUSTPILOT_RULES.reviewCountMax,
    }),
    cacheMinutes: zInt({
      min: TRUSTPILOT_RULES.cacheMinutesMin,
      max: TRUSTPILOT_RULES.cacheMinutesMax,
    }),
  }),
});

export type TrustpilotFormValues = z.input<typeof trustpilotSettingsSchema>;
export type TrustpilotFormOutput = z.output<typeof trustpilotSettingsSchema>;

/** The saved setting as the form holds it: numbers as text, "none" as empty. */
export function settingsDefaults(
  saved: TrustpilotSettings,
): TrustpilotFormValues {
  const { invitations, display } = saved;
  return {
    enabled: saved.enabled,
    invitations: {
      enabled: invitations.enabled,
      delayDays: String(invitations.delayDays),
      repeatAfterDays: String(invitations.repeatAfterDays),
      templates: {
        en: invitations.templates.en ?? "",
        de: invitations.templates.de ?? "",
      },
      senderName: invitations.senderName ?? "",
      replyTo: invitations.replyTo ?? "",
    },
    display: {
      reviews: display.reviews,
      reviewCount: String(display.reviewCount),
      cacheMinutes: String(display.cacheMinutes),
    },
  };
}

const orNull = (value: string) => (value === "" ? null : value);

/** The whole setting for `PUT /trustpilot/settings`: an empty field is `null`. */
export function toSettings(values: TrustpilotFormOutput): TrustpilotSettings {
  const { invitations, display } = values;
  return {
    enabled: values.enabled,
    invitations: {
      enabled: invitations.enabled,
      delayDays: invitations.delayDays,
      repeatAfterDays: invitations.repeatAfterDays,
      templates: {
        en: orNull(invitations.templates.en),
        de: orNull(invitations.templates.de),
      },
      senderName: orNull(invitations.senderName),
      replyTo: orNull(invitations.replyTo),
    },
    display: {
      reviews: display.reviews,
      reviewCount: display.reviewCount,
      cacheMinutes: display.cacheMinutes,
    },
  };
}

/** What a number typed into "invite again after" means, or `null` while it is no number. */
export function repeatMeaning(text: string): string | null {
  const value = text.trim();
  if (!/^\d+$/.test(value)) return null;
  const days = Number(value);
  if (days === 0) return "Every delivered order is invited.";
  return `An address that was invited is not invited again for ${days.toLocaleString("en")} ${days === 1 ? "day" : "days"}, whatever it orders.`;
}

/** The rules of the test invitation: an address, a name that may stay empty, a language. */
export const testInvitationSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter the address the invitation goes to.")
    .max(TRUSTPILOT_RULES.emailMax, "This address is too long.")
    .refine((value) => EMAIL.test(value), "This is not an email address."),
  name: z
    .string()
    .trim()
    .max(
      TRUSTPILOT_RULES.senderNameMax,
      `At most ${TRUSTPILOT_RULES.senderNameMax} characters.`,
    ),
  locale: z.enum(["en", "de"]),
});

/** The domain of a shop without a path, as the lookup takes it. */
export const DOMAIN = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/** `https://www.radhefoods.de/` reads as `www.radhefoods.de`. */
export function cleanDomain(text: string): string {
  return text
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}
