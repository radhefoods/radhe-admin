"use client";

import { Command } from "cmdk";
import { ChevronDown, Search, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import {
  chipClass,
  chipRemoveClass,
  chipTriggerClass,
} from "@/components/data/filter-bar";
import { Input, Select } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { Spinner } from "@/components/ui/spinner";
import { useProductChoices } from "@/features/announcements/queries";
import { useProduct } from "@/features/catalogue/queries";
import { useBrands } from "@/features/discounts/scope-fields";
import { cn } from "@/lib/cn";
import { formatDay } from "@/lib/format/dates";
import { formatMoney, parseEuros } from "@/lib/format/money";
import { translated } from "@/lib/format/names";
import { useSearchText } from "@/lib/hooks/use-search-text";
import type { CartBrowser, CartOperatingSystem } from "@/lib/api/types";
import { BROWSER_LABEL, BROWSER_OPTIONS, OS_LABEL, OS_OPTIONS } from "./carts";

/**
 * A filter chip that opens a small panel with fields. Set, it names the
 * choice and can be cleared with its own button, like `FilterSelect`.
 */
function PopoverChip({
  label,
  value,
  onClear,
  open,
  onOpenChange,
  className,
  children,
}: {
  label: string;
  /** What the chip shows when the filter is set. */
  value: string | null;
  onClear: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  const set = value !== null;
  return (
    <div className={chipClass(set)}>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger className={chipTriggerClass(set)}>
          <span className={cn(set && "font-medium opacity-85")}>{label}</span>
          {set ? (
            <span className="max-w-48 truncate">{value}</span>
          ) : (
            <ChevronDown aria-hidden="true" className="size-3.5" />
          )}
        </PopoverTrigger>
        <PopoverContent className={cn("flex flex-col gap-2.5", className)}>
          {children}
        </PopoverContent>
      </Popover>
      {set ? (
        <button
          type="button"
          onClick={onClear}
          aria-label={`Remove the filter ${label}`}
          className={chipRemoveClass}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

const labelClass = "flex flex-col gap-1 text-13 font-medium text-ink-muted";

/** The days the carts were created. The API takes both or neither. */
export function CreatedFilter({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (days: { from: string; to: string }) => void;
}) {
  const id = useId();
  const shown =
    from && to
      ? from === to
        ? formatDay(from)
        : `${formatDay(from)} to ${formatDay(to)}`
      : from
        ? `from ${formatDay(from)}`
        : to
          ? `until ${formatDay(to)}`
          : null;
  return (
    <PopoverChip
      label="Created"
      value={shown}
      onClear={() => onChange({ from: "", to: "" })}
    >
      <label htmlFor={`${id}-from`} className={labelClass}>
        First day
        <Input
          id={`${id}-from`}
          type="date"
          value={from}
          max={to || undefined}
          onChange={(event) => onChange({ from: event.target.value, to })}
          className="text-13 tabular"
        />
      </label>
      <label htmlFor={`${id}-to`} className={labelClass}>
        Last day
        <Input
          id={`${id}-to`}
          type="date"
          value={to}
          min={from || undefined}
          onChange={(event) => onChange({ from, to: event.target.value })}
          className="text-13 tabular"
        />
      </label>
      <p className="text-xs text-ink-subtle">
        Calendar days in German time. Both days are needed.
      </p>
    </PopoverChip>
  );
}

/** A field that writes a moment after the typing stops. */
function SettledInput({
  id,
  value,
  onChange,
  ...props
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputMode?: "decimal" | "text";
  list?: string;
  maxLength?: number;
}) {
  const { text, setText } = useSearchText({ value, onChange });
  return (
    <Input
      id={id}
      value={text}
      onChange={(event) => setText(event.target.value)}
      autoComplete="off"
      spellCheck={false}
      className="text-13"
      {...props}
    />
  );
}

const euros = (text: string) => {
  const cents = parseEuros(text);
  return cents === null ? text : formatMoney(cents);
};

/** The total of the cart, from and to, typed in euros. */
export function ValueFilter({
  min,
  max,
  onChange,
}: {
  min: string;
  max: string;
  onChange: (value: { min?: string; max?: string }) => void;
}) {
  const id = useId();
  const shown =
    min && max
      ? `${euros(min)} to ${euros(max)}`
      : min
        ? `from ${euros(min)}`
        : max
          ? `up to ${euros(max)}`
          : null;
  return (
    <PopoverChip
      label="Cart value"
      value={shown}
      onClear={() => onChange({ min: "", max: "" })}
    >
      <label htmlFor={`${id}-min`} className={labelClass}>
        From, in euros
        <SettledInput
          id={`${id}-min`}
          value={min}
          onChange={(text) => onChange({ min: text })}
          placeholder="0.00"
          inputMode="decimal"
          maxLength={12}
        />
      </label>
      <label htmlFor={`${id}-max`} className={labelClass}>
        Up to, in euros
        <SettledInput
          id={`${id}-max`}
          value={max}
          onChange={(text) => onChange({ max: text })}
          placeholder="No limit"
          inputMode="decimal"
          maxLength={12}
        />
      </label>
      <p className="text-xs text-ink-subtle">
        The total of the cart, delivery included.
      </p>
    </PopoverChip>
  );
}

/**
 * The two finer filters of the visit: the operating system and the browser
 * the cart was begun with. Only the values the API lists are offered; a
 * value it does not know would be answered with an error.
 */
export function MoreCartFilters({
  os,
  browser,
  onChange,
}: {
  os: CartOperatingSystem | undefined;
  browser: CartBrowser | undefined;
  onChange: (value: {
    os?: CartOperatingSystem | undefined;
    browser?: CartBrowser | undefined;
  }) => void;
}) {
  const id = useId();
  const shown =
    [os ? OS_LABEL[os] : null, browser ? BROWSER_LABEL[browser] : null]
      .filter(Boolean)
      .join(", ") || null;
  return (
    <PopoverChip
      label="More filters"
      value={shown}
      onClear={() => onChange({ os: undefined, browser: undefined })}
    >
      <label htmlFor={`${id}-os`} className={labelClass}>
        Operating system
        <Select
          id={`${id}-os`}
          value={os ?? ""}
          onChange={(event) =>
            onChange({
              os: (event.target.value || undefined) as
                CartOperatingSystem | undefined,
            })
          }
          className="text-13"
        >
          <option value="">Any</option>
          {OS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </label>
      <label htmlFor={`${id}-browser`} className={labelClass}>
        Browser
        <Select
          id={`${id}-browser`}
          value={browser ?? ""}
          onChange={(event) =>
            onChange({
              browser: (event.target.value || undefined) as
                CartBrowser | undefined,
            })
          }
          className="text-13"
        >
          <option value="">Any</option>
          {BROWSER_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </label>
      <p className="text-xs text-ink-subtle">
        What the cart was begun with. Carts recorded before 27 December 2026 do
        not say.
      </p>
    </PopoverChip>
  );
}

/**
 * Carts that hold a product of a brand. The API compares the whole name,
 * whatever its case. The brands of the catalogue are offered while typing
 * to a role that may read them (`discounts.read`).
 */
export function CartBrandFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (brand: string) => void;
}) {
  const id = useId();
  const brands = useBrands();
  return (
    <PopoverChip
      label="Brand"
      value={value || null}
      onClear={() => onChange("")}
    >
      <label htmlFor={`${id}-brand`} className={labelClass}>
        Brand of a product in the cart
        <SettledInput
          id={`${id}-brand`}
          value={value}
          onChange={onChange}
          placeholder="The whole name, like TRS"
          list={`${id}-brands`}
          maxLength={120}
        />
      </label>
      <datalist id={`${id}-brands`}>
        {(brands.data ?? []).map((brand) => (
          <option key={brand.name} value={brand.name} />
        ))}
      </datalist>
      <p className="text-xs text-ink-subtle">
        As the products name it. Capital letters do not matter.
      </p>
    </PopoverChip>
  );
}

/**
 * Carts that hold a product, found by searching the catalogue (name,
 * article number). Offered with `catalog.read`, which the search needs.
 */
export function CartProductFilter({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (productId: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const choices = useProductChoices(text, open);
  // The address holds the id alone: the name comes from the catalogue.
  const chosen = useProduct(value ?? "", Boolean(value));
  const items = choices.data?.items ?? [];
  const name = value
    ? chosen.data
      ? translated(chosen.data.name)
      : chosen.isError
        ? "A deleted product"
        : "…"
    : null;

  return (
    <PopoverChip
      label="Product"
      value={name}
      onClear={() => onChange(undefined)}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setText("");
      }}
      className="w-[min(24rem,calc(100vw-2rem))] gap-0 p-0"
    >
      <Command shouldFilter={false} label="Search products" loop>
        <div className="flex h-10 items-center gap-2 border-b border-line px-3">
          {choices.waiting ? (
            <Spinner className="size-4 text-ink-subtle" />
          ) : (
            <Search aria-hidden="true" className="size-4 text-ink-subtle" />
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
              onSelect={() => {
                onChange(product.id);
                setOpen(false);
                setText("");
              }}
              className="flex min-h-9 cursor-pointer flex-col rounded-sm px-2.5 py-1.5 text-sm data-[selected=true]:bg-sunken"
            >
              <span className="truncate font-medium text-ink">
                {translated(product.name)}
              </span>
              {product.brand ? (
                <span className="truncate text-13 text-ink-muted">
                  {product.brand}
                </span>
              ) : null}
            </Command.Item>
          ))}
        </Command.List>
      </Command>
    </PopoverChip>
  );
}
