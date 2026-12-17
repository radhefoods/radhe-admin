"use client";

import { useMemo } from "react";
import type { BillingCategory, BillingEntryType } from "@/lib/api/types";
import { useBillingSettings } from "../documents/queries";
import { useBilling } from "../use-billing";

/**
 * The categories of the settings, named in the language of the interface.
 * An entry holds the key of its category; the name is the settings' own.
 */
export function useEntryCategories(): {
  /** `undefined` while the settings load. */
  categories: BillingCategory[] | undefined;
  /** The name of a category by its key; the key itself when it is unknown. */
  name: (key: string) => string;
  /** The categories a new entry of this type can take. */
  activeOf: (type: BillingEntryType) => BillingCategory[];
  failed: boolean;
} {
  const { language } = useBilling();
  const settings = useBillingSettings();
  const categories = settings.data?.settings.categories;
  return useMemo(
    () => ({
      categories,
      name: (key) =>
        categories?.find((category) => category.key === key)?.name[language] ||
        key,
      activeOf: (type) =>
        (categories ?? []).filter(
          (category) => category.type === type && category.active,
        ),
      failed: settings.isError,
    }),
    [categories, language, settings.isError],
  );
}
