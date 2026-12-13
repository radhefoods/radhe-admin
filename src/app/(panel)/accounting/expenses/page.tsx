import type { Metadata } from "next";
import { ExpensesView } from "@/features/accounting/costs/expenses-view";

export const metadata: Metadata = { title: "Business Expenses" };

export default function Page() {
  return <ExpensesView />;
}
