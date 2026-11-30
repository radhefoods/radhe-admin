import type { Metadata } from "next";
import { ShippingWeightsView } from "@/features/shipping/weights-view";

export const metadata: Metadata = { title: "Shipping weights" };

export default function Page() {
  return <ShippingWeightsView />;
}
