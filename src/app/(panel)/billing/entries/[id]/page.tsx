import type { Metadata } from "next";
import { BillingEntryView } from "@/features/billing/entries/entry-view";

export const metadata: Metadata = { title: "Expense or income" };

export default function Page() {
  return <BillingEntryView />;
}
