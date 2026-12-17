"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, type ReactNode } from "react";
import { RequirePermission } from "@/components/domain/permission";
import { gutter } from "@/components/shell/page";
import { tabClass, tabListClass } from "@/components/ui/controls";
import { UiTextProvider } from "@/components/ui/text";
import { cn } from "@/lib/cn";
import { routes } from "@/lib/routes";
import { BILLING_LANGUAGES } from "./language";
import type { BillingText } from "./text";
import { billingUiText, useBilling } from "./use-billing";

/** The pages of the area, in the order of the contract (billing.md, section 17). */
export const BILLING_SECTIONS: {
  key: keyof BillingText["common"]["nav"];
  href: Route;
}[] = [
  { key: "dashboard", href: routes.billing },
  { key: "documents", href: routes.billingDocuments },
  { key: "contacts", href: routes.billingContacts },
  { key: "entries", href: routes.billingEntries },
  { key: "webshop", href: routes.billingWebshop },
  { key: "register", href: routes.billingRegister },
  { key: "vat", href: routes.billingVatReturns },
  { key: "reports", href: routes.billingReports },
  { key: "settings", href: routes.billingSettings },
  { key: "audit", href: routes.billingAudit },
];

/** The dashboard is the area's own address; every other page is one of its sections or below one. */
export function isBillingSection(href: Route, pathname: string): boolean {
  if (href === routes.billing) return pathname === routes.billing;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** German or English, remembered by the browser. */
function LanguageSwitch() {
  const { language, setLanguage, t } = useBilling();
  return (
    <div
      role="group"
      aria-label={t.common.language}
      title={t.common.languageHint}
      className="flex shrink-0 items-center gap-0.5 rounded-ctl bg-sunken p-0.5"
    >
      {BILLING_LANGUAGES.map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={language === option}
          aria-label={t.common.languageName[option]}
          onClick={() => setLanguage(option)}
          className={cn(
            "h-ctl-sm rounded-sm px-2 text-xs font-semibold transition-colors",
            language === option
              ? "bg-surface text-ink shadow-card"
              : "text-ink-subtle hover:text-ink",
          )}
        >
          {option.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/**
 * The frame of Billing & Accounting (40): its pages as tabs and the switch
 * of the language, above whatever page is open. Everything inside speaks
 * the chosen language, the shared lists and dialogs included, and nothing
 * of it opens without `billing.read`.
 */
export function BillingFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { language, t } = useBilling();
  const ui = useMemo(() => billingUiText(language), [language]);
  return (
    <UiTextProvider text={ui}>
      <RequirePermission permission="billing.read">
        <div lang={language}>
          <div className={cn(gutter, "flex items-end gap-3 pt-2")}>
            <nav
              aria-label={t.common.areaNav}
              className={cn(tabListClass, "min-w-0 flex-1")}
            >
              {BILLING_SECTIONS.map((section) => (
                <Link
                  key={section.key}
                  href={section.href}
                  aria-current={
                    isBillingSection(section.href, pathname)
                      ? "page"
                      : undefined
                  }
                  className={tabClass}
                >
                  {t.common.nav[section.key]}
                </Link>
              ))}
            </nav>
            <div className="pb-1">
              <LanguageSwitch />
            </div>
          </div>
          {children}
        </div>
      </RequirePermission>
    </UiTextProvider>
  );
}
