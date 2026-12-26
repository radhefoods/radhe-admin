import type { Metadata } from "next";
import { CartsView } from "@/features/carts/carts-view";

export const metadata: Metadata = { title: "Inactive Carts" };

export default function Page() {
  return <CartsView status="inactive" />;
}
