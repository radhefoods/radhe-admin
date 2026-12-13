import type { Metadata } from "next";
import { InventoryView } from "@/features/accounting/inventory/inventory-view";

export const metadata: Metadata = { title: "Inventory Valuation" };

export default function Page() {
  return <InventoryView />;
}
