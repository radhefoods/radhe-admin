// Sections 13 (notifications) and 14 (announcements).

import type {
  AdminRef,
  CursorQuery,
  CustomerRef,
  Id,
  IsoDateTime,
  Locale,
  SortParam,
  Translated,
  TranslatedOptional,
} from "./common";

export const NOTIFICATION_TYPES = [
  "order_confirmed",
  "order_cancelled",
  "order_dispatched",
  "order_delivered",
  "return_requested",
  "return_approved",
  "return_rejected",
  "return_completed",
  "payment_failed",
  "refund_completed",
  "announcement",
  // A payment on Stripe's page that the shop could not accept as an order:
  // nothing was charged. To the address given at Stripe.
  "checkout_not_accepted",
  // Wholesale quotations (24): to addresses outside the customer base.
  "quotation_received",
  "quotation_request_admin",
  "quotation_sent",
  // Back-in-stock emails (35): the email itself, and the one that asks a
  // visitor to confirm the address.
  "back_in_stock",
  "back_in_stock_confirm",
  // A declaration of withdrawal (43): the confirmation of receipt to the
  // address of the declaration, and the heads-up to the company email.
  "withdrawal_received",
  "withdrawal_received_admin",
  // The decision of the shop on a declaration (43.1): to the customer.
  "withdrawal_accepted",
  "withdrawal_rejected",
  // The newsletter (41): the email whose link confirmed a sign-up. Not sent
  // any more since 2026-12-28; kept for the messages on record.
  "newsletter_confirm",
  // The newsletter (41), since 2026-12-28: the notice to an address that
  // was subscribed without a sign-in, with an unsubscribe link.
  "newsletter_subscribed",
  // An email written in the email composer (44): `emailId` is set.
  "composed_email",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** The types that are also sent by WhatsApp (13.1). */
export const WHATSAPP_NOTIFICATION_TYPES: readonly NotificationType[] = [
  "order_dispatched",
  "announcement",
];

export const NOTIFICATION_CHANNELS = ["email", "whatsapp"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_STATUSES = [
  "queued",
  "sending",
  "sent",
  "failed",
  "skipped",
  "cancelled",
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/**
 * What became of an email after the provider took it (13.2). A second fact
 * next to the status: a bounced email stays `sent`.
 */
export const NOTIFICATION_DELIVERY_STATUSES = [
  "delivered",
  "delayed",
  "bounced",
  "complained",
  "rejected",
] as const;
export type NotificationDeliveryStatus =
  (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export interface NotificationDelivery {
  status: NotificationDeliveryStatus;
  at: IsoDateTime;
  /** What the provider said, in its words. */
  detail: string | null;
}

/** 13.2. */
export interface Notification {
  id: Id;
  type: NotificationType;
  channel: NotificationChannel;
  /** The email address or the WhatsApp number. */
  to: string;
  customerId: Id | null;
  customer?: CustomerRef | null;
  orderId: Id | null;
  orderNumber: string | null;
  productId: Id | null;
  returnId: Id | null;
  refundId: Id | null;
  announcementId: Id | null;
  /** The wholesale quotation this email is about (24). */
  quotationId: Id | null;
  /** The email of the composer this message belongs to (44). */
  emailId: Id | null;
  /**
   * The sender a message names for itself, as it left: `"Name" <address>`.
   * `null`: the sender of the server. Only the email composer sets it, with
   * the copies.
   */
  from: string | null;
  cc: string[];
  bcc: string[];
  locale: Locale;
  /** Emails only. */
  subject: string | null;
  attachments: { kind: string; id: Id }[];
  status: NotificationStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: IsoDateTime | null;
  sentAt: IsoDateTime | null;
  providerMessageId: string | null;
  /**
   * What the provider reported after it took the email; `null` until it
   * reported something, and always `null` on a server without delivery
   * reports (18). Never "not delivered".
   */
  delivery: NotificationDelivery | null;
  lastError: string | null;
  /** Explains a `skipped` or `cancelled` record. */
  reason: string | null;
  history: { at: IsoDateTime; ok: boolean; error?: string }[];
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** The detail adds the values the message was rendered from. */
export interface NotificationDetail extends Notification {
  data: Record<string, unknown>;
}

export const NOTIFICATION_SORT_FIELDS = [
  "createdAt",
  "status",
  "type",
  "channel",
] as const;
export type NotificationSortField = (typeof NOTIFICATION_SORT_FIELDS)[number];

export interface NotificationQuery extends CursorQuery {
  status?: NotificationStatus;
  type?: NotificationType;
  channel?: NotificationChannel;
  customerId?: Id;
  orderId?: Id;
  orderNumber?: string;
  announcementId?: Id;
  quotationId?: Id;
  /** The product a back-in-stock email is about (35). */
  productId?: Id;
  /** The messages of one email of the composer (44). */
  emailId?: Id;
  /** Default `createdAt:desc`. */
  sort?: SortParam<NotificationSortField>;
}

export type NotificationCounts = Record<NotificationStatus, number>;

export interface NotificationSummary {
  counts: NotificationCounts;
  whatsappEnabled: boolean;
}

export interface NotificationRunResult {
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
  recovered: number;
}

// --- Announcements (14) -----------------------------------------------------

export interface Announcement {
  id: Id;
  subject: Translated;
  message: Translated;
  link: string | null;
  linkLabel: TranslatedOptional | null;
  productId: Id | null;
  productName: string | null;
  channels: NotificationChannel[];
  recipients: number;
  queued: number;
  createdBy: Id | null;
  createdByAdmin?: AdminRef | null;
  cancelledBy?: Id | null;
  cancelledByAdmin?: AdminRef | null;
  cancelledAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  /** In the list: the same counts as the detail (14). */
  progress?: AnnouncementProgress;
}

/** Counts per channel and status, always all keys. */
export type AnnouncementProgress = Record<
  NotificationChannel,
  NotificationCounts
>;

export interface AnnouncementInput {
  subject: Translated;
  message: Translated;
  link?: string;
  linkLabel?: Translated;
  productId?: Id;
  /** Default `["email"]`. */
  channels?: NotificationChannel[];
}

export interface AnnouncementPreview {
  recipients: { email: number; whatsapp: number };
  whatsappEnabled: boolean;
  link: string;
  channels: NotificationChannel[];
  email: Partial<Record<Locale, { subject: string; html: string }>>;
  whatsapp?: Partial<
    Record<
      Locale,
      { name: string; languageCode: string; bodyParameters: string[] }
    >
  >;
}

export interface AnnouncementWithProgress {
  announcement: Announcement;
  progress: AnnouncementProgress;
}

export interface AnnouncementQuery extends CursorQuery {
  productId?: Id;
}
