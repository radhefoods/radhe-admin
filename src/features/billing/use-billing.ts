"use client";

import { useMemo } from "react";
import { notify } from "@/components/ui/toast";
import { UI_TEXT_EN, type UiText } from "@/components/ui/text";
import type { ErrorNotice } from "@/lib/api/error-text";
import { billingDescribeError, billingPermissionLabel } from "./error-text";
import { useCan } from "@/lib/auth/auth-provider";
import { BILLING_FORMATS, type BillingFormat } from "./format";
import { useBillingLanguage, type BillingLanguage } from "./language";
import { billingRules, type BillingRules } from "./rules";
import { BILLING_TEXT, type BillingText } from "./text";

export interface Billing {
  language: BillingLanguage;
  setLanguage: (language: BillingLanguage) => void;
  /** Every word of the area, in the language of the interface. */
  t: BillingText;
  /** Money, days, rates and numbers as that language writes them. */
  f: BillingFormat;
  /** `billing.manage`: the role may change something. Reading is `billing.read`. */
  manage: boolean;
  /** A toast for an error, in the language of the interface. */
  fail: (error: unknown, title?: string) => void;
  /** The sentence for an error, for an alert inside the page. */
  describe: (error: unknown) => ErrorNotice;
  /** The form rules, saying what is wrong in the language of the interface. */
  rules: BillingRules;
}

/** What every page of Billing & Accounting needs: its words, its formats, its permission. */
export function useBilling(): Billing {
  const [language, setLanguage] = useBillingLanguage();
  const manage = useCan()("billing.manage");
  return useMemo(
    () => ({
      language,
      setLanguage,
      t: BILLING_TEXT[language],
      f: BILLING_FORMATS[language],
      manage,
      describe: (error) => billingDescribeError(error, language),
      rules: billingRules(BILLING_TEXT[language], language),
      fail: (error, title) =>
        notify.error(error, title, (problem) =>
          billingDescribeError(problem, language),
        ),
    }),
    [language, setLanguage, manage],
  );
}

const GERMAN_NUMBER = (value: number) => value.toLocaleString("de-DE");

/**
 * The words of the shared parts (lists, dialogs, forms) inside the area.
 * English is the panel's own; German is said here once for all of them.
 */
export function billingUiText(language: BillingLanguage): UiText {
  const describeError = (error: unknown) =>
    billingDescribeError(error, language);
  if (language === "en") return { ...UI_TEXT_EN, describeError };
  return {
    loading: "Wird geladen",
    close: "Schließen",
    tryAgain: "Erneut versuchen",
    listFailed: "Diese Liste konnte nicht geladen werden",
    selectAllRows: "Alle Zeilen auswählen",
    clearAll: "Alle zurücksetzen",
    removeFilter: (label) => `Filter ${label} entfernen`,
    clearSearch: "Suche leeren",
    pages: "Seiten",
    previous: "Zurück",
    next: "Weiter",
    page: (page) => `Seite ${page}`,
    // The area names what it counts itself: "3 Rechnungen" is its text.
    count: (total, noun) => `${GERMAN_NUMBER(total)} ${noun}`,
    range: (first, last, count) =>
      `${GERMAN_NUMBER(first)} bis ${GERMAN_NUMBER(last)} von ${count}`,
    pagesBetween: (from, to) => `Seiten ${from} bis ${to}`,
    jumpToPage: "Zu Seite springen",
    pageFromTo: (from, to) => `Eine Seite von ${from} bis ${to}`,
    go: "Los",
    notNow: "Jetzt nicht",
    checkFirst: "Bitte vor dem Fortfahren prüfen.",
    optional: "optional",
    pageClosed: "Ihre Rolle öffnet diese Seite nicht",
    pageClosedWhy: (permission, role) =>
      `Dafür ist „${billingPermissionLabel(permission, "de")}“ nötig. Ihre Rolle ist „${role}“. Wer Rollen verwaltet, kann das ändern.`,
    missingPermission: (permission) =>
      `Ihre Rolle enthält „${billingPermissionLabel(permission, "de")}“ nicht.`,
    request: (id) => `Anfrage ${id}`,
    describeError,
  };
}
