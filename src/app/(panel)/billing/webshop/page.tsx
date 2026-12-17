import type { Metadata } from "next";
import { BillingWebshopView } from "@/features/billing/webshop/webshop-view";

export const metadata: Metadata = { title: "Webshop in the books" };

export default function Page() {
  return <BillingWebshopView />;
}
