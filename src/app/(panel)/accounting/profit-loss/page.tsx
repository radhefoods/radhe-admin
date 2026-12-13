import type { Metadata } from "next";
import { ProfitLossView } from "@/features/accounting/profit-loss/profit-loss-view";

export const metadata: Metadata = { title: "Profit & Loss" };

export default function Page() {
  return <ProfitLossView />;
}
