import type { Metadata } from "next";
import { HomepageView } from "@/features/homepage/homepage-view";

export const metadata: Metadata = { title: "Homepage" };

export default function HomepagePage() {
  return <HomepageView />;
}
