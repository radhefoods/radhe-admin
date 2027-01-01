import type { Metadata } from "next";
import { SupplierImportView } from "@/features/supply/supplier-import-view";

export const metadata: Metadata = { title: "Supplier CSV Import" };

export default function Page() {
  return <SupplierImportView />;
}
