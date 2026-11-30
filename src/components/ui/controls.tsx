"use client";

import { Check, Minus } from "lucide-react";
import {
  Checkbox as CheckboxPrimitive,
  RadioGroup as RadioGroupPrimitive,
  Switch as SwitchPrimitive,
  Tabs as TabsPrimitive,
} from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export function Checkbox({
  className,
  ...props
}: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "peer flex size-4 shrink-0 items-center justify-center rounded-xs border border-line-strong bg-field shadow-card transition-[background-color,border-color,box-shadow] duration-150",
        "hover:border-ink-subtle",
        "data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=checked]:text-accent-fg data-[state=checked]:shadow-glow-sm",
        "data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent data-[state=indeterminate]:text-accent-fg",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        {props.checked === "indeterminate" ? (
          <Minus className="size-3" strokeWidth={3} />
        ) : (
          <Check className="size-3" strokeWidth={3} />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export function Switch({
  className,
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "peer inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent bg-line-strong transition-[background-color,box-shadow] duration-200",
        "data-[state=checked]:bg-accent data-[state=checked]:bg-grad-accent data-[state=checked]:shadow-glow-sm",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-4 translate-x-0.5 rounded-full bg-paper shadow-card transition-transform duration-200 ease-[cubic-bezier(0.3,1.4,0.6,1)] data-[state=checked]:translate-x-[18px]" />
    </SwitchPrimitive.Root>
  );
}

export function RadioGroup({
  className,
  ...props
}: ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return (
    <RadioGroupPrimitive.Root
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  );
}

export function RadioItem({
  className,
  ...props
}: ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong bg-field shadow-card transition-[border-color,box-shadow] duration-150",
        "hover:border-ink-subtle data-[state=checked]:border-accent data-[state=checked]:shadow-glow-sm",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator className="size-2 rounded-full bg-accent" />
    </RadioGroupPrimitive.Item>
  );
}

// --- Tabs -------------------------------------------------------------------

export const Tabs = TabsPrimitive.Root;

/**
 * The strip the tabs sit in: a pane of its own, as wide as its tabs, that
 * scrolls sideways when they do not fit. Also for a row of links or buttons
 * that works like tabs (`tabClass` with `aria-current="page"`).
 */
export const tabListClass =
  "glass-card relative no-scrollbar flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-xl p-1.5";

export function TabsList({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List className={cn(tabListClass, className)} {...props} />
  );
}

/** One tab: a pill; the one in use is filled with the leaf gradient. */
export const tabClass = cn(
  "relative flex h-9 shrink-0 items-center gap-2 rounded-ctl px-3.5 text-13 font-semibold whitespace-nowrap text-ink-muted transition-[background-color,color,box-shadow] duration-150",
  "hover:bg-ink/6 hover:text-ink",
  "data-[state=active]:bg-accent data-[state=active]:bg-grad-accent data-[state=active]:text-accent-fg data-[state=active]:shadow-glow data-[state=active]:hover:bg-accent data-[state=active]:hover:text-accent-fg",
  "aria-[current=page]:bg-accent aria-[current=page]:bg-grad-accent aria-[current=page]:text-accent-fg aria-[current=page]:shadow-glow aria-[current=page]:hover:bg-accent aria-[current=page]:hover:text-accent-fg",
);

export function TabsTrigger({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger className={cn(tabClass, className)} {...props} />
  );
}

export function TabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn("outline-none", className)}
      {...props}
    />
  );
}
