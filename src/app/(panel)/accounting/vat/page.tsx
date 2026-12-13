import type { Metadata } from "next";
import { VatView } from "@/features/accounting/vat/vat-view";

export const metadata: Metadata = { title: "VAT / Umsatzsteuer" };

export default function Page() {
  return <VatView />;
}
