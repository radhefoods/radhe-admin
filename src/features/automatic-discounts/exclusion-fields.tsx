"use client";

import { Command } from "cmdk";
import { ArrowLeft, Check, ChevronsUpDown, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Controller,
  type FieldValues,
  type UseFormReturn,
} from "react-hook-form";
import { Field, fieldMessage, useControlProps } from "@/components/form/form";
import { controlClass } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { Spinner } from "@/components/ui/spinner";
import { useProductChoices } from "@/features/announcements/queries";
import { Chip } from "@/features/discounts/scope-fields";
import type { ProductSummary } from "@/lib/api/types";
import { useCan } from "@/lib/auth/auth-provider";
import { cn } from "@/lib/cn";
import { translated } from "@/lib/format/names";
import type {
  ExcludedProductValue,
  ExcludedVariantValue,
  RuleFormValues,
} from "./rule-schema";

// What a rule leaves out (40): whole products, and single pack sizes. Both
// are chosen by searching the catalogue, never by a typed name or weight.

export type RuleForm = UseFormReturn<RuleFormValues, unknown, FieldValues>;

const NO_CATALOGUE =
  "Choosing products needs the permission to see the catalogue.";

function TickBox({ ticked }: { ticked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-xs border border-line-strong",
        ticked && "border-accent bg-accent text-accent-fg",
      )}
    >
      {ticked ? <Check className="size-3" strokeWidth={3} /> : null}
    </span>
  );
}

const itemClass =
  "flex min-h-9 cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm data-[selected=true]:bg-sunken";

/**
 * The search of the catalogue in a popover (name, article number). `row`
 * draws what stands left of a product, `onPick` says what choosing one
 * does; `detail` replaces the list while one product is looked at.
 */
function CatalogueSearch({
  placeholder,
  disabled,
  row,
  onPick,
  detail,
  onClose,
}: {
  placeholder: string;
  disabled: boolean;
  row: (product: ProductSummary) => ReactNode;
  onPick: (product: ProductSummary) => void;
  detail?: ReactNode;
  onClose?: () => void;
}) {
  const control = useControlProps();
  const mayRead = useCan()("catalog.read");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const choices = useProductChoices(text, open);
  const items = choices.data?.items ?? [];

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setText("");
            onClose?.();
          }
        }}
      >
        <PopoverTrigger
          {...control}
          disabled={disabled || !mayRead}
          aria-haspopup="listbox"
          className={cn(
            controlClass,
            // A button counts as read-only for CSS: keep the field's own surface.
            "flex h-9 min-w-0 items-center justify-between gap-2 px-3.5 text-left text-sm read-only:bg-surface disabled:cursor-not-allowed disabled:bg-sunken",
          )}
        >
          <span className="truncate text-ink-subtle">{placeholder}</span>
          <ChevronsUpDown
            aria-hidden="true"
            className="size-4 shrink-0 text-ink-subtle"
          />
        </PopoverTrigger>
        <PopoverContent className="w-[min(26rem,calc(100vw-2rem))] p-0">
          {detail ?? (
            <Command shouldFilter={false} label="Search products" loop>
              <div className="flex h-10 items-center gap-2 border-b border-line px-3">
                {choices.waiting ? (
                  <Spinner className="size-4 text-ink-subtle" />
                ) : (
                  <Search
                    aria-hidden="true"
                    className="size-4 text-ink-subtle"
                  />
                )}
                <Command.Input
                  value={text}
                  onValueChange={setText}
                  placeholder="Name or article number"
                  className="h-10 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
                />
              </div>
              <Command.List className="max-h-72 overflow-y-auto p-1">
                {choices.isError ? (
                  <p className="px-2.5 py-3 text-13 text-danger-fg">
                    The catalogue could not be searched.
                  </p>
                ) : null}
                {!choices.waiting && !choices.isError && items.length === 0 ? (
                  <p className="px-2.5 py-3 text-13 text-ink-muted">
                    {choices.searched
                      ? `No product matches "${choices.searched}".`
                      : "The catalogue has no product yet."}
                  </p>
                ) : null}
                {items.map((product) => (
                  <Command.Item
                    key={product.id}
                    value={product.id}
                    onSelect={() => onPick(product)}
                    className={itemClass}
                  >
                    {row(product)}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium text-ink">
                        {translated(product.name)}
                      </span>
                      <span className="truncate text-13 text-ink-muted tabular">
                        {[
                          product.brand,
                          product.variants
                            .map((entry) => entry.packSize.label)
                            .join(", "),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </Command.Item>
                ))}
              </Command.List>
            </Command>
          )}
        </PopoverContent>
      </Popover>
      {mayRead ? null : (
        <p className="text-13 text-ink-muted">{NO_CATALOGUE}</p>
      )}
    </>
  );
}

/** The products a rule leaves out with every pack size. */
export function ExcludedProductsField({
  form,
  disabled,
}: {
  form: RuleForm;
  disabled: boolean;
}) {
  return (
    <Controller
      control={form.control}
      name="excludedProducts"
      render={({ field }) => {
        const entries = field.value as ExcludedProductValue[];
        const toggle = (product: ProductSummary) =>
          field.onChange(
            entries.some((entry) => entry.id === product.id)
              ? entries.filter((entry) => entry.id !== product.id)
              : [
                  ...entries,
                  { id: product.id, name: translated(product.name) },
                ],
          );
        return (
          <Field
            label="Excluded products"
            optional
            hint="The whole product, with every pack size."
            error={fieldMessage(form, "excludedProducts")}
          >
            <div className="flex min-w-0 flex-col gap-1.5">
              {entries.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {entries.map((entry) => (
                    <Chip
                      key={entry.id}
                      disabled={disabled}
                      removeLabel={`Remove ${entry.name} from the excluded products`}
                      onRemove={() =>
                        field.onChange(
                          entries.filter((other) => other.id !== entry.id),
                        )
                      }
                    >
                      {entry.name}
                    </Chip>
                  ))}
                </div>
              ) : null}
              <CatalogueSearch
                placeholder="Search a product to exclude"
                disabled={disabled}
                row={(product) => (
                  <TickBox
                    ticked={entries.some((entry) => entry.id === product.id)}
                  />
                )}
                onPick={toggle}
              />
            </div>
          </Field>
        );
      }}
    />
  );
}

/** Single pack sizes a rule leaves out: a product is chosen, then its pack sizes are ticked. */
export function ExcludedVariantsField({
  form,
  disabled,
}: {
  form: RuleForm;
  disabled: boolean;
}) {
  const [product, setProduct] = useState<ProductSummary | null>(null);
  return (
    <Controller
      control={form.control}
      name="excludedVariants"
      render={({ field }) => {
        const entries = field.value as ExcludedVariantValue[];
        const ticked = (id: string) => entries.some((entry) => entry.id === id);
        return (
          <Field
            label="Excluded pack sizes"
            optional
            hint="Single pack sizes; the other sizes of the product stay in."
            error={fieldMessage(form, "excludedVariants")}
          >
            <div className="flex min-w-0 flex-col gap-1.5">
              {entries.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {entries.map((entry) => (
                    <Chip
                      key={entry.id}
                      disabled={disabled}
                      removeLabel={`Remove ${entry.name}, ${entry.label} from the excluded pack sizes`}
                      onRemove={() =>
                        field.onChange(
                          entries.filter((other) => other.id !== entry.id),
                        )
                      }
                    >
                      {entry.name} · {entry.label}
                    </Chip>
                  ))}
                </div>
              ) : null}
              <CatalogueSearch
                placeholder="Search a product, then tick its pack sizes"
                disabled={disabled}
                row={(found) => {
                  const count = found.variants.filter((variant) =>
                    ticked(variant.id),
                  ).length;
                  return count > 0 ? (
                    <span className="shrink-0 text-13 text-ink-subtle tabular">
                      {count} of {found.variants.length}
                    </span>
                  ) : null;
                }}
                onPick={setProduct}
                onClose={() => setProduct(null)}
                detail={
                  product ? (
                    <Command
                      label={`Pack sizes of ${translated(product.name)}`}
                      loop
                    >
                      <div className="flex items-center gap-2 border-b border-line px-2 py-1.5">
                        <button
                          type="button"
                          onClick={() => setProduct(null)}
                          aria-label="Back to the search"
                          className="flex size-7 shrink-0 items-center justify-center rounded-full text-ink-subtle hover:bg-sunken hover:text-ink"
                        >
                          <ArrowLeft aria-hidden="true" className="size-4" />
                        </button>
                        <span className="min-w-0 truncate text-sm font-medium text-ink">
                          {translated(product.name)}
                        </span>
                      </div>
                      <Command.List className="max-h-72 overflow-y-auto p-1">
                        {product.variants.map((variant) => (
                          <Command.Item
                            key={variant.id}
                            value={variant.id}
                            onSelect={() =>
                              field.onChange(
                                ticked(variant.id)
                                  ? entries.filter(
                                      (entry) => entry.id !== variant.id,
                                    )
                                  : [
                                      ...entries,
                                      {
                                        id: variant.id,
                                        productId: product.id,
                                        name: translated(product.name),
                                        label: variant.packSize.label,
                                      },
                                    ],
                              )
                            }
                            className={itemClass}
                          >
                            <TickBox ticked={ticked(variant.id)} />
                            <span className="min-w-0 flex-1 truncate">
                              {variant.packSize.label}
                              {ticked(variant.id) ? (
                                <span className="sr-only">, excluded</span>
                              ) : null}
                            </span>
                            <span className="shrink-0 text-13 text-ink-subtle tabular">
                              {variant.sku}
                            </span>
                          </Command.Item>
                        ))}
                      </Command.List>
                    </Command>
                  ) : undefined
                }
              />
            </div>
          </Field>
        );
      }}
    />
  );
}
