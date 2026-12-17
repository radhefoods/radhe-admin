import type { Route } from "next";
import { routes } from "@/lib/routes";

// Where the audit log and its records are found. The types are the ones
// the API writes into `entityType` (billing.md, section 14).

/** The audit log of one record: the history of a document, an entry, a contact. */
export function auditHref(entityType: string, entityId: string): Route {
  const query = new URLSearchParams({ entityType, entityId });
  return `${routes.billingAudit}?${query.toString()}` as Route;
}

/**
 * The page of the record an entry of the log is about, or `null` where
 * the panel has none (a payment, a file).
 */
export function auditRecordHref(
  entityType: string,
  entityId: string,
): Route | null {
  if (entityId === "") return null;
  switch (entityType) {
    case "document":
      return routes.billingDocument(entityId);
    case "entry":
      return routes.billingEntry(entityId);
    case "contact":
      return routes.billingContact(entityId);
    case "settings":
      return routes.billingSettings;
    // The id of a period is the period itself: `2026-Q4`.
    case "period":
      return routes.billingVatReturn(entityId);
    case "shop_order":
      return routes.order(entityId);
    default:
      return null;
  }
}
