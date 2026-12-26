import type { Metadata } from "next";
import { CookieConsentSection } from "@/features/settings/cookie-consent-section";

export const metadata: Metadata = { title: "Cookie consent" };

export default function Page() {
  return <CookieConsentSection />;
}
