"use client";

import type { Route } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/domain/status-badge";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import type {
  AccountingNotification,
  AccountingNotificationLink,
  AccountingPermission,
} from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { useAccountingCan } from "../shared/access";

// What needs attention (38, `GET notifications` and `notifications` of
// `GET dashboard`): the message is the API's, ready to show; the panel adds
// the way to the section the notification names. `section` is free text: a
// section the panel does not know is shown without a link.

interface Section {
  href: Route;
  label: string;
  /** The section opens only with this permission. */
  permission?: AccountingPermission;
}

const SECTIONS = new Map<string, Section>([
  [
    "documents",
    { href: routes.accountingDocuments, label: "Invoices & Documents" },
  ],
  [
    "transactions",
    { href: routes.accountingPayments, label: "Payments & Transactions" },
  ],
  [
    "tax-calendar",
    { href: routes.accountingTaxCalendar, label: "Tax Calendar & Payments" },
  ],
  // The Gewerbesteuer estimate stands on the screen of the tax calendar.
  [
    "trade-tax",
    { href: routes.accountingTaxCalendar, label: "Tax Calendar & Payments" },
  ],
  [
    "periods",
    { href: routes.accountingClosing, label: "Monthly Accounting Closing" },
  ],
  [
    "access",
    {
      href: routes.accountingAccess,
      label: "Steuerberater Access",
      permission: "accounting.access",
    },
  ],
]);

/**
 * Where a notification leads. Of the filter only `status` of the documents
 * list is passed on, under the name that list reads from its address; the
 * other filters open the section as it is.
 */
function targetOf(
  link: AccountingNotificationLink,
  can: (permission: AccountingPermission) => boolean,
): { href: Route; label: string } | null {
  const section = SECTIONS.get(link.section);
  if (!section) return null;
  if (section.permission && !can(section.permission)) return null;
  const status = link.section === "documents" ? link.filter?.status : undefined;
  if (status) {
    const search = new URLSearchParams({ status }).toString();
    return {
      href: `${section.href}?${search}` as Route,
      label: section.label,
    };
  }
  return { href: section.href, label: section.label };
}

/** The notifications of the books, most pressing first, as the API sorted them. */
export function NotificationsCard({
  items,
}: {
  items: AccountingNotification[];
}) {
  const can = useAccountingCan();
  return (
    <Card>
      <CardHeader
        title="Needs attention"
        description="As of now, whatever the date filter says."
      />
      {items.length === 0 ? (
        <CardBody>
          <p className="text-13 text-ink-muted">
            Nothing needs attention right now.
          </p>
        </CardBody>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((item, index) => {
            const target = targetOf(item.link, can);
            return (
              <li
                key={`${item.key}-${index}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5"
              >
                <StatusBadge kind="accountingSeverity" value={item.severity} />
                <span className="min-w-0 flex-1 basis-64 text-sm text-ink">
                  {item.message}
                </span>
                {target ? (
                  <Link
                    href={target.href}
                    aria-label={`Open ${target.label}: ${item.message}`}
                    className="text-13 font-medium text-link hover:underline"
                  >
                    Open {target.label}
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
