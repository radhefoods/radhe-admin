import type { Metadata } from "next";
import { AutomaticDiscountNewView } from "@/features/automatic-discounts/rule-view";

export const metadata: Metadata = { title: "New automatic discount" };

export default function Page() {
  return <AutomaticDiscountNewView />;
}
