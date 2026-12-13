import type { Metadata } from "next";
import { DocumentReviewView } from "@/features/accounting/documents/document-review-view";

export const metadata: Metadata = { title: "Document" };

export default function Page() {
  return <DocumentReviewView />;
}
