import type { Metadata } from "next";
import { AutomaticDiscountsView } from "@/features/automatic-discounts/rules-view";

export const metadata: Metadata = { title: "Automatic discounts" };

export default function Page() {
  return <AutomaticDiscountsView />;
}
