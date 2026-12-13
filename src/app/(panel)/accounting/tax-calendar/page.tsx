import type { Metadata } from "next";
import { TaxCalendarView } from "@/features/accounting/tax/tax-calendar-view";

export const metadata: Metadata = { title: "Tax Calendar & Payments" };

export default function Page() {
  return <TaxCalendarView />;
}
