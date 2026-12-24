import type { Metadata } from "next";
import { CategoryDescriptionView } from "@/features/catalogue/category-description-view";

export const metadata: Metadata = { title: "Category description" };

export default function Page() {
  return <CategoryDescriptionView />;
}
