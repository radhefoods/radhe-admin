import type { Metadata } from "next";
import { EmailTestingSection } from "@/features/email-testing/email-testing-section";

// TEMPORARY (37): removed with src/features/email-testing once the design
// of the emails is chosen.
export const metadata: Metadata = { title: "Email testing" };

export default function Page() {
  return <EmailTestingSection />;
}
