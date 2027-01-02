import type { Route } from "next";
import type { Id } from "@/lib/api/types";

/**
 * Every address of the panel, in one place. Links are checked against the
 * routes that exist (`typedRoutes`), so a page that is renamed breaks the
 * build here and nowhere else.
 */
export const routes = {
  signIn: "/sign-in" as Route,
  changePassword: "/change-password" as Route,
  today: "/" as Route,
  profile: "/profile" as Route,

  orders: "/orders" as Route,
  order: (id: Id) => `/orders/${id}` as Route,
  /** The Fulfilment & Returns tracker (33): units dispatched, returned and kept, per pack size. */
  fulfilment: "/fulfilment" as Route,
  returns: "/returns" as Route,
  return: (id: Id) => `/returns/${id}` as Route,
  /** Problem reports after a delivery (29). */
  issues: "/issues" as Route,
  issue: (id: Id) => `/issues/${id}` as Route,
  /** Declarations of withdrawal from the shop (43). */
  withdrawals: "/withdrawals" as Route,

  /**
   * Shopping Carts (47): one list with a status. The views of the menu
   * (all, active, abandoned, converted) and the two others (inactive,
   * recovered) are addresses of their own, so each can be linked to.
   */
  carts: "/shopping-carts" as Route,
  cartsActive: "/shopping-carts/active" as Route,
  cartsInactive: "/shopping-carts/inactive" as Route,
  cartsAbandoned: "/shopping-carts/abandoned" as Route,
  cartsConverted: "/shopping-carts/converted" as Route,
  cartsRecovered: "/shopping-carts/recovered" as Route,
  cartAnalytics: "/shopping-carts/analytics" as Route,
  cart: (id: Id) => `/shopping-carts/${id}` as Route,

  /** Wholesale quotations (24); the heads-up email links to the detail. */
  quotations: "/quotations" as Route,
  quotation: (id: Id) => `/quotations/${id}` as Route,
  /** The wholesale catalogue (25), apart from the retail one. */
  wholesaleProducts: "/wholesale/products" as Route,
  wholesaleProductNew: "/wholesale/products/new" as Route,
  wholesaleProduct: (id: Id) => `/wholesale/products/${id}` as Route,
  wholesaleCategories: "/wholesale/categories" as Route,
  wholesaleCategoryNew: "/wholesale/categories/new" as Route,
  wholesaleCategory: (id: Id) => `/wholesale/categories/${id}` as Route,

  payments: "/payments" as Route,
  refunds: "/payments/refunds" as Route,
  refund: (id: Id) => `/payments/refunds/${id}` as Route,
  invoices: "/payments/invoices" as Route,
  invoice: (id: Id) => `/payments/invoices/${id}` as Route,

  /**
   * Billing & Accounting (40): one entry of the menu, its pages as tabs.
   * The interface of the area is German or English.
   */
  billing: "/billing" as Route,
  billingDocuments: "/billing/documents" as Route,
  billingDocumentNew: "/billing/documents/new" as Route,
  billingDocument: (id: Id) => `/billing/documents/${id}` as Route,
  billingDocumentEdit: (id: Id) => `/billing/documents/${id}/edit` as Route,
  billingContacts: "/billing/contacts" as Route,
  billingContactNew: "/billing/contacts/new" as Route,
  billingContact: (id: Id) => `/billing/contacts/${id}` as Route,
  billingEntries: "/billing/entries" as Route,
  billingEntryNew: "/billing/entries/new" as Route,
  billingEntry: (id: Id) => `/billing/entries/${id}` as Route,
  billingEntryEdit: (id: Id) => `/billing/entries/${id}/edit` as Route,
  billingWebshop: "/billing/webshop" as Route,
  billingRegister: "/billing/register" as Route,
  billingVatReturns: "/billing/vat-returns" as Route,
  /** A period is `2026-Q4` or `2026-11`. */
  billingVatReturn: (period: string) =>
    `/billing/vat-returns/${encodeURIComponent(period)}` as Route,
  billingReports: "/billing/reports" as Route,
  billingSettings: "/billing/settings" as Route,
  billingAudit: "/billing/audit" as Route,

  customers: "/customers" as Route,
  customer: (id: Id) => `/customers/${id}` as Route,
  /** Referrals (27) and order reviews (28). */
  referrals: "/referrals" as Route,
  reviews: "/reviews" as Route,
  review: (id: Id) => `/reviews/${id}` as Route,
  /** Points and rewards (30): one page with tabs, and a page per account. */
  rewards: "/rewards" as Route,
  rewardAccount: (customerId: Id) => `/rewards/accounts/${customerId}` as Route,

  products: "/catalogue/products" as Route,
  productNew: "/catalogue/products/new" as Route,
  product: (id: Id) => `/catalogue/products/${id}` as Route,
  categories: "/catalogue/categories" as Route,
  /** The display order of the products of a category. */
  categoryProducts: (id: Id) => `/catalogue/categories/${id}/products` as Route,
  /** The long description of a category, in English and German. */
  categoryDescription: (id: Id) =>
    `/catalogue/categories/${id}/description` as Route,
  banners: "/catalogue/banners" as Route,
  /** The homepage of the shop as sections (42). */
  homepage: "/catalogue/homepage" as Route,
  /** The names the search of the shop treats as one (38). */
  searchSynonyms: "/catalogue/search-synonyms" as Route,
  /** Discount codes of the retail shop (26). */
  discounts: "/catalogue/discounts" as Route,
  discountNew: "/catalogue/discounts/new" as Route,
  discount: (id: Id) => `/catalogue/discounts/${id}` as Route,
  /** Automatic discounts of the retail shop (39): rules that reduce prices without a code. */
  automaticDiscounts: "/catalogue/automatic-discounts" as Route,
  /** The upload of the supplier's file, its history and the review list (51). */
  supplierImport: "/catalogue/supplier-import" as Route,
  /**
   * The review list, on the line of one supplier SKU, whether the supplier
   * has the article in stock or not (52).
   */
  supplierReviewLine: (supplierSku: string) =>
    `/catalogue/supplier-import?tab=review&stock=all&q=${encodeURIComponent(supplierSku)}` as Route,
  /** The products whose supplier price changed in an upload (51). */
  supplierPriceChanges: "/catalogue/supplier-price-changes" as Route,
  automaticDiscountNew: "/catalogue/automatic-discounts/new" as Route,
  automaticDiscount: (id: Id) =>
    `/catalogue/automatic-discounts/${id}` as Route,

  /** The start page with its Analytics tab open. */
  analytics: "/?tab=analytics" as Route,

  faq: "/content/faq" as Route,
  blog: "/content/blog" as Route,
  blogPostNew: "/content/blog/new" as Route,
  blogPost: (id: Id) => `/content/blog/${id}` as Route,
  blogCategories: "/content/blog/categories" as Route,

  notifications: "/communication/notifications" as Route,
  notification: (id: Id) => `/communication/notifications/${id}` as Route,
  announcements: "/communication/announcements" as Route,
  announcementNew: "/communication/announcements/new" as Route,
  announcement: (id: Id) => `/communication/announcements/${id}` as Route,
  /** The email composer (44): drafts and the history of what was sent. */
  emails: "/communication/emails" as Route,
  /** One email: a draft is written here, a sent one is read here. */
  email: (id: Id) => `/communication/emails/${id}` as Route,
  /**
   * The senders and the signature of the email composer (44): the tab
   * "Email Settings" of the emails. `/settings/email-senders`, where they
   * stood until 2026-12-25, leads here.
   */
  emailSettings: "/communication/emails?tab=settings" as Route,
  /** The newsletter (41): the addresses that signed up in the shop without an account. */
  newsletter: "/communication/newsletter" as Route,
  /** Back-in-stock emails (35): who waits for which pack size, and the rules. */
  backInStock: "/communication/back-in-stock" as Route,
  /**
   * The AI chatbot (48): one page with four tabs (`?tab=`), and a page per
   * conversation.
   */
  chatbot: "/communication/chatbot" as Route,
  chatConversations: "/communication/chatbot?tab=conversations" as Route,
  /** The conversations of one customer account. */
  chatConversationsOf: (customerId: Id) =>
    `/communication/chatbot?tab=conversations&customerId=${customerId}` as Route,
  chatConversation: (id: Id) =>
    `/communication/chatbot/conversations/${id}` as Route,

  settings: "/settings" as Route,
  settingsCompany: "/settings/company" as Route,
  /** The rules of delivery by the box and their calculator (34). */
  settingsShipping: "/settings/shipping" as Route,
  settingsDeliveryFee: "/settings/delivery-fee" as Route,
  /** The price rule, the safety buffer and the brand list (31); needs `catalog.read`. */
  settingsPricing: "/settings/pricing" as Route,
  /** What one order costs the shop (32); needs `finance.read`. */
  settingsOrderCosts: "/settings/order-costs" as Route,
  settingsOrders: "/settings/orders" as Route,
  settingsPayments: "/settings/payments" as Route,
  /** What the footer of the shop shows: social media links, contact, opening times. */
  settingsFooter: "/settings/footer" as Route,
  /** The cookie banner of the shop (46): what it asks, how visitors decided, the proof of a decision. */
  settingsCookieConsent: "/settings/cookie-consent" as Route,
  /** The periods of the Shopping Carts (47); needs `carts.read`. */
  settingsShoppingCarts: "/settings/shopping-carts" as Route,
  /** Temporary (37): test emails for choosing their design; needs `settings.manage`. */
  settingsEmailTesting: "/settings/email-testing" as Route,
  legal: "/settings/legal" as Route,
  legalDocument: (id: Id) => `/settings/legal/${id}` as Route,
  team: "/settings/team" as Route,
  roles: "/settings/roles" as Route,

  styleguide: "/styleguide" as Route,
} as const;

/** An address with query parameters; empty values are left out. */
export function withQuery(
  path: Route,
  query: Record<string, string | number | boolean | null | undefined>,
): Route {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const search = params.toString();
  return (search ? `${path}?${search}` : path) as Route;
}

/** Any origin will do: an address is read against it to see whether it stays on it. */
const SAME_ORIGIN = "https://panel.invalid";

/**
 * A browser drops tabs and line breaks from an address and reads a
 * backslash as a slash, so `/<tab>/evil.example` is `//evil.example` to it.
 * An address the panel wrote itself is encoded and holds none of these.
 */
function hasUnsafeCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

/**
 * Where to go after signing in. Only an address inside the panel is
 * accepted: a link from outside can never send the admin elsewhere.
 */
export function safeReturnTo(value: string | null | undefined): Route {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return routes.today;
  }
  if (hasUnsafeCharacter(value)) return routes.today;
  let url: URL;
  try {
    url = new URL(value, SAME_ORIGIN);
  } catch {
    return routes.today;
  }
  // Read as the browser reads it: whatever leaves the origin is refused.
  if (url.origin !== SAME_ORIGIN) return routes.today;
  if (url.pathname.startsWith("/sign-in")) return routes.today;
  return value as Route;
}
