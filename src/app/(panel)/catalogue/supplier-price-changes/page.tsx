import type { Metadata } from "next";
import { PriceChangesView } from "@/features/supply/price-changes-view";

export const metadata: Metadata = { title: "Supplier Price Changes" };

export default function Page() {
  return <PriceChangesView />;
}
