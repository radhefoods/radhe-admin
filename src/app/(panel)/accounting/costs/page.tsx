import type { Metadata } from "next";
import { CostsView } from "@/features/accounting/costs/costs-view";

export const metadata: Metadata = { title: "Delivery and Supplier Costs" };

export default function Page() {
  return <CostsView />;
}
