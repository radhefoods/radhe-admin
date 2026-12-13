import type { Metadata } from "next";
import { DashboardView } from "@/features/accounting/dashboard/dashboard-view";

export const metadata: Metadata = { title: "Accounting Dashboard" };

export default function Page() {
  return <DashboardView />;
}
