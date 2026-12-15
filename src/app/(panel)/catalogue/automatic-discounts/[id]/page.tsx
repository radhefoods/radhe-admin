import type { Metadata } from "next";
import { AutomaticDiscountView } from "@/features/automatic-discounts/rule-view";

export const metadata: Metadata = { title: "Automatic discount" };

export default function Page() {
  return <AutomaticDiscountView />;
}
