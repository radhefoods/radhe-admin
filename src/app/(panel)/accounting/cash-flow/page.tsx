import type { Metadata } from "next";
import { CashFlowView } from "@/features/accounting/cash-flow/cash-flow-view";

export const metadata: Metadata = { title: "Cash Flow" };

export default function Page() {
  return <CashFlowView />;
}
