import type { Metadata } from "next";
import { BillingVatReturnsView } from "@/features/billing/vat/vat-returns-view";

export const metadata: Metadata = { title: "VAT return" };

export default function Page() {
  return <BillingVatReturnsView />;
}
