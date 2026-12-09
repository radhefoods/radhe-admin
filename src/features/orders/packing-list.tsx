"use client";

import { FileText } from "lucide-react";
import { PdfDialog, usePdfFile } from "@/components/domain/pdf-viewer";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import type { OrderStatus } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";

/**
 * The orders that are or were there to be packed (documentation, 9: the
 * packing list). One that waits for its payment and a cancelled one have
 * no packing list: the API answers `409 ORDER_NOT_PACKABLE`, so that
 * nothing is packed that was not paid.
 */
const PACKABLE: readonly OrderStatus[] = [
  "confirmed",
  "processing",
  "dispatched",
  "delivered",
  "returned",
];

/** Whether an order in this status has a packing list. */
export function hasPackingList(status: OrderStatus): boolean {
  return PACKABLE.includes(status);
}

/**
 * "Packing list" of an order: the PDF for the people who pack it, in the
 * viewer of the panel. It says what goes into the parcel, what it weighs
 * and where the parcel goes, and nothing about money or about how to reach
 * the customer: no email address, no phone number. The API draws it, the
 * weight included; the panel works nothing out. Fetched with the session,
 * like an invoice; needs `orders.read`, like the order itself. English,
 * the default of the API.
 */
export function PackingListButton({
  order,
  className,
}: {
  order: { id: string; orderNumber: string; status: OrderStatus };
  className?: string;
}) {
  const can = useCan();
  const pdf = usePdfFile(
    // The file is saved as `packing-list-<order number>.pdf`.
    { id: order.id, number: `packing-list-${order.orderNumber}` },
    (id) => api.orders.packingList(id),
  );
  if (!can("orders.read") || !hasPackingList(order.status)) return null;
  return (
    <>
      <Button
        icon={<FileText />}
        loading={pdf.loading}
        className={className}
        onClick={pdf.open}
      >
        Packing list
      </Button>
      <PdfDialog
        pdf={pdf}
        title={`Packing list ${order.orderNumber}`}
        description="What goes into the parcel and what it weighs. No prices, no contact details."
      />
    </>
  );
}
