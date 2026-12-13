import type { Metadata } from "next";
import { AccountingSettingsView } from "@/features/accounting/settings/settings-view";

export const metadata: Metadata = { title: "Accounting Settings" };

export default function Page() {
  return <AccountingSettingsView />;
}
