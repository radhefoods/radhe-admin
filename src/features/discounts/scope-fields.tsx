"use client";

import { useQuery } from "@tanstack/react-query";
import { Command } from "cmdk";
import { Check, ChevronsUpDown, Search, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  Controller,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from "react-hook-form";
import { Field, fieldMessage, useControlProps } from "@/components/form/form";
import { controlClass } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DiscountScope, Id, ScopeCategory } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { plural, translated } from "@/lib/format/names";
import { useCategories } from "@/features/catalogue/queries";

// Which products a discount is for (26, section 2.1; 40): some categories,
// some brands, or both. The discount codes and the automatic discounts
// share the rule, so they share the two fields that choose it.

export const SUB_CATEGORIES_HINT = "Sub-categories are included.";
export const BOTH_HINT =
  "A product must be in one of the categories and of one of the brands.";
export const DELETED_CATEGORY = "Deleted category";

/** The name of a category of a scope; one deleted since has none. */
export function scopeCategoryName(category: ScopeCategory): string {
  return category.name
    ? translated(category.name) || DELETED_CATEGORY
    : DELETED_CATEGORY;
}

/** "Rice · Daawat", "Rice, Snacks", "Daawat", or "All products". */
export function scopeText(scope: DiscountScope): string {
  const parts = [
    scope.categories.map(scopeCategoryName).join(", "),
    scope.brands.join(", "),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "All products";
}

/** The brands of the catalogue with their number of products, by name. */
export function useBrands() {
  const can = useCan();
  return useQuery({
    queryKey: queryKeys.automaticDiscounts.brands(),
    queryFn: async ({ signal }) =>
      (await api.automaticDiscounts.brands(signal)).items,
    enabled: can("discounts.read"),
    staleTime: 60_000,
  });
}

// --- A list of choices, several of them ticked ---------------------------------------

export interface Choice {
  value: string;
  label: string;
  /** Right of the label: "3 products". */
  detail?: string;
  /** How far the label is set in: the level of a category below the first. */
  indent?: number;
}

/** One chosen entry with its remove button. */
export function Chip({
  children,
  removeLabel,
  onRemove,
  disabled = false,
}: {
  children: ReactNode;
  removeLabel: string;
  onRemove: () => void;
  disabled?: boolean;
}) {
  return (
    <span className="inline-flex h-6 max-w-full items-center gap-0.5 rounded-sm bg-neutral-bg pr-0.5 pl-2 text-13 font-medium text-neutral-fg">
      <span className="truncate">{children}</span>
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label={removeLabel}
        className="flex size-5 shrink-0 items-center justify-center rounded-xs hover:bg-line-strong hover:text-ink disabled:hidden"
      >
        <X aria-hidden="true" className="size-3" />
      </button>
    </span>
  );
}

/**
 * Chooses several entries of a list: what is chosen stands as chips, and a
 * button opens the list, which can be searched. Sits inside a `Field`,
 * which gives it its label.
 */
export function ChoicePicker({
  choices,
  value,
  onChange,
  nameOf,
  noun,
  max,
  disabled = false,
  problem = null,
  loading = false,
}: {
  choices: readonly Choice[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  /** The label of a chosen value that is not (or no longer) a choice. */
  nameOf: (value: string) => string;
  /** What one entry is called: "category". */
  noun: string;
  max: number;
  disabled?: boolean;
  /** Why the list cannot be opened: no permission, or it did not load. */
  problem?: ReactNode;
  loading?: boolean;
}) {
  const control = useControlProps();
  const [open, setOpen] = useState(false);
  const labels = useMemo(
    () => new Map(choices.map((choice) => [choice.value, choice.label])),
    [choices],
  );
  const chosen = new Set(value);
  const full = value.length >= max;
  const label = (entry: string) => labels.get(entry) ?? nameOf(entry);

  function toggle(entry: string): void {
    if (chosen.has(entry)) onChange(value.filter((other) => other !== entry));
    else if (!full) onChange([...value, entry]);
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {value.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((entry) => (
            <Chip
              key={entry}
              disabled={disabled}
              removeLabel={`Remove the ${noun} ${label(entry)}`}
              onRemove={() => toggle(entry)}
            >
              {label(entry)}
            </Chip>
          ))}
        </div>
      ) : null}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          {...control}
          disabled={disabled || Boolean(problem)}
          aria-haspopup="listbox"
          className={cn(
            controlClass,
            // A button counts as read-only for CSS: keep the field's own surface.
            "flex h-ctl min-w-0 items-center justify-between gap-2 px-2.5 text-left text-sm read-only:bg-field disabled:cursor-not-allowed disabled:bg-sunken",
          )}
        >
          <span className="truncate text-ink-subtle">
            {loading
              ? "Loading…"
              : value.length === 0
                ? `Choose: no ${noun} is selected`
                : `${plural(value.length, noun, pluralOf(noun))} selected: add or remove`}
          </span>
          <ChevronsUpDown
            aria-hidden="true"
            className="size-4 shrink-0 text-ink-subtle"
          />
        </PopoverTrigger>
        <PopoverContent className="w-[min(24rem,calc(100vw-2rem))] p-0">
          <Command label={`Choose ${pluralOf(noun)}`} loop>
            <div className="flex h-10 items-center gap-2 border-b border-line px-3">
              <Search aria-hidden="true" className="size-4 text-ink-subtle" />
              <Command.Input
                placeholder={`Search ${pluralOf(noun)}`}
                className="h-10 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
              />
            </div>
            <Command.List className="max-h-72 overflow-y-auto p-1">
              <Command.Empty className="px-2.5 py-3 text-13 text-ink-muted">
                No {noun} matches.
              </Command.Empty>
              {choices.map((choice) => {
                const ticked = chosen.has(choice.value);
                return (
                  <Command.Item
                    key={choice.value}
                    value={choice.value}
                    keywords={[choice.label]}
                    disabled={!ticked && full}
                    onSelect={() => toggle(choice.value)}
                    className="flex min-h-9 cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-50 data-[selected=true]:bg-sunken"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-xs border border-line-strong",
                        ticked && "border-accent bg-accent text-accent-fg",
                      )}
                    >
                      {ticked ? (
                        <Check className="size-3" strokeWidth={3} />
                      ) : null}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate"
                      style={
                        choice.indent
                          ? { paddingLeft: `${choice.indent}rem` }
                          : undefined
                      }
                    >
                      {choice.label}
                      {ticked ? (
                        <span className="sr-only">, selected</span>
                      ) : null}
                    </span>
                    {choice.detail ? (
                      <span className="shrink-0 text-13 text-ink-subtle tabular">
                        {choice.detail}
                      </span>
                    ) : null}
                  </Command.Item>
                );
              })}
            </Command.List>
            {full ? (
              <p className="border-t border-line px-3 py-2 text-13 text-ink-muted">
                {max} of {max}: remove one to add another.
              </p>
            ) : null}
          </Command>
        </PopoverContent>
      </Popover>
      {problem ? <p className="text-13 text-ink-muted">{problem}</p> : null}
    </div>
  );
}

function pluralOf(noun: string): string {
  return noun.endsWith("y") ? `${noun.slice(0, -1)}ies` : `${noun}s`;
}

// --- The two fields ------------------------------------------------------------------

type AnyForm<T extends FieldValues> = UseFormReturn<T, unknown, FieldValues>;

const NO_CATEGORIES: readonly ScopeCategory[] = [];

/**
 * The categories of a scope, chosen from the category tree. `known` are
 * the categories the record names, so that one that was deleted, or that
 * the admin may not load, still has a chip.
 */
export function CategoriesField<T extends FieldValues>({
  form,
  name,
  known = NO_CATEGORIES,
  max,
  disabled = false,
}: {
  form: AnyForm<T>;
  /** A field that holds the ids of the categories. */
  name: FieldPath<T>;
  known?: readonly ScopeCategory[];
  max: number;
  disabled?: boolean;
}) {
  const mayRead = useCan()("catalog.read");
  const categories = useCategories();
  const choices = useMemo<Choice[]>(
    () =>
      (categories.data?.items ?? []).map((category) => ({
        value: category.id,
        label: `${category.name.en}${category.isVisible ? "" : " (hidden)"}`,
        indent: category.level - 1,
      })),
    [categories.data],
  );
  const names = useMemo(
    () =>
      new Map<Id, string>(
        known.map((category) => [category.id, scopeCategoryName(category)]),
      ),
    [known],
  );
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <Field
          label="Categories"
          hint={SUB_CATEGORIES_HINT}
          error={fieldMessage(form, name)}
        >
          <ChoicePicker
            choices={choices}
            value={asList(field.value)}
            onChange={field.onChange}
            // A category the tree does not have was deleted since.
            nameOf={(id) =>
              names.get(id) ?? (categories.data ? DELETED_CATEGORY : "Category")
            }
            noun="category"
            max={max}
            disabled={disabled}
            loading={categories.isLoading}
            problem={
              !mayRead
                ? "Choosing categories needs the permission to see the catalogue."
                : categories.isError
                  ? "The categories could not be loaded."
                  : null
            }
          />
        </Field>
      )}
    />
  );
}

/** The brands of a scope, chosen from the brands the products name. */
export function BrandsField<T extends FieldValues>({
  form,
  name,
  max,
  disabled = false,
}: {
  form: AnyForm<T>;
  /** A field that holds the names of the brands. */
  name: FieldPath<T>;
  max: number;
  disabled?: boolean;
}) {
  const brands = useBrands();
  const choices = useMemo<Choice[]>(
    () =>
      (brands.data ?? []).map((brand) => ({
        value: brand.name,
        label: brand.name,
        detail: plural(brand.productCount, "product"),
      })),
    [brands.data],
  );
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <Field
          label="Brands"
          hint="As the products name them."
          error={fieldMessage(form, name)}
        >
          <ChoicePicker
            choices={choices}
            value={asList(field.value)}
            onChange={field.onChange}
            nameOf={(brand) => brand}
            noun="brand"
            max={max}
            disabled={disabled}
            loading={brands.isLoading}
            problem={brands.isError ? "The brands could not be loaded." : null}
          />
        </Field>
      )}
    />
  );
}

function asList(value: unknown): string[] {
  return Array.isArray(value) ? (value as string[]) : [];
}
