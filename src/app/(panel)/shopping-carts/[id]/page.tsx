import type { Metadata } from "next";
import { CartView } from "@/features/carts/cart-view";

export const metadata: Metadata = { title: "Cart" };

export default function Page() {
  return <CartView />;
}
