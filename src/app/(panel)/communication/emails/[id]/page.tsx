import type { Metadata } from "next";
import { EmailView } from "@/features/emails/email-view";

export const metadata: Metadata = { title: "Email" };

export default function Page() {
  return <EmailView />;
}
