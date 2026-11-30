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
  /** Whether the server has Stripe keys and WhatsApp credentials (5). */
  integrations?: { stripeConnected: boolean; whatsappConfigured: boolean };
}
