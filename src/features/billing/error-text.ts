import {
  describeError,
  errorMessage,
  type ErrorNotice,
} from "@/lib/api/error-text";
import { hasErrorCode, isApiError, isUnexpectedError } from "@/lib/api/errors";
import {
  BILLING_MISSING_DETAILS,
  BILLING_XRECHNUNG_MISSING,
  type BillingMissingDetail,
  type BillingXRechnungMissing,
} from "@/lib/api/types";
import { BILLING_FORMATS } from "./format";
import type { BillingLanguage } from "./language";
import { errorsText } from "./text/errors";

// What the area says for an error of the API, in German or English, with
// the `details` the answer carries (billing.md, section 13). The API's own
// `message` is English for developers and is shown only for errors nobody
// expected, with the request id.

type Text = (typeof errorsText)["en"];

const isMissingDetail = (value: string): value is BillingMissingDetail =>
  (BILLING_MISSING_DETAILS as readonly string[]).includes(value);
const isXRechnungMissing = (value: string): value is BillingXRechnungMissing =>
  (BILLING_XRECHNUNG_MISSING as readonly string[]).includes(value);

/**
 * The sentence for one missing detail. The issue of an invoice and the
 * XRechnung name some details alike (`buyer_address`) and mean different
 * things: `xrechnung` says which is asked.
 */
export function billingMissingText(
  detail: string,
  language: BillingLanguage,
  xrechnung = false,
): string {
  const t = errorsText[language];
  if (xrechnung && isXRechnungMissing(detail))
    return t.xrechnungMissing[detail];
  if (isMissingDetail(detail)) return t.missing[detail];
  if (isXRechnungMissing(detail)) return t.xrechnungMissing[detail];
  // A detail a newer API names: its code, readable.
  return detail.replace(/_/g, " ");
}

/** `billing.manage` in the words of the language. */
export function billingPermissionLabel(
  permission: string,
  language: BillingLanguage,
): string {
  const t = errorsText[language].permission;
  if (permission === "billing.manage") return t.manage;
  if (permission === "billing.read") return t.read;
  return permission;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function entryFieldText(field: string, t: Text): string | null {
  if (field === "lines" || /^lines\.\d+$/.test(field))
    return t.entryField.lines;
  if (/^lines\.\d+\.vatRate$/.test(field)) return t.entryField.vatRate;
  if (field in t.entryField) {
    return t.entryField[field as keyof Text["entryField"]];
  }
  return null;
}

/** The sentence of a `BILLING_…` code, or `null` when the error is another one. */
function billingSentence(
  error: unknown,
  language: BillingLanguage,
): string | null {
  const t = errorsText[language];
  const f = BILLING_FORMATS[language];

  if (hasErrorCode(error, "BILLING_DOCUMENT_INCOMPLETE")) {
    const missing = error.details?.missing;
    if (!Array.isArray(missing) || missing.length === 0) {
      return t.code.BILLING_DOCUMENT_INCOMPLETE;
    }
    // The XRechnung asks in words of its own: one of them says which list this is.
    const xrechnung = missing.some(
      (detail) => isXRechnungMissing(detail) && !isMissingDetail(detail),
    );
    const texts = unique(
      missing.map((detail) => billingMissingText(detail, language, xrechnung)),
    );
    return xrechnung
      ? t.xrechnungIncomplete(texts.join(". "))
      : t.incomplete(texts.join("; "));
  }

  if (hasErrorCode(error, "BILLING_DOCUMENT_STATE")) {
    const d = error.details;
    if (!d) return t.code.BILLING_DOCUMENT_STATE;
    if (
      typeof d.orderNumber === "string" &&
      typeof d.duplicateOf === "string"
    ) {
      return t.stateShopOrder(d.orderNumber, d.duplicateOf);
    }
    if (typeof d.level === "number" && typeof d.from === "string") {
      return t.stateReminderNotDue(d.level, f.day(d.from));
    }
    if (typeof d.levels === "number") return t.stateAllReminders(d.levels);
    if (typeof d.outstanding === "number" && d.outstanding <= 0) {
      return t.stateNothingOpen;
    }
    if (typeof d.dueDate === "string") {
      return t.stateNotOverdue(f.day(d.dueDate));
    }
    if (d.orderStatus !== undefined || d.invoiced !== undefined) {
      return t.stateShopCancellation;
    }
    return t.code.BILLING_DOCUMENT_STATE;
  }

  if (hasErrorCode(error, "BILLING_CORRECTION_INVALID")) {
    const d = error.details;
    if (!d) return t.code.BILLING_CORRECTION_INVALID;
    // The API counts lines from 0; a person counts them from 1.
    if (d.problem === "unknown_line" && typeof d.line === "number") {
      return t.correctionLine(d.line + 1);
    }
    if (
      d.problem === "quantity_exceeds" &&
      typeof d.line === "number" &&
      typeof d.remaining === "number"
    ) {
      return t.correctionQuantity(d.line + 1, f.number(d.remaining));
    }
    if (d.problem === "shipping_exceeds" && typeof d.remaining === "number") {
      return t.correctionShipping(f.money(d.remaining));
    }
    return t.correction[d.problem] ?? t.code.BILLING_CORRECTION_INVALID;
  }

  if (hasErrorCode(error, "BILLING_PAYMENT_INVALID")) {
    const d = error.details;
    if (!d || d.field === undefined) {
      return error.status === 409
        ? t.paymentVoidRefused
        : t.code.BILLING_PAYMENT_INVALID;
    }
    if (d.field === "date") return t.paymentFuture;
    if (d.field === "lines" && typeof d.paidAmount === "number") {
      return t.entryBelowPaid(f.money(d.paidAmount));
    }
    if (typeof d.gross === "number" && typeof d.paidAmount === "number") {
      return t.entryPaymentAbove(f.money(d.paidAmount), f.money(d.gross));
    }
    if (typeof d.outstanding === "number") {
      return t.paymentAboveOwed(f.money(d.outstanding));
    }
    if (typeof d.paidAmount === "number") {
      return t.paymentAboveReceived(f.money(d.paidAmount));
    }
    return t.code.BILLING_PAYMENT_INVALID;
  }

  if (hasErrorCode(error, "BILLING_VAT_ID_INVALID")) {
    const d = error.details;
    if (d && typeof d.vatId === "string" && d.vatId !== "") {
      return t.vatIdRefused(d.vatId);
    }
    if (d?.field !== undefined && error.status === 400) return t.vatIdForm;
    return t.code.BILLING_VAT_ID_INVALID;
  }

  if (hasErrorCode(error, "BILLING_VAT_ID_CHECK_UNAVAILABLE")) {
    const vatId = error.details?.vatId;
    return typeof vatId === "string" && vatId !== ""
      ? t.vatIdUnavailable(vatId)
      : t.code.BILLING_VAT_ID_CHECK_UNAVAILABLE;
  }

  if (hasErrorCode(error, "BILLING_OSS_RATE_MISSING")) {
    const country = error.details?.country;
    return typeof country === "string" && country !== ""
      ? t.ossRateMissing(country)
      : t.code.BILLING_OSS_RATE_MISSING;
  }

  if (hasErrorCode(error, "BILLING_ENTRY_INVALID")) {
    const d = error.details;
    if (d?.duplicate === true) return t.entryDuplicate;
    if (typeof d?.field === "string") {
      return entryFieldText(d.field, t) ?? t.code.BILLING_ENTRY_INVALID;
    }
    return t.code.BILLING_ENTRY_INVALID;
  }

  if (hasErrorCode(error, "BILLING_FILE_NOT_FOUND")) {
    return error.details?.field === "fileIds"
      ? t.fileOfAnotherEntry
      : t.code.BILLING_FILE_NOT_FOUND;
  }

  if (hasErrorCode(error, "BILLING_FILE_INVALID")) {
    const maxBytes = error.details?.maxBytes;
    if (typeof maxBytes === "number" && maxBytes > 0) {
      // The limit as the API names it, in whole megabytes.
      return t.fileTooLarge(String(Math.floor(maxBytes / (1024 * 1024))));
    }
    return t.code.BILLING_FILE_INVALID;
  }

  if (hasErrorCode(error, "BILLING_RETENTION_ACTIVE")) {
    const day = error.details?.retainUntil;
    return typeof day === "string"
      ? t.retention(f.day(day))
      : t.code.BILLING_RETENTION_ACTIVE;
  }

  if (hasErrorCode(error, "BILLING_PERIOD_LOCKED")) {
    const d = error.details;
    if (d && typeof d.lockedUntil === "string") {
      return t.periodLockedUntil(f.day(d.lockedUntil));
    }
    if (d && typeof d.newest === "string") return t.periodNotNewest(d.newest);
    if (d && d.newest === null) return t.code.BILLING_PERIOD_LOCKED;
    return t.periodAlreadyFiled;
  }

  if (hasErrorCode(error, "BILLING_PERIOD_INVALID")) {
    const d = error.details;
    if (d && typeof d.to === "string") return t.periodNotOver(f.day(d.to));
    if (d?.field === "period" || error.status === 400) return t.periodUnknown;
    return t.code.BILLING_PERIOD_INVALID;
  }

  if (isApiError(error) && error.code in t.code) {
    return t.code[error.code as keyof Text["code"]];
  }
  return null;
}

/** The sentence for an error, in the language of the interface. */
export function billingErrorMessage(
  error: unknown,
  language: BillingLanguage,
): string {
  const t = errorsText[language];
  if (!isApiError(error)) return t.panelFailed;

  const own = billingSentence(error, language);
  if (own !== null) return own;

  if (language === "en") return errorMessage(error);

  if (hasErrorCode(error, "ADMIN_PERMISSION_DENIED")) {
    const required = error.details?.required;
    if (Array.isArray(required) && required.length > 0) {
      return t.permissionNeeds(
        required
          .map((permission) => billingPermissionLabel(permission, language))
          .join(", "),
      );
    }
  }
  if (error.code in t.general) {
    return t.general[error.code as keyof Text["general"]];
  }
  // A code of another part of the panel: its English sentence.
  return errorMessage(error);
}

/** Everything a toast or an alert needs to show an error of the area. */
export function billingDescribeError(
  error: unknown,
  language: BillingLanguage,
): ErrorNotice {
  const notice = describeError(error);
  if (!isApiError(error)) {
    return { ...notice, message: billingErrorMessage(error, language) };
  }
  const unexpected = isUnexpectedError(error);
  return {
    message: billingErrorMessage(error, language),
    technical: unexpected ? notice.technical : null,
    requestId: unexpected ? notice.requestId : null,
  };
}
