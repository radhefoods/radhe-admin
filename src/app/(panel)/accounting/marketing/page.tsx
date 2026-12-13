import type { Metadata } from "next";
import { MarketingView } from "@/features/accounting/marketing/marketing-view";

export const metadata: Metadata = { title: "Marketing" };

export default function Page() {
  return <MarketingView />;
}
