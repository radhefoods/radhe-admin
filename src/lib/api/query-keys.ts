import type {
  AnalyticsQuery,
  CartAnalyticsQuery,
  CartQuery,
  ChatbotAnalyticsQuery,
  ChatConversationQuery,
  CookieStatsQuery,
  AnnouncementQuery,
  AutomaticDiscountQuery,
  BillingAuditFilters,
  BillingContactFilters,
  BillingDashboardQuery,
  BillingDocumentFilters,
  BillingEntryFilters,
  BillingInvoiceCheckQuery,
  BillingOssQuery,
  BillingRangeQuery,
  BillingRegisterFilters,
  BillingShopOrderFilters,
  FulfilmentAdjustmentQuery,
  FulfilmentFilters,
  FulfilmentOrdersQuery,
  FulfilmentReportQuery,
  HomepagePreviewQuery,
  BlogPostQuery,
  CustomerQuery,
  DiscountQuery,
  EmailFilters,
  EmailQuery,
  FaqQuery,
  Id,
  InvoiceQuery,
  IssueQuery,
  LegalState,
  LegalType,
  NewsletterSubscriberFilters,
  NewsletterConsentQuery,
  NewsletterSubscriberQuery,
  NotificationQuery,
  OrderQuery,
  PageQuery,
  PreviewQuery,
  ProductQuery,
  QuotationQuery,
  ReferralQuery,
  RefundQuery,
  ReturnQuery,
  ReviewQuery,
  RewardAccountQuery,
  RewardTransactionQuery,
  ShippingPreviewInput,
  StockAlertDemandQuery,
  SupplierItemQuery,
  SupplierPriceChangeQuery,
  SupplyTaskQuery,
  StockAlertQuery,
  WholesaleProductQuery,
  WithdrawalFilters,
  WithdrawalQuery,
  WholesaleStockMovementQuery,
} from "./types";

/**
 * Every key of the query cache, in one place. A key starts with its
 * resource, so `invalidate(queryKeys.orders.all)` reaches every list and
 * every detail of orders.
 *
 * What a change touches is named with the mutation (`meta.invalidates`):
 * an order that changes status also changes the attention overview and
 * the list of messages; a cancellation gives stock back to products.
 */
export const queryKeys = {
  me: ["me"] as const,

  attention: ["attention"] as const,

  adminUsers: {
    all: ["admin-users"] as const,
    list: () => ["admin-users", "list"] as const,
    detail: (id: Id) => ["admin-users", "detail", id] as const,
  },
  roles: {
    all: ["roles"] as const,
    list: () => ["roles", "list"] as const,
    permissions: () => ["roles", "permissions"] as const,
  },
  customers: {
    all: ["customers"] as const,
    list: (query: CustomerQuery) => ["customers", "list", query] as const,
    count: (query: CustomerQuery) => ["customers", "count", query] as const,
    detail: (id: Id) => ["customers", "detail", id] as const,
  },
  settings: ["settings"] as const,
  /** The ways of paying the shop offers now: read from Stripe by the API. */
  paymentMethods: ["payment-methods"] as const,
  legal: {
    all: ["legal"] as const,
    /** Every list of versions, whatever its filter. */
    lists: ["legal", "list"] as const,
    list: (state?: LegalState) => ["legal", "list", state ?? "all"] as const,
    pages: () => ["legal", "pages"] as const,
    detail: (id: Id) => ["legal", "detail", id] as const,
    /** A comparison of two versions: `from` is the earlier one. */
    compare: (from: Id, to: Id) => ["legal", "compare", from, to] as const,
    /** What publishing the prepared texts would do. */
    prepared: () => ["legal", "prepared"] as const,
    /** One prepared page with its texts. */
    preparedText: (type: LegalType) => ["legal", "prepared", type] as const,
  },
  categories: {
    all: ["categories"] as const,
    list: () => ["categories", "list"] as const,
    detail: (id: Id) => ["categories", "detail", id] as const,
    /** The products directly in a category, in display order. */
    products: (id: Id) => ["categories", "products", id] as const,
  },
  banners: {
    all: ["banners"] as const,
    list: () => ["banners", "list"] as const,
  },
  /**
   * The homepage of the shop as sections (42): the switch with the list,
   * one section with its entries, the preview, and the brands to pick.
   */
  homepage: {
    all: ["homepage"] as const,
    overview: () => ["homepage", "overview"] as const,
    sections: ["homepage", "section"] as const,
    section: (id: Id) => ["homepage", "section", id] as const,
    previews: ["homepage", "preview"] as const,
    preview: (query: HomepagePreviewQuery = {}) =>
      ["homepage", "preview", query] as const,
    brands: () => ["homepage", "brands"] as const,
  },
  products: {
    all: ["products"] as const,
    list: (query: ProductQuery) => ["products", "list", query] as const,
    detail: (id: Id) => ["products", "detail", id] as const,
    /** The prices one pack size had, newest first. */
    priceHistory: (id: Id, variantId: Id) =>
      ["products", "price-history", id, variantId] as const,
    /** The stock history of one pack size, newest first. */
    stockMovements: (id: Id, variantId: Id) =>
      ["products", "stock-movements", id, variantId] as const,
    /** How the price of each pack size comes about (31). */
    pricing: (id: Id) => ["products", "pricing", id] as const,
  },
  orders: {
    all: ["orders"] as const,
    list: (query: OrderQuery) => ["orders", "list", query] as const,
    count: (query: OrderQuery) => ["orders", "count", query] as const,
    detail: (id: Id) => ["orders", "detail", id] as const,
    payment: (id: Id) => ["orders", "payment", id] as const,
    /** What the order cost and earned (32): needs `finance.read`. */
    profit: (id: Id) => ["orders", "profit", id] as const,
  },
  returns: {
    all: ["returns"] as const,
    list: (query: ReturnQuery) => ["returns", "list", query] as const,
    count: (query: ReturnQuery) => ["returns", "count", query] as const,
    detail: (id: Id) => ["returns", "detail", id] as const,
  },
  refunds: {
    all: ["refunds"] as const,
    list: (query: RefundQuery) => ["refunds", "list", query] as const,
    count: (query: RefundQuery) => ["refunds", "count", query] as const,
    detail: (id: Id) => ["refunds", "detail", id] as const,
  },
  invoices: {
    all: ["invoices"] as const,
    list: (query: InvoiceQuery) => ["invoices", "list", query] as const,
    detail: (id: Id) => ["invoices", "detail", id] as const,
  },
  notifications: {
    all: ["notifications"] as const,
    list: (query: NotificationQuery) =>
      ["notifications", "list", query] as const,
    count: (query: NotificationQuery) =>
      ["notifications", "count", query] as const,
    summary: () => ["notifications", "summary"] as const,
    detail: (id: Id) => ["notifications", "detail", id] as const,
  },
  announcements: {
    all: ["announcements"] as const,
    list: (query: AnnouncementQuery) =>
      ["announcements", "list", query] as const,
    detail: (id: Id) => ["announcements", "detail", id] as const,
  },
  search: (text: string) => ["search", text] as const,
  /** The figures of a period (21); each endpoint under its own name. */
  analytics: {
    all: ["analytics"] as const,
    part: (part: string, query: AnalyticsQuery & Record<string, unknown>) =>
      ["analytics", part, query] as const,
  },
  faq: {
    all: ["faq"] as const,
    groups: () => ["faq", "groups"] as const,
    list: (query: FaqQuery = {}) => ["faq", "list", query] as const,
    detail: (id: Id) => ["faq", "detail", id] as const,
  },
  blog: {
    all: ["blog"] as const,
    posts: (query: BlogPostQuery) => ["blog", "posts", query] as const,
    post: (id: Id) => ["blog", "post", id] as const,
    tags: () => ["blog", "tags"] as const,
    categories: () => ["blog", "categories"] as const,
  },
  /** Wholesale quotations (24). */
  quotations: {
    all: ["quotations"] as const,
    list: (query: QuotationQuery) => ["quotations", "list", query] as const,
    detail: (id: Id) => ["quotations", "detail", id] as const,
  },
  /** Referrals (27): lists and counts only. */
  referrals: {
    all: ["referrals"] as const,
    list: (query: ReferralQuery = {}) => ["referrals", "list", query] as const,
    count: (query: ReferralQuery = {}) =>
      ["referrals", "count", query] as const,
  },
  /** Order reviews (28). */
  reviews: {
    all: ["reviews"] as const,
    list: (query: ReviewQuery = {}) => ["reviews", "list", query] as const,
    count: (query: ReviewQuery = {}) => ["reviews", "count", query] as const,
    detail: (id: Id) => ["reviews", "detail", id] as const,
  },
  /**
   * Costs and profit (32). The breakdown of an order is a key of the
   * orders (`orders.profit`), so that whatever loads an order again loads
   * its profit again.
   */
  finance: {
    settings: ["finance", "settings"] as const,
  },
  /**
   * The price rule and what goes with it (31). The pricing of a product is
   * a key of the products (`products.pricing`), so that whatever loads a
   * product again loads its pricing again.
   */
  supply: {
    settings: ["supply", "settings"] as const,
    /** The uploads of the supplier's file, newest first (51). */
    imports: ["supply", "imports"] as const,
    /** The supplier price changes (51): every list with its totals. */
    priceChangesAll: ["supply", "price-changes"] as const,
    priceChanges: (query: Omit<SupplierPriceChangeQuery, "cursor">) =>
      ["supply", "price-changes", query] as const,
    /** The lists of an upload (52): every list with its counts. */
    tasksAll: ["supply", "tasks"] as const,
    tasks: (query: Omit<SupplyTaskQuery, "cursor">) =>
      ["supply", "tasks", query] as const,
    /** The lines that wait for a decision (31): their counts and every list. */
    itemsAll: ["supply", "items"] as const,
    itemCounts: ["supply", "items", "counts"] as const,
    items: (query: Omit<SupplierItemQuery, "cursor">) =>
      ["supply", "items", "list", query] as const,
  },
  /** The Fulfilment & Returns tracker (33): the report, its brands, the orders of a pack size, the adjustments. */
  fulfilment: {
    all: ["fulfilment"] as const,
    report: (query: FulfilmentReportQuery = {}) =>
      ["fulfilment", "report", query] as const,
    brands: (filters: FulfilmentFilters = {}) =>
      ["fulfilment", "brands", filters] as const,
    variant: (variantId: Id, query: FulfilmentOrdersQuery = {}) =>
      ["fulfilment", "variant", variantId, query] as const,
    adjustments: (query: FulfilmentAdjustmentQuery = {}) =>
      ["fulfilment", "adjustments", query] as const,
  },
  /**
   * Box-based shipping (34): what the calculator answered for an order
   * made up. The rules themselves are a group of `settings`.
   */
  shipping: {
    all: ["shipping"] as const,
    /** `null`: nothing to ask yet (the order or the rules are not complete). */
    preview: (input: ShippingPreviewInput | null) =>
      ["shipping", "preview", input] as const,
  },
  /**
   * Back-in-stock emails (35): the rules, the counts, the demand per pack
   * size, the requests. The emails themselves are notifications.
   */
  stockAlerts: {
    all: ["stock-alerts"] as const,
    settings: ["stock-alerts", "settings"] as const,
    summary: ["stock-alerts", "summary"] as const,
    demandAll: ["stock-alerts", "demand"] as const,
    demand: (query: StockAlertDemandQuery = {}) =>
      ["stock-alerts", "demand", query] as const,
    list: (query: StockAlertQuery = {}) =>
      ["stock-alerts", "list", query] as const,
    count: (query: StockAlertQuery = {}) =>
      ["stock-alerts", "count", query] as const,
    detail: (id: Id) => ["stock-alerts", "detail", id] as const,
  },
  /**
   * The newsletter (41): the switch of the sign-up, the counts, and
   * everybody who said yes: addresses without an account and customers.
   */
  newsletter: {
    all: ["newsletter"] as const,
    settings: ["newsletter", "settings"] as const,
    summary: ["newsletter", "summary"] as const,
    subscribersAll: ["newsletter", "subscribers"] as const,
    /** Every page of every list: what a changed or deleted address touches. */
    lists: ["newsletter", "subscribers", "list"] as const,
    list: (query: NewsletterSubscriberQuery = {}) =>
      ["newsletter", "subscribers", "list", query] as const,
    counts: ["newsletter", "subscribers", "count"] as const,
    count: (query: NewsletterSubscriberFilters = {}) =>
      ["newsletter", "subscribers", "count", query] as const,
    detail: (id: Id) => ["newsletter", "subscribers", "detail", id] as const,
    /** The consent records: the proof of every yes (read only). */
    consentsAll: ["newsletter", "consents"] as const,
    consents: (query: NewsletterConsentQuery = {}) =>
      ["newsletter", "consents", "list", query] as const,
    consent: (id: Id) => ["newsletter", "consents", "detail", id] as const,
  },
  /** The synonym groups of the shop's search (38). */
  searchSynonyms: {
    all: ["search-synonyms"] as const,
    list: () => ["search-synonyms", "list"] as const,
  },
  /** Points and rewards (30): the rules, the overview, the accounts, the ledger. */
  rewards: {
    all: ["rewards"] as const,
    settings: ["rewards", "settings"] as const,
    summary: ["rewards", "summary"] as const,
    accounts: (query: RewardAccountQuery = {}) =>
      ["rewards", "accounts", query] as const,
    account: (customerId: Id) => ["rewards", "account", customerId] as const,
    transactions: (query: RewardTransactionQuery = {}) =>
      ["rewards", "transactions", query] as const,
    transactionCount: (query: RewardTransactionQuery = {}) =>
      ["rewards", "transaction-count", query] as const,
  },
  /** Problem reports (29). */
  issues: {
    all: ["issues"] as const,
    list: (query: IssueQuery = {}) => ["issues", "list", query] as const,
    count: (query: IssueQuery = {}) => ["issues", "count", query] as const,
    detail: (id: Id) => ["issues", "detail", id] as const,
  },
  /**
   * Declarations of withdrawal (43): the list, its counts (the one of the
   * declarations to decide is the number of the menu), one declaration,
   * and the ones of an order for its page.
   */
  /**
   * Shopping Carts (47): the one list with its counts, one cart, the
   * figures of a period, the periods of the module, the settings of the
   * reminder emails.
   */
  shoppingCarts: {
    all: ["shopping-carts"] as const,
    list: (query: CartQuery = {}) => ["shopping-carts", "list", query] as const,
    detail: (id: Id) => ["shopping-carts", "detail", id] as const,
    analytics: (query: CartAnalyticsQuery = {}) =>
      ["shopping-carts", "analytics", query] as const,
    settings: ["shopping-carts", "settings"] as const,
    reminderSettings: ["shopping-carts", "reminder-settings"] as const,
  },
  /**
   * The AI chatbot (48): the settings with the status, the text the model
   * is given, the conversations and the figures of a period.
   */
  chatbot: {
    all: ["chatbot"] as const,
    settings: ["chatbot", "settings"] as const,
    prompt: (locale: "en" | "de") => ["chatbot", "prompt", locale] as const,
    conversations: ["chatbot", "conversations"] as const,
    conversationList: (query: ChatConversationQuery = {}) =>
      ["chatbot", "conversations", "list", query] as const,
    conversation: (id: Id) =>
      ["chatbot", "conversations", "detail", id] as const,
    analytics: (query: ChatbotAnalyticsQuery = {}) =>
      ["chatbot", "analytics", query] as const,
  },
  /** Cookie consent (46): the settings of the banner, the figures, the records of one consent ID. */
  cookieConsent: {
    all: ["cookie-consent"] as const,
    settings: ["cookie-consent", "settings"] as const,
    stats: (query: CookieStatsQuery = {}) =>
      ["cookie-consent", "stats", query] as const,
    records: (consentId: string) =>
      ["cookie-consent", "records", consentId] as const,
  },
  withdrawals: {
    all: ["withdrawals"] as const,
    list: (query: WithdrawalQuery = {}) =>
      ["withdrawals", "list", query] as const,
    count: (query: WithdrawalFilters = {}) =>
      ["withdrawals", "count", query] as const,
    detail: (id: Id) => ["withdrawals", "detail", id] as const,
    ofOrder: (orderId: Id) => ["withdrawals", "order", orderId] as const,
  },
  /**
   * The email composer (44): the senders and the signature, the list with
   * its counts, one email, and its preview (read again after every save).
   */
  emails: {
    all: ["emails"] as const,
    settings: ["emails", "settings"] as const,
    lists: ["emails", "list"] as const,
    list: (query: EmailQuery = {}) => ["emails", "list", query] as const,
    counts: ["emails", "count"] as const,
    count: (query: EmailFilters = {}) => ["emails", "count", query] as const,
    detail: (id: Id) => ["emails", "detail", id] as const,
    preview: (id: Id) => ["emails", "preview", id] as const,
  },
  /** Discount codes of the retail shop (26). */
  discounts: {
    all: ["discounts"] as const,
    list: (query: DiscountQuery = {}) => ["discounts", "list", query] as const,
    detail: (id: Id) => ["discounts", "detail", id] as const,
    /** The orders made with a code, by page. */
    uses: (id: Id, query: PageQuery = {}) =>
      ["discounts", "uses", id, query] as const,
  },
  /** Automatic discounts of the retail shop (39). */
  automaticDiscounts: {
    all: ["automatic-discounts"] as const,
    list: (query: AutomaticDiscountQuery = {}) =>
      ["automatic-discounts", "list", query] as const,
    detail: (id: Id) => ["automatic-discounts", "detail", id] as const,
    /** The brands of the catalogue: the choices of a rule and of a discount code. */
    brands: () => ["automatic-discounts", "brands"] as const,
    /** A preview: of what a form holds, or of a rule as it is saved. */
    preview: (subject: unknown, query: PreviewQuery = {}) =>
      ["automatic-discounts", "preview", subject, query] as const,
  },
  /** The wholesale catalogue (25). */
  wholesale: {
    all: ["wholesale"] as const,
    categories: () => ["wholesale", "categories"] as const,
    /** The products of a wholesale category, in display order. */
    categoryProducts: (id: Id) =>
      ["wholesale", "category-products", id] as const,
    products: (query: WholesaleProductQuery) =>
      ["wholesale", "products", query] as const,
    product: (id: Id) => ["wholesale", "product", id] as const,
    /** The stock ledger of a wholesale product, by page. */
    stockMovements: (id: Id, query: WholesaleStockMovementQuery) =>
      ["wholesale", "stock-movements", id, query] as const,
  },
  /**
   * Billing and accounting (40). Its records hang together closely: a
   * payment moves the dashboard, the VAT return, the register and the
   * reports. So every change makes the whole area stale, and the lookups
   * and the preview are kept apart so that typing asks nothing again.
   */
  billing: {
    all: ["billing"] as const,
    settings: () => ["billing", "settings"] as const,
    dashboard: (query: BillingDashboardQuery) =>
      ["billing", "dashboard", query] as const,
    documents: (filters: BillingDocumentFilters) =>
      ["billing", "documents", filters] as const,
    document: (id: Id) => ["billing", "document", id] as const,
    contacts: (filters: BillingContactFilters) =>
      ["billing", "contacts", filters] as const,
    contact: (id: Id) => ["billing", "contact", id] as const,
    entries: (filters: BillingEntryFilters) =>
      ["billing", "entries", filters] as const,
    entry: (id: Id) => ["billing", "entry", id] as const,
    vatReturns: (year: number | undefined) =>
      ["billing", "vat-returns", year ?? null] as const,
    vatReturn: (period: string) => ["billing", "vat-return", period] as const,
    eur: (query: BillingRangeQuery) => ["billing", "eur", query] as const,
    oss: (query: BillingOssQuery) => ["billing", "oss", query] as const,
    thresholds: (year: number | undefined) =>
      ["billing", "thresholds", year ?? null] as const,
    datevPreview: (query: BillingRangeQuery) =>
      ["billing", "datev-preview", query] as const,
    register: (filters: BillingRegisterFilters) =>
      ["billing", "register", filters] as const,
    numbering: (year: number | undefined) =>
      ["billing", "numbering", year ?? null] as const,
    shopOrders: (filters: BillingShopOrderFilters) =>
      ["billing", "shop-orders", filters] as const,
    invoiceCheck: (query: BillingInvoiceCheckQuery) =>
      ["billing", "invoice-check", query] as const,
    audit: (filters: BillingAuditFilters) =>
      ["billing", "audit", filters] as const,
  },
  /** What the invoice form looks up while the admin types; never made stale by a change. */
  billingLookup: {
    contacts: (q: string) => ["billing-lookup", "contacts", q] as const,
    products: (q: string, language: string) =>
      ["billing-lookup", "products", q, language] as const,
    preview: (input: unknown) => ["billing-lookup", "preview", input] as const,
  },
} as const;

type Key = readonly unknown[];

/**
 * What a change to one kind of record makes stale, beyond the record
 * itself. Orders, payments, returns, refunds and stock hang together: a
 * change to one of them moves numbers in the others.
 */
/**
 * What an order moves in the programmes around it (27, 30): a delivery earns
 * coins and makes a referral count; a credit or a cancellation gives
 * redeemed coins back, takes earned ones away and may void a referral.
 */
const loyalty = [queryKeys.rewards.all, queryKeys.referrals.all] as const;

export const invalidation = {
  /** A status change, a cancellation (stock goes back), a delivery change. */
  order: [
    queryKeys.orders.all,
    queryKeys.products.all,
    queryKeys.attention,
    queryKeys.notifications.all,
    ...loyalty,
  ],
  /**
   * A withdrawal decided or completed (43.1): the declarations with their
   * counts, and what an acceptance touches: the order it cancels, the
   * return it opens, the stock, the email to the customer.
   */
  withdrawalDecided: [
    queryKeys.withdrawals.all,
    queryKeys.orders.all,
    queryKeys.returns.all,
    queryKeys.products.all,
    queryKeys.attention,
    queryKeys.notifications.all,
  ],
  /** A correction, a refund: documents and money move. */
  payment: [
    queryKeys.orders.all,
    queryKeys.products.all,
    queryKeys.invoices.all,
    queryKeys.refunds.all,
    queryKeys.attention,
    queryKeys.notifications.all,
    ...loyalty,
  ],
  /** A decided or completed return: the order, its documents, maybe the stock. */
  return: [
    queryKeys.returns.all,
    queryKeys.orders.all,
    queryKeys.products.all,
    queryKeys.invoices.all,
    queryKeys.attention,
    queryKeys.notifications.all,
    ...loyalty,
  ],
  /** A product or category written, archived, deleted or imported: the lists, and the start page, which names the pack sizes running low. */
  catalog: [
    queryKeys.products.all,
    queryKeys.categories.all,
    queryKeys.attention,
    // What a rule gives the price of, its preview and the brands follow the products (39).
    queryKeys.automaticDiscounts.all,
  ],
  /**
   * The supplier's file uploaded or taken back (51): the history, the
   * supplier price changes, the lines that wait, and everything a changed
   * stock, buying price or new draft shows up in.
   */
  supplyImport: [
    queryKeys.supply.imports,
    queryKeys.supply.priceChangesAll,
    queryKeys.supply.tasksAll,
    queryKeys.supply.itemsAll,
    queryKeys.products.all,
    queryKeys.categories.all,
    queryKeys.attention,
    queryKeys.automaticDiscounts.all,
  ],
  /**
   * A waiting line filled in or decided (31): the lines and their counts,
   * the products (a new draft, a stock, a buying price), and the supplier
   * price changes a decision may add to.
   */
  supplyItem: [
    queryKeys.supply.itemsAll,
    queryKeys.supply.priceChangesAll,
    // An entry of a list names the product its line became.
    queryKeys.supply.tasksAll,
    queryKeys.products.all,
    queryKeys.attention,
  ],
  /** A stock change: the product, its ledger, and the low-stock group of the start page. */
  stock: [queryKeys.products.all, queryKeys.attention],
  notification: [
    queryKeys.notifications.all,
    queryKeys.announcements.all,
    queryKeys.attention,
    // The emails of a quotation are shown on its page.
    queryKeys.quotations.all,
    // A message of the email composer is a line of its email (44).
    queryKeys.emails.all,
  ],
  /** A priced, sent or closed quotation: its list, the start page, its emails; accepting takes wholesale stock. */
  quotation: [
    queryKeys.quotations.all,
    queryKeys.attention,
    queryKeys.notifications.all,
    queryKeys.wholesale.all,
  ],
  /** A wholesale category or product: the lists, the details, the ledgers; the quotation lines show the stock. */
  wholesale: [queryKeys.wholesale.all, queryKeys.quotations.all],
  /** A discount code: its list and its page. Orders keep what they were made with. */
  discount: [queryKeys.discounts.all],
  /**
   * An automatic discount (39): its list, its page and every preview, and
   * the products, whose prices follow the rules at once.
   */
  automaticDiscount: [queryKeys.automaticDiscounts.all, queryKeys.products.all],
  /** A decided or answered review: its lists and the start page; a published one earns coins, a rejected or deleted one loses them (30). */
  review: [queryKeys.reviews.all, queryKeys.attention, queryKeys.rewards.all],
  /** Coins adjusted by hand: the account, the lists, the overview. */
  rewards: [queryKeys.rewards.all],
  /**
   * A request taken back, a run, customers told by hand (35): the requests
   * and their counts, and the emails that were queued.
   */
  stockAlert: [queryKeys.stockAlerts.all, queryKeys.notifications.all],
  /**
   * An address unsubscribed or deleted (41): the lists and their counts,
   * the summary, and what an announcement would reach.
   */
  newsletterSubscriber: [
    queryKeys.newsletter.lists,
    queryKeys.newsletter.counts,
    queryKeys.newsletter.summary,
    // An unsubscribe or a deletion withdraws the consent record.
    queryKeys.newsletter.consentsAll,
  ],
  /**
   * A draft written, discarded or sent, a file attached (44): the lists
   * and their counts. The email itself is put into the cache by its answer.
   */
  email: [queryKeys.emails.lists, queryKeys.emails.counts],
  /** An email sent, a message of it sent again (44): the emails, the log of messages, the start page. */
  emailSent: [
    queryKeys.emails.all,
    queryKeys.notifications.all,
    queryKeys.attention,
  ],
  /** Any change in billing and accounting (40): the whole area. */
  billing: [queryKeys.billing.all],
  /** A cancellation invoice of a shop order (40): the area, and the invoices of the webshop. */
  billingShop: [
    queryKeys.billing.all,
    queryKeys.invoices.all,
    queryKeys.orders.all,
  ],
  /** A decided problem report: a refund corrects the order and queues the money, as a return does. */
  issue: [
    queryKeys.issues.all,
    queryKeys.orders.all,
    queryKeys.products.all,
    queryKeys.invoices.all,
    queryKeys.refunds.all,
    queryKeys.attention,
    queryKeys.notifications.all,
    ...loyalty,
  ],
} as const satisfies Record<string, readonly Key[]>;
