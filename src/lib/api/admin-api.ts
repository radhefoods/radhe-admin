import { issuesApi, referralsApi, reviewsApi } from "./endpoints/accounts";
import { adminUsersApi, authApi, rolesApi } from "./endpoints/auth";
import { analyticsApi } from "./endpoints/analytics";
import { bannersApi } from "./endpoints/banners";
import { cookieConsentApi } from "./endpoints/cookie-consent";
import { shoppingCartsApi } from "./endpoints/shopping-carts";
import { chatbotApi } from "./endpoints/chatbot";
import { blogCategoriesApi, blogPostsApi } from "./endpoints/blog";
import {
  catalogSheetsApi,
  categoriesApi,
  productsApi,
} from "./endpoints/catalog";
import { announcementsApi, notificationsApi } from "./endpoints/communication";
import { automaticDiscountsApi } from "./endpoints/automatic-discounts";
import { billingApi } from "./endpoints/billing";
import { discountsApi } from "./endpoints/discounts";
import { emailTestingApi } from "./endpoints/email-testing";
import { emailsApi } from "./endpoints/emails";
import {
  attentionApi,
  invoicesApi,
  ordersApi,
  paymentMethodsApi,
  refundsApi,
  returnsApi,
} from "./endpoints/orders";
import { faqGroupsApi, faqsApi } from "./endpoints/faq";
import { quotationsApi } from "./endpoints/quotations";
import { financeApi } from "./endpoints/finance";
import { fulfilmentApi } from "./endpoints/fulfilment";
import { homepageApi } from "./endpoints/homepage";
import { newsletterApi } from "./endpoints/newsletter";
import { withdrawalsApi } from "./endpoints/withdrawals";
import { rewardsApi } from "./endpoints/rewards";
import { searchSynonymsApi } from "./endpoints/search";
import { shippingApi } from "./endpoints/shipping";
import { stockAlertsApi } from "./endpoints/stock-alerts";
import { supplyApi } from "./endpoints/supply";
import { trustpilotApi } from "./endpoints/trustpilot";
import { customersApi, legalApi, settingsApi } from "./endpoints/shop";
import {
  wholesaleCategoriesApi,
  wholesaleProductsApi,
  wholesaleSheetsApi,
} from "./endpoints/wholesale";
import type { SessionTransport } from "./session";

/**
 * One definition of every endpoint the panel uses, grouped like the API
 * documentation. Nothing else in the panel builds a URL of the API.
 */
export function createAdminApi(transport: SessionTransport) {
  return {
    auth: authApi(transport),
    adminUsers: adminUsersApi(transport),
    roles: rolesApi(transport),
    customers: customersApi(transport),
    settings: settingsApi(transport),
    legal: legalApi(transport),
    categories: categoriesApi(transport),
    products: productsApi(transport),
    catalogSheets: catalogSheetsApi(transport),
    orders: ordersApi(transport),
    returns: returnsApi(transport),
    refunds: refundsApi(transport),
    paymentMethods: paymentMethodsApi(transport),
    invoices: invoicesApi(transport),
    notifications: notificationsApi(transport),
    announcements: announcementsApi(transport),
    attention: attentionApi(transport),
    banners: bannersApi(transport),
    homepage: homepageApi(transport),
    analytics: analyticsApi(transport),
    faqGroups: faqGroupsApi(transport),
    faqs: faqsApi(transport),
    blogPosts: blogPostsApi(transport),
    blogCategories: blogCategoriesApi(transport),
    quotations: quotationsApi(transport),
    wholesaleCategories: wholesaleCategoriesApi(transport),
    wholesaleProducts: wholesaleProductsApi(transport),
    wholesaleSheets: wholesaleSheetsApi(transport),
    discounts: discountsApi(transport),
    automaticDiscounts: automaticDiscountsApi(transport),
    billing: billingApi(transport),
    referrals: referralsApi(transport),
    reviews: reviewsApi(transport),
    issues: issuesApi(transport),
    rewards: rewardsApi(transport),
    finance: financeApi(transport),
    fulfilment: fulfilmentApi(transport),
    shipping: shippingApi(transport),
    supply: supplyApi(transport),
    stockAlerts: stockAlertsApi(transport),
    trustpilot: trustpilotApi(transport),
    newsletter: newsletterApi(transport),
    withdrawals: withdrawalsApi(transport),
    emails: emailsApi(transport),
    searchSynonyms: searchSynonymsApi(transport),
    cookieConsent: cookieConsentApi(transport),
    shoppingCarts: shoppingCartsApi(transport),
    chatbot: chatbotApi(transport),
    // Temporary (37): removed once the design of the emails is chosen.
    emailTesting: emailTestingApi(transport),
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;
