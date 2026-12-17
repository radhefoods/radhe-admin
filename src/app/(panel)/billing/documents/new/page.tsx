import type { Metadata } from "next";
import { BillingDocumentNewView } from "@/features/billing/documents/document-form";

export const metadata: Metadata = { title: "New billing document" };

export default function Page() {
  return <BillingDocumentNewView />;
}
