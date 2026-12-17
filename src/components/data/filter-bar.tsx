"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useId, type ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { useUiText } from "@/components/ui/text";
import { cn } from "@/lib/cn";
import { useSearchText } from "@/lib/hooks/use-search-text";

/**
 * The frame of a filter chip: the shape and the height of a field. Not
 * set, it is quiet like a field; set, it is tinted with the leaf and names
 * the choice, so what narrows the list is seen at a glance.
 */
export function chipClass(set: boolean, className?: string): string {
  return cn(
    "flex h-ctl max-w-full items-center rounded-ctl border text-13 font-semibold transition-[border-color,background-color,box-shadow,color] duration-150",
    set
      ? "border-accent/45 bg-accent-soft text-accent-text"
      : "border-line-strong bg-field text-ink-muted shadow-card hover:border-ink-subtle hover:bg-sunken hover:text-ink",
    className,
  );
}

/** What opens the choices, inside a chip. */
export function chipTriggerClass(set: boolean): string {
  return cn(
    "flex h-full min-w-0 items-center gap-1.5 rounded-ctl pl-2.5",
    set ? "pr-1" : "pr-2",
  );
}

/** The button that takes a set chip away. */
export const chipRemoveClass =
  "mr-1 flex size-6 shrink-0 items-center justify-center rounded-sm transition-colors hover:bg-accent/15";

/** A small search field: above a list, or inside a popover. */
export const searchInputClass =
  "h-ctl w-full rounded-ctl border border-line-strong bg-field text-13 text-ink shadow-card transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-ink-subtle hover:border-ink-subtle focus-visible:border-accent focus-visible:bg-surface focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-offset-0 pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden";

/** The row above a list: search first, then the filters the API offers. */
export function FilterBar({
  children,
  onClear,
  active,
  clearLabel,
  className,
}: {
  children: ReactNode;
  /** Shown when at least one filter is set. */
  onClear?: () => void;
  active?: boolean;
  /** What the button that empties the filters says. */
  clearLabel?: string;
  className?: string;
}) {
  const ui = useUiText();
  return (
    <div
      role="search"
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      {children}
      {active && onClear ? (
        <button
          type="button"
          onClick={onClear}
          className="h-ctl rounded-ctl px-2.5 text-13 font-semibold text-ink-muted transition-colors hover:bg-ink/7 hover:text-ink"
        >
          {clearLabel ?? ui.clearAll}
        </button>
      ) : null}
    </div>
  );
}

export interface FilterOption<T extends string> {
  value: T;
  label: string;
}

/**
 * One filter as a chip. Not set, it names what can be filtered; set, it
 * shows the choice and can be cleared with its own button.
 */
export function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T | undefined;
  options: readonly FilterOption<T>[];
  onChange: (value: T | undefined) => void;
  className?: string;
}) {
  const ui = useUiText();
  const current = options.find((option) => option.value === value);
  return (
    <div className={chipClass(current !== undefined, className)}>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={chipTriggerClass(current !== undefined)}
        >
          <span className={cn(current && "font-medium opacity-80")}>
            {label}
          </span>
          {current ? (
            <span className="truncate">{current.label}</span>
          ) : (
            <ChevronDown aria-hidden="true" className="size-3.5" />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
          {options.map((option) => (
            <DropdownMenuItem
              key={option.value}
              onSelect={() => onChange(option.value)}
            >
              {option.label}
              {option.value === value ? (
                <Check className="ml-auto text-accent-text" />
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {current ? (
        <button
          type="button"
          onClick={() => onChange(undefined)}
          aria-label={ui.removeFilter(label)}
          className={chipRemoveClass}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export interface SortOption<S extends string> {
  value: S;
  label: string;
}

/**
 * The order of a list the API sorts (0.8), as a chip like a filter. Nothing
 * chosen means the API's default, newest first.
 */
export function SortSelect<S extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: S | undefined;
  options: readonly SortOption<S>[];
  onChange: (value: S | undefined) => void;
  className?: string;
}) {
  return (
    <FilterSelect
      label="Sort"
      value={value}
      options={options}
      onChange={onChange}
      className={className}
    />
  );
}

/**
 * A search field that writes its value a moment after the typing stops.
 * A text shorter than what the API accepts is not sent. What is typed
 * belongs to the field: the address only replaces it when it changes from
 * elsewhere (`useSearchText`).
 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  minLength = 0,
  hint,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  /** For screen readers; the placeholder is not a label. */
  label: string;
  placeholder: string;
  minLength?: number;
  /** What is searched, under the field while typing too little. */
  hint?: string;
  className?: string;
}) {
  const id = useId();
  const ui = useUiText();
  const { text, setText, tooShort, clear } = useSearchText({
    value,
    onChange,
    minLength,
  });

  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-subtle"
      />
      <input
        id={id}
        type="search"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-describedby={tooShort && hint ? `${id}-hint` : undefined}
        className={cn(searchInputClass, "pr-8 pl-8")}
      />
      {text ? (
        <button
          type="button"
          onClick={clear}
          aria-label={ui.clearSearch}
          className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-ink-subtle hover:bg-sunken hover:text-ink"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
      {tooShort && hint ? (
        <p id={`${id}-hint`} className="absolute mt-1 text-xs text-ink-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
