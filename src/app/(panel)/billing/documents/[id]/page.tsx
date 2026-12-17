import type { Metadata } from "next";
import { BillingDocumentView } from "@/features/billing/documents/document-view";

export const metadata: Metadata = { title: "Billing document" };

export default function Page() {
  return <BillingDocumentView />;
}
