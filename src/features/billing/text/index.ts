import type { BillingLanguage } from "../language";
import { auditText } from "./audit";
import { commonText } from "./common";
import { contactsText } from "./contacts";
import { dashboardText } from "./dashboard";
import { documentsText } from "./documents";
import { entriesText } from "./entries";
import { errorsText } from "./errors";
import { registerText } from "./register";
import { reportsText } from "./reports";
import { settingsText } from "./settings";
import { vatText } from "./vat";
import { webshopText } from "./webshop";

/**
 * Every word of the area, by part and by language. A part has one file
 * with `en` and `de`; `de` has the type of `en`, so both always hold the
 * same texts.
 */
function textOf<L extends BillingLanguage>(language: L) {
  return {
    common: commonText[language],
    errors: errorsText[language],
    documents: documentsText[language],
    dashboard: dashboardText[language],
    contacts: contactsText[language],
    entries: entriesText[language],
    vat: vatText[language],
    webshop: webshopText[language],
    register: registerText[language],
    reports: reportsText[language],
    settings: settingsText[language],
    audit: auditText[language],
  };
}

export type BillingText = ReturnType<typeof textOf<"en">>;

export const BILLING_TEXT: Record<BillingLanguage, BillingText> = {
  en: textOf("en"),
  de: textOf("de"),
};
