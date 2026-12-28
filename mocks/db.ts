// What the mock keeps in memory. Records have the shape of the API's
// objects wherever possible, plus what the API never shows (passwords,
// authenticator secrets, sessions). Everything is lost on restart.

import type {
  AdminImage,
  AdminStatus,
  Announcement,
  Banner,
  BillingAddress,
  Category,
  CookieConsentSettings,
  Customer,
  FooterSettings,
  InvoiceDetail,
  LegalDocument,
  LegalType,
  NotificationDetail,
  OrderDetail,
  OrderReturn,
  PackUnit,
  PaymentType,
  PaymentWallet,
  PriceChange,
  PricingOverride,
  ProductDetail,
  Refund,
  OrderCostSettings,
  RewardsSettings,
  SupplySettings,
  Role,
  Settings,
  ShippingSettings,
  ShoppingCartSettings,
  NewsletterSettings,
  StockAlertSettings,
  StockMovement,
  TrustpilotConfigured,
  TrustpilotSettings,
} from "../src/lib/api/types/index.ts";
import type {
  IssueRecord,
  ReferralRecord,
  ReviewRecord,
} from "./modules/accounts.ts";
import { DEFAULT_SHIPPING } from "./shipping.ts";
import { emptyBilling, type BillingStore } from "./billing/store.ts";
import type { AutomaticDiscountRecord } from "./modules/automatic-discounts.ts";
import type { BlogCategoryRecord, BlogPostRecord } from "./modules/blog.ts";
import type {
  DiscountCodeRecord,
  DiscountUseRecord,
} from "./modules/discounts.ts";
import type { FaqGroupRecord, FaqRecord } from "./modules/faq.ts";
import type { SearchSynonymRecord } from "./modules/search.ts";
import type { FulfilmentAdjustmentRecord } from "./modules/fulfilment.ts";
import type { QuotationRecord } from "./modules/quotations.ts";
import type {
  RewardAccountRecord,
  RewardTransactionRecord,
} from "./modules/rewards.ts";
import {
  DEFAULT_NEWSLETTER_SETTINGS,
  type CustomerNewsRecord,
  type NewsletterConsentRecord,
  type NewsletterSubscriberRecord,
} from "./modules/newsletter.ts";
import type { WithdrawalRecord } from "./modules/withdrawals.ts";
import {
  DEFAULT_COOKIE_CONSENT,
  type CookieConsentStored,
} from "./modules/cookie-consent.ts";
import {
  DEFAULT_CART_SETTINGS,
  type ShoppingCartRecord,
} from "./modules/shopping-carts.ts";
import {
  emptyChatbot,
  type ChatbotRecord,
  type ChatConversationRecord,
  type ChatDayRecord,
} from "./modules/chatbot.ts";
import {
  emptyEmailComposer,
  type ComposedEmailRecord,
  type EmailComposerRecord,
} from "./modules/emails.ts";
import {
  DEFAULT_HOMEPAGE_SETTINGS,
  type HomepageSectionRecord,
} from "./modules/homepage.ts";
import {
  DEFAULT_STOCK_ALERT_SETTINGS,
  type StockAlertRecord,
} from "./modules/stock-alerts.ts";
import {
  DEFAULT_TRUSTPILOT_SETTINGS,
  type TrustpilotInvitationRecord,
  type TrustpilotSnapshotRecord,
} from "./modules/trustpilot.ts";
import type {
  WholesaleCategoryRecord,
  WholesaleProductRecord,
  WholesaleStockMovementRecord,
} from "./modules/wholesale.ts";

export interface AdminRecord {
  id: string;
  email: string;
  name: string;
  status: AdminStatus;
  roleId: string;
  password: string;
  /** Base32. `null`: no authenticator yet. */
  totpSecret: string | null;
  /** Handed out by `mfa/setup`, active after the first right code. */
  pendingTotpSecret: string | null;
  lastTotpStep: number | null;
  mustChangePassword: boolean;
  failedLogins: number;
  lockedUntil: number | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecord {
  id: string;
  adminId: string;
  accessToken: string;
  accessExpiresAt: number;
  refreshToken: string;
  /** Ends without use (12 hours) ... */
  refreshExpiresAt: number;
  /** ... and in any case (72 hours). */
  absoluteExpiresAt: number;
  revoked: boolean;
}

export interface MfaTicket {
  token: string;
  adminId: string;
  expiresAt: number;
}

/** The stock as stored: `isLow` is worked out on reading. */
export interface StockRecord {
  quantity: number;
  lowStockThreshold: number | null;
}

/**
 * A pack size as stored (architecture, "Product document"): its URL, its
 * display name, its prices and whether it is the default are worked out
 * on reading. Its pictures are its own (doc/VARIANT_IMAGES.md): two pack
 * sizes that show the same file have entries with different ids and the
 * same `url`.
 */
export interface VariantRecord {
  id: string;
  sku: string;
  gtin: string | null;
  packSize: { value: number; unit: PackUnit; label: string };
  regularPrice: number;
  salePrice: number | null;
  /** The buying price in cents, up to four decimals (31); `null`: not known. */
  cost: number | null;
  /** The VAT rate of the supplier in hundredths of a percent (31); absent or `null`: that of the product counts. */
  costVatRate?: number | null;
  /** `auto`: the regular price follows the buying price and the price rule. */
  priceMode: "auto" | "manual";
  /** The values of the price rule the pack size sets itself (31); `null`: it follows its product. */
  priceRule: PricingOverride | null;
  isEnabled: boolean;
  stock: StockRecord;
  /** Every pack travels as a parcel of its own (34); absent: no. */
  shipsSeparately?: boolean;
  /**
   * The automatic discount that reaches the pack size (39), written by
   * `syncAutomaticPrices`; absent or `null`: none. `priorPrice` is the
   * lowest price of the 30 days before `since`.
   */
  automaticDiscount?: {
    ruleId: string;
    percent: number;
    since: string;
    priorPrice: number;
  } | null;
  /** In the admin's order, at most 8. */
  images: AdminImage[];
  createdAt: string;
}

/** A product as stored, with its pack sizes; everything derived is worked out on reading. */
export type ProductRecord = Omit<
  ProductDetail,
  | "imageCount"
  | "image"
  | "category"
  | "priceFrom"
  | "defaultVariant"
  | "variants"
  | "variantCount"
  | "stock"
  | "deletable"
  | "notDeletableReason"
> & {
  vatRate: number;
  variants: VariantRecord[];
};

/** One line of the stock ledger, with the product it belongs to. */
export type StockMovementRecord = StockMovement & { productId: string };

export type CategoryRecord = Omit<
  Category,
  "productCount" | "ancestorIds" | "level" | "hasRichDescription"
> & {
  /**
   * The long description (7.1): the cleaned HTML of each language that has
   * one. Absent on a category without one, as on one made before 2026-12-24.
   */
  richDescription?: { en?: string; de?: string };
};

/** A homepage banner as stored (20): its status is worked out on reading. */
export type BannerRecord = Omit<Banner, "status">;

/**
 * The payment of an order as stored (architecture, "Order document"): the
 * status lives on the order, the flags are worked out on reading.
 */
export interface PaymentRecord {
  amount: number;
  paidAmount: number;
  creditedAmount: number;
  refundedAmount: number;
  attempts: number;
  checkoutSessionId: string | null;
  checkoutUrl: string | null;
  checkoutExpiresAt: string | null;
  paymentIntentId: string | null;
  chargeId: string | null;
  paymentType: PaymentType | null;
  /** The wallet a card payment came from: `apple_pay`, `google_pay`. */
  wallet?: PaymentWallet | null;
  receiptUrl: string | null;
  authorizedAt: string | null;
  paidAt: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  lastFailure: string | null;
}

export type OrderRecord = Omit<
  OrderDetail,
  | "payment"
  | "canCancel"
  | "allowedStatuses"
  | "total"
  | "finalTotal"
  | "paidAmount"
  | "lineCount"
  | "itemCount"
  | "city"
  | "postalCode"
  | "discountCode"
  | "billingAddress"
  | "billingSameAsDelivery"
> & {
  /**
   * Who the invoice is made out to, only when the customer gave another
   * address than the delivery address (45). Absent: the delivery address is
   * the billing address. Read it with `billingAddressOf`.
   */
  billingAddress?: BillingAddress;
  payment: PaymentRecord;
  /** While pending: when the cleanup gives the order up. */
  pendingUntil: string | null;
  /** While the units are off the shelf for this order. */
  stockTakenAt: string | null;
};

export interface StoredFile {
  bytes: Uint8Array;
  type: string;
}

export interface MockConfig {
  /** Section 18: Stripe is built, the account is not connected. */
  stripe: boolean;
  /** Section 18: WhatsApp is off until credentials exist. */
  whatsapp: boolean;
  /** The address the mock is reached at, for the URLs of pictures. */
  publicUrl: string;
  /**
   * Which parts of the Trustpilot account are in the environment of the
   * API (36). Booleans only: the mock holds no key and no secret.
   */
  trustpilot: TrustpilotConfigured;
  /** Set: Trustpilot refuses every call with this answer (36). */
  trustpilotError: string | null;
  /**
   * Whether the server is told what became of an email after the provider
   * took it (18, 44). False: an email stays `sent`.
   */
  deliveryReports: boolean;
  /** Whether the mail provider can be asked which addresses it may send as (44). */
  mailIdentities: boolean;
}

/**
 * One version of a legal text as it is stored (6). Its state, the dates it
 * applied, what replaced it and its languages are worked out each time it
 * is answered, as the API does.
 */
export type LegalRecord = Omit<
  LegalDocument,
  | "state"
  | "validFrom"
  | "validUntil"
  | "supersededBy"
  | "languages"
  | "modifiedByAdmin"
> & {
  /** Who changed it last before it was published; absent: who created it. */
  modifiedByAdmin?: LegalDocument["modifiedByAdmin"];
  /** Written once, at the moment the next version was published. */
  endedAt?: string;
};

/** The address and the search-engine texts an admin set for a legal page (6). */
export interface LegalPageRecord {
  slug?: { en?: string; de?: string };
  seo?: {
    title?: { en?: string; de?: string };
    description?: { en?: string; de?: string };
  };
  updatedAt: string;
}

export interface Db {
  config: MockConfig;
  /**
   * What is switched on in the payment method settings of the Stripe
   * account (11), by Stripe's names. `null`: the key of the API may not
   * read them.
   */
  stripePaymentMethods: string[] | null;
  admins: AdminRecord[];
  roles: Role[];
  sessions: SessionRecord[];
  mfaTickets: MfaTicket[];
  customers: Customer[];
  /** The groups of `GET /settings`; the shipping rules (34) and the footer are always there. */
  settings: Settings & { shipping: ShippingSettings; footer: FooterSettings };
  legal: LegalRecord[];
  /** What the admin set for the page of a legal text (6): one record per type, at most. */
  legalPages: Partial<Record<LegalType, LegalPageRecord>>;
  categories: CategoryRecord[];
  products: ProductRecord[];
  /** The price history of each pack size, by its id, newest first. */
  priceChanges: Map<string, PriceChange[]>;
  stockMovements: StockMovementRecord[];
  orders: OrderRecord[];
  returns: OrderReturn[];
  refunds: Refund[];
  invoices: InvoiceDetail[];
  notifications: NotificationDetail[];
  announcements: Announcement[];
  /** The homepage banners (20). */
  banners: BannerRecord[];
  /** The homepage as sections (42): the switch of the page, and the sections. */
  homepageSettings: { enabled: boolean };
  homepageSections: HomepageSectionRecord[];
  /** The FAQ (22): the groups and the questions. */
  faqGroups: FaqGroupRecord[];
  faqs: FaqRecord[];
  /** The synonym groups the admin added to the shop's search (38), the oldest first. */
  searchSynonyms: SearchSynonymRecord[];
  /** The blog (23). */
  blogCategories: BlogCategoryRecord[];
  blogPosts: BlogPostRecord[];
  /** Wholesale quotations (24). */
  quotations: QuotationRecord[];
  /** Billing & Accounting (40): settings, contacts, documents, entries, files, filed VAT returns, the audit log. */
  billing: BillingStore;
  /** The wholesale catalogue (25): categories, products with SKUs, the stock ledger. */
  wholesaleCategories: WholesaleCategoryRecord[];
  wholesaleProducts: WholesaleProductRecord[];
  wholesaleStockMovements: WholesaleStockMovementRecord[];
  /** Discount codes of the retail shop (26) and their uses by orders. */
  discountCodes: DiscountCodeRecord[];
  discountUses: DiscountUseRecord[];
  /**
   * Set in a test: Stripe refuses every discount code it is told about,
   * with this reason (26, "The code at Stripe"). `null`: Stripe takes them.
   */
  stripeCodesRefused: string | null;
  /** Automatic discounts of the retail shop (39): the rules; what they give stands on the pack sizes. */
  automaticDiscounts: AutomaticDiscountRecord[];
  /** Referrals (27), order reviews (28) and problem reports (29). */
  referrals: ReferralRecord[];
  reviews: ReviewRecord[];
  issues: IssueRecord[];
  /** The price rule of the shop, the safety buffer, the brand list (31). */
  supplySettings: SupplySettings;
  /** Costs and profit (32): what one order costs besides its goods. */
  orderCosts: OrderCostSettings;
  /** The Fulfilment & Returns tracker (33): what admins adjusted by hand. Everything else is counted from the orders and the returns. */
  fulfilmentAdjustments: FulfilmentAdjustmentRecord[];
  /** Points and rewards (30): the rules, one account per customer, the ledger. */
  rewardsSettings: RewardsSettings;
  rewardAccounts: RewardAccountRecord[];
  rewardTransactions: RewardTransactionRecord[];
  /** Back-in-stock emails (35): the rules and the requests. The emails are notifications. */
  stockAlertSettings: StockAlertSettings;
  stockAlerts: StockAlertRecord[];
  /**
   * The newsletter (41): the switch of the sign-up, the addresses without
   * an account, and what an account keeps of its yes and its no, by the id
   * of the customer.
   */
  newsletterSettings: NewsletterSettings;
  newsletterSubscribers: NewsletterSubscriberRecord[];
  newsletterCustomerNews: Map<string, CustomerNewsRecord>;
  /** The proof of every yes to news; only its end is ever added. */
  newsletterConsents: NewsletterConsentRecord[];
  /** Declarations of withdrawal from the shop (43), as the customers wrote them. */
  withdrawals: WithdrawalRecord[];
  /** Cookie consent (46): what the banner asks, and every decision of a visitor. */
  cookieConsent: CookieConsentSettings;
  cookieConsents: CookieConsentStored[];
  /** Shopping Carts (47): the periods, and the record of every cart. */
  shoppingCartSettings: ShoppingCartSettings;
  shoppingCarts: ShoppingCartRecord[];
  /** The AI chatbot (48): the settings with what the server can do, the conversations, the figures per day. */
  chatbot: ChatbotRecord;
  chatConversations: ChatConversationRecord[];
  chatDays: ChatDayRecord[];
  /** The email composer (44): the senders and the signature, and the emails, newest first. */
  emailComposer: EmailComposerRecord;
  composedEmails: ComposedEmailRecord[];
  /** Trustpilot (36): the setting, the invitations, and the copy of the profile with the last test. */
  trustpilotSettings: TrustpilotSettings;
  trustpilotInvitations: TrustpilotInvitationRecord[];
  trustpilotSnapshot: TrustpilotSnapshotRecord | null;
  /** Pictures uploaded while the mock runs, by the key in their address. */
  files: Map<string, StoredFile>;
  counters: {
    order: number;
    sku: number;
    invoice: number;
    creditNote: number;
    /** Quotation numbers, per year in the real API; the demo covers one year. */
    quotation: number;
    /** Generated wholesale article numbers, `RFW-00001…`. */
    wholesaleSku: number;
  };
}

/** The defaults in the code (REWARDS.md, section 2): the program is off. */
const DEFAULT_REWARDS_SETTINGS: RewardsSettings = {
  enabled: false,
  earning: {
    order: { enabled: true, coinsPerEuro: 1 },
    welcome: { enabled: false, coins: 0 },
    referral: {
      inviter: { enabled: true, coins: 100 },
      invitee: { enabled: false, coins: 50 },
    },
    review: { enabled: false, coins: 0 },
    campaign: {
      enabled: false,
      multiplier: 2,
      startsAt: null,
      endsAt: null,
      name: null,
    },
  },
  redemption: {
    enabled: true,
    percentPerCoin: 0.01,
    minCoins: null,
    minRedeemValue: null,
    minOrderValue: null,
    maxCoinsPerOrder: null,
    maxDiscount: 500,
    combinableWithDiscountCodes: true,
  },
  expiry: { enabled: false, inactivityMonths: 12 },
};

export function emptyDb(config: MockConfig): Db {
  return {
    config,
    stripePaymentMethods: [
      "card",
      "apple_pay",
      "google_pay",
      "paypal",
      "klarna",
      "link",
      "amazon_pay",
    ],
    admins: [],
    roles: [],
    sessions: [],
    mfaTickets: [],
    customers: [],
    settings: {
      deliveryFee: { tiers: [{ minOrderValue: 0, fee: 0 }] },
      // Off until an admin switches it on, with the owner's first values (34).
      shipping: {
        ...DEFAULT_SHIPPING,
        feeTiers: DEFAULT_SHIPPING.feeTiers.map((tier) => ({ ...tier })),
        countries: [...DEFAULT_SHIPPING.countries],
        estimate: { ...DEFAULT_SHIPPING.estimate },
      },
      orderPolicy: { customerCancellation: "until_dispatched" },
      delivery: {
        defaultMethod: "radhe_delivery",
        estimate: { en: "2 to 4 working days", de: "2 bis 4 Werktage" },
      },
      returnPolicy: { windowDays: 14, issueWindowDays: 14 },
      company: {
        name: "Radhe Foods",
        addressLines: [],
        email: "",
        missingForInvoices: [],
      },
      payments: { checkoutMinutes: 60 },
      // What the footer of the website showed before it read the API: the
      // default of the backend until the footer page is saved.
      footer: {
        socialLinks: [
          {
            network: "instagram",
            url: "https://www.instagram.com/radhefoods.de/",
            isActive: true,
          },
          {
            network: "facebook",
            url: "https://www.facebook.com/profile.php?id=61594678580069",
            isActive: true,
          },
          { network: "x", url: "https://x.com/radhefoods_de", isActive: true },
          {
            network: "reddit",
            url: "https://www.reddit.com/user/radhefoods/",
            isActive: true,
          },
        ],
        openingDays: { en: "Monday to Friday", de: "Montag bis Freitag" },
        openingHours: { en: "9:00 to 17:00", de: "9:00 bis 17:00 Uhr" },
      },
    },
    legal: [],
    legalPages: {},
    categories: [],
    products: [],
    priceChanges: new Map(),
    stockMovements: [],
    orders: [],
    returns: [],
    refunds: [],
    invoices: [],
    notifications: [],
    announcements: [],
    banners: [],
    homepageSettings: { ...DEFAULT_HOMEPAGE_SETTINGS },
    homepageSections: [],
    faqGroups: [],
    faqs: [],
    searchSynonyms: [],
    blogCategories: [],
    blogPosts: [],
    quotations: [],
    billing: emptyBilling(),
    wholesaleCategories: [],
    wholesaleProducts: [],
    wholesaleStockMovements: [],
    discountCodes: [],
    stripeCodesRefused: null,
    automaticDiscounts: [],
    discountUses: [],
    referrals: [],
    reviews: [],
    issues: [],
    // The owner's values: five units held back, 10 % fulfilment and 40 %
    // margin, both shares of the result (31).
    supplySettings: {
      safetyUnits: 5,
      pricing: {
        fulfilmentPercent: 10,
        marginPercent: 40,
      },
      brands: [
        { prefix: "AB", name: "AliBaba" },
        { prefix: "Britania", name: "Britannia" },
        { prefix: "KRG", name: "KRG" },
        { prefix: "NW Pooja", name: "" },
      ],
      publishCheck: true,
    },
    // Until an admin saves something: no costs, no VAT rate of the delivery
    // service, and Stripe's price for a standard European card in Germany
    // as the estimate of the fee (32).
    orderCosts: {
      deliveryCost: 0,
      deliveryCostVatRate: null,
      packagingCost: 0,
      otherCost: 0,
      paymentFee: { percent: 1.5, fixed: 25 },
    },
    fulfilmentAdjustments: [],
    rewardsSettings: DEFAULT_REWARDS_SETTINGS,
    rewardAccounts: [],
    rewardTransactions: [],
    stockAlertSettings: { ...DEFAULT_STOCK_ALERT_SETTINGS },
    stockAlerts: [],
    newsletterSettings: { ...DEFAULT_NEWSLETTER_SETTINGS },
    newsletterSubscribers: [],
    newsletterCustomerNews: new Map(),
    newsletterConsents: [],
    withdrawals: [],
    cookieConsent: structuredClone(DEFAULT_COOKIE_CONSENT),
    cookieConsents: [],
    shoppingCartSettings: structuredClone(DEFAULT_CART_SETTINGS),
    shoppingCarts: [],
    chatbot: emptyChatbot(),
    chatConversations: [],
    chatDays: [],
    emailComposer: emptyEmailComposer(),
    composedEmails: [],
    trustpilotSettings: {
      ...DEFAULT_TRUSTPILOT_SETTINGS,
      invitations: {
        ...DEFAULT_TRUSTPILOT_SETTINGS.invitations,
        templates: { ...DEFAULT_TRUSTPILOT_SETTINGS.invitations.templates },
      },
      display: { ...DEFAULT_TRUSTPILOT_SETTINGS.display },
    },
    trustpilotInvitations: [],
    trustpilotSnapshot: null,
    files: new Map(),
    counters: {
      order: 1000,
      sku: 0,
      invoice: 0,
      creditNote: 0,
      quotation: 0,
      wholesaleSku: 0,
    },
  };
}

export type { AdminImage };
