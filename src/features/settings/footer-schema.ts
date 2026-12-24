import { z } from "zod";
import {
  FOOTER_RULES,
  SOCIAL_NETWORKS,
  type CompanySettings,
  type FooterSettings,
  type FooterTextInput,
  type SocialLink,
  type SocialNetwork,
} from "@/lib/api/types";
import { translatedDefaults } from "@/lib/validation";
import { MAX_ADDRESS_LINES, companySchema } from "./company-section";
import type { FooterContactInput } from "./queries";

// The rules of the API for the footer of the shop
// (docs/reference/backend/footer.md, sections 1 and 3): social media links
// saved as a whole list, two short opening texts, and four fields of the
// company details.

const { urlMaxLength, textMaxLength } = FOOTER_RULES;

/** What a site is called in the panel. */
export const NETWORK_LABEL: Record<SocialNetwork, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X (Twitter)",
  reddit: "Reddit",
  youtube: "YouTube",
};

/** "Instagram, Facebook, X (Twitter), Reddit and YouTube". */
export function networkNames(): string {
  const names = SOCIAL_NETWORKS.map((network) => NETWORK_LABEL[network]);
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

// --- Social media links -----------------------------------------------------------

/** The sites that have no link yet, in the order of the API. */
export function freeNetworks(links: readonly SocialLink[]): SocialNetwork[] {
  return SOCIAL_NETWORKS.filter(
    (network) => !links.some((link) => link.network === network),
  );
}

/** The list with a link added last, or put in the place of the one of its site. */
export function withLink(
  links: readonly SocialLink[],
  link: SocialLink,
): SocialLink[] {
  return links.some((entry) => entry.network === link.network)
    ? links.map((entry) => (entry.network === link.network ? link : entry))
    : [...links, link];
}

export function withoutLink(
  links: readonly SocialLink[],
  network: SocialNetwork,
): SocialLink[] {
  return links.filter((entry) => entry.network !== network);
}

/** The links in the order of `networks`; a site that is not named is left out. */
export function inOrder(
  links: readonly SocialLink[],
  networks: readonly string[],
): SocialLink[] {
  return networks.flatMap((network) => {
    const found = links.find((entry) => entry.network === network);
    return found ? [found] : [];
  });
}

/** A whole `https://` address: a host, and no spaces. */
function isHttpsAddress(value: string): boolean {
  if (!/^https:\/\/\S+$/.test(value)) return false;
  try {
    return new URL(value).hostname !== "";
  } catch {
    return false;
  }
}

export const linkSchema = z.object({
  network: z.enum(SOCIAL_NETWORKS, "Choose the site."),
  url: z
    .string()
    .trim()
    .min(1, "Enter the address of the profile.")
    .max(
      urlMaxLength,
      `At most ${urlMaxLength.toLocaleString("en")} characters.`,
    )
    .refine(
      isHttpsAddress,
      "The address must begin with https:// and have no spaces.",
    ),
  isActive: z.boolean(),
});

export type LinkFormValues = z.input<typeof linkSchema>;

// --- Company and contact information ----------------------------------------------

/**
 * A short text in English and German. Both may be empty (the shop states
 * none); German alone is refused, because the shop falls back to English.
 */
function openingText(what: string) {
  const text = z
    .string()
    .trim()
    .max(textMaxLength, `At most ${textMaxLength} characters.`);
  return z.object({ en: text, de: text }).superRefine((value, context) => {
    if (value.en === "" && value.de !== "") {
      context.addIssue({
        code: "custom",
        path: ["en"],
        message: `Enter the ${what} in English too, or empty both.`,
      });
    }
  });
}

export const contactSchema = z.object({
  // The company details themselves: the rules of the Company tab apply.
  company: z.object({
    name: companySchema.shape.name,
    email: companySchema.shape.email,
    phone: z.string().trim().max(40, "At most 40 characters."),
    addressLines: companySchema.shape.addressLines,
  }),
  openingDays: openingText("opening days"),
  openingHours: openingText("opening hours"),
});

export type ContactFormValues = z.input<typeof contactSchema>;

export function contactDefaults(
  company: CompanySettings,
  footer: FooterSettings,
): ContactFormValues {
  // A fresh installation has no address: street, then postcode and city.
  const lines =
    company.addressLines.length > 0 ? company.addressLines : ["", ""];
  return {
    company: {
      name: company.name,
      email: company.email,
      phone: company.phone ?? "",
      addressLines: lines.map((value) => ({ value })),
    },
    openingDays: translatedDefaults(footer.openingDays),
    openingHours: translatedDefaults(footer.openingHours),
  };
}

/** Nothing typed: `null`. German goes along only when there is one. */
function textInput(value: { en: string; de: string }): FooterTextInput | null {
  if (value.en === "") return null;
  return { en: value.en, ...(value.de ? { de: value.de } : {}) };
}

/**
 * What `PUT /settings/footer` gets from the card: the four company fields
 * (an emptied phone number as `null`, empty address lines dropped) and the
 * two opening texts. The links are left out and stay as they are.
 */
export function toContactInput(
  values: z.output<typeof contactSchema>,
): FooterContactInput {
  return {
    company: {
      name: values.company.name,
      email: values.company.email,
      phone: values.company.phone || null,
      addressLines: values.company.addressLines
        .map((line) => line.value)
        .filter((line) => line !== ""),
    },
    openingDays: textInput(values.openingDays),
    openingHours: textInput(values.openingHours),
  };
}

// The API names a line `company.addressLines.1`; the form holds it as an object.
export const CONTACT_ALIASES = Object.fromEntries(
  Array.from({ length: MAX_ADDRESS_LINES }, (_, index) => [
    `company.addressLines.${index}`,
    `company.addressLines.${index}.value`,
  ]),
);
