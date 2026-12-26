import type { Metadata } from "next";
import { CartsView } from "@/features/carts/carts-view";

export const metadata: Metadata = { title: "Recovered Carts" };

export default function Page() {
  return <CartsView status="recovered" />;
}
