import type { Metadata } from "next";
import { AccessView } from "@/features/accounting/access/access-view";

export const metadata: Metadata = { title: "Steuerberater Access" };

export default function Page() {
  return <AccessView />;
}
