import type {
  BillingCorrectionInvalidDetails,
  BillingDocumentStateDetails,
  BillingEntryInvalidDetails,
  BillingFileInvalidDetails,
  BillingFileNotFoundDetails,
  BillingIncompleteDetails,
  BillingOssRateMissingDetails,
  BillingPaymentInvalidDetails,
  BillingPeriodInvalidDetails,
  BillingPeriodLockedDetails,
  BillingRetentionActiveDetails,
  BillingVatIdInvalidDetails,
  Cents,
  CompanyMissingField,
  EmailProblem,
  Id,
  LegalType,
  OrderStatus,
  QuotationStatus,
  Refundable,
  RefundMethod,
  RefundStatus,
} from "./types";

/**
 * Every error code the admin API documents (section 17.3, without the codes
 * only the shop can receive). The API's `message` is English and written
 * for developers; the panel maps the `code` to its own sentence
 * (`error-text.ts`) and shows the `message` with the request id only for
 * errors nobody expected.
 */
export const API_ERROR_CODES = [
  // generic (0.3)
  "VALIDATION_FAILED",
  "BAD_REQUEST",
  "NOT_FOUND",
  "CONFLICT",
  "FORBIDDEN",
  "ORIGIN_NOT_ALLOWED",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "SERVICE_UNAVAILABLE",
  // session (0.3, 1)
  "AUTH_TOKEN_INVALID",
  "AUTH_REFRESH_INVALID",
  "AUTH_SESSION_REVOKED",
  "ADMIN_CREDENTIALS_INVALID",
  "ADMIN_ACCOUNT_LOCKED",
  "ADMIN_ACCOUNT_DISABLED",
  "ADMIN_MFA_TOKEN_INVALID",
  "ADMIN_MFA_CODE_INVALID",
  "ADMIN_MFA_SETUP_REQUIRED",
  "ADMIN_PASSWORD_CHANGE_REQUIRED",
  "ADMIN_PERMISSION_DENIED",
  // admin users and roles (2, 3)
  "ADMIN_NOT_FOUND",
  "ADMIN_EMAIL_TAKEN",
  "ADMIN_SELF_MODIFICATION",
  "ROLE_NOT_FOUND",
  "ROLE_KEY_TAKEN",
  "ROLE_IN_USE",
  "ROLE_IS_SYSTEM",
  "ROLE_PERMISSION_UNKNOWN",
  // customers (4)
  "CUSTOMER_NOT_FOUND",
  "CUSTOMER_DELETED",
  // legal (6)
  "LEGAL_DOCUMENT_NOT_FOUND",
  "LEGAL_DOCUMENT_PUBLISHED",
  "LEGAL_VERSION_SUPERSEDED",
  "LEGAL_COMPARE_MISMATCH",
  "LEGAL_SLUG_TAKEN",
  "LEGAL_TEXTS_NOT_READY",
  // categories (7)
  "CATEGORY_NOT_FOUND",
  "CATEGORY_PARENT_INVALID",
  "CATEGORY_TOO_DEEP",
  "CATEGORY_SLUG_TAKEN",
  "CATEGORY_ORDER_INVALID",
  "CATEGORY_PRODUCT_ORDER_INVALID",
  "CATEGORY_HAS_CHILDREN",
  "CATEGORY_HAS_PRODUCTS",
  // products, stock and images (8)
  "PRODUCT_NOT_FOUND",
  "PRODUCT_PRICE_INVALID",
  "PRODUCT_QUANTITY_INVALID",
  "PRODUCT_VARIANT_INVALID",
  "PRODUCT_VARIANT_NOT_FOUND",
  "PRODUCT_VARIANT_LAST",
  "PRODUCT_VARIANT_IN_USE",
  "PRODUCT_SKU_TAKEN",
  "PRODUCT_SLUG_TAKEN",
  "PRODUCT_IS_ACTIVE",
  "PRODUCT_IN_USE",
  "STOCK_CHANGE_INVALID",
  "STOCK_INSUFFICIENT",
  "IMAGE_REQUIRED",
  "IMAGE_INVALID",
  "IMAGE_FORMAT_NOT_ALLOWED",
  "IMAGE_DIMENSIONS_INVALID",
  "IMAGE_LIMIT_REACHED",
  "IMAGE_ORDER_INVALID",
  "IMAGE_NOT_FOUND",
  "FILE_TOO_LARGE",
  "STORAGE_UNAVAILABLE",
  // orders (9)
  "ORDER_NOT_FOUND",
  "ORDER_ITEM_NOT_FOUND",
  "ORDER_QUANTITY_INVALID",
  "ORDER_TRANSITION_NOT_ALLOWED",
  "ORDER_CANNOT_BE_CANCELLED",
  "ORDER_CANNOT_BE_CHANGED",
  "ORDER_CHANGED_MEANWHILE",
  "ORDER_NOT_PACKABLE",
  // returns (10)
  "RETURN_NOT_FOUND",
  "RETURN_NOT_POSSIBLE",
  "RETURN_QUANTITY_INVALID",
  "RETURN_TRANSITION_NOT_ALLOWED",
  // payments, refunds, invoices (11, 12)
  "COMPANY_DETAILS_MISSING",
  "PAYMENTS_NOT_CONFIGURED",
  "PAYMENT_PROVIDER_ERROR",
  "REFUND_NOT_FOUND",
  "REFUND_AMOUNT_INVALID",
  "REFUND_METHOD_INVALID",
  "REFUND_TRANSITION_NOT_ALLOWED",
  "INVOICE_NOT_FOUND",
  // notifications and announcements (13, 14)
  "NOTIFICATION_NOT_FOUND",
  "NOTIFICATION_TRANSITION_NOT_ALLOWED",
  "ANNOUNCEMENT_NOT_FOUND",
  "ANNOUNCEMENT_NO_RECIPIENTS",
  "MAIL_DELIVERY_FAILED",
  // banners (20)
  "BANNER_NOT_FOUND",
  "BANNER_LIMIT_REACHED",
  "BANNER_SCHEDULE_INVALID",
  "BANNER_ORDER_INVALID",
  // the homepage as sections (42)
  "HOMEPAGE_SECTION_NOT_FOUND",
  "HOMEPAGE_SECTION_INVALID",
  "HOMEPAGE_ITEMS_INVALID",
  "HOMEPAGE_ORDER_INVALID",
  "HOMEPAGE_SCHEDULE_INVALID",
  "HOMEPAGE_SECTION_LIMIT_REACHED",
  // analytics (21)
  "ANALYTICS_RANGE_INVALID",
  // FAQ (22)
  "FAQ_NOT_FOUND",
  "FAQ_GROUP_NOT_FOUND",
  "FAQ_ORDER_INVALID",
  "FAQ_GROUP_ORDER_INVALID",
  "FAQ_GROUP_HAS_FAQS",
  // blog (23)
  "BLOG_POST_NOT_FOUND",
  "BLOG_CATEGORY_NOT_FOUND",
  "BLOG_POST_SLUG_TAKEN",
  "BLOG_CATEGORY_SLUG_TAKEN",
  "BLOG_CATEGORY_HAS_POSTS",
  "BLOG_CATEGORY_ORDER_INVALID",
  "BLOG_POST_INCOMPLETE",
  // wholesale quotations (24)
  "QUOTATION_NOT_FOUND",
  "QUOTATION_ITEM_NOT_FOUND",
  "QUOTATION_NOT_PRICED",
  "QUOTATION_STATUS_INVALID",
  // wholesale catalogue (25)
  "WHOLESALE_CATEGORY_NOT_FOUND",
  "WHOLESALE_CATEGORY_SLUG_TAKEN",
  "WHOLESALE_CATEGORY_HAS_PRODUCTS",
  "WHOLESALE_CATEGORY_ORDER_INVALID",
  "WHOLESALE_PRODUCT_NOT_FOUND",
  "WHOLESALE_PRODUCT_SLUG_TAKEN",
  "WHOLESALE_PRODUCT_ORDER_INVALID",
  "WHOLESALE_SKU_NOT_FOUND",
  "WHOLESALE_SKU_TAKEN",
  "WHOLESALE_SKU_INVALID",
  "WHOLESALE_SKU_LAST",
  // discount codes (26)
  "DISCOUNT_NOT_FOUND",
  "DISCOUNT_VALUE_INVALID",
  "DISCOUNT_SCHEDULE_INVALID",
  "DISCOUNT_CODE_TAKEN",
  "DISCOUNT_IN_USE",
  "DISCOUNT_SCOPE_INVALID",
  "DISCOUNT_ELIGIBILITY_INVALID",
  // automatic discounts (39)
  "AUTOMATIC_DISCOUNT_NOT_FOUND",
  "AUTOMATIC_DISCOUNT_INVALID",
  // order reviews (28)
  "REVIEW_NOT_FOUND",
  // problem reports (29)
  "ISSUE_NOT_FOUND",
  "ISSUE_TRANSITION_NOT_ALLOWED",
  "ISSUE_QUANTITY_INVALID",
  // points and rewards (30)
  "REWARDS_AMOUNT_INVALID",
  "REWARDS_SETTINGS_INVALID",
  // fulfilment and returns tracker (33)
  "FULFILMENT_ADJUSTMENT_INVALID",
  // the supplier's file (31, 51, 52)
  "SUPPLY_FILE_FORMAT",
  "SUPPLY_MISSING_STOCK_REQUIRED",
  "SUPPLY_IMPORT_NOT_FOUND",
  "SUPPLY_IMPORT_NOT_REVERTIBLE",
  "SUPPLY_PRICE_CHANGE_NOT_FOUND",
  "SUPPLY_TASK_NOT_FOUND",
  "SUPPLIER_ITEM_NOT_FOUND",
  "SUPPLIER_ITEM_INCOMPLETE",
  "SUPPLIER_ITEM_LINKED",
  // back-in-stock emails (35)
  "STOCK_ALERTS_DISABLED",
  "STOCK_ALERT_NOT_IN_STOCK",
  "STOCK_ALERT_NOT_FOUND",
  // the newsletter (41)
  "NEWSLETTER_DISABLED",
  "NEWSLETTER_SUBSCRIBER_NOT_FOUND",
  "NEWSLETTER_SUBSCRIBER_IS_CUSTOMER",
  // declarations of withdrawal (43)
  "WITHDRAWAL_NOT_FOUND",
  "WITHDRAWAL_LINK_FIXED",
  "WITHDRAWAL_ALREADY_DECIDED",
  "WITHDRAWAL_ORDER_MISSING",
  "WITHDRAWAL_NOT_ACCEPTED",
  // cookie consent (46)
  "COOKIE_CONSENT_NOT_FOUND",
  // shopping carts (47)
  "SHOPPING_CART_NOT_FOUND",
  "CART_REMINDER_NOT_ALLOWED",
  // the AI chatbot (48)
  "CHATBOT_NOT_CONFIGURED",
  "CHATBOT_TEST_FAILED",
  "CHAT_CONVERSATION_NOT_FOUND",
  // the email composer (44)
  "EMAIL_NOT_FOUND",
  "EMAIL_NOT_DRAFT",
  "EMAIL_NOT_READY",
  "EMAIL_RECIPIENT_INVALID",
  "EMAIL_MARKETING_CONSENT_MISSING",
  "EMAIL_SENDER_INVALID",
  "EMAIL_FILE_INVALID",
  "EMAIL_FILE_NOT_FOUND",
  "EMAIL_TEST_FAILED",
  // search synonyms (38)
  "SEARCH_SYNONYM_NOT_FOUND",
  "SEARCH_SYNONYM_INVALID",
  // billing and accounting (40; billing.md, section 13)
  "BILLING_CONTACT_NOT_FOUND",
  "BILLING_DOCUMENT_NOT_FOUND",
  "BILLING_DOCUMENT_LOCKED",
  "BILLING_DOCUMENT_INCOMPLETE",
  "BILLING_DOCUMENT_STATE",
  "BILLING_CORRECTION_INVALID",
  "BILLING_PAYMENT_INVALID",
  "BILLING_PAYMENT_NOT_FOUND",
  "BILLING_VAT_ID_INVALID",
  "BILLING_OSS_RATE_MISSING",
  "BILLING_ENTRY_NOT_FOUND",
  "BILLING_ENTRY_INVALID",
  "BILLING_FILE_NOT_FOUND",
  "BILLING_FILE_INVALID",
  "BILLING_ARCHIVE_NOT_CONFIGURED",
  "BILLING_RETENTION_ACTIVE",
  "BILLING_PERIOD_LOCKED",
  "BILLING_PERIOD_INVALID",
  "BILLING_E_INVOICE_UNREADABLE",
  "BILLING_EMAIL_FAILED",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/**
 * Codes the panel itself raises: the API could not be reached, it answered
 * with something that is not its error format, or the upload was stopped.
 */
export type ClientErrorCode =
  "NETWORK_ERROR" | "UNEXPECTED_RESPONSE" | "UPLOAD_ABORTED";

export type ErrorCode = ApiErrorCode | ClientErrorCode;

const KNOWN_CODES: ReadonlySet<string> = new Set<string>([
  ...API_ERROR_CODES,
  "NETWORK_ERROR",
  "UNEXPECTED_RESPONSE",
  "UPLOAD_ABORTED",
]);

/** One entry of `details` for `VALIDATION_FAILED` (0.3). */
export interface FieldProblem {
  field: string;
  problems: string[];
}

/** `details` per code, as documented with each endpoint. */
export interface ErrorDetails {
  VALIDATION_FAILED: FieldProblem[];
  ADMIN_PERMISSION_DENIED: { required: string[] };
  ADMIN_ACCOUNT_LOCKED: { retryAfterSeconds: number };
  ROLE_PERMISSION_UNKNOWN: { unknown: string[] };
  /** The figures of the pack size over all dates (33); absent when the adjustment changes nothing. */
  FULFILMENT_ADJUSTMENT_INVALID:
    | { current: { dispatched: number; returned: number; net: number } }
    | undefined;
  /** The address, and the legal page that has it (6). */
  LEGAL_SLUG_TAKEN: { slug: string; type: LegalType };
  /** Why the reminder email of a cart may not go (47). */
  CART_REMINDER_NOT_ALLOWED: { reason: string } | undefined;
  /** Why the model did not answer a test question, and what AWS said (48). */
  CHATBOT_TEST_FAILED: { reason: string; message: string } | undefined;
  /** The number of the published version, and of the draft it overtook (6). */
  LEGAL_VERSION_SUPERSEDED: { current: number; version: number };
  /** One line per file that is missing or unfinished: nothing was published (6). */
  LEGAL_TEXTS_NOT_READY: { problems: string[] } | undefined;
  /** The columns the supplier's file lacks, and the ones it must have (51). */
  SUPPLY_FILE_FORMAT:
    { missingColumns?: string[]; requiredColumns?: string[] } | undefined;
  /**
   * How many pack sizes the file lacks, how many of them have no stock
   * typed, and the first 100 of those lines (51). Nothing was written.
   */
  SUPPLY_MISSING_STOCK_REQUIRED:
    { missing?: number; unanswered?: number; itemIds?: Id[] } | undefined;
  /** What a waiting line still lacks before it can become a product (31). */
  SUPPLIER_ITEM_INCOMPLETE: { problems?: string[] } | undefined;
  CATEGORY_ORDER_INVALID: { expected: Id[] };
  CATEGORY_PRODUCT_ORDER_INVALID: { unknown: Id[]; expected: Id[] };
  /**
   * `lowestPrice`: a regular price sent for a pack size that follows the
   * buying price is below what the pack costs (8, 31).
   */
  PRODUCT_PRICE_INVALID: {
    regularPrice?: Cents;
    salePrice?: Cents | null;
    lowestPrice?: Cents;
  };
  PRODUCT_VARIANT_INVALID:
    { families?: string[]; baseQuantity?: number; sku?: string } | undefined;
  STOCK_INSUFFICIENT: {
    productId: Id;
    variantId: Id;
    sku: string;
    available: number;
    wanted: number;
  };
  IMAGE_FORMAT_NOT_ALLOWED: { accepted: string[] };
  /**
   * Products and categories name `minimum` (one side); a banner names
   * `minimumHeight` with it, or `landscape: true` when the picture is not
   * wider than tall (20).
   */
  IMAGE_DIMENSIONS_INVALID: {
    width: number;
    height: number;
    minimum?: number;
    minimumHeight?: number;
    landscape?: true;
  };
  IMAGE_LIMIT_REACHED: { maximum: number; remaining: number };
  IMAGE_ORDER_INVALID: { expected: Id[] } | undefined;
  BANNER_LIMIT_REACHED: { maximum: number };
  BANNER_ORDER_INVALID: { expected: Id[] } | undefined;
  /** The source does not fit the type, or the source `category` has no category of the catalogue. */
  HOMEPAGE_SECTION_INVALID:
    { type?: string; source?: string; categoryId?: Id | null } | undefined;
  /** `wrong_kind` and `duplicate` name the place of the entry; `unknown` the entries. */
  HOMEPAGE_ITEMS_INVALID:
    | {
        reason?: "wrong_kind" | "duplicate" | "unknown";
        index?: number;
        items?: unknown[];
      }
    | undefined;
  HOMEPAGE_ORDER_INVALID: { expected: Id[] } | undefined;
  HOMEPAGE_SECTION_LIMIT_REACHED: { maximum: number } | undefined;
  FAQ_ORDER_INVALID: { unknown: Id[]; expected: Id[] } | undefined;
  FAQ_GROUP_ORDER_INVALID: { expected: Id[] } | undefined;
  FAQ_GROUP_HAS_FAQS: { faqs: number } | undefined;
  BLOG_CATEGORY_HAS_POSTS: { posts: number } | undefined;
  BLOG_CATEGORY_ORDER_INVALID: { expected: Id[] } | undefined;
  /** `missing` names the fields a post needs before it is published: `content.en`. */
  BLOG_POST_INCOMPLETE: { missing: string[] } | undefined;
  QUOTATION_ITEM_NOT_FOUND: { id: Id } | undefined;
  /** The lines without a price. */
  QUOTATION_NOT_PRICED: { unpriced: Id[] } | undefined;
  QUOTATION_STATUS_INVALID:
    { status: QuotationStatus; allowed: QuotationStatus[] } | undefined;
  WHOLESALE_CATEGORY_ORDER_INVALID:
    { unknown?: Id[]; expected?: Id[] } | undefined;
  WHOLESALE_PRODUCT_ORDER_INVALID:
    { unknown?: Id[]; expected?: Id[] } | undefined;
  /** Mixed units, the same pack and carton twice, an article number twice, more than 20. */
  WHOLESALE_SKU_INVALID:
    { families?: string[]; sku?: string; baseQuantity?: number } | undefined;
  /** The code was used or reserved by orders: its text cannot change, it cannot be deleted. */
  DISCOUNT_IN_USE: { usedCount: number; reservedCount: number } | undefined;
  /** With `categoryIds`: categories that do not exist. Without: a scope on a free-delivery code. */
  DISCOUNT_SCOPE_INVALID: { categoryIds?: Id[] } | undefined;
  /** `scope`: no category and no brand; a list: the `ids` that do not exist; `endsAt`: not after the start. */
  AUTOMATIC_DISCOUNT_INVALID:
    | {
        field?:
          | "scope"
          | "categoryIds"
          | "excludedProductIds"
          | "excludedVariantIds"
          | "endsAt";
        ids?: Id[];
      }
    | undefined;
  ORDER_TRANSITION_NOT_ALLOWED: {
    from: OrderStatus;
    to: OrderStatus;
    allowed: OrderStatus[];
  };
  ORDER_CANNOT_BE_CHANGED: { status: OrderStatus; allowedIn: OrderStatus[] };
  ORDER_CANNOT_BE_CANCELLED: { status: OrderStatus };
  /** A packing list was asked for an order that waits for its payment or was cancelled. */
  ORDER_NOT_PACKABLE: { status: OrderStatus } | undefined;
  ORDER_QUANTITY_INVALID: { min: number; max: number };
  ORDER_ITEM_NOT_FOUND: { variantIds?: Id[] } | undefined;
  RETURN_TRANSITION_NOT_ALLOWED: { from: string; to: string };
  RETURN_QUANTITY_INVALID:
    { productId?: Id; variantId?: Id; sku?: string; max?: number } | undefined;
  COMPANY_DETAILS_MISSING: { missing: CompanyMissingField[] };
  REFUND_AMOUNT_INVALID: Refundable | undefined;
  REFUND_TRANSITION_NOT_ALLOWED: {
    status: RefundStatus;
    method: RefundMethod;
  };
  /** The name the search cannot read (38); absent when fewer than two different names are left. */
  SEARCH_SYNONYM_INVALID: { term?: string } | undefined;
  // The email composer (44).
  /** What the draft misses. A test names `subject` and `body` only. */
  EMAIL_NOT_READY: { problems?: EmailProblem[] } | undefined;
  /** The addresses of `to` that did not ask for news. */
  EMAIL_MARKETING_CONSENT_MISSING: { addresses?: string[] } | undefined;
  EMAIL_RECIPIENT_INVALID: { customerId?: Id } | undefined;
  /**
   * A draft: `senderId`. The settings: `address` with `domain` (another
   * domain), `address` alone (twice, or the sender of the server), or
   * `defaultSender` (not an active sender of the list).
   */
  EMAIL_SENDER_INVALID:
    | {
        senderId?: string;
        address?: string;
        domain?: string;
        defaultSender?: string;
      }
    | undefined;
  /**
   * `files` with `allowed`: what was refused and the endings an email
   * carries. `maxFiles`, `maxImages`: too many. `maxBytes` with `bytes`:
   * too large together.
   */
  EMAIL_FILE_INVALID:
    | {
        files?: string[];
        allowed?: string[];
        maxFiles?: number;
        maxImages?: number;
        maxBytes?: number;
        bytes?: number;
      }
    | undefined;
  // Billing and accounting (40). Each is absent where the API names nothing.
  BILLING_DOCUMENT_INCOMPLETE: BillingIncompleteDetails | undefined;
  BILLING_DOCUMENT_STATE: BillingDocumentStateDetails | undefined;
  BILLING_CORRECTION_INVALID: BillingCorrectionInvalidDetails | undefined;
  BILLING_PAYMENT_INVALID: BillingPaymentInvalidDetails | undefined;
  BILLING_VAT_ID_INVALID: BillingVatIdInvalidDetails | undefined;
  BILLING_OSS_RATE_MISSING: BillingOssRateMissingDetails | undefined;
  BILLING_ENTRY_INVALID: BillingEntryInvalidDetails | undefined;
  BILLING_FILE_NOT_FOUND: BillingFileNotFoundDetails | undefined;
  BILLING_FILE_INVALID: BillingFileInvalidDetails | undefined;
  BILLING_RETENTION_ACTIVE: BillingRetentionActiveDetails | undefined;
  BILLING_PERIOD_LOCKED: BillingPeriodLockedDetails | undefined;
  BILLING_PERIOD_INVALID: BillingPeriodInvalidDetails | undefined;
}

export class ApiError extends Error {
  /** HTTP status; 0 when the API was not reached. */
  readonly status: number;
  /**
   * A documented code, or a client code. A code the panel does not know
   * (a newer API) is kept in `rawCode` and reported as `INTERNAL_ERROR`,
   * so that the interface always has a sentence for it.
   */
  readonly code: ErrorCode;
  readonly rawCode: string;
  readonly details: unknown;
  /** Shown on unexpected errors, for finding the request in the API's log. */
  readonly requestId: string | null;

  constructor(input: {
    status: number;
    code: string;
    message: string;
    details?: unknown;
    requestId?: string | null;
  }) {
    super(input.message);
    this.name = "ApiError";
    this.status = input.status;
    this.rawCode = input.code;
    this.code = KNOWN_CODES.has(input.code)
      ? (input.code as ErrorCode)
      : "INTERNAL_ERROR";
    this.details = input.details;
    this.requestId = input.requestId ?? null;
  }
}

type WithCode<C extends ErrorCode> = ApiError & {
  code: C;
  details: C extends keyof ErrorDetails ? ErrorDetails[C] : unknown;
};

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** Narrowing check with typed `details`. */
export function hasErrorCode<C extends ErrorCode>(
  error: unknown,
  ...codes: C[]
): error is WithCode<C> {
  return isApiError(error) && (codes as ErrorCode[]).includes(error.code);
}

/**
 * The problems of a `VALIDATION_FAILED` answer by field path
 * (`tiers.0.fee`, `name.en`), for showing them next to the field.
 */
export function fieldProblems(error: unknown): Record<string, string[]> {
  if (!hasErrorCode(error, "VALIDATION_FAILED")) return {};
  const details: unknown = error.details;
  if (!Array.isArray(details)) return {};
  const byField: Record<string, string[]> = {};
  for (const entry of details as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const { field, problems } = entry as Partial<FieldProblem>;
    if (typeof field !== "string" || !Array.isArray(problems)) continue;
    byField[field] = [
      ...(byField[field] ?? []),
      ...problems.filter((problem) => typeof problem === "string"),
    ];
  }
  return byField;
}

/** The session is over, or was never there: nothing to report as an error. */
export function isSessionError(error: unknown): boolean {
  return hasErrorCode(
    error,
    "AUTH_TOKEN_INVALID",
    "AUTH_REFRESH_INVALID",
    "AUTH_SESSION_REVOKED",
    "ADMIN_ACCOUNT_DISABLED",
    "ADMIN_PASSWORD_CHANGE_REQUIRED",
  );
}

/** Errors worth showing the request id for: nothing the admin did wrong. */
export function isUnexpectedError(error: unknown): boolean {
  if (!isApiError(error)) return true;
  // The 503 answers of billing (40) are said in full by the sentence of the
  // code, there is nothing to look up: the archive has no key, the mail
  // provider refused.
  if (
    error.code === "BILLING_ARCHIVE_NOT_CONFIGURED" ||
    error.code === "BILLING_EMAIL_FAILED"
  ) {
    return false;
  }
  return (
    error.status >= 500 ||
    error.code === "INTERNAL_ERROR" ||
    error.code === "UNEXPECTED_RESPONSE" ||
    error.code === "BAD_REQUEST"
  );
}

/**
 * Whether asking again can help, and is safe. Used for reads only: the
 * network failed, the API was busy (429) or briefly unavailable.
 */
export function isRetryable(error: unknown): boolean {
  if (!isApiError(error)) return false;
  if (error.code === "NETWORK_ERROR" || error.code === "RATE_LIMITED") {
    return true;
  }
  return error.status === 502 || error.status === 503 || error.status === 504;
}
