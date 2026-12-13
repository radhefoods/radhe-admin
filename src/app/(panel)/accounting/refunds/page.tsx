import type { Metadata } from "next";
import { RefundsView } from "@/features/accounting/refunds/refunds-view";

export const metadata: Metadata = { title: "Refunds & Credit Notes" };

export default function Page() {
  return <RefundsView />;
}
