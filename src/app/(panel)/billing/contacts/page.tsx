import type { Metadata } from "next";
import { BillingContactsView } from "@/features/billing/contacts/contacts-view";

export const metadata: Metadata = { title: "Billing contacts" };

export default function Page() {
  return <BillingContactsView />;
}
