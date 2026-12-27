import type {
  AdminStatus,
  BannerStatus,
  BlogVisibility,
  CartCheckoutStatus,
  CartStatus,
  CartStep,
  CustomerStatus,
  AutomaticDiscountState,
  DiscountState,
  DiscountUseState,
  EmailMessageStatus,
  EmailSenderVerification,
  SectionStatus,
  InvoiceType,
  IssueStatus,
  LegalState,
  LegalStatus,
  NewsletterConsentStatus,
  NewsletterStatus,
  NotificationDeliveryStatus,
  NotificationStatus,
  OrderRewardsState,
  OrderStatus,
  PaymentStatus,
  ProductStatus,
  QuotationStatus,
  ReferralStatus,
  RefundStatus,
  ReturnStatus,
  ReviewStatus,
  RewardTransactionState,
  StockAlertStatus,
  TrustpilotInvitationStatus,
  WithdrawalStatus,
} from "@/lib/api/types";

/**
 * One tone, one meaning, across orders, payments, returns, refunds and
 * messages:
 *
 *   neutral    not started, or ended: nothing to do
 *   planned    accepted and waiting for its time
 *   moving     someone or something is working on it
 *   attention  waiting for a person or for money (the colour of time)
 *   success    good, live or done
 *   danger     a problem
 */
export type Tone =
  "neutral" | "planned" | "moving" | "attention" | "success" | "danger";

export interface StatusMeta {
  label: string;
  tone: Tone;
}

/** `pending_payment` reads as `Pending payment`: the API's name, made readable. */
export function humanize(value: string): string {
  const text = value.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function table<K extends string>(
  tones: Record<K, Tone>,
  labels: Partial<Record<K, string>> = {},
): Record<K, StatusMeta> {
  const result = {} as Record<K, StatusMeta>;
  for (const key of Object.keys(tones) as K[]) {
    result[key] = { label: labels[key] ?? humanize(key), tone: tones[key] };
  }
  return result;
}

/**
 * A pending order waits for the customer (neutral); a confirmed one is
 * paid and waits for a person to prepare it (attention).
 */
export const ORDER_STATUS = table<OrderStatus>({
  pending_payment: "neutral",
  confirmed: "attention",
  processing: "moving",
  dispatched: "moving",
  delivered: "success",
  cancelled: "neutral",
  returned: "neutral",
});

export const PAYMENT_STATUS = table<PaymentStatus>({
  pending: "neutral",
  authorized: "moving",
  paid: "success",
  failed: "danger",
  refunded: "neutral",
});

export const RETURN_STATUS = table<ReturnStatus>({
  requested: "attention",
  approved: "planned",
  rejected: "danger",
  completed: "success",
  cancelled: "neutral",
});

export const REFUND_STATUS = table<RefundStatus>({
  pending: "attention",
  processing: "moving",
  completed: "success",
  failed: "danger",
  cancelled: "neutral",
});

export const NOTIFICATION_STATUS = table<NotificationStatus>({
  queued: "planned",
  sending: "moving",
  sent: "success",
  failed: "danger",
  skipped: "neutral",
  cancelled: "neutral",
});

/**
 * What became of an email after the provider took it (13.2). A delayed one
 * is still being tried; the last three did not reach the mailbox.
 */
export const EMAIL_DELIVERY_STATUS = table<NotificationDeliveryStatus>(
  {
    delivered: "success",
    delayed: "attention",
    bounced: "danger",
    complained: "danger",
    rejected: "danger",
  },
  { complained: "Marked as spam", rejected: "Rejected by the provider" },
);

/**
 * What became of a message of the email composer, and of an email as a
 * whole (44). `sent` says the provider took it; the four after it come
 * from the provider's reports.
 */
export const EMAIL_MESSAGE_STATUS = table<EmailMessageStatus>({
  queued: "planned",
  sent: "success",
  delivered: "success",
  delayed: "attention",
  bounced: "danger",
  complained: "danger",
  failed: "danger",
  cancelled: "neutral",
});

/** What the mail provider knows of the address of a sender (44). */
export const EMAIL_SENDER_VERIFICATION = table<EmailSenderVerification>(
  { verified: "success", not_verified: "attention", unknown: "neutral" },
  { unknown: "Not known" },
);

export const PRODUCT_STATUS = table<ProductStatus>({
  draft: "neutral",
  active: "success",
  archived: "neutral",
});

/** A deleted account was closed by the customer: nothing to do, grey (4). */
export const CUSTOMER_STATUS = table<CustomerStatus>(
  { active: "success", blocked: "danger", deleted: "neutral" },
  { deleted: "Deleted account" },
);

/**
 * An open report waits for a person; one in review is being looked at;
 * resolved is done; rejected and cancelled are over (29).
 */
export const ISSUE_STATUS = table<IssueStatus>({
  open: "attention",
  in_review: "moving",
  resolved: "success",
  rejected: "neutral",
  cancelled: "neutral",
});

/** A pending review waits for a person; a published one is in the shop (28). */
export const REVIEW_STATUS = table<ReviewStatus>({
  pending: "attention",
  published: "success",
  rejected: "neutral",
});

/** Registered waits for the first delivered order; qualified counts; void does not (27). */
export const REFERRAL_STATUS = table<ReferralStatus>({
  registered: "planned",
  qualified: "success",
  void: "neutral",
});

export const ADMIN_STATUS = table<AdminStatus>({
  active: "success",
  disabled: "neutral",
});

export const LEGAL_STATUS = table<LegalStatus>({
  draft: "neutral",
  published: "success",
});

/**
 * Where a version stands in the history of its text: the active one
 * applies now, an archived one was replaced and never changes.
 */
export const LEGAL_STATE = table<LegalState>({
  draft: "attention",
  active: "success",
  archived: "neutral",
});

/** A live banner is in the shop; a scheduled one waits for its start. */
export const BANNER_STATUS = table<BannerStatus>({
  live: "success",
  scheduled: "planned",
  expired: "neutral",
  inactive: "neutral",
});

/**
 * A section of the homepage (42). A live one reaches the shop once the
 * homepage itself is switched on.
 */
export const HOMEPAGE_SECTION_STATUS = table<SectionStatus>({
  live: "success",
  scheduled: "planned",
  expired: "neutral",
  inactive: "neutral",
});

/** A scheduled post is published with a date in the future: the shop shows it then. */
export const BLOG_VISIBILITY = table<BlogVisibility>({
  draft: "neutral",
  scheduled: "planned",
  published: "success",
});

/**
 * A new request waits for a person to price it; a draft is being priced;
 * a sent quotation waits for the customer's answer (24).
 */
export const QUOTATION_STATUS = table<QuotationStatus>({
  new: "attention",
  draft: "moving",
  sent: "planned",
  accepted: "success",
  declined: "neutral",
  cancelled: "neutral",
});

/**
 * A code the shop takes right now is active; a scheduled one waits for
 * its start; expired and exhausted ones are over; inactive is switched off (26).
 */
export const DISCOUNT_STATE = table<DiscountState>({
  active: "success",
  scheduled: "planned",
  expired: "neutral",
  exhausted: "neutral",
  inactive: "neutral",
});

/**
 * A rule that reduces prices right now is active; a scheduled one waits
 * for its start; an expired one is over; inactive is switched off (39).
 */
export const AUTOMATIC_DISCOUNT_STATE = table<AutomaticDiscountState>({
  active: "success",
  scheduled: "planned",
  expired: "neutral",
  inactive: "neutral",
});

/**
 * A use is held while the customer is at the payment page, counted once
 * the order is paid, and released when the payment did not come.
 */
export const DISCOUNT_USE_STATE = table<DiscountUseState>(
  { reserved: "attention", used: "success", released: "neutral" },
  {
    reserved: "At checkout",
    used: "Paid",
    released: "Not paid",
  },
);

export const INVOICE_TYPE = table<InvoiceType>({
  invoice: "planned",
  credit_note: "moving",
});

/** A row of the coin ledger (30): a redemption waits for the payment, the rest is done. */
export const REWARD_TRANSACTION_STATE = table<RewardTransactionState>(
  {
    done: "success",
    reserved: "attention",
    spent: "success",
    released: "neutral",
  },
  {
    done: "Done",
    reserved: "Waiting for payment",
    spent: "Spent",
    released: "Given back",
  },
);

/** The coins redeemed on an order (30), like the use of a discount code. */
export const REWARD_USE_STATE = table<OrderRewardsState>(
  { reserved: "attention", used: "success", released: "neutral" },
  {
    reserved: "Waiting for payment",
    used: "Spent",
    released: "Given back unpaid",
  },
);

/**
 * A request to be told when a pack size is back (35): an active one waits
 * for the stock; an unconfirmed one waits for the visitor, not for the shop.
 */
export const STOCK_ALERT_STATUS = table<StockAlertStatus>(
  {
    unconfirmed: "neutral",
    active: "planned",
    notified: "success",
    cancelled: "neutral",
    expired: "neutral",
  },
  { unconfirmed: "Not confirmed", active: "Waiting", notified: "Told" },
);

/** An address of the newsletter (41): it gets the announcements, or nothing. */
export const NEWSLETTER_STATUS = table<NewsletterStatus>(
  {
    // Waits for the link of the confirmation email: gets nothing yet.
    pending: "attention",
    subscribed: "success",
    unsubscribed: "neutral",
  },
  { pending: "Waiting for confirmation" },
);

/**
 * A declaration of withdrawal (43.1). `received` waits for the decision of
 * the shop: it is the one that asks for something.
 */
export const WITHDRAWAL_STATUS = table<WithdrawalStatus>(
  {
    received: "attention",
    accepted: "moving",
    rejected: "neutral",
    completed: "success",
  },
  { received: "To decide", rejected: "Not accepted" },
);

/** The proof of a yes to news (41): in force, or taken back. */
export const NEWSLETTER_CONSENT_STATUS = table<NewsletterConsentStatus>(
  { active: "success", withdrawn: "neutral" },
  { active: "In force", withdrawn: "Withdrawn" },
);

/** An invitation to review the shop on Trustpilot (36). */
export const TRUSTPILOT_INVITATION_STATUS = table<TrustpilotInvitationStatus>(
  {
    scheduled: "planned",
    sending: "moving",
    sent: "success",
    failed: "danger",
    skipped: "neutral",
    cancelled: "neutral",
  },
  { cancelled: "Withdrawn" },
);

/**
 * What a recorded cart counts as (47): the API works it out from the last
 * change of the cart and the periods of the settings. An abandoned cart
 * waits for its customer; a converted one became a paid order.
 */
export const CART_STATUS = table<CartStatus>({
  active: "moving",
  inactive: "neutral",
  abandoned: "attention",
  converted: "success",
});

/** How far a cart got at the checkout (47). */
export const CART_CHECKOUT_STATUS = table<CartCheckoutStatus>(
  {
    not_started: "neutral",
    started: "attention",
    paid: "success",
    given_up: "neutral",
  },
  { started: "Waiting for payment" },
);

/**
 * How far a cart came (47, since 2026-12-27): the cart itself, the checkout
 * page, an order that waits for its payment, the paid order.
 */
export const CART_STEP = table<CartStep>({
  cart: "neutral",
  checkout: "moving",
  payment: "attention",
  paid: "success",
});

export const STATUS_TABLES = {
  order: ORDER_STATUS,
  payment: PAYMENT_STATUS,
  return: RETURN_STATUS,
  refund: REFUND_STATUS,
  notification: NOTIFICATION_STATUS,
  emailDelivery: EMAIL_DELIVERY_STATUS,
  emailMessage: EMAIL_MESSAGE_STATUS,
  emailSender: EMAIL_SENDER_VERIFICATION,
  product: PRODUCT_STATUS,
  customer: CUSTOMER_STATUS,
  admin: ADMIN_STATUS,
  legal: LEGAL_STATUS,
  legalState: LEGAL_STATE,
  invoiceType: INVOICE_TYPE,
  banner: BANNER_STATUS,
  homepageSection: HOMEPAGE_SECTION_STATUS,
  blogPost: BLOG_VISIBILITY,
  quotation: QUOTATION_STATUS,
  discount: DISCOUNT_STATE,
  automaticDiscount: AUTOMATIC_DISCOUNT_STATE,
  discountUse: DISCOUNT_USE_STATE,
  issue: ISSUE_STATUS,
  review: REVIEW_STATUS,
  referral: REFERRAL_STATUS,
  rewardTransaction: REWARD_TRANSACTION_STATE,
  rewardUse: REWARD_USE_STATE,
  stockAlert: STOCK_ALERT_STATUS,
  newsletter: NEWSLETTER_STATUS,
  newsletterConsent: NEWSLETTER_CONSENT_STATUS,
  withdrawal: WITHDRAWAL_STATUS,
  trustpilotInvitation: TRUSTPILOT_INVITATION_STATUS,
  cart: CART_STATUS,
  cartCheckout: CART_CHECKOUT_STATUS,
  cartStep: CART_STEP,
} as const;

export type StatusKind = keyof typeof STATUS_TABLES;

/** A status the panel does not know (a newer API) is shown in grey. */
export function statusMeta(kind: StatusKind, value: string): StatusMeta {
  const known = (STATUS_TABLES[kind] as Record<string, StatusMeta>)[value];
  return known ?? { label: humanize(value), tone: "neutral" };
}

/** `[{ value, label }]` of a status table, for filters. */
export function statusOptions<K extends string>(
  statuses: Record<K, StatusMeta>,
): { value: K; label: string }[] {
  return (Object.keys(statuses) as K[]).map((value) => ({
    value,
    label: statuses[value].label,
  }));
}
