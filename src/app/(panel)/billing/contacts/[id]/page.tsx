import type { Metadata } from "next";
import { BillingContactView } from "@/features/billing/contacts/contact-view";

export const metadata: Metadata = { title: "Billing contact" };

export default function Page() {
  return <BillingContactView />;
}
