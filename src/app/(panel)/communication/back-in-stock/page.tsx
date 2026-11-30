import type { Metadata } from "next";
import { BackInStockView } from "@/features/stock-alerts/back-in-stock-view";

export const metadata: Metadata = { title: "Back in stock" };

export default function Page() {
  return <BackInStockView />;
}
