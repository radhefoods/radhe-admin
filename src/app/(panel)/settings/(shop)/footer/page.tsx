import type { Metadata } from "next";
import { FooterSection } from "@/features/settings/footer-section";

export const metadata: Metadata = { title: "Footer settings" };

export default function Page() {
  return <FooterSection />;
}
