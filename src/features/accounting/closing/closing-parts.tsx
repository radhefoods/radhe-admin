"use client";

import { useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useCallback } from "react";
import { hasErrorCode } from "@/lib/api/errors";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingChecklistKey,
  AccountingChecklistMode,
  AccountingMonth,
  AccountingPeriodDetail,
  AccountingPeriodItem,
  Id,
} from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-provider";
import { routes, withQuery } from "@/lib/routes";
import { DASH, readable } from "../shared/format";

// What Monthly Accounting Closing (38, section 15) needs beside the shared
// parts. Nothing here works a figure out.

/** The limits of the three requests, as the type file states them. */
export const POINT_NOTE_MAX = 500;
export const CLOSE_NOTE_MAX = 1000;
export const REOPEN_NOTE_MIN = 3;
export const REOPEN_NOTE_MAX = 1000;

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

const MONTH_NAMES: Record<string, string> = {
  "01": "January",
  "02": "February",
  "03": "March",
  "04": "April",
  "05": "May",
  "06": "June",
  "07": "July",
  "08": "August",
  "09": "September",
  "10": "October",
  "11": "November",
  "12": "December",
};

/** `2026-11` reads as `November 2026`; anything else stays as the API wrote it. */
export function monthName(month: AccountingMonth): string {
  const name = MONTH_NAMES[month.slice(5, 7)];
  return name && MONTH_KEY.test(month) ? `${name} ${month.slice(0, 4)}` : month;
}

export const MODE_LABEL: Record<AccountingChecklistMode, string> = {
  automatic: "From the books",
  manual: "By hand",
};

interface PointScreen {
  href: Route;
  /** The name of the screen in the menu. */
  label: string;
}

/**
 * The screen a point of the checklist is worked off on. The API names no
 * screen with a point: these are the sixteen keys of the type file against
 * the menu. A key that is not here (a newer API) gets no link.
 */
const POINT_SCREEN: Partial<Record<AccountingChecklistKey, PointScreen>> = {
  sales_synced: {
    href: routes.accountingSalesInvoices,
    label: "Sales Invoices",
  },
  purchase_invoices_uploaded: {
    href: routes.accountingPurchases,
    label: "Purchase Invoices",
  },
  documents_reviewed: {
    href: routes.accountingDocuments,
    label: "Invoices & Documents",
  },
  expenses_recorded: {
    href: routes.accountingExpenses,
    label: "Business Expenses",
  },
  marketing_recorded: { href: routes.accountingMarketing, label: "Marketing" },
  delivery_supplier_recorded: {
    href: routes.accountingCosts,
    label: "Delivery and Supplier Costs",
  },
  custom_categories_reviewed: {
    href: routes.accountingExpenses,
    label: "Business Expenses",
  },
  bank_reconciled: {
    href: routes.accountingPayments,
    label: "Payments & Transactions",
  },
  stripe_reconciled: {
    href: routes.accountingPayments,
    label: "Payments & Transactions",
  },
  paypal_reconciled: {
    href: routes.accountingPayments,
    label: "Payments & Transactions",
  },
  refunds_verified: {
    href: routes.accountingRefunds,
    label: "Refunds & Credit Notes",
  },
  vat_verified: { href: routes.accountingVat, label: "VAT / Umsatzsteuer" },
  missing_invoices: {
    href: routes.accountingPayments,
    label: "Payments & Transactions",
  },
  missing_documents: {
    href: routes.accountingDocuments,
    label: "Invoices & Documents",
  },
  unmatched_transactions: {
    href: routes.accountingPayments,
    label: "Payments & Transactions",
  },
};

/**
 * Where a point is worked off, opened on the days of the month. The days
 * are the ones the API answered for the month (`from`, `to`); the date
 * filter of every screen reads them from the address, the tax screens the
 * month as a calendar period.
 */
export function pointScreen(
  key: string,
  detail: Pick<AccountingPeriodDetail, "month" | "from" | "to">,
): PointScreen | null {
  const screen = (POINT_SCREEN as Partial<Record<string, PointScreen>>)[key];
  if (!screen) return null;
  return {
    label: screen.label,
    href: withQuery(screen.href, {
      range: "custom",
      from: detail.from,
      to: detail.to,
      period: detail.month,
    }),
  };
}

/** The text of a point as the API wrote it; a key without one is made readable. */
export function pointLabel(
  items: readonly AccountingPeriodItem[],
  key: string,
): string {
  return items.find((item) => item.key === key)?.label ?? readable(key);
}

/**
 * The open points of `409 ACCOUNTING_PERIOD_NOT_READY`. Empty when the
 * answer names none: then the month is not over yet.
 */
export function openPointsOf(error: unknown): string[] {
  if (!hasErrorCode(error, "ACCOUNTING_PERIOD_NOT_READY")) return [];
  const open = (error.details as { open?: unknown } | null | undefined)?.open;
  return Array.isArray(open)
    ? open.filter((key): key is string => typeof key === "string")
    : [];
}

/**
 * Who did something. The API answers the id of the admin without a name,
 * so the id is what is printed; the signed-in person reads "you".
 */
export function Who({ id }: { id: Id | null }) {
  const { admin } = useAuth();
  if (id === null) return <>{DASH}</>;
  if (admin !== null && admin.id === id) return <>you</>;
  return <span className="font-mono text-xs break-all">admin {id}</span>;
}

/**
 * Confirming, closing and reopening answer the month as it is then: it is
 * shown at once, before the lists are asked again.
 */
export function useKeepPeriod(): (detail: AccountingPeriodDetail) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (detail: AccountingPeriodDetail) => {
      queryClient.setQueryData(
        queryKeys.accounting.record("period", detail.month),
        detail,
      );
    },
    [queryClient],
  );
}
