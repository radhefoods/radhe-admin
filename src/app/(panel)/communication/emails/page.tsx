import type { Metadata } from "next";
import { EmailsView } from "@/features/emails/emails-view";

export const metadata: Metadata = { title: "Emails" };

export default function Page() {
  return <EmailsView />;
}
