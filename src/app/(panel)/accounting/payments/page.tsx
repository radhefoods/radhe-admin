import type { Metadata } from "next";
import { PaymentsView } from "@/features/accounting/payments/payments-view";

export const metadata: Metadata = { title: "Payments & Transactions" };

export default function Page() {
  return <PaymentsView />;
}
