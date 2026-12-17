import type { Metadata } from "next";
import { BillingEntryNewView } from "@/features/billing/entries/entry-form";

export const metadata: Metadata = { title: "New expense or income" };

export default function Page() {
  return <BillingEntryNewView />;
}
