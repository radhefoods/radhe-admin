import type { Metadata } from "next";
import { ShippingSection } from "@/features/settings/shipping-section";

export const metadata: Metadata = { title: "Shipping rules" };

export default function Page() {
  return <ShippingSection />;
}
