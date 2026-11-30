import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge only knows Tailwind's own names, so the panel's own are
 * told to it here (they are defined in `src/app/globals.css`):
 *
 * - `text-13` is a size. Unknown, it counted as a text colour and was
 *   dropped whenever a colour followed it.
 * - `rounded-ctl` is a radius, so a later `rounded-lg` replaces it.
 * - `bg-grad-*` are background images, so the plain colour under them
 *   (`bg-accent`) stays as the fallback.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["2xs", "13"],
      radius: ["ctl"],
    },
    classGroups: {
      "bg-image": ["bg-grad-accent", "bg-grad-danger", "bg-grad-brand"],
    },
  },
});

/** Joins class names; later Tailwind classes win over earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
