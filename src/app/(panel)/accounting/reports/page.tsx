import type { Metadata } from "next";
import { ReportsView } from "@/features/accounting/reports/reports-view";

export const metadata: Metadata = { title: "Reports & CA Export" };

export default function Page() {
  return <ReportsView />;
}
