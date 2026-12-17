import type { Metadata } from "next";
import { BillingReportsView } from "@/features/billing/reports/reports-view";

export const metadata: Metadata = { title: "Billing reports" };

export default function Page() {
  return <BillingReportsView />;
}
