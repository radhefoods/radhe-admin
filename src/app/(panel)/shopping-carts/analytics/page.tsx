import type { Metadata } from "next";
import { CartAnalyticsView } from "@/features/carts/cart-analytics-view";

export const metadata: Metadata = { title: "Cart Analytics" };

export default function Page() {
  return <CartAnalyticsView />;
}
