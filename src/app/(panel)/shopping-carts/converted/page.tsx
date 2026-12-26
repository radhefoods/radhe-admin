import type { Metadata } from "next";
import { CartsView } from "@/features/carts/carts-view";

export const metadata: Metadata = { title: "Converted Carts" };

export default function Page() {
  return <CartsView status="converted" />;
}
