import type { Metadata } from "next";
import { ShoppingCartsSection } from "@/features/settings/shopping-carts-section";

export const metadata: Metadata = { title: "Shopping carts" };

export default function Page() {
  return <ShoppingCartsSection />;
}
