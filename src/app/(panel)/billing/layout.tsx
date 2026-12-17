import type { ReactNode } from "react";
import { BillingFrame } from "@/features/billing/frame";

/** Billing & Accounting (40): every page of the area sits under its tabs and its language switch. */
export default function BillingLayout({ children }: { children: ReactNode }) {
  return <BillingFrame>{children}</BillingFrame>;
}
