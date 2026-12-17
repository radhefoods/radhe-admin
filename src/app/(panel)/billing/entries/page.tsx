import type { Metadata } from "next";
import { BillingEntriesView } from "@/features/billing/entries/entries-view";

export const metadata: Metadata = { title: "Expenses and income" };

export default function Page() {
  return <BillingEntriesView />;
}
