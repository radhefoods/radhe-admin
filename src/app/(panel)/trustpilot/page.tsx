import type { Metadata } from "next";
import { TrustpilotView } from "@/features/trustpilot/trustpilot-view";

export const metadata: Metadata = { title: "Trustpilot" };

export default function Page() {
  return <TrustpilotView />;
}
