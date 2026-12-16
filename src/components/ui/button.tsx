import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Spinner } from "./spinner";

export const buttonVariants = cva(
  [
    "relative inline-flex shrink-0 items-center justify-center gap-1.5 font-semibold whitespace-nowrap select-none",
    // A control is a compact rounded rectangle.
    "rounded-ctl border transition-[background-color,border-color,color,box-shadow,filter] duration-150 ease-out",
    "disabled:opacity-55 aria-disabled:opacity-55",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        // The one primary action of a screen: the leaf, lit from above.
        primary:
          "border-transparent bg-accent bg-grad-accent text-accent-fg shadow-glow hover:shadow-glow-strong hover:brightness-[1.07] active:brightness-95 disabled:shadow-none disabled:hover:brightness-100 aria-disabled:shadow-none aria-disabled:hover:brightness-100",
        secondary:
          "border-line-strong bg-field text-ink shadow-card hover:border-ink-subtle hover:bg-sunken active:bg-neutral-bg",
        ghost:
          "border-transparent bg-transparent text-ink-muted hover:bg-ink/7 hover:text-ink active:bg-ink/10",
        soft: "border-transparent bg-accent-soft text-accent-text hover:brightness-[0.96]",
        danger:
          "border-transparent bg-danger-solid bg-grad-danger text-accent-fg shadow-glow-danger hover:brightness-[1.07] active:brightness-95 disabled:shadow-none disabled:hover:brightness-100",
        "danger-outline":
          "border-line-strong bg-field text-danger-fg shadow-card hover:border-danger-dot hover:bg-danger-bg",
        link: "h-auto rounded-sm border-transparent p-0 text-link underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-ctl-sm px-2.5 text-13 [&_svg]:size-3.5",
        md: "h-ctl px-3 text-13 [&_svg]:size-4",
        // The answer of a dialog and the save of a form: a size up.
        lg: "h-9 px-4 text-sm pointer-coarse:h-11 [&_svg]:size-4",
        // For the jobs of the road, pressed with a thumb.
        xl: "h-12 px-6 text-base [&_svg]:size-5",
        icon: "size-ctl [&_svg]:size-4",
        "icon-sm": "size-ctl-sm [&_svg]:size-3.5",
      },
    },
    compoundVariants: [{ variant: "link", class: "h-auto px-0" }],
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps
  extends ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  /** Renders the child (a link, for example) with the look of a button. */
  asChild?: boolean;
  /** A request is on its way: the button waits and cannot be pressed twice. */
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  icon,
  disabled,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type ?? "button"}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </button>
  );
}
