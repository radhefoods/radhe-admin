import type { Metadata } from "next";
import { PurchasesView } from "@/features/accounting/costs/purchases-view";

export const metadata: Metadata = { title: "Purchase Invoices" };

export default function Page() {
  return <PurchasesView />;
}
