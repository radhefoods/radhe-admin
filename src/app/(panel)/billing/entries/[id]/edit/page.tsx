import type { Metadata } from "next";
import { BillingEntryEditView } from "@/features/billing/entries/entry-form";

export const metadata: Metadata = { title: "Edit expense or income" };

export default function Page() {
  return <BillingEntryEditView />;
}
