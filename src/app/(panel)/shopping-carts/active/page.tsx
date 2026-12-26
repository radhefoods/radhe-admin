import type { Metadata } from "next";
import { CartsView } from "@/features/carts/carts-view";

export const metadata: Metadata = { title: "Active Carts" };

export default function Page() {
  return <CartsView status="active" />;
}
