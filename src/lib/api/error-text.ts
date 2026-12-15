import { formatMoney } from "@/lib/format/money";
import { humanize } from "@/lib/status";
import {
  hasErrorCode,
  isApiError,
  isUnexpectedError,
  type ErrorCode,
} from "./errors";

/**
 * What the panel says for each error code. The API's own `message` is
 * English for developers and is shown, with the request id, only for errors
 * nobody expected.
 */
export const ERROR_TEXT: Record<ErrorCode, string> = {
  // the panel's own
  NETWORK_ERROR:
    "The API could not be reached. Check the connection and try again.",
  UNEXPECTED_RESPONSE: "The API gave an answer the panel does not understand.",
  UPLOAD_ABORTED: "The upload was stopped.",
  // generic
  VALIDATION_FAILED: "Some values are not valid. Check the marked fields.",
  BAD_REQUEST: "The request was not accepted.",
  NOT_FOUND: "This does not exist (any more).",
  CONFLICT: "This collides with the current state. Reload and try again.",
  FORBIDDEN: "This is not allowed.",
  ORIGIN_NOT_ALLOWED:
    "The API does not accept changes from this address. The panel's address must be listed in the API's CORS_ORIGINS.",
  RATE_LIMITED: "Too many requests. Wait a moment and try again.",
  INTERNAL_ERROR: "Something went wrong on the server.",
  SERVICE_UNAVAILABLE: "The API is not available at the moment.",
  // session
  AUTH_TOKEN_INVALID: "You are signed out. Sign in again.",
  AUTH_REFRESH_INVALID: "Your session has ended. Sign in again.",
  AUTH_SESSION_REVOKED:
    "Your session was ended: signed out elsewhere, or your account changed. Sign in again.",
  ADMIN_CREDENTIALS_INVALID: "Email or password is not correct.",
  ADMIN_ACCOUNT_LOCKED:
    "Too many wrong attempts. The account is locked for a while.",
  ADMIN_ACCOUNT_DISABLED: "This account is disabled.",
  ADMIN_MFA_TOKEN_INVALID:
    "The sign-in took too long. Start again with email and password.",
  ADMIN_MFA_CODE_INVALID:
    "The code is not correct, or was used already. Wait for the next code.",
  ADMIN_MFA_SETUP_REQUIRED: "The authenticator has to be set up first.",
  ADMIN_PASSWORD_CHANGE_REQUIRED: "Set your own password before anything else.",
  ADMIN_PERMISSION_DENIED: "Your role does not allow this.",
  // admin users and roles
  ADMIN_NOT_FOUND: "This admin does not exist (any more).",
  ADMIN_EMAIL_TAKEN: "An admin with this email exists already.",
  ADMIN_SELF_MODIFICATION:
    "You cannot change your own role or status, and one active super admin must remain.",
  ROLE_NOT_FOUND: "This role does not exist (any more).",
  ROLE_KEY_TAKEN: "A role with this key exists already.",
  ROLE_IN_USE:
    "The role is still assigned to an admin. Give them another role first.",
  ROLE_IS_SYSTEM: "The super admin role cannot be changed or deleted.",
  ROLE_PERMISSION_UNKNOWN:
    "The role contains a permission the API does not know.",
  // customers
  CUSTOMER_NOT_FOUND: "This customer does not exist (any more).",
  CUSTOMER_DELETED:
    "The customer closed this account. It cannot be blocked or unblocked.",
  // legal
  LEGAL_DOCUMENT_NOT_FOUND: "This legal text does not exist (any more).",
  LEGAL_DOCUMENT_PUBLISHED:
    "A published version can never change. Create a new version instead.",
  LEGAL_SLUG_TAKEN: "This address belongs to another legal page.",
  // categories
  CATEGORY_NOT_FOUND: "This category does not exist (any more).",
  CATEGORY_PARENT_INVALID:
    "This parent is not possible: it is missing, or it is the category itself or one below it.",
  CATEGORY_TOO_DEEP: "Categories go three levels deep at most.",
  CATEGORY_SLUG_TAKEN: "Another category already uses this address (slug).",
  CATEGORY_ORDER_INVALID:
    "The categories changed in the meantime. The list was loaded again.",
  CATEGORY_PRODUCT_ORDER_INVALID:
    "Some of these products are no longer in this category. The list was loaded again.",
  CATEGORY_HAS_CHILDREN:
    "The category still has sub-categories. Move or delete them first.",
  CATEGORY_HAS_PRODUCTS:
    "The category still has products. Move them first, or hide the category instead.",
  // products, stock and images
  PRODUCT_NOT_FOUND: "This product does not exist (any more).",
  PRODUCT_PRICE_INVALID:
    "The sale price must be below the regular price, and a sale is given either as a price or as a percentage.",
  PRODUCT_QUANTITY_INVALID:
    "The largest order quantity must not be below the smallest.",
  PRODUCT_VARIANT_INVALID:
    "The pack sizes of a product are all of one unit family (weight, volume or pieces), no pack appears twice, and there are 20 at most.",
  PRODUCT_VARIANT_NOT_FOUND: "This pack size does not exist (any more).",
  PRODUCT_VARIANT_LAST:
    "A product needs at least one pack size. Disable it, or delete the product.",
  PRODUCT_VARIANT_IN_USE:
    "The pack size is part of an order and cannot be removed. Disable it instead.",
  PRODUCT_SKU_TAKEN: "Another product already has this article number (SKU).",
  PRODUCT_SLUG_TAKEN:
    "Another product already uses this address (slug), or the address of one of the pack sizes.",
  PRODUCT_IS_ACTIVE: "Archive the product before deleting it.",
  PRODUCT_IN_USE:
    "The product is part of an order and cannot be deleted. Archive it instead.",
  STOCK_CHANGE_INVALID:
    "Give either the counted number or the units to add or remove, not both.",
  STOCK_INSUFFICIENT: "More units would be removed than are in stock.",
  IMAGE_REQUIRED: "Choose a picture first.",
  IMAGE_INVALID: "The file is not a picture the API can read.",
  IMAGE_FORMAT_NOT_ALLOWED: "Only JPEG, PNG and WebP pictures are accepted.",
  IMAGE_DIMENSIONS_INVALID:
    "The picture is too small. Each side needs at least 200 pixels.",
  // 8 for a pack size, 12 for a wholesale product: `details.maximum` says which.
  IMAGE_LIMIT_REACHED: "No more pictures fit here.",
  IMAGE_ORDER_INVALID:
    "The pictures changed in the meantime. The product was loaded again.",
  IMAGE_NOT_FOUND: "This picture does not exist (any more).",
  FILE_TOO_LARGE:
    "The file is too large. A picture may have 10 MB at most, a document of the books 15 MB, a bank statement 5 MB.",
  STORAGE_UNAVAILABLE:
    "The picture storage is not available at the moment. Try again shortly.",
  // orders
  ORDER_NOT_FOUND: "This order does not exist.",
  ORDER_ITEM_NOT_FOUND: "The order has no such pack size.",
  ORDER_QUANTITY_INVALID: "The quantity is outside of what is possible.",
  ORDER_TRANSITION_NOT_ALLOWED:
    "The order cannot take this step from where it is now.",
  ORDER_CANNOT_BE_CANCELLED:
    "The order can no longer be cancelled. After delivery, the way back is a return.",
  ORDER_CANNOT_BE_CHANGED: "The order can no longer be changed in its status.",
  ORDER_CHANGED_MEANWHILE:
    "The order changed in the meantime. It was loaded again: check and repeat.",
  ORDER_NOT_PACKABLE:
    "This order has nothing to pack: it waits for its payment or was cancelled.",
  // returns
  RETURN_NOT_FOUND: "This return does not exist.",
  RETURN_QUANTITY_INVALID: "The return quantities are not possible.",
  RETURN_TRANSITION_NOT_ALLOWED:
    "The return cannot take this step from where it is now.",
  // payments
  COMPANY_DETAILS_MISSING:
    "Invoices cannot be issued yet: the company details are incomplete.",
  PAYMENTS_NOT_CONFIGURED:
    "Online payment is not set up yet (Stripe is not connected). The shop cannot sell, and a refund through Stripe is not possible; refunds by hand work.",
  PAYMENT_PROVIDER_ERROR: "Stripe refused or failed. Try again shortly.",
  REFUND_NOT_FOUND: "This refund does not exist.",
  REFUND_AMOUNT_INVALID: "The amount is more than can be refunded.",
  REFUND_METHOD_INVALID: "This way of refunding is not possible for the order.",
  REFUND_TRANSITION_NOT_ALLOWED:
    "The refund cannot take this step. Stripe refunds complete through Stripe.",
  INVOICE_NOT_FOUND: "This document does not exist.",
  // notifications and announcements
  NOTIFICATION_NOT_FOUND: "This message does not exist.",
  NOTIFICATION_TRANSITION_NOT_ALLOWED:
    "This is not possible for the message in its status.",
  ANNOUNCEMENT_NOT_FOUND: "This announcement does not exist.",
  ANNOUNCEMENT_NO_RECIPIENTS: "No customer has asked for news yet.",
  MAIL_DELIVERY_FAILED: "The email could not be sent.",
  // banners
  BANNER_NOT_FOUND: "This banner does not exist (any more).",
  BANNER_LIMIT_REACHED: "The shop holds 20 banners at most. Delete one first.",
  BANNER_SCHEDULE_INVALID: "The end must come after the start.",
  BANNER_ORDER_INVALID:
    "The banners changed in the meantime. The list was loaded again.",
  // analytics
  ANALYTICS_RANGE_INVALID:
    "This period is not possible: the custom range needs a start and an end, the start before the end, and at most two years between them.",
  // FAQ
  FAQ_NOT_FOUND: "This question does not exist (any more).",
  FAQ_GROUP_NOT_FOUND: "This group does not exist (any more).",
  FAQ_ORDER_INVALID:
    "The questions of this group changed in the meantime. The list was loaded again.",
  FAQ_GROUP_ORDER_INVALID:
    "The groups changed in the meantime. The list was loaded again.",
  FAQ_GROUP_HAS_FAQS:
    "The group still has questions. Move or delete them first.",
  // blog
  BLOG_POST_NOT_FOUND: "This post does not exist (any more).",
  BLOG_CATEGORY_NOT_FOUND: "This blog category does not exist (any more).",
  BLOG_POST_SLUG_TAKEN: "Another post already uses this address (slug).",
  BLOG_CATEGORY_SLUG_TAKEN:
    "Another blog category already uses this address (slug).",
  BLOG_CATEGORY_HAS_POSTS:
    "The category still has posts. Move them to another category first.",
  BLOG_CATEGORY_ORDER_INVALID:
    "The blog categories changed in the meantime. The list was loaded again.",
  BLOG_POST_INCOMPLETE:
    "The post cannot be published yet: it needs its English text.",
  // wholesale quotations
  QUOTATION_NOT_FOUND: "This quotation does not exist (any more).",
  QUOTATION_ITEM_NOT_FOUND:
    "One of the lines does not belong to this quotation (any more). The page was loaded again.",
  QUOTATION_NOT_PRICED:
    "Every line needs a price per carton before the quotation is sent.",
  // wholesale catalogue (25)
  WHOLESALE_CATEGORY_NOT_FOUND:
    "This wholesale category does not exist (any more).",
  WHOLESALE_CATEGORY_SLUG_TAKEN:
    "Another wholesale category uses this address (slug).",
  WHOLESALE_CATEGORY_HAS_PRODUCTS:
    "The category still holds products. Move them to another wholesale category first.",
  WHOLESALE_CATEGORY_ORDER_INVALID:
    "The list of categories changed in the meantime. It was loaded again.",
  WHOLESALE_PRODUCT_NOT_FOUND:
    "This wholesale product does not exist (any more).",
  WHOLESALE_PRODUCT_SLUG_TAKEN:
    "Another wholesale product uses this address (slug).",
  WHOLESALE_PRODUCT_ORDER_INVALID:
    "A product in the list is no longer in this category. The list was loaded again.",
  WHOLESALE_SKU_NOT_FOUND: "This SKU does not exist (any more).",
  WHOLESALE_SKU_TAKEN: "Another wholesale product has this article number.",
  WHOLESALE_SKU_INVALID:
    "The SKUs do not fit together: one unit family per product, no pack size with the same carton twice, no article number twice, 20 at most.",
  WHOLESALE_SKU_LAST:
    "A product needs at least one SKU. Disable it, or delete the product.",
  // discount codes
  DISCOUNT_NOT_FOUND: "This discount code does not exist (any more).",
  // The API says which rule was broken (26, 34): shown in its words.
  DISCOUNT_VALUE_INVALID:
    "This value is not possible: a percentage is 1 to 100, an amount at least €0.01.",
  DISCOUNT_SCHEDULE_INVALID: "The end must come after the start.",
  DISCOUNT_CODE_TAKEN: "Another discount code has this text.",
  DISCOUNT_IN_USE:
    "Orders were made with this code. It keeps its text and stays for the order history; switch it off instead.",
  // One code, two rules (26): `errorMessage` says which was broken.
  DISCOUNT_SCOPE_INVALID:
    "A free-delivery code cannot be limited to categories or brands.",
  // automatic discounts (40)
  AUTOMATIC_DISCOUNT_NOT_FOUND:
    "This automatic discount does not exist (any more).",
  AUTOMATIC_DISCOUNT_INVALID: "A selected entry no longer exists.",
  // order reviews
  REVIEW_NOT_FOUND: "This review does not exist (any more).",
  // problem reports
  ISSUE_NOT_FOUND: "This problem report does not exist (any more).",
  ISSUE_TRANSITION_NOT_ALLOWED:
    "The report cannot take this step from where it is now. It was loaded again.",
  ISSUE_QUANTITY_INVALID:
    "The units are not possible: at most what was reported, and something must be refunded.",
  // points and rewards
  REWARDS_AMOUNT_INVALID: "An adjustment moves at least one coin.",
  REWARDS_SETTINGS_INVALID: "The campaign must end after it starts.",
  // fulfilment and returns tracker
  FULFILMENT_ADJUSTMENT_INVALID:
    "This adjustment would leave figures that cannot be true: nothing goes below zero, and no more units come back than left.",
  QUOTATION_STATUS_INVALID:
    "The quotation is not in a status that allows this. The page was loaded again.",
  // back-in-stock emails
  STOCK_ALERTS_DISABLED:
    "Back-in-stock emails are switched off: customers cannot ask, and nothing is sent.",
  STOCK_ALERT_NOT_IN_STOCK:
    "This pack size cannot be ordered, so nobody is told about it.",
  STOCK_ALERT_NOT_FOUND: "This request does not exist (any more).",
  // Trustpilot
  TRUSTPILOT_NOT_CONFIGURED: "Trustpilot is not set up on the server.",
  TRUSTPILOT_ERROR: "Trustpilot refused the request or did not answer.",
  // 400 and 409 mean two things: `errorMessage` tells them apart.
  TRUSTPILOT_SETTINGS_INVALID:
    "Test the connection first: invitations can be switched on once the test passed.",
  TRUSTPILOT_INVITATION_NOT_FOUND: "This invitation does not exist (any more).",
  TRUSTPILOT_INVITATION_TRANSITION_NOT_ALLOWED:
    "This is not possible for the invitation in its status. It was loaded again.",
  // search synonyms (39)
  SEARCH_SYNONYM_NOT_FOUND: "This group no longer exists.",
  SEARCH_SYNONYM_INVALID: "A group needs at least two different names.",
  // Tax & Accounting
  ACCOUNTING_ACCESS_DENIED:
    "Tax & Accounting is open to the owner and to tax advisers only.",
  ACCOUNTING_ADVISER_NOT_FOUND:
    "This tax adviser does not exist (any more), or the admin does not have the role Steuerberater.",
  ACCOUNTING_GRANT_INVALID: "This permission cannot be granted.",
  ACCOUNTING_REQUEST_NOT_FOUND:
    "This permission request does not exist (any more).",
  ACCOUNTING_REQUEST_DECIDED: "This permission request was answered already.",
  ACCOUNTING_SETTINGS_INVALID: "These accounting settings do not fit together.",
  ACCOUNTING_CATEGORY_NOT_FOUND: "This category does not exist (any more).",
  ACCOUNTING_CATEGORY_NAME_TAKEN: "A category with this name exists already.",
  ACCOUNTING_CATEGORY_IN_USE:
    "Records are filed under this, so it cannot be deleted. Deactivate it instead.",
  ACCOUNTING_CATEGORY_INACTIVE:
    "This category is switched off and takes no new record.",
  ACCOUNTING_SUBCATEGORY_NOT_FOUND:
    "This subcategory does not exist (any more).",
  ACCOUNTING_OPTION_NOT_FOUND: "This entry does not exist (any more).",
  ACCOUNTING_OPTION_NAME_TAKEN: "An entry with this name exists already.",
  ACCOUNTING_OPTION_IN_USE:
    "This entry is in use, so it cannot be deleted. Switch it off instead.",
  ACCOUNTING_ACCOUNT_NOT_FOUND: "This account does not exist (any more).",
  ACCOUNTING_ACCOUNT_IN_USE:
    "This account has movements, or is one of the two the books need, so it cannot be deleted.",
  ACCOUNTING_DOCUMENT_NOT_FOUND: "This document does not exist (any more).",
  ACCOUNTING_DOCUMENT_FILE_INVALID:
    "The file was not accepted: a PDF, JPEG, PNG or XML of at most 15 MB.",
  ACCOUNTING_DOCUMENT_FILE_MISSING: "This record has no file.",
  ACCOUNTING_DOCUMENT_STATUS_INVALID:
    "This step does not fit the status of the document. It was loaded again.",
  ACCOUNTING_DOCUMENT_INVALID:
    "The document still has errors, so it cannot be approved.",
  ACCOUNTING_DOCUMENT_DUPLICATE:
    "This looks like a document that is in the books already.",
  ACCOUNTING_DOCUMENT_HAS_PAYMENTS:
    "Payments are assigned to this document. Take them off first.",
  ACCOUNTING_PERIOD_CLOSED:
    "This belongs to a month that is closed. A closed month takes no change.",
  ACCOUNTING_PERIOD_NOT_READY: "This month cannot be closed yet.",
  ACCOUNTING_PERIOD_STATUS_INVALID:
    "This step does not fit the status of the month. It was loaded again.",
  ACCOUNTING_TRANSACTION_NOT_FOUND: "This movement does not exist (any more).",
  ACCOUNTING_ALLOCATION_INVALID: "What the movement is to pay does not add up.",
  ACCOUNTING_IMPORT_INVALID:
    "The statement could not be read: a CSV of the bank or a CAMT.053 XML of at most 5 MB.",
  ACCOUNTING_CAMPAIGN_NOT_FOUND: "This campaign does not exist (any more).",
  ACCOUNTING_CAMPAIGN_IN_USE:
    "Another campaign has this discount code or order already, or a document names this campaign.",
  ACCOUNTING_OBLIGATION_NOT_FOUND:
    "This tax obligation does not exist (any more).",
  ACCOUNTING_REPORT_UNKNOWN: "The API does not know this report.",
  ACCOUNTING_RANGE_INVALID: "These dates cannot be read as a range.",
  ACCOUNTING_ENTRY_NOT_FOUND: "This entry does not exist (any more).",
};

/**
 * Codes of Tax & Accounting under which several rules answer: the API
 * names the one that was broken, and the panel says it after its own
 * sentence (38).
 */
const ACCOUNTING_REASONED = [
  "ACCOUNTING_GRANT_INVALID",
  "ACCOUNTING_SETTINGS_INVALID",
  "ACCOUNTING_DOCUMENT_FILE_INVALID",
  "ACCOUNTING_DOCUMENT_FILE_MISSING",
  "ACCOUNTING_DOCUMENT_STATUS_INVALID",
  "ACCOUNTING_DOCUMENT_HAS_PAYMENTS",
  "ACCOUNTING_PERIOD_CLOSED",
  "ACCOUNTING_PERIOD_STATUS_INVALID",
  "ACCOUNTING_ALLOCATION_INVALID",
  "ACCOUNTING_IMPORT_INVALID",
  "ACCOUNTING_CAMPAIGN_IN_USE",
  "ACCOUNTING_ACCOUNT_IN_USE",
  "ACCOUNTING_RANGE_INVALID",
] as const satisfies readonly ErrorCode[];

function list(values: readonly string[]): string {
  return values.map((value) => humanize(value).toLowerCase()).join(", ");
}

/** The sentence for an error, with the numbers of its `details` where they help. */
export function errorMessage(error: unknown): string {
  if (!isApiError(error)) {
    return "Something went wrong in the panel. Reload the page and try again.";
  }

  if (hasErrorCode(error, ...ACCOUNTING_REASONED)) {
    const reason = error.message.trim();
    const sentence = ERROR_TEXT[error.code];
    // The API's sentence is English and names the rule; a bare code says nothing.
    return reason === "" || reason === error.code || sentence.includes(reason)
      ? sentence
      : `${sentence} The API says: ${reason}`;
  }
  // The API names the reason: which figure would be wrong, with its numbers (33).
  if (hasErrorCode(error, "FULFILMENT_ADJUSTMENT_INVALID") && error.message) {
    return error.message;
  }
  // Two rules answer with this code (a value below 1, a percentage above
  // 100): the API names the one that was broken (34).
  if (hasErrorCode(error, "DISCOUNT_VALUE_INVALID") && error.message) {
    return error.message;
  }
  if (hasErrorCode(error, "ADMIN_ACCOUNT_LOCKED")) {
    const seconds = error.details?.retryAfterSeconds;
    if (typeof seconds === "number" && seconds > 0) {
      const minutes = Math.max(1, Math.ceil(seconds / 60));
      return `Too many wrong attempts. The account is locked for about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
    }
  }
  if (hasErrorCode(error, "ADMIN_PERMISSION_DENIED")) {
    const required = error.details?.required;
    if (Array.isArray(required) && required.length > 0) {
      return `Your role does not allow this. It needs: ${required.join(", ")}.`;
    }
  }
  if (hasErrorCode(error, "ROLE_PERMISSION_UNKNOWN")) {
    const unknown = error.details?.unknown;
    if (Array.isArray(unknown) && unknown.length > 0) {
      return `The API does not know these permissions: ${unknown.join(", ")}.`;
    }
  }
  if (hasErrorCode(error, "IMAGE_DIMENSIONS_INVALID")) {
    const d = error.details;
    if (d && typeof d.width === "number") {
      if (d.landscape) {
        return `The picture must be wider than tall; it has ${d.width} × ${d.height} px.`;
      }
      if (typeof d.minimumHeight === "number") {
        return `The picture is too small (${d.width} × ${d.height} px). It needs at least ${d.minimum} × ${d.minimumHeight} px.`;
      }
      return `The picture is too small (${d.width} × ${d.height} px). Each side needs at least ${d.minimum} px.`;
    }
  }
  if (hasErrorCode(error, "BANNER_LIMIT_REACHED")) {
    const d = error.details;
    if (d && typeof d.maximum === "number") {
      return `The shop holds ${d.maximum} banners at most. Delete one first.`;
    }
  }
  if (hasErrorCode(error, "IMAGE_LIMIT_REACHED")) {
    const d = error.details;
    if (d && typeof d.remaining === "number") {
      return `At most ${d.maximum} pictures fit here. There is room for ${d.remaining} more.`;
    }
  }
  if (hasErrorCode(error, "STOCK_INSUFFICIENT")) {
    const d = error.details;
    if (d && typeof d.available === "number") {
      return `Only ${d.available} unit${d.available === 1 ? " is" : "s are"} in stock; ${d.wanted} cannot be removed.`;
    }
  }
  if (hasErrorCode(error, "ORDER_TRANSITION_NOT_ALLOWED")) {
    const d = error.details;
    if (d && Array.isArray(d.allowed)) {
      if (d.from === "pending_payment") {
        return "The order waits for its payment. The payment confirms it; nothing can be set by hand.";
      }
      const possible =
        d.allowed.length > 0 ? list(d.allowed) : "nothing further";
      return `From "${humanize(String(d.from)).toLowerCase()}" this step is not possible. Possible: ${possible}.`;
    }
  }
  if (hasErrorCode(error, "ORDER_CANNOT_BE_CHANGED")) {
    const d = error.details;
    if (d && Array.isArray(d.allowedIn)) {
      return `Not possible while the order is "${humanize(String(d.status)).toLowerCase()}". Possible in: ${list(d.allowedIn)}.`;
    }
  }
  if (hasErrorCode(error, "ORDER_QUANTITY_INVALID")) {
    const d = error.details;
    if (d && typeof d.max === "number") {
      return `The delivered quantity must be between ${d.min} and ${d.max}.`;
    }
  }
  if (hasErrorCode(error, "COMPANY_DETAILS_MISSING")) {
    const missing = error.details?.missing;
    if (Array.isArray(missing) && missing.length > 0) {
      return `Invoices cannot be issued yet. Missing in the company settings: ${missing.join(", ")}.`;
    }
  }
  // What is missing are the names of variables of the server, never values (36).
  if (hasErrorCode(error, "TRUSTPILOT_NOT_CONFIGURED")) {
    const missing = error.details?.missing;
    if (Array.isArray(missing) && missing.length > 0) {
      return `Trustpilot is not set up on the server. Missing there: ${missing.join(", ")}.`;
    }
  }
  // The message is what Trustpilot said (36).
  if (hasErrorCode(error, "TRUSTPILOT_ERROR") && error.message) {
    return `Trustpilot said: ${error.message}`;
  }
  // 400: invitations without the integration. 409: before a passed test (36).
  if (hasErrorCode(error, "TRUSTPILOT_SETTINGS_INVALID")) {
    return error.status === 400
      ? "Invitations need the integration to be switched on."
      : ERROR_TEXT.TRUSTPILOT_SETTINGS_INVALID;
  }
  // One code, two rules (26): a category that is gone, or a scope on a
  // free-delivery code. The first carries the ids of the categories.
  if (hasErrorCode(error, "DISCOUNT_SCOPE_INVALID")) {
    return (error.details?.categoryIds?.length ?? 0) > 0
      ? "A selected category no longer exists."
      : ERROR_TEXT.DISCOUNT_SCOPE_INVALID;
  }
  // One code, three rules (40): `details.field` says which was broken.
  if (hasErrorCode(error, "AUTOMATIC_DISCOUNT_INVALID")) {
    const field = error.details?.field;
    if (field === "scope") return "Choose at least one brand or category.";
    if (field === "endsAt") return "The end must be after the start.";
    return ERROR_TEXT.AUTOMATIC_DISCOUNT_INVALID;
  }
  // One code, two rules (39): a name the search cannot read is named.
  if (hasErrorCode(error, "SEARCH_SYNONYM_INVALID")) {
    const term = error.details?.term;
    if (typeof term === "string" && term !== "") {
      return `'${term}' has no letter or digit.`;
    }
  }
  if (hasErrorCode(error, "REFUND_AMOUNT_INVALID")) {
    const d = error.details;
    if (d && typeof d.maximum === "number") {
      return `At most ${formatMoney(d.maximum)} can be refunded.`;
    }
  }

  return ERROR_TEXT[error.code];
}

export interface ErrorNotice {
  /** The sentence for the admin. */
  message: string;
  /** For unexpected errors: what the API said, for whoever looks into it. */
  technical: string | null;
  requestId: string | null;
}

/** Everything a toast or an alert needs to show an error (prompt, section 3). */
export function describeError(error: unknown): ErrorNotice {
  const message = errorMessage(error);
  if (!isApiError(error)) {
    return {
      message,
      technical: error instanceof Error ? error.message : null,
      requestId: null,
    };
  }
  const unexpected = isUnexpectedError(error);
  return {
    message,
    technical: unexpected ? `${error.rawCode}: ${error.message}` : null,
    requestId: unexpected ? error.requestId : null,
  };
}
