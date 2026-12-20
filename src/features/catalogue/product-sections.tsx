"use client";

import { FoldVertical, UnfoldVertical } from "lucide-react";
import { useMemo, useState } from "react";
import {
  useWatch,
  type FieldValues,
  type UseFormReturn,
} from "react-hook-form";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/format/names";
import { statusMeta } from "@/lib/status";
import type { ProductFormValues } from "./product-schema";
import { packLabelOf } from "./variants";

/**
 * The sections of the product form, in their order. Each is a card that
 * folds down to its header; all of them are shut when the page opens.
 */
export const PRODUCT_SECTIONS = [
  { id: "basics", label: "Basics" },
  { id: "pack-sizes", label: "Pack sizes, prices and pictures" },
  { id: "status", label: "Status and ordering" },
  { id: "texts", label: "Texts" },
  { id: "food", label: "Food information" },
  { id: "seo", label: "Search and SEO" },
] as const;

export type ProductSectionId = (typeof PRODUCT_SECTIONS)[number]["id"];

const SECTION_IDS: readonly ProductSectionId[] = PRODUCT_SECTIONS.map(
  (section) => section.id,
);

export function sectionLabel(id: ProductSectionId): string {
  return PRODUCT_SECTIONS.find((section) => section.id === id)!.label;
}

/**
 * Where each field of the form sits. Typed over the form's values: a field
 * that is added to the form has to be given its section here.
 */
const SECTION_OF_FIELD: Record<keyof ProductFormValues, ProductSectionId> = {
  name: "basics",
  subtitle: "basics",
  categoryId: "basics",
  brand: "basics",
  vatRate: "pack-sizes",
  variants: "pack-sizes",
  status: "status",
  isAvailable: "status",
  isFeatured: "status",
  minOrderQuantity: "status",
  maxOrderQuantity: "status",
  sortOrder: "status",
  storageType: "status",
  shortDescription: "texts",
  description: "texts",
  highlights: "texts",
  uses: "texts",
  food: "food",
  tags: "seo",
  searchKeywords: "seo",
  seo: "seo",
  slug: "seo",
};

/** Whether anything in a tree of flags is set (`dirtyFields` keeps `false` leaves). */
function anySet(value: unknown): boolean {
  if (value === true) return true;
  if (value === null || typeof value !== "object") return false;
  return Object.values(value).some(anySet);
}

/**
 * The sections that hold one of the fields of `state`, in the order of the
 * form. `state` is the `errors` or the `dirtyFields` of the form: keyed by
 * field, and for `dirtyFields` with `false` where nothing changed.
 */
export function sectionsWith(
  state: Partial<Record<string, unknown>>,
  counts: (entry: unknown) => boolean = (entry) => entry !== undefined,
): ProductSectionId[] {
  const found = new Set<ProductSectionId>();
  for (const [field, entry] of Object.entries(state)) {
    const section = (
      SECTION_OF_FIELD as Partial<Record<string, ProductSectionId>>
    )[field];
    if (section && counts(entry)) found.add(section);
  }
  return SECTION_IDS.filter((id) => found.has(id));
}

/** The sections with a change that is not saved. */
export function unsavedSections(
  dirtyFields: Partial<Record<string, unknown>>,
): ProductSectionId[] {
  return sectionsWith(dirtyFields, anySet);
}

/** Which sections of the form are open, and the ways to change that. */
export interface ProductSections {
  isOpen: (id: ProductSectionId) => boolean;
  allOpen: boolean;
  set: (id: ProductSectionId, open: boolean) => void;
  /** Opens these and leaves the others as they are. */
  open: (ids: readonly ProductSectionId[]) => void;
  setAll: (open: boolean) => void;
}

/**
 * The open sections of a product form. The page keeps them when something
 * outside the form opens a section too (the "Jump to" links); the form
 * keeps them itself otherwise. Nothing is remembered: a page that is opened
 * starts with every section shut.
 */
export function useProductSections(): ProductSections {
  const [opened, setOpened] = useState<ReadonlySet<ProductSectionId>>(
    () => new Set(),
  );
  return useMemo(
    () => ({
      isOpen: (id) => opened.has(id),
      allOpen: SECTION_IDS.every((id) => opened.has(id)),
      set: (id, open) =>
        setOpened((current) => {
          if (current.has(id) === open) return current;
          const next = new Set(current);
          if (open) next.add(id);
          else next.delete(id);
          return next;
        }),
      open: (ids) =>
        setOpened((current) =>
          ids.every((id) => current.has(id))
            ? current
            : new Set([...current, ...ids]),
        ),
      setAll: (open) => setOpened(new Set(open ? SECTION_IDS : [])),
    }),
    [opened],
  );
}

/** Opens every section, or shuts them all once they are all open. */
export function SectionsToggle({
  sections,
  className,
}: {
  sections: ProductSections;
  className?: string;
}) {
  const { allOpen } = sections;
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      icon={allOpen ? <FoldVertical /> : <UnfoldVertical />}
      onClick={() => sections.setAll(!allOpen)}
    >
      {allOpen ? "Collapse all" : "Expand all"}
    </Button>
  );
}

// --- What a shut section says about itself ------------------------------------

type ProductForm = UseFormReturn<ProductFormValues, unknown, FieldValues>;

interface SummaryProps {
  form: ProductForm;
  /** The name of a category by its id; empty while it is not known. */
  categoryName: (id: string) => string;
}

const filled = (text: string | undefined) => (text ?? "").trim() !== "";

function BasicsSummary({ form, categoryName }: SummaryProps) {
  const [name, categoryId, brand] = useWatch({
    control: form.control,
    name: ["name", "categoryId", "brand"],
  });
  return [
    name.en.trim() || name.de.trim() || "No name yet",
    categoryName(categoryId) || "No category yet",
    brand.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
}

function PackSizesSummary({ form }: SummaryProps) {
  const [rows, vatRate] = useWatch({
    control: form.control,
    name: ["variants", "vatRate"],
  });
  const live = rows.filter((row) => !row.removed);
  const labels = live.map((row) =>
    packLabelOf(row.packSize.value, row.packSize.unit),
  );
  return [
    // A row without its pack yet is counted, not named.
    labels.length > 0 && labels.every(Boolean)
      ? labels.join(", ")
      : plural(live.length, "pack size"),
    vatRate.trim() ? `VAT ${vatRate.trim()} %` : "No VAT rate yet",
  ].join(" · ");
}

function StatusSummary({ form }: SummaryProps) {
  const [status, isAvailable, isFeatured] = useWatch({
    control: form.control,
    name: ["status", "isAvailable", "isFeatured"],
  });
  return [
    statusMeta("product", status).label,
    isAvailable ? "Available" : "Unavailable",
    isFeatured ? "Featured" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function TextsSummary({ form }: SummaryProps) {
  const texts = useWatch({
    control: form.control,
    name: ["shortDescription", "description", "highlights", "uses"],
  });
  const count = (language: "en" | "de") =>
    texts.filter((text) => filled(text[language])).length;
  return `English ${count("en")} of ${texts.length} · German ${count("de")} of ${texts.length}`;
}

function FoodSummary({ form }: SummaryProps) {
  const food = useWatch({ control: form.control, name: "food" });
  const entries = [
    food.ingredients,
    food.allergens,
    food.nutrition,
    food.storageInstructions,
  ].map((text) => filled(text.en) || filled(text.de));
  entries.push(filled(food.origin), filled(food.manufacturer));
  const count = entries.filter(Boolean).length;
  return count === 0
    ? "Nothing filled in yet"
    : `${count} of ${entries.length} filled in`;
}

function SeoSummary({ form }: SummaryProps) {
  const [tags, keywords, slug] = useWatch({
    control: form.control,
    name: ["tags", "searchKeywords", "slug"],
  });
  return [
    tags.length > 0 ? plural(tags.length, "tag") : "No tags",
    keywords.length > 0
      ? plural(keywords.length, "search keyword")
      : "No search keywords",
    slug.en.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
}

const SUMMARY: Record<ProductSectionId, (props: SummaryProps) => string> = {
  basics: BasicsSummary,
  "pack-sizes": PackSizesSummary,
  status: StatusSummary,
  texts: TextsSummary,
  food: FoodSummary,
  seo: SeoSummary,
};

/**
 * One line about what a section holds, as the form stands: it is what is
 * left to read of a section that is shut. It follows what is typed.
 */
export function SectionSummary({
  id,
  ...props
}: SummaryProps & { id: ProductSectionId }) {
  const Summary = SUMMARY[id];
  return <Summary {...props} />;
}
