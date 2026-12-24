// Section 5: settings.

import type { Cents } from "./common";
import type { DeliveryMethod } from "./orders";
import type { ShippingSettings } from "./shipping";

export interface DeliveryFeeTier {
  minOrderValue: Cents;
  fee: Cents;
}

export type CustomerCancellation =
  "while_confirmed" | "until_dispatched" | "never";

export type CompanyMissingField =
  "name" | "addressLines" | "email" | "vatId or taxNumber";

/** Optional keys are absent when unset. */
export interface CompanySettings {
  name: string;
  addressLines: string[];
  email: string;
  phone?: string;
  website?: string;
  vatId?: string;
  taxNumber?: string;
  registration?: string;
  logoUrl?: string;
  invoiceFooter?: string;
  /** What still blocks invoicing, and with it every sale. */
  missingForInvoices: CompanyMissingField[];
}

export type CompanyInput = Omit<CompanySettings, "missingForInvoices">;

/** The method every new order gets, and the estimate shown at checkout and in the emails. */
export interface DeliverySettings {
  defaultMethod: DeliveryMethod;
  /** Both languages required, 1 to 120 characters. */
  estimate: { en: string; de: string };
}

export interface PaymentSettings {
  /** How long a Stripe payment page stays open: 30 to 1440 minutes. */
  checkoutMinutes: number;
  /** Whether the server has Stripe keys (repeated from `integrations`). */
  stripeConnected?: boolean;
}

export interface PaymentsInput {
  checkoutMinutes: number;
}

/** Days after the delivery; 0 switches the requests, or the reports, off. */
export interface ReturnPolicy {
  windowDays: number;
  /** How long a customer may report a problem with a delivered order (29). */
  issueWindowDays: number;
}

/** `PUT /settings/return-policy`: `issueWindowDays` defaults to `windowDays`. */
export interface ReturnPolicyInput {
  windowDays: number;
  issueWindowDays?: number;
}

// --- The footer of the shop (5; docs/reference/backend/footer.md) -----------------

/** The sites the shop can link to. The website draws the mark of each. */
export const SOCIAL_NETWORKS = [
  "instagram",
  "facebook",
  "x",
  "reddit",
  "youtube",
] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

/** The limits of the API for the footer. */
export const FOOTER_RULES = {
  /** An `https://` address of at most this many characters. */
  urlMaxLength: 2000,
  /** The opening days and the opening hours, each language. */
  textMaxLength: 120,
} as const;

/** One profile of the shop on another site: a round button in the footer. */
export interface SocialLink {
  /** Each site once at most. */
  network: SocialNetwork;
  /** An `https://` address. */
  url: string;
  /** Whether the shop shows the button. */
  isActive: boolean;
}

/** A short text of the footer. `de` is `null` while no German text was typed. */
export interface FooterText {
  en: string;
  de: string | null;
}

/**
 * What the footer of the shop shows besides the company details. The name,
 * email address, phone number and address of the footer are the ones of
 * `company`: one record, typed in one place.
 */
export interface FooterSettings {
  /** Every link, switched on or not, in display order. */
  socialLinks: SocialLink[];
  /** "Monday to Friday". `null`: the shop states none. */
  openingDays: FooterText | null;
  /** "9:00 to 17:00". `null`: the shop states none. */
  openingHours: FooterText | null;
}

/** A text as `PUT /settings/footer` takes it: German only when there is one. */
export interface FooterTextInput {
  en: string;
  de?: string;
}

/**
 * The four fields of the company details the footer page edits. They are
 * the company details themselves, not a copy: new invoices and emails name
 * the seller with them. When sent, all four go along.
 */
export interface FooterCompanyInput {
  name: string;
  email: string;
  /** `null` removes the number. */
  phone: string | null;
  /** 1 to 5 lines, without the country. */
  addressLines: string[];
}

/**
 * `PUT /settings/footer`. Every part is optional and a part that is left
 * out stays as it is; a part that is sent replaces that part as a whole.
 */
export interface FooterInput {
  /** The whole list in display order; a link that is left out is removed. */
  socialLinks?: SocialLink[];
  openingDays?: FooterTextInput | null;
  openingHours?: FooterTextInput | null;
  company?: FooterCompanyInput;
}

/** The answer of `PUT /settings/footer`: the footer, and the whole company record after the save. */
export interface FooterResult {
  footer: FooterSettings;
  company: CompanySettings;
}

export interface Settings {
  /** The flat fee, charged while box-based shipping is off (34). */
  deliveryFee: { tiers: DeliveryFeeTier[] };
  /**
   * Delivery by the box (34): off until an admin switches it on. Absent
   * only from an API older than 2026-11-20.
   */
  shipping?: ShippingSettings;
  orderPolicy: { customerCancellation: CustomerCancellation };
  delivery: DeliverySettings;
  returnPolicy: ReturnPolicy;
  company: CompanySettings;
  payments: PaymentSettings;
  /**
   * The social media links and the opening times of the shop's footer.
   * Absent only from an API older than 2026-12-20.
   */
  footer?: FooterSettings;
  /** Whether the server has Stripe keys and WhatsApp credentials (5). */
  integrations?: { stripeConnected: boolean; whatsappConfigured: boolean };
}
