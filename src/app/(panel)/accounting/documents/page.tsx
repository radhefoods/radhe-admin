import type { Metadata } from "next";
import { DocumentsView } from "@/features/accounting/documents/documents-view";

export const metadata: Metadata = { title: "Invoices & Documents" };

export default function Page() {
  return <DocumentsView />;
}
