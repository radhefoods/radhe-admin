"use client";

import { useCallback, useSyncExternalStore } from "react";

/** The two languages of the interface of Billing & Accounting (40, section 17 of the contract). */
export const BILLING_LANGUAGES = ["de", "en"] as const;
export type BillingLanguage = (typeof BILLING_LANGUAGES)[number];

export const BILLING_LANGUAGE_KEY = "rf.admin.billing.language";

const listeners = new Set<() => void>();

/**
 * What the admin chose in this browser. Without a choice: German for a
 * browser set to German, English otherwise. The language of a document is
 * a field of the document and has nothing to do with this.
 */
function read(): BillingLanguage {
  try {
    const stored = window.localStorage.getItem(BILLING_LANGUAGE_KEY);
    if (stored === "de" || stored === "en") return stored;
  } catch {
    // Storage is blocked: the browser's own language decides.
  }
  const browser =
    typeof navigator === "undefined" ? "" : (navigator.language ?? "");
  return browser.toLowerCase().startsWith("de") ? "de" : "en";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The language of the area and the way to change it; every open tab follows. */
export function useBillingLanguage(): [
  BillingLanguage,
  (language: BillingLanguage) => void,
] {
  const language = useSyncExternalStore(
    subscribe,
    read,
    (): BillingLanguage => "en",
  );
  const setLanguage = useCallback((next: BillingLanguage) => {
    try {
      window.localStorage.setItem(BILLING_LANGUAGE_KEY, next);
    } catch {
      // Storage is blocked: nothing can be remembered.
    }
    for (const listener of listeners) listener();
  }, []);
  return [language, setLanguage];
}
