import type { Metadata } from "next";
import { BillingDashboardView } from "@/features/billing/dashboard/dashboard-view";

export const metadata: Metadata = { title: "Billing & Accounting" };

export default function Page() {
  return <BillingDashboardView />;
}
