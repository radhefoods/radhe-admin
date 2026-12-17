import type { Metadata } from "next";
import { BillingContactNewView } from "@/features/billing/contacts/contact-view";

export const metadata: Metadata = { title: "New billing contact" };

export default function Page() {
  return <BillingContactNewView />;
}
