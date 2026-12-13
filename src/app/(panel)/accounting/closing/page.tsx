import type { Metadata } from "next";
import { ClosingView } from "@/features/accounting/closing/closing-view";

export const metadata: Metadata = { title: "Monthly Accounting Closing" };

export default function Page() {
  return <ClosingView />;
}
