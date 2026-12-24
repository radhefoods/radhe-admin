import type { Metadata } from "next";
import { WithdrawalsView } from "@/features/withdrawals/withdrawals-view";

export const metadata: Metadata = { title: "Withdrawals" };

export default function Page() {
  return <WithdrawalsView />;
}
