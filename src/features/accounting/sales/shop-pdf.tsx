"use client";

import { PdfDialog, usePdfFile } from "@/components/domain/pdf-viewer";
import { api } from "@/lib/api/client";
import type { InvoiceType } from "@/lib/api/types";
import { cn } from "@/lib/cn";

/**
 * The number of an invoice or a credit note of the shop, as a button that
 * opens the PDF the customer has (`GET sales-invoices/{number}/pdf`) in the
 * panel's viewer. Only for papers the shop issued: a sale outside the shop
 * is a document and opens under Invoices & Documents.
 */
export function ShopPdfLink({
  number,
  type,
  className,
}: {
  number: string;
  type: InvoiceType;
  className?: string;
}) {
  const pdf = usePdfFile({ id: number, number }, (id) =>
    api.accounting.sales.pdf(id),
  );
  return (
    <>
      <button
        type="button"
        onClick={pdf.open}
        disabled={pdf.loading}
        aria-label={`${number}: open the PDF`}
        className={cn(
          "text-link hover:underline disabled:opacity-60",
          className,
        )}
      >
        {number}
      </button>
      <PdfDialog
        pdf={pdf}
        title={number}
        description={
          type === "invoice"
            ? "An invoice of the shop"
            : "A credit note of the shop"
        }
      />
    </>
  );
}
