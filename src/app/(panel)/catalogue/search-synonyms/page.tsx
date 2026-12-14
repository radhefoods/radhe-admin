import type { Metadata } from "next";
import { SynonymsView } from "@/features/search-synonyms/synonyms-view";

export const metadata: Metadata = { title: "Search synonyms" };

export default function Page() {
  return <SynonymsView />;
}
