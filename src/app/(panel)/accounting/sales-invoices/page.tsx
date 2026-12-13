import type { Metadata } from "next";
import { SalesInvoicesView } from "@/features/accounting/sales/sales-invoices-view";

export const metadata: Metadata = { title: "Sales Invoices" };

export default function Page() {
  return <SalesInvoicesView />;
}
