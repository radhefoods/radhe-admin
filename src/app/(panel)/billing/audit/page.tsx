import type { Metadata } from "next";
import { BillingAuditView } from "@/features/billing/audit/audit-view";

export const metadata: Metadata = { title: "Billing audit log" };

export default function Page() {
  return <BillingAuditView />;
}
