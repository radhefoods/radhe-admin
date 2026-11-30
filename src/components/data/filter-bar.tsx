"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { useDebounced } from "@/lib/hooks/use-debounced";

/**
 * The frame of a filter chip: a pill. Not set, it is frosted white like a
 * field; set, it is filled with the leaf gradient, so what narrows the
 * list is seen at a glance.
 */
export function chipClass(set: boolean, className?: string): string {
  return cn(
    "flex h-8 max-w-full items-center rounded-ctl border text-13 font-semibold transition-[border-color,background-color,box-shadow,color] duration-150",
    set
      ? "border-transparent bg-accent bg-grad-accent text-accent-fg shadow-glow"
      : "border-line-strong bg-field text-ink-muted shadow-card hover:border-ink-subtle hover:bg-surface hover:text-ink",
    className,
  );
}

/** What opens the choices, inside a chip. */
export function chipTriggerClass(set: boolean): string {
  return cn(
    "flex h-full min-w-0 items-center gap-1.5 rounded-ctl pl-3",
    set ? "pr-1.5" : "pr-2.5",
  );
}

/** The button that takes a set chip away. */
export const chipRemoveClass =
  "mr-1 flex size-6 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-ink/15";

/** A small search field: above a list, or inside a popover. */
export const searchInputClass =
  "h-8 w-full rounded-ctl border border-line-strong bg-field text-13 text-ink shadow-card transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-ink-subtle hover:border-ink-subtle focus-visible:border-accent focus-visible:bg-surface focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-offset-0 [&::-webkit-search-cancel-button]:hidden";

/** The row above a list: search first, then the filters the API offers. */
export function FilterBar({
  children,
  onClear,
  active,
  clearLabel = "Clear all",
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
          className="h-8 rounded-ctl px-3 text-13 font-semibold text-ink-muted transition-colors hover:bg-ink/6 hover:text-ink"
        >
          {clearLabel}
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
  const current = options.find((option) => option.value === value);
  return (
    <div className={chipClass(current !== undefined, className)}>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={chipTriggerClass(current !== undefined)}
        >
          <span className={cn(current && "font-medium opacity-85")}>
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
          aria-label={`Remove the filter ${label}`}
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
 * A text shorter than what the API accepts is not sent.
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
  const [text, setText] = useState(value);
  const debounced = useDebounced(text, 300);

  // The address changed from elsewhere (back button, "clear all").
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the address
    setText(value);
  }, [value]);

  useEffect(() => {
    const next = debounced.trim();
    if (next === value) return;
    if (next !== "" && next.length < minLength) return;
    onChange(next);
    // Only the settled text triggers a search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const tooShort = text.trim() !== "" && text.trim().length < minLength;

  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-2 left-3 size-4 text-ink-subtle"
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
        className={cn(searchInputClass, "pr-8 pl-9")}
      />
      {text ? (
        <button
          type="button"
          onClick={() => {
            setText("");
            onChange("");
          }}
          aria-label="Clear the search"
          className="absolute top-1.5 right-2 flex size-5 items-center justify-center rounded-full text-ink-subtle hover:bg-sunken hover:text-ink"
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
