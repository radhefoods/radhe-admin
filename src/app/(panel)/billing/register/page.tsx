import type { Metadata } from "next";
import { BillingRegisterView } from "@/features/billing/register/register-view";

export const metadata: Metadata = { title: "Invoice register" };

export default function Page() {
  return <BillingRegisterView />;
}
