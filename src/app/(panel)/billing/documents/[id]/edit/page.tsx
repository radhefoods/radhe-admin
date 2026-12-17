import type { Metadata } from "next";
import { BillingDocumentEditView } from "@/features/billing/documents/document-form";

export const metadata: Metadata = { title: "Edit billing document" };

export default function Page() {
  return <BillingDocumentEditView />;
}
