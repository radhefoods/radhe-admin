import type { Metadata } from "next";
import { BillingDocumentsView } from "@/features/billing/documents/documents-view";

export const metadata: Metadata = { title: "Billing documents" };

export default function Page() {
  return <BillingDocumentsView />;
}
