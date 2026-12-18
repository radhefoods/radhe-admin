import type { Metadata } from "next";
import { NewsletterView } from "@/features/newsletter/newsletter-view";

export const metadata: Metadata = { title: "Newsletter" };

export default function Page() {
  return <NewsletterView />;
}
