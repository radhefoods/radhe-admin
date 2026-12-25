import type { Metadata } from "next";
import { EmailSendersSection } from "@/features/emails/senders-section";

export const metadata: Metadata = { title: "Email senders and signature" };

export default function Page() {
  return <EmailSendersSection />;
}
